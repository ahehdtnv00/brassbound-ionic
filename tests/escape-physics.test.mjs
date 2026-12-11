import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { createEscapeLevel, ESCAPE_ID, ESCAPE_DEBRIS_LIMIT } from '../game-escape.js';

const initialRun = () => ({ hp: 2.5, maxHp: 5, parts: 11, repairKits: 2, capacitors: 0, bossProgress: { engine: 3 }, seenCinematics: ['engine-intro', 'engine-phase-2', 'engine-phase-3'] });
// This pilot uses the visible floor/gap boundaries and ordinary movement and
// jump input. It never moves a body, overrides health or deletes a hazard.
function runInput(state, level) {
  const p = state.player;
  const gap = level.escape.gaps.find(([a]) => p.x < a + 20 && a - p.x < 105);
  const block = level.solids.find(body => !body.id.startsWith('wall-') && body.x + body.w / 2 > p.x && body.x - body.w / 2 > p.x - 18
    && body.x - body.w / 2 - p.x < 90 && body.y - body.h / 2 < p.y + 23 - 12);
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
    const sectionStats = [1, 2, 3].map(() => ({ first: null, last: 0, drops: 0, airborne: 0, live: 0, nearestFront: Infinity }));
    try {
      for (let frame = 0; frame < hz * 85 && !state.dead && !state.won; frame++) {
        state = world.update(1 / hz, runInput(state, level));
        events.push(...state.events);
        stages.add(state.escape.stage);
        const stats = sectionStats[state.escape.stage - 1];
        stats.first ??= state.time; stats.last = state.time;
        stats.airborne = Math.max(stats.airborne, state.escape.debris.filter(item => !item.landed).length);
        stats.live = Math.max(stats.live, state.escape.debris.length);
        stats.nearestFront = Math.min(stats.nearestFront, state.player.x - state.escape.frontX);
        for (const event of state.events) if (event.type === 'escapeDrop') sectionStats[event.stage - 1].drops++;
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
      assert.ok(state.time > 55 && state.time < 70, 'a clean run lasts about a minute without artificial waiting');
      assert.equal(state.combat.hp, 2.5, 'all required jumps can be cleared without forced damage');
      assert.ok(maxDistance < 1100 * Math.max(1 / hz, 1 / 120), 'only ordinary simulated movement');
      assert.ok(maxDebris <= ESCAPE_DEBRIS_LIMIT);
      assert.deepEqual(sectionStats.map(item => item.drops), [30, 50, 105]);
      assert.ok(sectionStats[1].airborne > sectionStats[0].airborne && sectionStats[2].airborne > sectionStats[1].airborne, 'simultaneously falling real parts increase by section');
      const density = sectionStats.map(item => item.drops / (item.last - item.first));
      assert.ok(density[1] > density[0] * 1.25 && density[2] > density[1] * 1.65, 'the collapse accelerates rather than only stretching the same room');
      assert.ok(sectionStats[2].nearestFront < 300 && sectionStats[2].nearestFront > 150, 'late rear collapse stays visibly close with input slack');
      assert.ok(events.filter(event => event.type === 'escapeWarning').length >= 185);
      assert.ok(events.filter(event => event.type === 'escapeImpact').length >= 120);
      assert.ok(events.filter(event => event.type === 'break').length >= 68, 'the bridges actually lose physical support behind the runner');
      assert.ok(events.some(event => event.type === 'escapeChain'));
      assert.equal(state.escape.chains[0].progress, 1);
      assert.equal(world.fragiles.length, 0, 'fallen bridge supports are also cleaned out of physics');
      assert.ok(world.bodies.length < level.solids.length, 'old collapsing floor tiles are removed from physics');
      assert.deepEqual(world.exportRunState().bossProgress, { engine: 3 });
      assert.equal(world.combat.inventory.parts, 11);
      assert.equal(world.combat.inventory.repairKits, 2);
      const wonFrame = state.escape;
      world.update(5, { move: -1 });
      assert.deepEqual(world.getState().escape, wonFrame, 'the door transition freezes the completed collapse');
      t.diagnostic(`Input-only Matter route: ${state.time.toFixed(2)}s, HP ${state.combat.hp}; real airborne concurrency ${sectionStats.map(item => item.airborne).join('/')}; parts/s ${density.map(value => value.toFixed(2)).join('/')}. Not a browser playthrough.`);
    } finally { world.destroy(); }
  });
}

for (const difficulty of ['easy', 'normal', 'hard']) test(`${difficulty}: loose parts are visible, warn, fall physically and cause at most one contact hit`, () => {
  const world = makeWorld(difficulty);
  let state = world.getState(), warningAt, firstDropAt, hitAt, impactAt, hitCount = 0, previousY;
  let sawAcceleration = false, sawLanded = false;
  try {
    assert.equal(state.escape.hangings.length, 185);
    for (let frame = 0; frame < 4.5 * 120 && !state.dead; frame++) {
      const dx = 840 - state.player.x;
      state = world.update(1 / 120, { move: Math.abs(dx) > 4 ? Math.sign(dx) : 0 });
      for (const event of state.events) {
        if (event.type === 'escapeWarning' && event.id === 'escape-cluster-0-0-part-0') warningAt = event.time;
        if (event.type === 'playerHit' && event.source === 'debris') { hitCount++; hitAt = event.time; }
        if (event.type === 'escapeImpact' && event.id === 'escape-cluster-0-0-part-0') impactAt = event.time;
      }
      const item = state.escape.debris.find(part => part.id === 'escape-cluster-0-0-part-0');
      if (item) {
        firstDropAt ??= state.time;
        if (previousY !== undefined && !item.landed && item.y - previousY > 4) sawAcceleration = true;
        previousY = item.y;
        sawLanded ||= item.landed;
      }
      if (state.time < (warningAt ?? Infinity) + 1.04) assert.equal(hitCount, 0);
    }
    assert.ok(firstDropAt - warningAt >= 1.04, 'even hard mode gives at least 1.05 seconds before detachment');
    assert.ok(hitAt - firstDropAt > .35 && hitAt - firstDropAt < .65, 'a detached component falls quickly through actual physical space');
    assert.ok(impactAt > hitAt);
    assert.equal(sawAcceleration, true);
    assert.equal(sawLanded, true);
    assert.equal(hitCount, 1, 'settled parts do not repeatedly damage or pin the player');
    assert.equal(state.combat.hp, difficulty === 'easy' ? 2 : 1.5);
    assert.equal(state.escape.debris.some(item => item.id === 'escape-cluster-0-0-part-0'), false, 'settled debris is cleaned up');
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
    assert.equal(state.escape.hangings.length, 185);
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

for (const difficulty of ['easy', 'normal', 'hard']) test(`${difficulty}: brief releases after landings still leave a fair escape route`, t => {
  const world = makeWorld(difficulty);
  let state = world.getState(), wasGrounded = false, releaseUntil = 0, releases = 0, hits = 0;
  try {
    for (let frame = 0; frame < 85 * 60 && !state.dead && !state.won; frame++) {
      if (state.player.grounded && !wasGrounded && state.time > 1) { releaseUntil = state.time + .13; releases++; }
      wasGrounded = state.player.grounded;
      state = world.update(1 / 60, state.time < releaseUntil ? {} : runInput(state, world.level));
      hits += state.events.filter(event => event.type === 'playerHit').length;
    }
    assert.equal(state.dead, false);
    assert.equal(state.won, true);
    assert.ok(releases >= 19, 'landing input changes are exercised throughout the route');
    assert.ok(state.time > 63 && state.time < 70);
    assert.ok(state.combat.hp >= 1.5, 'one mistimed impact is recoverable at half starting health');
    assert.ok(hits <= 1);
    assert.equal(world.combat.inventory.repairKits, 2, 'the route does not require spending a kit');
    t.diagnostic(`${releases} actual 0.13s input releases: ${state.time.toFixed(2)}s, HP ${state.combat.hp}; not a browser playthrough.`);
  } finally { world.destroy(); }
});

test('the final bridge tears away in sequence even when its panels were not stepped on', () => {
  const level = createEscapeLevel();
  // Isolate the set-piece from the full traversal: the actor starts on the
  // permanent far bank, while every final bridge panel is still untouched.
  level.spawn = { x: 22550, y: 594 };
  const world = new PhysicsWorld(Matter, level, { runState: initialRun() });
  try {
    let state = world.getState();
    const breaks = [];
    for (let frame = 0; frame < 12 * 60 && !state.dead; frame++) {
      state = world.update(1 / 60, {});
      for (const event of state.events) if (event.type === 'break' && event.id.startsWith('escape-bridge-4-')) breaks.push({ x: event.x, time: event.time });
    }
    assert.equal(state.dead, false);
    assert.equal(state.escape.chains[0].progress, 1);
    assert.equal(breaks.length, level.fragiles.filter(item => item.chainId).length);
    assert.ok(breaks.at(-1).time - breaks[0].time > 7.5, 'support failure travels across the actual long bridge');
    assert.ok(breaks.every((item, i) => i === 0 || item.x > breaks[i - 1].x && item.time > breaks[i - 1].time));
    assert.equal(world.fragiles.filter(item => item.chainId).length, 0);
  } finally { world.destroy(); }
});

test('section pacing follows the authored section boundaries rather than the old room length', () => {
  const level = createEscapeLevel();
  level.escape.sections = [0, 1000, 2000];
  const world = new PhysicsWorld(Matter, level, { runState: initialRun() });
  try {
    let state = world.getState();
    const stageChanges = [];
    for (let frame = 0; frame < 10 * 60 && state.player.x < 2100 && !state.dead; frame++) {
      state = world.update(1 / 60, runInput(state, level));
      for (const event of state.events) if (event.type === 'escapeSection') stageChanges.push(event);
    }
    assert.equal(state.dead, false);
    assert.deepEqual(stageChanges.map(event => event.stage), [2, 3]);
    assert.ok(stageChanges[0].x >= 1000 && stageChanges[0].x < 1010);
    assert.ok(stageChanges[1].x >= 2000 && stageChanges[1].x < 2010);
    assert.ok(state.escape.intensity >= 0 && state.escape.intensity <= 1);
    assert.ok(state.escape.surge >= 0 && state.escape.surge <= 1);
  } finally { world.destroy(); }
});
