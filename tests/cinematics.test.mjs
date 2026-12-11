import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { normaliseRunState } from '../game-run.js';
import { LEVELS } from '../levels.js';

const level = id => LEVELS.find(item => item.id === id);
const room = (kind = 'warden', extra = {}) => ({
  id: 'cinematic-fixture', width: 1600, height: 900, spawn: { x: 330, y: 564 },
  solids: [{ id: 'floor', x: 800, y: 720, w: 1600, h: 200 }],
  enemies: [{ id: 'guardian', kind, x: 550, y: kind === 'observer' ? 475 : 578, floorY: 620, left: 480, right: 700 }],
  cinematics: level(kind === 'observer' ? 'observatory' : 'freight').cinematics,
  ...extra,
});
function advance(world, seconds, input = {}, stop = () => false) {
  let state = world.getState(); const events = [];
  for (let frame = 0; frame < Math.ceil(seconds * 120) && !state.dead && !stop(state); frame++) {
    state = world.update(1 / 120, input);
    events.push(...state.events);
  }
  return { state, events };
}
function startScene(world) {
  const result = advance(world, 3, {}, state => !!state.cinematic);
  assert.ok(result.state.cinematic, 'the safely grounded player starts the authored scene');
  return result.state;
}
function skipScene(world) {
  assert.equal(world.skipCinematic(), true);
  const result = advance(world, .6, {}, state => !state.cinematic);
  assert.equal(result.state.cinematic, null);
  return result;
}

test('the freight arrival leads to three player-advanced lines and a separate release', () => {
  const world = new PhysicsWorld(Matter, room());
  try {
    const first = startScene(world);
    assert.equal(first.player.grounded, true);
    assert.equal(first.cinematic.kind, 'warden');
    assert.equal(first.cinematic.actorId, 'guardian');
    assert.equal(first.cinematic.stage, 'arrival');
    assert.equal(first.cinematic.canAdvance, false);
    assert.equal(world.advanceCinematic(), false);
    const at = { x: first.player.x, y: first.player.y, time: world.time };
    const waited = advance(world, 12, { move: 1, jump: true, attack: true, dash: true }).state;
    assert.equal(waited.cinematic.stage, 'dialogue');
    assert.equal(waited.cinematic.lineIndex, 0, 'reading never auto-advances a line');
    assert.equal(waited.cinematic.lineCount, 3);
    assert.equal(waited.cinematic.text, level('freight').cinematics.warden.lines[0].text);
    assert.deepEqual({ x: waited.player.x, y: waited.player.y, time: world.time }, at);
    assert.equal(waited.inputLocked, true);
    assert.equal(world.combat.damagePlayer({ damage: 99 }), false);
    assert.equal(world.killPlayer('pit'), false);
    assert.equal(waited.combat.hp, 5);
    assert.equal(world.setGrapple(550, 320), false);
    const lines = level('freight').cinematics.warden.lines;
    for (let index = 0; index < lines.length; index++) {
      assert.equal(world.getState().cinematic.lineIndex, index);
      assert.equal(world.getState().cinematic.text, lines[index].text);
      assert.equal(world.advanceCinematic(), true);
      assert.equal(world.advanceCinematic(), false, 'one press cannot erase two lines');
      if (index < lines.length - 1) advance(world, .18);
    }
    assert.equal(world.getState().cinematic.stage, 'release');
    advance(world, .3);
    assert.equal(world.inputLocked, true, 'camera release keeps control locked until it finishes');
    const ended = advance(world, .3, {}, state => !state.cinematic);
    assert.equal(ended.state.cinematic, null);
    assert.equal(ended.state.inputLocked, false);
    assert.equal(ended.events.filter(event => event.type === 'cinematicEnd').length, 1);
    assert.equal(ended.events.find(event => event.type === 'cinematicEnd').skipped, false);
    assert.ok(world.exportRunState().seenCinematics.includes('freight-intro'));
    assert.equal(world.enemies.units[0].introduced, true);
  } finally { world.destroy(); }
});

test('an airborne or attached arrival stays controllable until the player lands safely', () => {
  const world = new PhysicsWorld(Matter, room('observer', {
    spawn: { x: 250, y: 430 }, anchors: [{ id: 'approach', x: 250, y: 180 }],
  }));
  try {
    assert.equal(world.setGrapple(250, 180), true);
    const attached = advance(world, .6, { move: .25 }).state;
    assert.ok(attached.rope, 'activation does not cut an approach cable');
    assert.equal(attached.cinematic, null);
    assert.equal(attached.inputLocked, false);
    assert.equal(attached.enemies[0].state, 'arrivalPending');
    assert.ok(attached.player.x > 255, 'air controls continue while the scene is queued');
    world.releaseGrapple();
    const started = startScene(world);
    assert.equal(started.cinematic.kind, 'observer');
    assert.equal(started.cinematic.lineCount, 2);
    assert.equal(started.player.grounded, true);
    assert.equal(started.rope, null);
    assert.equal(started.dead, false);
  } finally { world.destroy(); }
});

test('dialogue freezes a belt at a gap instead of carrying a locked player into fatal geometry', () => {
  // This exact layout previously killed the input-locked player after .60s:
  // the intro stopped walking while its 240px/s conveyor kept transporting it.
  const world = new PhysicsWorld(Matter, room('warden', {
    width: 1200, spawn: { x: 275, y: 595 },
    solids: [{ id: 'guard-floor', x: 600, y: 670, w: 300, h: 100 }],
    conveyors: [{ id: 'belt', x: 175, y: 632, w: 350, h: 24, speed: 240 }],
    hazards: [{ id: 'gap', x: 400, y: 700, w: 100, h: 100 }],
    enemies: [{ id: 'guardian', kind: 'warden', x: 540, y: 578, floorY: 620, left: 500, right: 700, range: 500 }],
  }));
  try {
    const first = startScene(world);
    const position = { x: first.player.x, y: first.player.y };
    const phase = first.conveyors[0].phase, simulationTime = world.time;
    const waiting = advance(world, 20).state;
    assert.equal(waiting.dead, false);
    assert.equal(waiting.combat.hp, 5);
    assert.deepEqual({ x: waiting.player.x, y: waiting.player.y }, position);
    assert.equal(waiting.conveyors[0].phase, phase);
    assert.equal(world.time, simulationTime, 'machinery and its timers share the freeze');
    skipScene(world);
    const resumed = advance(world, .24, { move: -1 }).state;
    assert.equal(resumed.dead, false);
    assert.notEqual(resumed.conveyors[0].phase, phase, 'the same motor resumes without a time jump');
    assert.ok(resumed.player.x < position.x, 'control is available before the belt can carry the player away');
  } finally { world.destroy(); }
});

test('skipping retains a release and held actions cannot leak into the fight', () => {
  const world = new PhysicsWorld(Matter, room(), { runState: { hp: 3, repairKits: 1 } });
  try {
    startScene(world);
    assert.equal(world.skipCinematic(), true);
    assert.equal(world.skipCinematic(), false, 'repeated skip cannot restart the release timer');
    const held = { attack: true, attackPressed: true, dash: true, jump: true, interactPressed: true, repairPressed: true };
    const released = advance(world, .6, held);
    assert.equal(released.state.cinematic, null);
    assert.ok(released.events.some(event => event.type === 'cinematicEnd' && event.skipped));
    const carried = advance(world, .25, held);
    assert.equal(carried.state.combat.hp, 3);
    assert.equal(carried.state.combat.inventory.repairKits, 1);
    assert.equal(carried.state.player.grounded, true);
    assert.equal(carried.events.some(event => ['jump', 'playerAttack', 'playerDash', 'repair'].includes(event.type)), false);
    world.update(1 / 60, {});
    const fresh = world.update(1 / 60, { attackPressed: true });
    assert.ok(fresh.events.some(event => event.type === 'playerAttack'), 'a new press rearms combat normally');
  } finally { world.destroy(); }
});

test('seen scenes survive death, an older checkpoint and JSON reload while a new game shows them', () => {
  const definition = room('warden', { checkpoints: [{ id: 'lamp', x: 330, y: 575, spawn: { x: 330, y: 564 } }] });
  const world = new PhysicsWorld(Matter, definition);
  let saved;
  try {
    startScene(world);
    const oldCheckpoint = world.exportCheckpoint();
    assert.ok(oldCheckpoint);
    assert.deepEqual(oldCheckpoint.runState.seenCinematics, []);
    skipScene(world);
    world.restoreCheckpoint(oldCheckpoint);
    const rewound = advance(world, .7).state;
    assert.equal(rewound.cinematic, null);
    assert.equal(world.enemies.units[0].introduced, true);
    assert.equal(world.killPlayer('fixture-lethal-contact'), true);
    world.retryAfterDeath();
    assert.equal(world.combat.hp, 2.5);
    assert.equal(world.checkpoint, null);
    const retry = advance(world, .7).state;
    assert.equal(retry.cinematic, null);
    assert.equal(world.enemies.units[0].introduced, true);
    saved = JSON.parse(JSON.stringify(world.exportRunState()));
  } finally { world.destroy(); }
  const resumed = new PhysicsWorld(Matter, definition, { runState: saved });
  const fresh = new PhysicsWorld(Matter, definition);
  try {
    assert.equal(advance(resumed, .7).state.cinematic, null);
    assert.equal(startScene(fresh).cinematic.id, 'freight-intro');
    assert.deepEqual(normaliseRunState({ seenCinematics: ['freight-intro', 'freight-intro', null, 4] }).seenCinematics, ['freight-intro']);
  } finally { resumed.destroy(); fresh.destroy(); }
});

test('the final introduction waits for dialogue and resets a fair warning clock after a long read', () => {
  const world = new PhysicsWorld(Matter, level('engine'));
  try {
    assert.equal(world.inputLocked, false, 'the initial fall can settle before the scene locks input');
    const intro = startScene(world).cinematic;
    assert.equal(intro.id, 'engine-intro');
    assert.equal(intro.lineCount, 4);
    advance(world, 25, { musicTime: 140 });
    assert.equal(world.boss.stage, 'intro');
    assert.equal(world.getState().cinematic.lineIndex, 0);
    skipScene(world);
    const resumed = world.update(1 / 60, { musicTime: 140.5 });
    assert.equal(resumed.boss.stage, 'shell');
    assert.ok(world.boss.nextPatternBeat >= world.boss.beatIndex + 2);
    assert.equal(resumed.boss.attackState, 'waiting');
    assert.equal(resumed.boss.pistons.some(item => item.state === 'dropping'), false);
  } finally { world.destroy(); }
});

test('phase dialogue follows the physical arena change and retries preserve the highest phase', () => {
  const world = new PhysicsWorld(Matter, level('engine'), { runState: { seenCinematics: ['engine-intro'] } });
  try {
    advance(world, .4);
    for (const phase of [2, 3]) {
      const began = world.time;
      if (phase === 2) world.boss._hatch(); else world.boss._ascend();
      const before = advance(world, .5).state;
      assert.equal(before.cinematic, null, 'the existing material transformation happens first');
      assert.equal(before.boss.inputLocked, true);
      const transformed = advance(world, 8, {}, state => !!state.cinematic).state;
      assert.equal(transformed.cinematic?.id, `engine-phase-${phase}`);
      assert.equal(transformed.cinematic.lineCount, 1);
      assert.equal(transformed.boss.phase, phase);
      assert.equal(transformed.player.grounded, true);
      assert.ok(world.time - began >= (phase === 2 ? 2.4 : 2.8));
      assert.ok(Math.abs(world.boss.centralDeck.body.bounds.min.y - (phase === 2 ? 520 : 390)) < 1);
      assert.equal(world.bodyById.has('engine-floor'), false);
      const hp = world.combat.hp;
      advance(world, 10, { attack: true, dash: true });
      assert.equal(world.boss.hp, world.boss.maxHp);
      assert.equal(world.combat.hp, hp);
      assert.equal(world.advanceCinematic(), true, 'the single warning completes through the normal advance action');
      assert.equal(world.getState().cinematic.stage, 'release');
      const released = advance(world, .6, {}, state => !state.cinematic);
      assert.equal(released.state.cinematic, null);
      assert.equal(released.state.inputLocked, false);
      const run = JSON.parse(JSON.stringify(world.exportRunState()));
      assert.equal(run.bossProgress.engine, phase);
      assert.ok(run.seenCinematics.includes(`engine-phase-${phase}`));
      const resumed = new PhysicsWorld(Matter, level('engine'), { runState: run });
      try {
        resumed.killPlayer('fixture-lethal-contact');
        const retry = resumed.retryAfterDeath();
        assert.equal(retry.boss.phase, phase);
        assert.equal(retry.combat.hp, 2.5);
        assert.equal(advance(resumed, .3).state.cinematic, null);
        assert.equal(resumed.cinematicQueue.length, 0);
      } finally { resumed.destroy(); }
    }
  } finally { world.destroy(); }
});
