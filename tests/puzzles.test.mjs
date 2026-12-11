import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

function run(world, frames, input = () => ({}), until = () => false) {
  let state = world.getState();
  const events = [];
  for (let frame = 0; frame < frames && !state.dead && !state.won && !until(state); frame++) {
    if (state.cinematic) world.skipCinematic();
    state = world.update(1 / 60, input(state, frame));
    events.push(...state.events);
  }
  return { state, events };
}

test('the authored keeper releases a real weight, but defeating it alone does not solve the ten-unit scale', () => {
  const world = new PhysicsWorld(Matter, LEVELS.find(level => level.id === 'counterweight'));
  try {
    assert.equal(world.bodyById.has('g2-weight-b'), false);
    let result = run(world, 600, () => ({ move: 1, attack: true }), state => state.enemies.find(enemy => enemy.id === 'g2-weight-keeper').defeated);
    assert.equal(result.state.dead, false);
    assert.equal(result.state.enemies.find(enemy => enemy.id === 'g2-weight-keeper').cargoDrop.phase, 'separating');
    assert.equal(world.bodyById.has('g2-weight-b'), false, 'the latch separates before the physical weight is released');
    result = run(world, 24, () => ({}), state => state.enemies.find(enemy => enemy.id === 'g2-weight-keeper').cargoDrop.phase === 'airborne');
    const released = world.bodyById.get('g2-weight-b');
    assert.ok(released && !released.isStatic && released.mass === 6, 'the reclaimed weight is a movable Matter body');
    assert.equal(result.state.plates[0].active, false);
    assert.equal(result.state.doors[0].open, false, 'combat does not substitute for placing the required mass');
    result = run(world, 1800, () => ({ move: 1, attack: true }), state => state.plates[0].active);
    assert.equal(result.state.plates[0].active, true);
    assert.ok(result.state.plates[0].weight >= 10);
    result = run(world, 40);
    assert.equal(result.state.doors[0].open, true);
  } finally { world.destroy(); }
});

test('the foundry receiving tray cannot be powered by the repairer and remains escapable after a missed jump', () => {
  const authored = LEVELS.find(level => level.id === 'foundry');
  // A controlled start isolates the new 90-unit-deep tray. The full route
  // separately starts at the authored entrance and transports the real casting.
  const world = new PhysicsWorld(Matter, { ...authored, spawn: { x: 1220, y: 360 }, enemies: [] });
  try {
    run(world, 30);
    let result = run(world, 150, () => ({ move: 1 }), state => state.player.x > 1360);
    result = run(world, 80);
    assert.equal(result.state.dead, false);
    assert.ok(result.state.player.y > 420, 'ordinary walking falls into the actual lower tray');
    assert.equal(result.state.plates[0].active, false, 'the repairer alone cannot substitute for the casting');
    world.update(1 / 60, { move: 1, jump: true });
    result = run(world, 150, () => ({ move: 1 }), state => state.player.x > 1480 && state.player.grounded);
    assert.equal(result.state.dead, false);
    assert.ok(result.state.player.x > 1480 && result.state.player.y < 390, 'one normal jump reaches the upper route again');
  } finally { world.destroy(); }
});

function circuitWorld() {
  return new PhysicsWorld(Matter, {
    id: 'power-and-load', width: 1800, height: 900, spawn: { x: 200, y: 564 },
    solids: [
      { id: 'floor', x: 600, y: 720, w: 1200, h: 200 },
      { id: 'shaft', x: 1290, y: 820, w: 180, h: 200 },
      { id: 'upper', x: 1590, y: 520, w: 420, h: 200 },
      { id: 'gate-head', x: 850, y: 118, w: 120, h: 596 },
    ],
    props: [{ id: 'cargo', kind: 'crate', x: 620, y: 586, w: 64, h: 68, mass: 6 }],
    enemies: [{ id: 'control-turret', kind: 'turret', x: 450, y: 591, floorY: 620, groupId: 'circuit' }],
    plates: [{ id: 'load', x: 730, y: 625, w: 150, h: 10, minMass: 4 }],
    doors: [{ id: 'gate', x: 850, y: 518, w: 48, h: 204, plateId: 'load', enemyGroupId: 'circuit', conditionMode: 'all' }],
    levers: [{ id: 'motor', x: 1090, y: 580, radius: 100, initial: true }],
    lifts: [{ id: 'lift', x: 1290, y: 632, w: 180, h: 24, axis: 'y', travel: -200, period: 7, leverId: 'motor', combatGroupId: 'circuit' }],
    checkpoints: [{ id: 'after-circuit', x: 1100, y: 565, w: 74, h: 105 }],
  });
}

function reflectControl(world) {
  return run(world, 900, state => ({
    attack: state.combat.projectiles.some(shot => shot.team === 'enemy' && shot.x > state.player.x && Math.abs(shot.x - state.player.x) < 105 && Math.abs(shot.y - state.player.y) < 60),
  }), state => state.enemies[0].defeated);
}

test('returning the control shot restores motor power while a composite gate still requires its physical cargo', () => {
  const world = circuitWorld();
  try {
    let result = run(world, 30);
    assert.equal(result.state.lifts[0].active, false, 'the defence circuit interrupts an otherwise powered motor');
    assert.equal(result.state.doors[0].open, false);
    result = reflectControl(world);
    assert.ok(result.events.some(event => event.type === 'enemyHit' && event.kind === 'reflected'));
    result = run(world, 2);
    assert.equal(result.state.lifts[0].active, true, 'the reflected signal releases the same real motor used by the player');
    assert.equal(result.state.doors[0].open, false, 'power alone cannot bypass the unloaded scale');
    result = run(world, 900, () => ({ move: 1 }), state => state.plates[0].active);
    assert.ok(result.state.plates[0].weight >= 4);
    result = run(world, 40);
    assert.equal(result.state.doors[0].open, true, 'both independent conditions physically open the shutter');
  } finally { world.destroy(); }
});

test('a checkpoint beyond a solved combat circuit preserves the defeated defenders and restored motor', () => {
  const world = circuitWorld();
  try {
    reflectControl(world);
    run(world, 900, () => ({ move: 1 }), state => state.plates[0].active);
    run(world, 40);
    // Jump over the weight that must remain on its plate; do not move it away.
    world.update(1 / 60, { move: 1, jump: true });
    let result = run(world, 900, () => ({ move: 1 }), state => !!state.checkpoint);
    assert.equal(result.state.checkpoint?.id, 'after-circuit');
    world.reset({ checkpoint: true });
    result = run(world, 120);
    assert.equal(result.state.enemies[0].defeated, true);
    assert.equal(result.state.lifts[0].active, true);
    assert.equal(result.state.doors[0].open, false, 'rebuilt cargo may close the old gate safely behind the player');
    assert.ok(result.state.player.x >= 1070);
    assert.equal(result.state.combat.hp, 5);
    assert.equal(result.state.combat.projectiles.length, 0, 'a cleared turret cannot fire into the retry spawn');
  } finally { world.destroy(); }
});

test('the final allocation is not solved by one heavy crate on each scale or by idle play', () => {
  const authored = LEVELS.find(level => level.id === 'heart');
  const untouched = new PhysicsWorld(Matter, authored);
  try {
    const state = run(untouched, 600).state;
    assert.equal(state.plates[0].active, false, 'the three authored weights begin without a complete first circuit');
    assert.equal(state.doors[0].open, false);
  } finally { untouched.destroy(); }
  const misplaced = new PhysicsWorld(Matter, {
    ...authored,
    props: authored.props.map((prop, i) => ({ ...prop, x: [2850, 3030, 2710][i] })),
    levers: authored.levers.map(lever => ({ ...lever, initial: true })),
  });
  try {
    const state = run(misplaced, 120).state;
    assert.equal(state.plates[0].active, false);
    assert.equal(state.plates[1].active, true);
    assert.equal(state.doors[0].open, false, 'power and one crate per scale are insufficient; weights must be allocated');
  } finally { misplaced.destroy(); }
});

test('both sufficient physical weight allocations open the final circuit without a scripted answer', () => {
  const authored = LEVELS.find(level => level.id === 'heart');
  for (const positions of [[2805, 2875, 3030], [2805, 3030, 2875]]) {
    const world = new PhysicsWorld(Matter, {
      ...authored,
      props: authored.props.map((prop, i) => ({ ...prop, x: positions[i] })),
      levers: authored.levers.map(lever => ({ ...lever, initial: true })),
    });
    try {
      const state = run(world, 120).state;
      assert.ok(state.plates.every(plate => plate.active));
      assert.equal(state.doors[0].open, true, `allocation ${positions} must be accepted by actual resting mass`);
      assert.equal(state.combat.hp, 5);
    } finally { world.destroy(); }
  }
});
