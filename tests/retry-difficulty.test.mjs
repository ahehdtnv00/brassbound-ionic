import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { normaliseRunState } from '../game-run.js';
import { LEVELS } from '../levels.js';

const room = extra => ({ id: 'retry-room', width: 1000, height: 900, spawn: { x: 100, y: 590 }, solids: [{ id: 'floor', x: 500, y: 670, w: 1000, h: 100 }], checkpoints: [{ id: 'far-lamp', x: 700, y: 565 }], ...extra });
const step = (world, seconds = .3, input = {}) => { let state; for (let i = 0; i < seconds * 120; i++) state = world.update(1 / 120, input); return state; };

test('every lethal retry ignores a one-heart lantern and restores exactly half health at the authored entry', () => {
  const world = new PhysicsWorld(Matter, room(), { runState: { hp: 1, maxHp: 5 } });
  try {
    Matter.Body.setPosition(world.player, { x: 700, y: 590 });
    step(world);
    assert.equal(world.checkpoint.id, 'far-lamp');
    assert.equal(world.checkpointRunState.hp, 1);
    for (let attempt = 0; attempt < 4; attempt++) {
      assert.equal(world.killPlayer('contact'), true);
      assert.equal(world.combat.hp, 0);
      const state = world.reset({ checkpoint: true });
      assert.equal(state.dead, false);
      assert.equal(state.combat.hp, 2.5);
      assert.equal(state.player.x, 100);
      assert.equal(state.checkpoint, null);
      step(world, 1.5);
      assert.equal(world.combat.damagePlayer({ damage: 3 }), true, 'retry immunity expires and the next lethal hit is real');
      assert.equal(world.dead, true);
      world.retryAfterDeath();
    }
  } finally { world.destroy(); }
});

test('half-heart health survives room transfers, JSON saves and resource restoration without rounding up', () => {
  const run = normaliseRunState({ hp: 2.5, maxHp: 5, difficulty: 'easy' });
  assert.equal(run.hp, 2.5);
  const world = new PhysicsWorld(Matter, room(), { runState: JSON.parse(JSON.stringify(run)) });
  try {
    assert.equal(world.combat.hp, 2.5);
    world.applyRunState(world.exportRunState());
    assert.equal(world.combat.hp, 2.5);
    assert.equal(world.difficulty.id, 'easy');
  } finally { world.destroy(); }
});

test('three difficulties change damage and recovery, while every retry still restores fifty percent', () => {
  const observations = [];
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const world = new PhysicsWorld(Matter, room(), { difficulty });
    try {
      step(world);
      world.combat.damagePlayer({ damage: 1 });
      observations.push({ difficulty, hp: world.combat.hp, immunity: world.combat.invulnerableUntil - world.time, parry: world.difficulty.parryWindow });
      world.killPlayer();
      assert.equal(world.retryAfterDeath().combat.hp, 2.5);
    } finally { world.destroy(); }
  }
  assert.deepEqual(observations.map(item => item.hp), [4.5, 4, 4]);
  assert.ok(observations[0].immunity > observations[1].immunity && observations[1].immunity > observations[2].immunity);
  assert.ok(observations[0].parry > observations[1].parry && observations[1].parry > observations[2].parry);
});

test('earned parts purchase real supplies and cannot be collected again after death or reload', () => {
  const level = room({ collectibles: [1, 2, 3].map(n => ({ id: `part-${n}`, x: 100 + n, y: 590 })) });
  const world = new PhysicsWorld(Matter, level, { runState: { hp: 2 } });
  let resumed;
  try {
    step(world);
    assert.equal(world.exportRunState().parts, 3);
    assert.deepEqual(world.purchaseUpgrade('repair'), { ok: true, id: 'repair', cost: 3 });
    assert.equal(world.combat.inventory.repairKits, 1);
    assert.equal(world.combat.useRepairKit(), true);
    assert.equal(world.combat.hp, 4);
    world.killPlayer(); world.retryAfterDeath(); step(world);
    assert.equal(world.exportRunState().parts, 0);
    assert.equal(world.combat.inventory.repairKits, 0, 'the consumed purchased kit is not restored on death');
    assert.equal(world.collected.size, 3);
    resumed = new PhysicsWorld(Matter, level, { runState: JSON.parse(JSON.stringify(world.exportRunState())) });
    step(resumed);
    assert.equal(resumed.exportRunState().parts, 0);
    assert.equal(resumed.purchaseUpgrade('repair').ok, false);
  } finally { world.destroy(); resumed?.destroy(); }
});

test('a health upgrade changes future half-health retries and an old checkpoint cannot refund a purchase', () => {
  const world = new PhysicsWorld(Matter, room(), { runState: { hp: 1, parts: 10 } });
  try {
    Matter.Body.setPosition(world.player, { x: 700, y: 590 }); step(world);
    const old = JSON.parse(JSON.stringify(world.exportCheckpoint()));
    assert.equal(world.purchaseUpgrade('heart').ok, true);
    assert.equal(world.combat.maxHp, 6);
    assert.equal(world.exportRunState().parts, 4);
    world.restoreCheckpoint(old);
    assert.equal(world.exportRunState().parts, 4);
    assert.equal(world.combat.maxHp, 6);
    world.killPlayer();
    assert.equal(world.retryAfterDeath().combat.hp, 3);
  } finally { world.destroy(); }
});

for (const phase of [2, 3]) test(`boss phase ${phase} survives death, save/load and an older phase-one checkpoint`, () => {
  const level = LEVELS.find(item => item.id === 'engine');
  const world = new PhysicsWorld(Matter, level);
  let resumed, fresh;
  try {
    world.boss.resumePhase(phase);
    world.combat.hp = 1;
    world.killPlayer('boss');
    const retry = world.reset({ checkpoint: true });
    assert.equal(retry.boss.phase, phase);
    assert.equal(retry.combat.hp, 2.5);
    assert.equal(retry.checkpoint, null);
    assert.equal(retry.boss.hp, phase === 2 ? retry.boss.heartMaxHp : retry.boss.crownMaxHp, 'a new phase attempt restores that phase, not a wounded final hit');
    const saved = JSON.parse(JSON.stringify(world.exportRunState()));
    resumed = new PhysicsWorld(Matter, level, { runState: saved });
    resumed.restoreCheckpoint({ anchor: 'entry', checkpoint: null, runState: { hp: 1, bossProgress: { engine: 1 } }, collected: [] });
    assert.equal(resumed.boss.phase, phase);
    assert.equal(resumed.exportRunState().bossProgress.engine, phase);
    assert.ok(resumed.getState().boss.arena.blocks.length > 0);
    fresh = new PhysicsWorld(Matter, level);
    assert.equal(fresh.boss.phase, 1);
    assert.equal(fresh.boss.stage, 'intro');
  } finally { world.destroy(); resumed?.destroy(); fresh?.destroy(); }
});
