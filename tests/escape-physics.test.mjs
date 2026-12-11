import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { createEscapeLevel, ESCAPE_ID, ESCAPE_DEBRIS_LIMIT } from '../game-escape.js';
import { escapeControls, escapeRouteInput, ESCAPE_DISPLAY_SCHEDULES } from './escape-pilot.mjs';

const initialRun = () => ({ hp: 2.5, maxHp: 5, parts: 11, repairKits: 2, capacitors: 0, bossProgress: { engine: 3 }, seenCinematics: ['engine-intro', 'engine-phase-2', 'engine-phase-3'] });
const makeWorld = (difficulty = 'normal', level = createEscapeLevel()) => new PhysicsWorld(Matter, level, { difficulty, runState: initialRun() });

test('the aftermath has three vertical cycles, real catches, two unsupported cable spans and no chapter record', () => {
  const level = createEscapeLevel(), route = level.escape;
  assert.equal(level.id, ESCAPE_ID);
  assert.equal(LEVELS.some(item => item.id === ESCAPE_ID), false);
  assert.equal(level.boss, undefined);
  assert.equal(level.collectibles.length, 0);
  assert.equal(level.checkpoints.length, 0);
  assert.equal(route.caveIns.length, 4);
  assert.equal(route.airColumns.length, 4);
  assert.equal(route.sections.length, 3);
  assert.equal(route.grappleCrossings.length, 2);
  assert.equal(level.exit.y + level.exit.h / 2, 620);
  for (const cave of route.caveIns) {
    assert.ok(cave.landingY - cave.top >= 600, 'a cave-in crosses actual floors, not a shallow dip');
    assert.ok(route.surfaces.some(surface => surface.top === cave.landingY && surface.from < cave.from && surface.to > cave.to));
    assert.equal(level.hazards.some(hazard => Math.abs(hazard.x - (cave.from + cave.to) / 2) < hazard.w / 2 && hazard.y < cave.landingY), false);
  }
  for (const crossing of route.grappleCrossings) {
    assert.ok(crossing.to - crossing.from >= 900);
    assert.equal(level.solids.some(body => body.x - body.w / 2 < crossing.to - 1 && body.x + body.w / 2 > crossing.from + 1 && body.y > crossing.top - 100), false, 'no hidden bridge under the rings');
    assert.ok(crossing.anchorIds.every(id => level.anchors.some(anchor => anchor.id === id)));
  }
  assert.equal(level.fragiles.some(item => item.x > route.finalCrossing.from), false, 'the old long final bridge is gone');
  const other = createEscapeLevel();
  route.caveIns[0].from = -1; route.airColumns[0].x = -1; route.drops[0].x = -1;
  assert.notEqual(other.escape.caveIns[0].from, -1);
  assert.notEqual(other.escape.airColumns[0].x, -1);
  assert.notEqual(other.escape.drops[0].x, -1);
});

// Thirty actual input-driven Matter routes, not browser playthroughs. All use
// the normal spawn/health, every physical floor and hazard, ordinary run/jump,
// continuously held forward input through pumps and real range-checked grapple/reel inputs. Nothing moves a
// body, suppresses damage, changes time, heals, or skips to a later room.
for (const difficulty of ['easy', 'normal', 'hard']) for (const [display, schedule] of Object.entries(ESCAPE_DISPLAY_SCHEDULES)) for (const hesitate of [false, true]) {
  test(`${difficulty}, ${display}, ${hesitate ? 'brief releases' : 'continuous controls'}: completes all vertical escape cycles`, t => {
    const world = makeWorld(difficulty), level = world.level, memory = {};
    let state = world.getState(), previous = state, maxDebris = 0, minY = Infinity, maxY = -Infinity, damage = 0;
    const events = [], rings = new Set(), stages = new Set([1]), sections = [1, 2, 3].map(() => ({ from: null, to: 0, drops: 0, airborne: 0 }));
    try {
      for (let frame = 0; state.time < 125 && !state.dead && !state.won; frame++) {
        state = world.update(schedule[frame % schedule.length], escapeRouteInput(world, state, memory, hesitate));
        events.push(...state.events);
        if (state.rope) rings.add(state.rope.targetId);
        stages.add(state.escape.stage);
        const section = sections[state.escape.stage - 1]; section.from ??= state.time; section.to = state.time;
        section.airborne = Math.max(section.airborne, state.escape.debris.filter(item => !item.landed).length);
        for (const event of state.events) {
          if (event.type === 'escapeDrop') sections[event.stage - 1].drops++;
          if (event.type === 'playerHit') damage++;
        }
        maxDebris = Math.max(maxDebris, state.escape.debris.length);
        minY = Math.min(minY, state.player.y); maxY = Math.max(maxY, state.player.y);
        const dt = state.time - previous.time;
        assert.ok(state.escape.frontX >= previous.escape.frontX - 1e-8 && state.escape.frontX - previous.escape.frontX < 601 * dt + .01, 'the collapse advances continuously rather than snapping ahead');
        assert.ok(Math.hypot(state.player.x - previous.player.x, state.player.y - previous.player.y) < 2500 * dt + 10, 'the actor travels through simulated space without warping');
        assert.equal(state.combat.dash.enabled, false);
        assert.equal(state.combat.dash.active, false);
        previous = state;
      }
      assert.equal(state.dead, false, `died at ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)}: ${state.death?.source}`);
      assert.equal(state.won, true, `stopped at ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)}`);
      assert.equal(state.player.grounded, true);
      assert.ok(Math.abs(state.player.y - 597.117) < .25);
      assert.ok(state.time > 75 && state.time < 95, 'about eighty seconds of active route, with slack for ordinary input changes');
      assert.equal(state.combat.hp, 2.5);
      assert.equal(damage, 0, 'all half-health runs have a fair damage-free path');
      assert.ok(maxY > 1780 && minY < 480, 'the route traverses deep chambers and returns above them');
      assert.deepEqual([...stages], [1, 2, 3]);
      assert.deepEqual(new Set(events.filter(event => event.type === 'escapeCaveBreak').map(event => event.id)), new Set(level.escape.caveIns.map(item => item.id)));
      assert.deepEqual(new Set(events.filter(event => event.type === 'escapeAirLaunch').map(event => event.id)), new Set(level.escape.airColumns.map(item => item.id)));
      assert.equal(rings.size, 14, 'both the relay cable and the final ten-ring span are actually traversed');
      assert.equal(events.filter(event => event.type === 'break' && event.id.startsWith('escape-chain')).length, level.fragiles.length);
      assert.equal(state.escape.chains[0].progress, 1);
      assert.ok(state.escape.caveIns.every(item => item.state === 'open'));
      assert.ok(maxDebris <= ESCAPE_DEBRIS_LIMIT);
      assert.ok(events.filter(event => event.type === 'escapeDrop').length > 140);
      assert.equal(new Set(events.filter(event => event.type === 'escapeDrop').map(event => event.kind)).size, 7);
      assert.ok(world.bodies.length < level.solids.length / 2, 'old collapsing architecture is removed from physics');
      assert.equal(world.fragiles.length, 0);
      assert.deepEqual(world.exportRunState().bossProgress, { engine: 3 });
      assert.equal(world.combat.inventory.parts, 11);
      assert.equal(world.combat.inventory.repairKits, 2);
      if (hesitate) assert.ok(memory.releases >= 30, 'many real landing and pump-arrival hesitations are exercised');
      const frozen = structuredClone(state.escape);
      world.update(1, { move: -1, dash: true });
      assert.deepEqual(world.getState().escape, frozen);
      t.diagnostic(`${state.time.toFixed(2)}s; HP${state.combat.hp}; ${memory.releases || 0} input releases; 14rings; peak ${maxDebris} loose parts. Sections: ${sections.map(item => `${(item.to - item.from).toFixed(1)}s/${item.drops}drops/${item.airborne}airborne`).join(', ')}. Input simulation, not browser play.`);
    } finally { world.destroy(); }
  });
}

for (const difficulty of ['easy', 'normal', 'hard']) test(`${difficulty}: falling components warn, accelerate, hit once and settle at the physical floor`, () => {
  const level = createEscapeLevel();
  // Focus this contact rule on the first real gear; the full route above starts
  // at the entrance and never changes a spawn or live body.
  level.spawn = { x: 800, y: 594 };
  const world = makeWorld(difficulty, level), id = 'escape-cluster-0-part-0';
  let state = world.getState(), warningAt, droppedAt, hitAt, impactAt, hitCount = 0, previousY, accelerating = false, settled = false;
  try {
    for (let frame = 0; frame < 3.6 * 120 && !state.dead; frame++) {
      state = world.update(1 / 120, {});
      for (const event of state.events) {
        if (event.type === 'escapeWarning' && event.id === id) warningAt = event.time;
        if (event.type === 'escapeDrop' && event.id === id) droppedAt = event.time;
        if (event.type === 'playerHit' && event.source === 'debris') { hitAt = event.time; hitCount++; }
        if (event.type === 'escapeImpact' && event.id === id) { impactAt = event.time; assert.equal(event.groundY, 620); }
      }
      const item = state.escape.debris.find(part => part.id === id);
      if (item) {
        if (previousY !== undefined && !item.landed && item.y - previousY > 4) accelerating = true;
        previousY = item.y; settled ||= item.landed;
      }
    }
    assert.ok(droppedAt - warningAt >= 1.04);
    assert.ok(hitAt - droppedAt > .3 && hitAt - droppedAt < .8);
    assert.ok(impactAt > hitAt);
    assert.equal(hitCount, 1);
    assert.equal(accelerating, true);
    assert.equal(settled, true);
    assert.equal(state.combat.hp, difficulty === 'easy' ? 2 : 1.5);
    assert.equal(state.escape.debris.some(item => item.id === id), false);
  } finally { world.destroy(); }
});

test('cave supports detach under gravity, expose the lower catch and never grant invulnerability', () => {
  const level = createEscapeLevel(), cave = level.escape.caveIns[0];
  level.spawn = { x: cave.from + 100, y: cave.top - 26 };
  const world = makeWorld('normal', level);
  let state = world.getState(), firstFall, landed = false, previous = state.player.y;
  try {
    for (let frame = 0; frame < 5 * 120 && !state.dead && !landed; frame++) {
      state = world.update(1 / 120, {});
      if (state.player.y > cave.top + 50) firstFall ??= state.time;
      landed = state.player.grounded && state.player.y > cave.landingY - 40;
      assert.ok(Math.abs(state.player.y - previous) < 20);
      assert.equal(world.combat.invulnerableUntil, 0);
      previous = state.player.y;
    }
    assert.equal(state.dead, false);
    assert.equal(landed, true);
    assert.ok(firstFall > cave.warning);
    assert.ok(Math.abs(state.player.y + 23 - cave.landingY) < 1);
    assert.equal(state.combat.hp, 2.5);
    assert.equal(state.escape.caveIns[0].state, 'open');
    assert.ok(state.escape.cameraBounds.bottom >= state.player.y + 100);
  } finally { world.destroy(); }
});

test('a pressure burst lifts through the real column while horizontal steering remains available', () => {
  const level = createEscapeLevel(), pump = level.escape.airColumns[0];
  level.spawn = { x: pump.x - 80, y: pump.bottom - 26 };
  const world = makeWorld('normal', level);
  let state = world.getState(), launched = false, ascent = 0, previousY = state.player.y, minY = state.player.y;
  try {
    for (let frame = 0; frame < 3.3 * 120 && !state.dead; frame++) {
      state = world.update(1 / 120, { move: frame > 90 && frame < 125 ? -1 : frame >= 125 && frame < 160 ? 1 : 0 });
      launched ||= state.events.some(event => event.type === 'escapeAirLaunch' && event.id === pump.id);
      if (state.player.vy < -500) ascent++;
      assert.ok(Math.abs(state.player.y - previousY) < 20, 'the burst applies force rather than placing the actor on the balcony');
      previousY = state.player.y; minY = Math.min(minY, state.player.y);
      assert.equal(world.combat.invulnerableUntil, 0);
    }
    assert.equal(launched, true);
    assert.ok(ascent > 40);
    assert.ok(minY < pump.landingY - 50);
    assert.ok(Math.abs(state.player.x - level.spawn.x) > 5, 'lateral input remains physical');
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 2.5);
  } finally { world.destroy(); }
});

for (const scene of ['cave warning', 'air charging', 'falling debris']) test(`paused samples freeze ${scene} and all collapse clocks`, () => {
  const level = createEscapeLevel();
  level.spawn = scene === 'cave warning' ? { x: 2400, y: 594 } : scene === 'air charging' ? { x: 9400, y: 1794 } : { x: 800, y: 594 };
  const world = makeWorld('normal', level);
  try {
    let state = world.getState();
    const until = scene === 'falling debris' ? 1.3 : .3;
    while (state.time < until) state = world.update(1 / 120, {});
    const snapshot = structuredClone({ escape: state.escape, player: state.player, bodies: state.bodies, time: state.time });
    for (let frame = 0; frame < 60; frame++) world.update(0, {});
    state = world.getState();
    assert.deepEqual({ escape: state.escape, player: state.player, bodies: state.bodies, time: state.time }, snapshot);
    world.update(1 / 120, {});
    assert.ok(world.getState().escape.elapsed > snapshot.escape.elapsed);
  } finally { world.destroy(); }
});

test('escape rejects held, pressed and directly queued dashes without granting dash invulnerability', () => {
  const world = makeWorld();
  try {
    let state = world.update(.1, {});
    for (const input of [{ dash: true }, { dashPressed: true }, { dash: true, dashPressed: true }]) {
      state = world.update(.02, { ...input, move: 1 });
      assert.equal(state.combat.dash.enabled, false);
      assert.equal(state.combat.dash.active, false);
      assert.equal(state.combat.dash.ready, false);
      assert.equal(state.events.some(event => event.type === 'playerDash'), false);
      assert.equal(world.combat.invulnerableUntil, 0);
    }
    world.combat.queueInput({ dashPressed: true });
    assert.equal(world.combat.dashQueued, false);
    world.combat.dashQueued = true;
    world.combat.dashRemaining = .18;
    world.combat.beforeStep(1 / 120, 1);
    assert.equal(world.combat.dashQueued, false);
    assert.equal(world.combat.dashRemaining, 0);
    assert.equal(world.combat.invulnerableUntil, 0);
  } finally { world.destroy(); }
  const ordinary = new PhysicsWorld(Matter, { id: 'dash-rule-control', width: 1600, height: 800, spawn: { x: 130, y: 594 }, solids: [{ x: 800, y: 670, w: 1600, h: 100 }], exit: { x: 1500, y: 545, w: 80, h: 150 } });
  try {
    ordinary.update(.1, {});
    const state = ordinary.update(.02, { move: 1, dashPressed: true });
    assert.equal(state.combat.dash.enabled, true);
    assert.equal(state.combat.dash.active, true);
    assert.ok(state.events.some(event => event.type === 'playerDash'));
    assert.ok(ordinary.combat.invulnerableUntil > ordinary.time);
  } finally { ordinary.destroy(); }
});

for (const crossingIndex of [0, 1]) test(`unsupported cable span ${crossingIndex + 1} cannot be skipped with ordinary walking or one jump`, () => {
  const level = createEscapeLevel(), crossing = level.escape.grappleCrossings[crossingIndex];
  level.spawn = { x: crossing.from - 115, y: crossing.top - 26 };
  const world = makeWorld('normal', level);
  try {
    let state = world.update(.1, {});
    for (let frame = 0; frame < 7 * 60 && !state.dead; frame++) state = world.update(1 / 60, { move: 1, jump: true, dash: true });
    assert.equal(state.dead, true);
    assert.ok(['pit', 'fall'].includes(state.death.source));
    assert.ok(state.player.x < crossing.to);
    assert.equal(state.rope, null);
  } finally { world.destroy(); }
});

test('the rear remains visibly advancing while waiting near the final rings, and eventually overtakes', () => {
  const level = createEscapeLevel();
  level.spawn = { x: level.escape.finalCrossing.from - 150, y: 594 };
  const world = makeWorld('normal', level);
  // A focused already-arrived state tests the vertical-station grace; the full
  // routes above advance this front naturally from its real starting location.
  world.escape.frontX = level.spawn.x - 500; world.escape.elapsed = 4;
  let state = world.getState(), previous = state.escape.frontX;
  try {
    for (let frame = 0; frame < 14 * 60 && !state.dead; frame++) {
      state = world.update(1 / 60, {});
      assert.ok(state.escape.frontX > previous);
      previous = state.escape.frontX;
    }
    assert.equal(state.dead, true);
    assert.equal(state.death.source, 'collapse');
    assert.ok(state.time > 7 && state.time < 11, 'ordinary stops have slack, indefinite waiting does not');
  } finally { world.destroy(); }
});

test('death retries only the aftermath with half health, actual consumed inventory and fresh cave/pump clocks', () => {
  const world = makeWorld();
  try {
    assert.equal(world.combat.useRepairKit(), true);
    let state = world.getState();
    for (let frame = 0; frame < 15 * 60 && !state.dead; frame++) state = world.update(1 / 60, {});
    assert.equal(state.dead, true);
    assert.equal(state.death.source, 'collapse');
    const frozen = structuredClone(state.escape); world.update(1, { move: 1 });
    assert.deepEqual(world.getState().escape, frozen);
    state = world.retryAfterDeath();
    assert.equal(state.dead, false);
    assert.equal(state.boss, null);
    assert.equal(world.level.id, ESCAPE_ID);
    assert.equal(state.combat.hp, 2.5);
    assert.equal(state.player.x, world.level.spawn.x);
    assert.equal(state.escape.elapsed, 0);
    assert.equal(state.escape.frontX, -320);
    assert.ok(state.escape.caveIns.every(item => item.state === 'intact' && item.started === null));
    assert.ok(state.escape.airColumns.every(item => item.phase === 'idle' && item.started === null));
    assert.equal(state.escape.debris.length, 0);
    assert.equal(world.combat.inventory.parts, 11);
    assert.equal(world.combat.inventory.repairKits, 1);
    assert.deepEqual(world.exportRunState().bossProgress, { engine: 3 });
  } finally { world.destroy(); }
});

test('a missed ordinary gap remains lethal and elapsed duration alone never kills', () => {
  const world = makeWorld(), memory = {};
  try {
    let state = world.getState();
    for (let frame = 0; frame < 10 * 60 && !state.dead; frame++) {
      const input = escapeControls(world, state, memory);
      if (state.player.x > 1200) input.jump = false;
      state = world.update(1 / 60, input);
    }
    assert.equal(state.dead, true);
    assert.ok(['pit', 'fall'].includes(state.death.source));
    world.retryAfterDeath();
    world.escape.elapsed = 300;
    state = world.update(1 / 120, { move: 1 });
    assert.equal(state.escape.remaining, 0);
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 2.5);
  } finally { world.destroy(); }
});

for (const pumpId of ['deep-pump', 'relay-pump', 'balcony-pump', 'last-pump']) test(`${pumpId}: neutral input arrests run-in drift, then steering reaches the real upper landing`, () => {
  const level = createEscapeLevel(), pump = level.escape.airColumns.find(item => item.id === pumpId);
  level.spawn = { x: pump.x - 360, y: pump.bottom - 26 };
  const world = makeWorld('normal', level);
  let state = world.getState(), entry, cleared, landed = false, maxNeutralDrift = 0;
  try {
    // Run into the real burst from its lower floor, release horizontal input
    // while airborne, and steer right only after clearing the destination.
    // No body position, velocity, health or pump clock is changed in this run.
    for (let frame = 0; frame < 6 * 60 && !state.dead && !landed; frame++) {
      if (!entry && state.player.x >= pump.x) entry = { ...state.player };
      if (entry && !cleared && state.player.y < pump.landingY - 103) cleared = { ...state.player };
      state = world.update(1 / 60, { move: !entry || cleared ? 1 : 0, dash: true });
      if (entry && !cleared) {
        maxNeutralDrift = Math.max(maxNeutralDrift, Math.abs(state.player.x - entry.x));
        assert.equal(state.player.grounded, false, 'the column does not force a ground contact');
      }
      landed = !!(cleared && state.player.grounded && state.player.x > pump.landingX - 30 && Math.abs(state.player.y + 23 - pump.landingY) < 2);
      assert.equal(world.combat.invulnerableUntil, 0);
      assert.equal(state.combat.dash.active, false);
    }
    assert.ok(entry && entry.vx > 200 && entry.vy < -500, 'the current carries genuine forward and upward momentum');
    assert.ok(cleared && Math.abs(cleared.vx) < 3, 'neutral input lets the column hold the horizontal position naturally');
    assert.ok(maxNeutralDrift < 70, `neutral drift was ${maxNeutralDrift.toFixed(1)} px`);
    assert.equal(landed, true);
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 2.5);
  } finally { world.destroy(); }
});

test('the public deep-pump airborne release keeps its upward force and drifts less than seventy pixels', () => {
  const level = createEscapeLevel();
  level.spawn = { x: 9401, y: 1461 };
  const world = makeWorld('normal', level);
  // Reproduce the observed public-browser state exactly. This focused fixture
  // starts airborne; the four tests above produce their entry through input.
  Matter.Body.setVelocity(world.player, { x: 403 / 60, y: -1184 / 60 });
  world.escape.airColumns[0].started = -.85;
  let state = world.getState();
  try {
    for (let frame = 0; frame < 131; frame++) state = world.update(1 / 120, { move: 0, dash: true });
    assert.ok(state.player.x - 9401 > 0 && state.player.x - 9401 < 70);
    assert.ok(Math.abs(state.player.vx) < 1);
    assert.ok(state.player.y < 620 && state.player.vy < -350, 'the player is still rising inside the column after 1.09 seconds');
    assert.equal(state.player.grounded, false);
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 2.5);
    assert.equal(world.combat.invulnerableUntil, 0);
  } finally { world.destroy(); }
});

test('air-column carry leaves leftward escape, inactive air and ordinary airborne motion unchanged', () => {
  for (const scenario of [{ move: -1, active: true }, { move: 1, active: false }, { move: 0, active: false }, { move: 1, active: true, outside: true }, { move: 0, active: true, outside: true }]) {
    const level = createEscapeLevel();
    level.spawn = { x: scenario.outside ? 9000 : 9401, y: 1461 };
    const ordinaryLevel = { ...level }; delete ordinaryLevel.escape;
    const escape = makeWorld('normal', level), ordinary = makeWorld('normal', ordinaryLevel);
    try {
      for (const world of [escape, ordinary]) Matter.Body.setVelocity(world.player, { x: 403 / 60, y: -1184 / 60 });
      escape.escape.airColumns[0].started = scenario.active ? -.85 : 0;
      let escaped, normal;
      for (let frame = 0; frame < 30; frame++) {
        escaped = escape.update(1 / 120, { move: scenario.move });
        normal = ordinary.update(1 / 120, { move: scenario.move });
      }
      assert.ok(Math.abs(escaped.player.x - normal.player.x) < 1e-7);
      assert.ok(Math.abs(escaped.player.vx - normal.player.vx) < 1e-7);
      assert.equal(escaped.dead, false);
      assert.equal(normal.dead, false);
    } finally { escape.destroy(); ordinary.destroy(); }
  }
});

for (const pumpId of ['deep-pump', 'relay-pump', 'balcony-pump', 'last-pump']) test(`${pumpId}: held forward input rides through charging, late bursts and recovery to the upper floor`, t => {
  let fastest = Infinity, slowest = 0;
  // Waits occur on the lower approach before the run begins. Once forward is
  // held, it stays held through the entire ascent, landing and departure.
  // All phase differences arise from ordinary elapsed time, never clock edits.
  for (const delay of [0, .75, 2.7, 3.3, 4]) for (const move of [.35, .65, 1]) {
    const level = createEscapeLevel(), pump = level.escape.airColumns.find(item => item.id === pumpId);
    level.spawn = { x: pump.x - pump.w / 2 - 70, y: pump.bottom - 26 };
    const world = makeWorld('normal', level);
    let state = world.getState(), previous = state, landed = false, launched = false, minY = state.player.y;
    try {
      for (let frame = 0; state.time < 12 && !state.dead && !landed; frame++) {
        state = world.update(1 / 60, { move: state.time < delay ? 0 : move, dash: true });
        launched ||= state.events.some(event => event.type === 'escapeAirLaunch' && event.id === pump.id);
        minY = Math.min(minY, state.player.y);
        const dt = state.time - previous.time;
        assert.ok(Math.hypot(state.player.x - previous.player.x, state.player.y - previous.player.y) < 2100 * dt + 2, 'current motion is continuous');
        assert.equal(world.combat.invulnerableUntil, 0);
        assert.equal(state.combat.dash.active, false);
        landed = state.player.grounded && state.player.x > pump.landingX - 35 && Math.abs(state.player.y + 23 - pump.landingY) < 2;
        previous = state;
      }
      assert.equal(state.dead, false, `${delay}s approach / ${move} input died at ${state.player.x},${state.player.y}`);
      assert.equal(landed, true, `${delay}s approach / ${move} input missed the real landing`);
      assert.equal(launched, true);
      assert.ok(minY < pump.landingY - 70, 'the actor rose above the destination under pressure');
      assert.equal(state.combat.hp, 2.5);
      const landingX = state.player.x;
      fastest = Math.min(fastest, state.time - delay); slowest = Math.max(slowest, state.time - delay);
      for (let frame = 0; frame < 15; frame++) state = world.update(1 / 60, { move });
      assert.equal(state.dead, false);
      assert.equal(state.player.grounded, true);
      assert.ok(state.player.x > landingX + 20, 'the same held input continues running across the upper floor');
      assert.ok(Math.abs(state.player.y + 23 - pump.landingY) < 2);
    } finally { world.destroy(); }
  }
  t.diagnostic(`15 genuine input approaches; .35/.65/1 forward; five start phases; ${fastest.toFixed(2)}–${slowest.toFixed(2)}s from starting the run to landing.`);
});

test('a completed lower-floor landing retires the old cave camera target during subsequent jumps', () => {
  const level = createEscapeLevel(), cave = level.escape.caveIns[0];
  level.spawn = { x: cave.from + 100, y: cave.top - 26 };
  const world = makeWorld('normal', level);
  let state = world.getState();
  try {
    while (state.time < 5 && !state.escape.caveIns[0].landed && !state.dead) state = world.update(1 / 120, {});
    assert.equal(state.dead, false);
    assert.equal(state.player.grounded, true);
    assert.equal(state.escape.caveIns[0].landed, true);
    assert.equal(state.escape.caveInId, null);
    let jumped = false;
    for (let frame = 0; frame < 90; frame++) {
      state = world.update(1 / 120, { move: 1, jump: frame < 2 });
      jumped ||= state.player.y < cave.landingY - 80;
      assert.equal(state.escape.caveInId, null, 'lower-room motion does not reacquire the upper cave');
      assert.equal(state.dead, false);
    }
    assert.equal(jumped, true);
  } finally { world.destroy(); }
});
