import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Matter from 'matter-js';
import { GameRenderer, getDefenderPose } from '../game-renderer.js';
import { PhysicsWorld } from '../game-physics.js';

const ground = JSON.parse(readFileSync(new URL('../assets/ground-defenders.json', import.meta.url)));
const air = JSON.parse(readFileSync(new URL('../assets/air-defenders.json', import.meta.url)));
const dimensions = { walker: [48, 42], drone: [58, 38], turret: [52, 58], observer: [124, 76] };
const atlasFor = kind => ['walker', 'turret'].includes(kind) ? ground : air;
const close = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} should equal ${b}`);
const unit = (kind, extra = {}) => {
  const [w, h] = dimensions[kind];
  return { id: kind, kind, x: 400, y: 620 - h / 2, w, h, facing: 1, vx: 0, vy: 0,
    hp: kind === 'observer' ? 8 : 2, maxHp: kind === 'observer' ? 8 : 2,
    state: 'idle', stateProgress: 0, vulnerable: kind !== 'observer', shielded: kind === 'observer',
    shieldCharges: kind === 'observer' ? 2 : 0, stompable: kind === 'walker', topDanger: kind !== 'walker', ...extra };
};
const makeRenderer = () => {
  const calls = [];
  const ctx = new Proxy({ imageSmoothingEnabled: false, globalAlpha: 1 }, { get(target, key) { return key in target ? target[key] : (...args) => calls.push([key, ...args]); } });
  const canvas = { width: 1280, height: 720, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const renderer = new GameRenderer(canvas, {
    groundDefenders: { width: 1774, height: 887 }, groundDefendersMeta: ground,
    airDefenders: { width: 1774, height: 887 }, airDefendersMeta: air,
  });
  renderer.level = { width: 1600, height: 900, solids: [{ x: 800, y: 720, w: 1600, h: 200 }] };
  return { renderer, calls };
};

test('explicit atlas crops retain their common registration and remain within their original RGBA sheet', () => {
  for (const atlas of [ground, air]) for (const [kind, data] of Object.entries(atlas.units)) {
    assert.deepEqual(data.bodySize, dimensions[kind]);
    assert.deepEqual(Object.keys(data.frames), ['idle', 'attack', 'recover', 'wreck']);
    const rects = [...Object.values(data.frames).flatMap(frame => [frame.sourceRect, frame.barrel?.sourceRect, frame.barrel?.cutout, frame.blade?.sourceRect]),
      ...(data.legs || []).map(part => part.sourceRect), ...(data.wings || []).map(part => part.sourceRect), ...(data.capacitors || []).map(part => part.sourceRect),
      data.body?.sourceRect, data.capClosed?.sourceRect, data.capOpen?.sourceRect, ...(data.bearings || []).map(part => part.sourceRect)].filter(Boolean);
    for (const [x, y, w, h] of rects) {
      assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0);
      assert.ok(x + w <= atlas.imageSize[0] && y + h <= atlas.imageSize[1]);
    }
    for (const frame of Object.values(data.frames)) assert.ok(frame.pivot.every(Number.isFinite));
  }
});

test('all four defenders preserve physical top, bottom and reflected projectile anchors across their states', () => {
  for (const kind of Object.keys(dimensions)) for (const facing of [-1, 1]) for (const state of ['idle', 'patrol', 'windup', 'charge', 'dive', 'fire', 'recover', 'stunned']) {
    const e = unit(kind, { facing, state, stateProgress: .6, visualScale: 1.25 });
    const before = structuredClone(e), pose = getDefenderPose(e, { distance: 11, shotAge: state === 'fire' ? 0 : Infinity }, atlasFor(kind));
    close(pose.topWorld.y, e.y - e.h / 2); close(pose.floor, e.y + e.h / 2);
    close(pose.topWorld.left, e.x - e.w / 2); close(pose.topWorld.right, e.x + e.w / 2);
    if (['turret', 'observer'].includes(kind)) {
      close(pose.muzzleWorld.x, e.x + facing * (e.w / 2 + 8)); close(pose.muzzleWorld.y, e.y - 3);
    } else assert.equal(pose.muzzle, null);
    close(pose.scale, e.h / atlasFor(kind).units[kind].sourceHeight);
    assert.deepEqual(e, before, 'rendering must not mutate the collision snapshot');
  }
});

test('observer vulnerability and safe top are independent; a shielded recovery never opens or folds the machine', () => {
  const pose = extra => getDefenderPose(unit('observer', extra), {}, air);
  for (const shieldCharges of [2, 1]) {
    const p = pose({ state: 'recover', stateProgress: .5, shieldCharges, vulnerable: false, shielded: true, stompable: false });
    assert.equal(p.frameName, 'idle'); assert.equal(p.folded, false); assert.equal(p.topDanger, true);
  }
  const vulnerableFlight = pose({ state: 'patrol', shieldCharges: 0, vulnerable: true, shielded: false, stompable: false });
  assert.equal(vulnerableFlight.folded, false); assert.equal(vulnerableFlight.frameName, 'idle'); assert.equal(vulnerableFlight.charges, 0);
  const safe = pose({ state: 'recover', stateProgress: .5, shieldCharges: 0, vulnerable: true, shielded: false, stompable: true, topDanger: false });
  assert.equal(safe.frameName, 'recover'); assert.equal(safe.folded, true); assert.equal(safe.openBlend, 1); assert.equal(safe.topDanger, false);
  for (const kind of ['drone', 'turret']) for (const state of ['recover', 'stunned']) {
    const p = getDefenderPose(unit(kind, { state, vulnerable: true }), {}, atlasFor(kind));
    assert.equal(p.topDanger, true); assert.equal(p.stompable, false); assert.equal(p.folded, false);
  }
});

test('walker travel drives four continuous painted legs while stopped soles stay flat at every saved phase', () => {
  const moving = distance => getDefenderPose(unit('walker', { state: 'charge', vx: 245 }), { distance }, ground);
  const a = moving(5), b = moving(5.05);
  assert.equal(a.frameName, b.frameName, 'the stride must not alternate whole sprites');
  assert.ok(a.legs.some(leg => !leg.planted)); assert.ok(a.legs.some(leg => leg.planted));
  for (let i = 0; i < a.legs.length; i++) assert.ok(Math.hypot(a.legs[i].point.x - b.legs[i].point.x, a.legs[i].point.y - b.legs[i].point.y) < .1);
  for (const distance of [0, 5, 13, 28, 59]) {
    const p = getDefenderPose(unit('walker'), { distance }, ground);
    for (const leg of p.legs) { assert.equal(leg.planted, true); close(p.world(leg.point).y, 620); close(leg.angle, 0); }
  }
});

test('observer hinges interpolate continuously into the real shot origin and return from safe recovery without a pose jump', () => {
  for (const facing of [-1, 1]) {
    const make = (state, stateProgress, extra = {}) => getDefenderPose(unit('observer', { facing, state, stateProgress, attackKind: 'shot', ...extra }), {}, air);
    const a = make('windup', .45), b = make('windup', .46);
    assert.ok(Math.abs(a.wings[1].angle - b.wings[1].angle) > 0);
    assert.ok(Math.abs(a.wings[1].angle - b.wings[1].angle) < .025);
    const shot = getDefenderPose(unit('observer', { facing, state: 'fire', attackKind: 'shot' }), { shotAge: 0 }, air);
    const tip = shot.world(shot.wings.find(wing => wing.front).tip);
    close(tip.x, shot.muzzleWorld.x); close(tip.y, shot.muzzleWorld.y);
    for (let i = 0; i < 2; i++) close(a.wings[i].scale, shot.wings[i].scale, 1e-8);
    const end = make('recover', 1, { stompable: true, topDanger: false, shieldCharges: 0 });
    const next = make('patrol', 0);
    for (let i = 0; i < 2; i++) close(end.wings[i].angle, next.wings[i].angle);
    assert.equal(end.openBlend, 0);
  }
});

test('the native turret barrel is removed from the body front and maps exactly to its muzzle before real recoil', () => {
  const { renderer, calls } = makeRenderer();
  const e = unit('turret'), p = getDefenderPose(e, {}, ground);
  renderer._enemy(e);
  const barrel = p.frame.barrel;
  const call = calls.find(call => call[0] === 'drawImage' && call[2] === barrel.sourceRect[0] && call[3] === barrel.sourceRect[1] && call[4] === barrel.sourceRect[2]);
  assert.ok(call);
  close(call[6] + (barrel.muzzle[0] - call[2]) * call[8] / call[4], p.muzzle.x);
  close(call[7] + (barrel.muzzle[1] - call[3]) * call[9] / call[5], p.muzzle.y);
  for (const body of calls.filter(item => item[0] === 'drawImage' && item !== call)) {
    assert.ok(!(barrel.muzzle[0] >= body[2] && barrel.muzzle[0] < body[2] + body[4] && barrel.muzzle[1] >= body[3] && barrel.muzzle[1] < body[3] + body[5]), 'an old muzzle must not remain under the moving gun');
  }
  assert.equal(p.recoil, 0); assert.equal(p.flash, 0);
  const preparing = getDefenderPose(unit('turret', { state: 'windup', stateProgress: .7 }), {}, ground);
  assert.ok(preparing.barrelCocking > 0); assert.equal(preparing.recoil, 0); assert.equal(preparing.flash, 0);
  const fired = getDefenderPose(e, { shotAge: .06 }, ground);
  assert.ok(fired.recoil > 0 && fired.flash > 0);
});

test('an actual enemyAttack event drives shot feedback while a fire state alone remains silent', () => {
  const { renderer } = makeRenderer();
  assert.equal(getDefenderPose(unit('turret', { state: 'fire' }), {}, ground).flash, 0);
  const world = new PhysicsWorld(Matter, { id: 'muzzle-render-fixture', width: 1600, height: 900, spawn: { x: 300, y: 564 },
    solids: [{ id: 'floor', x: 800, y: 720, w: 1600, h: 200 }], enemies: [{ id: 'turret', kind: 'turret', x: 700, y: 591, floorY: 620 }] });
  try {
    let state, event;
    for (let frame = 0; frame < 180 && !event; frame++) { state = world.update(1 / 60, {}); event = state.events.find(e => e.type === 'enemyAttack' && e.kind === 'shot'); }
    assert.ok(event); renderer._combatEffects(state, 1 / 60);
    const memory = renderer.enemyMemory.get('turret'), enemy = state.enemies[0];
    close(memory.shotX, event.x); close(memory.shotY, event.y);
    const p = getDefenderPose(enemy, { shotAge: state.time - memory.shotTime }, ground);
    assert.ok(p.flash > .7); close(p.muzzleWorld.x, event.x); close(p.muzzleWorld.y, event.y);
  } finally { world.destroy(); }
});

test('new defenders cannot call generic caps, spikes, orbit rings, control marks or old enemy sprites', () => {
  const { renderer, calls } = makeRenderer();
  for (const method of ['_enemyTopArmor', '_observerRings', '_controlMark', '_atlasSprite', '_bossSprite']) renderer[method] = () => assert.fail(`retired defender overlay ${method}`);
  for (const kind of Object.keys(dimensions)) for (const state of ['idle', 'windup', 'fire', 'recover']) renderer._enemy(unit(kind, { state, stateProgress: .5 }));
  assert.ok(calls.some(call => call[0] === 'drawImage')); assert.equal(calls.some(call => call[0] === 'fillText' || call[0] === 'fillRect'), false);
});

test('dedicated wrecks settle at the floor with their native size instead of shrinking a living pose', () => {
  for (const kind of Object.keys(dimensions)) {
    const atlas = atlasFor(kind), fresh = getDefenderPose(unit(kind, { defeated: true, offlineTime: 0 }), {}, atlas);
    const dead = getDefenderPose(unit(kind, { defeated: true, offlineTime: 1 }), {}, atlas);
    assert.equal(dead.frameName, 'wreck'); assert.equal(dead.wreckBlend, 1); assert.equal(fresh.wreckBlend, 0);
    close(dead.scale, fresh.scale); close(dead.source(dead.frame.pivot).y, 0); close(dead.floor, 620);
    assert.equal(dead.topDanger, false); assert.equal(dead.stompable, false);
  }
});

test('turret and observer warning lines start at actual muzzles and no warning adds floating head dots', () => {
  const { renderer, calls } = makeRenderer();
  for (const kind of ['turret', 'observer']) for (const facing of [-1, 1]) {
    calls.length = 0;
    const e = unit(kind, { facing, state: 'windup', warning: { kind: 'shot', x: 400, y: 570, toX: 100, toY: 597, progress: .8 } });
    renderer._enemyWarnings([e]);
    assert.deepEqual(calls.find(call => call[0] === 'moveTo'), ['moveTo', e.x + facing * (e.w / 2 + 8), e.y - 3]);
    assert.equal(calls.some(call => call[0] === 'fillRect'), false);
  }
});
