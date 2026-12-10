import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';

const level = (extra = {}) => ({ id: 'resources', width: 1400, height: 1000,
  spawn: { x: 100, y: 580 }, solids: [{ id: 'floor', x: 700, y: 670, w: 1400, h: 100 }, { id: 'left', x: -35, y: 450, w: 70, h: 900 }, { id: 'right', x: 1435, y: 450, w: 70, h: 900 }], ...extra });
function advance(world, seconds, input = {}) { const events = []; for (let i = 0; i < seconds * 120; i++) events.push(...world.update(1 / 120, input).events); return events; }

test('stage and optional-room transfers carry the exact HP, repair kits, shields and claimed rewards', () => {
  const first = new PhysicsWorld(Matter, level(), { runState: { hp: 3, repairKits: 2, capacitors: 1, claimedRewards: ['old-prize'] } });
  const second = new PhysicsWorld(Matter, level({ id: 'next' }), { runState: first.exportRunState() });
  try {
    assert.deepEqual(second.exportRunState(), first.exportRunState());
    assert.equal(second.combat.hp, 3);
    second.combat.useRepairKit();
    first.applyRunState(second.exportRunState());
    assert.equal(first.combat.hp, 5); assert.equal(first.combat.inventory.repairKits, 1);
    assert.equal(first.combat.inventory.capacitors, 1); assert.ok(first.claimedRewards.has('old-prize'));
  } finally { first.destroy(); second.destroy(); }
});

test('repair kit requires a deliberate input, restores two HP and is not wasted at full health', () => {
  const world = new PhysicsWorld(Matter, level(), { runState: { hp: 1, repairKits: 3 } });
  try {
    advance(world, .5, { repairPressed: true });
    assert.equal(world.combat.hp, 3); assert.equal(world.combat.inventory.repairKits, 2);
    advance(world, .1); advance(world, .1, { repairPressed: true });
    assert.equal(world.combat.hp, 5); assert.equal(world.combat.inventory.repairKits, 1);
    advance(world, .1); advance(world, .1, { repairPressed: true });
    assert.equal(world.combat.inventory.repairKits, 1);
  } finally { world.destroy(); }
});

test('a capacitor absorbs one real incoming hit, preserves hit immunity and is then consumed', () => {
  const world = new PhysicsWorld(Matter, level(), { runState: { hp: 3, capacitors: 1 } });
  try {
    advance(world, .5);
    world.combat.spawnProjectile({ x: 225, y: 590, vx: -300, vy: 0 });
    const first = advance(world, .6);
    assert.equal(world.combat.hp, 3); assert.equal(world.combat.inventory.capacitors, 0);
    assert.ok(first.some(event => event.type === 'shieldBreak'));
    assert.equal(world.combat.damagePlayer({ x: 300 }), false);
    advance(world, 1); assert.equal(world.combat.damagePlayer({ x: 300 }), true);
    assert.equal(world.combat.hp, 2);
  } finally { world.destroy(); }
});

test('a locked reward cannot be collected through its cage; solving the physical load releases one kit only', () => {
  const world = new PhysicsWorld(Matter, level({
    props: [{ id: 'crate', kind: 'crate', x: 650, y: 570, w: 60, h: 60, mass: 6 }],
    plates: [{ id: 'pad', x: 650, y: 625, w: 130, minMass: 4 }],
    rewardPickups: [{ id: 'kit', kind: 'repair', x: 100, y: 590, requires: { plateId: 'pad' } }],
  }));
  try {
    assert.equal(world.getState().rewardPickups[0].available, false);
    assert.equal(world.combat.inventory.repairKits, 0);
    advance(world, 2);
    assert.equal(world.plates[0].active, true);
    assert.equal(world.combat.inventory.repairKits, 1);
    advance(world, 3); assert.equal(world.combat.inventory.repairKits, 1);
    const resumed = new PhysicsWorld(Matter, level({ rewardPickups: [{ id: 'kit', kind: 'repair', x: 100, y: 590 }] }), { runState: world.exportRunState() });
    try { advance(resumed, 1); assert.equal(resumed.combat.inventory.repairKits, 1); } finally { resumed.destroy(); }
  } finally { world.destroy(); }
});

test('checkpoint death rolls resources and reward claims back together so retry cannot duplicate items', () => {
  const definition = level({ checkpoints: [{ id: 'lamp', x: 100, y: 565 }], rewardPickups: [{ id: 'later-kit', x: 600, y: 590, kind: 'repair' }] });
  const world = new PhysicsWorld(Matter, definition, { runState: { hp: 2 } });
  try {
    advance(world, .6); assert.equal(world.checkpoint?.id, 'lamp'); assert.equal(world.combat.hp, 2);
    advance(world, 1.5, { move: 1 });
    assert.equal(world.combat.inventory.repairKits, 1); assert.ok(world.claimedRewards.has('later-kit'));
    world.combat.useRepairKit(); assert.equal(world.combat.hp, 4);
    world.reset({ checkpoint: true });
    assert.equal(world.combat.hp, 2); assert.equal(world.combat.inventory.repairKits, 0);
    assert.equal(world.claimedRewards.has('later-kit'), false);
    const json = JSON.parse(JSON.stringify(world.exportCheckpoint()));
    const resumed = new PhysicsWorld(Matter, definition, { runState: world.entryRunState });
    try { resumed.restoreCheckpoint(json); assert.deepEqual(resumed.exportRunState(), world.exportRunState()); } finally { resumed.destroy(); }
  } finally { world.destroy(); }
});

test('pipe entry uses local contact range and an interaction press; the main exit remains independent', () => {
  const world = new PhysicsWorld(Matter, level({ portals: [{ id: 'service', x: 300, y: 590, radius: 65, roomId: 'workshop' }], exit: { x: 1100, y: 565, w: 70, h: 110 } }));
  try {
    assert.equal(world.interactNear(), false);
    for (let i = 0; i < 240 && !world.getState().portals[0].inRange; i++) world.update(1 / 120, { move: 1 });
    assert.equal(world.getState().portals[0].inRange, true);
    const state = world.update(1 / 120, { interactPressed: true });
    assert.ok(state.events.some(event => event.type === 'portal' && event.roomId === 'workshop'));
    const at = world.player.position.x;
    advance(world, 1, { move: 1 }); assert.equal(world.player.position.x, at, 'parent scene stays frozen in transit');
    world.portalPending = false;
    advance(world, 4, { move: 1 }); assert.equal(world.won, true, 'skipping the bonus never blocks the route');
  } finally { world.destroy(); }
});

test('a restored powered cargo lift waits at its first dock until the player actually boards', () => {
  const world = new PhysicsWorld(Matter, level({ lifts: [{ id: 'dock', x: 500, y: 570, w: 180, h: 22, travel: -220, period: 6, waitForPassenger: true }], spawn: { x: 100, y: 580 } }));
  try {
    advance(world, 4); assert.equal(world.lifts[0].y, 570); assert.equal(world.lifts[0].awaitingPassenger, true);
    Matter.Body.setPosition(world.player, { x: 500, y: 530 }); Matter.Body.setVelocity(world.player, { x: 0, y: 0 });
    advance(world, 2); assert.equal(world.lifts[0].awaitingPassenger, false);
    assert.ok(world.lifts[0].y < 480); assert.ok(world.player.position.y < 450);
  } finally { world.destroy(); }
});
