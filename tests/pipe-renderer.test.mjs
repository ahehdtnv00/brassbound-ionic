import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameRenderer } from '../game-renderer.js';
import { LEVELS } from '../levels.js';
import { BONUS_ROOMS } from '../bonus-rooms.js';
const pipeMeta = JSON.parse(readFileSync(new URL('../assets/service-pipe.json', import.meta.url), 'utf8'));

const make = (width = 1280, height = 720) => {
  const operations = [];
  const ctx = new Proxy({ imageSmoothingEnabled: false }, {
    get(target, key) { return key in target ? target[key] : (...args) => operations.push([key, ...args]); },
  });
  const canvas = { width, height, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width, height }) };
  const renderer = new GameRenderer(canvas, { pipeMeta });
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

const intersects = (a, b) => a.x - a.w / 2 < b.x + b.w / 2 && a.x + a.w / 2 > b.x - b.w / 2 && a.y - a.h / 2 < b.y + b.h / 2 && a.y + a.h / 2 > b.y - b.h / 2;

test('all six entrances and six return pipes keep their prompts clear of art, parts and the repairer', () => {
  for (const [width, height] of [[1280, 720], [390, 844], [568, 320]]) {
    for (const level of [...LEVELS, ...Object.values(BONUS_ROOMS)].filter(level => level.portals?.length)) {
      const { renderer } = make(width, height);
      renderer.setLevel(level);
      const authored = level.portals[0], branch = authored.branch, geometry = renderer._pipeGeometry(authored);
      const samples = [
        { x: branch.approachX, y: branch.approachFloorY - 23, inRange: false },
        { x: branch.landingX, y: geometry.baseY - 23, inRange: false },
        { x: authored.x, y: geometry.rimY - 23, inRange: true },
      ];
      for (const sample of samples) {
        const player = { ...sample, w: 36, h: 50, vx: 0, vy: 0, grounded: true, facing: 1 };
        const portal = { ...authored, inRange: sample.inRange };
        const state = { player, portals: [portal], collectibles: level.collectibles || [] };
        const before = structuredClone(state);
        renderer.lastState = state; renderer.snapTo(player);
        const prompt = renderer._pipePrompt(portal, state), label = `${level.id} ${width}×${height} ${sample.inRange ? 'entry' : sample.x}`;
        assert.ok(prompt, `${label}: an available approach/entry remains advertised`);
        assert.ok(!intersects(prompt, prompt.pipeBounds), `${label}: the actual painted rim stays clear`);
        assert.ok(!intersects(prompt, prompt.playerBounds), `${label}: the player's head and body stay clear`);
        for (const core of state.collectibles.filter(core => !core.collected)) {
          assert.ok(!intersects(prompt, { x: core.x, y: core.y, w: 68, h: 68 }), `${label}: ${core.id} cannot paint over the instruction`);
        }
        assert.ok(prompt.x - prompt.w / 2 >= renderer.camera.x && prompt.x + prompt.w / 2 <= renderer.camera.x + renderer.width, `${label}: the instruction fits the viewport`);
        assert.deepEqual(state, before, `${label}: presentation does not move a pipe or part`);
      }
    }
  }
});

test('a collected part stops displacing the pipe cue, and the cue still points to the landing', () => {
  const { renderer } = make();
  const level = LEVELS.find(level => level.id === 'freight');
  renderer.setLevel(level);
  const portal = { ...level.portals[0], inRange: false }, branch = portal.branch;
  const state = { player: { x: branch.approachX, y: branch.approachFloorY - 23, w: 36, h: 50, grounded: true, facing: 1 }, portals: [portal], collectibles: structuredClone(level.collectibles) };
  renderer.lastState = state; renderer.snapTo(state.player);
  const occupied = renderer._pipePrompt(portal, state);
  assert.notEqual(occupied.x, branch.landingX, 'the part above the first landing has real visible area');
  assert.equal(occupied.targetX, branch.landingX, 'moving a label must not move its destination');
  state.collectibles.forEach(core => { core.collected = true; });
  assert.equal(renderer._pipePrompt(portal, state).x, branch.landingX, 'empty space retains the ordinary anchor');
});

test('only an overlapping clue caption yields to a pipe instruction; the machine panel remains', () => {
  const { renderer, operations, state } = make();
  const clue = { id: 'flow', kind: 'direction', x: 500, y: 430, text: '화물을 오른쪽으로' };
  renderer.setLevel({ id: 'caption', width: 1600, height: 900, spawn: state.player, puzzleClues: [clue] });
  renderer.lastState = state;
  renderer._cluePanel = (...args) => operations.push(['panel', ...args]);
  renderer._puzzleClues(state);
  assert.ok(operations.some(op => op[0] === 'panel'), 'the machine symbol still renders');
  assert.equal(operations.some(op => op[0] === 'fillText' && op[1] === clue.text), false, 'the caption cannot cover the usable entry label');
  operations.length = 0; clue.x = 350;
  renderer._puzzleClues(state);
  assert.ok(operations.some(op => op[0] === 'fillText' && op[1] === clue.text), 'nearby but non-overlapping information is preserved');
  operations.length = 0; clue.x = 500; state.portals[0].inRange = false; state.player.grounded = false;
  renderer._puzzleClues(state);
  assert.ok(operations.some(op => op[0] === 'fillText' && op[1] === clue.text), 'an unavailable pipe does not suppress an otherwise useful caption');
});

test('caption priority checks the final wrapped viewport position on a narrow screen', () => {
  const { renderer, operations, state } = make(390, 844);
  renderer.setLevel({ id: 'narrow-caption', width: 1600, height: 900, spawn: state.player });
  renderer.lastState = state; renderer.snapTo(state.player);
  const text = '아래 화물을 오른쪽으로 옮겨 다음 장치를 가동하세요';
  renderer._worldCaption(text, 730, 381);
  assert.ok(operations.some(op => op[0] === 'fillText'), 'the distant anchor is clamped into this small viewport');
  operations.length = 0;
  renderer._worldCaption(text, 730, 381, { pipeState: state });
  assert.equal(operations.some(op => op[0] === 'fillText'), false, 'the wrapped box would cover the entry instruction after clamping');
});

test('short-screen pipe and first-tutorial instructions retain 12 CSS pixel text', () => {
  const { renderer, state, portal } = make(568, 320), labels = [];
  renderer.lastState = state; renderer.touchControls = true;
  renderer._pipeShape = () => {};
  renderer.ctx.fillText = text => labels.push({ text, font: renderer.ctx.font });
  renderer._portal(portal, true);
  renderer.level = { teaching: { portalId: portal.id } };
  renderer.guidanceCue = { id: 'portal' };
  renderer._guidedHints(state, true);
  assert.equal(labels.length, 2);
  for (const label of labels) {
    assert.equal(label.text, '내려가기');
    const worldSize = Number(label.font.match(/([\d.]+)px/)[1]);
    assert.equal(worldSize * 320 / renderer.height, 12, 'canvas downscaling must not reduce the instruction to 5px');
  }
});
