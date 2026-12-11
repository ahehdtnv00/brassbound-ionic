// Controlled contact fixtures complement the input-only route tests. They are
// physics regressions, not native browser playthroughs.
import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const feetY = body => Math.max(...body.parts.slice(1).filter(part => !part.isSensor).flatMap(part => part.vertices.map(vertex => vertex.y)));
const standAt = (world, x, floorY) => {
  const offset = feetY(world.player) - world.player.position.y;
  Matter.Body.setPosition(world.player, { x, y: floorY - offset });
  Matter.Body.setVelocity(world.player, { x: 0, y: 0 });
};

test('the gatehouse swing above the doorway must land before one exit event can fire', () => {
  const level = LEVELS.find(item => item.id === 'gatehouse');
  const world = new PhysicsWorld(Matter, level);
  try {
    // Native reproduction: the contact box already overlaps the tall door at
    // this airborne position, roughly 146px above the threshold.
    Matter.Body.setPosition(world.player, { x: 3456, y: 451 });
    Matter.Body.setVelocity(world.player, { x: 0, y: 0 });
    let state = world.update(1 / 120);
    assert.equal(state.player.grounded, false);
    assert.equal(state.won, false);
    const events = [...state.events];
    for (let frame = 0; frame < 240 && !state.won; frame++) {
      state = world.update(1 / 120);
      events.push(...state.events);
      if (!state.player.grounded) assert.equal(state.won, false);
    }
    assert.equal(state.won, true);
    assert.equal(state.player.grounded, true);
    assert.ok(Math.abs(feetY(world.player) - 620) < 1);
    assert.equal(events.filter(event => event.type === 'win').length, 1);
    assert.ok(events.find(event => event.type === 'land').seq < events.find(event => event.type === 'win').seq);
    const stopped = { ...world.player.position };
    for (let frame = 0; frame < 60; frame++) events.push(...world.update(1 / 60, { move: 1, jump: true }).events);
    assert.deepEqual(world.player.position, stopped);
    assert.equal(events.filter(event => event.type === 'win').length, 1);
  } finally { world.destroy(); }
});

test('standing on the service deck above the pendulums doorway cannot start entry', () => {
  const level = LEVELS.find(item => item.id === 'pendulums');
  const world = new PhysicsWorld(Matter, level);
  try {
    const deck = level.solids.find(item => item.id === 'g3-service-deck');
    standAt(world, 3400, deck.y - deck.h / 2);
    let state;
    for (let frame = 0; frame < 24; frame++) state = world.update(1 / 120);
    assert.equal(state.player.grounded, true);
    assert.ok(Math.abs(feetY(world.player) - 530) < 1);
    assert.equal(state.won, false, 'grounded alone must not accept an upper floor inside the door artwork');
  } finally { world.destroy(); }
});

test('all nine authored entrances and exit floors support ordinary grounded contact without optional parts', () => {
  for (const authored of LEVELS) {
    // Isolate support geometry; real boss completion is exercised separately
    // by the existing full encounter input tests.
    const level = { ...authored, boss: undefined, enemies: [], cinematics: undefined };
    const world = new PhysicsWorld(Matter, level, { runState: { hp: 4, parts: 7, repairKits: 2, capacitors: 1 } });
    try {
      const before = world.exportRunState();
      const entry = world.arriveAtEntrance();
      assert.ok(entry, `${level.id}: supported arrival`);
      assert.ok(Math.abs(feetY(world.player) - (entry.y + entry.h / 2)) < .01);
      assert.equal(world.grounded, true);
      const exit = level.exit, threshold = exit.y + exit.h / 2;
      const support = level.solids.find(solid => solid.x - solid.w / 2 <= exit.x - 18 && solid.x + solid.w / 2 >= exit.x + 18 && Math.abs(solid.y - solid.h / 2 - threshold) <= 8);
      assert.ok(support, `${level.id}: a real floor at the doorway`);
      standAt(world, exit.x, support.y - support.h / 2);
      let state = world.update(1 / 120);
      for (let frame = 0; frame < 30 && !state.won; frame++) state = world.update(1 / 120);
      assert.equal(state.player.grounded, true, level.id);
      assert.equal(state.won, true, level.id);
      assert.equal(state.collected.length, 0, `${level.id}: optional parts stay optional`);
      assert.deepEqual(world.exportRunState(), before, `${level.id}: no resource change`);
    } finally { world.destroy(); }
  }
});
