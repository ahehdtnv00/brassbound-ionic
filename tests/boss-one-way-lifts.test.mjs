import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const level = LEVELS.find(item => item.id === 'engine');
const material = body => {
  const vertices = (body.parts.length > 1 ? body.parts.slice(1).filter(part => !part.isSensor) : [body]).flatMap(part => part.vertices);
  return { top: Math.min(...vertices.map(point => point.y)), bottom: Math.max(...vertices.map(point => point.y)) };
};
const period = phase => phase === 2 ? 5.4 : 6.4;
const lowerFloor = phase => phase === 2 ? 720 : 620;
const step = (world, hz, input = {}) => world.update(1 / hz, { ...input, musicTime: world.time + 1 / hz });
const advance = (world, seconds, hz = 60, input = {}) => {
  for (let frame = 0; frame < Math.round(seconds * hz); frame++) step(world, hz, input);
};
function fixture(phase) {
  const world = new PhysicsWorld(Matter, { ...level, cinematics: undefined }, { runState: { hp: 2.5, bossProgress: { engine: phase } } });
  // Isolate the actual arena motors and contact geometry from timed attacks.
  // No motor path, body geometry, jump force, health or collision solver is
  // changed. Existing complete boss routes keep their live attacks enabled.
  world.boss._clearAttacks(); world.boss.nextPatternBeat = Infinity;
  return world;
}
function placeSole(world, x, y, velocityY = 0) {
  Matter.Body.translate(world.player, { x: x - world.player.position.x, y: y - material(world.player).bottom });
  Matter.Body.setVelocity(world.player, { x: 0, y: velocityY });
}

for (const hz of [30, 60, 144]) test(`both pairs allow an ordinary underside jump, then a full up/down ride at ${hz} Hz`, () => {
  for (const phase of [2, 3]) for (const side of [0, 1]) {
    const world = fixture(phase);
    try {
      const lift = world.boss.arenaLifts[side], floor = lowerFloor(phase);
      advance(world, 1, hz); placeSole(world, lift.x, floor - .1); step(world, hz);
      assert.equal(world.grounded, true); assert.ok(Math.abs(material(world.player).bottom - floor) < .2);
      let cleared = false, landed = false, sawOverlap = false, ascendingRide = false, descendingRide = false;
      let maxSupportGap = 0, previousY = world.player.position.y, maxStep = 0;
      for (let frame = 0; frame < Math.round((period(phase) + 1) * hz); frame++) {
        const state = step(world, hz, { jump: frame === 0 }), sole = material(world.player), face = material(lift.body);
        const gap = sole.bottom - face.top;
        maxStep = Math.max(maxStep, Math.abs(state.player.y - previousY)); previousY = state.player.y;
        if (!cleared && gap > 1) {
          sawOverlap ||= sole.top < face.bottom && sole.bottom > face.top;
          assert.equal(world._playerCollidesWith(lift.body), false, `${phase}/${side}: a partial upward overlap is still pass-through`);
          assert.equal(world._standsOn(world.player, lift.body), false);
          assert.equal(state.player.grounded, false, 'the foot sensor cannot ground a jumper inside the lift');
        }
        cleared ||= gap < -2;
        if (cleared && state.player.grounded && Math.abs(gap) < .25) landed = true;
        if (landed) {
          maxSupportGap = Math.max(maxSupportGap, Math.abs(gap));
          ascendingRide ||= lift.velocity.y < -30;
          descendingRide ||= lift.velocity.y > 30;
          assert.equal(state.player.grounded, true, 'a real passenger remains supported when the lift descends');
        }
      }
      assert.ok(sawOverlap && cleared && landed, `${phase}/${side}: jump passes the full body and lands on the upper face`);
      assert.ok(ascendingRide && descendingRide);
      assert.ok(maxSupportGap < .3, `material sole tracks the moving face: ${maxSupportGap}`);
      assert.ok(maxStep < 700 / hz + 1, `jump and ride stay continuous: ${maxStep}`);
      assert.equal(world.combat.hp, 2.5); assert.equal(world.boss.hp, phase === 2 ? 8 : 6);
    } finally { world.destroy(); }
  }
});

for (const hz of [30, 60, 144]) test(`descending lift faces pass a grounded player's head without sandwiching at ${hz} Hz`, () => {
  for (const phase of [2, 3]) for (const side of [0, 1]) {
    const world = fixture(phase);
    try {
      const lift = world.boss.arenaLifts[side], floor = lowerFloor(phase);
      advance(world, period(phase) - 1.4, hz); placeSole(world, lift.x, floor - .1); step(world, hz);
      const originalY = world.player.position.y; let passedThroughHead = false;
      for (let frame = 0; frame < Math.floor(1.3 * hz); frame++) {
        const state = step(world, hz), sole = material(world.player), face = material(lift.body);
        if (face.top < floor - 1) {
          assert.equal(world._playerCollidesWith(lift.body), false);
          assert.equal(world._standsOn(world.player, lift.body), false);
        }
        passedThroughHead ||= face.bottom > sole.top + 2 && face.top < sole.bottom - 2;
        assert.equal(state.player.grounded, true, 'the ordinary lower floor still supports the player');
        assert.ok(Math.abs(state.player.y - originalY) < 1, 'a descending underside must not lift or press the player through the floor');
        assert.ok(Math.abs(sole.bottom - floor) < 1);
      }
      assert.ok(passedThroughHead, `${phase}/${side}: actual moving material crossed the player's head and torso`);
      advance(world, 1, hz);
      assert.ok(material(world.player).bottom < floor - 20, 'once the top reaches the sole and rises, it can pick up a real passenger');
      assert.ok(Math.abs(material(world.player).bottom - material(lift.body).top) < .3);
      assert.equal(world.grounded, true); assert.equal(world.combat.hp, 2.5);
    } finally { world.destroy(); }
  }
});

for (const hz of [30, 60, 144]) test(`fast landings catch both ascending and descending boss lifts at ${hz} Hz`, () => {
  for (const phase of [2, 3]) for (const side of [0, 1]) for (const descending of [false, true]) {
    const world = fixture(phase);
    try {
      const lift = world.boss.arenaLifts[side]; advance(world, descending ? period(phase) - 1.4 : 1, hz);
      placeSole(world, lift.x, material(lift.body).top - 80, 8);
      let landed = false, supportSamples = 0;
      for (let frame = 0; frame < Math.round(2.4 * hz); frame++) {
        const state = step(world, hz), gap = material(world.player).bottom - material(lift.body).top;
        if (state.player.grounded && Math.abs(gap) < .3) landed = true;
        if (landed) {
          assert.ok(Math.abs(gap) < .3, `${phase}/${side}/${descending}: the player cannot fall through the moving top`);
          assert.equal(state.player.grounded, true); supportSamples++;
        }
      }
      assert.ok(landed && supportSamples > hz, 'landing is followed by sustained physical support');
      assert.equal(world.combat.hp, 2.5);
    } finally { world.destroy(); }
  }
});

test('only boss lifts become one-way; the same platform keeps solid cargo contact and floors remain solid', () => {
  const world = fixture(2);
  try {
    const lift = world.boss.arenaLifts[0]; advance(world, 1);
    placeSole(world, lift.x, 719.9); step(world, 60);
    assert.equal(world._playerCollidesWith(lift.body), false);
    assert.equal(world.oneWayDecks.length, 2);
    for (const block of world.boss.arenaBlocks) assert.equal(block.body.plugin.brassbound.oneWay, undefined);
    const x = lift.x + 60, top = material(lift.body).top;
    const cargo = world._makeProp({ id: 'lift-contact-cargo', x, y: top + lift.h + 30, w: 24, h: 24, mass: 5, velocity: { x: 0, y: -10.8 } }, 0);
    Matter.Body.setVelocity(cargo, { x: 0, y: -10.8 });
    let touched = false;
    for (let frame = 0; frame < 30; frame++) {
      step(world, 120);
      touched ||= world.engine.pairs.list.some(pair => pair.isActive && !pair.isSensor && ((pair.bodyA.parent === cargo && pair.bodyB.parent === lift.body) || (pair.bodyB.parent === cargo && pair.bodyA.parent === lift.body)));
      assert.ok(material(cargo).top >= material(lift.body).bottom - .3, 'cargo rising from below still meets the solid underside');
    }
    assert.ok(touched); assert.equal(lift.body.isSensor, false);
    assert.ok(lift.body.collisionFilter.mask & cargo.collisionFilter.category);
    const floor = world.boss.catchFloor.body;
    assert.equal(world._playerCollidesWith(floor), true); assert.ok(floor.collisionFilter.mask & world.player.collisionFilter.category);
  } finally { world.destroy(); }
});

test('pause, stage replacement, retry and destruction do not retain removed lift filters or passengers', () => {
  const world = fixture(2);
  try {
    const lift = world.boss.arenaLifts[0]; advance(world, 1); placeSole(world, lift.x, 719.9); step(world, 60);
    step(world, 60, { jump: true });
    const snapshot = { time: world.time, y: world.player.position.y, top: material(lift.body).top, mask: lift.body.collisionFilter.mask };
    for (let frame = 0; frame < 40; frame++) world.update(0);
    assert.deepEqual({ time: world.time, y: world.player.position.y, top: material(lift.body).top, mask: lift.body.collisionFilter.mask }, snapshot);
    const oldLifts = world.boss.arenaLifts.map(item => item.body), solidMasks = world.oneWayDecks.map(item => item.solidMask);
    world.boss._ascend();
    assert.equal(world.oneWayDecks.length, 2);
    for (const [index, body] of oldLifts.entries()) {
      assert.equal(world.oneWayDecks.some(item => item.body === body), false);
      assert.equal(world.collidables.includes(body), false);
      assert.equal(body.collisionFilter.mask, solidMasks[index]);
    }
    advance(world, 4); assert.equal(world.boss.phase, 3);
    const previous = world.boss.arenaLifts.map(item => item.body);
    world.reset({ checkpoint: true });
    assert.equal(world.boss.phase, 3); assert.equal(world.oneWayDecks.length, 2);
    assert.ok(world.oneWayDecks.every(item => !previous.includes(item.body)));
    const remaining = world.oneWayDecks.map(item => ({ ...item }));
    world.boss._defeat();
    assert.equal(world.oneWayDecks.length, 0);
    for (const item of remaining) assert.equal(item.body.collisionFilter.mask, item.solidMask);
    assert.equal(world.bodyById.has('engine-floor'), true);
    assert.equal(world._playerCollidesWith(world.bodyById.get('engine-floor')), true);
  } finally { world.destroy(); }
});
