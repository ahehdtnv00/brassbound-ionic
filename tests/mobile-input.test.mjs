// Real controller handlers feed a real Matter world. The DOM fixture supplies
// independent fingers and capture loss; visual viewport QA remains in-browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import Matter from 'matter-js';
import { PhysicsWorld, PHYSICS } from '../game-physics.js';

const source = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
function section(start, end, after = 0) {
  const from = source.indexOf(start, after), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Controller boundary exists: ${start}`);
  return source.slice(from, to);
}
const touchSource = section("document.querySelectorAll('[data-touch]').forEach(button => {", "$('start-button').addEventListener", source.indexOf("canvas.addEventListener('wheel'"));
const handlers = [
  section('function clearInputs()', 'function announce('),
  section('function pause()', 'function checkpointReset('),
  section('function tryAutoGrapple()', 'function nearbyDevice('),
  section('const gameKeys = ', "canvas.addEventListener('wheel'"),
  touchSource,
  section("addEventListener('blur', pause);", 'function refreshMusicMenu('),
].join('\n');
const inputSource = section('    const input = {', '    if (world.level.boss');
const consumeSource = section('    state = world.update(dt, input);', '    elapsed += dt;');

function fixture() {
  const world = new PhysicsWorld(Matter, {
    id: 'mobile-input', width: 1600, height: 1000, spawn: { x: 200, y: 550 },
    solids: [{ id: 'floor', x: 800, y: 670, w: 1600, h: 100 }],
    anchors: [{ id: 'ring', x: 200, y: 300 }],
  });
  for (let n = 0; n < 60; n++) world.update(1 / 120);
  const windowHandlers = new Map(), documentHandlers = new Map();
  const element = action => {
    const listeners = new Map(), captures = new Set(), classes = new Set();
    return {
      dataset: { touch: action }, listeners, captures, classes,
      classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
      addEventListener: (name, handler) => listeners.set(name, handler),
      setPointerCapture: id => captures.add(id), hasPointerCapture: id => captures.has(id),
      releasePointerCapture(id) {
        if (captures.delete(id)) listeners.get('lostpointercapture')?.({ type: 'lostpointercapture', pointerId: id });
      },
      focus() {},
    };
  };
  const buttons = new Map(['left', 'right', 'jump', 'attack', 'dash', 'grapple', 'reel'].map(action => [action, element(action)]));
  const context = {
    world, state: world.getState(), mode: 'playing', pausedMode: 'playing', pipeTransit: null,
    PHYSICS, keys: new Set(), touchPointers: new Map(), touchQueueOwners: new Map(),
    pointer: null, pointerClient: null, primaryPointer: null, attackPointer: null, grappleSource: null,
    jumpQueued: false, attackQueued: false, dashQueued: false, interactQueued: false,
    pipeQueued: false, repairQueued: false, queuedAttackFacing: null,
    innerWidth: 390, innerHeight: 844, previousFrame: 0,
    canvas: element('canvas'), renderer: { toWorld: (x, y) => ({ x, y }), resize() {} },
    audio: { setPaused() {}, unlock() {} }, music: { unlock() {}, setPaused() {} },
    performance: { now: () => 1000 }, announce() {}, syncMusic() {},
    $: () => ({ focus() {} }), checkpointReset() {},
    document: {
      hidden: false, querySelector: () => null, querySelectorAll: () => [...buttons.values()],
      addEventListener: (name, handler) => documentHandlers.set(name, handler),
    },
    addEventListener: (name, handler) => windowHandlers.set(name, handler),
  };
  context.touchDown = action => [...context.touchPointers.values()].includes(action);
  context.setMode = next => { context.mode = next; };
  vm.createContext(context); vm.runInContext(handlers, context);
  context.readInput = vm.runInContext(`() => { ${inputSource} return input; }`, context);
  const consumeQueues = consumeSource.slice(consumeSource.indexOf('    jumpQueued = false;'));
  context.tick = dt => {
    if (context.mode !== 'playing') return context.state;
    context.state = world.update(dt, context.readInput());
    vm.runInContext(consumeQueues, context);
    return context.state;
  };
  context.advance = seconds => {
    const events = [];
    for (let n = 0; n < Math.round(seconds * 120); n++) events.push(...context.tick(1 / 120).events);
    return events;
  };
  const event = (type, changes = {}) => ({ type, pointerType: 'touch', pointerId: 1, button: 0, buttons: 1, clientX: 200, clientY: 300, preventDefault() {}, repeat: false, ...changes });
  context.touch = (action, type, pointerId = 1) => buttons.get(action).listeners.get(type)(event(type, { pointerId }));
  context.key = (type, code) => windowHandlers.get(type)(event(type, { code }));
  context.mouse = (type, changes = {}) => context.canvas.listeners.get(type)(event(type, { pointerType: 'mouse', ...changes }));
  context.fire = type => windowHandlers.get(type)?.(event(type));
  context.hide = () => { context.document.hidden = true; documentHandlers.get('visibilitychange')(); };
  context.buttons = buttons;
  context.destroy = () => world.destroy();
  return context;
}

test('independent fingers can move, jump, strike, grapple and reel without stealing another hold', () => {
  const c = fixture(); try {
    for (const [i, action] of ['right', 'jump', 'attack', 'grapple', 'reel'].entries()) c.touch(action, 'pointerdown', i + 1);
    const input = c.readInput(), before = c.state.player;
    assert.equal(input.move, 1); assert.equal(input.jump, true); assert.equal(input.attack, true); assert.equal(input.reel, 1);
    assert.ok(c.world.rope);
    const events = c.advance(.12);
    assert.ok(c.state.player.x > before.x); assert.ok(c.state.player.y < before.y);
    assert.ok(events.some(e => e.type === 'jump')); assert.ok(events.some(e => e.type === 'playerAttack'));
    c.touch('jump', 'pointerup', 2);
    assert.equal(c.readInput().jump, false); assert.equal(c.readInput().move, 1); assert.equal(c.readInput().attack, true);
    c.touch('grapple', 'pointerup', 4); assert.equal(c.world.rope, null); assert.equal(c.readInput().reel, 1);
    c.touch('right', 'pointerup', 1); c.touch('attack', 'pointerup', 3); c.touch('reel', 'pointerup', 5);
    assert.equal(c.touchPointers.size, 0);
  } finally { c.destroy(); }
});

test('a completed quick touch fires once, while cancellation before a frame fires nothing', () => {
  for (const action of ['jump', 'attack', 'dash']) for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    const c = fixture(); try {
      c.touch(action, 'pointerdown'); c.touch(action, end);
      const type = { jump: 'jump', attack: 'playerAttack', dash: 'playerDash' }[action];
      const events = c.advance(.5);
      assert.equal(events.filter(e => e.type === type).length, end === 'pointerup' ? 1 : 0, `${action}: ${end}`);
      assert.equal(c.touchPointers.size, 0); assert.equal(c.buttons.get(action).captures.size, 0);
    } finally { c.destroy(); }
  }
});

test('a cancelled transferred touch queue preserves the active attack and another held movement', () => {
  const c = fixture(); try {
    c.touch('attack', 'pointerdown', 1); c.tick(1 / 120); c.touch('attack', 'pointerup', 1); c.tick(0);
    const swing = c.world.combat.attack; assert.ok(swing);
    c.touch('right', 'pointerdown', 2); c.touch('attack', 'pointerdown', 3); c.tick(0);
    assert.equal(c.world.combat.attackQueued, true);
    c.touch('attack', 'pointercancel', 3);
    assert.equal(c.world.combat.attackQueued, false); assert.equal(c.world.combat.attack, swing); assert.equal(c.readInput().move, 1);
    const events = c.advance(.7); assert.equal(events.filter(e => e.type === 'playerAttack').length, 0);
    for (const action of ['jump', 'dash']) {
      c.touch(action, 'pointerdown', 4); c.tick(0); c.touch(action, 'pointercancel', 4);
      const events = c.advance(.3); assert.equal(events.some(e => e.type === (action === 'jump' ? 'jump' : 'playerDash')), false);
    }
  } finally { c.destroy(); }
});

test('later keyboard and mouse presses survive cancellation of an older touch', () => {
  for (const [action, code, type] of [['jump', 'Space', 'jump'], ['attack', 'KeyJ', 'playerAttack'], ['dash', 'ShiftLeft', 'playerDash']]) {
    const c = fixture(); try {
      c.touch(action, 'pointerdown', 1); c.tick(0);
      c.key('keydown', code); c.key('keyup', code); c.touch(action, 'pointercancel', 1);
      assert.ok(c.advance(.3).some(e => e.type === type), action);
    } finally { c.destroy(); }
  }
  const c = fixture(); try {
    c.touch('attack', 'pointerdown', 1); c.tick(0);
    c.mouse('pointerdown', { pointerId: 9, clientX: 500 }); c.mouse('pointerup', { pointerId: 9 }); c.touch('attack', 'pointercancel', 1);
    const events = c.advance(.3); assert.ok(events.some(e => e.type === 'playerAttack' && e.facing === 1));
  } finally { c.destroy(); }
});

test('two fingers on one action retain the remaining hold and cancel only after the last finger', () => {
  const c = fixture(); try {
    c.touch('attack', 'pointerdown', 1); c.touch('attack', 'pointerdown', 2); c.touch('attack', 'pointercancel', 2);
    assert.equal(c.readInput().attack, true); assert.equal(c.attackQueued, true); assert.equal(c.buttons.get('attack').classes.has('held'), true);
    c.touch('attack', 'pointercancel', 1);
    assert.equal(c.readInput().attack, false); assert.equal(c.attackQueued, false); assert.equal(c.buttons.get('attack').classes.has('held'), false);
    assert.equal(c.advance(.4).some(e => e.type === 'playerAttack'), false);
  } finally { c.destroy(); }
});

test('touch grapple release preserves a pointer-owned rope and shares a keyboard-owned hold', () => {
  const c = fixture(); try {
    c.mouse('pointerdown', { pointerId: 9, button: 2, buttons: 2 }); c.state = c.world.getState();
    const rope = c.world.rope; assert.ok(rope); assert.equal(c.grappleSource, 'pointer');
    c.touch('grapple', 'pointerdown', 1); c.touch('grapple', 'pointerup', 1);
    assert.equal(c.world.rope, rope); assert.equal(c.grappleSource, 'pointer');
    c.mouse('pointerup', { pointerId: 9, button: 2, buttons: 0 }); c.state = c.world.getState();
    c.key('keydown', 'KeyE'); c.state = c.world.getState(); c.touch('grapple', 'pointerdown', 2);
    c.key('keyup', 'KeyE'); assert.ok(c.world.rope);
    c.touch('grapple', 'pointercancel', 2); assert.equal(c.world.rope, null);
  } finally { c.destroy(); }
});

test('pause, blur, rotation, resize and hidden tabs release every touch capture and queued action', () => {
  for (const cause of ['pause', 'blur', 'orientationchange', 'resize', 'hidden']) {
    const c = fixture(); try {
      c.touch('grapple', 'pointerdown', 1); c.touch('right', 'pointerdown', 2); c.touch('attack', 'pointerdown', 3); c.touch('jump', 'pointerdown', 4); c.tick(0);
      const rope = c.world.rope; assert.ok(rope);
      if (cause === 'pause') c.pause();
      else if (cause === 'hidden') c.hide();
      else { if (cause === 'resize') { c.innerWidth = 844; c.innerHeight = 390; } c.fire(cause); }
      assert.equal(c.mode, 'paused', cause); assert.equal(c.world.rope, rope, cause);
      assert.equal(c.touchPointers.size, 0); assert.equal(c.touchQueueOwners.size, 0);
      assert.ok([...c.buttons.values()].every(button => button.captures.size === 0 && !button.classes.has('held')));
      assert.equal(c.world.jumpBuffer, 0); assert.equal(c.world.combat.attackQueued, false);
      c.document.hidden = false; c.resume();
      assert.equal(c.advance(.3).some(e => ['jump', 'playerAttack', 'playerDash'].includes(e.type)), false, cause);
    } finally { c.destroy(); }
  }
});

test('locked or paused scenes cannot capture or queue a new touch', () => {
  const c = fixture(); try {
    c.state.inputLocked = true; c.touch('attack', 'pointerdown', 1);
    c.state.inputLocked = false; c.mode = 'paused'; c.touch('jump', 'pointerdown', 2);
    assert.equal(c.touchPointers.size, 0); assert.equal(c.attackQueued, false); assert.equal(c.jumpQueued, false);
    assert.ok([...c.buttons.values()].every(button => button.captures.size === 0));
  } finally { c.destroy(); }
});
