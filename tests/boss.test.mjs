import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const track = JSON.parse(readFileSync(new URL('../music/boss-beats.json', import.meta.url), 'utf8'));
const stage = (extra = {}) => ({
  id: 'boss-test', width: 1800, height: 900, spawn: { x: 300, y: 564 },
  solids: [{ id: 'floor', x: 900, y: 720, w: 1800, h: 200 }], anchors: [], collectibles: [],
  boss: { id: 'engine', x: 900, y: 350, core: { id: 'engine-core', x: 900, y: 350, r: 44 }, maxHp: 6, playerMaxHp: 3, bpm: 120, offset: 0, arena: { left: 400, right: 1400, floorY: 620 } },
  exit: { x: 1690, y: 545, w: 90, h: 150 }, ...extra,
});
const scoredArena = () => {
  const authored = LEVELS.find(level => level.id === 'engine');
  return { ...authored, boss: { ...authored.boss, beatTimes: track.beatTimes, bpm: track.bpm, offset: track.offset, musicDuration: track.duration } };
};
const close = (a, b, tolerance = .01) => assert.ok(Math.abs(a - b) <= tolerance, `${a} versus ${b}`);
function advance(world, seconds, input = {}, hz = 120) {
  const events = [];
  for (let n = 0; n < Math.round(seconds * hz); n++) events.push(...world.update(1 / hz, typeof input === 'function' ? input(n / hz) : input).events);
  return events;
}
// Uses only public player actions; no positions, velocities, HP, or mechanisms
// are assigned. The music clock advances normally, including any audio loop.
function pilot(world, state, { attack = true, nodeId = null } = {}) {
  const boss = state.boss;
  if (boss.defeated) return { move: 1 };
  const next = boss.nodes.find(node => node.id === (nodeId || boss.nodeOrder[boss.nodeProgress]));
  let goal = next?.x ?? boss.core.x - 140;
  if (boss.core.open) goal = boss.core.x - 140;
  else if (next && boss.pistons.some(piston => ['warning', 'dropping'].includes(piston.state) && Math.abs(piston.targetX - next.x) < 48)) {
    goal = next.x + (next.x < boss.x ? 180 : -180);
  }
  for (const piston of boss.pistons) {
    if (['warning', 'dropping'].includes(piston.state) && piston.warningProgress > .5 && Math.abs(state.player.x - piston.targetX) < 85) {
      goal = piston.targetX + (piston.targetX < boss.x ? 180 : -180);
    }
  }
  let move = Math.abs(goal - state.player.x) > 14 ? Math.sign(goal - state.player.x) : 0, reel = 0;
  if (attack && boss.core.open && !world.rope && Math.hypot(state.player.x - boss.core.x, state.player.y - boss.core.y) < 395) world.setGrapple(boss.core.x, boss.core.y);
  if (attack && boss.core.open && world.rope?.targetId === boss.core.id) { move = 0; reel = 1; }
  return { move, reel };
}
function runUntil(world, stop, { seconds = 90, attack = true, nodeId = null, hz = 60, scored = false } = {}) {
  let state = world.getState(); const events = [];
  for (let frame = 0; frame < seconds * hz && !state.dead && !state.won && !stop(state); frame++) {
    const controls = pilot(world, state, { attack, nodeId });
    if (scored) controls.musicTime = world.time + 1 / hz;
    state = world.update(1 / hz, controls); events.push(...state.events);
  }
  return { state, events };
}

test('metadata wait and opening grace prevent an invisible first attack; non-16-beat loops stay continuous', () => {
  const definition = stage();
  definition.boss = { ...definition.boss, beatTimes: [.25, .8, 1.5, 2.1, 2.8], musicDuration: 3.2 };
  const world = new PhysicsWorld(Matter, definition);
  try {
    advance(world, .8, { musicTime: 0 });
    assert.equal(world.getState().boss.waiting, true);
    assert.ok(world.getState().boss.pistons.every(piston => piston.state === 'idle'));
    const before = world.boss.clockAt(3.1), after = world.boss.clockAt(3.3), first = world.boss.clockAt(3.5);
    assert.equal(before.index, 4); assert.equal(after.index, 4);
    assert.ok(after.position > before.position); assert.equal(first.index, 5);
    close(first.phase, .05 / .55, .0001);
    const events = advance(world, 2.95, time => ({ musicTime: time + 1 / 120 }));
    assert.equal(events.some(event => event.type === 'bossWarning' || event.type === 'bossImpact'), false);
    assert.ok(world.boss.timeAtBeat(world.boss.firstWarningBeat) >= 3);
    const later = advance(world, .6, time => ({ musicTime: 2.95 + time + 1 / 120 }));
    assert.equal(later.filter(event => event.type === 'bossWarning').length, 1);
    assert.ok(world.boss.pistons.some(piston => piston.state === 'warning'));
  } finally { world.destroy(); }
});

test('the supplied onset clock is frame-rate independent, but music alone cannot expose the core', () => {
  const beatTimes = Array.from({ length: 40 }, (_, n) => .6 + n * .61 + (n % 2 ? .03 : 0)), outcomes = [];
  for (const hz of [30, 60, 120]) {
    const definition = stage(); definition.boss = { ...definition.boss, beatTimes };
    const world = new PhysicsWorld(Matter, definition);
    try {
      advance(world, 8, time => ({ musicTime: time + 1 / hz }), hz);
      const state = world.getState().boss; outcomes.push(state);
      assert.equal(state.core.open, false); assert.equal(state.hp, 6); assert.equal(state.beatIndex, 12);
    } finally { world.destroy(); }
  }
  close(outcomes[0].cycleBeat, outcomes[1].cycleBeat, .000001); close(outcomes[1].cycleBeat, outcomes[2].cycleBeat, .000001);
});

test('a nearby arm captures one lane for four beats and its massive head falls during the final approach', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 1200, y: 564 } }));
  try {
    advance(world, 3.02);
    const piston = world.boss.pistons.find(head => head.state === 'warning'), capturedX = piston.targetX;
    assert.equal(piston.id.endsWith('-2'), true, 'right target uses the right shoulder');
    const events = advance(world, 1.3, { move: -1 });
    assert.ok(world.player.position.x < capturedX - piston.w / 2 - 40);
    close(piston.targetX, capturedX, .0001); assert.equal(piston.state, 'warning'); close(piston.body.position.y, piston.homeY);
    assert.equal(events.some(event => event.type === 'playerHit'), false);
    advance(world, .4);
    assert.equal(piston.state, 'dropping'); assert.equal(piston.body.isStatic, false);
    assert.ok(Number.isFinite(piston.body.mass) && piston.body.mass > world.player.mass * 10);
    assert.ok(piston.body.position.y > piston.homeY + 20);
    const impact = advance(world, .65).find(event => event.type === 'bossImpact');
    assert.ok(impact); close(impact.targetTime, 5); assert.equal(world.boss.playerHp, 3);
  } finally { world.destroy(); }
});

test('actual floor contact matches soundtrack onsets through the loop boundary and silent fallback', t => {
  const errors = [];
  for (const startTime of [0, 178.5]) {
    const world = new PhysicsWorld(Matter, scoredArena());
    try {
      let state = world.getState(), goal = state.player.x; const impacts = [];
      for (let frame = 0; frame < (startTime ? 8 : 26) * 120; frame++) {
        const warning = state.boss.pistons.find(piston => piston.state === 'warning');
        if (warning) goal = warning.targetX < 600 ? 950 : 200;
        const move = Math.abs(goal - state.player.x) > 15 ? Math.sign(goal - state.player.x) : 0;
        state = world.update(1 / 120, { move, musicTime: startTime + (frame + 1) / 120 });
        for (const event of state.events.filter(event => event.type === 'bossImpact')) {
          impacts.push(event); errors.push(event.musicTime - event.targetTime);
          assert.ok(Math.abs(event.musicTime - event.targetTime) <= .05, `impact ${event.musicTime} must match onset ${event.targetTime}`);
          const body = world.boss.pistons.find(piston => piston.id === event.pistonId).body;
          const bottom = Math.max(...body.vertices.map(vertex => vertex.y));
          assert.ok(bottom >= 619.5 && bottom < 621, 'impact is actual material reaching the floor');
        }
      }
      assert.ok(impacts.length >= (startTime ? 1 : 3)); assert.equal(state.boss.playerHp, 3);
      if (startTime) assert.ok(impacts[0].beatIndex >= track.beatTimes.length);
    } finally { world.destroy(); }
  }
  const fallback = new PhysicsWorld(Matter, stage());
  try {
    advance(fallback, 3.05);
    const impact = advance(fallback, 2.4, { move: 1 }).find(event => event.type === 'bossImpact');
    assert.ok(impact); assert.ok(Math.abs(impact.musicTime - 5) <= .05);
  } finally { fallback.destroy(); }
  t.diagnostic(`Physical-floor onset errors: ${errors.map(value => `${(value * 1000).toFixed(2)} ms`).join(', ')}.`);
});

test('actual piston contact knocks the player back, grants immunity, kills at zero HP and resets cleanly', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 900, y: 564 }, checkpoints: [{ id: 'lantern', x: 900, y: 565, w: 80, h: 110 }] }));
  try {
    advance(world, .6, { musicTime: .1 });
    // Contact fixture only. Victory tests never directly move bodies or set HP.
    const piston = world.boss.pistons[0];
    const contact = () => {
      Matter.Body.setStatic(piston.body, false); piston.targetX = world.player.position.x;
      Matter.Body.setPosition(piston.body, { x: piston.targetX, y: world.player.position.y - 54 });
      Matter.Body.setVelocity(piston.body, { x: 0, y: 14 }); piston.state = 'dropping';
      return world.update(1 / 120, { musicTime: .1 });
    };
    let state = contact();
    assert.equal(state.boss.playerHp, 2); assert.equal(state.events.filter(event => event.type === 'playerHit').length, 1);
    assert.ok(Math.abs(world.player.velocity.x) > 8 && world.player.velocity.y < -5); assert.ok(state.boss.invulnerableFor > 1.25);
    contact(); assert.equal(world.boss.playerHp, 2);
    advance(world, 1.35, { musicTime: .1 }); contact(); assert.equal(world.boss.playerHp, 1);
    advance(world, 1.35, { musicTime: .1 }); state = contact();
    assert.equal(state.boss.playerHp, 0); assert.equal(state.dead, true); assert.ok(state.events.some(event => event.type === 'death'));
    state = world.reset({ checkpoint: true });
    assert.equal(state.boss.playerHp, 3); assert.equal(state.boss.hp, 6); assert.equal(state.boss.phase, 1);
    assert.equal(state.boss.core.open, false); assert.equal(state.boss.nodeProgress, 0); assert.equal(state.dead, false); assert.equal(state.boss.waiting, true);
  } finally { world.destroy(); }
});

test('only an overloaded core can be grabbed; a sustained real pull spends the opening and rearms the other node', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 600, y: 564 } }));
  try {
    advance(world, .5);
    assert.equal(world.getState().anchors.some(anchor => anchor.id === 'engine-core'), false); assert.equal(world.setGrapple(900, 350), false);
    const opened = runUntil(world, state => state.boss.core.open, { attack: false, seconds: 10 });
    assert.equal(opened.state.boss.nodeReady, true); assert.equal(opened.events.filter(event => event.type === 'bossNodeCharge').length, 1);
    assert.equal(opened.state.boss.pressure, 0); assert.equal(opened.state.anchors.some(anchor => anchor.id === 'engine-core'), true);
    assert.equal(world.setGrapple(900, 350), true);
    advance(world, .2); assert.equal(world.boss.hp, 6, 'attachment alone is insufficient');
    const events = advance(world, .8, { reel: 1 });
    assert.equal(world.boss.hp, 5); assert.equal(events.filter(event => event.type === 'bossHit').length, 1);
    assert.equal(world.boss.core.open, false); assert.equal(world.getState().rope, null); assert.equal(world.setGrapple(900, 350), false);
    assert.equal(world.boss.nodes.find(node => node.next).x, 1200); assert.equal(world.boss.pressure, 1);
    advance(world, .3, { reel: 1 }); assert.equal(world.boss.hp, 5);
  } finally { world.destroy(); }
});

test('an overload staggers attacks for four music beats; its core stays open while later attacks resume', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 600, y: 564 } }));
  try {
    const opened = runUntil(world, state => state.boss.core.open, { attack: false, seconds: 10 });
    const stagger = opened.events.find(event => event.type === 'bossStagger'), impact = opened.events.find(event => event.type === 'bossImpact');
    assert.ok(stagger && impact); close(stagger.untilMusicTime, world.boss.timeAtBeat(impact.beatIndex + 4), .0001);
    while (world.time < stagger.untilMusicTime - .05) {
      const state = world.update(1 / 120);
      assert.equal(state.boss.staggered, true);
      assert.ok(state.boss.pistons.every(piston => !['warning', 'dropping', 'holding'].includes(piston.state)));
      assert.ok(state.boss.steamJets.every(jet => !jet.active && !jet.warmup)); assert.equal(state.boss.core.open, true);
    }
    const later = runUntil(world, state => state.events.some(event => event.type === 'bossWarning'), { attack: false, seconds: 8 });
    assert.equal(later.state.boss.staggered, false); assert.equal(later.state.boss.core.open, true); assert.equal(later.state.boss.hp, 6);
    assert.ok(later.events.some(event => event.type === 'bossWarning'), 'holding an exposed core cannot freeze the battle forever');
  } finally { world.destroy(); }
});

test('a music seek cannot create an unannounced strike or bypass the physical overload requirement', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 760, y: 564 } }));
  try {
    advance(world, .5); const seek = world.update(1 / 60, { musicTime: 6.1 });
    assert.ok(seek.boss.pistons.every(piston => piston.state === 'idle'));
    assert.equal(seek.events.some(event => event.type === 'bossImpact'), false); assert.equal(seek.boss.core.open, false);
    assert.equal(world.setGrapple(900, 350), false);
  } finally { world.destroy(); }
});

test('steam has a pressure warning and a nonlethal physical push during its scored interval', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 580, y: 564 } }));
  try {
    advance(world, .5); const warning = world.update(1 / 60, { musicTime: 2.7 }), vent = warning.boss.steamJets[0];
    assert.equal(vent.active, false); assert.equal(vent.warmup, true); assert.ok(vent.pressure >= .65);
    const startX = world.player.position.x;
    advance(world, .7, time => ({ musicTime: 3.1 + time }));
    assert.ok(world.player.position.x > startX + 25); assert.equal(world.boss.playerHp, 3);
    const quiet = world.update(1 / 60, { musicTime: 5.1 }); assert.equal(quiet.boss.steamJets.some(jet => jet.active), false);
  } finally { world.destroy(); }
});

test('a grazing head cannot charge a node; striking the unmarked node only resets pressure', () => {
  for (const x of [695, 1200]) {
    const world = new PhysicsWorld(Matter, stage({ spawn: { x, y: 564 } }));
    try {
      advance(world, 3.05); const events = advance(world, 2.5, { move: x < 900 ? -1 : 1 });
      assert.ok(events.some(event => event.type === 'bossImpact')); assert.equal(events.some(event => event.type === 'bossNodeCharge'), false);
      assert.equal(world.boss.nodeProgress, 0); assert.equal(world.boss.core.open, false); assert.equal(world.boss.playerHp, 3);
      assert.equal(events.some(event => event.type === 'bossNodeWrong'), x === 1200);
    } finally { world.destroy(); }
  }
});

test('standing at either edge or repeatedly firing a cable cannot bypass the overload puzzle', () => {
  for (const x of [150, 760, 1650]) {
    const world = new PhysicsWorld(Matter, stage({ spawn: { x, y: 564 } }));
    try {
      let state = world.getState();
      for (let frame = 0; frame < 25 * 60 && !state.dead; frame++) {
        assert.equal(world.setGrapple(900, 350), false); state = world.update(1 / 60, { reel: 1 });
      }
      assert.equal(state.boss.hp, 6); assert.equal(state.boss.nodeProgress, 0); assert.equal(state.boss.core.open, false); assert.equal(state.won, false);
      assert.equal(state.dead, true, 'neither edge is a permanently safe camp');
    } finally { world.destroy(); }
  }
});

test('the exit remains locked until the engine is actually defeated', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 1690, y: 564 } }));
  try { advance(world, .5); assert.equal(world.boss.hp, 6); assert.equal(world.won, false); }
  finally { world.destroy(); }
});

test('normal inputs lure eight material node strikes, counterattack six times, survive all phases and reach the authored exit', t => {
  const world = new PhysicsWorld(Matter, scoredArena());
  try {
    let state = world.getState(), frame = 0;
    const phases = new Set(), warningArms = new Set(), hits = [], charges = [], warnings = [];
    for (; frame < 180 * 60 && !state.dead && !state.won; frame++) {
      phases.add(state.boss.phase);
      state = world.update(1 / 60, { ...pilot(world, state), musicTime: (frame + 1) / 60 });
      for (const event of state.events) {
        if (event.type === 'bossHit') hits.push(event);
        if (event.type === 'bossNodeCharge') charges.push(event);
        if (event.type === 'bossWarning') { warnings.push(event); warningArms.add(event.pistonId); }
        assert.notEqual(event.type, 'bossNodeWrong');
      }
    }
    assert.equal(state.dead, false); assert.equal(state.boss.hp, 0); assert.equal(state.boss.defeated, true); assert.equal(state.won, true);
    assert.equal(hits.length, 6); assert.equal(charges.length, 8);
    assert.deepEqual(charges.map(event => event.total), [1, 1, 1, 1, 2, 2, 2, 2]);
    assert.deepEqual([...phases], [1, 2, 3]); assert.equal(warningArms.size, 2);
    assert.ok(warnings.some(event => event.phase === 2) && warnings.some(event => event.phase === 3));
    assert.equal(state.boss.playerHp, 3); assert.ok(state.player.x > 1600);
    assert.ok(state.boss.pistons.every(piston => piston.state === 'idle' && Math.abs(piston.y - piston.homeY) < 1));
    t.diagnostic(`Eight material node impacts, six cable pulls, three phases and exit in ${(frame / 60).toFixed(2)}s; health ${state.boss.playerHp}/3.`);
  } finally { world.destroy(); }
});

test('final-phase node progress persists, and striking the wrong physical node resets the ordered sequence', () => {
  const world = new PhysicsWorld(Matter, scoredArena());
  try {
    const reached = runUntil(world, state => state.boss.phase === 3, { scored: true }); assert.equal(reached.state.boss.hp, 2);
    const firstId = reached.state.boss.nodeOrder[0];
    const first = runUntil(world, state => state.boss.nodeProgress === 1, { attack: false, nodeId: firstId, scored: true });
    assert.equal(first.state.boss.nodeProgress, 1); assert.equal(first.state.boss.pressure, .5); assert.equal(first.state.boss.core.open, false);
    let waiting = first.state;
    const savedCycle = waiting.boss.cycleIndex;
    for (let frame = 0; frame < 12 * 60 && waiting.boss.cycleIndex === savedCycle; frame++) {
      const move = Math.abs(200 - waiting.player.x) > 14 ? Math.sign(200 - waiting.player.x) : 0;
      waiting = world.update(1 / 60, { move, musicTime: world.time + 1 / 60 });
      assert.equal(waiting.boss.nodeProgress, 1, 'partial pressure discharge survives across the next musical phrase');
    }
    assert.ok(waiting.boss.cycleIndex > savedCycle);
    const wrong = runUntil(world, state => state.events.some(event => event.type === 'bossNodeWrong'), { attack: false, nodeId: firstId, scored: true, seconds: 18 });
    assert.ok(wrong.events.some(event => event.type === 'bossNodeWrong'));
    assert.equal(wrong.state.boss.nodeProgress, 0); assert.equal(wrong.state.boss.pressure, 1); assert.equal(wrong.state.boss.hp, 2);
    assert.equal(wrong.state.boss.playerHp, 3, 'sequence failure itself is not a damage source'); assert.equal(wrong.state.boss.nodeFailed, true);
  } finally { world.destroy(); }
});
