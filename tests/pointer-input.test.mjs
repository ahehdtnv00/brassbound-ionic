// Input-event regression checks use the actual canvas handlers and real combat
// queues. The small DOM fixture supplies event delivery and pointer capture;
// these checks do not replace the browser smoke test.
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { CombatSystem } from '../game-combat.js';

const source = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const section = (start, end) => {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Handler boundary exists: ${start}`);
  return source.slice(from, to);
};
const handlersSource = section('function queuePointerAttack()', "canvas.addEventListener('wheel'");
const clearSource = section('function clearInputs()', 'function announce(');
const pauseSource = section('function pause()', 'function resume(');

function fixture() {
  const handlers = new Map(), captures = new Set(), calls = [];
  const context = {
    handlers, captures, calls, mode: 'playing',
    renderer: { toWorld: (x, y) => ({ x, y }) },
    state: { inputLocked: false, player: { x: 500, y: 500, facing: 1 } },
    pointer: null, pointerClient: null, primaryPointer: null, attackPointer: null,
    grappleSource: null, attackQueued: false, queuedAttackFacing: null,
    jumpQueued: false, interactQueued: false, dashQueued: false, repairQueued: false,
    keys: new Set(), touchPointers: new Map(), touchQueueOwners: new Map(),
    document: { querySelectorAll: () => [] },
    audio: { setPaused: value => calls.push(['audioPaused', value]) },
    $: () => ({ focus() {} }),
  };
  context.setMode = next => { context.mode = next; };
  context.canvas = {
    addEventListener: (name, handler) => handlers.set(name, handler),
    focus() {},
    setPointerCapture: id => captures.add(id),
    hasPointerCapture: id => captures.has(id),
    releasePointerCapture: id => captures.delete(id),
  };
  context.world = {
    level: { playerMaxHp: 5 }, M: {}, time: 0, entryRunState: {},
    rope: null, castSucceeds: true,
    setGrapple(x, y) {
      calls.push(['cast', x, y, this.castSucceeds]);
      if (!this.castSucceeds) return false;
      this.rope = { x, y }; return true;
    },
    releaseGrapple() { calls.push(['release']); this.rope = null; },
    clearInputState() { this.combat.clearInputState(); },
  };
  context.world.combat = new CombatSystem(context.world);
  vm.createContext(context);
  vm.runInContext(handlersSource + '\n' + clearSource + '\n' + pauseSource, context);
  context.fire = (type, changes = {}) => handlers.get(type)({
    type, pointerType: 'mouse', pointerId: 1, button: 0, buttons: 0,
    clientX: 300, clientY: 300, preventDefault() {}, ...changes,
  });
  context.transferAttackQueue = () => {
    context.world.combat.queueInput({
      attack: context.attackPointer !== null,
      attackPressed: context.attackQueued,
      attackFacing: context.attackPointer !== null ? Math.sign(context.pointer.x - context.state.player.x) : context.queuedAttackFacing ?? undefined,
    });
    context.attackQueued = false; context.queuedAttackFacing = null;
  };
  return context;
}

const cases = {
  'fast left tap preserves its one queued direction'() {
    const c = fixture(); c.fire('pointerdown', { buttons: 1 }); c.fire('pointerup');
    assert.equal(c.attackPointer, null); assert.equal(c.attackQueued, true); assert.equal(c.queuedAttackFacing, -1);
  },
  'left then right chord retains only the held grapple after releasing left'() {
    const c = fixture(); c.fire('pointerdown', { buttons: 1 });
    c.fire('pointermove', { button: 2, buttons: 3 }); c.fire('pointermove', { button: 0, buttons: 2 });
    assert.equal(c.attackPointer, null); assert.equal(c.primaryPointer, 1); assert.ok(c.world.rope);
  },
  'right then left chord retains attack after releasing right'() {
    const c = fixture(); c.fire('pointerdown', { button: 2, buttons: 2 });
    c.fire('pointermove', { button: 0, buttons: 3 }); c.fire('pointermove', { button: 2, buttons: 1 });
    assert.equal(c.attackPointer, 1); assert.equal(c.primaryPointer, null); assert.equal(c.world.rope, null);
  },
  'pointercancel before a frame cancels the root click queue'() {
    const c = fixture(); c.fire('pointerdown', { buttons: 1 }); c.fire('pointercancel');
    assert.equal(c.attackQueued, false); assert.equal(c.queuedAttackFacing, null);
  },
  'lost capture before a frame cancels the root click queue'() {
    const c = fixture(); c.fire('pointerdown', { buttons: 1 }); c.fire('lostpointercapture');
    assert.equal(c.attackQueued, false); assert.equal(c.queuedAttackFacing, null);
  },
  'pointercancel clears a transferred combat mouse queue but preserves an active swing'() {
    const c = fixture(); c.fire('pointerdown', { buttons: 1 }); c.transferAttackQueue();
    const swing = { id: 91 }; c.world.combat.attack = swing;
    c.fire('pointercancel');
    assert.equal(c.world.combat.attackQueued, false); assert.equal(c.world.combat.attack, swing);
  },
  'pointercancel does not delete a later keyboard queue'() {
    const c = fixture(); c.fire('pointerdown', { buttons: 1 }); c.transferAttackQueue();
    c.world.combat.queueInput({}); c.world.combat.queueInput({ attackPressed: true });
    c.attackQueued = true; c.queuedAttackFacing = null;
    c.fire('pointercancel');
    assert.equal(c.attackQueued, true); assert.equal(c.world.combat.attackQueued, true);
  },
  'a failed right cast does not release a keyboard-owned rope'() {
    const c = fixture(), rope = { anchor: 'keyboard' };
    c.world.rope = rope; c.grappleSource = 'auto'; c.world.castSucceeds = false;
    c.fire('pointerdown', { button: 2, buttons: 2 }); c.fire('pointerup', { button: 2 });
    assert.equal(c.world.rope, rope); assert.equal(c.grappleSource, 'auto');
  },
  'a failed right chord cast also preserves a keyboard-owned rope'() {
    const c = fixture(), rope = { anchor: 'keyboard' };
    c.world.rope = rope; c.grappleSource = 'auto'; c.world.castSucceeds = false;
    c.fire('pointerdown', { buttons: 1 }); c.fire('pointermove', { button: 2, buttons: 3 });
    c.fire('pointermove', { button: 2, buttons: 1 });
    assert.equal(c.world.rope, rope); assert.equal(c.grappleSource, 'auto');
  },
  'pause cancels inputs and capture but preserves the attached cable'() {
    const c = fixture(); c.fire('pointerdown', { button: 2, buttons: 2 });
    c.fire('pointermove', { button: 0, buttons: 3 }); c.transferAttackQueue();
    const rope = c.world.rope; c.keys.add('KeyE'); c.pause();
    assert.equal(c.mode, 'paused'); assert.equal(c.world.rope, rope);
    assert.equal(c.world.combat.attackQueued, false); assert.equal(c.attackQueued, false);
    assert.equal(c.keys.size, 0); assert.equal(c.captures.size, 0);
  },
  'a full clear cancels queues and releases the cable'() {
    const c = fixture(); c.fire('pointerdown', { button: 2, buttons: 2 });
    c.fire('pointermove', { button: 0, buttons: 3 }); c.transferAttackQueue(); c.clearInputs();
    assert.equal(c.world.rope, null); assert.equal(c.world.combat.attackQueued, false);
    assert.equal(c.attackPointer, null); assert.equal(c.primaryPointer, null); assert.equal(c.captures.size, 0);
  },
};
for (const [name, scenario] of Object.entries(cases)) test(name, scenario);
