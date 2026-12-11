import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import Matter from 'matter-js';
import { PhysicsWorld, PHYSICS } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { createEscapeLevel } from '../game-escape.js';

// Exercise the real UI selector, its 120 ms held-E retry, and its input mapping
// against Matter. These are simulations, not browser playtest sessions.
const source = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const section = (start, end) => {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Controller boundary exists: ${start}`);
  return source.slice(from, to);
};
const autoSource = section('function tryAutoGrapple()', 'function nearbyDevice(');
const frameInput = section("    if ((keys.has('KeyE')", '    if (world.level.boss');
const queueReset = section('    jumpQueued = false;', '    elapsed += dt;');

function controller(world) {
  const context = {
    world, state: world.getState(), mode: 'playing', PHYSICS,
    keys: new Set(), touches: new Set(), nextAutoAim: 0, grappleSource: null,
    jumpQueued: false, interactQueued: false, pipeQueued: false,
    attackQueued: false, attackPointer: null, queuedAttackFacing: null,
    dashQueued: false, repairQueued: false, pointer: { x: 0, y: 0 },
  };
  context.touchDown = action => context.touches.has(action);
  vm.createContext(context);
  vm.runInContext(`${autoSource}\nfunction tick(dt, now) {
    ${frameInput}
    state = world.update(dt, input);
    ${queueReset}
    return state;
  }`, context);
  let now = 0;
  const events = [];
  return {
    world, events,
    get state() { return context.state; },
    press(keys = [], touches = []) {
      const wasGrappling = context.keys.has('KeyE') || context.touches.has('grapple');
      const wasJumping = context.keys.has('Space') || context.touches.has('jump');
      context.keys = new Set(keys); context.touches = new Set(touches);
      const grappling = context.keys.has('KeyE') || context.touches.has('grapple');
      const jumping = context.keys.has('Space') || context.touches.has('jump');
      if (jumping && !wasJumping) context.jumpQueued = true;
      if (wasGrappling && !grappling) { world.releaseGrapple(); context.grappleSource = null; }
      if (grappling && !wasGrappling) context.tryAutoGrapple();
    },
    step() {
      now += 1000 / 60;
      const state = context.tick(1 / 60, now);
      events.push(...state.events);
      return state;
    },
    advance(seconds) {
      for (let frame = 0; frame < Math.round(seconds * 60) && !context.state.dead && !context.state.won; frame++) this.step();
      return context.state;
    },
  };
}

const floorRoom = extra => ({
  id: 'auto-grapple', width: 1600, height: 900, spawn: { x: 500, y: 590 },
  solids: [{ id: 'floor', x: 800, y: 670, w: 1600, h: 100 }], ...extra,
});

for (const touch of [false, true]) for (const crossingIndex of [0, 1]) test(`escape cable crossing ${crossingIndex + 1}: ${touch ? 'touch' : 'keyboard'} hold transfers only to reachable rings and releases onto the far bank`, () => {
  const level = createEscapeLevel(), crossing = level.escape.grappleCrossings[crossingIndex];
  // A focused start on the unchanged final approach. Full escape tests start
  // at the real entrance; this check specifically exercises game.js controls.
  level.spawn = { x: crossing.from - 300, y: crossing.top - 30 };
  const world = new PhysicsWorld(Matter, level, { difficulty: 'normal' });
  try {
    const c = controller(world); c.advance(.3);
    c.press(touch ? [] : ['KeyD'], touch ? ['right'] : []);
    while (c.state.player.x < crossing.from - 115 && !c.state.dead) c.step();
    c.press(touch ? [] : ['KeyD', 'Space', 'KeyE', 'KeyW'], touch ? ['right', 'jump', 'grapple', 'reel'] : []);
    for (let i = 0; i < 60 * 15 && c.state.player.x < crossing.to + 70 && !c.state.dead; i++) c.step();
    const ringIds = new Set(c.events.filter(event => event.type === 'grapple').map(event => event.id));
    assert.ok(ringIds.size >= crossing.anchorIds.length - 1, `several real handovers, saw ${[...ringIds]}`);
    assert.equal(c.state.dead, false);
    assert.ok(c.state.player.x >= crossing.to + 70, `crossed with the real selector, x=${c.state.player.x}`);
    c.press(touch ? [] : ['KeyD'], touch ? ['right'] : []);
    for (let i = 0; i < 90 && !c.state.player.grounded && !c.state.dead; i++) c.step();
    assert.equal(c.state.rope, null);
    assert.equal(c.state.player.grounded, true);
    assert.equal(c.state.dead, false);
    assert.ok(c.state.player.x >= crossing.to);
    assert.equal(c.events.some(event => event.type === 'playerDash'), false);
  } finally { world.destroy(); }
});

for (const running of [false, true]) test(`heart final island: a ${running ? 'running' : 'stationary'} approach permits a deliberate correction after release`, () => {
  const heart = LEVELS.find(level => level.id === 'heart');
  const landing = heart.solids.find(body => body.id === 'g4-middle-landing');
  // A focused reproduction of the R019 geometry, not a campaign completion.
  // The real floors, gaps and rings are unchanged. Running speed is built by
  // ordinary D input, with no body, velocity, health or puzzle-state injection.
  const world = new PhysicsWorld(Matter, {
    id: 'heart-release-landing', width: heart.width, height: heart.height,
    spawn: { x: running ? 4180 : 4300, y: 590 },
    solids: heart.solids, anchors: heart.anchors, hazards: heart.hazards,
  }, { difficulty: 'normal' });
  try {
    const c = controller(world); c.advance(.5);
    if (running) {
      c.press(['KeyD']);
      for (let frame = 0; frame < 120 && c.state.player.x < 4300; frame++) c.step();
    }
    assert.equal(c.state.player.grounded, true);
    assert.ok(running ? c.state.player.vx > 330 : Math.abs(c.state.player.vx) < 1);
    c.press(['KeyD', 'Space', 'KeyE', 'KeyW']); c.advance(.8);
    assert.equal(c.state.rope?.targetId, 'g4-anchor-c');
    c.press(['KeyD']); c.advance(.4);
    assert.equal(c.state.rope, null);
    assert.ok(c.state.player.vx > 500, 'keep forward motion until the player explicitly counter-steers');
    c.press(['KeyA']); c.advance(.45);
    c.press([]); c.advance(.8);
    assert.equal(c.state.dead, false);
    assert.equal(c.state.player.grounded, true);
    assert.ok(c.state.player.x > landing.x - landing.w / 2 && c.state.player.x < landing.x + landing.w / 2, `land on the actual narrow island, x=${c.state.player.x}`);
    assert.equal(c.state.combat.hp, 5);
  } finally { world.destroy(); }
});

for (const [name, keys, touches] of [
  ['D', ['KeyD', 'Space', 'KeyE', 'KeyW'], []],
  ['right arrow', ['ArrowRight', 'Space', 'KeyE', 'ArrowUp'], []],
  ['touch', [], ['right', 'jump', 'grapple', 'reel']],
]) test(`${name}: a forward jump waits for the next ring instead of grabbing the previous bridge ring`, () => {
  // The unchanged authored gap starts at 2900. At 2792 the forward ring is
  // just outside reach while the previous ring at 2500 is still reachable.
  const level = LEVELS.find(item => item.id === 'gatehouse');
  const world = new PhysicsWorld(Matter, { ...level, spawn: { x: 2792, y: 590 } }, { difficulty: 'easy' });
  try {
    const c = controller(world); c.advance(.5);
    assert.equal(c.state.player.grounded, true);
    assert.equal(world.findGrappleTarget(3060, 285), null);
    assert.equal(world.findGrappleTarget(2500, 325)?.id, 'g1-bridge-rescue');
    c.press(keys, touches);
    assert.equal(world.rope?.targetId ?? null, null, 'forward intent must not attach to a fixed ring behind the player');
    c.advance(1.02);
    assert.equal(c.events.find(event => event.type === 'grapple')?.id, 'g1-anchor-b', 'held E retries after takeoff brings the next ring into range');
    assert.ok(c.events.every(event => event.type !== 'grapple' || event.id !== 'g1-bridge-rescue'));
    c.press(name === 'touch' ? [] : [keys[0]], name === 'touch' ? ['right'] : []);
    c.advance(.9);
    assert.equal(c.state.dead, false);
    assert.ok(c.state.player.x >= 3220, `land beyond the actual pit, x=${c.state.player.x}`);
    assert.equal(c.state.combat.hp, 5);
  } finally { world.destroy(); }
});

test('leftward intent also ignores a fixed ring behind while a stationary cast may use it', () => {
  const world = new PhysicsWorld(Matter, floorRoom({
    anchors: [{ id: 'behind', x: 700, y: 320 }, { id: 'ahead', x: 160, y: 300 }],
  }));
  try {
    const c = controller(world); c.advance(.5);
    c.press(['ArrowLeft', 'KeyE']);
    assert.equal(world.rope?.targetId ?? null, null);
    c.press([]); c.step(); c.press(['KeyE']);
    assert.equal(world.rope?.targetId, 'behind', 'without movement intent, a reachable ring remains available');
  } finally { world.destroy(); }
});

test('a nearly overhead fixed ring remains reachable when it is only slightly behind', () => {
  const world = new PhysicsWorld(Matter, floorRoom({ anchors: [{ id: 'overhead', x: 450, y: 320 }] }));
  try {
    const c = controller(world); c.advance(.5); c.press(['KeyD', 'KeyE']);
    assert.equal(world.rope?.targetId, 'overhead');
  } finally { world.destroy(); }
});

for (const direction of [-1, 1]) test(`walking ${direction < 0 ? 'left' : 'right'} can still pull magnetic cargo from behind`, () => {
  const startX = 500 - direction * 150;
  const world = new PhysicsWorld(Matter, floorRoom({
    props: [{ id: 'cargo', kind: 'crate', x: startX, y: 586, w: 64, h: 68, mass: 6, magnetic: true }],
  }));
  try {
    const c = controller(world); c.advance(.5);
    c.press([direction < 0 ? 'KeyA' : 'KeyD', 'KeyE', 'KeyW']);
    assert.equal(world.rope?.targetId, 'cargo');
    c.advance(.6);
    const cargo = c.state.bodies.find(body => body.id === 'cargo');
    assert.ok((cargo.x - startX) * direction > 15, 'the actual movable mass follows the retreating player');
    assert.equal(c.state.dead, false);
  } finally { world.destroy(); }
});

test('a legitimate phase-two retry can auto-grapple the moving boss weight while retreating from it', () => {
  const level = LEVELS.find(item => item.id === 'engine');
  const world = new PhysicsWorld(Matter, level, {
    runState: { hp: 2.5, maxHp: 5, difficulty: 'normal', bossProgress: { engine: 2 }, seenCinematics: ['engine-intro', 'engine-phase-2'] },
  });
  try {
    const c = controller(world); c.advance(.3);
    c.press(['KeyD']);
    for (let frame = 0; frame < 120 && c.state.player.x < 475; frame++) c.step();
    c.press(['KeyD', 'Space']);
    for (let frame = 0; frame < 120 && c.state.player.x < 995 && !c.state.dead; frame++) c.step();
    c.press([]); c.advance(.2);
    assert.equal(c.state.dead, false);
    assert.ok(c.state.player.grounded && c.state.player.y < 510, 'ordinary walking and one jump reach the real central deck');
    const weight = c.state.boss.mechanisms.find(item => item.kind === 'counterweight');
    assert.ok(c.state.player.x - weight.x > 70, 'the movable weight is behind the rightward input');
    c.press(['KeyD', 'KeyE', 'KeyW']);
    assert.equal(world.rope?.targetId, weight.id, 'the body-backed boss anchor remains available even though it is not marked magnetic');
    for (let frame = 0; frame < 120 && !world.boss.counterweight.latched && !c.state.dead; frame++) {
      const move = c.state.player.x < 1000 - 7 ? 'KeyD' : c.state.player.x > 1000 + 7 ? 'KeyA' : null;
      c.press([...(move ? [move] : []), 'KeyE', 'KeyW']); c.step();
    }
    assert.equal(world.boss.counterweight.latched, true);
    assert.equal(c.state.dead, false);
    assert.equal(c.state.combat.hp, 2.5);
  } finally { world.destroy(); }
});
