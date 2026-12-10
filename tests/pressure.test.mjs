import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';

const make = extra => new PhysicsWorld(Matter, {
  width: 1800, height: 900, spawn: { x: 130, y: 540 },
  solids: [{ id: 'start', x: 300, y: 670, w: 600, h: 100 }],
  ...extra,
});
const beam = { id: 'beam', kind: 'plank', x: 870, y: 570, w: 420, h: 24, mass: 8, magnetic: false, pivot: { x: 870, y: 570 } };
const pad = { id: 'pad', x: 710, y: 625, w: 100, h: 10, minMass: 4 };
const settle = (world, seconds = 2) => { for (let i = 0; i < seconds * 120; i++) world.update(1 / 120); };

test('the low end of a rotated plank cannot press a pad underneath its high end', () => {
  const world = make({ props: [{ ...beam, angle: .26 }], plates: [pad] });
  settle(world);
  assert.equal(world.plates[0].weight, 0);
  assert.equal(world.plates[0].active, false);
  world.destroy();
});

test('a centred hinged beam cannot activate a balance pad with its own eight-unit mass', () => {
  const world = make({ props: [{ ...beam, angle: -.22 }], plates: [{ ...pad, balanceBeamId: 'beam' }] });
  settle(world);
  assert.ok(world.plates[0].weight < .01);
  assert.equal(world.plates[0].active, false);
  world.destroy();
});

test('a real load resting to the left transfers its moment through the beam to the pressure pad', () => {
  const world = make({
    props: [beam, { id: 'weight', kind: 'crate', x: 725, y: 500, w: 64, h: 64, mass: 6, friction: .8, frictionStatic: 1 }],
    plates: [{ ...pad, balanceBeamId: 'beam' }],
    doors: [{ id: 'gate', x: 1400, y: 518, w: 48, h: 204, plateId: 'pad' }],
  });
  settle(world, 3);
  assert.ok(world.plates[0].weight > 4, `transferred load ${world.plates[0].weight}`);
  assert.equal(world.plates[0].active, true);
  assert.equal(world.doors[0].open, true);
  world.destroy();
});

test('removing the supported load closes a balance gate even while the beam remains tilted', () => {
  const world = make({
    props: [beam, { id: 'weight', kind: 'crate', x: 725, y: 500, w: 64, h: 64, mass: 6, friction: .8, frictionStatic: 1 }],
    plates: [{ ...pad, balanceBeamId: 'beam' }],
    doors: [{ id: 'gate', x: 1400, y: 518, w: 48, h: 204, plateId: 'pad' }],
  });
  settle(world, 3);
  assert.equal(world.doors[0].open, true);
  const weight = world.bodyById.get('weight');
  Matter.Body.setPosition(weight, { x: 1250, y: 300 });
  Matter.Body.setVelocity(weight, { x: 0, y: 0 });
  settle(world, 1);
  assert.ok(world.plates[0].weight < .01);
  assert.equal(world.plates[0].active, false);
  assert.equal(world.doors[0].open, false);
  world.destroy();
});

test('the counterbalanced hinge keeps a centred cargo stable instead of solving or losing it while idle', () => {
  const world = make({
    props: [{ ...beam, friction: .65, angularSpring: 4, angularDamping: 60 }, { id: 'weight', kind: 'crate', x: 870, y: 522, w: 64, h: 68, mass: 6, friction: .45, frictionStatic: .8 }],
    plates: [{ ...pad, balanceBeamId: 'beam' }],
    doors: [{ id: 'gate', x: 1400, y: 518, w: 48, h: 204, plateId: 'pad' }],
  });
  settle(world, 30);
  const cargo = world.bodyById.get('weight');
  assert.ok(Math.abs(cargo.position.x - 870) < 3);
  assert.ok(Math.abs(world.bodyById.get('beam').angle) < .02);
  assert.equal(world.plates[0].active, false);
  assert.equal(world.doors[0].open, false);
  world.destroy();
});
