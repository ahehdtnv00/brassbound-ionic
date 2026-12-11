import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld, PHYSICS } from '../game-physics.js';

const floor = { id: 'floor', x: 1500, y: 670, w: 3000, h: 100 };
const stage = extra => ({ width: 3000, height: 900, spawn: { x: 100, y: 540 }, solids: [floor], ...extra });
const advance = (world, seconds, input = {}, hz = 120) => {
  const events = [];
  for (let i = 0; i < Math.round(seconds * hz); i++) events.push(...world.update(1 / hz, input).events);
  return events;
};
const close = (a, b, epsilon = .01) => assert.ok(Math.abs(a - b) <= epsilon, `${a} should be within ${epsilon} of ${b}`);

test('capsule lands upright, walks responsively, and a held jump produces one takeoff', () => {
  const world = new PhysicsWorld(Matter, stage());
  advance(world, 1);
  assert.ok(world.grounded);
  assert.ok(world.player.position.y > 590 && world.player.position.y < 600);
  const startX = world.player.position.x;
  advance(world, 1.5, { move: 1 });
  assert.ok(world.player.position.x - startX > 450);
  const restingY = world.player.position.y;
  let minY = restingY, jumps = 0;
  for (let i = 0; i < 360; i++) {
    const state = world.update(1 / 120, { jump: true });
    minY = Math.min(minY, state.player.y);
    jumps += state.events.filter(e => e.type === 'jump').length;
  }
  assert.equal(jumps, 1);
  assert.ok(restingY - minY > 110 && restingY - minY < 145);
  assert.ok(world.grounded);
  close(world.player.angle, 0);
  world.destroy();
});

test('fixed contact steps give matching motion at 30, 60 and 120 display frames', () => {
  const values = [];
  for (const hz of [30, 60, 120]) {
    const world = new PhysicsWorld(Matter, stage());
    advance(world, 2, { move: 1 }, hz);
    values.push({ ...world.player.position });
    world.destroy();
  }
  close(values[0].x, values[1].x, .0001);
  close(values[1].x, values[2].x, .0001);
  close(values[0].y, values[2].y, .0001);
});

test('high but bounded falling and lateral speed do not cross a thin floor or wall', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 300, y: 180 },
    solids: [{ id: 'thin-floor', x: 800, y: 626, w: 1600, h: 12 }, { id: 'wall', x: 650, y: 460, w: 16, h: 320 }],
  }));
  Matter.Body.setVelocity(world.player, { x: 23, y: 27 });
  advance(world, .8);
  assert.ok(world.player.position.y < 601, 'floor retains the capsule');
  assert.ok(world.player.position.x < 642, 'wall retains the capsule');
  assert.ok(!world.dead);
  world.destroy();
});

test('a cable constrains extension while preserving useful swing and release momentum', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 300, y: 350 }, solids: [], anchors: [{ id: 'ceiling', x: 300, y: 100 }] }));
  assert.equal(world.setGrapple(300, 100), true);
  Matter.Body.setVelocity(world.player, { x: 8, y: 0 });
  let maximumStretch = 0, maximumTravel = 0;
  for (let n = 0; n < 220; n++) {
    const state = world.update(1 / 120);
    maximumStretch = Math.max(maximumStretch, Math.hypot(state.rope.a.x - state.rope.b.x, state.rope.a.y - state.rope.b.y) - state.rope.length);
    maximumTravel = Math.max(maximumTravel, Math.abs(state.player.x - 300));
  }
  assert.ok(maximumStretch < 6, `cable stretch ${maximumStretch}`);
  assert.ok(maximumTravel > 100);
  const before = { ...world.player.velocity };
  world.releaseGrapple();
  close(world.player.velocity.x, before.x);
  close(world.player.velocity.y, before.y);
  assert.equal(world.getState().rope, null);
  world.destroy();
});

for (const direction of [-1, 1]) test(`free-air counter-steering ${direction < 0 ? 'right' : 'left'} can stop a fast swing within a short landing`, () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 1500, y: 150 }, height: 2000, solids: [] }));
  try {
    // Isolate a plausible post-release speed without ground friction, enemies,
    // or a rope helping the stop. No speed clamp should replace player input.
    Matter.Body.setVelocity(world.player, { x: direction * 650 / 60, y: 0 });
    const startX = world.player.position.x;
    advance(world, .4, { move: -direction });
    const player = world.getState().player;
    const travel = (player.x - startX) * direction;
    assert.equal(player.grounded, false);
    assert.ok(Math.abs(player.vx) < 30, `a deliberate correction stops the drift, vx=${player.vx}`);
    assert.ok(travel > 95 && travel < 130, `preserve useful momentum but stop within the landing, travel=${travel}`);
    assert.equal(world.dead, false);
  } finally { world.destroy(); }
});

test('a slack cable never pushes bodies apart and winding changes its physical length', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 300, y: 350 }, solids: [], anchors: [{ id: 'ceiling', x: 300, y: 100 }] }));
  world.engine.gravity.y = 0;
  world.setGrapple(300, 100);
  world.reel(-160);
  const before = { ...world.player.position };
  advance(world, .5);
  close(world.player.position.x, before.x, .0001);
  close(world.player.position.y, before.y, .0001);
  advance(world, 4, { reel: 1 });
  const state = world.getState();
  close(state.rope.length, PHYSICS.minRope, .001);
  assert.ok(Math.hypot(state.rope.a.x - state.rope.b.x, state.rope.a.y - state.rope.b.y) <= PHYSICS.minRope + 4);
  world.destroy();
});

test('jumping toward an attached anchor slackens the cable instead of being pushed backwards', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 560, y: 540 }, solids: [{ id: 'ledge', x: 310, y: 670, w: 620, h: 100 }], anchors: [{ id: 'anchor', x: 738, y: 310 }] }));
  advance(world, .5);
  world.setGrapple(738, 310);
  world.update(1 / 120, { move: 1, jump: true });
  assert.ok(world.player.velocity.y < -9, 'attachment does not cancel takeoff');
  assert.ok(world.player.velocity.x >= 0, 'slack rope does not push away from the anchor');
  advance(world, .3, { move: 1 });
  assert.ok(world.player.position.y < 500);
  assert.ok(world.player.position.x > 565);
  world.destroy();
});

test('a moving metal attachment remains fixed to its material as the body rotates', () => {
  const world = new PhysicsWorld(Matter, stage({ spawn: { x: 300, y: 420 }, props: [{ id: 'metal', kind: 'crate', x: 500, y: 420, angle: .3 }] }));
  assert.equal(world.setGrapple(519, 420), true);
  const box = world.bodyById.get('metal');
  const local = { ...world.rope.pointB };
  Matter.Body.setAngle(box, box.angle + .7);
  advance(world, .2);
  close(world.rope.pointB.x, local.x, .00001);
  close(world.rope.pointB.y, local.y, .00001);
  const state = world.getState();
  close(state.rope.b.x, box.position.x + world.rope.constraint.pointB.x, .08);
  close(state.rope.b.y, box.position.y + world.rope.constraint.pointB.y, .08);
  world.destroy();
});

test('player mass does not trigger a heavy plate; a crate does and opens a colliding door', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 300, y: 550 },
    props: [{ id: 'box', kind: 'crate', x: 500, y: 570, mass: 6 }],
    plates: [{ id: 'plate', x: 300, y: 613, w: 90, h: 14, minMass: 4, doorId: 'door' }],
    doors: [{ id: 'door', x: 760, y: 535, w: 48, h: 170, plateId: 'plate' }],
  }));
  advance(world, 1);
  assert.equal(world.plates[0].active, false);
  assert.equal(world.doors[0].open, false);
  Matter.Body.setPosition(world.player, { x: 150, y: 590 });
  Matter.Body.setPosition(world.bodyById.get('box'), { x: 300, y: 575 });
  Matter.Body.setVelocity(world.bodyById.get('box'), { x: 0, y: 0 });
  advance(world, 1);
  assert.equal(world.plates[0].active, true);
  assert.equal(world.doors[0].open, true);
  assert.equal(world.doors[0].body.isSensor, true);
  Matter.Body.setPosition(world.bodyById.get('box'), { x: 500, y: 575 });
  advance(world, 1);
  assert.equal(world.doors[0].open, false);
  close(world.doors[0].progress, 0);
  assert.equal(world.doors[0].body.isSensor, false);
  world.destroy();
});

test('a closing door waits when a body occupies its path', () => {
  const world = new PhysicsWorld(Matter, stage({
    props: [{ id: 'box', kind: 'crate', x: 300, y: 570 }],
    plates: [{ id: 'plate', x: 300, y: 613, w: 90, h: 14, minMass: 4 }],
    doors: [{ id: 'door', x: 760, y: 535, w: 48, h: 170, plateId: 'plate' }],
  }));
  advance(world, 1.2);
  assert.ok(world.doors[0].open);
  Matter.Body.setPosition(world.player, { x: 760, y: 590 });
  Matter.Body.setPosition(world.bodyById.get('box'), { x: 450, y: 570 });
  advance(world, 1.2);
  assert.ok(world.doors[0].jammed);
  assert.ok(world.doors[0].progress > .1);
  assert.ok(world.player.position.y < 601 && !world.dead);
  world.destroy();
});

test('a crate must substantially cover the pressure plate to supply its required weight', () => {
  const world = new PhysicsWorld(Matter, stage({
    props: [{ id: 'box', kind: 'crate', x: 242, y: 570, w: 52, h: 52, mass: 6 }],
    plates: [{ id: 'plate', x: 300, y: 625, w: 90, h: 10, minMass: 4 }],
  }));
  advance(world, 1);
  assert.ok(world.plates[0].weight > .5 && world.plates[0].weight < 3);
  assert.equal(world.plates[0].active, false);
  Matter.Body.setPosition(world.bodyById.get('box'), { x: 300, y: 594 });
  Matter.Body.setVelocity(world.bodyById.get('box'), { x: 0, y: 0 });
  advance(world, .2);
  assert.ok(world.plates[0].weight > 5.9);
  assert.equal(world.plates[0].active, true);
  world.destroy();
});

test('hinged planks and suspended weights retain their anchor distance with real rotation', () => {
  const world = new PhysicsWorld(Matter, stage({ props: [
    { id: 'plank', kind: 'plank', x: 550, y: 450, w: 180, h: 18, angle: .2, pivot: { x: 550, y: 450 }, angularVelocity: .02 },
    { id: 'weight', kind: 'pendulum', x: 820, y: 420, r: 28, pivot: { x: 700, y: 100 }, length: Math.hypot(120, 320) },
  ] }));
  const initial = world.bodyById.get('weight').position.x;
  advance(world, 1.1);
  const state = world.getState();
  assert.ok(Math.abs(world.bodyById.get('weight').position.x - initial) > 30);
  assert.ok(Math.abs(world.bodyById.get('plank').angle - .2) > .03);
  for (const joint of state.joints) close(Math.hypot(joint.a.x - joint.b.x, joint.a.y - joint.b.y), joint.length, 1.5);
  world.destroy();
});

test('living R restores the lantern, death restores the map entry at half HP, and only a new run clears earned parts', () => {
  const definition = stage({
    collectibles: [{ id: 'core', x: 330, y: 560 }],
    checkpoints: [{ id: 'check', x: 330, y: 560, w: 80, h: 100 }],
  });
  const world = new PhysicsWorld(Matter, definition);
  Matter.Body.setPosition(world.player, { x: 330, y: 560 });
  world.update(1 / 60);
  assert.equal(world.collected.size, 1);
  assert.equal(world.checkpoint.id, 'check');
  Matter.Body.setPosition(world.player, { x: 600, y: 560 });
  world.reset({ checkpoint: true });
  close(world.player.position.x, 330, .001);
  assert.equal(world.checkpoint.id, 'check', 'living R still restores the authored lantern');
  assert.equal(world.combat.hp, 5, 'living R neither damages nor heals the player');
  assert.equal(world.combat.inventory.parts, 1);
  Matter.Body.setPosition(world.player, { x: 330, y: 1050 });
  world.update(1 / 60);
  assert.equal(world.dead, true);
  world.reset({ checkpoint: true });
  assert.equal(world.dead, false);
  close(world.player.position.x, 100);
  assert.equal(world.combat.hp, 2.5);
  assert.equal(world.checkpoint, null);
  assert.equal(world.collected.size, 1);
  assert.equal(world.combat.inventory.parts, 1, 'death preserves the earned part without spawning another copy');
  world.reset();
  close(world.player.position.x, 100);
  assert.equal(world.collected.size, 1, 'another local retry cannot refund or duplicate the same pickup');
  assert.equal(world.checkpoint, null);
  world.destroy();
  const fresh = new PhysicsWorld(Matter, definition);
  assert.equal(fresh.collected.size, 0);
  assert.equal(fresh.combat.inventory.parts, 0);
  assert.equal(fresh.checkpoint, null);
  fresh.destroy();
});

test('exit completion does not require optional cores and cleans the grapple constraint', () => {
  const world = new PhysicsWorld(Matter, stage({
    anchors: [{ id: 'anchor', x: 500, y: 300 }],
    collectibles: [{ id: 'optional', x: 900, y: 400 }],
    exit: { x: 450, y: 550, w: 70, h: 140 },
  }));
  Matter.Body.setPosition(world.player, { x: 450, y: 550 });
  assert.equal(world.setGrapple(500, 300), true);
  world.reel(-200); // Leave enough slack to land at the doorway while attached.
  const events = advance(world, 1);
  const state = world.getState();
  assert.equal(state.won, true);
  assert.equal(state.player.grounded, true);
  assert.equal(state.collected.length, 0);
  assert.equal(state.rope, null);
  assert.ok(events.some(e => e.type === 'win'));
  assert.ok(events.some(e => e.type === 'release'));
  const stopped = { ...world.player.position };
  advance(world, 1, { move: 1, jump: true });
  close(world.player.position.x, stopped.x);
  close(world.player.position.y, stopped.y);
  world.destroy();
});
