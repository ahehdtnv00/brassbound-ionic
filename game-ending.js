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

function clockFace(renderer, x, y, radius, time, { dial = '#e2d7ae', second = true, casing = true } = {}) {
  const ctx = renderer.ctx;
  if (casing) renderer._object(9, x, y, radius * 2.6, radius * 2.6);
  ctx.fillStyle = '#263739'; ctx.beginPath(); ctx.arc(x, y, radius + 3, 0, TAU); ctx.fill();
  ctx.fillStyle = dial; ctx.beginPath(); ctx.arc(x, y, radius, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#675c43'; ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    ctx.beginPath(); ctx.moveTo(x + Math.sin(a) * radius * .78, y - Math.cos(a) * radius * .78);
    ctx.lineTo(x + Math.sin(a) * radius * .9, y - Math.cos(a) * radius * .9); ctx.stroke();
  }
  const hand = (angle, length, width, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(angle) * length, y - Math.cos(angle) * length); ctx.stroke();
  };
  hand(.65 + time * TAU / 43200, radius * .48, Math.max(2, radius * .08), '#34423d');
  hand(3.6 + time * TAU / 3600, radius * .72, Math.max(1.5, radius * .055), '#34423d');
  if (second) hand(time * TAU / 60, radius * .78, 1, '#9c603f');
  ctx.fillStyle = '#b08d51'; ctx.fillRect(x - 2, y - 2, 4, 4);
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
  clockFace(renderer, 481, 392, 18, 0, { second: false, casing: false });
  ctx.strokeStyle = '#8f583d'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(481, 392); const a = -2.1 + frame.pressure * 3.6;
  ctx.lineTo(481 + Math.cos(a) * 13, 392 + Math.sin(a) * 13); ctx.stroke();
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
    ctx.fillStyle = '#263d45'; ctx.fillRect(x - 2, y + radius + 10, 4, 430 - y - radius - 10);
    ctx.fillStyle = '#b3a06f'; ctx.fillRect(x - 6, y + radius + 7, 12, 4);
    clockFace(renderer, x, y, radius, frame.cityClockTime, { dial: '#c9cbb0' });
  }
  renderer._stone({ x: 180, y: 334, w: 150, h: 192 });
  renderer._object(7, 180, 242, 176, 19);
  renderer._object(8, 272, 354, 28, 50);
  renderer._stone({ x: 520, y: 462, w: 1240, h: 64 });
  const door = { x: 190, y: 355, w: 94, h: 150 };
  renderer._presentationDoor(door, frame.doorOpen, false);
  renderer._object(11, 516, 398, 142, 64);
  // A little pendulum cabinet sits on the existing workbench sprite.
  ctx.fillStyle = '#78623f'; ctx.fillRect(484, 318, 52, 67);
  ctx.fillStyle = '#172d31'; ctx.fillRect(489, 323, 42, 57);
  ctx.fillStyle = '#b29c67'; ctx.fillRect(482, 381, 56, 5);
  clockFace(renderer, 510, 345, 19, frame.clockTime, { casing: false });
  const pendulum = frame.clockTime > 0 ? -Math.cos(frame.clockTime * Math.PI * 2) * .18 : -.18;
  ctx.strokeStyle = '#b49f6e'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(510, 365); ctx.lineTo(510 + Math.sin(pendulum) * 11, 365 + Math.cos(pendulum) * 11); ctx.stroke();
  ctx.fillStyle = '#b9a36c'; ctx.fillRect(507 + Math.sin(pendulum) * 11, 373 + Math.cos(pendulum) * 3, 6, 5);
  ctx.fillStyle = '#b9a36c'; ctx.fillRect(480, 375, 10, 3);
  ctx.fillStyle = '#473d2a'; ctx.fillRect(488, 375, 4, 4);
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
  ctx.fillStyle = '#8c7952'; ctx.fillRect(488, 385, 88, 3);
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
