// Escape effects observe the fixed-step snapshot. Holding a paused frame cannot
// advance a warning, a falling component, or the rear collapse boundary.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));
const hash = (a, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};
const pixel = value => Math.round(value / 2) * 2;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };

// Ordinary steps retain a steady floor line. Cave-ins keep that framing until
// the actor actually falls; a hidden catch floor cannot pull the view down.
// The camera controller eases toward this guide, following physical travel.
export function getEscapeCameraTarget(escape, definition, player, width, height) {
  const baseZoom = Math.min(1, width / 780), floor = escape?.floorY ?? 620;
  const phase = escape?.routePhase || 'run';
  const caves = escape?.caveIns || definition?.caveIns || [];
  const cave = caves.find(item => item.id === escape?.caveInId)
    || caves.find(item => !item.landed && player.x > item.triggerX - 650 && player.x < item.to + 100
      && player.y < item.landingY - 60);
  const columns = escape?.airColumns || definition?.airColumns || [];
  const column = columns.find(item => item.id === escape?.airColumnId)
    || columns.find(item => Math.abs(player.x - item.x) < item.w * .7
      && player.y > item.top - 90 && player.y < item.bottom + 30);
  const guide = escape?.cameraTarget || player;
  let zoom = baseZoom, focusY = floor - height * .34 / zoom;
  let focusX = (Number.isFinite(guide.x) ? guide.x : player.x) + (player.vx || 0) * .04 + width / zoom * .02;
  // A completed fall stays completed when the repairer jumps over lower-room
  // rubble. The grounded guard also covers the first landing snapshot before
  // the next fixed step records the cave's landed flag.
  const caveLanded = cave && (cave.landed || (player.grounded && player.y > cave.top + 55));
  const caveFraming = cave && !caveLanded && phase !== 'air' && phase !== 'grapple';
  const caveFalling = caveFraming && ['collapsing', 'open'].includes(cave.state)
    && !player.grounded && player.y > cave.top - 23;
  if (caveFraming) {
    // The overlapping lower support already exists in the physical world.
    // Ignore its floor guide until the player reaches it: following the actual
    // soles keeps the old view through warnings and jumps, then tracks the drop
    // continuously with the same scale and no pre-emptive landing reveal.
    const travelledFloor = caveFalling ? clamp(player.y + 23, cave.top, cave.landingY) : cave.top;
    focusY = travelledFloor - height * .34 / zoom;
  }
  if (phase === 'air' || column && column.active && !player.grounded && player.vy < -250) {
    zoom = Math.min(baseZoom, Math.max(baseZoom * .66, height / 1040));
    const ahead = clamp((player.vy || 0) * .16, -260, 120);
    focusY = player.y + ahead - height * .14 / zoom;
    if (column && player.y < column.landingY + 360) {
      const settle = smooth((column.landingY + 360 - player.y) / 420);
      focusX = mix(focusX, (player.x + column.landingX) / 2 + width / zoom * .06, settle * .45);
    }
  } else if (phase === 'fall' && !cave) {
    focusY = player.y + clamp((player.vy || 0) * .15, 0, 230) + height * .10 / zoom;
  } else if (phase === 'grapple') {
    const crossing = (definition?.grappleCrossings || []).find(item => player.x >= item.from - 80 && player.x <= item.to + 160) || definition?.finalCrossing;
    const crossingFloor = crossing?.top ?? 620, anchors = crossing?.anchorY ?? crossingFloor - 305;
    const top = Math.min(anchors - 110, player.y - 105), bottom = Math.max(crossingFloor + 110, player.y + 150);
    zoom = Math.min(baseZoom, height * .83 / (bottom - top));
    focusY = (top + bottom) / 2;
  }
  // Horizontal lead belongs to the fixed simulation guide, not to decorative
  // camera shake. Bound it so a pump never pulls the actor off a narrow view.
  const halfWidth = width / zoom / 2;
  focusX = clamp(focusX, player.x - halfWidth * .36, player.x + halfWidth * .38);
  return { x: focusX - halfWidth, y: focusY - height / zoom / 2, zoom,
    vertical: caveFalling || (phase === 'fall' && !cave) || phase === 'air' || phase === 'grapple' };
}

function rainBand(escape, x) {
  const surfaces = escape.surfaces || [];
  const floor = surfaces.filter(item => x >= item.from && x <= item.to)
    .sort((a, b) => Math.abs(a.top - (escape.floorY ?? 620)) - Math.abs(b.top - (escape.floorY ?? 620)))[0]?.top
    ?? escape.floorY ?? 620;
  return { top: floor - 670, bottom: floor - 10 };
}

function dustCloud(ctx, x, y, radiusX, radiusY, opacity, color = '117,100,73') {
  // One stepped silhouette per puff, instead of hundreds of individual scan
  // rows. Dense collapse effects must leave enough frame time for controls.
  const points = [[-1,-.25],[-.8,-.25],[-.8,-.65],[-.42,-.65],[-.42,-1],[.35,-1],[.35,-.72],[.75,-.72],[.75,-.35],[1,-.35],[1,.35],[.75,.35],[.75,.7],[.35,.7],[.35,1],[-.4,1],[-.4,.7],[-.8,.7],[-.8,.3],[-1,.3]];
  ctx.fillStyle = `rgba(${color},${opacity})`;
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
    const band = rainBand(escape, centre);
    if (centre < left - 260 || centre > right + 260) continue;
    const beam = column % 3 !== 0, kind = beam ? column % 4 ? 'beam' : 'clockHand' : column % 2 ? 'counterweight' : 'gear';
    structures.push({ kind, x: centre + (phase - .5) * (hash(column, 7) - .5) * 170,
      y: band.top - 160 + phase * phase * 1140, w: beam ? 250 + hash(column, 2) * 110 : 130 + hash(column, 2) * 54,
      h: beam ? 29 : 130 + hash(column, 2) * 54, angle: (phase - .2) * (column % 2 ? 2.1 : -1.65),
      alpha: .15 + intensity * .11, jointed: beam && column % 2 === 0 });
    if (structures.length >= 8) break;
  }
  for (let column = Math.floor((left - 60) / 240); column <= Math.ceil((right + 60) / 240); column++) {
    const centre = column * 240 + 120;
    const band = rainBand(escape, centre);
    const shardCount = reducedMotion ? 1 : 2 + Math.round(intensity * 2);
    for (let i = 0; i < shardCount && shards.length < 30; i++) {
      const phase = fraction(time * (.46 + hash(column, i + 90) * .24) + hash(column, i + 42));
      const x = centre + (hash(column, i + 8) - .5) * 200 + phase * 38;
      if (x < left - 40 || x > right + 40) continue;
      const beam = i % 3 !== 0, size = 12 + hash(column, i + 6) * 12;
      shards.push({ kind: beam ? i % 2 ? 'pipe' : 'beam' : 'gear', x, y: band.top - 30 + phase * phase * 685,
        w: beam ? size * 1.65 : size, h: beam ? 5 : size,
        angle: phase * (i % 2 ? 4.5 : -3.2), alpha: .37 + intensity * .17 });
    }
    const rivetCount = reducedMotion ? 3 : 7 + Math.round(intensity * 8);
    for (let i = 0; i < rivetCount && rivets.length < 96; i++) {
      const phase = fraction(time * (.58 + hash(column, i + 81) * .4) + hash(column, i + 52));
      const x = centre + (hash(column, i + 29) - .5) * 220 + phase * 22;
      if (x < left - 20 || x > right + 20) continue;
      rivets.push({ x, y: band.top + phase * phase * 660, size: i % 4 ? 2 : 3,
        tail: reducedMotion ? 0 : 3 + phase * 7, hot: i % 5 === 0, alpha: .26 + intensity * .28 });
    }
  }
  return { structures, shards, rivets };
}

function drawRain(renderer, escape, left, right) {
  const { ctx } = renderer, rain = sampleEscapeRain({ ...escape, surfaces: renderer.level?.escape?.surfaces }, left, right, renderer.reducedMotion);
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

export function renderEscapeComponent(renderer, piece, angle = piece.angle || 0) {
  // Every physical component uses exactly its snapshot centre, dimensions and
  // angle. Atlas selection changes its silhouette, never its collision cue.
  const { x, y, w, h, kind } = piece;
  if (kind === 'slab' && renderer._stone) {
    renderer.ctx.save(); renderer.ctx.translate(x, y); renderer.ctx.rotate(angle);
    renderer._stone({ id: piece.id || 'escape-chip-0', x: 0, y: 0, w, h, collapseFloor: true });
    renderer.ctx.restore();
  } else if (kind === 'pipe' && renderer._bossSprite) {
    renderer._bossSprite(4, x, y, w, h, angle);
  } else if (kind === 'piston' && renderer._bossSprite) {
    // The narrow upper coupling is outside the striking head's rectangle in
    // the source. Use the same crop as the physical boss piston renderer.
    const image = renderer.assets?.boss, frame = renderer.assets?.bossMeta?.cellFrames?.[3];
    if (image && frame) {
      const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
      const coupling = Math.round(bh * .26), ctx = renderer.ctx;
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      ctx.drawImage(image, sx + bx, sy + by + coupling, bw, bh - coupling, -w / 2, -h / 2, w, h); ctx.restore();
    } else renderer._bossSprite(3, x, y, w, h, angle);
  } else if (kind === 'clockHand' && renderer._atlasSprite) {
    if (w > h) renderer._atlasSprite('heart', 5, x, y, h, w, angle - Math.PI / 2);
    else renderer._atlasSprite('heart', 5, x, y, w, h, angle);
  } else if (kind === 'counterweight' && renderer._bossSprite) {
    renderer._bossSprite(5, x, y, w, h, angle);
  } else renderer._object(kind === 'beam' || kind === 'pipe' || kind === 'clockHand' ? 7 : 9, x, y, w, h, angle);
}
const component = renderEscapeComponent;

function hanger(renderer, piece, snapped = false) {
  const { ctx } = renderer, top = piece.y - piece.h / 2, mountY = top - 58;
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
      mountY: Math.min(...parts.map(p => p.y - p.h / 2)) - 56 }));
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

function roomArchitecture(renderer, escape) {
  const { ctx } = renderer, definition = renderer.level?.escape;
  if (!definition?.surfaces) return;
  const time = renderer.reducedMotion ? 0 : escape.elapsed || 0;
  // Broad machinery bays replace the repeating upper-gallery composition in
  // the lower rooms. Their desaturated planes sit behind every real platform.
  for (const [index, surface] of definition.surfaces.entries()) {
    const centre = (surface.from + surface.to) / 2, span = surface.to - surface.from;
    if (surface.top < 700 || !renderer._visible(centre, surface.top - 240, span + 100, 650)) continue;
    ctx.save();
    const shade = ctx.createLinearGradient(0, surface.top - 570, 0, surface.top + 70);
    shade.addColorStop(0, 'rgba(5,16,22,0)');
    shade.addColorStop(.35, index % 2 ? 'rgba(23,45,43,.45)' : 'rgba(45,39,27,.36)');
    shade.addColorStop(1, 'rgba(5,14,19,.7)');
    ctx.fillStyle = shade; ctx.fillRect(surface.from - 90, surface.top - 570, span + 180, 640);
    const first = Math.floor(surface.from / 640), last = Math.ceil(surface.to / 640);
    for (let bay = first; bay <= last; bay++) {
      const x = bay * 640 + 180;
      if (!renderer._visible(x, surface.top - 250, 650, 620)) continue;
      ctx.globalAlpha = .24;
      renderer._bossSprite?.(4, x - 255, surface.top - 260, 50, 570);
      renderer._object(7, x, surface.top - 470, 545, 25, 0);
      ctx.globalAlpha = .19;
      if ((index + bay) % 3 === 0) {
        renderer._bossSprite?.(6, x + 30, surface.top - 230, 390, 390, -.2 - time * .025);
        renderer._bossSprite?.(4, x + 29, surface.top - 230, 28, 350, .8);
      } else if ((index + bay) % 3 === 1) {
        renderer._bossSprite?.(4, x - 60, surface.top - 195, 66, 350);
        renderer._bossSprite?.(4, x + 100, surface.top - 280, 52, 500);
        renderer._object(9, x - 60, surface.top - 350, 110, 110, time * .03);
      } else {
        renderer._bossSprite?.(0, x + 45, surface.top - 225, 370, 395);
        renderer._object(9, x - 155, surface.top - 175, 160, 160, -.3);
      }
    }
    ctx.globalAlpha = .8;
    const lampX = surface.from + 110;
    if (renderer._visible(lampX, surface.top - 195, 100, 220)) {
      renderer._object(7, lampX - 7, surface.top - 340, 120, 16);
      renderer._chain({ x: lampX, y: surface.top - 332 }, { x: lampX, y: surface.top - 225 }, true);
      renderer._object(8, lampX, surface.top - 192, 46, 65);
      renderer._glow?.(lampX, surface.top - 194, 82, 'rgba(226,181,103,.12)');
    }
    ctx.restore();
  }
  for (const [index, cave] of (escape.caveIns || definition.caveIns || []).entries()) {
    const middle = (cave.from + cave.to) / 2, depth = cave.landingY - cave.top;
    if (!renderer._visible(middle, cave.top + depth / 2, cave.to - cave.from + 180, depth + 500)) continue;
    ctx.save();
    // A deep shaft is legible as continuous architecture: tall flanking
    // columns, a lower landing light and snapped braces on the same floor.
    const shadow = ctx.createLinearGradient(cave.from, 0, cave.to, 0);
    shadow.addColorStop(0, 'rgba(3,11,17,.24)'); shadow.addColorStop(.45, 'rgba(3,11,17,.05)'); shadow.addColorStop(1, 'rgba(3,11,17,.28)');
    ctx.fillStyle = shadow; ctx.fillRect(cave.from - 35, cave.top - 280, cave.to - cave.from + 70, depth + 440);
    for (const side of [-1, 1]) {
      const x = side < 0 ? cave.from - 48 : cave.to + 48;
      ctx.globalAlpha = .29;
      renderer._bossSprite?.(4, x, cave.top + depth * .5, 61, depth + 360);
      ctx.globalAlpha = .43;
      renderer._mechanism?.(7, x - side * 28, cave.landingY + 32, 115, 96, 0, side > 0);
      const dropped = cave.state === 'collapsing' || cave.state === 'open';
      const age = dropped ? Math.min(1.4, Math.max(0, (cave.elapsed || 0) - (cave.warning || 0))) : 0;
      const fall = dropped ? age * age * 230 : 0;
      ctx.globalAlpha = dropped ? Math.max(0, .65 - age * .35) : .62;
      renderer._mechanism?.(7, x - side * 25, cave.top + 30 + fall, 120, 99, dropped ? side * age * .7 : 0, side > 0);
      if (dropped) renderer._chain({ x, y: cave.top - 88 }, { x: x + side * 17, y: cave.top - 12 }, true);
    }
    // A quiet warm landing rim is visible before the break. It agrees with
    // the authored lower floor and cannot be mistaken for an upper platform.
    ctx.globalAlpha = 1;
    renderer._glow?.(middle - 180, cave.landingY - 70, 160, index % 2 ? 'rgba(136,189,173,.10)' : 'rgba(225,172,99,.12)');
    ctx.restore();
  }
  for (const crossing of definition.grappleCrossings || (definition.finalCrossing ? [definition.finalCrossing] : [])) {
    const anchors = (renderer.level.anchors || []).filter(anchor => (crossing.anchorIds || []).includes(anchor.id));
    for (const [index, anchor] of anchors.entries()) {
      if (!renderer._visible(anchor.x, anchor.y - 80, 370, 320)) continue;
      ctx.save(); ctx.globalAlpha = .72;
      renderer._object(7, anchor.x + 7, anchor.y - 138, 287, 32, index % 3 === 1 ? -.035 : .02);
      renderer._bossSprite?.(4, anchor.x + 7, anchor.y - 210, 28, 145, index % 2 ? .38 : -.38);
      ctx.globalAlpha = .42;
      renderer._bossSprite?.(7, anchor.x - 128, anchor.y - 119, 51, 52, -.3 + index * .17);
      ctx.restore();
    }
  }
}

function caveSurfaceCues(renderer, escape) {
  const { ctx } = renderer, time = escape.elapsed || 0;
  for (const cave of escape.caveIns || []) {
    const width = cave.to - cave.from;
    if (!renderer._visible((cave.from + cave.to) / 2, cave.top + 50, width + 100, 220)) continue;
    const warning = cave.state === 'warning', broken = cave.state === 'collapsing' || cave.state === 'open';
    const breakAge = Math.max(0, (cave.elapsed || 0) - (cave.warning || 0));
    if (broken && breakAge > 1.5) continue;
    ctx.save();
    const count = Math.min(13, Math.ceil(width / 100));
    for (let i = 0; i < count; i++) {
      const x = cave.from + (i + .5) * width / count;
      const fall = broken ? breakAge ** 2 * (80 + i % 3 * 18) : 0;
      if (!broken) {
        ctx.strokeStyle = warning ? '#c29b64' : '#243039'; ctx.lineWidth = warning ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(x - 10, cave.top - 1); ctx.lineTo(x - 2, cave.top + 8);
        ctx.lineTo(x - 5, cave.top + 17); ctx.lineTo(x + 8, cave.top + 29); ctx.stroke();
      }
      if (!warning && !broken) continue;
      const motion = renderer.reducedMotion ? .3 : fraction(time * 1.5 + hash(i, cave.top));
      ctx.globalAlpha = broken ? clamp(1 - breakAge / 1.5) * .4 : .3 + clamp(cave.progress) * .25;
      ctx.fillStyle = i % 2 ? '#c4a16b' : '#8b8b75';
      ctx.fillRect(pixel(x + (motion - .5) * 28), pixel(cave.top + 34 + fall + motion * 65), 3 + i % 3, 3);
    }
    if (broken) {
      const age = breakAge, fade = clamp(1 - age / 1.2);
      for (let i = 0; i < 4; i++) dustCloud(ctx, cave.from + width * (.1 + i * .27), cave.top + 42 + age * 90,
        47 + age * 32, 18 + age * 21, fade * .16);
    }
    ctx.restore();
  }
}

function airColumns(renderer, escape) {
  const { ctx } = renderer, elapsed = escape.elapsed || 0;
  for (const column of escape.airColumns || []) {
    const span = column.bottom - column.top;
    if (!renderer._visible(column.x, (column.top + column.bottom) / 2, column.w + 330, span + 230)) continue;
    const pressure = clamp(column.pressure ?? column.charge ?? (column.active ? 1 : 0));
    const motion = renderer.reducedMotion ? 0 : elapsed;
    ctx.save();
    const base = column.bottom;
    // The same brass piston/steam atlas supplies the broken pump and its
    // couplings. The pale column is directional flow inside the actual force
    // width; it is never drawn as an opaque wall over a landing or actor.
    renderer._bossSprite?.(3, column.x, base + 37, 218, 100);
    renderer._bossSprite?.(4, column.x - 129, base - 12, 42, 170, Math.PI / 2);
    renderer._mechanism?.(3, column.x + 8, base - 27, 100, 105);
    renderer._mechanism?.(5, column.x + 105, base - 49, 46, 59);
    renderer._bossSprite?.(7, column.x - 85, base - 21, 60, 46, -.6);
    if (column.active || pressure > .03) {
      const steam = ctx.createLinearGradient(0, column.top, 0, base);
      steam.addColorStop(0, 'rgba(178,207,190,0)');
      steam.addColorStop(.5, `rgba(162,199,180,${.01 + pressure * .015})`);
      steam.addColorStop(1, `rgba(204,222,196,${.03 + pressure * .025})`);
      ctx.fillStyle = steam;
      ctx.fillRect(column.x - column.w / 2, column.top, column.w, span);
      const core = ctx.createLinearGradient(column.x - column.w / 2, 0, column.x + column.w / 2, 0);
      core.addColorStop(0, 'rgba(178,213,196,0)'); core.addColorStop(.22, 'rgba(178,213,196,.025)');
      core.addColorStop(.43, `rgba(200,225,210,${.05 + pressure * .085})`);
      core.addColorStop(.57, `rgba(200,225,210,${.05 + pressure * .085})`);
      core.addColorStop(.78, 'rgba(178,213,196,.025)'); core.addColorStop(1, 'rgba(178,213,196,0)');
      ctx.fillStyle = core;
      for (let band = 0; band < 8; band++) {
        ctx.globalAlpha = band === 0 ? .14 : band === 1 ? .5 : band === 2 ? .84 : 1;
        ctx.fillRect(column.x - column.w / 2, column.top + span * band / 8, column.w, span / 8 + 1);
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < (renderer.reducedMotion ? 4 : 7); i++) {
        const phase = fraction(motion * (.42 + i % 3 * .055) + hash(i, column.x + 12));
        const y = base - 36 - phase * (span - 36);
        const x = column.x + (hash(i, column.x + 19) - .5) * column.w * .68;
        const opacity = Math.sin(phase * Math.PI) * (.14 + pressure * .12);
        ctx.fillStyle = `rgba(201,223,208,${opacity})`;
        ctx.fillRect(pixel(x), pixel(y), 12 + i % 2 * 7, 110 + i % 3 * 24);
        ctx.fillStyle = `rgba(211,231,214,${opacity * .8})`;
        ctx.fillRect(pixel(x + 4), pixel(y - 14), 4, 26);
        if (i < 5) dustCloud(ctx, x + 2, Math.min(base - 24, y + 50), 22 + phase * 13, 7 + phase * 7, opacity * .54, '190,218,204');
      }
      const count = renderer.reducedMotion ? 8 : 22;
      for (let i = 0; i < count; i++) {
        const phase = fraction(motion * (.68 + i % 4 * .06) + hash(i, column.x));
        const y = base - 31 - phase * (span - 30), spread = .12 + phase * .29;
        const x = column.x + (hash(i, column.x + 4) - .5) * column.w * spread * 1.8;
        const alpha = Math.sin(phase * Math.PI) * (.17 + pressure * .15);
        ctx.fillStyle = `rgba(203,222,207,${alpha})`;
        ctx.fillRect(pixel(x), pixel(y), i % 3 ? 2 : 4, renderer.reducedMotion ? 13 : 13 + phase * 30);
        if (i % 4 === 0) {
          ctx.fillStyle = `rgba(198,217,201,${alpha * .33})`;
          ctx.fillRect(pixel(x - 8), pixel(y + 14), 17, 3);
        }
      }
      renderer._glow?.(column.x, base - 18, 98, `rgba(181,216,194,${pressure * .1})`);
      const burstAge = elapsed - (column.started ?? elapsed) - (column.cycle || 0) * 4 - .65;
      if (column.phase === 'burst' && burstAge >= 0 && burstAge < .55) {
        const age = renderer.reducedMotion ? .2 : burstAge, fade = 1 - burstAge / .55;
        // The split flange vents outward once, then the long upward stream
        // carries the eye to the next landing. No fullscreen flash is used.
        for (const side of [-1, 1]) {
          ctx.fillStyle = `rgba(212,224,192,${fade * .24})`;
          ctx.fillRect(pixel(column.x + side * (28 + age * 105) - 13), pixel(base - 52 - age * 44), 26 + age * 18, 5);
          renderer._bossSprite?.(7, column.x + side * (49 + age * 82), base - 43 - age * 77 + age * age * 115, 18, 16, side * (.45 + age * 1.8));
        }
      }
    } else {
      // Idle pressure leaks identify the apparatus before its first launch.
      for (let i = 0; i < 4; i++) {
        const phase = fraction(motion * .5 + i * .25);
        ctx.fillStyle = `rgba(184,203,188,${.12 * (1 - phase)})`;
        ctx.fillRect(pixel(column.x - 12 + i * 7), pixel(base - 57 - phase * 74), 3, 8);
      }
    }
    const needle = -.8 + pressure * 2.3;
    ctx.strokeStyle = pressure > .65 ? '#d3ad72' : '#263c3b'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(column.x + 105, base - 56);
    ctx.lineTo(column.x + 105 + Math.sin(needle) * 11, base - 56 - Math.cos(needle) * 11); ctx.stroke();
    ctx.restore();
  }
}

export function renderEscapeExit(renderer, state) {
  const exit = renderer.level?.exit;
  if (!exit || !renderer._visible(exit.x, exit.y - 90, 600, 560)) return;
  const { ctx } = renderer, floor = exit.y + exit.h / 2, left = exit.x - 220, top = floor - 430;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(left, floor); ctx.lineTo(left + 18, top + 42);
  ctx.lineTo(left + 118, top); ctx.lineTo(exit.x + 190, top + 25); ctx.lineTo(exit.x + 245, floor); ctx.closePath(); ctx.clip();
  // The world backdrop already opens onto the painted city here. Keep that
  // continuous horizon rather than pasting a differently scaled sky inside
  // a bright rectangle at the threshold.
  ctx.fillStyle = 'rgba(224,194,134,.035)'; ctx.fillRect(left, top, 490, 440);
  ctx.restore();
  ctx.save();
  // Broken masonry and a torn lintel lead directly onto the exterior ledge.
  // There is no service-door panel or closing animation at this threshold.
  renderer._bossSprite?.(7, exit.x - 178, top + 64, 98, 125, -.27);
  renderer._object(7, exit.x - 44, top + 33, 236, 31, .09);
  renderer._bossSprite?.(7, exit.x + 146, top + 64, 115, 118, .44, true);
  renderer._chain({ x: exit.x + 103, y: top + 49 }, { x: exit.x + 111, y: top + 132 }, true);
  renderer._object(7, exit.x - 15, floor + 12, 425, 24, 0);
  const t = renderer.reducedMotion ? 0 : state?.escape?.elapsed || 0;
  for (let i = 0; i < 7; i++) {
    const age = fraction(t * .7 + i * .19);
    ctx.globalAlpha = .36 * (1 - age);
    ctx.fillStyle = i % 2 ? '#ac9a72' : '#7b8170';
    ctx.fillRect(pixel(exit.x - 120 + i * 43), pixel(top + 65 + age * age * 350), i % 2 ? 3 : 5, 3);
  }
  ctx.restore();
}

export function renderEscapeBackdrop(renderer, escape) {
  if (!escape?.active) return;
  const { ctx, camera, width } = renderer;
  const t = Math.max(0, escape.elapsed || 0), quietTime = renderer.reducedMotion ? 0 : t;
  const left = Math.max(0, camera.x - 100), right = camera.x + width / (camera.zoom || 1) + 100;
  ctx.save();
  roomArchitecture(renderer, escape);
  drawRain(renderer, escape, left, right);
  impactPlumes(renderer, escape);
  // Broken hangers and a small amount of high dust connect the hazards to the
  // tower ceiling. They never cover the floor or the player's landing area.
  for (let column = Math.floor(left / 460); column <= Math.ceil(right / 460); column++) {
    const x = column * 460 + 180, ceiling = rainBand(escape, x).top + 105;
    const crossings = renderer.level?.escape?.grappleCrossings || (renderer.level?.escape?.finalCrossing ? [renderer.level.escape.finalCrossing] : []);
    if (crossings.some(crossing => x > crossing.from - 170 && x < crossing.to + 170)) continue;
    const y = ceiling + 33 + hash(column, 4) * 48;
    const swing = Math.sin(quietTime * 1.7 + column) * .045;
    ctx.globalAlpha = .40;
    renderer._object(7, x, ceiling, 218, 20, .025 * Math.sin(column));
    renderer._chain({ x: x - 58, y: ceiling + 3 }, { x: x - 60 + swing * 60, y }, true);
    renderer._chain({ x: x + 72, y: ceiling + 2 }, { x: x + 74 - swing * 48, y: y + 28 }, true);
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
    const ground = rupture.y ?? escape.floorY ?? 620;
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
  ctx.restore();
}

function dropWarning(renderer, warning, elapsed, escape) {
  const { ctx } = renderer;
  const progress = clamp(warning.progress), ground = warning.groundY ?? 620;
  const x = warning.x, w = warning.w || 64;
  if (!renderer._visible(x, (ground + warning.y) / 2, w + 100, Math.abs(ground - warning.y) + 150)) return;
  ctx.save();
  const definition = renderer.level?.escape, surfaces = definition?.surfaces;
  const interrupted = (definition?.gaps || []).some(([from, to, top]) => x > from && x < to && Math.abs((top ?? ground) - ground) < 4)
    || (definition?.grappleCrossings || (definition?.finalCrossing ? [definition.finalCrossing] : [])).some(crossing => x > crossing.from && x < crossing.to && Math.abs((crossing.top ?? 620) - ground) < 4)
    || (escape?.chains || []).some(chain => x > chain.from && x < chain.frontX && Math.abs((chain.top ?? 620) - ground) < 4);
  const hasFloor = !interrupted && (!surfaces || surfaces.some(surface => x >= surface.from && x <= surface.to && Math.abs(surface.top - ground) < 4)
    || (escape?.caveIns || []).some(cave => x >= cave.from && x <= cave.to && Math.abs(cave.top - ground) < 4 && ['intact', 'warning'].includes(cave.state)));
  // The floor darkens beneath the loosening part. A short copper glint along
  // its footprint stays readable without turning every fall into a UI box.
  if (hasFloor) {
    ctx.fillStyle = `rgba(7,13,15,${.28 + progress * .24})`;
    ctx.fillRect(pixel(x - w / 2 - 4), ground - 5, pixel(w + 8), 5);
    ctx.fillStyle = '#cd955b';
    ctx.fillRect(pixel(x - w / 2), ground - 4, pixel(w), 2);
    for (const side of [-1, 1]) {
      const edge = pixel(x + side * w / 2);
      ctx.fillRect(edge - (side > 0 ? 2 : 0), ground - 7, 2, 4);
    }
  }
  const wobble = renderer.reducedMotion ? 0 : Math.sin(elapsed * 25 + x) * .026 * progress;
  if (!warning.clusterId) hanger(renderer, warning);
  component(renderer, warning, wobble);
  const top = warning.y - (warning.h || 64) / 2;
  ctx.globalAlpha = .45 + progress * .35;
  for (let i = 0; i < (renderer.reducedMotion ? 4 : 9); i++) {
    const fall = renderer.reducedMotion ? i * 20 : (elapsed * (48 + i * 9) + i * 34) % 210;
    ctx.fillStyle = i % 3 ? '#ac9362' : '#dfb779';
    ctx.fillRect(pixel(x - w * .42 + hash(i, x) * w * .84), pixel(top + fall), 2, i % 2 ? 3 : 2);
  }
  if (progress > .3 && hasFloor) {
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
  caveSurfaceCues(renderer, escape);
  airColumns(renderer, escape);
  for (const piece of escape.hangings || []) {
    if (!renderer._visible(piece.x, piece.y, piece.w + 100, 260)) continue;
    if (!piece.clusterId) hanger(renderer, piece);
    component(renderer, piece);
  }
  for (const warning of escape.warnings || []) dropWarning(renderer, warning, t, escape);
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
