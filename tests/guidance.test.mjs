import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { GameRenderer } from '../game-renderer.js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { BONUS_ROOMS } from '../bonus-rooms.js';

const level = LEVELS.find(item => item.id === 'gatehouse');
const make = (stage = level) => {
  const ctx = { imageSmoothingEnabled: false };
  const canvas = { width: 1280, height: 720, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const renderer = new GameRenderer(canvas);
  renderer.setLevel(stage);
  const world = new PhysicsWorld(Matter, stage), initial = world.getState();
  world.destroy();
  let time = 0;
  const state = (x, extra = {}) => {
    const result = structuredClone(initial);
    result.time = ++time;
    result.player = { ...result.player, x, y: 595, grounded: true, vx: 0, vy: 0, ...extra.player };
    return Object.assign(result, Object.fromEntries(Object.entries(extra).filter(([key]) => key !== 'player')));
  };
  const show = (snapshot, options = {}) => { renderer._updateGuidance(snapshot, { mode: 'playing', ...options }); return renderer.guidanceCue; };
  return { renderer, state, show };
};

test('safe movement and the real step precede combat; a missed swing is not successful teaching', () => {
  const { renderer, state, show } = make();
  assert.equal(show(state(130)).id, 'move');
  assert.equal(show(state(290)).id, 'jump');
  assert.equal(show(state(405, { player: { y: 515 } })).id, 'jump');
  const approach = state(450), before = structuredClone(approach);
  assert.equal(show(approach).id, 'combat');
  assert.deepEqual(approach, before, 'guidance only observes the game snapshot');
  assert.equal(show(state(450, { events: [{ type: 'playerAttack' }] })).id, 'combat');
  assert.equal(renderer.learned.has('combat'), false);
  show(state(450, { events: [{ type: 'enemyHit', id: level.teaching.combat.enemyId, hitKind: 'melee' }] }));
  assert.equal(renderer.learned.has('combat'), true);
  assert.notEqual(renderer.guidanceCue?.id, 'combat');
});

test('a failed hook traversal offers a retry from the catch floor, then retires after a safe crossing', () => {
  const { renderer, state, show } = make();
  const targetId = level.teaching.grapple.anchorId;
  assert.equal(show(state(585)).id, 'grapple');
  const rope = { targetId, targetKind: 'anchor', facing: 1, length: 330, a: { x: 700, y: 570 }, b: { x: 738, y: 310 } };
  assert.equal(show(state(700, { player: { grounded: false }, rope, events: [{ type: 'grapple', id: targetId, length: 330 }] })).id, 'reel');
  show(state(700, { player: { grounded: false }, rope: { ...rope, length: 302 } }));
  assert.equal(renderer.learned.has('reel'), true);
  const retry = show(state(735, { player: { y: 695 }, events: [{ type: 'release', targetId }] }));
  assert.equal(retry.id, 'grapple');
  assert.match(retry.text, /다시/);
  assert.equal(renderer.learned.has('crossing'), false);
  const release = show(state(850, { player: { grounded: false }, rope: { ...rope, length: 280 } }), { grappleSource: 'pointer' });
  assert.equal(release.id, 'release'); assert.match(release.text, /우클릭/);
  assert.equal(release.compact, true);
  assert.equal(release.text.includes('착지'), false, 'a release control label must not promise a safe landing');
  renderer.touchControls = true;
  assert.match(show(state(850, { player: { grounded: false }, rope: { ...rope, length: 280 } })).text, /고리 놓기/);
  show(state(900, { events: [{ type: 'release', targetId }] }));
  assert.equal(renderer.learned.has('crossing'), true);
  assert.equal(renderer.learned.has('release'), true);
  assert.notEqual(show(state(735, { player: { y: 695 } }))?.id, 'grapple');
});

test('skipping reel practice cannot block lever or optional-room teaching, and a room visit preserves progress', () => {
  const { renderer, state, show } = make();
  const targetId = level.teaching.grapple.anchorId;
  show(state(700, { player: { grounded: false }, rope: { targetId, length: 250 }, events: [{ type: 'grapple', id: targetId, length: 250 }] }));
  show(state(900, { events: [{ type: 'release', targetId }] }));
  assert.equal(renderer.learned.has('reel'), false);
  assert.equal(show(state(1440)).id, 'lever');
  show(state(1440, { events: [{ type: 'lever', id: level.teaching.leverId, active: true }] }));
  const portal = level.portals[0];
  assert.equal(show(state(portal.branch?.landingX ?? portal.x, { player: { y: (portal.pipe?.baseY ?? portal.branch.floorY) - 25 } })).id, 'portal-jump');
  const entered = state(portal.x, { player: { y: portal.y + 30 }, portals: [{ ...portal, inRange: true }], events: [{ type: 'portal', id: portal.id, return: false }] });
  show(entered, { mode: 'passage' });
  renderer.setLevel(BONUS_ROOMS[portal.roomId]); renderer.setLevel(level);
  assert.equal(renderer.learned.has('portal'), true);
  assert.equal(renderer.learned.has('combat'), false);
  assert.equal(renderer.learned.has('lever'), true);
  assert.equal(show(state(portal.x)), null);
  renderer.resetGuidance(level.id);
  assert.equal(show(state(130)).id, 'move');
});

test('dangerous upper surfaces warn during a grounded approach and stop after safe passage', () => {
  const { renderer, state, show } = make();
  const sample = state(1000), turret = sample.enemies.find(enemy => enemy.topDanger);
  assert.ok(turret);
  const warning = show(state(turret.x - 180));
  assert.equal(warning.id, `danger:${turret.id}`);
  assert.match(warning.text, /가시|회전날/);
  show(state(turret.x + turret.w / 2 + 65));
  assert.equal(renderer.learned.has(`danger:${turret.id}`), true);
  assert.notEqual(show(state(turret.x - 180))?.id, `danger:${turret.id}`);
});

test('later fixed anchors remind release only after crossing in the original cast direction', () => {
  for (const direction of [-1, 1]) {
    const { renderer, state, show } = make(LEVELS.find(item => item.id === 'heart'));
    const anchor = state(0).anchors[0];
    const snapshot = (past, age) => state(anchor.x + direction * past, {
      time: 100 + age,
      player: { y: anchor.y + 190, grounded: false, facing: -direction, vx: -direction * 8 },
      rope: { targetId: anchor.id, targetKind: 'anchor', facing: direction, castAge: age, b: { x: anchor.x, y: anchor.y } },
    });
    assert.equal(show(snapshot(-80, .1)), null);
    assert.equal(show(snapshot(55, .3)), null);
    const crossed = snapshot(65, .5), before = structuredClone(crossed), cue = show(crossed);
    assert.equal(cue.text, 'E 놓기');
    assert.equal(cue.x, anchor.x, 'the reminder belongs to the held anchor, not an unverified landing');
    assert.deepEqual(crossed, before, 'the cue must not alter physics or cast direction');
    assert.equal(show(snapshot(90, .7), { grappleSource: 'pointer' }).text, '우클릭 놓기');
    renderer.touchControls = true;
    assert.equal(show(snapshot(90, .8), { grappleSource: 'auto' }).text, '고리 놓기');
    assert.equal(show(snapshot(45, 1.1)), null, 'returning to the original side hides the reminder');
    assert.equal(show(snapshot(100, 3.4)), null, 'a held rope must not leave a permanent label');
    assert.equal(show(state(anchor.x + direction * 100)), null);
    assert.ok(show(snapshot(65, .1)), 'a new attachment gets its own brief reminder');
  }
});

test('release reminders exclude loads, missing anchors, hidden hints and locked scenes', () => {
  const { state, show } = make(LEVELS.find(item => item.id === 'heart'));
  const anchor = state(0).anchors[0];
  const snapshot = state(anchor.x + 100, {
    player: { grounded: false },
    rope: { targetId: anchor.id, targetKind: 'anchor', facing: 1, castAge: 1, b: { x: anchor.x, y: anchor.y } },
  });
  assert.ok(show(snapshot));
  assert.equal(show(snapshot, { showHints: false }), null);
  assert.equal(show(snapshot, { mode: 'paused' }), null);
  assert.equal(show({ ...snapshot, cinematic: { stage: 'dialogue' } }), null);
  assert.equal(show({ ...snapshot, inputLocked: true }), null);
  assert.equal(show({ ...snapshot, dead: true }), null);
  assert.equal(show({ ...snapshot, anchors: [] }), null);
  for (const targetKind of ['crate', 'ball', 'bossCore', 'bossMechanism']) {
    assert.equal(show({ ...snapshot, rope: { ...snapshot.rope, targetKind } }), null);
  }
  const tutorial = make();
  assert.equal(tutorial.show(tutorial.state(130), { showHints: false }), null, 'the hints setting also hides the first movement lesson');
});

test('a short landscape display keeps the compact release label at 12 CSS pixels', () => {
  const { renderer, state, show } = make(LEVELS.find(item => item.id === 'heart'));
  const anchor = state(0).anchors[0];
  const snapshot = state(anchor.x + 100, { rope: { targetId: anchor.id, targetKind: 'anchor', facing: 1, castAge: 1, b: anchor } });
  renderer.canvasRect = { width: 568, height: 320 };
  renderer.width = 1278;
  renderer.touchControls = true;
  const textCalls = [];
  renderer.ctx = new Proxy({
    font: '', measureText(text) { return { width: String(text).length * parseFloat(this.font.split(' ')[1]) * .7 }; },
    fillText(text, x, y) { textCalls.push({ text, x, y, font: this.font }); },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  show(snapshot);
  renderer._guidedHints(snapshot, true);
  assert.equal(textCalls.length, 1, 'there is one contextual label and no duplicate tutorial paragraph');
  assert.equal(textCalls[0].text, '고리 놓기');
  const fontSize = Number(textCalls[0].font.match(/([\d.]+)px/)[1]);
  assert.equal(fontSize * 320 / renderer.height, 12);
  assert.ok(textCalls[0].y * 320 / renderer.height >= 108);
  assert.ok(textCalls[0].y * 320 / renderer.height <= 320 - 122);
});
