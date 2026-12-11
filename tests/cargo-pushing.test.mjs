import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const cargo = { id: 'released-weight', w: 64, h: 68, mass: 6, label: '6' };
const room = (extra = {}) => ({
  id: 'cargo-contact', width: 1800, height: 900, spawn: { x: 200, y: 564 },
  solids: [{ id: 'floor', x: 900, y: 720, w: 1800, h: 200 }],
  enemies: [{ id: 'carrier', kind: 'walker', x: 410, y: 599, floorY: 620, hp: 1, left: 410, right: 410, activationX: 1600, dropCargo: cargo }],
  ...extra,
});
const advance = (world, frames, input = {}, done = () => false) => {
  const events = [];
  let state = world.getState();
  for (let frame = 0; frame < frames && !state.dead && !done(state); frame++) {
    state = world.update(1 / 60, typeof input === 'function' ? input(state, frame) : input);
    events.push(...state.events);
  }
  return { state, events };
};
const defeat = world => {
  const result = advance(world, 300, { move: 1, attack: true }, state => state.enemies[0].defeated);
  assert.equal(result.state.enemies[0].defeated, true, 'ordinary grounded wrench input must reach the loaded machine');
  assert.equal(result.state.dead, false);
  return result;
};
const countWeight = world => world.props.filter(body => body.plugin.brassbound.id === cargo.id).length;

test('the authored keeper carries real material, separates it, then releases one falling six-unit weight', () => {
  const world = new PhysicsWorld(Matter, LEVELS.find(level => level.id === 'counterweight'));
  try {
    const carrier = world.enemies.units.find(unit => unit.id === 'g2-weight-keeper');
    const start = world.getState().enemies.find(unit => unit.id === carrier.id);
    assert.equal(start.cargoDrop.phase, 'carried');
    assert.equal(start.chassis.w, 48);
    assert.equal(start.cargoDrop.w, 64);
    assert.equal(start.cargoDrop.h, 68);
    assert.equal(carrier.body.parts.length, 3, 'chassis and carried weight are two actual compound parts');
    assert.ok(Matter.Query.ray([carrier.body], { x: start.cargoDrop.x - 80, y: start.cargoDrop.y }, { x: start.cargoDrop.x + 80, y: start.cargoDrop.y }, 1).length, 'the visible load cannot be walked through');
    const killed = advance(world, 500, { move: 1, attack: true }, state => state.enemies.find(unit => unit.id === carrier.id).defeated);
    assert.equal(killed.state.combat.hp, 5, 'the grounded wrench still reaches the machine without a new unavoidable contact hit');
    const dead = killed.state.enemies.find(unit => unit.id === carrier.id);
    assert.equal(dead.cargoDrop.phase, 'separating');
    assert.equal(world.bodyById.has('g2-weight-b'), false, 'a finished crate must not appear on the defeat frame');
    assert.equal(world.bodyById.get(carrier.id), carrier.body, 'the displayed load keeps its real contact while its latch separates');
    assert.equal(killed.state.plates[0].active, false);
    advance(world, 8);
    assert.equal(world.getState().enemies.find(unit => unit.id === carrier.id).cargoDrop.phase, 'separating');
    let previous = world.getState().enemies.find(unit => unit.id === carrier.id).cargoDrop;
    const released = advance(world, 20, state => {
      const current = state.enemies.find(unit => unit.id === carrier.id).cargoDrop;
      if (current.phase === 'separating') previous = current;
      return {};
    }, state => state.enemies.find(unit => unit.id === carrier.id).cargoDrop.phase === 'airborne');
    const release = released.events.find(event => event.type === 'enemyCargoRelease');
    assert.ok(release);
    assert.ok(Math.hypot(release.x - previous.x, release.y - previous.y) < 5, 'the loose body continues from the carried part, without a floor-position teleport');
    const body = world.bodyById.get('g2-weight-b');
    assert.ok(body && !body.isStatic && body.mass === 6);
    assert.equal(world.bodyById.has(carrier.id), false, 'separation replaces the compound instead of leaving a second solid weight');
    assert.equal(released.state.enemies.find(unit => unit.id === carrier.id).cargoDrop.w, 64);
    const yAtRelease = body.position.y;
    let rising = false, falling = false;
    const settled = advance(world, 150, state => {
      const actual = state.bodies.find(item => item.id === 'g2-weight-b');
      rising ||= actual.vy < -20;
      falling ||= actual.vy > 50;
      return {};
    });
    assert.ok(rising && falling, 'an ejection impulse and gravity produce a real arc');
    assert.ok(body.position.y > yAtRelease + 20);
    assert.equal(settled.state.enemies.find(unit => unit.id === carrier.id).cargoDrop.phase, 'landed');
    assert.equal(settled.events.filter(event => event.type === 'enemyCargoLand').length, 1);
    assert.equal(world.props.filter(prop => prop.plugin.brassbound.id === 'g2-weight-b').length, 1);
    assert.equal(settled.state.doors[0].open, false, 'releasing the weight is not a substitute for solving the scale');
  } finally { world.destroy(); }
});

test('a normal jump stomps the carried weight top rather than an invisible lower chassis top', () => {
  const world = new PhysicsWorld(Matter, room({ spawn: { x: 300, y: 564 } }));
  try {
    advance(world, 30);
    const carrier = world.getState().enemies[0];
    const loadedTop = carrier.cargoDrop.y - carrier.cargoDrop.h / 2;
    const chassisTop = carrier.chassis.y - carrier.chassis.h / 2;
    const result = advance(world, 90, { move: 1, jump: true }, state => state.enemies[0].defeated);
    const stomp = result.events.find(event => event.type === 'enemyStomp');
    assert.ok(stomp, 'one authored-height jump reaches the material load top');
    assert.ok(Math.abs(stomp.y - loadedTop) < 5, `stomp ${stomp.y} must match visible cargo top ${loadedTop}`);
    assert.ok(stomp.y < chassisTop - 40);
    assert.equal(result.events.some(event => event.type === 'playerAttack'), false);
    assert.equal(result.state.combat.hp, 5);
    assert.ok(result.state.player.vy < -400, 'the actual top contact produces the normal rebound');
  } finally { world.destroy(); }
});

test('walking into the side of carried cargo is a physical side contact and never a stomp', () => {
  const world = new PhysicsWorld(Matter, room({ spawn: { x: 300, y: 564 } }));
  try {
    const result = advance(world, 75, { move: 1 });
    assert.equal(result.state.enemies[0].defeated, false);
    assert.equal(result.events.some(event => event.type === 'enemyStomp'), false);
    assert.ok(result.state.combat.hp < 5, 'visible carried material participates in hostile side contact');
    assert.ok(result.state.player.x < result.state.enemies[0].cargoDrop.x);
  } finally { world.destroy(); }
});

for (const phase of ['separating', 'airborne', 'landed']) test(`saving during ${phase} restores one cargo and a death retry cannot duplicate it`, () => {
  const level = room(), world = new PhysicsWorld(Matter, level);
  let resumed;
  try {
    defeat(world);
    if (phase !== 'separating') advance(world, 180, {}, state => state.enemies[0].cargoDrop.phase === phase);
    if (phase === 'airborne') advance(world, 6);
    assert.equal(world.getState().enemies[0].cargoDrop.phase, phase);
    const savedProgress = world.getState().enemies[0].cargoDrop.progress;
    const saved = JSON.parse(JSON.stringify(world.commitReturnProgress()));
    resumed = new PhysicsWorld(Matter, level);
    resumed.restoreCheckpoint(saved);
    resumed.restoreCheckpoint(saved);
    assert.equal(resumed.getState().enemies[0].cargoDrop.phase, phase);
    assert.ok(Math.abs(resumed.getState().enemies[0].cargoDrop.progress - savedProgress) < .00001, 'reload resumes the visible separation or landing instead of restarting it');
    if (phase === 'separating') assert.equal(countWeight(resumed), 0);
    else {
      assert.equal(countWeight(resumed), 1);
      assert.ok(Math.abs(resumed.bodyById.get(cargo.id).position.x - saved.enemies.cargoDrops[0].x) < .001);
      assert.ok(Math.abs(resumed.bodyById.get(cargo.id).position.y - saved.enemies.cargoDrops[0].y) < .001);
    }
    const continued = advance(resumed, 180);
    assert.equal(countWeight(resumed), 1);
    assert.equal(continued.state.enemies[0].cargoDrop.phase, 'landed');
    assert.ok(continued.events.filter(event => event.type === 'enemyCargoRelease').length <= 1);
    resumed.killPlayer('pit'); resumed.reset({ checkpoint: true });
    assert.equal(resumed.combat.hp, resumed.combat.maxHp / 2, 'the existing death rule remains exact');
    assert.equal(resumed.getState().enemies[0].defeated, false);
    assert.equal(resumed.getState().enemies[0].cargoDrop.phase, 'carried');
    assert.equal(countWeight(resumed), 0);
    defeat(resumed); advance(resumed, 150);
    assert.equal(countWeight(resumed), 1, 'another real defeat releases one weight in the rebuilt map');
  } finally { world.destroy(); resumed?.destroy(); }
});

test('legacy defeated-enemy saves restore one settled weight without replaying a release', () => {
  const world = new PhysicsWorld(Matter, room());
  try {
    world.enemies.restoreState({ defeated: ['carrier'] });
    world.enemies.restoreState({ defeated: ['carrier'] });
    assert.equal(countWeight(world), 1);
    assert.equal(world.getState().enemies[0].cargoDrop.phase, 'landed');
    assert.equal(world.bodyById.has('carrier'), false);
    const result = advance(world, 60);
    assert.equal(result.events.some(event => event.type === 'enemyCargoRelease'), false);
    assert.equal(result.events.some(event => event.type === 'enemyCargoLand'), false);
    assert.equal(countWeight(world), 1);
  } finally { world.destroy(); }
});

test('an upper-floor carrier drops onto its actual local floor, independent of chapter coordinates', () => {
  const world = new PhysicsWorld(Matter, room({
    width: 3600, spawn: { x: 2600, y: 364 },
    solids: [{ id: 'upper-floor', x: 2900, y: 470, w: 1200, h: 100 }],
    enemies: [{ id: 'carrier', kind: 'walker', x: 2810, y: 399, floorY: 420, hp: 1, left: 2810, right: 2810, activationX: 3500, dropCargo: cargo }],
  }));
  try {
    defeat(world);
    const result = advance(world, 180);
    const drop = result.state.enemies[0].cargoDrop;
    assert.equal(drop.phase, 'landed');
    assert.ok(Math.abs(drop.y - 386) < 3, `land at the real 420-high floor, y=${drop.y}`);
    assert.equal(countWeight(world), 1);
    assert.equal(result.state.combat.hp, 5);
  } finally { world.destroy(); }
});

test('later authored machines without carried cargo do not manufacture extra puzzle weights', () => {
  const heart = LEVELS.find(level => level.id === 'heart');
  const world = new PhysicsWorld(Matter, { ...heart, spawn: { x: 4170, y: 590 } });
  try {
    const originalProps = new Set(world.props.map(body => body.plugin.brassbound.id));
    const killed = advance(world, 480, { move: 1, attack: true }, state => state.enemies.find(unit => unit.id === 'g4-last-turret').defeated);
    assert.equal(killed.state.enemies.find(unit => unit.id === 'g4-last-turret').defeated, true);
    const result = advance(world, 90);
    assert.equal(result.state.enemies.find(unit => unit.id === 'g4-last-turret').cargoDrop, null);
    assert.deepEqual(new Set(world.props.map(body => body.plugin.brassbound.id)), originalProps);
    assert.equal([...killed.events, ...result.events].some(event => event.type === 'enemyCargoRelease'), false);
  } finally { world.destroy(); }
});

const pushWorld = direction => new PhysicsWorld(Matter, room({
  enemies: [], spawn: { x: direction > 0 ? 200 : 600, y: 564 },
  props: [{ id: 'push-box', kind: 'crate', x: 400, y: 586, w: 64, h: 68, mass: 6 }],
}));
const onEdge = (point, vertices) => vertices.some((a, i) => {
  const b = vertices[(i + 1) % vertices.length], dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t) < .01;
});
for (const direction of [-1, 1]) test(`a grounded ${direction < 0 ? 'left' : 'right'} push exposes two real hand contacts and follows the moving crate`, () => {
  const world = pushWorld(direction);
  try {
    const first = advance(world, 150, { move: direction }, state => !!state.player.pushing);
    const pushing = first.state.player.pushing, body = world.bodyById.get('push-box');
    assert.ok(pushing);
    assert.equal(pushing.bodyId, 'push-box');
    assert.equal(pushing.direction, direction);
    assert.ok(pushing.normal.x * direction < -.9, 'the face normal points back toward the player');
    assert.ok(onEdge(pushing.contact, body.vertices));
    assert.ok(onEdge(pushing.upperContact, body.vertices));
    assert.ok(onEdge(pushing.lowerContact, body.vertices));
    assert.ok(pushing.effort >= .25 && pushing.effort <= 1);
    const start = body.position.x;
    const moving = advance(world, 40, { move: direction });
    assert.ok((body.position.x - start) * direction > 15);
    assert.equal(moving.state.player.pushing.bodyId, 'push-box');
    assert.equal(advance(world, 1).state.player.pushing, null, 'no movement intent means no push pose');
    assert.equal(advance(world, 1, { move: -direction }).state.player.pushing, null, 'moving away from the contact must release the hands');
  } finally { world.destroy(); }
});

for (const action of ['jump', 'attack', 'grapple', 'dash']) test(`${action} owns the pose instead of a stale side-contact push`, () => {
  const world = pushWorld(1);
  try {
    advance(world, 150, { move: 1 }, state => !!state.player.pushing);
    assert.ok(world.getState().player.pushing);
    const input = { move: 1 };
    if (action === 'grapple') assert.equal(world.setGrapple(400, 586), true);
    else if (action === 'dash') input.dashPressed = true;
    else input[action] = true;
    const result = advance(world, 1, input);
    assert.equal(result.state.player.pushing, null);
    if (action === 'jump') assert.equal(result.state.player.grounded, false);
    if (action === 'attack') assert.ok(result.state.combat.attack);
    if (action === 'dash') assert.equal(result.state.combat.dash.active, true);
  } finally { world.destroy(); }
});

test('static walls and a crate under the soles do not become side-push targets', () => {
  const wall = new PhysicsWorld(Matter, room({ enemies: [], solids: [
    { id: 'floor', x: 900, y: 720, w: 1800, h: 200 }, { id: 'wall', x: 400, y: 500, w: 64, h: 240 },
  ] }));
  const top = new PhysicsWorld(Matter, room({ enemies: [], spawn: { x: 400, y: 490 }, props: [{ id: 'box', kind: 'crate', x: 400, y: 586, w: 64, h: 68, mass: 6 }] }));
  try {
    assert.equal(advance(wall, 150, { move: 1 }).state.player.pushing, null);
    const landed = advance(top, 60);
    assert.equal(landed.state.player.grounded, true);
    assert.equal(landed.state.player.groundKind, 'crate');
    assert.equal(advance(top, 3, { move: 1 }).state.player.pushing, null);
  } finally { wall.destroy(); top.destroy(); }
});
