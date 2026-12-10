import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRenderer } from '../game-renderer.js';

const make = () => {
  const operations = [];
  const ctx = new Proxy({ imageSmoothingEnabled: false }, {
    get(target, key) { return key in target ? target[key] : (...args) => operations.push([key, ...args]); },
  });
  const canvas = { width: 1280, height: 720, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const renderer = new GameRenderer(canvas);
  const portal = { id: 'service-pipe', kind: 'pipe', x: 500, y: 449, inRange: true, pipe: { rimY: 472, baseY: 530, width: 104, height: 58 } };
  const state = { player: { x: 517, y: 448.7, w: 36, h: 50, vx: 0, vy: 0, grounded: true, facing: 1 }, portals: [portal] };
  return { renderer, operations, state, portal };
};

test('entry centres a full-size traveller before sinking, and is hidden before the scene fade', () => {
  const { renderer, state, portal } = make(), before = structuredClone(state);
  const enter = progress => renderer._pipeTransitPose(state, { stage: 'enter', portalId: portal.id, progress, fromX: state.player.x, fromY: state.player.y });
  assert.equal(enter(0).player.x, state.player.x);
  assert.equal(enter(0).player.y, state.player.y);
  assert.equal(enter(.2).player.x, portal.x);
  assert.ok(enter(.5).player.y > enter(.2).player.y);
  const sunk = enter(.88);
  assert.ok(sunk.player.y + sunk.player.h / 2 - 65 > sunk.geometry.frontY, 'the adult sprite is fully behind the front lip before any fade');
  assert.equal(sunk.player.h, state.player.h);
  assert.equal(sunk.player.w, state.player.w);
  assert.equal(renderer._pipeTransitPose(state, null), null, 'ordinary jumps and falls take no pipe animation path');
  assert.equal(renderer._pipeTransitPose(state, { stage: 'enter', portalId: 'missing' }), null);
  assert.deepEqual(state, before, 'visual transit never moves the physical snapshot');
});

test('exit rises continuously and ends at the exact compound-body standing position', () => {
  const { renderer, state, portal } = make();
  state.player.x = portal.x;
  const exit = progress => renderer._pipeTransitPose(state, { stage: 'exit', portalId: portal.id, progress });
  const start = exit(0);
  assert.ok(start.player.y + start.player.h / 2 - 65 > start.geometry.frontY);
  assert.ok(exit(.55).player.y < exit(.25).player.y);
  assert.equal(exit(1).player.y, state.player.y, 'do not approximate the physical material foot with h/2');
  assert.equal(exit(1).player.x, state.player.x);
});

test('the traveller is clipped before the foreground rim is redrawn and fade is restricted to the swap', () => {
  const { renderer, operations, state, portal } = make();
  const transit = renderer._pipeTransitPose(state, { stage: 'enter', portalId: portal.id, progress: .6 });
  renderer._player = player => operations.push(['player', player.pipeTransit]);
  renderer._pipeShape = () => operations.push(['front']);
  renderer._pipeTraveller(transit);
  assert.ok(operations.findIndex(op => op[0] === 'clip') < operations.findIndex(op => op[0] === 'player'));
  assert.ok(operations.findIndex(op => op[0] === 'front') > operations.findIndex(op => op[0] === 'player'));
  operations.length = 0;
  renderer._pipeFade({ stage: 'enter', progress: .89 });
  renderer._pipeFade({ stage: 'exit', progress: .11 });
  assert.equal(operations.length, 0);
  renderer._pipeFade({ stage: 'enter', progress: .96 });
  assert.ok(operations.some(op => op[0] === 'fillRect'));
});

test('the pipe lip advertises down input only when physics permits entry, including touch and return', () => {
  const { renderer, state, portal } = make(), labels = [];
  renderer.lastState = state;
  renderer._pipeShape = () => {};
  renderer._keyCue = text => labels.push(text);
  renderer._portal(portal, true);
  assert.equal(labels.pop(), '↓ · 들어가기');
  renderer._portal({ ...portal, return: true }, true);
  assert.equal(labels.pop(), '↓ · 본선으로');
  renderer.touchControls = true;
  renderer._portal(portal, true);
  assert.equal(labels.pop(), '내려가기');
  renderer._portal({ ...portal, inRange: false }, true);
  assert.equal(labels.length, 0, 'do not claim that a nearby airborne or misaligned player can enter');
  state.player.y = 595;
  renderer._portal({ ...portal, inRange: false }, true);
  assert.equal(labels.pop(), '토관 위로');
});

test('a raised pipe teaches its authored approach side, then the mouth after landing on the deck', () => {
  const { renderer, state, portal } = make();
  portal.x = 1770;
  portal.branch = { fromX: 1690, toX: 1940, approachX: 2000, landingX: 1875, approachFloorY: 620 };
  state.player.y = 595;
  state.player.x = 1680;
  assert.equal(renderer._pipeApproach(portal, state.player), null, 'the low lintel side is not presented as the jump entrance');
  state.player.x = 1900;
  assert.equal(renderer._pipeApproach(portal, state.player), null, 'do not ask the player to jump through the underside of a solid deck');
  state.player.x = 1985;
  assert.equal(renderer._pipeApproach(portal, state.player).targetX, 1875);
  state.player.x = 1875; state.player.y = 505;
  assert.equal(renderer._pipeApproach(portal, state.player).targetX, portal.x);
});
