import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { createEscapeLevel, ESCAPE_ID } from '../game-escape.js';

const initialRun = () => ({ hp: 2.5, maxHp: 5, parts: 11, repairKits: 2, capacitors: 0, bossProgress: { engine: 3 }, seenCinematics: ['engine-intro', 'engine-phase-2', 'engine-phase-3'] });
// This pilot uses the visible floor/gap boundaries and ordinary movement and
// jump input. It never moves a body, overrides health or deletes a hazard.
function runInput(state, level) {
  const p = state.player;
  const gap = level.escape.holes.filter(([a, b]) => !level.fragiles.some(f => f.x > a && f.x < b)).find(([a]) => p.x < a + 20 && a - p.x < 105);
  const block = level.solids.find(body => body.id.startsWith('escape-rubble') && p.x < body.x && body.x - p.x < 122);
  return { move: 1, jump: !!(p.grounded && (gap || block)) };
}
const makeWorld = (difficulty = 'normal') => new PhysicsWorld(Matter, createEscapeLevel(), { difficulty, runState: initialRun() });

test('the aftermath is independent of chapter records and has an unobstructed grounded final threshold', () => {
  const level = createEscapeLevel();
  assert.equal(level.id, ESCAPE_ID);
  assert.equal(LEVELS.some(item => item.id === ESCAPE_ID), false);
  assert.equal(level.boss, undefined);
  assert.equal(level.collectibles.length, 0);
  assert.equal(level.checkpoints.length, 0);
  assert.equal(level.exit.y + level.exit.h / 2, 620);
  assert.ok(level.solids.some(body => body.x - body.w / 2 < level.exit.x - 40 && body.x + body.w / 2 > level.exit.x + 40 && body.y - body.h / 2 === 620));
  const other = createEscapeLevel();
  level.escape.drops[0].x = -1;
  assert.notEqual(other.escape.drops[0].x, -1, 'new attempts own their authored data');
});

for (const difficulty of ['easy', 'normal', 'hard']) for (const hz of [30, 60, 144]) {
  test(`${difficulty} ${hz} Hz: ordinary movement escapes all three sections from the real spawn`, t => {
    const world = makeWorld(difficulty), level = world.level;
    let state = world.getState(), maxDebris = 0, maxDistance = 0, previous = state.player, previousFront = state.escape.frontX, previousTime = 0;
    const events = [], stages = new Set([state.escape.stage]);
    try {
      for (let frame = 0; frame < hz * 65 && !state.dead && !state.won; frame++) {
        state = world.update(1 / hz, runInput(state, level));
        events.push(...state.events);
        stages.add(state.escape.stage);
        maxDebris = Math.max(maxDebris, state.escape.debris.length);
        maxDistance = Math.max(maxDistance, Math.hypot(state.player.x - previous.x, state.player.y - previous.y));
        assert.ok(state.escape.frontX >= previousFront && state.escape.frontX - previousFront < 600 * (state.time - previousTime) + .1, 'the visible collapse front advances continuously on fixed physics steps');
        previous = state.player; previousFront = state.escape.frontX; previousTime = state.time;
      }
      assert.equal(state.dead, false);
      assert.equal(state.won, true, `stopped at ${state.player.x},${state.player.y}`);
      assert.equal(state.player.grounded, true);
      assert.ok(Math.abs(state.player.y - 597.117) < .25);
      assert.deepEqual([...stages], [1, 2, 3]);
      assert.ok(state.time > 30 && state.time < 45, 'a clean run lasts roughly half a minute without artificial waiting');
      assert.equal(state.combat.hp, 2.5, 'all required jumps can be cleared without forced damage');
      assert.ok(maxDistance < 1100 * Math.max(1 / hz, 1 / 120), 'only ordinary simulated movement');
      assert.ok(maxDebris <= 8);
      assert.ok(events.filter(event => event.type === 'escapeWarning').length >= 14);
      assert.ok(events.filter(event => event.type === 'escapeImpact').length >= 13);
      assert.ok(events.filter(event => event.type === 'break').length >= 22, 'the bridges actually lose physical support behind the runner');
      assert.ok(world.bodies.length < level.solids.length, 'old collapsing floor tiles are removed from physics');
      assert.deepEqual(world.exportRunState().bossProgress, { engine: 3 });
      assert.equal(world.combat.inventory.parts, 11);
      assert.equal(world.combat.inventory.repairKits, 2);
      const wonFrame = state.escape;
      world.update(5, { move: -1 });
      assert.deepEqual(world.getState().escape, wonFrame, 'the door transition freezes the completed collapse');
      t.diagnostic(`Input-only Matter route: ${state.time.toFixed(2)} seconds, HP ${state.combat.hp}; not a browser playthrough.`);
    } finally { world.destroy(); }
  });
}

for (const difficulty of ['easy', 'normal', 'hard']) test(`${difficulty}: loose parts are visible, warn, fall physically and cause at most one contact hit`, () => {
  const world = makeWorld(difficulty);
  let state = world.getState(), warningAt, firstDropAt, hitAt, impactAt, hitCount = 0, previousY;
  let sawAcceleration = false, sawLanded = false;
  try {
    assert.equal(state.escape.hangings.length, 15);
    for (let frame = 0; frame < 5 * 120 && !state.dead; frame++) {
      const dx = 840 - state.player.x;
      state = world.update(1 / 120, { move: Math.abs(dx) > 4 ? Math.sign(dx) : 0 });
      for (const event of state.events) {
        if (event.type === 'escapeWarning' && event.id === 'escape-drop-0') warningAt = event.time;
        if (event.type === 'playerHit' && event.source === 'debris') { hitCount++; hitAt = event.time; }
        if (event.type === 'escapeImpact' && event.id === 'escape-drop-0') impactAt = event.time;
      }
      const item = state.escape.debris.find(part => part.id === 'escape-drop-0');
      if (item) {
        firstDropAt ??= state.time;
        if (previousY !== undefined && !item.landed && item.y - previousY > 4) sawAcceleration = true;
        previousY = item.y;
        sawLanded ||= item.landed;
      }
      if (state.time < (warningAt ?? Infinity) + 1.14) assert.equal(hitCount, 0);
    }
    assert.ok(firstDropAt - warningAt >= 1.14, 'even hard mode gives at least 1.15 seconds before detachment');
    assert.ok(hitAt - firstDropAt > .55, 'a detached component still has a real fall before contact');
    assert.ok(impactAt > hitAt);
    assert.equal(sawAcceleration, true);
    assert.equal(sawLanded, true);
    assert.equal(hitCount, 1, 'settled parts do not repeatedly damage or pin the player');
    assert.equal(state.combat.hp, difficulty === 'easy' ? 2 : 1.5);
    assert.equal(state.escape.debris.some(item => item.id === 'escape-drop-0'), false, 'settled debris is cleaned up');
  } finally { world.destroy(); }
});

test('pause samples freeze the front, hanging warnings, bridge supports and debris together', () => {
  const world = makeWorld();
  try {
    let state = world.getState();
    while (state.time < 2.65) state = world.update(1 / 60, runInput(state, world.level));
    assert.ok(state.escape.debris.length > 0);
    const before = structuredClone(state.escape), position = { ...state.player };
    for (let n = 0; n < 60; n++) world.update(0, {});
    assert.deepEqual(world.getState().escape, before);
    assert.deepEqual(world.getState().player, position);
  } finally { world.destroy(); }
});

test('being overtaken retries the escape with half health, persistent inventory and no boss replay', () => {
  const world = makeWorld();
  try {
    let state = world.getState();
    for (let frame = 0; frame < 12 * 60 && !state.dead; frame++) state = world.update(1 / 60, {});
    assert.equal(state.dead, true);
    assert.equal(state.death.source, 'collapse');
    assert.ok(state.time > 3.5, 'the player has a visible opening grace period');
    const deadEscape = structuredClone(state.escape);
    world.update(1, { move: 1 });
    assert.deepEqual(world.getState().escape, deadEscape);
    state = world.retryAfterDeath();
    assert.equal(world.level.id, ESCAPE_ID);
    assert.equal(state.boss, null);
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 2.5);
    assert.equal(state.player.x, world.level.spawn.x);
    assert.equal(state.escape.elapsed, 0);
    assert.equal(state.escape.frontX, -320);
    assert.equal(state.escape.hangings.length, 15);
    assert.equal(state.escape.debris.length, 0);
    assert.equal(world.combat.inventory.parts, 11);
    assert.equal(world.combat.inventory.repairKits, 2);
    assert.deepEqual(world.exportRunState().bossProgress, { engine: 3 });
  } finally { world.destroy(); }
});

test('missing an authored jump remains a real fall and restarts only the escape', () => {
  const world = makeWorld();
  try {
    let state = world.getState();
    for (let frame = 0; frame < 10 * 60 && !state.dead; frame++) {
      // Jump the single earlier beam, then deliberately walk into the gap.
      const p = state.player;
      state = world.update(1 / 60, { move: 1, jump: p.grounded && p.x > 930 && p.x < 1060 });
    }
    assert.equal(state.dead, true);
    assert.ok(['pit', 'fall'].includes(state.death.source));
    state = world.retryAfterDeath();
    assert.equal(state.escape.elapsed, 0);
    assert.equal(state.combat.hp, 2.5);
    assert.equal(state.boss, null);
  } finally { world.destroy(); }
});

test('elapsed time alone never kills a player who remains ahead of the visible collapse', () => {
  const world = makeWorld();
  try {
    // Isolate this rule from the route: no body, health or hazard is moved.
    world.escape.elapsed = 100;
    const state = world.update(1 / 120, { move: 1 });
    assert.equal(state.escape.remaining, 0);
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 2.5);
    assert.ok(state.player.x > state.escape.frontX + 24);
  } finally { world.destroy(); }
});

test('the first overhead ring offers a real grapple crossing without requiring a new control', () => {
  const world = makeWorld();
  try {
    let state = world.getState(), attached = false, released = false, landed = false;
    for (let frame = 0; frame < 10 * 60 && !state.dead && !landed; frame++) {
      const p = state.player;
      let jump = p.grounded && p.x > 930 && p.x < 1060;
      if (!attached && p.x > 1760) { attached = world.setGrapple(1980, 315); jump = true; }
      if (attached && !released && p.x > 2030) { world.releaseGrapple(); released = true; }
      state = world.update(1 / 60, { move: 1, jump });
      landed = released && state.player.grounded && state.player.x > 2080;
    }
    assert.equal(attached, true);
    assert.equal(released, true);
    assert.equal(landed, true);
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 2.5);
    assert.ok(Math.abs(state.player.y - 597.117) < .25);
  } finally { world.destroy(); }
});
