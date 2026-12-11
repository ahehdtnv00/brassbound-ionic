import test from 'node:test';
import assert from 'node:assert/strict';
import { getEscapeShake, getEscapePrelude, sampleEscapeRain, renderEscapeBackdrop, renderEscapeHazards, renderEscapePrelude } from '../game-escape-renderer.js';
import { GameRenderer } from '../game-renderer.js';

const snapshot = () => ({ active: true, elapsed: 7.4, stage: 2, frontX: 310, shake: .8,
  warnings: [{ id: 'loose-gear', kind: 'gear', x: 700, y: 153, groundY: 620, w: 66, h: 66, progress: .7, remaining: .4 }],
  debris: [{ id: 'falling-beam', kind: 'beam', x: 870.5, y: 420.25, w: 116, h: 25, angle: .43, landed: false },
    { id: 'fallen-gear', kind: 'gear', x: 400, y: 588, w: 66, h: 66, angle: 1.2, landed: true }],
  ruptures: [{ x: 210, at: 7 }] });

function make(reducedMotion = false) {
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1, fillStyle: '', createLinearGradient: (...args) => {
    calls.push(['gradient', ...args]); return { addColorStop: (...stops) => calls.push(['stop', ...stops]) };
  } }, { get(target, key) { return key in target ? target[key] : (...args) => calls.push([key, ...args]); } });
  const renderer = { ctx, width: 1280, height: 720, camera: { x: 0, y: 0, zoom: 1 }, reducedMotion,
    _visible: () => true, _object: (...args) => calls.push(['object', ...args]), _chain: (...args) => calls.push(['chain', ...args]) };
  return { renderer, calls };
}

test('real falling body centres, dimensions and rotation remain registered in both motion modes', () => {
  for (const reducedMotion of [false, true]) {
    const { renderer, calls } = make(reducedMotion), state = snapshot(), before = structuredClone(state);
    renderEscapeHazards(renderer, state);
    assert.ok(calls.some(call => JSON.stringify(call) === JSON.stringify(['object', 7, 870.5, 420.25, 116, 25, .43])));
    assert.ok(calls.some(call => JSON.stringify(call) === JSON.stringify(['object', 9, 400, 588, 66, 66, 1.2])));
    assert.deepEqual(state, before, 'presentation cannot move a hazard or alter its warning timer');
  }
});

test('reduced motion retains the actual floor warning and hanging component with no explanatory text', () => {
  const { renderer, calls } = make(true);
  renderEscapeHazards(renderer, snapshot());
  assert.ok(calls.some(call => call[0] === 'fillRect' && call[2] === 616 && call[3] === 66 && call[4] === 2), 'full warning footprint remains at groundY - 4');
  assert.ok(calls.some(call => JSON.stringify(call) === JSON.stringify(['object', 9, 700, 153, 66, 66, 0])));
  assert.equal(calls.some(call => call[0] === 'fillText'), false);
  assert.deepEqual(getEscapeShake(snapshot(), true), { x: 0, y: 0 });
});

test('a held physics snapshot produces identical dust, warning and collapse drawing despite wall-clock changes', () => {
  const { renderer, calls } = make(), state = snapshot();
  const draw = () => { renderEscapeBackdrop(renderer, state); renderEscapeHazards(renderer, state); };
  renderer.clock = 10; draw(); const before = structuredClone(calls);
  calls.length = 0; renderer.clock = 95; draw();
  assert.deepEqual(calls, before);
  assert.deepEqual(getEscapeShake(state), getEscapeShake({ ...state }));
  const shake = getEscapeShake(snapshot());
  assert.ok(Number.isFinite(shake.x) && Number.isFinite(shake.y), 'older snapshots without optional surge keep a finite camera transform');
  const noRumble = getEscapeShake({ active: true, elapsed: 1 });
  assert.ok(Number.isFinite(noRumble.x) && Number.isFinite(noRumble.y), 'both optional rumble fields may be absent');
});

test('the defeated-arena prelude holds its scene while paused and fades completely at the handoff', () => {
  const { renderer, calls } = make(), prelude = { elapsed: 1.4, duration: 2.4 };
  renderEscapePrelude(renderer, prelude); const before = structuredClone(calls);
  calls.length = 0; renderer.clock = 300; renderEscapePrelude(renderer, prelude);
  assert.deepEqual(calls, before);
  assert.equal(getEscapePrelude({ elapsed: 0, duration: 2.4 }).fade, 0);
  assert.equal(getEscapePrelude({ elapsed: 1.9, duration: 2.4 }).fade, 0);
  assert.equal(getEscapePrelude({ elapsed: 2.4, duration: 2.4 }).fade, 1);
  assert.equal(getEscapePrelude(prelude, true).shakeX, 0);
  assert.equal(getEscapePrelude(prelude, true).shakeY, 0);
});

test('ordinary rooms have no escape presentation or residual tremor', () => {
  const { renderer, calls } = make();
  renderEscapeBackdrop(renderer, null); renderEscapeHazards(renderer, null); renderEscapePrelude(renderer, null);
  assert.equal(calls.length, 0);
  assert.deepEqual(getEscapeShake(null), { x: 0, y: 0 });
  assert.equal(getEscapePrelude(null), null);
});

test('escape framing keeps at least a second of forward travel visible on narrow and wide screens', () => {
  for (const [width, height] of [[1280, 720], [568, 320], [390, 844]]) {
    const { renderer: fake } = make();
    const canvas = { width, height, getContext: () => fake.ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width, height }) };
    const renderer = new GameRenderer(canvas);
    renderer.setLevel({ id: 'tower-escape', width: 23680, height: 900, escape: {}, spawn: { x: 130, y: 594 } });
    const player = { x: 6000, y: 597, vx: 400, vy: 0 };
    renderer.snapTo(player);
    const visibleWidth = renderer.width / renderer.camera.zoom;
    assert.ok(renderer.camera.x + visibleWidth - player.x >= 400, `${width}: >1 second of route at 400 px/s`);
    assert.ok(Math.abs((620 - renderer.camera.y) * renderer.camera.zoom - renderer.height * .84) < 1e-8, 'floor stays in the lower frame after portrait zoom');
    if (width >= 568) assert.ok(player.x - 480 >= renderer.camera.x, 'normal rear surge is visible on landscape screens');
    const zoom = renderer.camera.zoom;
    renderer._followDoor({ stage: 'exit', progress: 1, fromX: player.x, floorY: 620, door: { x: player.x - 40, y: 545, id: 'escape-door' } });
    assert.equal(renderer.camera.zoom, zoom, 'door emergence uses the same framing as first playable frame');
  }
});

test('an approaching component is already suspended before the warning, then drawn only once after release', () => {
  const { renderer, calls } = make(true), hanging = { id: 'loose-gear', kind: 'gear', x: 700, y: 153, w: 66, h: 66 };
  renderEscapeHazards(renderer, { active: true, elapsed: 0, hangings: [hanging], warnings: [], debris: [] });
  assert.equal(calls.filter(call => call[0] === 'object' && call[1] === 9).length, 1);
  assert.equal(calls.filter(call => call[0] === 'chain').length, 2);
  calls.length = 0;
  renderEscapeHazards(renderer, { active: true, elapsed: 2, hangings: [], warnings: [], debris: [{ ...hanging, y: 320, angle: .7 }] });
  assert.deepEqual(calls.filter(call => call[0] === 'object'), [['object', 9, 700, 320, 66, 66, .7]]);
});

test('the late collapse has continuous layered rain with capped drawing work and dim scenic silhouettes', () => {
  const early = sampleEscapeRain({ active: true, elapsed: 3, stage: 1, intensity: .3 }, 0, 1280);
  const late = sampleEscapeRain({ active: true, elapsed: 45, stage: 3, intensity: 1 }, 18000, 19280);
  assert.ok(late.structures.length >= 3 && late.shards.length >= 15 && late.rivets.length >= 60);
  assert.ok(late.rivets.length > early.rivets.length);
  assert.ok(late.structures.every(piece => piece.alpha < .3), 'large non-colliding architecture stays in the dim background plane');
  assert.ok(late.shards.every(piece => piece.y < 610 && piece.w < 40 && piece.alpha < .6), 'small scenery particles do not hide the landing edge or resemble full-size danger bodies');
  for (const elapsed of [0, .2, 1.5, 12, 39, 66]) {
    const rain = sampleEscapeRain({ active: true, elapsed, intensity: 1 }, 0, 8000);
    assert.ok(rain.structures.length <= 8 && rain.shards.length <= 30 && rain.rivets.length <= 96, 'wide cameras cannot grow an unbounded particle storm');
  }
});

test('reduced motion holds decorative rain steady while physical impact cues still follow their actual support', () => {
  const state = { active: true, elapsed: 40, stage: 3, intensity: .9 };
  const rain = sampleEscapeRain(state, 12000, 13280, true);
  assert.deepEqual(sampleEscapeRain({ ...state, elapsed: 80 }, 12000, 13280, true), rain);
  assert.ok(rain.rivets.every(piece => piece.tail === 0));
  const { renderer, calls } = make(true);
  renderer._visible = () => true;
  renderEscapeBackdrop(renderer, { ...state, frontX: -500,
    impacts: [{ id: 'upper-platform-hit', x: 700, y: 477, groundY: 500, at: 39.8, strength: .7 }] });
  const sparks = calls.filter(call => call[0] === 'fillRect' && call[1] > 650 && call[1] < 750 && call[2] > 465 && call[2] < 500 && call[3] <= 3);
  assert.ok(sparks.length > 0, 'impact sparks use the elevated support instead of an assumed ground floor');
});

test('raised-catwalk framing follows its authored floor while jump height cannot bob or clip the camera', () => {
  for (const [width, height] of [[1280, 720], [568, 320], [390, 844]]) for (const reducedMotion of [false, true]) {
    const { renderer: fake } = make();
    const canvas = { width, height, getContext: () => fake.ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width, height }) };
    const renderer = new GameRenderer(canvas);
    renderer.setLevel({ id: 'tower-escape', width: 23680, height: 900, escape: {}, spawn: { x: 130, y: 594 } });
    renderer.reducedMotion = reducedMotion;
    let player = { x: 10200, y: 477, vx: 400, vy: 0, grounded: true };
    renderer.lastState = { player, escape: { floorY: 500 } };
    renderer.snapTo(player);
    const heldY = renderer.camera.y;
    for (const rise of [0, 60, 130, 185, 130, 60, 0]) {
      player = { ...player, y: 477 - rise, grounded: rise === 0 };
      renderer.lastState.player = player;
      renderer._follow(player, 1 / 60);
      assert.equal(renderer.camera.y, heldY, 'the view follows the support guide rather than the jumping body');
      assert.ok(Math.abs((500 - renderer.camera.y) * renderer.camera.zoom - renderer.height * .84) < 1e-8);
      assert.ok((player.y - 70 - renderer.camera.y) * renderer.camera.zoom > 64, `${width}: the full sprite head clears the upper HUD at the jump apex`);
    }
    renderer.lastState.escape.floorY = 620;
    player = { ...player, x: 12300, y: 597, grounded: true };
    renderer.lastState.player = player;
    renderer.snapTo(player);
    assert.ok(Math.abs((620 - renderer.camera.y) * renderer.camera.zoom - renderer.height * .84) < 1e-8);
    assert.ok(Math.abs(renderer.camera.y - heldY - 120) < 1e-8, 'returning to the lower walkway restores its authored framing');
  }
});
