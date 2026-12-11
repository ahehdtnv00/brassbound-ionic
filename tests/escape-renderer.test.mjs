import test from 'node:test';
import assert from 'node:assert/strict';
import { getEscapeShake, getEscapePrelude, renderEscapeBackdrop, renderEscapeHazards, renderEscapePrelude } from '../game-escape-renderer.js';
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
    renderer.setLevel({ id: 'tower-escape', width: 12880, height: 900, escape: {}, spawn: { x: 130, y: 594 } });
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
