// Escape effects observe the fixed-step snapshot. Holding a paused frame cannot
// advance a warning, a falling component, or the rear collapse boundary.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));
const hash = (a, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};
const pixel = value => Math.round(value / 2) * 2;

function dustCloud(ctx, x, y, radiusX, radiusY, opacity) {
  // One stepped silhouette per puff, instead of hundreds of individual scan
  // rows. Dense collapse effects must leave enough frame time for controls.
  const points = [[-1,-.25],[-.8,-.25],[-.8,-.65],[-.42,-.65],[-.42,-1],[.35,-1],[.35,-.72],[.75,-.72],[.75,-.35],[1,-.35],[1,.35],[.75,.35],[.75,.7],[.35,.7],[.35,1],[-.4,1],[-.4,.7],[-.8,.7],[-.8,.3],[-1,.3]];
  ctx.fillStyle = `rgba(117,100,73,${opacity})`;
  ctx.beginPath();
  points.forEach(([dx, dy], i) => ctx[i ? 'lineTo' : 'moveTo'](pixel(x + dx * radiusX), pixel(y + dy * radiusY)));
  ctx.closePath(); ctx.fill();
}

const fraction = n => n - Math.floor(n);
const intensityOf = escape => clamp(escape.intensity ?? (.25 + (clamp(escape.stage || 1, 1, 3) - 1) * .34));

// This is scenery rain, deliberately smaller/dimmer than the full-opacity
// physical components. All samples use the simulation clock and world cells,
// so pausing or crossing a camera boundary cannot respawn or retime a shower.
export function sampleEscapeRain(escape, left, right, reducedMotion = false) {
  if (!escape?.active) return { structures: [], shards: [], rivets: [] };
  const intensity = intensityOf(escape), time = reducedMotion ? 0 : Math.max(0, escape.elapsed || 0);
  const structures = [], shards = [], rivets = [];
  for (let column = Math.floor((left - 240) / 520); column <= Math.ceil((right + 240) / 520); column++) {
    const phase = fraction(time * (.23 + intensity * .07) + hash(column, 31));
    const centre = column * 520 + 260;
    if (centre < left - 260 || centre > right + 260) continue;
    const beam = column % 3 !== 0;
    structures.push({ kind: beam ? 'beam' : 'gear', x: centre + (phase - .5) * (hash(column, 7) - .5) * 170,
      y: -210 + phase * phase * 1140, w: beam ? 250 + hash(column, 2) * 110 : 130 + hash(column, 2) * 54,
      h: beam ? 29 : 130 + hash(column, 2) * 54, angle: (phase - .2) * (column % 2 ? 2.1 : -1.65),
      alpha: .15 + intensity * .11, jointed: beam && column % 2 === 0 });
    if (structures.length >= 8) break;
  }
  for (let column = Math.floor((left - 60) / 240); column <= Math.ceil((right + 60) / 240); column++) {
    const centre = column * 240 + 120;
    const shardCount = reducedMotion ? 1 : 2 + Math.round(intensity * 2);
    for (let i = 0; i < shardCount && shards.length < 30; i++) {
      const phase = fraction(time * (.46 + hash(column, i + 90) * .24) + hash(column, i + 42));
      const x = centre + (hash(column, i + 8) - .5) * 200 + phase * 38;
      if (x < left - 40 || x > right + 40) continue;
      const beam = i % 3 !== 0, size = 12 + hash(column, i + 6) * 12;
      shards.push({ kind: beam ? 'beam' : 'gear', x, y: -80 + phase * phase * 685,
        w: beam ? size * 1.65 : size, h: beam ? 5 : size,
        angle: phase * (i % 2 ? 4.5 : -3.2), alpha: .37 + intensity * .17 });
    }
    const rivetCount = reducedMotion ? 3 : 7 + Math.round(intensity * 8);
    for (let i = 0; i < rivetCount && rivets.length < 96; i++) {
      const phase = fraction(time * (.58 + hash(column, i + 81) * .4) + hash(column, i + 52));
      const x = centre + (hash(column, i + 29) - .5) * 220 + phase * 22;
      if (x < left - 20 || x > right + 20) continue;
      rivets.push({ x, y: -50 + phase * phase * 660, size: i % 4 ? 2 : 3,
        tail: reducedMotion ? 0 : 3 + phase * 7, hot: i % 5 === 0, alpha: .26 + intensity * .28 });
    }
  }
  return { structures, shards, rivets };
}

function drawRain(renderer, escape, left, right) {
  const { ctx } = renderer, rain = sampleEscapeRain(escape, left, right, renderer.reducedMotion);
  for (const piece of rain.structures) {
    ctx.globalAlpha = piece.alpha;
    component(renderer, piece);
    if (piece.jointed) {
      ctx.save(); ctx.translate(piece.x, piece.y); ctx.rotate(piece.angle);
      renderer._object(7, -piece.w * .28, -62, 24, 140, -.15);
      renderer._object(9, piece.w * .22, 0, 56, 56, -piece.angle * 1.8);
      ctx.restore();
    }
  }
  for (const piece of rain.shards) {
    ctx.globalAlpha = piece.alpha;
    component(renderer, piece);
  }
  for (const rivet of rain.rivets) {
    ctx.globalAlpha = rivet.alpha;
    ctx.fillStyle = rivet.hot ? '#c39b61' : '#8f8871';
    ctx.fillRect(pixel(rivet.x), pixel(rivet.y), rivet.size, rivet.size);
    if (rivet.tail > 0) {
      ctx.globalAlpha = rivet.alpha * .35;
      ctx.fillRect(pixel(rivet.x), pixel(rivet.y - rivet.tail), 1, rivet.tail);
    }
  }
  ctx.globalAlpha = 1;
}

function impactPlumes(renderer, escape) {
  const { ctx } = renderer, time = Math.max(0, escape.elapsed || 0);
  const visible = (escape.impacts || []).filter(impact => time >= impact.at && time - impact.at < 1.2 && renderer._visible(impact.x, impact.y, 220, 150)).slice(-6);
  for (const impact of visible) {
    const age = time - impact.at, fade = Math.max(0, 1 - age / 1.2);
    const ground = impact.groundY ?? Math.min(620, impact.y + 24);
    const motion = renderer.reducedMotion ? .28 : age;
    const spread = 12 + Math.min(.8, motion) * 75;
    for (const side of [-1, 1]) {
      dustCloud(ctx, impact.x + side * spread * .5, ground - 10 - motion * 24, 13 + spread * .47, 10 + motion * 20, fade * .24);
    }
    const count = renderer.reducedMotion ? 3 : 8;
    for (let i = 0; i < count; i++) {
      const speed = 40 + hash(i, impact.x) * 110, direction = i % 2 ? 1 : -1;
      const x = impact.x + direction * speed * motion;
      const y = ground - (24 + hash(i, impact.x + 5) * 90) * motion + 130 * motion * motion;
      if (y > ground + 3) continue;
      ctx.globalAlpha = fade * .7;
      ctx.fillStyle = i % 3 ? '#bc9f6e' : '#e3be80';
      ctx.fillRect(pixel(x), pixel(y), 2 + i % 2, 2);
    }
    ctx.globalAlpha = 1;
  }
}

export function getEscapeShake(escape, reducedMotion = false) {
  if (!escape?.active || reducedMotion) return { x: 0, y: 0 };
  const t = Math.max(0, escape.elapsed || 0);
  const strength = Math.min(4.2, .12 + intensityOf(escape) * .24 + clamp(escape.shake || 0) * 2.8 + clamp(escape.surge || 0) * .75);
  return { x: Math.round(Math.sin(t * 43) * strength), y: Math.round(Math.cos(t * 31) * strength * .52) };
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

function ceilingSupports(renderer, escape) {
  const definition = renderer.level?.escape;
  if (!definition?.drops) return;
  if (renderer.escapeSupportSource !== definition) {
    const groups = new Map();
    for (const piece of definition.drops) {
      const id = piece.clusterId || piece.id;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(piece);
    }
    renderer.escapeSupportSource = definition;
    renderer.escapeSupportGroups = [...groups.values()].map(parts => ({ parts,
      left: Math.min(...parts.map(p => p.x - p.w / 2)) - 23,
      right: Math.max(...parts.map(p => p.x + p.w / 2)) + 23,
      mountY: Math.max(42, Math.min(...parts.map(p => p.y - p.h / 2)) - 56) }));
  }
  const held = new Set([...(escape.hangings || []), ...(escape.warnings || [])].map(item => item.id)), { ctx } = renderer;
  for (const group of renderer.escapeSupportGroups) {
    const x = (group.left + group.right) / 2, width = group.right - group.left;
    if (group.right < escape.frontX - 35 || !renderer._visible(x, group.mountY + 90, width + 40, 230)) continue;
    // A cluster belongs to one overhead support, not seven overlapping little
    // shelves. As its pieces drop, the same mount retains their snapped links.
    if (!group.parts[0].clusterId) {
      if (!held.has(group.parts[0].id)) hanger(renderer, group.parts[0], true);
      continue;
    }
    renderer._object(7, x, group.mountY, width, 20);
    for (const piece of group.parts) {
      const hanging = held.has(piece.id), top = piece.y - piece.h / 2;
      const sides = piece.kind === 'beam' ? [-1, 1] : [0];
      for (const side of sides) {
        const chainX = piece.x + side * piece.w * .32;
        renderer._chain({ x: chainX, y: group.mountY + 8 },
          { x: chainX + (hanging ? 0 : side * 6 + 2), y: hanging ? top + 7 : group.mountY + 27 + (piece.partIndex || 0) % 3 * 5 }, true);
        ctx.fillStyle = '#ad9466'; ctx.fillRect(pixel(chainX - 2), group.mountY - 3, 4, 4);
      }
    }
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
  for (let i = 0; i < 11; i++) {
    const y = top + (i + .5) / 11 * (bottom - top);
    const reach = 28 + hash(i, 37) * 66;
    const sway = Math.sin(t * 1.8 + i * 2.1) * 8;
    dustCloud(ctx, edge - reach * .55 - 20 + sway, y, reach * .5, 42 + hash(i, 17) * 23, i % 3 ? .14 : .18);
    ctx.fillStyle = 'rgba(160,124,77,.12)';
    ctx.fillRect(pixel(edge - 12 - hash(i, 12) * 45), pixel(y), 6, 4);
  }
  // Silhouettes rotate only inside the ruin. These are scenery, never a second
  // representation of one of the damaging, explicitly listed debris bodies.
  ctx.save(); ctx.globalAlpha = .36;
  for (let i = 0; i < 5; i++) {
    const phase = fraction(t * .43 + i * .21), x = edge - 65 - i * 46;
    const y = top - 80 + phase * phase * (bottom - top + 160);
    renderer._object(i % 2 ? 7 : 9, x, y, i % 2 ? 240 : 138, i % 2 ? 33 : 138, i * .7 + t * (i % 2 ? .62 : -.78));
  }
  ctx.restore();
}

export function renderEscapeBackdrop(renderer, escape) {
  if (!escape?.active) return;
  const { ctx, camera, width } = renderer;
  const t = Math.max(0, escape.elapsed || 0), quietTime = renderer.reducedMotion ? 0 : t;
  const left = Math.max(0, camera.x - 100), right = camera.x + width / (camera.zoom || 1) + 100;
  ctx.save();
  drawRain(renderer, escape, left, right);
  impactPlumes(renderer, escape);
  // Broken hangers and a small amount of high dust connect the hazards to the
  // tower ceiling. They never cover the floor or the player's landing area.
  for (let column = Math.floor(left / 460); column <= Math.ceil(right / 460); column++) {
    const x = column * 460 + 180, y = 88 + hash(column, 4) * 48;
    const swing = Math.sin(quietTime * 1.7 + column) * .045;
    ctx.globalAlpha = .40;
    renderer._object(7, x, 55, 218, 20, .025 * Math.sin(column));
    renderer._chain({ x: x - 58, y: 58 }, { x: x - 60 + swing * 60, y }, true);
    renderer._chain({ x: x + 72, y: 57 }, { x: x + 74 - swing * 48, y: y + 28 }, true);
    ctx.globalAlpha = .38;
    for (let j = 0; j < 4; j++) {
      const drift = renderer.reducedMotion ? j * 21 : (t * (28 + j * 7) + j * 36 + column * 17) % 180;
      ctx.fillStyle = j % 3 ? '#857857' : '#b19a65';
      ctx.fillRect(pixel(x - 80 + hash(column, j) * 160), pixel(y + drift), j % 2 ? 2 : 4, 2);
    }
  }
  ctx.globalAlpha = 1;
  ceilingSupports(renderer, escape);
  for (const rupture of escape.ruptures || []) {
    const age = Math.max(0, t - rupture.at);
    const ground = rupture.y ?? 620;
    if (age > 1.5 || !renderer._visible(rupture.x, ground, 240, 240)) continue;
    const motion = renderer.reducedMotion ? .45 : age;
    ctx.globalAlpha = .5 * (1 - age / 1.5);
    for (let i = 0; i < (renderer.reducedMotion ? 3 : 9); i++) {
      const vx = (hash(i, rupture.x) - .5) * 130;
      const x = rupture.x + vx * motion, y = ground - 1 + 18 * i / 9 + 160 * motion * motion;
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
  // The floor darkens beneath the loosening part. A short copper glint along
  // its footprint stays readable without turning every fall into a UI box.
  ctx.fillStyle = `rgba(7,13,15,${.28 + progress * .24})`;
  ctx.fillRect(pixel(x - w / 2 - 4), ground - 5, pixel(w + 8), 5);
  ctx.fillStyle = '#cd955b';
  ctx.fillRect(pixel(x - w / 2), ground - 4, pixel(w), 2);
  for (const side of [-1, 1]) {
    const edge = pixel(x + side * w / 2);
    ctx.fillRect(edge - (side > 0 ? 2 : 0), ground - 7, 2, 4);
  }
  const wobble = renderer.reducedMotion ? 0 : Math.sin(elapsed * 25 + x) * .026 * progress;
  if (!warning.clusterId) hanger(renderer, warning);
  component(renderer, warning, wobble);
  const top = Math.max(70, warning.y - (warning.h || 64) / 2);
  ctx.globalAlpha = .45 + progress * .35;
  for (let i = 0; i < (renderer.reducedMotion ? 4 : 9); i++) {
    const fall = renderer.reducedMotion ? i * 20 : (elapsed * (48 + i * 9) + i * 34) % 210;
    ctx.fillStyle = i % 3 ? '#ac9362' : '#dfb779';
    ctx.fillRect(pixel(x - w * .42 + hash(i, x) * w * .84), pixel(top + fall), 2, i % 2 ? 3 : 2);
  }
  if (progress > .3) {
    ctx.globalAlpha = .18 + progress * .15;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#a08b65';
      ctx.fillRect(pixel(x - w * .42 + hash(i, x + 1) * w * .84), ground - 7 - i % 2 * 3, i % 2 ? 3 : 2, 2);
    }
  }
  ctx.restore();
}

export function renderEscapeHazards(renderer, escape) {
  if (!escape?.active) return;
  const { ctx } = renderer, t = Math.max(0, escape.elapsed || 0);
  ctx.save();
  for (const piece of escape.hangings || []) {
    if (!renderer._visible(piece.x, piece.y, piece.w + 100, 260)) continue;
    if (!piece.clusterId) hanger(renderer, piece);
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
