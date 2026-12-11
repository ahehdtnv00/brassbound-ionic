// The aftermath is sampled from one clock. Pausing, seeking and replaying
// produce the same pose without advancing the combat world underneath it.
import { getPlayerPose, solveLimb, PLAYER_SOLE_OFFSET, PLAYER_BOOT } from './game-player-motion.js?v=5.2.0';

const clamp = (value, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(value) ? value : a));
const smooth = value => { const p = clamp(value); return p * p * (3 - 2 * p); };
const slope = value => { const p = clamp(value); return 6 * p * (1 - p); };
const mix = (a, b, p) => a + (b - a) * p;
const TAU = Math.PI * 2;
const ready = image => !!image && (image.naturalWidth || image.width) > 0;

export const ENDING_CREDITS_START = 31;
export const ENDING_DURATION = 47;
export const ENDING_REPAIR_START = 16;
export const ENDING_CREDITS = Object.freeze(['Ionic Studio에서 제작', '강서준/Joy K 제작']);
export const ENDING_REPAIR_CUES = Object.freeze({ turns: Object.freeze([3.2, 4.3, 5.4]), restart: 6.8 });
// Absolute times on the same ending clock, also used by the controller's audio.
export const ENDING_EXTERIOR_CUES = Object.freeze({ launch: .55, landing: 2.5, rollEnd: 3.35, stand: 4.8, collapse: 5.15, depart: 8.2 });
export const ENDING_SCENES = Object.freeze([
  Object.freeze({ id: 'exterior', start: 0, duration: 10 }),
  Object.freeze({ id: 'dawn', start: 10, duration: 6 }),
  Object.freeze({ id: 'repair', start: ENDING_REPAIR_START, duration: 10 }),
  Object.freeze({ id: 'city', start: 26, duration: 5 }),
  Object.freeze({ id: 'credits', start: ENDING_CREDITS_START, duration: 16 }),
]);

function exteriorActor(time) {
  const { launch, landing, rollEnd, stand, depart } = ENDING_EXTERIOR_CUES;
  const flightTime = landing - launch, flight = clamp((time - launch) / flightTime);
  const run = clamp(time / launch), roll = smooth((time - landing) / (rollEnd - landing));
  const leave = smooth((time - depart) / 1.8), fallSeconds = flight * flightTime;
  const gravity = 2 * (430 - 188 + 90 * flightTime) / (flightTime * flightTime);
  const grounded = time < launch || time >= landing;
  const x = time < launch ? mix(300, 355, run) : time < landing ? mix(355, 535, flight) : mix(535, 590, roll) + 42 * leave;
  const floorY = time < launch ? 188 : time < landing ? 188 - 90 * fallSeconds + .5 * gravity * fallSeconds * fallSeconds : 430;
  const speed = time < launch ? 55 / launch : time < landing ? 180 / flightTime : time < rollEnd ? 55 * slope((time - landing) / (rollEnd - landing)) / (rollEnd - landing) : 42 * slope((time - depart) / 1.8) / 1.8;
  const vy = grounded ? 0 : -90 + gravity * fallSeconds;
  const looking = smooth((time - stand) / .45) * (1 - smooth((time - 7.95) / .45));
  const turn = time < 7.95 ? clamp((time - stand) / .45) : 1 - clamp((time - 7.95) / .45);
  return { x, floorY, scale: 1, widthScale: 1 - .25 * Math.sin(turn * Math.PI), clipped: false,
    speed, vy, grounded, facing: turn > .5 ? -1 : 1, walking: time < launch || time > depart && speed > .1,
    distance: x - 300, reach: 0, torque: 0, look: -.19 * looking, lookBack: looking,
    phase: time < launch ? 'exit' : time < landing ? 'fall' : time < rollEnd ? 'land' : time < stand ? 'recover' : time < depart ? 'look' : 'leave',
    landingReady: smooth((time - landing + .36) / .36),
    curl: smooth((time - landing - .10) / .22) * (1 - smooth((time - rollEnd) / (stand - rollEnd))),
    compression: (.24 + .76 * smooth((time - landing) / .18)) * (1 - smooth((time - rollEnd) / (stand - rollEnd))),
    rotation: TAU * smooth((time - landing - .18) / (rollEnd - landing - .18)) };
}

export function getEndingFrame(value = 0, { reducedMotion = false } = {}) {
  const elapsed = clamp(value, 0, ENDING_DURATION), complete = elapsed >= ENDING_DURATION;
  const beat = ENDING_SCENES.find(item => elapsed < item.start + item.duration) || ENDING_SCENES.at(-1);
  const sceneElapsed = clamp(elapsed - beat.start, 0, beat.duration);
  const scene = complete ? 'done' : beat.id, sceneProgress = sceneElapsed / beat.duration;
  const streetTime = Math.max(0, elapsed - 10), repairTime = Math.max(0, elapsed - ENDING_REPAIR_START);
  const dawnWalk = smooth(streetTime / 6), walkToBench = smooth(repairTime / 2.2);
  const reach = smooth((repairTime - 2.2) / .6) * (1 - smooth((repairTime - 6.2) / .8));
  const cycle = (Math.max(0, repairTime - 2.8) % 1.1) / .8;
  const torque = repairTime >= 2.8 && repairTime < 6.1 ? Math.sin(clamp(cycle) * Math.PI) : 0;
  const cityWalk = smooth((elapsed - 26.8) / 4.2);
  const x = elapsed < ENDING_REPAIR_START ? mix(260, 420, dawnWalk) : mix(420, 462, walkToBench) + cityWalk * 188;
  const speed = elapsed < ENDING_REPAIR_START ? 160 * slope(streetTime / 6) / 6
    : 42 * slope(repairTime / 2.2) / 2.2 + 188 * slope((elapsed - 26.8) / 4.2) / 4.2;
  const distance = elapsed < ENDING_REPAIR_START ? dawnWalk * 160 : 160 + walkToBench * 42 + cityWalk * 188;
  const clockTime = Math.max(0, repairTime - ENDING_REPAIR_CUES.restart);
  let focus = elapsed < ENDING_REPAIR_START ? mix(310, 446, dawnWalk) : mix(446, 500, smooth(repairTime / 2.2));
  if (elapsed >= 26) focus = mix(500, 680, cityWalk);
  if (reducedMotion && elapsed >= 10) focus = elapsed >= 26 ? 600 : 350;
  // The cut moves from the exterior landing to the street; no second door
  // traversal or intact-machine stop shot interrupts the escape's momentum.
  const fade = elapsed < 10 ? Math.max(1 - smooth(elapsed / .16), smooth((elapsed - 9.65) / .35))
    : elapsed < 10.35 ? 1 - smooth((elapsed - 10) / .35) : 0;
  const actor = elapsed < 10 ? exteriorActor(elapsed) : { x, floorY: 430, scale: 1, widthScale: 1,
    clipped: false, speed, vy: 0, grounded: true, facing: 1, walking: speed > .1, distance, reach, torque,
    look: elapsed >= 23 ? -.12 * smooth((elapsed - 23) / 3) * (1 - cityWalk) : 0 };
  return { elapsed, scene, sceneElapsed, sceneProgress, creditsProgress: clamp((elapsed - ENDING_CREDITS_START) / 16), complete, reducedMotion,
    fade, focus, dawn: smooth(streetTime / 6), pressure: 1 - smooth(elapsed / 3),
    gearAngle: 1.8 * (Math.min(elapsed, 3) - Math.min(elapsed, 3) ** 2 / 6), actor,
    exterior: elapsed < 10 ? { phase: actor.phase, collapse: smooth((elapsed - ENDING_EXTERIOR_CUES.collapse) / 3),
      ledgeDrop: smooth((elapsed - .8) / 1.4), grounded: actor.grounded } : null,
    doorOpen: 1, clockTime, cityClockTime: 4 + streetTime,
    creditShade: .44 * smooth((elapsed - ENDING_CREDITS_START) / 1.2) };
}

// A narrow screen retains the whole jump and landing instead of cropping the
// repairer to fit the tower. Reduced motion uses one fixed shot for the action.
export function getEndingExteriorFraming(frame, width, height) {
  const scale = Math.min(height / 540, width / 460);
  const focus = frame.reducedMotion ? 450 : mix(410, 450, smooth(frame.elapsed / 3.7));
  const floor = height * (width / height < .8 ? .76 : .84);
  return { scale, focus, x: width / 2 - focus * scale, y: floor - 430 * scale, floor };
}

function landingPose(idle, c, curl, rotation = 0) {
  const pose = { ...idle };
  const hip = { x: 0, y: mix(idle.hip.y, 6, c) }, lean = .38 * c;
  pose.hip = hip;
  pose.chest = { x: hip.x + Math.sin(lean) * 14, y: hip.y - Math.cos(lean) * 14 };
  pose.neck = { x: pose.chest.x + Math.sin(lean) * 5, y: pose.chest.y - Math.cos(lean) * 5 };
  pose.head = { x: pose.neck.x + 2, y: pose.neck.y - 8 + curl * 3 };
  pose.lean = lean;
  pose.legs = [-1, 1].map((side, i) => solveLimb({ x: hip.x + side * 4, y: hip.y },
    { x: mix(idle.legs[i].end.x, side * 11, curl), y: mix(idle.legs[i].end.y, 2 + (i ? -2 : 0), curl) }, 16, 15, -1));
  pose.arms = [-1, 1].map((side, i) => solveLimb({ x: pose.chest.x + side * 4, y: pose.chest.y + 1 },
    { x: mix(idle.arms[i].end.x, side * 10, c), y: mix(idle.arms[i].end.y, -5 + (i ? 1 : 0), c) }, 15, 15, 1));
  const rotate = p => ({ x: p.x * Math.cos(rotation) - p.y * Math.sin(rotation), y: p.x * Math.sin(rotation) + p.y * Math.cos(rotation) });
  for (const name of ['hip', 'chest', 'neck', 'head']) pose[name] = rotate(pose[name]);
  for (const name of ['arms', 'legs']) pose[name] = pose[name].map(limb => ({ start: rotate(limb.start), joint: rotate(limb.joint), end: rotate(limb.end) }));
  pose.feet = pose.legs.map(limb => ({ point: limb.end, angle: rotation }));
  pose.headAngle = rotation + .1 * c;
  pose.scarfAngle = -.32;
  pose.presentationTool = { from: pose.arms[1].end, to: rotate({ x: -4, y: -19 }) };
  return pose;
}

function exteriorRepairer(frame, measureBottom) {
  const actor = frame.actor, player = { x: actor.x, y: actor.floorY - PLAYER_SOLE_OFFSET, w: 36, h: 50,
    vx: actor.speed, vy: actor.vy, grounded: actor.grounded, facing: actor.facing, pipeTransit: true };
  let pose = getPlayerPose(player, { time: frame.elapsed, distance: actor.distance, pushing: null });
  const idle = getPlayerPose({ ...player, grounded: true, vx: 0, vy: 0 }, { time: frame.elapsed, distance: 0, pushing: null });
  const restBottom = measureBottom ? measureBottom(idle) : PLAYER_SOLE_OFFSET;
  if (actor.phase === 'fall') {
    // Extend into the landing before contact, instead of changing the boot
    // height on the exact frame that switches grounded on.
    const p = actor.landingReady, prepared = landingPose(idle, .24, 0);
    for (const name of ['hip', 'chest', 'neck', 'head']) pose[name] = { x: mix(pose[name].x, prepared[name].x, p), y: mix(pose[name].y, prepared[name].y, p) };
    for (const name of ['arms', 'legs']) pose[name] = pose[name].map((limb, i) => solveLimb(
      { x: mix(limb.start.x, prepared[name][i].start.x, p), y: mix(limb.start.y, prepared[name][i].start.y, p) },
      { x: mix(limb.end.x, prepared[name][i].end.x, p), y: mix(limb.end.y, prepared[name][i].end.y, p) }, name === 'legs' ? 16 : 15, 15, name === 'legs' ? -1 : 1));
    pose.feet = pose.legs.map((limb, i) => ({ point: limb.end, angle: mix(pose.feet[i].angle, 0, p) }));
    pose.scarfAngle = mix(-.75, -.32, p);
    pose.headAngle = mix(-.06, prepared.headAngle, p); pose.frame = actor.vy < 0 ? 5 : 6;
    const hand = pose.arms[1].end;
    pose.presentationTool = { from: hand, to: { x: mix(hand.x + 7, prepared.presentationTool.to.x, p), y: mix(hand.y + 19, prepared.presentationTool.to.y, p) } };
  } else if (actor.phase === 'land' || actor.phase === 'recover') {
    pose = landingPose(idle, actor.compression, actor.curl, actor.rotation);
    // Use the same painted hulls as ordinary character rendering during the
    // shoulder roll. Every contact is with this floor, never a y teleport.
    const bottom = measureBottom ? measureBottom(pose) : Math.max(...pose.legs.map(limb => limb.end.y + PLAYER_BOOT.sole), pose.head.y + 11, pose.hip.y + 15);
    player.y -= (bottom - restBottom) * smooth((frame.elapsed - ENDING_EXTERIOR_CUES.landing) / .18);
    pose.frame = 0;
  } else {
    pose.headAngle = actor.look; pose.frame = actor.walking ? [1, 2, 3, 4][Math.floor(actor.distance / 29) % 4] : 0;
  }
  pose.world = point => ({ x: player.x + point.x * pose.facing, y: player.y + point.y });
  return { player, pose };
}

// Both palms and the wrench are posed against a fixed winding shaft. The
// rig's grounded hips, knees and boot soles remain the ordinary standing pose.
export function getEndingRepairer(frame, { measureBottom } = {}) {
  if (frame.scene === 'exterior') return exteriorRepairer(frame, measureBottom);
  const actor = frame.actor;
  const player = { x: actor.x, y: actor.floorY - PLAYER_SOLE_OFFSET, w: 36, h: 50,
    vx: actor.speed, vy: 0, grounded: true, facing: actor.facing || 1, pipeTransit: true };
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

// Whole tiles come from the original painted facade. Their breakup is sampled
// from the ending clock, so a pause freezes rubble as well as the repairer.
export function getEndingTowerPieces(frame) {
  const pieces = [];
  for (let row = 0; row < 4; row++) for (let column = 0; column < 3; column++) {
    const w = 93, h = 152, originX = 115 + column * 93, originY = -102 + row * h;
    const starts = ENDING_EXTERIOR_CUES.collapse + (3 - row) * .18 + column * .075;
    const age = Math.max(0, frame.elapsed - starts), settle = smooth(age / 1.45);
    const direction = column === 2 ? 1 : -1;
    const angle = direction * (.28 + .09 * ((row + column) % 3)) * settle;
    const halfHeight = Math.abs(Math.sin(angle)) * w / 2 + Math.abs(Math.cos(angle)) * h / 2;
    const x = originX + direction * (18 + row * 12 + column * 7) * settle;
    const y = Math.min(originY + 122 * age * age, 430 - halfHeight);
    pieces.push({ id: `facade-${row}-${column}`, row, column, x, y, w, h, angle, age,
      source: { x: 0, y: row / 4, w: .027, h: 1 / 4 }, origin: { x: originX, y: originY },
      grounded: y >= 430 - halfHeight - .001 });
  }
  return pieces;
}

function exteriorBackdrop(renderer) {
  const { ctx, width, height } = renderer, image = renderer.assets.roof;
  if (!ready(image)) { cover(ctx, image, width, height, .5); return; }
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
  // The open city between the painted foreground pillars is an exterior
  // skyline, not a second intact clock tower behind the collapsing facade.
  const sx = iw * .16, sy = ih * .06, sw = iw * .48, sh = ih * .94;
  const scale = Math.max(width / sw, height / sh), dw = sw * scale, dh = sh * scale;
  ctx.drawImage(image, sx, sy, sw, sh, (width - dw) / 2, (height - dh) * .32, dw, dh);
  ctx.fillStyle = 'rgba(12,29,38,.16)'; ctx.fillRect(0, 0, width, height);
}

function exterior(renderer, frame) {
  const { ctx, width, height } = renderer, shot = getEndingExteriorFraming(frame, width, height);
  exteriorBackdrop(renderer);
  ctx.save(); ctx.translate(shot.x, shot.y); ctx.scale(shot.scale, shot.scale);
  const pieces = getEndingTowerPieces(frame), facade = renderer.assets.roof;
  for (const piece of pieces) {
    ctx.save(); ctx.translate(piece.x, piece.y); ctx.rotate(piece.angle);
    ctx.save(); ctx.beginPath(); ctx.rect(-piece.w / 2, -piece.h / 2, piece.w, piece.h);
    // Window voids and the broken side exit are cut out of the masonry, not
    // dark stickers on it. They expose the city behind the actual structure.
    for (const opening of [{ x: 190, y: 171, w: 36, h: 64 }, { x: 190, y: 319, w: 36, h: 67 }, { x: 266, y: 99, w: 73, h: 90 }])
      ctx.rect(opening.x - piece.origin.x, opening.y - piece.origin.y, opening.w, opening.h);
    ctx.clip('evenodd');
    renderer._stone({ x: 0, y: 0, w: piece.w, h: piece.h, collapseFloor: true, id: `ending-pier-${piece.row * 3 + piece.column}` });
    if (ready(facade) && piece.column !== 1) {
      const iw = facade.naturalWidth || facade.width, ih = facade.naturalHeight || facade.height;
      // Existing painted iron-and-stone edge ties give the thick masonry its
      // original tower material without moving any sky along with the chunks.
      const edge = piece.column === 0 ? -piece.w / 2 : piece.w / 2 - 19;
      ctx.drawImage(facade, piece.source.x * iw, piece.source.y * ih,
        piece.source.w * iw, piece.source.h * ih, edge, -piece.h / 2, 19, piece.h);
    }
    ctx.restore();
    if (piece.column === 1) renderer._object(7, 0, 68, 292, 17);
    if (piece.row === 1 && piece.column === 1) {
      streetClock(renderer, 0, -10, 38, 0);
      renderer._object(9, 0, 47, 34, 34, .3 + piece.angle);
    }
    ctx.restore();
  }
  // The exit lip starts behind the running repairer and drops only once the
  // outward jump is clear. It uses the same riveted platform as the escape.
  const lipAge = Math.max(0, frame.elapsed - .8), lip = frame.exterior.ledgeDrop;
  const lipAngle = .75 * lip;
  const lipY = Math.min(196 + 108 * lipAge * lipAge, 430 - Math.abs(Math.sin(lipAngle)) * 58 - 6);
  renderer._object(7, 326 + 26 * lip, lipY, 116, 15, lipAngle);
  const loose = Math.max(0, frame.elapsed - 5.3);
  if (loose > 0) for (let i = 0; i < 8; i++) {
    const age = Math.max(0, loose - i * .13), x = 150 + i * 19 + Math.sin(i * 1.7) * Math.min(age, 1.2) * 55;
    const y = Math.min(118 + i * 23 + 155 * age * age, 424);
    renderer._object(i % 3 ? 7 : 9, x, y, i % 3 ? 18 + i * 2 : 23, i % 3 ? 8 : 23, age * (i % 2 ? 1.1 : -.8));
  }
  renderer._stone({ x: 490, y: 466, w: 1250, h: 72 });
  if (frame.exterior.collapse > 0) {
    // Low, translucent dust softens contact without obscuring the character or
    // replacing the visible falling masonry with a full-screen flash.
    const dust = ctx.createLinearGradient(0, 370, 0, 432);
    dust.addColorStop(0, 'rgba(122,118,101,0)'); dust.addColorStop(1, `rgba(122,118,101,${.28 * frame.exterior.collapse})`);
    ctx.fillStyle = dust; ctx.fillRect(60, 370, 340, 62);
  }
  const measureBottom = renderer.assets.repairerRigMeta?.parts ? pose => renderer._repairerMeshBottom(pose) : undefined;
  const { player, pose } = getEndingRepairer(frame, { measureBottom });
  ctx.fillStyle = `rgba(4,13,18,${player.grounded ? .36 : .12})`;
  ctx.beginPath(); ctx.ellipse(player.x, actorFloor(frame) + 2, player.grounded ? 20 : 13, 3, 0, 0, TAU); ctx.fill();
  ctx.save(); ctx.translate(player.x, 0); ctx.scale(frame.actor.widthScale, 1); ctx.translate(-player.x, 0);
  renderer._player(player, null, false, 1, pose); ctx.restore();
  ctx.restore();
}

function actorFloor(frame) { return frame.actor.phase === 'exit' ? 188 : 430; }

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
  if (frame.scene === 'exterior') exterior(renderer, frame); else street(renderer, frame);
  const vignette = ctx.createLinearGradient(0, 0, 0, height);
  vignette.addColorStop(0, 'rgba(5,14,20,.24)'); vignette.addColorStop(.35, 'rgba(5,14,20,0)'); vignette.addColorStop(1, 'rgba(5,14,20,.34)');
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, width, height);
  if (frame.creditShade) { ctx.fillStyle = `rgba(6,17,24,${frame.creditShade})`; ctx.fillRect(0, 0, width, height); }
  if (frame.fade) { ctx.fillStyle = `rgba(7,15,21,${frame.fade})`; ctx.fillRect(0, 0, width, height); }
}
