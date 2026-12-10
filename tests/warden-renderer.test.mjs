import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameRenderer, getWardenPose } from '../game-renderer.js';

const rig = JSON.parse(readFileSync(new URL('../assets/warden-rig.json', import.meta.url)));
const unit = (extra = {}) => ({ id: 'warden', kind: 'warden', x: 300, y: 578, w: 104, h: 84, facing: 1, hp: 6, maxHp: 6, vx: 0, vy: 0, state: 'idle', stateProgress: 0, vulnerable: false, shielded: true, ...extra });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} should equal ${b}`);
const makeRenderer = () => {
  const calls = [];
  const ctx = new Proxy({ imageSmoothingEnabled: false, globalAlpha: 1 }, { get(target, key) { return key in target ? target[key] : (...args) => calls.push([key, ...args]); } });
  const canvas = { width: 1280, height: 720, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const renderer = new GameRenderer(canvas, { warden: { width: 1536, height: 1024 }, wardenMeta: rig });
  return { renderer, calls };
};

test('every living pose keeps the broad lid, pelvis and shot origin registered to physics in both directions', () => {
  for (const facing of [-1, 1]) for (const state of ['idle', 'patrol', 'windup', 'charge', 'fire', 'recover', 'stunned']) for (const attackKind of ['shot', 'charge']) {
    const enemy = unit({ facing, state, attackKind, stateProgress: .7, vulnerable: state === 'stunned', visualScale: 1.2 });
    const before = structuredClone(enemy), pose = getWardenPose(enemy, { distance: 17, shotAge: state === 'fire' ? 0 : Infinity }, rig);
    close(pose.capWorld.y, enemy.y - enemy.h / 2);
    close(pose.capWorld.left, enemy.x - enemy.w / 2); close(pose.capWorld.right, enemy.x + enemy.w / 2);
    for (const hip of pose.hips) close(pose.world(hip).y, 620 - 34);
    close(pose.muzzleWorld.x, enemy.x + facing * 60); close(pose.muzzleWorld.y, enemy.y - 8);
    assert.deepEqual(enemy, before, 'the pose observes the snapshot without moving its collider');
  }
});

test('a normal recovery remains armoured and only the authoritative vulnerability flag opens the registered torso', () => {
  assert.equal(getWardenPose(unit({ state: 'recover', shielded: true, vulnerable: false }), {}, rig).open, false);
  assert.equal(getWardenPose(unit({ state: 'stunned', vulnerable: true }), {}, rig).open, true);
  assert.equal(getWardenPose(unit({ state: 'patrol', vulnerable: true }), {}, rig).open, true, 'a timed jam can outlast its stunned state');
  const closed = getWardenPose(unit(), {}, rig), open = getWardenPose(unit({ vulnerable: true }), {}, rig);
  assert.deepEqual(open.hips, closed.hips); assert.deepEqual(open.cap, closed.cap); assert.deepEqual(open.shoulder, closed.shoulder);
  const a = rig.parts.torsoClosed, b = rig.parts.torsoOpen;
  assert.deepEqual(a.sourceRect.slice(2), b.sourceRect.slice(2));
  assert.deepEqual(a.pivot.map((n, i) => n - a.sourceRect[i]), b.pivot.map((n, i) => n - b.sourceRect[i]));
});

test('actual travel advances the gait, while halted feet remain flat on the floor at any saved phase', () => {
  const moving = getWardenPose(unit({ vx: 90 }), { distance: rig.design.stepDistance / 4 }, rig);
  assert.ok(moving.legs.some(leg => !leg.planted && moving.world(leg.foot).y < moving.floor));
  assert.ok(moving.legs.some(leg => leg.planted));
  for (const distance of [0, 9, 23, 39, 96]) {
    const stopped = getWardenPose(unit({ vx: 0 }), { distance }, rig);
    for (const leg of stopped.legs) { assert.equal(leg.planted, true); close(stopped.world(leg.foot).y, stopped.floor); close(leg.angle, 0); }
  }
});

test('shot recoil and flash require the real shot event, and repeated draw snapshots do not advance travel', () => {
  const { renderer } = makeRenderer();
  const base = { time: 1, player: { vx: 0 }, enemies: [unit({ state: 'fire', vx: 120 })], events: [], combat: {} };
  renderer._combatEffects(base, 0);
  assert.equal(getWardenPose(base.enemies[0], {}, rig).flash, 0, 'the fire animation state alone cannot invent a shot');
  const fired = { ...base, time: 1.04, enemies: [unit({ x: 310, state: 'fire', vx: 120 })], events: [{ type: 'enemyAttack', id: 'warden', kind: 'shot', x: 367, y: 570, time: 1.02, seq: 21 }] };
  renderer._combatEffects(fired, 0);
  let memory = renderer.enemyMemory.get('warden');
  close(memory.distance, 10); close(memory.shotTime, 1.02); close(memory.shotX, 367);
  const flash = getWardenPose(fired.enemies[0], { distance: memory.distance, shotAge: fired.time - memory.shotTime }, rig);
  assert.ok(flash.flash > 0 && flash.recoil > 0);
  renderer._combatEffects(fired, 0); memory = renderer.enemyMemory.get('warden'); close(memory.distance, 10);
  const shotMoment = getWardenPose(unit({ state: 'fire' }), { shotAge: 0 }, rig);
  assert.deepEqual(shotMoment.armTip, shotMoment.muzzle, 'the barrel starts recoil at the actual projectile origin');
});

test('the dedicated branch draws the source lid once and cannot call the retired enemy or boss overlays', () => {
  const { renderer, calls } = makeRenderer();
  for (const method of ['_atlasSprite', '_bossSprite', '_pressureGauge', '_controlMark', '_enemyTopArmor']) renderer[method] = () => assert.fail(`warden called retired overlay ${method}`);
  renderer._enemy(unit());
  const images = calls.filter(call => call[0] === 'drawImage');
  assert.equal(images.filter(call => call[2] === rig.parts.cap.sourceRect[0] && call[3] === rig.parts.cap.sourceRect[1]).length, 1);
  assert.ok(images.some(call => call[2] === rig.parts.torsoClosed.sourceRect[0] && call[3] === rig.parts.torsoClosed.bodyStartY));
  assert.equal(calls.some(call => call[0] === 'fillText'), false);
  calls.length = 0;
  renderer._enemy(unit({ state: 'recover', vulnerable: false }));
  assert.equal(calls.some(call => call[0] === 'drawImage' && call[2] === rig.parts.torsoOpen.sourceRect[0]), false);
});

test('a disabled warden settles into its dedicated wreck without scaling down the live body', () => {
  const fresh = getWardenPose(unit({ defeated: true, offlineTime: 0 }), {}, rig);
  const kneeling = getWardenPose(unit({ defeated: true, offlineTime: .2 }), {}, rig);
  const settled = getWardenPose(unit({ defeated: true, offlineTime: .7 }), {}, rig);
  assert.equal(fresh.wreck, 0); assert.ok(kneeling.collapse > 0); assert.equal(settled.wreck, 1);
  close(fresh.torsoScale, settled.torsoScale); assert.equal(settled.open, false);
  for (const leg of settled.legs) close(settled.world(leg.foot).y, settled.floor);
});

test('warden shot warnings start at the physical muzzle and omit floating head dots', () => {
  const { renderer, calls } = makeRenderer();
  renderer._enemyWarnings([unit({ state: 'windup', warning: { kind: 'shot', x: 300, y: 578, toX: 500, toY: 570, progress: .8 } })]);
  const start = calls.find(call => call[0] === 'moveTo');
  assert.deepEqual(start, ['moveTo', 360, 570]);
  assert.equal(calls.some(call => call[0] === 'fillRect'), false);
});
