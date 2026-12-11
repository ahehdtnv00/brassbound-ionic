// Real controller functions and Matter worlds, with a small DOM fixture for
// focus/visibility. These are transition regressions, not browser playthroughs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import Matter from 'matter-js';
import { PhysicsWorld, PHYSICS } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { normaliseRunState } from '../game-run.js';
import { sampleDoorTransit, DOOR_DURATIONS } from '../game-transitions.js';
import { getEndingFrame, ENDING_CREDITS_START, ENDING_DURATION, ENDING_REPAIR_START, ENDING_REPAIR_CUES, ENDING_EXTERIOR_CUES } from '../game-ending.js';
import { createEscapeLevel } from '../game-escape.js';

const source = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
function section(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Controller boundary: ${start}`);
  return source.slice(from, to);
}
const controller = [
  section('function setMode(', 'function refreshDifficulty('),
  section('function title()', 'function disposeWorlds()'),
  section('function disposeWorlds()', 'function enterBonus('),
  section('function pause()', 'function openChapters('),
  section('function hudText(', 'function updateCinematic('),
  section('function frame(', 'const gameKeys ='),
  section('const gameKeys = ', 'function queuePointerAttack('),
  section("$('ending-replay').addEventListener(", "$('reload-button').addEventListener("),
].join('\n');
const resourceRun = normaliseRunState({ hp: 2.5, maxHp: 5, parts: 9, repairKits: 2, capacitors: 1, difficulty: 'hard', purchases: 3, claimedParts: ['g1-core-a'], seenCinematics: ['freight-guardian'], bossProgress: { engine: 2 } });
const plain = value => JSON.parse(JSON.stringify(value));

function fixture({ index = 0, practice = false, withoutWorld = false } = {}) {
  let context;
  const elements = new Map(), calls = [], rendered = [], windowHandlers = new Map();
  const element = id => {
    const attributes = new Map(), classes = new Set(), listeners = new Map();
    return {
      id, hidden: false, disabled: false, inert: false, open: false, textContent: '', dataset: {}, style: {},
      tagName: id.endsWith('-screen') ? 'SECTION' : id === 'game' ? 'CANVAS' : 'BUTTON',
      listeners, addEventListener: (type, handler) => listeners.set(type, handler),
      querySelectorAll: () => [], getClientRects: () => [{}],
      classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name), toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } },
      getAttribute: name => attributes.get(name), setAttribute: (name, value) => attributes.set(name, value),
      hasPointerCapture: () => false, releasePointerCapture() {},
      showModal() { this.open = true; }, close() { this.open = false; },
      focus() { context.document.activeElement = this; },
    };
  };
  const get = id => { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); };
  const world = withoutWorld ? null : new PhysicsWorld(Matter, LEVELS[index], { runState: resourceRun });
  const save = { records: {}, difficulty: 'normal', current: 0, currentId: LEVELS[0].id, journey: { levelId: LEVELS[0].id, runState: plain(resourceRun), checkpoint: null, elapsed: 12 } };
  context = {
    world, state: world?.getState() || null, mode: withoutWorld ? 'title' : 'playing', pausedMode: 'playing', chapterIndex: index, practiceMode: practice,
    save, elapsed: 18.5, lastEvent: 0, lastHud: '', sectionIndex: 0, previousFrame: 0, nextAutoAim: 0,
    pipeTransit: null, doorTransit: null, endingFrame: null, endingElapsed: 0, endingScene: '',
    collapsePrelude: null, escapeContext: null,
    roomParent: null, pendingRoom: null, roomWorlds: new Map(), noticeUntil: 0, hurtUntil: 0, workshopSignature: '', cinematicKey: '',
    keys: new Set(), touchPointers: new Map(), touchQueueOwners: new Map(),
    pointer: null, pointerClient: null, primaryPointer: null, attackPointer: null, grappleSource: null,
    jumpQueued: false, interactQueued: false, pipeQueued: false, attackQueued: false, queuedAttackFacing: null, dashQueued: false, repairQueued: false,
    reducedMotion: false, screens: ['loading', 'title', 'play', 'pause', 'ending'],
    PHYSICS, LEVELS, LAST_CHAPTER: LEVELS.length - 1, PhysicsWorld, normaliseRunState,
    createEscapeLevel, bound: (value, low, high) => Math.max(low, Math.min(high, value)),
    sampleDoorTransit, getEndingFrame, ENDING_CREDITS_START, ENDING_DURATION, ENDING_REPAIR_START, ENDING_REPAIR_CUES, ENDING_EXTERIOR_CUES,
    document: { body: { dataset: {} }, hidden: false, activeElement: null, querySelectorAll: () => [] },
    addEventListener: (type, handler) => windowHandlers.set(type, handler),
    window: { Matter }, canvas: get('game'), $: get,
    requestAnimationFrame() {}, performance: { now: () => 1500 },
    renderer: { resize() {}, resetGuidance() {}, setLevel() {}, snapTo() {}, draw: (state, dt, options) => rendered.push({ state, dt, options }) },
    audio: { setAmbiencePaused() {}, setPaused() {}, setEmitter() {}, unlock() {}, metalHit: () => calls.push('wrench'), checkpoint: () => calls.push('clock'), landing: () => calls.push('landing'), bossOverload: () => calls.push('collapse'), steam: () => calls.push('air') },
    music: { setScene() {}, setPaused() {}, unlock() {}, update() {}, restart: scene => calls.push(`music:${scene}`) },
    updateHud() {}, refreshDifficulty() {}, tryAutoGrapple() {}, persist: () => calls.push('save'), calls, rendered,
  };
  vm.createContext(context); vm.runInContext(controller, context);
  context.key = (type, code, changes = {}) => {
    const event = { code, repeat: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...changes };
    windowHandlers.get(type)?.(event);
    return event;
  };
  context.click = id => get(id).listeners.get('click')?.({ type: 'click' });
  context.destroy = () => context.disposeWorlds();
  return context;
}

test('all authored chapter entrances meet a solid floor and preserve carried resources', () => {
  for (const level of LEVELS) {
    const world = new PhysicsWorld(Matter, level, { runState: resourceRun });
    try {
      const before = world.exportRunState(), door = world.arriveAtEntrance();
      assert.ok(door, level.id);
      const feet = Math.max(...world.player.parts.slice(1).filter(part => !part.isSensor).map(part => part.bounds.max.y));
      assert.ok(Math.abs(feet - (door.y + door.h / 2)) < .01, `${level.id}: feet and doorway share the floor`);
      assert.equal(world.grounded, true);
      assert.equal(world.player.velocity.x, 0); assert.equal(world.player.velocity.y, 0);
      const position = { ...world.player.position };
      world.update(1 / 120, {});
      assert.ok(Math.abs(world.player.position.y - position.y) < 1, `${level.id}: no falling correction after emergence`);
      assert.deepEqual(world.exportRunState(), before, `${level.id}: no reward/heal/save changes`);
    } finally { world.destroy(); }
  }
});

test('a departure swaps chapters once, then finishes emergence with the same HP and supplies', () => {
  const c = fixture();
  try {
    const carried = plain(c.world.exportRunState());
    c.world.won = true;
    c.finishChapter();
    assert.equal(c.mode, 'travel'); assert.equal(c.doorTransit.stage, 'enter');
    const records = plain(c.save.records);
    c.finishChapter();
    assert.deepEqual(plain(c.save.records), records);
    c.advanceDoorTravel(DOOR_DURATIONS.enter - .02);
    assert.equal(c.chapterIndex, 0);
    c.advanceDoorTravel(.02);
    assert.equal(c.chapterIndex, 1); assert.equal(c.doorTransit.stage, 'exit');
    assert.equal(c.save.journey.levelId, LEVELS[1].id);
    assert.deepEqual(plain(c.world.exportRunState()), carried);
    const arrival = { ...c.state.player };
    c.keys.add('KeyD'); c.attackQueued = true;
    c.advanceDoorTravel(DOOR_DURATIONS.exit + .001);
    assert.equal(c.mode, 'playing'); assert.equal(c.doorTransit, null);
    assert.equal(c.keys.size, 0); assert.equal(c.attackQueued, false);
    assert.equal(c.state.player.x, arrival.x); assert.equal(c.state.player.y, arrival.y);
    assert.deepEqual(plain(c.world.exportRunState()), carried);
  } finally { c.destroy(); }
});

test('pausing or hiding either doorway leg freezes its clock and disables checkpoint rewind', () => {
  const c = fixture();
  try {
    c.world.won = true; c.finishChapter(); c.advanceDoorTravel(.45);
    const before = c.doorTransit.elapsed;
    c.pause(); c.advanceDoorTravel(10);
    assert.equal(c.mode, 'paused'); assert.equal(c.doorTransit.elapsed, before);
    assert.equal(c.$('restart-button').disabled, true); assert.equal(c.$('pause-workshop-button').disabled, true);
    c.checkpointReset(); assert.equal(c.mode, 'paused');
    c.resume(); assert.equal(c.mode, 'travel');
    c.document.hidden = true; c.advanceDoorTravel(10);
    assert.equal(c.doorTransit.elapsed, before);
    c.document.hidden = false; c.advanceDoorTravel(1);
    assert.equal(c.doorTransit.stage, 'exit');
    c.advanceDoorTravel(.3); c.pause();
    const exitBefore = c.doorTransit.elapsed;
    c.advanceDoorTravel(10); assert.equal(c.doorTransit.elapsed, exitBefore);
    c.resume(); c.advanceDoorTravel(1); assert.equal(c.mode, 'playing');
  } finally { c.destroy(); }
});

test('a practice departure leaves the campaign checkpoint and resources unchanged', () => {
  const c = fixture({ practice: true, index: 3 });
  try {
    const journey = plain(c.save.journey), current = c.save.currentId;
    c.world.won = true; c.finishChapter(); c.advanceDoorTravel(2); c.advanceDoorTravel(1);
    assert.equal(c.practiceMode, true); assert.equal(c.chapterIndex, 4);
    assert.deepEqual(plain(c.save.journey), journey); assert.equal(c.save.currentId, current);
  } finally { c.destroy(); }
});

test('a completed escape jumps directly to the exterior fall and replay cannot restore a completed campaign', () => {
  const c = fixture({ index: LEVELS.length - 1 });
  try {
    c.startEscape({ runState: resourceRun, inheritedElapsed: 120, completionCores: 2 });
    const escapeRestarts = c.calls.filter(call => call === 'music:tension').length;
    c.world.won = true; c.finishChapter();
    assert.equal(c.save.journey, null);
    assert.equal(c.mode, 'ending', 'no quiet doorway walk between collapse and the exterior fall');
    assert.equal(c.endingElapsed, 0);
    assert.equal(c.calls.filter(call => call === 'music:tension').length, escapeRestarts, 'the escape music continues across the exterior cut');
    assert.equal(c.calls.filter(call => call === 'music:title').length, 1, 'the later epilogue is prepared from the beginning, not a menu offset');
    c.advanceDoorTravel(2);
    assert.equal(c.mode, 'ending'); assert.equal(c.doorTransit, null);
    assert.equal(c.endingFrame.scene, 'exterior');
    assert.equal(c.$('ending-credits').hidden, true); assert.equal(c.$('ending-card').hidden, true);
    const finishedSave = plain(c.save);
    assert.equal(c.document.activeElement.id, 'ending-screen');
    c.advanceEnding(ENDING_CREDITS_START); assert.equal(c.endingElapsed, ENDING_CREDITS_START);
    assert.equal(c.$('ending-credits').hidden, false);
    c.advanceEnding(ENDING_DURATION - ENDING_CREDITS_START); assert.equal(c.endingFrame.complete, true);
    assert.equal(c.$('ending-card').hidden, false); assert.equal(c.$('ending-controls').hidden, true);
    assert.equal(c.document.activeElement.id, 'ending-home');
    assert.equal(c.calls.filter(call => call === 'wrench').length, 3);
    assert.equal(c.calls.filter(call => call === 'clock').length, 1);
    c.ending(); assert.equal(c.endingFrame.scene, 'exterior');
    assert.deepEqual(plain(c.save), finishedSave);
  } finally { c.destroy(); }
});

test('ending pause freezes animation and repair sounds, then resumes at the same frame', () => {
  const c = fixture({ index: LEVELS.length - 1, practice: true });
  try {
    const saveBefore = plain(c.save);
    c.ending(); c.advanceEnding(ENDING_REPAIR_START + 3);
    assert.equal(c.endingFrame.scene, 'repair');
    c.pause(); c.advanceEnding(30);
    assert.equal(c.endingElapsed, ENDING_REPAIR_START + 3);
    c.resume(); assert.equal(c.mode, 'ending');
    c.advanceEnding(.3); assert.equal(c.calls.filter(call => call === 'wrench').length, 1);
    c.document.hidden = true; c.advanceEnding(30); assert.equal(c.endingElapsed, ENDING_REPAIR_START + 3.3);
    c.document.hidden = false; c.advanceEnding(4);
    assert.equal(c.calls.filter(call => call === 'wrench').length, 3);
    assert.equal(c.calls.filter(call => call === 'clock').length, 1);
    c.advanceEnding(30); c.advanceEnding(30);
    assert.equal(c.endingElapsed, ENDING_DURATION); assert.equal(c.endingFrame.complete, true);
    assert.equal(c.calls.filter(call => call === 'clock').length, 1);
    assert.deepEqual(plain(c.save), saveBefore);
  } finally { c.destroy(); }
});

test('held running, jumping and confirm keys cannot skip any ending scene after the escape', () => {
  const c = fixture({ index: LEVELS.length - 1, practice: true });
  const held = ['KeyD', 'ArrowRight', 'KeyW', 'ArrowUp', 'Space', 'Enter', 'ShiftLeft', 'KeyK', 'KeyE'];
  try {
    c.startEscape({ runState: resourceRun, practice: true });
    for (const code of held) c.key('keydown', code);
    c.touchPointers.set(7, 'right'); c.touchPointers.set(8, 'jump');
    c.world.won = true; c.finishChapter();
    assert.equal(c.mode, 'ending');
    assert.equal(c.keys.size, 0); assert.equal(c.touchPointers.size, 0);
    assert.equal(c.document.activeElement.id, 'ending-screen');
    const scenes = new Set();
    for (let frame = 0; frame < ENDING_DURATION * 60; frame++) {
      if (frame % 6 === 0) for (const code of held) {
        assert.equal(c.key('keydown', code, { repeat: true }).defaultPrevented, true);
      }
      c.advanceEnding(1 / 60);
      assert.ok(Math.abs(c.endingElapsed - (frame + 1) / 60) < 1e-8, 'inputs cannot advance the ending clock');
      assert.equal(c.mode, 'ending');
      scenes.add(c.endingFrame.scene);
      if (c.endingElapsed < ENDING_CREDITS_START) assert.equal(c.$('ending-credits').hidden, true);
    }
    c.advanceEnding(.001);
    for (const code of held) c.key('keyup', code);
    assert.deepEqual([...scenes].filter(scene => scene !== 'done'), ['exterior', 'dawn', 'repair', 'city', 'credits']);
    assert.equal(c.endingFrame.complete, true);
    assert.equal(c.calls.filter(call => call === 'landing').length, 1);
    assert.equal(c.calls.filter(call => call === 'wrench').length, 3);
    assert.equal(c.calls.filter(call => call === 'clock').length, 1);
    assert.equal(c.mode, 'ending', 'released gameplay keys do not activate the completion menu');
  } finally { c.destroy(); }
});

test('ending Escape and the pause button only freeze playback, with no skip control', () => {
  const c = fixture({ withoutWorld: true });
  try {
    c.ending(); c.advanceEnding(2.25);
    c.key('keydown', 'Escape', { repeat: true });
    assert.equal(c.mode, 'ending', 'an already-held Escape cannot pause the new scene');
    for (const code of ['KeyD', 'ArrowRight', 'Space', 'Enter']) {
      assert.equal(c.key('keydown', code).defaultPrevented, true);
      c.key('keyup', code);
    }
    assert.equal(c.endingElapsed, 2.25);
    c.key('keydown', 'Escape');
    assert.equal(c.mode, 'paused');
    c.advanceEnding(120); assert.equal(c.endingElapsed, 2.25);
    c.key('keyup', 'Escape'); c.key('keydown', 'Escape');
    assert.equal(c.mode, 'ending');
    assert.equal(c.document.activeElement.id, 'ending-screen');
    c.advanceEnding(.25); assert.equal(c.endingElapsed, 2.5);
    c.click('ending-pause');
    assert.equal(c.mode, 'paused');
    c.advanceEnding(120); assert.equal(c.endingElapsed, 2.5);
    c.resume(); c.advanceEnding(.25);
    assert.equal(c.endingElapsed, 2.75);
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /id=["']ending-skip["']/);
    assert.equal(typeof c.skipEnding, 'undefined');
  } finally { c.destroy(); }
});

test('reduced motion keeps credit text stationary and preserves the full ending duration', () => {
  const c = fixture();
  try {
    c.reducedMotion = true; c.ending(); c.advanceEnding(ENDING_CREDITS_START);
    assert.equal(c.$('ending-roll').style.transform, 'none');
    assert.equal(c.$('ending-screen').dataset.reducedMotion, 'true');
    c.advanceEnding(4);
    assert.equal(c.$('ending-roll').style.transform, 'none');
    assert.equal(c.endingFrame.complete, false);
    c.advanceEnding(ENDING_DURATION - c.endingElapsed); assert.equal(c.endingFrame.complete, true);
  } finally { c.destroy(); }
});

test('saved completion exposes an epilogue replay without a world or any save mutation', () => {
  const c = fixture({ withoutWorld: true });
  try {
    const unfinished = plain(c.save);
    c.openCredits();
    assert.equal(c.$('credits-epilogue').hidden, true);
    assert.equal(c.replaySavedEnding(), false);
    assert.equal(c.$('credits-dialog').open, true);
    assert.equal(c.mode, 'title');
    assert.deepEqual(plain(c.save), unfinished);

    c.save.records[LEVELS.at(-1).id] = { time: 198, cores: 0 };
    const completed = plain(c.save);
    c.openCredits();
    assert.equal(c.$('credits-epilogue').hidden, false);
    assert.equal(c.replaySavedEnding(), true);
    assert.equal(c.$('credits-dialog').open, false);
    assert.equal(c.world, null); assert.equal(c.state, null);
    c.frame(100);
    assert.equal(c.rendered.length, 1, 'the real frame loop draws the ending without a simulation');
    assert.equal(c.rendered[0].state, null);
    assert.equal(c.rendered[0].options.ending.scene, 'exterior');
    assert.equal(c.canvas.dataset.phase, 'ending');
    assert.equal(c.canvas.dataset.endingScene, 'exterior');
    assert.equal(c.canvas.dataset.endingElapsed, '0.1');

    c.pause(); c.frame(300);
    assert.equal(c.endingElapsed, .1);
    assert.equal(c.rendered.at(-1).dt, 0);
    assert.equal(c.canvas.dataset.phase, 'paused');
    assert.equal(c.$('restart-button').disabled, true);
    c.resume(); c.frame(1600);
    assert.equal(c.endingElapsed, .2);
    assert.equal(c.canvas.dataset.phase, 'ending');
    c.advanceEnding(ENDING_DURATION);
    assert.equal(c.endingFrame.complete, true);
    c.ending();
    assert.equal(c.endingElapsed, 0);
    assert.equal(c.canvas.dataset.endingScene, 'exterior');
    c.title();
    assert.equal(c.world, null); assert.equal(c.state, null);
    assert.equal(c.canvas.dataset.phase, 'title');
    assert.equal(c.canvas.dataset.endingScene, '');
    assert.equal(c.canvas.dataset.endingElapsed, '');
    assert.deepEqual(plain(c.save), completed, 'existing journey, resources and records are untouched');
    assert.equal(c.calls.filter(call => call === 'save').length, 0);
  } finally { c.destroy(); }
});

test('boss defeat begins collapse once and saves the escape before any room swap', () => {
  const c = fixture({ index: LEVELS.length - 1 });
  try {
    assert.equal(c.beginCollapse(), false, 'a live boss cannot be bypassed');
    c.world.boss.defeated = true;
    c.world.combat.hp = .5;
    c.state = c.world.getState();
    assert.equal(c.beginCollapse(), true);
    assert.equal(c.mode, 'collapse');
    assert.equal(c.save.journey.stage, 'escape');
    assert.equal(c.save.journey.runState.hp, 2.5, 'one recovery floor at the end of the fight');
    assert.equal(c.save.records.engine, undefined, 'the campaign is not completed before escaping');
    const saved = plain(c.save);
    assert.equal(c.beginCollapse(), false);
    c.storeJourney();
    assert.deepEqual(plain(c.save), saved, 'pause cannot overwrite the durable aftermath with the dead boss room');
    c.advanceCollapse(.9);
    c.pause(); const before = c.collapsePrelude.elapsed;
    c.advanceCollapse(30); assert.equal(c.collapsePrelude.elapsed, before);
    assert.equal(c.$('restart-button').disabled, true);
    c.resume(); assert.equal(c.mode, 'collapse');
    c.document.hidden = true; c.advanceCollapse(30); assert.equal(c.collapsePrelude.elapsed, before);
    c.document.hidden = false; c.advanceCollapse(2);
    assert.equal(c.world.level.id, 'tower-escape');
    assert.equal(c.world.boss, null);
    assert.equal(c.mode, 'travel');
    assert.equal(c.world.escape.elapsed, 0, 'hazards wait while the player emerges');
    c.advanceDoorTravel(1);
    assert.equal(c.mode, 'playing');
    assert.equal(c.world.combat.hp, 2.5);
    assert.equal(c.state.combat.inventory.parts, resourceRun.parts);
    assert.equal(c.elapsed, 18.5);
  } finally { c.destroy(); }
});

test('leaving and resuming an escape restores the aftermath without resurrecting the boss', () => {
  const c = fixture({ index: LEVELS.length - 1 });
  try {
    c.startEscape({ runState: resourceRun, inheritedElapsed: 83, completionCores: 2 });
    c.world.combat.hp = 1.5;
    c.world.combat.inventory.repairKits = 0;
    c.elapsed += 4;
    c.storeJourney();
    const saved = plain(c.save.journey);
    c.title();
    c.startChapter(LEVELS.length - 1, { resumeSave: true });
    assert.equal(c.world.level.id, 'tower-escape');
    assert.equal(c.world.boss, null);
    assert.equal(c.world.escape.elapsed, 0);
    assert.equal(c.world.combat.hp, 1.5, 'reloading is not a second victory heal');
    assert.equal(c.world.combat.inventory.repairKits, 0);
    assert.equal(c.elapsed, 87);
    assert.equal(c.escapeContext.cores, Math.min(2, LEVELS.at(-1).collectibles.length));
    assert.deepEqual(plain(c.save.journey.runState), saved.runState);
  } finally { c.destroy(); }
});

test('an escape death restarts the collapse and keeps used supplies and reached boss progress', () => {
  const c = fixture({ index: LEVELS.length - 1 });
  try {
    c.startEscape({ runState: { ...resourceRun, bossProgress: { engine: 3 } }, inheritedElapsed: 100 });
    c.world.combat.inventory.repairKits = 0;
    c.world.update(1, { move: 1 });
    c.world.killPlayer('collapse');
    c.state = c.world.getState();
    c.storeJourney({ afterDeath: true });
    assert.equal(c.save.journey.stage, 'escape');
    c.mode = 'dying'; c.checkpointReset();
    assert.equal(c.world.boss, null);
    assert.equal(c.world.escape.elapsed, 0);
    assert.equal(c.world.combat.hp, 2.5);
    assert.equal(c.world.combat.inventory.repairKits, 0);
    assert.equal(c.world.exportRunState().bossProgress.engine, 3);
    assert.equal(c.world.dead, false); assert.equal(c.mode, 'playing');
  } finally { c.destroy(); }
});

test('standalone escape practice cannot replace a boss record or campaign save', () => {
  const c = fixture();
  try {
    c.save.records.engine = { time: 198, cores: 2 };
    const saved = plain(c.save);
    c.startEscape({ practice: true });
    c.world.won = true; c.elapsed = 36; c.finishChapter();
    c.advanceDoorTravel(2);
    assert.equal(c.mode, 'ending'); assert.equal(c.endingFrame.scene, 'exterior');
    assert.deepEqual(plain(c.save), saved);
  } finally { c.destroy(); }
});

test('hiding or blurring during death leaves the retried escape paused with no pursuing collapse', () => {
  for (const hidden of [false, true]) {
    const c = fixture();
    try {
      c.startEscape({ runState: resourceRun });
      c.world.killPlayer('collapse'); c.state = c.world.getState();
      c.mode = 'dying'; c.respawnAt = 1000;
      c.document.hidden = hidden;
      if (!hidden) c.pause();
      c.frame(2000); c.frame(2250);
      assert.equal(c.mode, 'paused');
      assert.equal(c.world.dead, false);
      assert.equal(c.world.escape.elapsed, 0);
      assert.equal(c.world.player.position.x, c.world.level.spawn.x);
      assert.equal(c.world.combat.hp, 2.5);
      c.document.hidden = false; c.resume();
      assert.equal(c.mode, 'playing');
      assert.equal(c.world.escape.elapsed, 0, 'the first input begins after explicit resume');
    } finally { c.destroy(); }
  }
});
