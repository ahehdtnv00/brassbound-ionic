import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';

const floor = { id: 'floor', x: 800, y: 720, w: 1600, h: 200 };
const makeWorld = (enemies, options = {}) => new PhysicsWorld(Matter, {
  id: 'defence-fixture', width: 1600, height: 900, spawn: { x: 200, y: 564 },
  solids: [floor], enemies, ...options,
});

function simulate(world, frames, input = () => ({}), done = () => false) {
  const events = [];
  let state = world.getState();
  for (let frame = 0; frame < frames && !state.dead && !state.won && !done(state); frame++) {
    state = world.update(1 / 60, input(state, frame));
    events.push(...state.events);
  }
  return { state, events };
}

test('a walking machine warns at a captured position before its physical charge begins', () => {
  const world = makeWorld([{ id: 'walker', kind: 'walker', x: 420, y: 599, floorY: 620, left: 270, right: 550 }]);
  try {
    let result = simulate(world, 180, () => ({}), state => !!state.enemies[0].warning);
    assert.equal(result.state.enemies[0].warning.kind, 'charge');
    const captured = result.state.enemies[0].warning.toX;
    result = simulate(world, 12, () => ({ move: -1 }));
    assert.equal(result.state.enemies[0].warning.toX, captured, 'the warning does not secretly track a dodging player');
    assert.ok(result.state.player.x < captured);
    assert.equal(result.state.combat.hp, 5, 'the warning itself does not damage the player');
    simulate(world, 120, () => ({ move: -1 }), state => state.enemies[0].state === 'charge');
    result = simulate(world, 10, () => ({ move: -1 }));
    assert.ok(world.bodyById.get('walker').velocity.x * 60 < -100, 'the motor accelerates a real contact body into the warned lane');
    assert.ok(result.state.enemies[0].x < 420);
  } finally { world.destroy(); }
});

test('ordinary movement and a held wrench attack disable a walking machine through contact', () => {
  const world = makeWorld([{ id: 'walker', kind: 'walker', x: 410, y: 599, floorY: 620, left: 340, right: 500 }]);
  try {
    const result = simulate(world, 480, () => ({ move: 1, attack: true }), state => state.enemies[0].defeated);
    assert.equal(result.state.enemies[0].defeated, true);
    assert.equal(result.state.dead, false);
    assert.ok(result.events.some(event => event.type === 'enemyHit' && event.kind === 'melee'));
    assert.ok(result.events.some(event => event.type === 'enemyDefeated'));
    assert.equal(world.combat.targets.has('walker'), false);
  } finally { world.destroy(); }
});

test('a distant turret can be disabled by returning its own visible projectile without a melee hit', () => {
  const world = makeWorld([{ id: 'turret', kind: 'turret', x: 700, y: 591, floorY: 620 }], { spawn: { x: 300, y: 564 } });
  try {
    const result = simulate(world, 900, state => ({
      attack: state.combat.projectiles.some(shot => shot.team === 'enemy' && shot.x > state.player.x && Math.abs(shot.x - state.player.x) < 105 && Math.abs(shot.y - state.player.y) < 60),
    }), state => state.enemies[0].defeated);
    assert.equal(result.state.enemies[0].defeated, true);
    assert.equal(result.state.combat.hp, 5);
    assert.ok(result.events.some(event => event.type === 'parry'));
    assert.ok(result.events.some(event => event.type === 'enemyHit' && event.kind === 'reflected'));
    assert.equal(result.events.some(event => event.type === 'enemyHit' && event.kind === 'melee'), false);
  } finally { world.destroy(); }
});

test('a drone commits to its warning line and descends into a reachable recovery window', () => {
  const world = makeWorld([{ id: 'drone', kind: 'drone', x: 500, y: 495, floorY: 620, left: 300, right: 620 }], { spawn: { x: 300, y: 564 } });
  try {
    let result = simulate(world, 180, () => ({}), state => !!state.enemies[0].warning);
    const target = { ...result.state.enemies[0].target };
    result = simulate(world, 12, () => ({ move: -1 }));
    assert.deepEqual(result.state.enemies[0].target, target);
    result = simulate(world, 240, state => ({ move: state.player.x > 190 ? -1 : 0 }), state => state.enemies[0].state === 'recover');
    assert.equal(result.state.enemies[0].vulnerable, true);
    result = simulate(world, 18);
    assert.ok(result.state.enemies[0].y > 560, 'the airborne defence descends within the wrench and jump reach');
    assert.equal(result.state.dead, false);
  } finally { world.destroy(); }
});

test('a real six-unit crate stops a supervisor charge and inflicts impact damage', () => {
  const world = makeWorld([{ id: 'warden', kind: 'warden', x: 550, y: 584, floorY: 620, left: 350, right: 700 }], {
    spawn: { x: 390, y: 564 }, props: [{ id: 'cargo', kind: 'crate', x: 450, y: 586, w: 64, h: 68, mass: 6 }],
  });
  try {
    const result = simulate(world, 360, () => ({}), state => state.enemies[0].hp < state.enemies[0].maxHp);
    const impact = result.events.find(event => event.type === 'cargoStrike');
    assert.ok(impact, 'cargo and the charging body must physically collide');
    assert.ok(impact.speed > 105);
    assert.equal(result.state.enemies[0].hp, 3);
    assert.equal(result.state.enemies[0].state, 'stunned');
    assert.equal(result.state.combat.hp, 5, 'the cargo absorbs the charge before it reaches the repairer');
    assert.equal(result.events.some(event => event.type === 'playerAttack'), false, 'the environmental solution uses no hidden attack input');
  } finally { world.destroy(); }
});

test('resting cargo does not repeatedly damage a machine without a material impact', () => {
  const world = makeWorld([{ id: 'warden', kind: 'warden', x: 550, y: 584, floorY: 620, activationX: 1400 }], {
    props: [{ id: 'cargo', kind: 'crate', x: 474, y: 586, w: 64, h: 68, mass: 6 }],
  });
  try {
    const result = simulate(world, 300);
    assert.equal(result.state.enemies[0].hp, 6);
    assert.equal(result.events.some(event => event.type === 'cargoStrike'), false);
  } finally { world.destroy(); }
});
