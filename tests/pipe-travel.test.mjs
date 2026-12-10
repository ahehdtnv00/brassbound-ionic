import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { normaliseRunState } from '../game-run.js';

// Use the real room-transfer controller and real worlds. Only UI, audio output,
// and storage are replaced so the visible descent/rise timing can be advanced.
const controller = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const transferStart = controller.indexOf('function enterBonus(event)');
const transferEnd = controller.indexOf('function checkpointReset()', transferStart);
const handlers = controller.slice(transferStart, transferEnd);
assert.ok(transferStart > 0 && transferEnd > transferStart);

const pipe = (id, x, extra = {}) => ({
  id, kind: 'pipe', x, y: 539, w: 104, h: 58, radius: 36,
  pipe: { rimY: 562, baseY: 620, width: 104, height: 58 }, ...extra,
});
const level = (id, portal, extra = {}) => ({
  id, name: id, width: 1100, height: 900, spawn: { x: 100, y: 570 },
  solids: [{ id: `${id}-floor`, x: 550, y: 650, w: 1100, h: 60 }],
  portals: [portal], collectibles: [], ...extra,
});
const mainLevel = level('main', pipe('main-pipe', 300, { roomId: 'annex' }), { checkpoints: [{ id: 'lamp', x: 100, y: 565 }] });
const annexLevel = level('annex', pipe('annex-return', 130, { return: true }), { sideRoom: true });

function fixture() {
  const main = new PhysicsWorld(Matter, mainLevel, { runState: { hp: 3 } });
  for (let i = 0; i < 45; i++) main.update(1 / 120);
  assert.equal(main.checkpoint.id, 'lamp');
  main.arriveAtPortal('main-pipe');
  for (let i = 0; i < 12; i++) main.update(1 / 120);
  const sounds = [], saved = [], nodes = new Map();
  const context = {
    world: main, state: main.getState(), renderer: { setLevel() {}, snapTo() {} },
    PhysicsWorld, window: { Matter }, normaliseRunState, LEVELS: [mainLevel], BONUS_ROOMS: { annex: annexLevel },
    chapterIndex: 0, sectionIndex: 0, elapsed: 12, lastEvent: 0, lastHud: '', roomParent: null,
    roomWorlds: new Map(), pendingRoom: null, pipeTransit: null, pausedMode: 'playing', mode: 'playing',
    practiceMode: false, save: { journey: { levelId: 'main' } },
    document: { hidden: false, querySelectorAll: () => [] },
    keys: new Set(), touchPointers: new Map(), touchQueueOwners: new Map(), primaryPointer: null, attackPointer: null,
    jumpQueued: false, interactQueued: false, pipeQueued: false, attackQueued: false,
    queuedAttackFacing: null, dashQueued: false, repairQueued: false, grappleSource: null,
    canvas: { focus() {}, hasPointerCapture: () => false, releasePointerCapture() {} },
    performance: { now: () => 1000 }, previousFrame: 0,
    bound: (x, lo, hi) => Math.max(lo, Math.min(hi, x)),
    audio: { setPaused() {}, unlock() {}, pipeTravel(entering) { sounds.push(entering); } },
    music: { unlock() {} }, announce() {},
    setMode(next) { context.mode = next; },
    clearInputs() { context.keys.clear(); context.world.clearInputState(); context.world.releaseGrapple(false); context.pipeQueued = false; },
    persist() { saved.push(JSON.parse(JSON.stringify(context.save.journey))); },
    $(id) { if (!nodes.has(id)) nodes.set(id, { textContent: '', focus() {} }); return nodes.get(id); },
  };
  vm.createContext(context); vm.runInContext(handlers, context);
  return { main, context, sounds, saved, destroy() { for (const room of context.roomWorlds.values()) room.destroy(); main.destroy(); } };
}

function enter(f, event = { id: 'main-pipe', roomId: 'annex' }) {
  assert.equal(f.context.world.interactNear(), true);
  f.context.state = f.context.world.getState();
  f.context.beginPipeTravel(event);
}

test('a pipe descent completes before the scene changes, then movement waits for the whole rise', () => {
  const f = fixture(), c = f.context;
  try {
    enter(f); c.advancePipeTravel(.5);
    assert.equal(c.world, f.main, 'the source remains visible while the body descends');
    assert.equal(c.mode, 'passage'); assert.equal(c.pipeTransit.stage, 'enter');
    assert.equal(c.world.portalPending, true);
    c.advancePipeTravel(.23);
    assert.equal(c.world.level.id, 'annex'); assert.equal(c.pipeTransit.stage, 'exit');
    assert.equal(c.pipeTransit.portalId, 'annex-return');
    assert.equal(c.world.portalPending, true, 'new room physics remains frozen during emergence');
    const position = { ...c.world.player.position };
    c.world.update(.25, { move: 1, jumpPressed: true });
    assert.deepEqual(c.world.player.position, position);
    c.advancePipeTravel(.4); assert.equal(c.mode, 'passage');
    c.advancePipeTravel(.19);
    assert.equal(c.mode, 'playing'); assert.equal(c.pipeTransit, null);
    assert.equal(c.world.portalPending, false); assert.deepEqual(f.sounds, [true, false]);
    assert.equal(c.world.combat.hp, 3);
  } finally { f.destroy(); }
});

test('a physical pipe round trip preserves the earned reward and saves only at the return', () => {
  const f = fixture(), c = f.context;
  try {
    enter(f); c.advancePipeTravel(.73); c.advancePipeTravel(.59);
    for (let i = 0; i < 12; i++) c.world.update(1 / 120);
    c.world.applyRunState({ hp: 2, maxHp: 5, repairKits: 1, claimedRewards: ['annex-kit'] });
    c.state = c.world.getState();
    assert.equal(f.saved.length, 0);
    enter(f, { id: 'annex-return', return: true });
    c.advancePipeTravel(.73);
    assert.equal(c.world, f.main); assert.equal(c.pipeTransit.portalId, 'main-pipe');
    assert.equal(f.saved.length, 1); assert.equal(f.saved[0].checkpoint.checkpoint.id, 'lamp');
    assert.equal(f.saved[0].checkpoint.runState.repairKits, 1);
    c.advancePipeTravel(.59); c.advancePipeTravel(10);
    assert.equal(c.mode, 'playing'); assert.equal(c.world.combat.hp, 2);
    assert.equal(c.world.combat.inventory.repairKits, 1);
    assert.deepEqual([...c.world.claimedRewards], ['annex-kit']);
    assert.equal(f.saved.length, 1, 'idle frames never repeat a transfer or save');
    assert.equal(c.world.player.position.x, 300);
  } finally { f.destroy(); }
});

test('hidden-page time and a pause cannot skip the pipe animation or resume normal movement midway', () => {
  const f = fixture(), c = f.context;
  try {
    enter(f); c.advancePipeTravel(.2);
    const before = c.pipeTransit.progress;
    c.document.hidden = true; c.advancePipeTravel(60);
    assert.equal(c.pipeTransit.progress, before); assert.equal(c.world, f.main);
    c.document.hidden = false; c.pause();
    assert.equal(c.mode, 'paused'); assert.equal(c.pausedMode, 'passage');
    c.resume(); assert.equal(c.mode, 'passage'); assert.equal(c.pipeTransit.progress, before);
    c.advancePipeTravel(.53); assert.equal(c.world.level.id, 'annex');
    c.advancePipeTravel(.59); assert.equal(c.mode, 'playing');
  } finally { f.destroy(); }
});
