import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { normaliseRunState } from '../game-run.js';

// Exercise the controller's real return handler, including its storage write.
// Physics tests separately cover the checkpoint format and reward duplication.
const source = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const begin = source.indexOf('function leaveBonus()');
const end = source.indexOf('function pause()', begin);
assert.ok(begin >= 0 && end > begin);
const handler = source.slice(begin, end);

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
    practiceMode: practice, save: { journey: structuredClone(before) },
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
