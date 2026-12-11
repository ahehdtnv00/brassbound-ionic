import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const material = body => {
  const vertices = (body.parts.length > 1 ? body.parts.slice(1).filter(part => !part.isSensor) : [body]).flatMap(part => part.vertices);
  return { top: Math.min(...vertices.map(v => v.y)), bottom: Math.max(...vertices.map(v => v.y)) };
};
const advance = (world, seconds, input = {}, hz = 60) => {
  for (let frame = 0; frame < Math.round(seconds * hz); frame++) world.update(1 / hz, input);
};
const foundry = LEVELS.find(level => level.id === 'foundry');
const fixture = (x = 1800, { pipe = true, y = 445 } = {}) => ({
  id: 'service-deck-contact', width: 2400, height: 900, spawn: { x, y },
  // Keep the authored lip, floor height, compound player and solid pipe.
  solids: foundry.solids.filter(solid => ['fo-stair-a', 'fo-service-deck'].includes(solid.id)).map(solid => ({ ...solid })),
  portals: pipe ? foundry.portals.map(portal => ({ ...portal, pipe: { ...portal.pipe } })) : [],
});
const jumpOntoDeck = (world, hz) => {
  let cleared = false, risingThrough = false;
  for (let frame = 0; frame < Math.round(1.4 * hz); frame++) {
    const p = world.getState().player, dx = 1800 - p.x;
    let move = Math.abs(dx) < 4 && Math.abs(p.vx) < 20 ? 0 : Math.sign(dx);
    if (Math.sign(p.vx) === Math.sign(dx) && Math.abs(dx) < p.vx ** 2 / 3200 + 4) move = -Math.sign(p.vx);
    const state = world.update(1 / hz, { move, jump: frame === 0 });
    const bounds = material(world.player);
    if (bounds.bottom < 376) cleared = true;
    if (state.player.vy < -15 && bounds.top < 398 && bounds.bottom > 380) {
      risingThrough = true;
      assert.equal(state.player.grounded, false, 'neither the material body nor its foot sensor invents a floor while rising through the deck');
    }
  }
  assert.ok(cleared && risingThrough, 'one ordinary jump passes the underside and raises the full sole above the lip');
  assert.ok(world.getState().player.grounded);
  assert.ok(Math.abs(material(world.player).bottom - 380) < .2, 'the descending player lands on the same solid upper face');
  assert.ok(world.player.position.x > 1770 && world.player.position.x < 1825);
  assert.equal(world.getState().combat.hp, 5);
};

test('only the six main service supports opt into player-only one-way contact', () => {
  const supports = LEVELS.flatMap(level => level.solids.filter(solid => solid.oneWay).map(solid => ({ level, solid })));
  assert.equal(supports.length, 6);
  for (const { level, solid } of supports) {
    assert.equal(solid.h, 18);
    assert.equal(level.portals[0].supportId, solid.id);
    const world = new PhysicsWorld(Matter, level);
    try {
      const pipe = world.bodyById.get(world.portals[0].bodyId);
      assert.equal(pipe.isSensor, false);
      assert.equal(pipe.plugin.brassbound.oneWay, undefined);
    } finally { world.destroy(); }
  }
});

for (const hz of [30, 60, 144]) test(`the foundry lip and directly-under positions need no backward step at ${hz} Hz`, () => {
  for (const x of [1752, 1764, 1800]) {
    const world = new PhysicsWorld(Matter, fixture(x));
    try { advance(world, .5, {}, hz); jumpOntoDeck(world, hz); }
    finally { world.destroy(); }
  }
});

for (const hz of [30, 60, 144]) test(`a fast descent still catches the thin service deck at ${hz} Hz`, () => {
  const world = new PhysicsWorld(Matter, fixture(1800, { y: 300 }));
  try {
    Matter.Body.setVelocity(world.player, { x: 0, y: 15 });
    advance(world, .8, {}, hz);
    assert.ok(world.getState().player.grounded);
    assert.ok(Math.abs(material(world.player).bottom - 380) < .2);
    assert.equal(world.getState().combat.hp, 5);
  } finally { world.destroy(); }
});

test('the pipe underside stays solid and cannot snap an overlapping repairer onto the deck', () => {
  const world = new PhysicsWorld(Matter, fixture(1880));
  try {
    advance(world, .5);
    let highestHead = Infinity, reachedDeck = false;
    for (let frame = 0; frame < 90; frame++) {
      const state = world.update(1 / 60, { jump: frame === 0 });
      highestHead = Math.min(highestHead, material(world.player).top);
      reachedDeck ||= state.player.grounded && material(world.player).bottom < 400;
    }
    assert.ok(highestHead > 379 && highestHead < 382, 'the head reaches the real pipe bottom after passing through the thin support');
    assert.equal(reachedDeck, false, 'turning downward below the deck never promotes an embedded body to its top');
    assert.ok(Math.abs(material(world.player).bottom - 470) < .2);
    assert.equal(world.getState().portals[0].inRange, false);
  } finally { world.destroy(); }
});

test('cargo and enemies retain solid contact while the repairer passes through the same deck', () => {
  const world = new PhysicsWorld(Matter, {
    id: 'shared-solid-deck', width: 1400, height: 900, spawn: { x: 250, y: 595 },
    solids: [{ id: 'floor', x: 700, y: 670, w: 1400, h: 100 }, { id: 'service-deck', x: 700, y: 539, w: 1000, h: 18, oneWay: true }],
    props: [{ id: 'rising-cargo', x: 500, y: 594, w: 32, h: 32, mass: 6, velocity: { x: 0, y: -10.8 } }, { id: 'falling-cargo', x: 750, y: 470, w: 32, h: 32, mass: 6 }],
    enemies: [{ id: 'resting-machine', kind: 'walker', x: 1050, y: 470, floorY: 620, activationX: 2000 }],
  });
  try {
    let cargoTop = Infinity, playerCleared = false;
    for (let frame = 0; frame < 120; frame++) {
      world.update(1 / 60, { jump: frame === 10 });
      cargoTop = Math.min(cargoTop, material(world.bodyById.get('rising-cargo')).top);
      playerCleared ||= material(world.player).bottom < 526;
    }
    assert.ok(playerCleared, 'the player-only exception is active during the shared contact simulation');
    assert.ok(cargoTop >= 547, 'rising cargo is still stopped by the underside');
    assert.ok(Math.abs(material(world.bodyById.get('falling-cargo')).bottom - 530) < .2);
    assert.ok(Math.abs(material(world.bodyById.get('resting-machine')).bottom - 530) < .2);
  } finally { world.destroy(); }
});

test('pausing during overlap and rebuilding the room preserve pass-through and landing rules', () => {
  const world = new PhysicsWorld(Matter, fixture(1800));
  try {
    advance(world, .5);
    for (let frame = 0; frame < 20; frame++) {
      world.update(1 / 120, { jump: frame === 0 });
      const b = material(world.player);
      if (b.top < 398 && b.bottom > 380) break;
    }
    const paused = { x: world.player.position.x, y: world.player.position.y, time: world.time };
    for (let frame = 0; frame < 40; frame++) world.update(0);
    assert.deepEqual({ x: world.player.position.x, y: world.player.position.y, time: world.time }, paused);
    advance(world, 1);
    assert.ok(Math.abs(material(world.player).bottom - 380) < .2);
    world.reset();
    advance(world, .5);
    assert.ok(Math.abs(material(world.player).bottom - 470) < .2, 'a reset below the deck cannot inherit an upper-face collision state');
    jumpOntoDeck(world, 60);
  } finally { world.destroy(); }
});
