import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { normaliseRunState } from '../game-run.js';
import { LEVELS } from '../levels.js';

// Exercise the controller's real return handler, including its storage write.
// Physics tests separately cover the checkpoint format and reward duplication.
const source = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const begin = source.indexOf('function leaveBonus()');
const end = source.indexOf('function pause()', begin);
assert.ok(begin >= 0 && end > begin);
const handler = source.slice(begin, end);
const journal = source.slice(source.indexOf('function storeJourney('), source.indexOf('function refreshDifficulty('));

const level = {
  id: 'return-main', name: 'Main', width: 1200, height: 900,
  spawn: { x: 100, y: 570 },
  solids: [{ id: 'floor', x: 600, y: 650, w: 1200, h: 60 }],
  checkpoints: [{ id: 'lamp', x: 240, y: 565 }],
};
const earned = { hp: 2, maxHp: 5, repairKits: 1, capacitors: 1, claimedRewards: ['workshop-kit', 'earlier-capacitor'] };

function setup({ checkpoint = true, practice = false } = {}) {
  const main = new PhysicsWorld(Matter, level);
  if (checkpoint) {
    Matter.Body.setPosition(main.player, { x: 240, y: 570 });
    main.update(1 / 60);
    assert.equal(main.checkpoint?.id, 'lamp');
  }
  const annex = new PhysicsWorld(Matter, { ...level, id: 'workshop', sideRoom: true, checkpoints: [] }, { runState: earned });
  const before = { levelId: level.id, runState: main.entryRunState, checkpoint: main.exportCheckpoint(), elapsed: 12 };
  const saved = [], nodes = new Map();
  const context = {
    world: annex, state: annex.getState(), roomParent: { world: main, level, elapsed: 12 },
    elapsed: 48, sectionIndex: 0, chapterIndex: 0, lastEvent: 0, lastHud: '',
    practiceMode: practice, collapsePrelude: null, escapeContext: null, save: { journey: structuredClone(before) },
    LEVELS: [level], normaliseRunState,
    clearInputs() { context.world.clearInputState(); context.world.releaseGrapple(false); },
    persist() { saved.push(JSON.parse(JSON.stringify(context.save.journey))); },
    renderer: { setLevel() {}, snapTo() {} },
    audio: { setPaused() {}, roomTransition() {} },
    $(id) { if (!nodes.has(id)) nodes.set(id, { textContent: '' }); return nodes.get(id); },
  };
  vm.createContext(context);
  vm.runInContext(handler, context);
  return { main, annex, context, before, saved };
}

for (const checkpoint of [true, false]) {
  test(`return handler persists earned supplies and HP before home/continue (${checkpoint ? 'existing lantern' : 'original entry'})`, () => {
    const f = setup({ checkpoint });
    let resumed;
    try {
      const anchor = f.main.checkpoint ? { ...f.main.checkpoint } : { ...level.spawn };
      f.context.leaveBonus();
      assert.equal(f.context.world, f.main);
      assert.equal(f.context.roomParent, null);
      assert.equal(f.saved.length, 1);
      assert.equal(f.saved[0].elapsed, 48);
      assert.deepEqual(f.main.exportRunState(), normaliseRunState(earned));
      resumed = new PhysicsWorld(Matter, level, { runState: f.saved[0].runState });
      resumed.restoreCheckpoint(f.saved[0].checkpoint);
      assert.deepEqual(resumed.exportRunState(), normaliseRunState(earned));
      assert.deepEqual(resumed.spawn, { x: anchor.x, y: anchor.y }, 'restore keeps the authored respawn anchor');
      assert.equal(resumed.checkpoint?.id || null, checkpoint ? 'lamp' : null, 'return never invents a nearby lantern');
    } finally { f.main.destroy(); f.annex.destroy(); resumed?.destroy(); }
  });
}

test('a practice-room return keeps its local reward while leaving the campaign save untouched', () => {
  const f = setup({ practice: true });
  try {
    f.context.leaveBonus();
    assert.deepEqual(f.main.exportRunState(), normaliseRunState(earned));
    assert.deepEqual(f.context.save.journey, f.before);
    assert.equal(f.saved.length, 0);
  } finally { f.main.destroy(); f.annex.destroy(); }
});

test('the real journal handler saves spent kits and shields, and R or reload cannot restore them', () => {
  const f = setup();
  let resumed;
  try {
    f.context.world = f.main; f.context.roomParent = null;
    f.main.applyRunState({ hp: 1, parts: 7, capacitors: 1 });
    assert.equal(f.main.purchaseUpgrade('repair').ok, true);
    assert.equal(f.main.combat.useRepairKit(), true);
    assert.equal(f.main.combat.damagePlayer({ damage: 1 }), true);
    assert.equal(f.main.combat.inventory.capacitors, 0);
    vm.runInContext(journal, f.context);
    f.context.storeJourney();
    const saved = f.saved.at(-1);
    assert.equal(saved.runState.repairKits, 0);
    assert.equal(saved.runState.capacitors, 0);
    assert.equal(saved.runState.parts, 4);
    assert.equal(saved.checkpoint.runState.resourceRevision, saved.runState.resourceRevision);
    const beforeRetry = f.main.exportRunState();
    f.main.reset({ checkpoint: true });
    assert.deepEqual(f.main.exportRunState(), beforeRetry, 'in-memory R follows the same resource version as storage');
    resumed = new PhysicsWorld(Matter, level, { runState: saved.runState });
    resumed.restoreCheckpoint(saved.checkpoint);
    assert.deepEqual(resumed.exportRunState(), beforeRetry);
  } finally { f.main.destroy(); f.annex.destroy(); resumed?.destroy(); }
});

for (const checkpoint of [true, false]) test(`a side-room death keeps the main resume anchor and shared half HP (${checkpoint ? 'lantern' : 'entry'})`, () => {
  const f = setup({ checkpoint });
  let resumed;
  try {
    vm.runInContext(journal, f.context);
    f.annex.killPlayer('pit');
    f.context.storeJourney({ afterDeath: true });
    const onDeath = f.saved.at(-1);
    assert.equal(onDeath.levelId, level.id, 'continue uses the parent chapter, not an unsaved annex scene');
    assert.equal(onDeath.checkpoint?.checkpoint?.id || null, checkpoint ? 'lamp' : null);
    assert.equal(onDeath.runState.hp, 2.5);
    const liveRetry = f.annex.retryAfterDeath();
    assert.equal(liveRetry.player.x, f.annex.level.spawn.x, 'live retry stays at this annex entrance');
    assert.equal(liveRetry.combat.hp, 2.5);
    f.context.storeJourney();
    const afterRetry = f.saved.at(-1);
    assert.deepEqual(afterRetry.checkpoint?.checkpoint || null, onDeath.checkpoint?.checkpoint || null, 'the resume anchor cannot flip when the death animation ends');
    resumed = new PhysicsWorld(Matter, level, { runState: afterRetry.runState });
    if (afterRetry.checkpoint) resumed.restoreCheckpoint(afterRetry.checkpoint);
    assert.equal(resumed.combat.hp, 2.5);
    assert.equal(resumed.combat.inventory.repairKits, f.annex.combat.inventory.repairKits);
    assert.equal(resumed.combat.inventory.capacitors, f.annex.combat.inventory.capacitors);
    assert.equal(resumed.player.position.x, checkpoint ? 240 : level.spawn.x);
  } finally { f.main.destroy(); f.annex.destroy(); resumed?.destroy(); }
});

for (const phase of [2, 3]) test(`the real death journal resumes boss phase ${phase} with half HP after a refresh`, () => {
  const arena = LEVELS.find(item => item.id === 'engine');
  const world = new PhysicsWorld(Matter, arena);
  let resumed;
  const saved = [];
  const context = { world, roomParent: null, practiceMode: false, collapsePrelude: null, escapeContext: null, chapterIndex: 0, elapsed: 40, LEVELS: [arena], normaliseRunState, save: { journey: { levelId: arena.id } }, persist() { saved.push(JSON.parse(JSON.stringify(context.save.journey))); } };
  vm.createContext(context); vm.runInContext(journal, context);
  try {
    world.boss.resumePhase(phase);
    world.killPlayer('boss');
    context.storeJourney({ afterDeath: true });
    assert.equal(saved[0].checkpoint, null);
    assert.equal(saved[0].runState.hp, 2.5);
    assert.equal(saved[0].runState.bossProgress.engine, phase);
    resumed = new PhysicsWorld(Matter, arena, { runState: saved[0].runState });
    assert.equal(resumed.boss.phase, phase);
    assert.equal(resumed.combat.hp, 2.5);
    world.retryAfterDeath(); context.storeJourney();
    assert.equal(saved.at(-1).runState.bossProgress.engine, phase);
    assert.equal(saved.at(-1).runState.hp, 2.5);
  } finally { world.destroy(); resumed?.destroy(); }
});
