// Escape effects observe the fixed-step snapshot. Holding a paused frame cannot
// advance a warning, a falling component, or the rear collapse boundary.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));
const hash = (a, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};
const pixel = value => Math.round(value / 2) * 2;

function dustCloud(ctx, x, y, radiusX, radiusY, opacity) {
  // A stepped silhouette keeps the dust at the same pixel scale as the
  // scenery; overlapping thin bands avoid large opaque rectangle tiles.
  for (let dy = -radiusY; dy < radiusY; dy += 4) {
    const profile = Math.sqrt(Math.max(0, 1 - (dy / radiusY) ** 2));
    const half = pixel(radiusX * profile), alpha = opacity * (.32 + profile * .68);
    ctx.fillStyle = `rgba(117,100,73,${alpha})`;
    ctx.fillRect(pixel(x - half), pixel(y + dy), half * 2, 4);
  }
}

export function getEscapeShake(escape, reducedMotion = false) {
  if (!escape?.active || reducedMotion) return { x: 0, y: 0 };
  const t = Math.max(0, escape.elapsed || 0), strength = clamp(escape.shake) * 3.2;
  return { x: Math.sin(t * 43) * strength, y: Math.cos(t * 31) * strength * .52 };
}

function component(renderer, piece, angle = piece.angle || 0) {
  renderer._object(piece.kind === 'beam' ? 7 : 9, piece.x, piece.y, piece.w, piece.h, angle);
}

function hanger(renderer, piece, snapped = false) {
  const { ctx } = renderer, top = piece.y - piece.h / 2, mountY = Math.max(42, top - 58);
  renderer._object(7, piece.x, mountY, piece.w + 58, 16);
  const spread = piece.kind === 'beam' ? piece.w * .35 : piece.w * .25;
  for (const side of [-1, 1]) {
    const x = piece.x + side * spread;
    renderer._chain({ x, y: mountY + 6 }, { x: x + (snapped ? side * 5 : 0), y: snapped ? mountY + 22 : top + 8 }, true);
    ctx.fillStyle = '#b3a071'; ctx.fillRect(pixel(x - 2), pixel(mountY - 3), 4, 4);
    ctx.fillStyle = '#13232a'; ctx.fillRect(pixel(x), pixel(mountY - 1), 2, 2);
  }
}

// The dense dust occupies the space already lost to the collapse. Its feathered
// edge stays behind the physical front, leaving the safe approach unobscured.
function collapseFront(renderer, escape) {
  const { ctx, camera, height, width } = renderer;
  const left = camera.x - 20, right = camera.x + width / (camera.zoom || 1) + 20;
  const front = Number.isFinite(escape.frontX) ? escape.frontX : -400;
  if (front < left - 100 || front > right + 800) return;
  const top = camera.y - 30, bottom = camera.y + height / (camera.zoom || 1) + 40;
  const edge = Math.min(front, right), depth = Math.min(320, Math.max(1, edge - left));
  if (edge <= left) return;
  const shade = ctx.createLinearGradient(edge - depth, 0, edge, 0);
  shade.addColorStop(0, 'rgba(12,18,19,.94)');
  shade.addColorStop(.72, 'rgba(29,31,28,.85)');
  shade.addColorStop(1, 'rgba(89,75,52,.08)');
  ctx.fillStyle = '#0c1417';
  if (edge - depth > left) ctx.fillRect(left, top, edge - depth - left, bottom - top);
  ctx.fillStyle = shade; ctx.fillRect(edge - depth, top, depth, bottom - top);
  const t = renderer.reducedMotion ? 0 : escape.elapsed || 0;
  for (let i = 0; i < 19; i++) {
    const y = top + (i + .5) / 19 * (bottom - top);
    const reach = 22 + hash(i, 37) * 58;
    const sway = Math.sin(t * 1.8 + i * 2.1) * 8;
    dustCloud(ctx, edge - reach * .55 - 20 + sway, y, reach * .5, 28 + hash(i, 17) * 17, i % 3 ? .12 : .17);
    ctx.fillStyle = 'rgba(160,124,77,.12)';
    ctx.fillRect(pixel(edge - 12 - hash(i, 12) * 45), pixel(y), 6, 4);
  }
  // Silhouettes rotate only inside the ruin. These are scenery, never a second
  // representation of one of the damaging, explicitly listed debris bodies.
  ctx.save(); ctx.globalAlpha = .24;
  for (let i = 0; i < 4; i++) {
    const x = edge - 100 - i * 76, y = top + 105 + hash(i, 73) * 420;
    renderer._object(i % 2 ? 7 : 9, x, y, i % 2 ? 130 : 92, i % 2 ? 23 : 92, i * .7 + t * (i % 2 ? .12 : -.18));
  }
  ctx.restore();
}

export function renderEscapeBackdrop(renderer, escape) {
  if (!escape?.active) return;
  const { ctx, camera, width } = renderer;
  const t = Math.max(0, escape.elapsed || 0), quietTime = renderer.reducedMotion ? 0 : t;
  const left = Math.max(0, camera.x - 100), right = camera.x + width / (camera.zoom || 1) + 100;
  ctx.save();
  // Broken hangers and a small amount of high dust connect the hazards to the
  // tower ceiling. They never cover the floor or the player's landing area.
  for (let column = Math.floor(left / 460); column <= Math.ceil(right / 460); column++) {
    const x = column * 460 + 180, y = 88 + hash(column, 4) * 48;
    const swing = Math.sin(quietTime * 1.7 + column) * .045;
    ctx.globalAlpha = .40;
    renderer._object(7, x, 55, 218, 20, .025 * Math.sin(column));
    renderer._chain({ x: x - 58, y: 58 }, { x: x - 60 + swing * 60, y }, true);
    renderer._chain({ x: x + 72, y: 57 }, { x: x + 74 - swing * 48, y: y + 28 }, true);
    ctx.globalAlpha = .3;
    for (let j = 0; j < 6; j++) {
      const drift = renderer.reducedMotion ? j * 21 : (t * (28 + j * 7) + j * 36 + column * 17) % 180;
      ctx.fillStyle = j % 3 ? '#857857' : '#b19a65';
      ctx.fillRect(pixel(x - 80 + hash(column, j) * 160), pixel(y + drift), j % 2 ? 2 : 4, 2);
    }
  }
  ctx.globalAlpha = 1;
  const held = new Set([...(escape.hangings || []), ...(escape.warnings || [])].map(item => item.id));
  for (const support of renderer.level?.escape?.drops || []) {
    if (held.has(support.id) || support.x < escape.frontX - 35 || !renderer._visible(support.x, support.y, support.w + 100, 260)) continue;
    hanger(renderer, support, true);
  }
  for (const rupture of escape.ruptures || []) {
    const age = Math.max(0, t - rupture.at);
    if (age > 1.5 || !renderer._visible(rupture.x, 620, 240, 240)) continue;
    const motion = renderer.reducedMotion ? .45 : age;
    ctx.globalAlpha = .5 * (1 - age / 1.5);
    for (let i = 0; i < (renderer.reducedMotion ? 3 : 9); i++) {
      const vx = (hash(i, rupture.x) - .5) * 130;
      const x = rupture.x + vx * motion, y = 619 + 18 * i / 9 + 160 * motion * motion;
      ctx.fillStyle = i % 2 ? '#8c7851' : '#384440';
      ctx.fillRect(pixel(x), pixel(y), i % 3 ? 4 : 8, i % 2 ? 4 : 6);
    }
  }
  ctx.globalAlpha = 1;
  collapseFront(renderer, escape);
  const exit = renderer.level?.exit;
  if (exit && renderer._visible(exit.x, exit.y, 450, 600)) {
    renderer._glow(exit.x + 16, exit.y - 42, 210, 'rgba(222,182,114,.13)');
    ctx.fillStyle = 'rgba(225,188,127,.08)';
    ctx.beginPath(); ctx.moveTo(exit.x + 37, exit.y - exit.h / 2 + 18);
    ctx.lineTo(exit.x + 37, exit.y + exit.h / 2);
    ctx.lineTo(exit.x - 194, exit.y + exit.h / 2);
    ctx.lineTo(exit.x - 40, exit.y - 9); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function dropWarning(renderer, warning, elapsed) {
  const { ctx } = renderer;
  const progress = clamp(warning.progress), ground = warning.groundY ?? 620;
  const x = warning.x, w = warning.w || 64;
  if (!renderer._visible(x, ground - 250, w + 100, 600)) return;
  ctx.save();
  // A material shadow and two small copper brackets describe the actual
  // footprint. They remain fully present with camera motion disabled.
  ctx.fillStyle = `rgba(7,13,15,${.28 + progress * .24})`;
  ctx.fillRect(pixel(x - w / 2 - 4), ground - 5, pixel(w + 8), 5);
  ctx.fillStyle = '#cd955b';
  ctx.fillRect(pixel(x - w / 2), ground - 4, pixel(w), 2);
  for (const side of [-1, 1]) {
    const edge = pixel(x + side * w / 2);
    ctx.fillRect(edge - (side > 0 ? 2 : 0), ground - 12, 2, 9);
    ctx.fillRect(edge - (side > 0 ? 6 : 0), ground - 12, 6, 2);
  }
  const wobble = renderer.reducedMotion ? 0 : Math.sin(elapsed * 25 + x) * .026 * progress;
  hanger(renderer, warning);
  component(renderer, warning, wobble);
  const top = Math.max(70, warning.y - (warning.h || 64) / 2);
  ctx.globalAlpha = .45 + progress * .35;
  for (let i = 0; i < 6; i++) {
    const fall = renderer.reducedMotion ? i * 20 : (elapsed * (48 + i * 9) + i * 34) % 210;
    ctx.fillStyle = i % 3 ? '#ac9362' : '#dfb779';
    ctx.fillRect(pixel(x - w * .42 + hash(i, x) * w * .84), pixel(top + fall), 2, i % 2 ? 3 : 2);
  }
  ctx.restore();
}

export function renderEscapeHazards(renderer, escape) {
  if (!escape?.active) return;
  const { ctx } = renderer, t = Math.max(0, escape.elapsed || 0);
  ctx.save();
  for (const piece of escape.hangings || []) {
    if (!renderer._visible(piece.x, piece.y, piece.w + 100, 260)) continue;
    hanger(renderer, piece);
    component(renderer, piece);
  }
  for (const warning of escape.warnings || []) dropWarning(renderer, warning, t);
  for (const piece of escape.debris || []) {
    if (!renderer._visible(piece.x, piece.y, Math.max(piece.w, piece.h) + 10, Math.max(piece.w, piece.h) + 10)) continue;
    // Do not freeze physical rotation under reduced motion: the visible edge
    // must continue to match the live collider in every presentation mode.
    ctx.globalAlpha = piece.landed ? clamp(piece.life ?? 1) : 1;
    component(renderer, piece);
    if (!piece.landed && !renderer.reducedMotion) {
      ctx.fillStyle = 'rgba(189,167,116,.22)';
      for (const side of [-1, 1]) ctx.fillRect(pixel(piece.x + side * piece.w * .3), pixel(piece.y - piece.h * .5 - 20), 2, 14);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

export function getEscapePrelude(prelude, reducedMotion = false) {
  if (!prelude) return null;
  const duration = Math.max(.5, prelude.duration || 2.4), elapsed = clamp(prelude.elapsed, 0, duration);
  const aftershock = Math.max(0, 1 - elapsed / .7) + Math.max(0, 1 - Math.abs(elapsed - 1.25) / .35) * .65;
  return { elapsed, duration, fade: clamp((elapsed - duration + .35) / .35),
    shakeX: reducedMotion ? 0 : Math.sin(elapsed * 57) * aftershock * 4.2,
    shakeY: reducedMotion ? 0 : Math.cos(elapsed * 41) * aftershock * 2 };
}

// The defeated arena remains on camera while its ceiling gives way. The short
// sealed-door handoff that follows belongs to the controller, not this drawing.
export function renderEscapePrelude(renderer, prelude) {
  const frame = getEscapePrelude(prelude, renderer.reducedMotion);
  if (!frame) return;
  const { ctx, camera, width } = renderer, t = frame.elapsed;
  const visible = width / (camera.zoom || 1), top = camera.y;
  ctx.save();
  for (let i = 0; i < 5; i++) {
    const delay = i * .19, age = Math.max(0, t - delay);
    const x = camera.x + visible * (.08 + i * .21), originY = top + 28 + i % 2 * 36;
    const y = originY + (renderer.reducedMotion ? Math.min(360, age * age * 160) : age * age * 160);
    const beam = i % 2 === 0, piece = { x, y, w: beam ? 124 : 72, h: beam ? 21 : 72, kind: beam ? 'beam' : 'gear' };
    if (age === 0) renderer._chain({ x, y: top - 10 }, { x, y: originY - 10 }, true);
    component(renderer, piece, renderer.reducedMotion ? i * .2 : i * .2 + age * (i % 2 ? 1.1 : -.45));
    ctx.globalAlpha = clamp(.55 - age * .14, 0, .55);
    for (let j = 0; j < 8; j++) {
      const drift = renderer.reducedMotion ? j * 12 : age * (55 + j * 10);
      ctx.fillStyle = j % 2 ? '#b09a6c' : '#5d6557';
      ctx.fillRect(pixel(x + (hash(i, j) - .5) * 90), pixel(originY + drift), j % 3 ? 2 : 4, 3);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
