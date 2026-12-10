import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld, PHYSICS } from '../game-physics.js';

const level = extra => ({ width: 1400, height: 900, spawn: { x: 100, y: 400 }, solids: [], ...extra });

test('travel rings require a clear 400-pixel cast, and paying out never restores the old long cable', () => {
  const world = new PhysicsWorld(Matter, level({ anchors: [{ id: 'near', x: 499, y: 394 }, { id: 'far', x: 530, y: 394 }] }));
  assert.equal(PHYSICS.grappleRange, 400);
  assert.equal(world.findGrappleTarget(530, 394)?.id, 'near', 'a distant cursor may select only the nearby legal ring');
  assert.equal(world.setGrapple(499, 394), true);
  world.reel(-1000);
  assert.equal(world.rope.length, 400, 'paying out cannot bypass the cast limit');
  world.releaseGrapple();
  world.anchors = world.anchors.filter(item => item.id !== 'near');
  assert.equal(world.setGrapple(530, 394), false);
  world.destroy();
});

test('closed geometry blocks a ring even when it is nearby and exactly under the cursor', () => {
  const world = new PhysicsWorld(Matter, level({
    solids: [{ id: 'wall', x: 230, y: 330, w: 24, h: 220 }],
    anchors: [{ id: 'hidden-ring', x: 360, y: 260 }],
  }));
  assert.equal(world.setGrapple(360, 260), false);
  assert.equal(world.rope, null);
  world.destroy();
});

test('a moving cargo target has its own short reach and cannot be pulled through a locked gate', () => {
  const near = new PhysicsWorld(Matter, level({ props: [{ id: 'cargo', x: 275, y: 400, kind: 'crate' }] }));
  assert.equal(near.setGrapple(275, 400), true);
  near.destroy();
  const far = new PhysicsWorld(Matter, level({ props: [{ id: 'cargo', x: 395, y: 400, kind: 'crate' }] }));
  assert.equal(far.setGrapple(395, 400), false);
  far.destroy();
  const behindDoor = new PhysicsWorld(Matter, level({
    props: [{ id: 'cargo', x: 275, y: 400, kind: 'crate' }],
    doors: [{ id: 'locked', x: 205, y: 400, w: 30, h: 200 }],
  }));
  assert.equal(behindDoor.setGrapple(275, 400), false);
  behindDoor.destroy();
});

test('an opened gate permits the same legal cast that its closed body blocks', () => {
  const world = new PhysicsWorld(Matter, level({
    doors: [{ id: 'gate', x: 240, y: 400, w: 30, h: 250, initiallyOpen: true }],
    anchors: [{ id: 'ring', x: 340, y: 360 }],
  }));
  world.engine.gravity.y = 0;
  assert.equal(world.setGrapple(340, 360), false);
  for (let i = 0; i < 90; i++) world.update(1 / 120);
  assert.equal(world.doors[0].open, true);
  assert.equal(world.setGrapple(340, 360), true);
  world.destroy();
});

test('a cable disconnects when a physical shutter moves across its path', () => {
  const world = new PhysicsWorld(Matter, level({
    solids: [{ id: 'shutter', x: 240, y: 100, w: 30, h: 90 }],
    anchors: [{ id: 'ring', x: 340, y: 360 }],
  }));
  world.engine.gravity.y = 0;
  assert.equal(world.setGrapple(340, 360), true);
  Matter.Body.setPosition(world.bodyById.get('shutter'), { x: 240, y: 375 });
  const state = world.update(1 / 120);
  assert.equal(state.rope, null);
  assert.ok(state.events.some(event => event.type === 'ropeBlocked'));
  world.destroy();
});

test('structural lifts and swinging planks cannot substitute for travel rings', () => {
  const world = new PhysicsWorld(Matter, level({
    lifts: [{ id: 'lift', x: 245, y: 350, w: 120, h: 22, travel: -100, magnetic: true }],
    props: [{ id: 'beam', kind: 'plank', x: 270, y: 510, w: 160, h: 20, magnetic: true, pivot: { x: 270, y: 510 } }],
  }));
  assert.equal(world.setGrapple(245, 350), false);
  assert.equal(world.setGrapple(270, 510), false);
  assert.equal(world.rope, null);
  world.destroy();
});

test('shorter legal rings retain a physical swing and a momentum-preserving release', () => {
  const world = new PhysicsWorld(Matter, level({
    spawn: { x: 250, y: 470 },
    anchors: [{ id: 'ring', x: 420, y: 250 }],
  }));
  assert.equal(world.setGrapple(420, 250), true);
  for (let i = 0; i < 100; i++) world.update(1 / 120, { move: 1, reel: i < 36 ? 1 : 0 });
  assert.ok(world.player.position.x > 320);
  const before = { ...world.player.velocity };
  world.releaseGrapple();
  assert.equal(world.player.velocity.x, before.x);
  assert.equal(world.player.velocity.y, before.y);
  assert.equal(world.getState().rope, null);
  world.destroy();
});
