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

test('manual checkpoint retry preserves consumed rewards and their claims, so revisiting cannot mint another kit', () => {
  const definition = level({ checkpoints: [{ id: 'lamp', x: 100, y: 565 }], rewardPickups: [{ id: 'later-kit', x: 600, y: 590, kind: 'repair' }] });
  const world = new PhysicsWorld(Matter, definition, { runState: { hp: 2 } });
  try {
    advance(world, .6); assert.equal(world.checkpoint?.id, 'lamp'); assert.equal(world.combat.hp, 2);
    advance(world, 1.5, { move: 1 });
    assert.equal(world.combat.inventory.repairKits, 1); assert.ok(world.claimedRewards.has('later-kit'));
    world.combat.useRepairKit(); assert.equal(world.combat.hp, 4);
    world.reset({ checkpoint: true });
    assert.equal(world.combat.hp, 4); assert.equal(world.combat.inventory.repairKits, 0);
    assert.equal(world.claimedRewards.has('later-kit'), true);
    const json = JSON.parse(JSON.stringify(world.exportCheckpoint()));
    const resumed = new PhysicsWorld(Matter, definition, { runState: world.entryRunState });
    try { resumed.restoreCheckpoint(json); assert.deepEqual(resumed.exportRunState(), world.exportRunState()); } finally { resumed.destroy(); }
  } finally { world.destroy(); }
});

test('returning a maintenance reward commits at the existing lantern and survives death, retry and revisits without duplication', () => {
  const definition = level({
    checkpoints: [{ id: 'lamp', x: 100, y: 565 }],
    levers: [{ id: 'switch', x: 250, y: 580, radius: 95 }],
    sequenceLocks: [{ id: 'circuit', levers: ['switch'] }],
    collectibles: [{ id: 'main-core', x: 320, y: 590 }],
    enemies: [{ id: 'guard', kind: 'walker', x: 500, y: 599, floorY: 620, hp: 1, left: 480, right: 540, activationX: 410 }],
  });
  const annexDefinition = level({ id: 'annex', rewardPickups: [{ id: 'annex-kit', x: 100, y: 590, kind: 'repair' }] });
  const main = new PhysicsWorld(Matter, definition, { runState: { hp: 3, capacitors: 1 } });
  let annex;
  try {
    advance(main, .6);
    const lamp = { ...main.checkpoint };
    advance(main, .4, { move: 1 });
    assert.equal(main.interactNear(), true);
    advance(main, 1.2, { move: 1, attack: true });
    assert.equal(main.enemies.getState()[0].defeated, true);
    assert.ok(main.collected.has('main-core'));
    annex = new PhysicsWorld(Matter, annexDefinition, { runState: main.exportRunState() });
    advance(annex, .6);
    assert.equal(annex.combat.inventory.repairKits, 1);
    main.applyRunState(annex.exportRunState());
    const committed = main.commitReturnProgress();
    assert.deepEqual(committed.checkpoint, lamp, 'returning does not move or add a lantern');
    assert.equal(committed.runState.repairKits, 1);
    assert.deepEqual(committed.runState.claimedRewards, ['annex-kit']);
    assert.deepEqual(committed.collected, ['main-core']);
    assert.equal(new Map(committed.levers).get('switch'), true);
    assert.equal(new Map(committed.sequences).get('circuit').complete, true);
    assert.ok(committed.enemies.defeated.includes('guard'));
    assert.equal(main.combat.useRepairKit(), true);
    advance(main, 1); main.combat.damagePlayer({ damage: 100 });
    advance(main, 1); main.combat.damagePlayer({ damage: 100 });
    assert.equal(main.dead, true);
    main.reset({ checkpoint: true });
    assert.equal(main.combat.hp, 2.5, 'death starts at exactly half health');
    assert.equal(main.combat.inventory.repairKits, 0, 'the already used kit stays consumed');
    assert.equal(main.combat.inventory.capacitors, 0, 'the already broken shield stays consumed');
    assert.deepEqual([...main.claimedRewards], committed.runState.claimedRewards);
    assert.equal(main.checkpoint, null);
    assert.equal(main.player.position.x, definition.spawn.x);
    assert.equal(main.levers[0].active, false);
    assert.equal(main.sequenceLocks[0].complete, false);
    assert.equal(main.enemies.getState()[0].defeated, false);
    assert.deepEqual([...main.collected], ['main-core']);
    const afterDeath = main.exportRunState();
    main.reset({ checkpoint: true });
    assert.deepEqual(main.exportRunState(), afterDeath, 'repeated R cannot add another copy');
    annex.destroy();
    annex = new PhysicsWorld(Matter, annexDefinition, { runState: main.exportRunState() });
    advance(annex, .6);
    assert.equal(annex.combat.inventory.repairKits, 0, 'rebuilding the annex cannot claim the same reward again');
    assert.equal(annex.combat.useRepairKit(), false);
    main.applyRunState(annex.exportRunState());
    const spent = main.commitReturnProgress();
    main.reset({ checkpoint: true });
    assert.deepEqual(main.exportRunState(), spent.runState);
    assert.equal(main.combat.inventory.repairKits, 0, 'a later return commits the consumed kit rather than reviving the older snapshot');
    assert.deepEqual([...main.claimedRewards], ['annex-kit']);
  } finally { annex?.destroy(); main.destroy(); }
});

test('a return before the first lantern restores at authored entry, ignores save coordinates and later yields to a real checkpoint', () => {
  const definition = level({
    checkpoints: [{ id: 'later-lamp', x: 600, y: 565 }],
    levers: [{ id: 'switch', x: 130, y: 580 }],
    collectibles: [{ id: 'entry-core', x: 100, y: 590 }],
    rewardPickups: [{ id: 'early-kit', x: 100, y: 590, kind: 'repair' }],
  });
  const world = new PhysicsWorld(Matter, definition, { runState: { hp: 2 } });
  const entryPosition = { ...world.player.position };
  try {
    advance(world, .6);
    assert.equal(world.interactNear(), true);
    const committed = world.commitReturnProgress();
    assert.equal(committed.anchor, 'entry');
    assert.equal(committed.checkpoint, null);
    assert.equal(world.getState().checkpoint, null, 'the entry fallback does not invent a visible lantern');
    world.combat.useRepairKit();
    const consumed = world.exportRunState();
    world.reset({ checkpoint: true });
    assert.deepEqual(world.exportRunState(), consumed, 'entry retry retains the heal and the consumed kit');
    assert.deepEqual(world.spawn, definition.spawn);
    assert.deepEqual(world.player.position, entryPosition);
    assert.equal(world.levers[0].active, true);
    assert.deepEqual([...world.collected], ['entry-core']);
    const restored = new PhysicsWorld(Matter, definition, { runState: world.entryRunState });
    try {
      const json = JSON.parse(JSON.stringify(committed));
      json.checkpoint = { id: 'later-lamp', x: 99999, y: -5000 };
      restored.restoreCheckpoint(json);
      assert.deepEqual(restored.spawn, definition.spawn, 'entry restore never trusts serialized respawn XY');
      assert.deepEqual(restored.player.position, entryPosition);
      assert.deepEqual(restored.exportRunState(), committed.runState);
      assert.equal(restored.checkpoint, null);
      advance(restored, .5);
      assert.equal(restored.combat.inventory.repairKits, 1, 'the restored reward claim suppresses the pickup at spawn');
      advance(restored, 1.7, { move: 1 });
      assert.equal(restored.checkpoint?.id, 'later-lamp');
      restored.reset({ checkpoint: true });
      assert.equal(restored.player.position.x, 600);
      assert.equal(restored.exportCheckpoint().anchor, undefined, 'the ordinary lantern supersedes the entry fallback');
      assert.equal(restored.combat.inventory.repairKits, 1);
      assert.deepEqual([...restored.claimedRewards], ['early-kit']);
    } finally { restored.destroy(); }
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

test('a pipe freezes before a nearby lantern and returning saves the carried rewards at that lantern', () => {
  const definition = level({ checkpoints: [{ id: 'lamp', x: 210, y: 565, w: 74, h: 105 }], portals: [{ id: 'pipe', x: 210, y: 565, radius: 65, roomId: 'workshop' }] });
  const world = new PhysicsWorld(Matter, definition, { runState: { hp: 2 } });
  try {
    // This is an ordinary walking position just inside the pipe radius and just
    // outside the adjacent lantern. One fixed step used to emit both events.
    Matter.Body.setPosition(world.player, { x: 159, y: 594 });
    Matter.Body.setVelocity(world.player, { x: 5.8, y: 0 });
    const entry = world.update(1 / 120, { move: 1, interactPressed: true });
    assert.ok(entry.events.some(event => event.type === 'portal'));
    assert.equal(entry.events.some(event => event.type === 'checkpoint'), false, 'no source-scene save event can follow the transition request');
    assert.equal(entry.checkpoint, null);
    assert.equal(entry.player.x, 159, 'the source position freezes as soon as the pipe accepts F');
    advance(world, .5, { move: 1 });
    assert.equal(world.player.position.x, 159);

    world.portalPending = false;
    world.applyRunState({ hp: 2, repairKits: 1, claimedRewards: ['sd-repair-kit'] });
    const returned = world.update(1 / 120);
    assert.ok(returned.events.some(event => event.type === 'checkpoint' && event.id === 'lamp'));
    const snapshot = world.exportCheckpoint();
    assert.equal(snapshot.runState.hp, 2);
    assert.equal(snapshot.runState.repairKits, 1);
    assert.deepEqual(snapshot.runState.claimedRewards, ['sd-repair-kit']);
    world.combat.useRepairKit();
    const consumed = world.exportRunState();
    world.reset({ checkpoint: true });
    assert.deepEqual(world.exportRunState(), consumed, 'retry cannot restore a consumed kit from the lantern snapshot');
    assert.deepEqual(world.exportRunState().claimedRewards, snapshot.runState.claimedRewards);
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
