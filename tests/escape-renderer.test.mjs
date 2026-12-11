import test from 'node:test';
import assert from 'node:assert/strict';
import { getEscapeCameraTarget, getEscapeShake, getEscapePrelude, sampleEscapeRain, renderEscapeBackdrop, renderEscapeHazards, renderEscapePrelude, renderEscapeComponent, renderEscapeExit } from '../game-escape-renderer.js';
import { GameRenderer } from '../game-renderer.js';
import { createEscapeLevel } from '../game-escape.js';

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
    _visible: () => true, _object: (...args) => calls.push(['object', ...args]), _chain: (...args) => calls.push(['chain', ...args]),
    _bossSprite: (...args) => calls.push(['boss', ...args]), _atlasSprite: (...args) => calls.push(['atlas', ...args]),
    _mechanism: (...args) => calls.push(['mechanism', ...args]), _stone: (...args) => calls.push(['stone', ...args]), _glow: (...args) => calls.push(['glow', ...args]) };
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

function verticalRenderer(width = 1280, height = 720, reducedMotion = false) {
  const { renderer: fake } = make();
  const canvas = { width, height, getContext: () => fake.ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width, height }) };
  const renderer = new GameRenderer(canvas), level = createEscapeLevel();
  renderer.setLevel(level); renderer.reducedMotion = reducedMotion;
  return { renderer, level };
}

test('each broad cave-in reveals the real lower catch before the floor breaks, across screen shapes', () => {
  const level = createEscapeLevel();
  for (const [width, height] of [[1280, 720], [568, 320], [390, 844]]) {
    const { renderer } = verticalRenderer(width, height);
    for (const cave of level.escape.caveIns) {
      const player = { x: cave.triggerX - 40, y: cave.top - 23, vx: 400, vy: 0, grounded: true };
      const escape = { active: true, floorY: cave.top, routePhase: 'run', caveInId: cave.id, caveIns: [{ ...cave, state: 'intact' }],
        cameraBounds: { top: cave.top - 120, bottom: cave.landingY + 70 } };
      const target = getEscapeCameraTarget(escape, level.escape, player, renderer.width, renderer.height);
      assert.ok((player.y - 70 - target.y) * target.zoom >= 60, `${cave.id} ${width}: full character clears the upper frame`);
      assert.ok((cave.landingY + 24 - target.y) * target.zoom < renderer.height - 15, `${cave.id} ${width}: landing is visible before the first break`);
      assert.ok((cave.landingY - target.y) * target.zoom > renderer.height * .55, 'the catch remains below the player in the same continuous room');
    }
  }
});

test('continuous fall and pump travel keep the full rig visible, ease zoom and hold completely when paused', () => {
  for (const [width, height] of [[1280, 720], [568, 320], [390, 844]]) for (const reducedMotion of [false, true]) {
    const { renderer, level } = verticalRenderer(width, height, reducedMotion), cave = level.escape.caveIns[0], pump = level.escape.airColumns[0];
    let player = { x: cave.triggerX - 650, y: cave.top - 23, vx: 400, vy: 0, grounded: true };
    let escape = { active: true, elapsed: 0, routePhase: 'run', floorY: cave.top, caveIns: [{ ...cave, state: 'intact' }], caveInId: cave.id };
    renderer.lastState = { player, escape }; renderer.snapTo(player);
    const advance = next => {
      player = next; renderer.lastState = { player, escape };
      const before = { ...renderer.camera };
      renderer._follow(player, 1 / 60);
      const zoom = renderer.camera.zoom;
      assert.ok(Number.isFinite(renderer.camera.x) && Number.isFinite(renderer.camera.y) && Number.isFinite(zoom));
      assert.ok((player.y - 70 - renderer.camera.y) * zoom >= 60, `${width}: no clipped head on vertical motion`);
      assert.ok((player.y + 24 - renderer.camera.y) * zoom <= renderer.height - 60, `${width}: landing boots remain visible`);
      assert.ok(Math.abs(zoom - before.zoom) < .035, 'zoom recovers through interpolation rather than cutting to a floor guide');
      assert.ok(Math.abs((renderer.camera.y - before.y) * zoom) < 55, 'no one-frame vertical camera cut');
      const held = { ...renderer.camera };
      renderer._follow(player, 0); renderer._follow(player, 0);
      assert.deepEqual(renderer.camera, held, 'paused follow cannot coast toward a target');
    };
    for (let i = 0; i < 110; i++) advance({ ...player, x: player.x + 400 / 60 });
    escape = { ...escape, routePhase: 'fall', caveIns: [{ ...cave, state: 'open', elapsed: 1.2 }], cameraBounds: { top: cave.top - 120, bottom: cave.landingY + 70 } };
    for (let i = 1; i <= 78; i++) {
      const t = i / 78, y = cave.top - 23 + (cave.landingY - cave.top) * t * t;
      advance({ ...player, x: player.x + 400 / 60, y, vy: 930 * t, grounded: false });
    }
    player = { x: pump.x - 200, y: pump.bottom - 23, vx: 100, vy: 0, grounded: true };
    escape = { active: true, elapsed: 20, routePhase: 'air', floorY: pump.bottom, airColumnId: pump.id, airColumns: [{ ...pump, active: true, pressure: 1 }] };
    renderer.lastState = { player, escape }; renderer.snapTo(player);
    for (let i = 1; i <= 100; i++) {
      const t = i / 100;
      advance({ ...player, x: pump.x - 200 + t * 350, y: pump.bottom - 23 - (pump.bottom - pump.top + 60) * t, vy: -850, grounded: false });
    }
  }
});

test('floorless crossing frames the active cable, its next anchor and the far landing direction', () => {
  const { renderer, level } = verticalRenderer(390, 844, true);
  for (const crossing of level.escape.grappleCrossings) {
    const player = { x: crossing.from + Math.min(1150, (crossing.to - crossing.from) * .45), y: crossing.top + 150, vx: 320, vy: 140, grounded: false };
    const escape = { active: true, routePhase: 'grapple', floorY: crossing.top, cameraTarget: { x: player.x + 70, y: player.y } };
    const target = getEscapeCameraTarget(escape, level.escape, player, renderer.width, renderer.height);
    const ring = level.anchors.find(anchor => crossing.anchorIds.includes(anchor.id) && anchor.x > player.x);
    assert.ok((ring.y - 35 - target.y) * target.zoom > 55);
    assert.ok((player.y + 24 - target.y) * target.zoom < renderer.height - 60);
    assert.ok(ring.x > target.x && ring.x < target.x + renderer.width / target.zoom, 'next reachable ring stays in frame at either elevation');
  }
});

test('seven physical component silhouettes retain their assigned dimensions and lower-room rain stays in that room', () => {
  const { renderer, calls } = make(true);
  for (const [i, kind] of ['gear', 'beam', 'slab', 'pipe', 'piston', 'clockHand', 'counterweight'].entries()) {
    const piece = { id: `piece-${i}`, kind, x: 100 + i * 120, y: 1400.25, w: 46, h: 90, angle: .3 };
    renderEscapeComponent(renderer, piece);
  }
  assert.ok(calls.some(call => call[0] === 'object' && call[1] === 9 && call[3] === 1400.25));
  assert.ok(calls.some(call => call[0] === 'object' && call[1] === 7 && call[3] === 1400.25));
  assert.ok(calls.some(call => call[0] === 'stone' && call[1].w === 46 && call[1].h === 90));
  for (const index of [3, 4, 5]) assert.ok(calls.some(call => call[0] === 'boss' && call[1] === index && call[4] === 46 && call[5] === 90 && call[6] === .3));
  assert.ok(calls.some(call => call[0] === 'atlas' && call[1] === 'heart' && call[2] === 5 && call[5] === 46 && call[6] === 90 && call[7] === .3));
  const rain = sampleEscapeRain({ active: true, elapsed: 22, intensity: .8, floorY: 1820 }, 5000, 6280);
  assert.ok(rain.rivets.length > 20 && rain.rivets.every(item => item.y >= 1150 && item.y < 1820), 'lower room has its own bounded shower rather than rain stranded over the upper floor');
});

test('air pressure, cave dust and exterior masonry are deterministic and preserve a clear upward column in reduced motion', () => {
  const { renderer, calls } = make(true), level = createEscapeLevel(); renderer.level = level;
  const pump = level.escape.airColumns[0];
  const state = { active: true, elapsed: 25.3, stage: 1, floorY: pump.bottom, frontX: -500,
    airColumns: [{ ...pump, active: true, pressure: 1, phase: 'burst' }],
    caveIns: [{ ...level.escape.caveIns[0], state: 'open', elapsed: 1.25, progress: 1 }], hangings: [], warnings: [], debris: [] };
  const draw = () => { renderEscapeHazards(renderer, state); renderEscapeExit(renderer, { escape: state }); };
  renderer.clock = 1; draw(); const before = structuredClone(calls);
  calls.length = 0; renderer.clock = 500; draw(); assert.deepEqual(calls, before);
  assert.ok(calls.some(call => call[0] === 'fillRect' && call[1] === pump.x - pump.w / 2 && call[2] === pump.top && call[3] === pump.w && call[4] === pump.bottom - pump.top), 'the pale flow footprint is exactly the physical force column');
  assert.equal(calls.some(call => call[0] === 'fillText'), false);
  assert.equal(calls.some(call => call[0] === 'object' && call[1] === 5), false, 'exterior has a torn opening rather than a service-door panel');
});

test('fast fall and pressure launch have distinct body reactions without displacing a cable grip or grounded soles', () => {
  const { renderer } = verticalRenderer();
  const player = { x: 6500, y: 1100, vx: 120, vy: 950, w: 36, h: 50, facing: 1, grounded: false };
  renderer.lastState = { player, escape: { active: true, elapsed: 23, routePhase: 'fall' } };
  const falling = renderer._playerJointPose(player, null, null);
  renderer.lastState.escape.routePhase = 'air';
  const rising = renderer._playerJointPose({ ...player, vy: -950 }, null, null);
  assert.ok(falling.scarfAngle < -.9 && rising.scarfAngle > .9, 'scarf reacts opposite the physical vertical travel');
  assert.ok(falling.arms[0].end.y < rising.arms[0].end.y - 10, 'the falling repairer spreads a bracing arm while launch arms trail');
  for (const pose of [falling, rising]) for (const limb of [...pose.arms, ...pose.legs]) {
    assert.ok(Math.hypot(limb.joint.x - limb.start.x, limb.joint.y - limb.start.y) < 16.001);
    assert.ok(Math.hypot(limb.end.x - limb.joint.x, limb.end.y - limb.joint.y) < 15.001, 'painted limbs do not stretch under the special pose');
  }
  const rope = { a: { x: player.x + 12, y: player.y - 48 }, b: { x: player.x + 200, y: 315 }, facing: 1 };
  const swinging = renderer._playerJointPose(player, rope, null);
  renderer.lastState.escape = null;
  const ordinarySwing = renderer._playerJointPose(player, rope, null);
  assert.deepEqual(swinging.arms, ordinarySwing.arms);
  assert.deepEqual(swinging.launcher, ordinarySwing.launcher, 'the cable still starts at the same physical muzzle');
  const grounded = { ...player, grounded: true, vy: 0 };
  const stance = renderer._playerJointPose(grounded, null, null);
  renderer.lastState.escape = { active: true, elapsed: 24, routePhase: 'run' };
  assert.deepEqual(renderer._playerJointPose(grounded, null, null).feet, stance.feet, 'escape presentation leaves ground contact unchanged');
});

test('the lower cable cut has no floating floor shadow despite belonging to a wider catch-room surface', () => {
  const { renderer, calls } = make(true), level = createEscapeLevel(); renderer.level = level;
  const crossing = level.escape.grappleCrossings[0], x = (crossing.from + crossing.to) / 2;
  assert.ok(level.escape.surfaces.some(surface => x > surface.from && x < surface.to && surface.top === crossing.top));
  renderEscapeHazards(renderer, { active: true, elapsed: 1, warnings: [{ id: 'void-beam', kind: 'beam', x, y: crossing.top - 500,
    groundY: crossing.top, w: 132, h: 24, progress: .75 }], debris: [] });
  assert.equal(calls.some(call => call[0] === 'fillRect' && call[2] === crossing.top - 4 && call[3] === 132), false);
  assert.ok(calls.some(call => call[0] === 'object' && call[1] === 7 && call[2] === x && call[3] === crossing.top - 500), 'loosening component remains visible over the void');
});
