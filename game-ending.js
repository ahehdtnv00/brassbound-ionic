// The aftermath is sampled from one clock. Pausing, seeking and replaying
// produce the same pose without advancing the combat world underneath it.
import { getPlayerPose, solveLimb, PLAYER_SOLE_OFFSET } from './game-player-motion.js?v=5.2.0';

const clamp = (value, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(value) ? value : a));
const smooth = value => { const p = clamp(value); return p * p * (3 - 2 * p); };
const slope = value => { const p = clamp(value); return 6 * p * (1 - p); };
const mix = (a, b, p) => a + (b - a) * p;
const TAU = Math.PI * 2;
const ready = image => !!image && (image.naturalWidth || image.width) > 0;

export const ENDING_CREDITS_START = 26;
export const ENDING_DURATION = 42;
export const ENDING_CREDITS = Object.freeze(['Ionic Studio에서 제작', '강서준/Joy K 제작']);
export const ENDING_REPAIR_CUES = Object.freeze({ turns: Object.freeze([3.2, 4.3, 5.4]), restart: 6.8 });
export const ENDING_SCENES = Object.freeze([
  Object.freeze({ id: 'tower', start: 0, duration: 4 }),
  Object.freeze({ id: 'dawn', start: 4, duration: 7 }),
  Object.freeze({ id: 'repair', start: 11, duration: 10 }),
  Object.freeze({ id: 'city', start: 21, duration: 5 }),
  Object.freeze({ id: 'credits', start: ENDING_CREDITS_START, duration: 16 }),
]);

export function getEndingFrame(value = 0, { reducedMotion = false } = {}) {
  const elapsed = clamp(value, 0, ENDING_DURATION), complete = elapsed >= ENDING_DURATION;
  const beat = ENDING_SCENES.find(item => elapsed < item.start + item.duration) || ENDING_SCENES.at(-1);
  const sceneElapsed = clamp(elapsed - beat.start, 0, beat.duration);
  const scene = complete ? 'done' : beat.id;
  const sceneProgress = sceneElapsed / beat.duration;
  const streetTime = Math.max(0, elapsed - 4), repairTime = Math.max(0, elapsed - 11);
  const emerge = smooth(streetTime / 1.65), dawnWalk = smooth((streetTime - 1.65) / 4.3);
  const walkToBench = smooth(repairTime / 2.2);
  const reach = smooth((repairTime - 2.2) / .6) * (1 - smooth((repairTime - 6.2) / .8));
  const cycle = (Math.max(0, repairTime - 2.8) % 1.1) / .8;
  const torque = repairTime >= 2.8 && repairTime < 6.1 ? Math.sin(clamp(cycle) * Math.PI) : 0;
  const cityWalk = smooth((elapsed - 21.8) / 4.2);
  const x = elapsed < 11 ? mix(190, 232, emerge) + dawnWalk * 188 : mix(420, 462, walkToBench) + cityWalk * 188;
  const speed = elapsed < 4 ? 0 : elapsed < 11 ? 34 * slope(streetTime / 1.65) / 1.65 + 188 * slope((streetTime - 1.65) / 4.3) / 4.3
    : 42 * slope(repairTime / 2.2) / 2.2 + 188 * slope((elapsed - 21.8) / 4.2) / 4.2;
  const distance = elapsed < 11 ? emerge * 34 + dawnWalk * 188 : 222 + walkToBench * 42 + cityWalk * 188;
  const clockTime = Math.max(0, repairTime - ENDING_REPAIR_CUES.restart);
  let focus = elapsed < 11 ? mix(206, 446, smooth(streetTime / 6.6)) : mix(446, 500, smooth(repairTime / 2.2));
  if (elapsed >= 21) focus = mix(500, 680, cityWalk);
  if (reducedMotion && elapsed >= 4) focus = elapsed >= 21 ? 600 : 350;
  const fade = elapsed < 4 ? Math.max(1 - smooth(elapsed / .4), smooth((elapsed - 3.65) / .35))
    : elapsed < 4.35 ? 1 - smooth((elapsed - 4) / .35) : 0;
  return { elapsed, scene, sceneElapsed, sceneProgress, creditsProgress: clamp((elapsed - ENDING_CREDITS_START) / 16), complete, reducedMotion,
    fade, focus, dawn: smooth(streetTime / 7), pressure: 1 - smooth(elapsed / 3),
    gearAngle: 1.8 * (Math.min(elapsed, 3) - Math.min(elapsed, 3) ** 2 / 6),
    actor: { x, floorY: 430 - (1 - emerge) * 10, scale: mix(.62, 1, emerge), widthScale: mix(.84, 1, emerge),
      clipped: streetTime < 1.65, speed, walking: speed > .1, distance, reach, torque, look: elapsed >= 18 ? -.12 * smooth((elapsed - 18) / 3) * (1 - cityWalk) : 0 },
    doorOpen: smooth(streetTime / .65), clockTime, cityClockTime: Math.max(0, elapsed - 6),
    creditShade: .44 * smooth((elapsed - ENDING_CREDITS_START) / 1.2) };
}

// Both palms and the wrench are posed against a fixed winding shaft. The
// rig's grounded hips, knees and boot soles remain the ordinary standing pose.
export function getEndingRepairer(frame) {
  const actor = frame.actor;
  const player = { x: actor.x, y: actor.floorY - PLAYER_SOLE_OFFSET, w: 36, h: 50,
    vx: actor.speed, vy: 0, grounded: true, facing: 1, pipeTransit: true };
  const pose = getPlayerPose(player, { time: frame.elapsed, distance: actor.distance, pushing: null });
  pose.frame = actor.walking ? [1, 2, 3, 4][Math.floor(actor.distance / 29) % 4] : 0;
  pose.headAngle = actor.look + actor.reach * .12;
  const angle = -.12 + actor.torque * .52;
  const shaft = { x: 490, y: 377 }, length = 20;
  const grip = { x: shaft.x - Math.cos(angle) * length - player.x, y: shaft.y - Math.sin(angle) * length - player.y };
  const brace = { x: 484 - player.x, y: 380 - player.y };
  for (let i = 0; i < 2; i++) {
    const arm = pose.arms[i], target = i ? grip : brace;
    pose.arms[i] = solveLimb(arm.start, { x: mix(arm.end.x, target.x, actor.reach), y: mix(arm.end.y, target.y, actor.reach) }, 15, 15, 1);
  }
  if (actor.reach > 0) {
    const hand = pose.arms[1].end;
    pose.presentationTool = { from: hand, to: { x: mix(hand.x + 7, shaft.x - player.x, actor.reach), y: mix(hand.y + 19, shaft.y - player.y, actor.reach) } };
  }
  return { player, pose };
}

function cover(ctx, image, width, height, focus = .5, dim = 0) {
  if (ready(image)) {
    const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
    const scale = Math.max(width / iw, height / ih);
    const w = iw * scale, h = ih * scale;
    ctx.drawImage(image, Math.round((width - w) * focus), Math.round((height - h) * .5), Math.ceil(w), Math.ceil(h));
  } else {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#9e8b7c'); sky.addColorStop(1, '#1b3544'); ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
  }
  if (dim) { ctx.fillStyle = `rgba(7,18,26,${dim})`; ctx.fillRect(0, 0, width, height); }
}

// The painted dials remain part of the same atlas as their housings. Only
// narrow hands move; drawing them on whole logical pixels avoids a smooth
// vector circle sitting on top of the textured world.
function pixelLine(ctx, ax, ay, bx, by, color, thickness = 1) {
  let x = Math.round(ax), y = Math.round(ay);
  const endX = Math.round(bx), endY = Math.round(by);
  const dx = Math.abs(endX - x), dy = -Math.abs(endY - y);
  const sx = x < endX ? 1 : -1, sy = y < endY ? 1 : -1;
  let error = dx + dy;
  ctx.fillStyle = color;
  for (let n = 0; n < 1024; n++) {
    ctx.fillRect(x, y, thickness, thickness);
    if (x === endX && y === endY) break;
    const twice = 2 * error;
    if (twice >= dy) { error += dy; x += sx; }
    if (twice <= dx) { error += dx; y += sy; }
  }
}

function clockHands(ctx, x, y, radius, time, second = true) {
  const tick = Math.floor(Math.max(0, time));
  const hand = (angle, length, color, width = 1) => {
    const end = { x: x + Math.sin(angle) * length, y: y - Math.cos(angle) * length };
    pixelLine(ctx, x + 1, y + 1, end.x + 1, end.y + 1, '#998361', width);
    pixelLine(ctx, x, y, end.x, end.y, color, width);
  };
  hand(.65 + tick * TAU / 43200, radius * .50, '#253331', radius > 15 ? 2 : 1);
  hand(3.6 + tick * TAU / 3600, radius * .75, '#263632');
  if (second) hand(tick * TAU / 60, radius * .78, '#955d3e');
  ctx.fillStyle = '#ccb27b'; ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
}

function clockSprite(renderer, index, target) {
  const image = renderer.assets.endingClocks;
  const frame = renderer.assets.endingClocksMeta?.cellFrames?.[index];
  if (!ready(image) || !frame) return null;
  const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
  const width = Math.round(target.width), height = Math.round(target.height);
  const left = Math.round(target.left), top = Math.round(target.top);
  renderer.ctx.drawImage(image, sx + bx, sy + by, bw, bh, left, top, width, height);
  const point = ([x, y]) => ({ x: left + (x - bx) / bw * width, y: top + (y - by) / bh * height });
  return { frame, point, dial: point(frame.dialCenter), radius: frame.dialRadius / bw * width, width, height };
}

function streetClock(renderer, x, y, radius, time) {
  const frame = renderer.assets.endingClocksMeta?.cellFrames?.[1];
  if (frame && ready(renderer.assets.endingClocks)) {
    const [, , w, h] = frame.opaqueBounds, [bx, by] = frame.opaqueBounds;
    const scale = radius / frame.dialRadius;
    const sprite = clockSprite(renderer, 1, { left: x - (frame.dialCenter[0] - bx) * scale,
      top: y - (frame.dialCenter[1] - by) * scale, width: w * scale, height: h * scale });
    clockHands(renderer.ctx, sprite.dial.x, sprite.dial.y, sprite.radius, time);
    return;
  }
  // A missing optional atlas retains the game's existing painted gauge art.
  renderer._mechanism(5, x, y + radius * .35, radius * 2.45, radius * 3.2);
  clockHands(renderer.ctx, x, y, radius, time);
}

function benchClock(renderer, time) {
  const ctx = renderer.ctx;
  // This crop registers the actual brass winding knob at (490, 377), the
  // same shaft used by the repairer's two hands and the animated wrench.
  ctx.fillStyle = 'rgba(8,17,19,.45)'; ctx.fillRect(491, 384, 42, 3);
  const sprite = clockSprite(renderer, 0, { left: 489, top: 322, width: 45, height: 64 });
  if (!sprite) {
    renderer._mechanism(5, 512, 350, 43, 56);
    clockHands(ctx, 512, 344, 13, time);
    return;
  }
  clockHands(ctx, sprite.dial.x, sprite.dial.y, sprite.radius, time);
  const pivot = sprite.point(sprite.frame.pendulumPivot);
  const window = sprite.frame.pendulumWindow;
  const start = sprite.point(window), end = sprite.point([window[0] + window[2], window[1] + window[3]]);
  const length = (end.y - start.y) * .67;
  const angle = time > 0 ? -Math.cos(time * TAU) * .20 : -.20;
  const bob = { x: Math.round(pivot.x + Math.sin(angle) * length), y: Math.round(pivot.y + Math.cos(angle) * length) };
  ctx.save(); ctx.beginPath(); ctx.rect(start.x, start.y, end.x - start.x, end.y - start.y); ctx.clip();
  pixelLine(ctx, pivot.x, pivot.y, bob.x, bob.y, '#a18b58');
  // A small original brass axle gives the bob the same worn metal highlights.
  renderer._object(9, bob.x, bob.y, 4, 4);
  ctx.restore();
}

function tower(renderer, frame) {
  const { ctx, width, height } = renderer;
  cover(ctx, renderer.assets.interior, width, height, .66, .22);
  const scale = height / 540, focus = width < 600 ? 455 : 480;
  ctx.save(); ctx.translate(width / 2, height * .78); ctx.scale(scale, scale); ctx.translate(-focus, -430);
  renderer._stone({ x: 490, y: 474, w: 720, h: 88 });
  ctx.fillStyle = '#11232a'; ctx.fillRect(326, 196, 318, 237);
  ctx.fillStyle = '#576159'; ctx.fillRect(332, 201, 4, 223); ctx.fillRect(634, 201, 4, 223);
  renderer._object(7, 486, 206, 326, 17);
  renderer._object(9, 449, 312, 210, 210, frame.gearAngle);
  renderer._object(9, 569, 257, 92, 92, -frame.gearAngle * 2.1);
  renderer._object(9, 585, 365, 84, 84, frame.gearAngle * 2.3);
  renderer._object(7, 486, 420, 330, 23);
  for (let i = 0; i < 3; i++) {
    const lit = frame.pressure > (2 - i) * .28;
    ctx.fillStyle = lit ? '#a4cdb3' : '#3c504b'; ctx.fillRect(469 + i * 13, 221, 7, 4);
  }
  // The pressure needle and hanging drive settle with the gears; there is no
  // independent animation clock that can keep them moving while paused.
  ctx.strokeStyle = '#778174'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(351, 429); ctx.lineTo(351, 462); ctx.lineTo(614, 462); ctx.stroke();
  renderer._mechanism(5, 481, 399, 47, 62);
  const a = -2.1 + frame.pressure * 3.6;
  pixelLine(ctx, 481, 392, 481 + Math.cos(a) * 13, 392 + Math.sin(a) * 13, '#8f583d', 2);
  ctx.restore();
}

function street(renderer, frame) {
  const { ctx, width, height } = renderer;
  cover(ctx, renderer.assets.roof, width, height, .40 + (frame.reducedMotion ? 0 : (frame.focus - 350) / 1800), .10 * (1 - frame.dawn));
  ctx.fillStyle = `rgba(213,164,105,${.08 * frame.dawn})`; ctx.fillRect(0, 0, width, height);
  const scale = frame.reducedMotion ? Math.min(height / 540, width / 500) : height / 540;
  ctx.save(); ctx.translate(width / 2, height * .79); ctx.scale(scale, scale); ctx.translate(-frame.focus, -430);
  // Street clocks are already free to run when the repairer leaves the tower.
  // The small clock on the bench is a separate, still-stopped repair job.
  for (const [x, y, radius] of [[360, 246, 24], [612, 207, 29], [795, 268, 20]]) {
    const mountY = y + radius * 1.42, poleHeight = 430 - mountY;
    renderer._object(7, x, mountY + poleHeight / 2, poleHeight, 7, Math.PI / 2);
    renderer._object(7, x, 428, 22, 5);
    streetClock(renderer, x, y, radius * .78, frame.cityClockTime);
  }
  renderer._stone({ x: 180, y: 334, w: 150, h: 192 });
  renderer._object(7, 180, 242, 176, 19);
  renderer._object(8, 272, 354, 28, 50);
  renderer._stone({ x: 520, y: 462, w: 1240, h: 64 });
  const door = { x: 190, y: 355, w: 94, h: 150 };
  renderer._presentationDoor(door, frame.doorOpen, false);
  renderer._object(11, 516, 398, 142, 64);
  benchClock(renderer, frame.clockTime);
  const { player, pose } = getEndingRepairer(frame);
  ctx.save();
  if (frame.actor.clipped) {
    ctx.beginPath(); ctx.rect(door.x - door.w * .33, door.y - door.h / 2 + 25, door.w * .66, door.h - 25); ctx.clip();
  }
  ctx.translate(player.x, frame.actor.floorY); ctx.scale(frame.actor.scale * frame.actor.widthScale, frame.actor.scale); ctx.translate(-player.x, -frame.actor.floorY);
  renderer._player(player, null, false, 1, pose);
  ctx.restore();
  if (frame.actor.clipped) renderer._presentationDoor(door, frame.doorOpen, true);
  // The bench's near edge passes in front of the cabinet and hands only at
  // the work surface, keeping the repair action anchored in the scenery.
  const bench = renderer.assets.objectsMeta?.cellFrames?.[11], image = renderer.assets.objects;
  if (bench && ready(image)) {
    const [sx, sy] = bench.sourceRect, [bx, by, bw, bh] = bench.opaqueBounds;
    // Reuse the original wood-and-rivet front rail, rather than laying a flat
    // color strip over the clock feet and the repairer's hands.
    ctx.save(); ctx.beginPath(); ctx.rect(488, 385, 88, 4); ctx.clip();
    ctx.drawImage(image, sx + bx, sy + by, bw, bh, 445, 366, 142, 64);
    ctx.restore();
  }
  ctx.restore();
}

export function renderEnding(renderer, frame) {
  const { ctx, width, height } = renderer;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#10212b'; ctx.fillRect(0, 0, width, height);
  if (frame.scene === 'tower') tower(renderer, frame); else street(renderer, frame);
  const vignette = ctx.createLinearGradient(0, 0, 0, height);
  vignette.addColorStop(0, 'rgba(5,14,20,.24)'); vignette.addColorStop(.35, 'rgba(5,14,20,0)'); vignette.addColorStop(1, 'rgba(5,14,20,.34)');
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, width, height);
  if (frame.creditShade) { ctx.fillStyle = `rgba(6,17,24,${frame.creditShade})`; ctx.fillRect(0, 0, width, height); }
  if (frame.fade) { ctx.fillStyle = `rgba(7,15,21,${frame.fade})`; ctx.fillRect(0, 0, width, height); }
}
