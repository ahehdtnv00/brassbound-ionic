import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { GameRenderer } from '../game-renderer.js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { BONUS_ROOMS } from '../bonus-rooms.js';

const level = LEVELS.find(item => item.id === 'gatehouse');
const make = () => {
  const ctx = { imageSmoothingEnabled: false };
  const canvas = { width: 1280, height: 720, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const renderer = new GameRenderer(canvas);
  renderer.setLevel(level);
  const world = new PhysicsWorld(Matter, level), initial = world.getState();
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
  const rope = { targetId, length: 330, a: { x: 700, y: 570 }, b: { x: 738, y: 310 } };
  assert.equal(show(state(700, { player: { grounded: false }, rope, events: [{ type: 'grapple', id: targetId, length: 330 }] })).id, 'reel');
  show(state(700, { player: { grounded: false }, rope: { ...rope, length: 302 } }));
  assert.equal(renderer.learned.has('reel'), true);
  const retry = show(state(735, { player: { y: 695 }, events: [{ type: 'release', targetId }] }));
  assert.equal(retry.id, 'grapple');
  assert.match(retry.text, /다시/);
  assert.equal(renderer.learned.has('crossing'), false);
  const release = show(state(850, { player: { grounded: false }, rope: { ...rope, length: 280 } }), { grappleSource: 'pointer' });
  assert.equal(release.id, 'release'); assert.match(release.text, /우클릭/);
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
