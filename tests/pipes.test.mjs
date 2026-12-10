import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';

const fixture = ({ raised = false } = {}) => ({
  id: 'pipe-contact', width: 1200, height: 900, spawn: { x: 300, y: 580 },
  solids: [
    { id: 'floor', x: 600, y: 670, w: 1200, h: 100 },
    ...(raised ? [{ id: 'deck', x: 600, y: 539, w: 400, h: 18 }] : []),
  ],
  anchors: [{ id: 'hook', x: 500, y: 300 }],
  levers: [{ id: 'switch', x: 300, y: 580, radius: 95 }],
  portals: [{ id: 'service-pipe', kind: 'pipe', x: 500, y: (raised ? 472 : 562) - 23,
    // A large legacy radius must never override the physical mouth test.
    radius: 300, roomId: 'annex', pipe: { rimY: raised ? 472 : 562, baseY: raised ? 530 : 620, width: 104, height: 58 } }],
});
const advance = (world, frames, input = {}) => {
  const events = [];
  for (let n = 0; n < frames; n++) events.push(...world.update(1 / 60, input).events);
  return events;
};
const feet = world => Math.max(...world.player.parts.slice(1).filter(part => !part.isSensor).flatMap(part => part.vertices.map(vertex => vertex.y)));

test('the pipe is solid: walking reaches its wall, and neither F nor down enters from the side', () => {
  const world = new PhysicsWorld(Matter, fixture());
  try {
    advance(world, 90, { move: 1 });
    const state = world.getState(), pipe = state.portals[0];
    const body = world.bodyById.get(pipe.bodyId);
    assert.equal(body.isStatic, true);
    assert.equal(body.isSensor, false);
    assert.equal(body.bounds.min.y, pipe.pipe.rimY);
    assert.equal(body.bounds.max.y, pipe.pipe.baseY);
    assert.ok(state.player.x < pipe.x - pipe.pipe.width / 2 - 14, 'normal walking stops against the real pipe wall');
    assert.ok(state.player.grounded);
    assert.equal(pipe.inRange, false);
    assert.equal(world.interactNear(), false);
    assert.equal(advance(world, 20, { pipePressed: true }).some(event => event.type === 'portal'), false);
    assert.equal(world.portalPending, false);
  } finally { world.destroy(); }
});

test('a raised mouth rejects the floor beneath it, airborne contact and an off-centre rim stance', () => {
  const world = new PhysicsWorld(Matter, fixture({ raised: true }));
  try {
    advance(world, 30);
    Matter.Body.setPosition(world.player, { x: 500, y: 597 });
    Matter.Body.setVelocity(world.player, { x: 0, y: 0 });
    world.grounded = true;
    assert.equal(world.getState().portals[0].inRange, false);
    assert.equal(world.interactNear(), false, 'the supported deck and pipe cannot be entered from below');
    world.clearInputState();
    Matter.Body.setPosition(world.player, { x: 500, y: 430 });
    world.grounded = false;
    assert.equal(world.interactNear(), false, 'being above the mouth is insufficient before landing');
    world.arriveAtPortal('service-pipe');
    Matter.Body.translate(world.player, { x: 35, y: 0 });
    assert.equal(world.getState().portals[0].inRange, false);
    assert.equal(world.interactNear(), false, 'the player must stand over the opening, not the outer rim');
  } finally { world.destroy(); }
});

test('F and down each enter once from the same centred top contact; down never toggles a lever', () => {
  for (const action of ['interactPressed', 'pipePressed']) {
    const world = new PhysicsWorld(Matter, fixture());
    try {
      advance(world, 30);
      advance(world, 2, { pipePressed: true });
      assert.equal(world.levers[0].active, false, 'down is pipe-only even beside an ordinary F switch');
      world.arriveAtPortal('service-pipe');
      assert.equal(world.getState().portals[0].inRange, true);
      const events = advance(world, 20, { [action]: true });
      assert.equal(events.filter(event => event.type === 'portal').length, 1);
      assert.equal(world.portalPending, true);
    } finally { world.destroy(); }
  }
});

test('arrival aligns real feet on the mouth and stops travel motion without changing resources or cooldowns', () => {
  for (const action of ['dash', 'attack']) {
    const world = new PhysicsWorld(Matter, fixture(), { runState: { hp: 3, repairKits: 2, capacitors: 1, claimedRewards: ['earned'] } });
    try {
      world.arriveAtPortal('service-pipe');
      world.update(1 / 60, { move: 1, [action]: true });
      assert.ok(action === 'dash' ? world.combat.dashRemaining > 0 : world.combat.attack);
      if (action === 'attack') assert.equal(world.setGrapple(500, 300), true);
      const resources = world.exportRunState(), combo = world.combat.combo;
      const cooldown = action === 'dash' ? world.combat.dashCooldown : world.combat.attackCooldown;
      world.update(0, { jumpPressed: true, interactPressed: true, pipePressed: true });
      const state = world.arriveAtPortal('service-pipe');
      assert.ok(Math.abs(feet(world) - 562) < 1e-8);
      assert.equal(state.player.x, 500);
      assert.equal(state.player.vx, 0); assert.equal(state.player.vy, 0);
      assert.equal(state.player.groundKind, 'pipe');
      assert.equal(state.rope, null);
      assert.equal(world.combat.dashRemaining, 0); assert.equal(world.combat.attack, null);
      assert.equal(world.combat.combo, combo);
      assert.equal(action === 'dash' ? world.combat.dashCooldown : world.combat.attackCooldown, cooldown);
      assert.deepEqual(world.exportRunState(), resources);
      const events = advance(world, 20);
      assert.equal(events.some(event => ['jump', 'portal', 'playerAttack', 'playerDash'].includes(event.type)), false, 'arrival clears input waiting in the frozen source scene');
      assert.ok(Math.abs(world.player.position.x - 500) < .1, 'an interrupted dash cannot resume and push the emerged player off the rim');
      assert.equal(world.getState().portals[0].inRange, true);
    } finally { world.destroy(); }
  }
});
