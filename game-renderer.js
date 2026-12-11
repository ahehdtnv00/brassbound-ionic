// BRASSBOUND — a canvas stage built from the project's generated pixel atlases.
// The renderer never modifies physics state. All object centres, angles and
// cable endpoints come directly from PhysicsWorld.getState().
import { getPlayerPose, solveLimb, PLAYER_BOOT, PLAYER_SOLE_OFFSET } from './game-player-motion.js?v=5.2.0';
import { sampleDoorTransit } from './game-transitions.js?v=5.3.1';
import { getEndingFrame, renderEnding } from './game-ending.js?v=5.5.0';
import { getEscapeCameraTarget, getEscapeShake, getEscapePrelude, renderEscapeBackdrop, renderEscapeHazards, renderEscapePrelude, renderEscapeExit } from './game-escape-renderer.js?v=5.5.2';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const TAU = Math.PI * 2;
const GOLD = '#d7b778';
const TEAL = '#a8dfcf';
const hash = (a, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};
const ready = image => !!image && (image.naturalWidth || image.width) > 0;
const smooth = value => { const p = clamp(value, 0, 1); return p * p * (3 - 2 * p); };
const mix = (a, b, t) => a + (b - a) * t;
const rectsOverlap = (a, b, gap = 0) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + gap;

// A cinematic never changes the simulation. Arrival offsets end at the exact
// physical centre before dialogue can advance, and every articulated part
// receives the same staged actor rather than moving a loose sprite alone.
export function getCinematicActor(actor, cinematic, player, reducedMotion = false) {
  if (!actor || !cinematic || actor.id !== cinematic.actorId) return actor;
  const p = Number.isFinite(cinematic.arrivalProgress) ? clamp(cinematic.arrivalProgress, 0, 1)
    : cinematic.stage === 'arrival' ? clamp(cinematic.progress || 0, 0, 1) : 1;
  const arriving = cinematic.stage === 'arrival' || cinematic.stage === 'release' && p < 1;
  const release = cinematic.stage === 'release' ? 1 - smooth(cinematic.progress || 0) : 1;
  const facing = Math.sign((player?.x ?? actor.x - 1) - actor.x) || actor.facing || -1;
  const kind = actor.kind || actor.type;
  const travel = reducedMotion ? 0 : kind === 'warden' ? 54 : kind === 'observer' ? 26 : 0;
  const approach = smooth(p), drop = kind === 'observer' && !reducedMotion ? -72 * (1 - approach) : 0;
  return { ...actor, facing,
    x: actor.x - facing * travel * (1 - approach), y: actor.y + drop,
    vx: arriving && kind === 'warden' && !reducedMotion ? facing * travel * 6 * p * (1 - p) : 0,
    cinematicPose: { arrival: p, attention: release, distance: travel * approach,
      moving: arriving && p > 0 && p < 1, reducedMotion } };
}

// Frame the real silhouettes, leaving the lower quarter for the accessible
// DOM dialogue. Portrait shots widen only as much as the two actors require.
export function getCinematicFraming(state, width, height, level = {}) {
  const scene = state?.cinematic, player = state?.player;
  if (!scene || !player) return null;
  const actor = state.boss?.id === scene.actorId ? state.boss : (state.enemies || []).find(enemy => enemy.id === scene.actorId);
  const focus = actor || scene.focus || player;
  const shell = actor === state.boss && ['intro', 'shell'].includes(actor?.stage);
  const actorW = shell ? (actor.w || 560) + 350 : actor?.visualW || actor?.w || 100;
  const actorH = shell ? actor.h || 540 : actor?.visualH || actor?.h || 100;
  const playerFloor = player.y + PLAYER_SOLE_OFFSET;
  const bottom = Math.max(playerFloor, focus.y + actorH / 2);
  const top = Math.min(player.y - 49, focus.y - actorH / 2 - 16);
  const left = Math.min(player.x - 37, focus.x - actorW / 2 - 32);
  const right = Math.max(player.x + 37, focus.x + actorW / 2 + 32);
  const zoom = clamp(Math.min(width * .84 / Math.max(180, right - left), height * .57 / Math.max(160, bottom - top), 1.16), .26, 1.16);
  const viewWidth = width / zoom;
  const x = clamp((left + right) / 2 - viewWidth / 2, 0, Math.max(0, (level.width || 2400) - viewWidth));
  return { x, y: bottom - height * .68 / zoom, zoom,
    focus: { x: (player.x + focus.x) / 2, y: (top + bottom) / 2 }, actorId: actor?.id || null };
}

// Defender frames share a source registration for each machine. The physical
// surface, feet and projectile origin stay fixed while its own painted parts
// change pose; no extra cap, spikes or orbit rings are pasted over the sprite.
export function getDefenderPose(enemy, motion = {}, atlas = {}) {
  // A loaded carrier has a real compound hull. Draw its original chassis at
  // that part's coordinates; its carried crate is a separate visible part.
  if (enemy.chassis) enemy = { ...enemy, ...enemy.chassis };
  const kind = enemy.kind || enemy.type, unit = atlas.units?.[kind] || {};
  const defaults = { walker: [48, 42], drone: [58, 38], turret: [52, 58], observer: [124, 76] };
  const [defaultW, defaultH] = defaults[kind] || [48, 42];
  const w = enemy.w || defaultW, h = enemy.h || defaultH;
  const facing = enemy.facing < 0 ? -1 : 1, dead = !!enemy.defeated;
  const flying = kind === 'drone' || kind === 'observer', reduced = !!motion.reducedMotion;
  const cinematic = motion.cinematic;
  const recovering = enemy.state === 'recover' || enemy.state === 'stunned';
  const progress = clamp(enemy.stateProgress || 0, 0, 1);
  const smooth = value => { const p = clamp(value, 0, 1); return p * p * (3 - 2 * p); };
  // An unshielded observer can still have live cutters. Only the gameplay
  // stompable flag authorizes its folded, safe landing surface.
  const folded = kind === 'observer' && !!enemy.stompable && !dead;
  const speed = Math.abs(enemy.vx || 0), moving = !reduced && !dead && speed > 4;
  const step = Math.floor((motion.distance || 0) / (unit.stepDistance || 14)) % 2;
  let frameName = 'idle';
  if (dead) frameName = 'wreck';
  else if (kind === 'observer') frameName = folded ? 'recover' : ['windup', 'dive', 'fire'].includes(enemy.state) ? 'attack' : 'idle';
  else if (recovering) frameName = 'recover';
  else if (kind === 'walker' && unit.legs) frameName = 'idle';
  else if (kind === 'walker' && moving) frameName = step ? 'attack' : 'idle';
  else if (['charge', 'dive', 'fire'].includes(enemy.state) || enemy.state === 'windup' && progress >= .35) frameName = 'attack';
  const frame = unit.frames?.[frameName] || unit.frames?.idle;
  const floor = motion.floorY ?? enemy.y + h / 2;
  const scale = h / (unit.sourceHeight || h);
  const shotAge = Math.max(0, motion.shotAge ?? Infinity);
  const hasMuzzle = kind === 'turret' || kind === 'observer';
  const recoil = !hasMuzzle || dead || reduced || !Number.isFinite(shotAge) || shotAge >= .18 ? 0 : Math.sin(shotAge / .18 * Math.PI);
  const flash = !hasMuzzle || dead || !Number.isFinite(shotAge) ? 0 : clamp(1 - shotAge / .07, 0, 1);
  const muzzle = hasMuzzle ? { x: w / 2 + 8, y: -h / 2 - 3 } : null;
  const world = point => ({ x: enemy.x + point.x * facing, y: floor + point.y });
  const source = point => ({ x: (point[0] - (frame?.pivot?.[0] || 0)) * scale, y: (point[1] - (frame?.pivot?.[1] || 0)) * scale });
  const rigPivot = unit.rigPivot || frame?.pivot || [0, 0];
  const rigPoint = point => ({ x: (point[0] - rigPivot[0]) * scale, y: (point[1] - rigPivot[1]) * scale });
  const windup = enemy.state === 'windup' ? smooth(progress) : 0;
  const brace = dead ? smooth((enemy.offlineTime || 0) / .2) : enemy.state === 'charge' ? 1 : enemy.state === 'recover' ? 1 - smooth(progress) : windup;
  const gait = (motion.distance || 0) / ((unit.stepDistance || 14) * 2) * TAU;
  const travel = moving ? clamp(speed / 85, 0, 1) : 0;
  const legs = (unit.legs || []).map((part, index) => {
    const rest = rigPoint(part.pivot), phase = gait + part.phase;
    const lift = Math.max(0, Math.sin(phase)) * (enemy.state === 'charge' ? 2.6 : 1.8) * travel;
    const stride = Math.cos(phase) * (enemy.state === 'charge' ? 3 : 2) * travel;
    const spread = index < 2 ? -1 : 1;
    return { part, point: { x: rest.x + stride + spread * brace * .75, y: -lift },
      angle: lift > .05 ? Math.cos(phase) * .12 * travel : 0, planted: lift <= .05 };
  });
  const hit = reduced ? 0 : clamp(motion.hitRecoil || 0, 0, 1.6);
  const bodyOffset = kind === 'walker' ? { x: -brace * .65 + (motion.impactDirection || 0) * facing * hit, y: brace * .8 + (dead ? brace * 2 : 0) } : { x: 0, y: 0 };
  const bladeAngle = reduced || dead ? 0 : enemy.state === 'windup' ? -.16 * windup : enemy.state === 'dive' ? -.16 + progress * .05 : recovering ? -.11 * (1 - smooth(progress)) : Math.sin((motion.time || 0) * 12) * .025;
  const attackKind = enemy.attackKind || enemy.warning?.kind;
  const recoveryEnvelope = recovering ? smooth(progress / .24) * smooth((1 - progress) / .18) : 0;
  const wings = (unit.wings || []).map(part => {
    const mount = rigPoint(part.mount), tip = { x: part.tip[0] - part.pivot[0], y: part.tip[1] - part.pivot[1] };
    const target = { x: part.side * (w / 2 + 8), y: -h / 2 - 3 };
    const dx = target.x - mount.x, dy = target.y - mount.y;
    const partScale = Math.hypot(dx, dy) / Math.hypot(tip.x, tip.y);
    const aim = Math.atan2(dy, dx) - Math.atan2(tip.y, tip.x);
    // Normalize the left arm's equivalent full turn before interpolation.
    const aimAngle = aim > Math.PI ? aim - TAU : aim < -Math.PI ? aim + TAU : aim;
    const front = part.side === 1, rest = part.restAngle;
    let angle = rest;
    if (dead) angle = rest + (part.side * 1.9 - rest) * smooth((enemy.offlineTime || 0) / .2);
    else if (folded) {
      const start = attackKind === 'dive' ? part.side * .8 : front && attackKind === 'shot' ? aimAngle : rest;
      angle = start + (part.side * 1.65 - start) * smooth(progress / .3);
      if (progress > .82) angle += (rest - angle) * smooth((progress - .82) / .18);
    } else if (enemy.state === 'windup') angle = rest + ((attackKind === 'shot' ? front ? aimAngle : rest : part.side * .8) - rest) * windup;
    else if (enemy.state === 'dive') angle = part.side * (.8 + Math.sin(progress * Math.PI) * .1);
    else if (front && (enemy.state === 'fire' || Number.isFinite(shotAge) && shotAge < .18)) angle = aimAngle - recoil * .09;
    else if (recovering && front && attackKind === 'shot') angle = aimAngle + (rest - aimAngle) * smooth(progress);
    if (cinematic && !dead && !reduced) {
      angle = mix(part.side * 1.05, rest, smooth(cinematic.arrival ?? 1));
      angle += part.side * (cinematic.gesture || 0) * .075 * (cinematic.attention ?? 1);
    }
    if (!reduced && !dead) angle += part.side * hit * .045;
    const tipAt = { x: mount.x + (tip.x * Math.cos(angle) - tip.y * Math.sin(angle)) * partScale, y: mount.y + (tip.x * Math.sin(angle) + tip.y * Math.cos(angle)) * partScale };
    return { part, point: mount, angle, scale: partScale, tip: tipAt, front };
  });
  return { kind, unit, frame, frameName, w, h, facing, dead, flying, folded, moving, step, scale, floor,
    origin: { x: enemy.x, y: floor }, topWorld: { left: enemy.x - w / 2, right: enemy.x + w / 2, y: floor - h },
    stompable: !dead && !!enemy.stompable, topDanger: !dead && !!enemy.topDanger,
    muzzle, muzzleWorld: muzzle ? world(muzzle) : null, recoil, flash, world, source,
    legs, bodyOffset, bladeAngle: bladeAngle + hit * .06, wings,
    barrelCocking: kind === 'turret' && !reduced && !dead ? windup * .85 : 0,
    charges: clamp(enemy.shieldCharges ?? (enemy.shielded ? 2 : 0), 0, 2),
    recoverBlend: recoveryEnvelope, openBlend: folded ? recoveryEnvelope : 0,
    wreckBlend: dead ? smooth((enemy.offlineTime || 0) / .22) : 0 };
}

// The warden's art is registered to its physical top, feet and projectile
// origin. This pure pose description is shared by rendering and geometry QA.
export function getWardenPose(enemy, motion = {}, rig = {}) {
  const design = rig.design || {}, parts = rig.parts || {};
  const w = enemy.w || 104, h = enemy.h || 84, unit = h / (design.bodyHeight || 84);
  const facing = enemy.facing < 0 ? -1 : 1, floor = motion.floorY ?? enemy.y + h / 2;
  const frame = parts.torsoClosed || { pivot: [224, 124], hips: [[126, 410], [318, 410]], shoulder: [335, 300] };
  const lid = frame.pivot, hipSourceY = (frame.hips[0][1] + frame.hips[1][1]) / 2;
  const torsoScale = (design.lidToHip || 50) * unit / (hipSourceY - lid[1]);
  const torsoScaleX = torsoScale * (design.torsoWidthScale || 1);
  const torsoX = (design.torsoOffsetX || 0) * unit;
  const progress = clamp(enemy.stateProgress || 0, 0, 1), reduced = !!motion.reducedMotion;
  const cinematic = motion.cinematic;
  const offline = Math.max(0, enemy.offlineTime || 0), dead = !!enemy.defeated;
  const smooth = value => { const p = clamp(value, 0, 1); return p * p * (3 - 2 * p); };
  const collapse = dead ? smooth(offline / .28) : 0;
  const wreck = dead ? smooth((offline - .24) / .20) : 0;
  const top = -h + collapse * 15 * unit;
  const toLocal = point => ({ x: torsoX + (point[0] - lid[0]) * torsoScaleX, y: top + (point[1] - lid[1]) * torsoScale });
  const hips = frame.hips.map(toLocal), shoulder = toLocal(frame.shoulder);
  const windup = enemy.state === 'windup' ? smooth(progress) : 0;
  const attackKind = enemy.attackKind || enemy.warning?.kind;
  const chargeBrace = attackKind === 'charge' ? windup : 0;
  const shotBrace = attackKind === 'shot' ? windup : 0;
  const speed = Math.abs(enemy.vx || 0), moving = !dead && !reduced ? clamp(speed / 75, 0, 1) : 0;
  const phase = (motion.distance || 0) / ((design.stepDistance || 46) * unit) * TAU;
  const lower = parts.lowerLegBoot || { pivot: [748, 907], knee: [758, 671] };
  const lowerScale = (design.shinKneeToSole || 19) * unit / (lower.pivot[1] - lower.knee[1]);
  const legWidthScale = design.legWidthScale || 1;
  const kneeVector = { x: (lower.knee[0] - lower.pivot[0]) * lowerScale * legWidthScale, y: (lower.knee[1] - lower.pivot[1]) * lowerScale };
  const legs = hips.map((hip, index) => {
    const side = index ? 1 : -1, step = phase + (index ? 0 : Math.PI);
    const stride = (enemy.state === 'charge' ? 8 : 5) * unit * moving;
    let lift = Math.max(0, Math.sin(step)) * 4.5 * unit * moving;
    const stance = design.stance?.[index] ?? side * 2;
    let footTravel = Math.cos(step) * stride, footAngle = Math.cos(step) * .13;
    if (cinematic?.moving && !reduced) {
      // An 18px stance advances 18px through the world. The planted boot
      // therefore stays on its floor while the other one takes a real step.
      const cycle = (((cinematic.distance || 0) / (36 * unit) + (index ? .5 : 0)) % 1 + 1) % 1;
      const swing = cycle >= .5, t = swing ? (cycle - .5) * 2 : cycle * 2;
      footTravel = (swing ? mix(-9, 9, smooth(t)) : mix(9, -9, t)) * unit * moving;
      lift = swing ? Math.sin(Math.PI * t) * 5.5 * unit * moving : 0;
      footAngle = swing ? -.11 * Math.sin(Math.PI * t) : 0;
    }
    const foot = { x: hip.x + (stance + side * (chargeBrace * 5 + collapse * 4)) * unit + footTravel, y: -lift };
    const angle = lift > .05 ? footAngle : 0;
    const c = Math.cos(angle), s = Math.sin(angle);
    const knee = { x: foot.x + kneeVector.x * c - kneeVector.y * s, y: foot.y + kneeVector.x * s + kneeVector.y * c };
    return { hip, knee, foot, angle, lowerScale, widthScale: legWidthScale, planted: lift <= .05, rear: index === 0 };
  });
  const shotAge = Math.max(0, motion.shotAge ?? Infinity);
  const recoil = reduced || !Number.isFinite(shotAge) || shotAge >= .19 ? 0 : Math.sin(shotAge / .19 * Math.PI);
  const muzzle = { x: w / 2 + 8, y: -h / 2 - 8 };
  const recovering = enemy.state === 'recover' ? 1 - smooth(progress) : 0;
  const attention = cinematic && !reduced ? cinematic.attention ?? 1 : 0;
  const greeting = attention * (-.16 - (1 - smooth(cinematic?.arrival ?? 1)) * .26 + (cinematic?.gesture || 0) * .12);
  const armAngle = chargeBrace * .14 - shotBrace * .18 - recoil * .15 + recovering * .08 + (enemy.vulnerable && enemy.state !== 'fire' ? .18 : 0) + collapse * .24 + greeting;
  const armRest = { x: muzzle.x, y: muzzle.y + collapse * 15 * unit };
  const armVector = { x: armRest.x - shoulder.x, y: armRest.y - shoulder.y };
  // Cocking and kickback rotate the complete arm; its artwork never shrinks
  // between frames. At the shot instant its tip is the real projectile origin.
  const armTip = armAngle === 0 ? armRest : { x: shoulder.x + armVector.x * Math.cos(armAngle) - armVector.y * Math.sin(armAngle), y: shoulder.y + armVector.x * Math.sin(armAngle) + armVector.y * Math.cos(armAngle) };
  const world = point => ({ x: enemy.x + point.x * facing, y: floor + point.y });
  return { origin: { x: enemy.x, y: floor }, facing, floor, w, h, torsoScale, torsoScaleX,
    torso: { x: torsoX, y: top }, hips, shoulder, legs, muzzle, armTip,
    muzzleWorld: world(muzzle), cap: { x: 0, y: top, width: w },
    capWorld: { left: enemy.x - w / 2, right: enemy.x + w / 2, y: floor + top },
    open: !!enemy.vulnerable && !dead, dead, collapse, wreck, recoil,
    flash: !dead && Number.isFinite(shotAge) ? clamp(1 - shotAge / .075, 0, 1) : 0,
    world };
}

export class GameRenderer {
  constructor(canvas, assets = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw new Error('This browser does not provide a 2D canvas.');
    this.assets = assets;
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.width = 1280;
    this.height = 720;
    this.level = null;
    this.particles = [];
    this.shakeAmount = 0;
    this.clock = 0;
    this.runDistance = 0;
    this.lastState = null;
    this.reducedMotion = false;
    this.steamEmission = new Map();
    this.previousBoss = null;
    this.bossOpen = 0;
    this.bossHitFlash = 0;
    this.bossStagger = 0;
    this.shellSnapshot = null;
    this.playerAfterimages = [];
    this.heartAfterimages = [];
    this.heartArt = { spread: .4, blade: 0 };
    this.combatSeenAt = -1;
    this.enemyMemory = new Map();
    this.victoryTime = 0;
    this.deathClock = 0;
    this.playerMotion = { land: 0, recoil: 0, lean: 0 };
    this.pushMotion = { blend: 0, distance: 0, contact: null, origin: null };
    this.guidanceByLevel = new Map();
    this.guidance = null;
    this.guidanceCue = null;
    this.learned = new Set();
    this.snapAfterIntro = false;
    this.arrivalSeen = new Set();
    this.arrival = null;
    this.cinematicShot = null;
    this.doorShot = null;
    this.doorTransit = null;
    this.arrivalDoor = null;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.canvasRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    this.touchControls = !!globalThis.matchMedia?.('(pointer: coarse)')?.matches;
    const ratio = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 16 / 9;
    this.height = 720;
    this.width = Math.max(320, Math.round(this.height * ratio));
    if (this.canvas.width !== this.width) this.canvas.width = this.width;
    if (this.canvas.height !== this.height) this.canvas.height = this.height;
    this.ctx.imageSmoothingEnabled = false;
    this._clampCamera();
  }

  setLevel(level) {
    this.level = level;
    this.lastState = null;
    this.particles.length = 0;
    this.shakeAmount = 0;
    this.clock = 0;
    this.runDistance = 0;
    this.steamEmission.clear();
    this.previousBoss = null;
    this.bossOpen = 0;
    this.bossHitFlash = 0;
    this.bossStagger = 0;
    this.shellSnapshot = null;
    this.playerAfterimages.length = 0;
    this.heartAfterimages.length = 0;
    this.heartArt = { spread: .4, blade: 0 };
    this.enemyMemory.clear();
    this.combatSeenAt = -1;
    this.victoryTime = 0;
    this.playerMotion = { land: 0, recoil: 0, lean: 0 };
    this.pushMotion = { blend: 0, distance: 0, contact: null, origin: null };
    const guidanceKey = level?.id || 'stage';
    if (!this.guidanceByLevel.has(guidanceKey)) this.guidanceByLevel.set(guidanceKey, this._newGuidance());
    this.guidance = this.guidanceByLevel.get(guidanceKey);
    this.learned = this.guidance.completed;
    this.guidance.lastRope = null;
    this.guidance.releasePrompt = null;
    this.guidanceCue = null;
    this.snapAfterIntro = false;
    const firstArrival = !this.arrivalSeen.has(guidanceKey);
    this.arrivalSeen.add(guidanceKey);
    this.arrival = firstArrival && !level?.boss && !level?.escape ? { age: 0, name: level.name || '', objective: level.arrival || level.objective || '' } : null;
    this.cinematicShot = null;
    this.doorShot = null;
    this.doorTransit = null;
    this.arrivalDoor = null;
    this.camera.zoom = level?.escape ? Math.min(1, this.width / 780) : 1;
    const spawn = level?.spawn || { x: 130, y: 564 };
    this.camera.x = spawn.x - this.width / this.camera.zoom * (level?.escape ? .48 : .34);
    this.camera.y = level?.escape ? 620 - this.height * .84 / this.camera.zoom : level?.boss ? 0 : spawn.y - 540;
    this._clampCamera();
  }

  snapTo(player) {
    if (!player || !this.level) return;
    const target = this._cameraTarget(player);
    this.camera.x = target.x;
    this.camera.y = target.y;
    this.camera.zoom = target.zoom || 1;
    this._clampCamera();
  }

  resetPresentation() {
    this.arrivalSeen.clear();
    this.arrival = null;
    this.cinematicShot = null;
    this.camera.zoom = 1;
  }

  _newGuidance() {
    return { completed: new Set(), observedTime: null, lastRope: null, pendingRelease: false, jumped: false, releasePrompt: null };
  }

  resetGuidance(levelId = this.level?.id) {
    if (!levelId) this.guidanceByLevel.clear();
    else this.guidanceByLevel.delete(levelId);
    if (!levelId || this.level?.id === levelId) {
      this.guidance = this._newGuidance();
      this.learned = this.guidance.completed;
      if (this.level?.id) this.guidanceByLevel.set(this.level.id, this.guidance);
      this.guidanceCue = null;
    }
  }

  toWorld(clientX, clientY) {
    const rect = this.canvasRect;
    const zoom = this.camera.zoom || 1;
    return {
      x: (clientX - rect.left) * this.width / Math.max(1, rect.width) / zoom + this.camera.x,
      y: (clientY - rect.top) * this.height / Math.max(1, rect.height) / zoom + this.camera.y,
    };
  }

  burst(x, y, color = GOLD, count = 10, strength = 1) {
    const amount = Math.min(this.reducedMotion ? 4 : 32, Math.max(0, Math.round(count)));
    const power = clamp(strength, .1, 4);
    for (let i = 0; i < amount; i++) {
      const angle = Math.random() * TAU;
      const speed = (28 + Math.random() * 108) * power;
      this.particles.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 25,
        age: 0, life: .25 + Math.random() * .48, color,
        size: Math.random() > .82 ? 3 : 2,
      });
    }
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
  }

  shake(amount = 3) {
    if (!this.reducedMotion) this.shakeAmount = Math.max(this.shakeAmount, Math.min(9, amount));
  }

  draw(state, dt = 0, options = {}) {
    if (options.ending) {
      this.lastState = state;
      this.reducedMotion = !!options.reducedMotion;
      const ending = options.ending.scene ? options.ending : getEndingFrame(options.ending.elapsed || 0, { reducedMotion: this.reducedMotion });
      renderEnding(this, ending);
      return;
    }
    if (!state?.player || !this.level) return;
    this.lastState = state;
    this.reducedMotion = !!options.reducedMotion;
    const playing = (options.mode || 'playing') === 'playing';
    const pipeTransit = this._pipeTransitPose(state, options.pipeTransit);
    const doorTransit = sampleDoorTransit(options.doorTransit);
    this.doorTransit = doorTransit;
    if (doorTransit?.stage === 'exit') this.arrivalDoor = { ...doorTransit.door };
    if (!doorTransit) this.doorShot = null;
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, .08);
    const animationStep = playing || options.mode === 'dying' || options.mode === 'collapse' ? step : 0;
    const escapePrelude = getEscapePrelude(options.escapePrelude, this.reducedMotion);
    this.deathClock = state.dead ? this.deathClock + step : 0;
    this._updateGuidance(state, options);
    this.clock += animationStep;
    if (this.arrival) this.arrival.age += animationStep;
    this.runDistance += Math.abs(state.player.vx) * animationStep;
    this._bossEffects(state.boss, animationStep);
    this._combatEffects(state, animationStep);
    if (doorTransit) this._followDoor(doorTransit); else this._follow(state.player, this.level.escape ? animationStep : step);
    const cinematic = this._stagedCinematic();
    const boss = this._cinematicBoss(state.boss);
    this.shakeAmount *= Math.exp(-18 * step);
    const shaken = this.reducedMotion || cinematic || doorTransit ? 0 : this.shakeAmount;
    const escapeShake = getEscapeShake(state.escape, this.reducedMotion);
    const shakeX = Math.sin(this.clock * 93) * shaken + escapeShake.x + (escapePrelude?.shakeX || 0);
    const shakeY = Math.cos(this.clock * 71) * shaken * .55 + escapeShake.y + (escapePrelude?.shakeY || 0);
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0b1720';
    ctx.fillRect(0, 0, this.width, this.height);
    this._background();

    ctx.save();
    ctx.translate(shakeX, shakeY);
    ctx.scale(this.camera.zoom || 1, this.camera.zoom || 1);
    ctx.translate(-Math.round(this.camera.x), -Math.round(this.camera.y));
    this._scenery(state);
    this._pitDepth();
    renderEscapeBackdrop(this, state.escape);
    for (const portal of state.portals || []) this._portalFacility(portal, state);
    this._bossBody(boss);
    for (const lift of state.lifts || []) this._liftRails(lift);
    const steamJets = [...(state.steamJets || []), ...(state.boss?.steamJets || []).map(jet => ({ ...jet, danger: true }))];
    for (const jet of steamJets) this._steamSupply(jet);
    for (const joint of state.joints || []) this._chain(joint.a, joint.b, false);
    for (const anchor of state.anchors || []) {
      if (anchor.kind === 'bossCore' || anchor.kind === 'bossMechanism') continue;
      if (this.level.escape && !this._visible(anchor.x, anchor.y - 70, 160, 230)) continue;
      const fixedCrossing = (this.level.escape?.grappleCrossings || (this.level.escape?.finalCrossing ? [this.level.escape.finalCrossing] : [])).some(crossing => crossing.anchorIds?.includes(anchor.id));
      const mountY = this.level.escape ? anchor.y - 122 : Math.max(0, this.camera.y - 12);
      if (this.level.escape && !fixedCrossing) this._object(7, anchor.x + 8, mountY - 7, 118, 14);
      this._chain({ x: anchor.x + 8, y: mountY }, { x: anchor.x + 8, y: anchor.y - 30 }, true);
    }
    for (const body of state.bodies || []) {
      if (body.isStatic && body.kind !== 'door' && body.kind !== 'plate' && body.kind !== 'pipe' && !body.id.startsWith('wall-')) this._body(body);
    }
    this._bossArena(boss);
    for (const conveyor of state.conveyors || []) this._conveyor(conveyor);
    for (const lift of state.lifts || []) this._lift(lift);
    for (const fragile of state.fragiles || []) this._fragile(fragile);
    this._plateWiring(state);
    this._conveyorWiring(state);
    this._powerWiring(state);
    for (const door of state.doors || []) this._door(door);
    if (this.arrivalDoor) this._presentationDoor(this.arrivalDoor, doorTransit?.stage === 'exit' ? doorTransit.open : 1);
    this._exit(state);
    for (const checkpoint of this.level.checkpoints || []) this._checkpoint(checkpoint, state);
    for (const plate of state.plates || []) this._plate(plate);
    for (const body of state.bodies || []) if (!body.isStatic) this._body(body);
    this._bossPistons(boss);
    this._bossDebris(boss);
    renderEscapeHazards(this, state.escape);
    renderEscapePrelude(this, options.escapePrelude);
    this._bossMechanisms(boss);
    for (const enemy of state.enemies || []) this._enemy(getCinematicActor(enemy, cinematic, state.player, this.reducedMotion));
    for (const portal of state.portals || []) this._portal(portal, playing);
    for (const reward of state.rewardPickups || []) this._reward(reward);
    if (!cinematic && !doorTransit) this._puzzleClues(state);
    for (const lever of state.levers || []) if (lever.kind !== 'bossValve') this._lever(lever, state.player, playing && !cinematic, state);
    this._bossNodes(boss);
    for (const jet of steamJets) this._steamJet(jet, animationStep);
    for (const anchor of state.anchors || []) if (anchor.kind !== 'bossCore' && anchor.kind !== 'bossMechanism') this._anchor(anchor, state);
    for (const core of state.collectibles || []) if (!core.collected) this._core(core);
    if (doorTransit) {
      this._doorTraveller(doorTransit);
    } else if (pipeTransit) {
      this._pipeTraveller(pipeTransit);
    } else {
      this._rope(state.rope);
      this._dashAfterimages();
      const falling = state.dead && ['pit', 'fall'].includes(state.death?.source);
      const focus = cinematic?.focus;
      const traveller = falling ? { ...state.player, y: state.player.y + Math.min(180, this.deathClock * this.deathClock * 350), vy: 400, grounded: false }
        : cinematic && focus ? { ...state.player, facing: Math.sign(focus.x - state.player.x) || state.player.facing, vx: 0 } : state.player;
      this._player(traveller, state.rope, state.dead);
      if (!state.dead && !cinematic) this._wrench(state.player, state.combat?.attack);
    }
    this._projectiles(state.combat?.projectiles || []);
    if (!cinematic && !doorTransit) {
      this._enemyWarnings(state.enemies || []);
      this._enemyWeakPoints(state.enemies || []);
      this._bossWarnings(state.boss);
      this._guidedHints(state, playing);
    }
    this._particles(animationStep);
    if (playing && !cinematic && !doorTransit && options.pointer) this._aim(options.pointer, state, options.aimTarget);
    ctx.restore();
    this._atmosphere();
    if (!doorTransit) {
      this._chapterArrival(state);
      this._encounterName(state);
      this._cinematicFrame();
    }
    if (pipeTransit) this._pipeFade(pipeTransit);
    if (doorTransit?.fade > 0) {
      ctx.fillStyle = `rgba(7,15,21,${doorTransit.fade})`; ctx.fillRect(0, 0, this.width, this.height);
    }
    if (escapePrelude?.fade > 0) {
      ctx.fillStyle = `rgba(7,15,21,${escapePrelude.fade})`; ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  _followDoor(transit) {
    const key = `${transit.stage}:${transit.door.id || ''}:${transit.door.x}:${transit.door.y}`;
    if (this.doorShot?.key !== key) this.doorShot = { key, from: { ...this.camera } };
    const zoom = this.level.escape ? Math.min(1, this.width / 780) : 1;
    const targetX = clamp((transit.fromX + transit.door.x) / 2 - this.width / zoom * .46, 0, Math.max(0, this.level.width - this.width / zoom));
    const targetY = this.level.escape ? (this.lastState?.escape?.floorY ?? transit.floorY) - this.height * .84 / zoom : clamp(transit.floorY - 620, 0, 180);
    const blend = this.reducedMotion ? 0 : smooth(transit.progress / .42);
    this.camera.x = mix(this.doorShot.from.x, targetX, blend);
    this.camera.y = mix(this.doorShot.from.y, targetY, blend);
    this.camera.zoom = mix(this.doorShot.from.zoom || 1, zoom, blend);
    this._clampCamera();
  }

  _doorTraveller(transit) {
    const { actor, door } = transit, ctx = this.ctx;
    const player = { x: actor.x, y: actor.y, w: 36, h: 50, grounded: true, vx: actor.facing * actor.speed, vy: 0, facing: actor.facing, pipeTransit: true };
    const pose = getPlayerPose(player, { time: transit.elapsed, distance: actor.distance, pushing: null });
    pose.frame = actor.walking ? [1, 2, 3, 4][Math.floor(actor.distance / 29) % 4] : 0;
    ctx.save();
    if (actor.clipped) { ctx.beginPath(); ctx.rect(door.x - door.w * .33, door.y - door.h / 2 + 25, door.w * .66, door.h - 25); ctx.clip(); }
    ctx.translate(actor.x, actor.floorY); ctx.scale(actor.scale * actor.widthScale, actor.scale); ctx.translate(-actor.x, -actor.floorY);
    this._player(player, null, false, 1, pose);
    ctx.restore();
    if (actor.clipped) {
      ctx.fillStyle = `rgba(7,16,22,${actor.shade})`;
      ctx.fillRect(door.x - door.w * .33, door.y - door.h / 2 + 25, door.w * .66, door.h - 25);
      this._presentationDoor(door, transit.open, true);
    }
  }

  _clampCamera() {
    const zoom = this.camera.zoom || 1;
    this.camera.x = clamp(this.camera.x, 0, Math.max(0, (this.level?.width || 2400) - this.width / zoom));
    if (this.level?.escape) {
      // Vertical rooms continue above and below the starting gallery. Clamp
      // only the outside of the tower, never snap back to a changing floor.
      const minY = Math.min(-420, -this.height * .9 / zoom);
      const maxY = Math.max(minY, (this.level.height || 2500) + 150 - this.height / zoom);
      this.camera.y = clamp(this.camera.y, minY, maxY);
      return;
    }
    // The portrait establishing shot can see above the authored room. The
    // painted distant tower remains behind it, with dialogue over the floor.
    if (this.cinematicShot) return;
    this.camera.y = clamp(this.camera.y, 0, Math.min(180, Math.max(0, (this.level?.height || 900) - this.height)));
  }

  _cameraTarget(player) {
    const maxX = Math.max(0, this.level.width - this.width);
    if (this.level.escape) {
      const target = getEscapeCameraTarget(this.lastState?.escape, this.level.escape, player, this.width, this.height);
      target.x = clamp(target.x, 0, Math.max(0, this.level.width - this.width / target.zoom));
      return target;
    }
    if (this.level.boss) {
      const boss = this.lastState?.boss || this.level.boss;
      if (boss.stage === 'intro' && !this.lastState?.cinematic && this.width < 900 && !this.reducedMotion) {
        const p = clamp(((boss.transitionProgress || 0) - .04) / .76, 0, 1);
        const reveal = Math.pow(Math.sin(Math.PI * p), 1.2);
        const home = player.x - this.width * .34, focus = (boss.camera?.x || boss.x) - this.width / 2;
        return { x: clamp(home + (focus - home) * reveal, 0, maxX), y: 0 };
      }
      const next = (boss.nodes || []).find(node => node.next);
      const focus = boss.stage === 'heart' || boss.stage === 'hatching' || boss.core?.open || boss.staggered ? boss.core.x : next?.x ?? boss.x;
      const offset = Math.abs(focus - player.x) < this.width - 120 ? (focus - player.x) * .45 : clamp(focus - player.x, -this.width * .35, this.width * .35) * .3;
      let composed = player.x + offset - this.width / 2;
      let y = boss.arena?.mode && boss.arena.mode !== 'hall' ? player.y - 520 : 0;
      if (boss.camera?.blend > 0) {
        const blend = clamp(boss.camera.blend, 0, 1) * (this.reducedMotion ? .25 : .8);
        composed += (boss.camera.x - this.width / 2 - composed) * blend;
        y += (boss.camera.y - this.height / 2 - y) * blend;
      }
      return { x: clamp(clamp(composed, player.x - this.width * .82, player.x - this.width * .18), 0, maxX), y: clamp(y, 0, 180) };
    }
    let x = player.x - this.width * .34 + (player.vx || 0) * .1;
    const reveal = (this.lastState?.enemies || []).find(enemy => enemy.intro?.active) || (this.lastState?.enemies || []).find(enemy => enemy.miniboss && enemy.active && !enemy.defeated && Math.abs(enemy.x - player.x) < 600);
    if (reveal && !this.lastState?.cinematic) {
      const strength = this.reducedMotion ? .25 : reveal.intro?.active ? Math.sin(Math.PI * clamp(reveal.intro.progress, 0, 1)) * .9 : this.width < 850 ? .8 : .35;
      x += ((reveal.x + player.x) * .5 - this.width / 2 - x) * strength;
      x = clamp(x, player.x - this.width * .84, player.x - this.width * .16);
    }
    return { x: clamp(x, 0, maxX), y: clamp(player.y - 540, 0, 180) };
  }

  _follow(player, dt) {
    const target = this._cameraTarget(player);
    if (this.level.escape && !this.lastState?.cinematic) {
      if (!(dt > 0)) return;
      const previousZoom = this.camera.zoom || 1;
      const centreX = this.camera.x + this.width / previousZoom / 2;
      const centreY = this.camera.y + this.height / previousZoom / 2;
      const easeX = 1 - Math.exp(-5.6 * dt);
      const rate = target.vertical ? 7.8 : 4.5;
      const easeY = 1 - Math.exp(-rate * dt), easeZoom = 1 - Math.exp(-2.7 * dt);
      this.camera.zoom += (target.zoom - previousZoom) * easeZoom;
      const zoom = this.camera.zoom;
      this.camera.x = mix(centreX, target.x + this.width / target.zoom / 2, easeX) - this.width / zoom / 2;
      this.camera.y = mix(centreY, target.y + this.height / target.zoom / 2, easeY) - this.height / zoom / 2;
      // A physical launch can outrun ordinary camera easing. A generous soft
      // containment band follows that travel without clipping the full rig.
      const top = this.height * .12 / zoom + 72, bottom = this.height * .85 / zoom - 30;
      this.camera.y = clamp(this.camera.y, player.y - bottom, player.y - top);
      this._clampCamera();
      return;
    }
    const scene = this.lastState?.cinematic;
    if (scene) {
      if (this.cinematicShot?.id !== scene.id) {
        this.cinematicShot = { id: scene.id, entry: { ...this.camera }, stage: scene.stage,
          lineIndex: scene.lineIndex, lineAge: 0, weight: 0, returning: false,
          arrivalProgress: scene.stage === 'arrival' ? scene.progress || 0 : 1 };
      }
      const shot = this.cinematicShot, framing = getCinematicFraming(this.lastState, this.width, this.height, this.level);
      const previousLineAge = shot.lineAge;
      if (shot.lineIndex !== scene.lineIndex || shot.stage !== scene.stage) shot.lineAge = 0;
      else shot.lineAge += dt;
      if (scene.stage === 'release' && shot.stage !== 'release') {
        shot.releaseFrom = { ...this.camera }; shot.releaseWeight = shot.weight;
        shot.releaseArrival = shot.arrivalProgress;
        shot.releaseGesture = shot.stage === 'dialogue' ? Math.sin(Math.PI * clamp(previousLineAge / 1.05, 0, 1)) : 0;
      }
      shot.stage = scene.stage; shot.lineIndex = scene.lineIndex; shot.framing = framing;
      const p = smooth(scene.progress || 0);
      shot.weight = scene.stage === 'arrival' ? p : scene.stage === 'release' ? (shot.releaseWeight || 0) * (1 - p) : 1;
      shot.arrivalProgress = scene.stage === 'arrival' ? clamp(scene.progress || 0, 0, 1)
        : scene.stage === 'release' ? mix(shot.releaseArrival ?? 1, 1, p) : 1;
      const from = scene.stage === 'arrival' ? shot.entry : shot.releaseFrom || this.camera;
      const to = scene.stage === 'release' ? { ...target, zoom: 1 } : framing;
      const blend = scene.stage === 'dialogue' ? 1 : p;
      if (this.reducedMotion) {
        // A stable wide shot replaces animated camera travel. One cut back is
        // less disorienting than zooming the whole room for reduced motion.
        const stable = scene.stage === 'release' && p >= 1 ? to : framing;
        this.camera.x = stable.x; this.camera.y = stable.y; this.camera.zoom = stable.zoom || 1;
      } else {
        this.camera.x = mix(from.x, to.x, blend);
        this.camera.y = mix(from.y, to.y, blend);
        this.camera.zoom = mix(from.zoom || 1, to.zoom || 1, blend);
      }
      this._clampCamera();
      return;
    }
    if (this.cinematicShot) {
      const shot = this.cinematicShot;
      if (!shot.returning) { shot.returning = true; shot.returnAge = 0; shot.returnFrom = { ...this.camera }; shot.returnWeight = shot.weight; }
      shot.returnAge += dt;
      const p = this.reducedMotion ? 1 : smooth(shot.returnAge / .45);
      this.camera.x = mix(shot.returnFrom.x, target.x, p);
      this.camera.y = mix(shot.returnFrom.y, target.y, p);
      this.camera.zoom = mix(shot.returnFrom.zoom || 1, 1, p);
      shot.weight = (shot.returnWeight || 0) * (1 - p);
      if (p >= 1) this.cinematicShot = null;
      this._clampCamera();
      return;
    }
    // Finish a reveal by following back to the player, never by cutting the
    // camera to a new position on the first playable frame.
    if (this.snapAfterIntro) this.snapAfterIntro = false;
    const easeX = 1 - Math.exp(-5.6 * dt);
    const easeY = 1 - Math.exp(-3.8 * dt);
    this.camera.x += (target.x - this.camera.x) * easeX;
    this.camera.y += (target.y - this.camera.y) * easeY;
    this._clampCamera();
  }

  _visible(x, y, w = 80, h = 80) {
    const zoom = this.camera.zoom || 1;
    return x + w / 2 >= this.camera.x - 80 && x - w / 2 <= this.camera.x + this.width / zoom + 80 &&
      y + h / 2 >= this.camera.y - 80 && y - h / 2 <= this.camera.y + this.height / zoom + 80;
  }

  _cinematicBoss(boss) {
    const scene = this.lastState?.cinematic;
    if (!boss || !scene || scene.actorId !== boss.id) return boss;
    const p = smooth(this.cinematicShot?.arrivalProgress ?? (scene.stage === 'arrival' ? scene.progress || 0 : 1));
    const lift = scene.kind === 'bossIntro' && !this.reducedMotion ? (1 - p) * 68 : 0;
    return { ...boss, cinematicActivation: p,
      // The hammer, wrist and hydraulic links share this same arrival pose.
      // The huge floor-mounted housing stays bolted to its real support.
      pistons: (boss.pistons || []).map(piston => lift ? { ...piston, y: piston.y - lift } : piston) };
  }

  _cinematicActorMotion(actor) {
    const scene = this.lastState?.cinematic;
    if (!scene || scene.actorId !== actor.id) return null;
    const speaking = scene.speaker !== '수리공';
    const lineAge = this.cinematicShot?.lineAge || 0;
    const gesture = this.reducedMotion || !speaking ? 0 : scene.stage === 'dialogue' ? Math.sin(Math.PI * clamp(lineAge / 1.05, 0, 1))
      : scene.stage === 'release' ? this.cinematicShot?.releaseGesture || 0 : 0;
    return { ...actor.cinematicPose, gesture, speaking };
  }

  _stagedCinematic() {
    const scene = this.lastState?.cinematic;
    return scene ? { ...scene, arrivalProgress: this.cinematicShot?.arrivalProgress ?? 1 } : null;
  }

  _background() {
    const ctx = this.ctx;
    const theme = this.level.theme;
    const boss = this.lastState?.boss;
    const rooftop = boss?.arena?.mode === 'rooftop' || boss?.phase >= 3;
    const roofBlend = rooftop ? boss.defeated ? clamp(1 - this.victoryTime / 2, 0, 1) : boss.stage === 'ascending' ? clamp(boss.transitionProgress, 0, 1) : 1 : 0;
    const openSky = this.level.id === 'heart' || theme === 'observatory';
    const image = openSky ? this.assets.roof : this.assets.interior;
    if (ready(image)) {
      const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
      const scale = Math.max(this.width / iw, this.height / ih) * 1.2;
      const w = iw * scale, h = ih * scale;
      const maxTravel = Math.max(0, this.level.width - this.width) * .1;
      const parallaxX = this.level.escape ? Math.sin(this.camera.x / 2450) * (w - this.width) * .43 : this.camera.x * .1 - maxTravel * .5;
      const x = clamp((this.width - w) / 2 - parallaxX, this.width - w, 0);
      const y = clamp((this.height - h) * .4 - this.camera.y * (this.level.escape ? .14 : .06), this.height - h, 0);
      ctx.drawImage(image, Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h));
      if (roofBlend > 0 && ready(this.assets.roof) && image !== this.assets.roof) {
        const roof = this.assets.roof, rw = roof.naturalWidth || roof.width, rh = roof.naturalHeight || roof.height;
        const rs = Math.max(this.width / rw, this.height / rh) * 1.2, width = rw * rs, height = rh * rs;
        const rx = clamp((this.width - width) / 2 - parallaxX, this.width - width, 0);
        const ry = clamp((this.height - height) * .4 - this.camera.y * .06, this.height - height, 0);
        ctx.save(); ctx.globalAlpha = roofBlend; ctx.drawImage(roof, Math.round(rx), Math.round(ry), Math.ceil(width), Math.ceil(height)); ctx.restore();
      }
      if (theme === 'escape' && ready(this.assets.roof)) {
        const player = this.lastState?.player;
        const crossing = this.level.escape.finalCrossing;
        const outdoors = crossing ? smooth(((player?.x || 0) - crossing.from + 350) / 1000) * clamp((1000 - (player?.y || 0)) / 380, 0, 1) : 0;
        const daylight = Math.max(outdoors, smooth(((player?.x || 0) - ((this.level.exit?.x || this.level.width) - 1650)) / 1300));
        if (daylight > 0) {
          const roof = this.assets.roof, rw = roof.naturalWidth || roof.width, rh = roof.naturalHeight || roof.height;
          const rs = Math.max(this.width / rw, this.height / rh) * 1.1, width = rw * rs, height = rh * rs;
          ctx.save(); ctx.globalAlpha = daylight;
          ctx.drawImage(roof, Math.round((this.width - width) * .5), Math.round((this.height - height) * .5), Math.ceil(width), Math.ceil(height)); ctx.restore();
        }
      }
      if (this.level.boss && this.victoryTime > 0) {
        // These lights sit on windows in the painted distant city. They return
        // one circuit at a time after the shared control signal is released.
        const windows = [[195,281],[204,310],[240,216],[248,220],[241,301],[264,279],[280,195],[287,194],[294,230],[300,235],[305,266],[319,244],[329,233],[354,274],[359,295],[395,270]];
        for (let i = 0; i < windows.length; i++) {
          const light = clamp((this.victoryTime - .12 * i) * 1.8, 0, 1);
          if (!light) continue;
          const wx = x + windows[i][0] / 1672 * w, wy = y + windows[i][1] / 941 * h;
          this._glow(wx, wy, 8 * scale, `rgba(222,209,139,${light * .16})`);
          ctx.fillStyle = `rgba(243,222,153,${light * .85})`;
          ctx.fillRect(Math.round(wx), Math.round(wy), Math.max(1, Math.round(2 * scale)), Math.max(2, Math.round(4 * scale)));
        }
      }
    }
    // A quiet painted background allows the solid stage to remain legible.
    ctx.fillStyle = openSky ? 'rgba(7,20,28,.22)' : 'rgba(5,17,25,.24)';
    ctx.fillRect(0, 0, this.width, this.height);
    if (this.level.escape) {
      const depth = clamp(((this.lastState?.player?.y || 0) - 720) / 900, 0, 1);
      ctx.fillStyle = `rgba(49,39,25,${depth * .12})`; ctx.fillRect(0, 0, this.width, this.height);
    }
    const depth = ctx.createLinearGradient(0, this.height * .42, 0, this.height);
    depth.addColorStop(0, 'rgba(7,18,25,0)');
    depth.addColorStop(1, 'rgba(4,12,18,.60)');
    ctx.fillStyle = depth;
    ctx.fillRect(0, 0, this.width, this.height);
    if (this.level.theme === 'freight' || this.level.theme === 'boiler') {
      ctx.fillStyle = this.level.theme === 'freight' ? 'rgba(121,76,38,.055)' : 'rgba(53,119,111,.065)';
      ctx.fillRect(0, 0, this.width, this.height);
    }
    if (theme === 'foundry') {
      const furnace = ctx.createLinearGradient(0, this.height * .45, 0, this.height);
      furnace.addColorStop(0, 'rgba(158,74,32,0)');
      furnace.addColorStop(1, 'rgba(163,79,37,.17)');
      ctx.fillStyle = furnace; ctx.fillRect(0, 0, this.width, this.height);
      // Distant furnace sparks stay behind every collidable surface.
      for (let i = 0; i < 19; i++) {
        const drift = this.reducedMotion ? i * 19 : (this.clock * (9 + i % 6) + i * 43) % 370;
        const x = ((i * 173 + hash(i) * 91 - this.camera.x * .16) % (this.width + 70) + this.width + 70) % (this.width + 70) - 35;
        ctx.fillStyle = `rgba(205,134,74,${Math.max(0, .32 - drift / 1300)})`;
        ctx.fillRect(Math.round(x), Math.round(this.height - drift), 2, i % 4 ? 2 : 3);
      }
    } else if (theme === 'observatory') {
      // Keep the painted open arches, with a cooler hour over the distant city.
      ctx.fillStyle = 'rgba(13,36,61,.30)'; ctx.fillRect(0, 0, this.width, this.height);
    }
    if (this.level.sideRoom) {
      this._glow(this.width * .54, this.height * .62, this.width * .68, 'rgba(151,110,60,.11)');
      ctx.fillStyle = 'rgba(12,28,31,.07)'; ctx.fillRect(0, 0, this.width, this.height);
    }
    if (roofBlend > 0) { ctx.fillStyle = `rgba(15,38,58,${roofBlend * .12})`; ctx.fillRect(0, 0, this.width, this.height); }
  }

  _object(index, x, y, w, h, angle = 0) {
    const image = this.assets.objects;
    const frame = this.assets.objectsMeta?.cellFrames?.[index];
    if (!ready(image) || !frame) return;
    const source = frame.sourceRect, bounds = frame.opaqueBounds;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (angle) ctx.rotate(angle);
    ctx.drawImage(image, source[0] + bounds[0], source[1] + bounds[1], bounds[2], bounds[3], -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  _mechanism(index, x, y, w, h, angle = 0, mirror = false) {
    const image = this.assets.mechanisms;
    const frame = this.assets.mechanismsMeta?.cellFrames?.[index];
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (angle) ctx.rotate(angle);
    if (mirror) ctx.scale(-1, 1);
    if (ready(image) && frame) {
      const source = frame.sourceRect, bounds = frame.opaqueBounds;
      ctx.drawImage(image, source[0] + bounds[0], source[1] + bounds[1], bounds[2], bounds[3], -w / 2, -h / 2, w, h);
    } else {
      // Loading fallback only; the full atlas is preloaded by the game.
      ctx.fillStyle = '#2b393c';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = '#aa9465';
      ctx.fillRect(-w / 2, -h / 2, w, 2);
    }
    ctx.restore();
  }

  _bossSprite(index, x, y, w, h, angle = 0, mirror = false) {
    const image = this.assets.boss, frame = this.assets.bossMeta?.cellFrames?.[index];
    const ctx = this.ctx;
    ctx.save(); ctx.translate(Math.round(x), Math.round(y));
    if (angle) ctx.rotate(angle);
    if (mirror) ctx.scale(-1, 1);
    if (ready(image) && frame) {
      const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
      ctx.drawImage(image, sx + bx, sy + by, bw, bh, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = '#233238'; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = '#a18b5d'; ctx.lineWidth = 2; ctx.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
    }
    ctx.restore();
  }

  _atlasSprite(key, index, x, y, w, h, angle = 0, mirror = false, anchor = null) {
    const image = this.assets[key], frame = this.assets[`${key}Meta`]?.cellFrames?.[index];
    if (!ready(image) || !frame) return;
    const source = frame.sourceRect, bounds = frame.opaqueBounds;
    const ctx = this.ctx, origin = anchor || [.5, .5];
    ctx.save(); ctx.translate(Math.round(x), Math.round(y));
    if (angle) ctx.rotate(angle);
    if (mirror) ctx.scale(-1, 1);
    ctx.drawImage(image, source[0] + bounds[0], source[1] + bounds[1], bounds[2], bounds[3], -w * origin[0], -h * origin[1], w, h);
    ctx.restore();
  }

  _controlMark(x, y, size, color) {
    const ctx = this.ctx;
    ctx.save(); ctx.translate(Math.round(x), Math.round(y));
    ctx.strokeStyle = '#132029'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, size * .42, 0, TAU); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = color; ctx.fillRect(-1, -size * .34, 2, size * .42);
    ctx.fillRect(-size * .19, size * .05, size * .2, 2);
    ctx.fillRect(-2, -2, 4, 4);
    ctx.restore();
  }

  _updatePushMotion(state, dt) {
    const player = state.player, motion = this.pushMotion;
    if (!player || !motion) return;
    const constrained = state.dead || !player.grounded || state.rope || state.combat?.attack
      || state.combat?.dash?.active || state.inputLocked || state.cinematic || player.pipeTransit;
    if (constrained) {
      motion.blend = 0; motion.distance = 0; motion.contact = null;
      motion.origin = { x: player.x, y: player.y };
      return;
    }
    const pushing = player.pushing;
    const dx = player.x - (motion.origin?.x ?? player.x), dy = player.y - (motion.origin?.y ?? player.y);
    if (pushing) {
      if (motion.contact?.bodyId !== pushing.bodyId || motion.contact?.direction !== pushing.direction) {
        motion.blend = 0; motion.distance = 0;
      } else if (Math.abs(dx) < 80) motion.distance += Math.abs(dx);
      motion.contact = { ...pushing, contact: { ...pushing.contact },
        upperContact: { ...pushing.upperContact }, lowerContact: { ...pushing.lowerContact } };
    } else if (motion.contact) {
      // Once released, the hands withdraw with the repairer. Keeping their
      // old world targets would stretch an arm behind a retreating player.
      for (const key of ['contact', 'upperContact', 'lowerContact']) {
        motion.contact[key].x += dx; motion.contact[key].y += dy;
      }
      motion.contact.speed = 0;
    }
    motion.origin = { x: player.x, y: player.y };
    // The pose eases this short phase itself. A fixed handoff prevents a
    // first-frame exponential lurch and finishes the release cleanly.
    motion.blend = pushing ? Math.min(1, motion.blend + dt / .14) : Math.max(0, motion.blend - dt / .16);
    if (!pushing && motion.blend === 0) { motion.contact = null; motion.distance = 0; }
  }

  _combatEffects(state, dt) {
    this._updatePushMotion(state, dt);
    this.playerMotion.land *= Math.exp(-15 * dt);
    this.playerMotion.recoil *= Math.exp(-18 * dt);
    this.playerMotion.flight = state.player?.grounded ? 0 : Math.min(1, (this.playerMotion.flight || 0) + dt / .11);
    const lean = clamp((state.player?.vx || 0) / 300, -1, 1) * .05;
    this.playerMotion.lean += (lean - this.playerMotion.lean) * (1 - Math.exp(-12 * dt));
    if (state.boss?.defeated) this.victoryTime += dt;
    const age = list => {
      for (const item of list) item.life -= dt;
      return list.filter(item => item.life > 0);
    };
    this.playerAfterimages = age(this.playerAfterimages);
    this.heartAfterimages = age(this.heartAfterimages);
    if (this.reducedMotion) {
      this.playerAfterimages.length = 0; this.heartAfterimages.length = 0;
    } else if (dt > 0) {
      if (state.combat?.dash?.active) this.playerAfterimages.push({ ...state.player, life: .14 });
      const boss = state.boss;
      if (['heart', 'crown'].includes(boss?.stage) && boss.attackState === 'active' && ['dive', 'orbit'].includes(boss.pattern)) {
        this.heartAfterimages.push({ ...boss, core: { ...boss.core }, life: .15 });
      }
      if (this.playerAfterimages.length > 5) this.playerAfterimages.shift();
      if (this.heartAfterimages.length > 4) this.heartAfterimages.shift();
    }
    if (state.time === this.combatSeenAt) return;
    this.combatSeenAt = state.time;
    const hits = new Map((state.events || []).filter(event => event.type === 'enemyHit' || event.type === 'enemyStomp').map(event => [event.targetId || event.id, event]));
    const shots = new Map((state.events || []).filter(event => event.type === 'enemyAttack' && event.kind === 'shot').map(event => [event.id, event]));
    for (const enemy of state.enemies || []) {
      const previous = this.enemyMemory.get(enemy.id), hit = hits.get(enemy.id), shot = shots.get(enemy.id);
      const deltaX = Number.isFinite(previous?.x) ? enemy.x - previous.x : 0;
      const damaged = previous && enemy.hp < previous.hp;
      if (damaged && !hit) {
        this.burst(enemy.x, enemy.y, enemy.defeated ? '#9ed0ba' : '#dfbb7c', enemy.defeated ? 11 : 5, enemy.miniboss ? .8 : .45);
      }
      this.enemyMemory.set(enemy.id, {
        hp: enemy.hp, defeated: enemy.defeated,
        recoil: hit || damaged ? clamp(hit?.strength || 1, .5, 1.6) : (previous?.recoil || 0) * Math.exp(-16 * dt),
        direction: hit?.direction || enemy.impactFacing || previous?.direction || -enemy.facing,
        kind: hit?.hitKind || (hit?.type === 'enemyStomp' ? 'stomp' : previous?.kind),
        x: enemy.x, distance: (previous?.distance || 0) + (Math.abs(deltaX) < 140 ? Math.abs(deltaX) : 0),
        shotTime: shot ? shot.time ?? state.time : previous?.shotTime,
        shotX: shot?.x ?? previous?.shotX, shotY: shot?.y ?? previous?.shotY,
      });
    }
    for (const event of state.events || []) {
      if (event.type === 'parry') this.burst(event.x, event.y, '#e5f1d7', 9, .7);
      else if (event.type === 'armorHit') this.burst(event.x, event.y, '#b8a888', 5, .35);
      else if (event.type === 'land') this.playerMotion.land = clamp(event.strength || .4, .15, 1);
      else if (event.type === 'playerHit') this.playerMotion.recoil = 1;
      else if (event.type === 'enemyHit') {
        if (event.hitKind !== 'stomp') this._impactSparks(event);
        if (event.combo === 3 && event.hitKind !== 'stomp') this.shake(1.6);
      } else if (event.type === 'enemyStomp') {
        this._impactSparks({ ...event, hitKind: 'stomp' });
        this.particles.push({ kind: 'impact-ring', x: event.x, y: event.y, vx: 0, vy: 0, age: 0, life: .28, color: event.kind === 'stun' ? '#e3c28b' : '#c4e3c5', size: 28, gravity: 0, strength: event.strength || 1 });
        this.playerMotion.land = .9;
        this.shake(event.kind === 'stun' ? 2.2 : 1.4);
      }
      if (event.type === 'reward') {
        const touch = this.touchControls;
        this.particles.push({ kind: 'reward-cue', x: event.x, y: event.y - 34, vx: 0, vy: -9, age: 0, life: 1.7, color: '#d3e5c8', size: 1, gravity: 0, text: event.kind === 'repair' ? touch ? '수리 +2' : 'H  +2' : '◇ +1' });
        if (this.particles.length > 120) this.particles.shift();
      }
    }
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
  }

  _impactSparks(event) {
    if (!Number.isFinite(event.x) || !Number.isFinite(event.y) || !this._visible(event.x, event.y, 180, 180)) return;
    const stomp = event.hitKind === 'stomp', force = clamp(event.strength || 1, .4, 1.6);
    const amount = this.reducedMotion ? 3 : Math.round(7 + force * 5);
    const direction = event.direction || 1, base = stomp ? -Math.PI / 2 : direction > 0 ? 0 : Math.PI;
    for (let i = 0; i < amount; i++) {
      const angle = base + (hash(i + event.x, event.y + this.clock) - .5) * (stomp ? 2.5 : 2.1);
      const speed = (90 + hash(i + 27, event.x) * 130) * force;
      this.particles.push({ kind: 'hit-spark', x: event.x, y: event.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - (stomp ? 0 : 35), age: 0, life: .10 + hash(i, event.y) * .16, color: i % 3 ? '#e4b67a' : '#f4edcc', size: 2, gravity: 380, drag: 3, strength: force });
    }
    if (!this.reducedMotion) this.particles.push({ kind: 'hit-flare', x: event.x, y: event.y, vx: 0, vy: 0, age: 0, life: .075, color: '#f5edca', size: 12 + force * 6, gravity: 0, angle: stomp ? Math.PI / 2 : -.2 * direction });
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
  }

  _enemy(enemy) {
    if (!this._visible(enemy.x, enemy.y, enemy.w + 80, enemy.h + 100)) return;
    this._enemyCargo(enemy);
    const ctx = this.ctx, kind = enemy.kind || enemy.type;
    if (kind === 'warden') { this._warden(enemy); return; }
    const memory = this.enemyMemory.get(enemy.id);
    const key = kind === 'walker' || kind === 'turret' ? 'groundDefenders' : 'airDefenders';
    const meta = this.assets[`${key}Meta`], image = this.assets[key];
    const chassis = enemy.chassis || enemy;
    let floorY = chassis.y + chassis.h / 2;
    if (enemy.defeated && (kind === 'drone' || kind === 'observer')) {
      const below = (this.level.solids || []).filter(body => enemy.x >= body.x - body.w / 2 && enemy.x <= body.x + body.w / 2 && body.y - body.h / 2 >= enemy.y + enemy.h / 2 - 2).sort((a, b) => a.y - a.h / 2 - (b.y - b.h / 2))[0];
      const floor = below ? below.y - below.h / 2 : this.level.height + 100;
      floorY = Math.min(floor, floorY + 450 * Math.pow(enemy.offlineTime || 0, 2));
    }
    const shotAge = Number.isFinite(memory?.shotTime) ? (this.lastState?.time ?? this.clock) - memory.shotTime : Infinity;
    const pose = getDefenderPose(enemy, { floorY, distance: memory?.distance || 0, shotAge, time: this.lastState?.time ?? this.clock,
      hitRecoil: memory?.recoil || 0, impactDirection: memory?.direction || 0, reducedMotion: this.reducedMotion,
      cinematic: this._cinematicActorMotion(enemy) }, meta);
    ctx.save();
    ctx.translate(pose.origin.x, pose.origin.y); ctx.scale(pose.facing, 1);
    if (!pose.flying || pose.dead) {
      ctx.fillStyle = 'rgba(3,10,14,.35)'; ctx.beginPath(); ctx.ellipse(0, 1, pose.w * .44, 3, 0, 0, TAU); ctx.fill();
    }
    if (ready(image) && pose.frame) {
      this._defenderFrame(image, pose);
      if (pose.flash > 0 && pose.muzzle) {
        const x = Number.isFinite(memory?.shotX) ? (memory.shotX - enemy.x) * pose.facing : pose.muzzle.x;
        const y = Number.isFinite(memory?.shotY) ? memory.shotY - pose.floor : pose.muzzle.y;
        const angle = Math.atan2((enemy.target?.y ?? pose.floor + y) - (pose.floor + y), ((enemy.target?.x ?? enemy.x + pose.facing * 200) - (enemy.x + x * pose.facing)) * pose.facing);
        ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.globalAlpha = pose.flash;
        ctx.fillStyle = '#f5d99b'; ctx.beginPath(); ctx.moveTo(-2, -2); ctx.lineTo(6, -4); ctx.lineTo(13, 0); ctx.lineTo(6, 4); ctx.lineTo(-2, 2); ctx.closePath(); ctx.fill(); ctx.restore();
      }
    }
    ctx.restore();
  }

  _enemyCargo(enemy) {
    const cargo = enemy.cargoDrop;
    if (!cargo || !['carried', 'separating'].includes(cargo.phase)) return;
    // At release the Matter prop owns both position and drawing. Never leave
    // a second crate attached to the wreck for even one display frame.
    if ((this.lastState?.bodies || []).some(body => body.id === (cargo.bodyId || cargo.id))) return;
    this._body({ ...cargo, kind: 'crate', isStatic: false });
    const opening = cargo.phase === 'separating' ? smooth(cargo.progress || 0) : 0;
    const ctx = this.ctx, half = cargo.w * .37, bottom = cargo.h / 2;
    ctx.save(); ctx.translate(cargo.x, cargo.y); ctx.rotate(cargo.angle || 0);
    for (const side of [-1, 1]) {
      const x = side * half, outer = x + side * opening * 8;
      ctx.lineCap = 'square'; ctx.strokeStyle = '#142127'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x, bottom - 8); ctx.lineTo(outer, bottom + 7);
      ctx.lineTo(outer - side * (7 - opening * 4), bottom + 7 + opening * 3); ctx.stroke();
      ctx.strokeStyle = '#b09b68'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, bottom - 8); ctx.lineTo(outer, bottom + 7);
      ctx.lineTo(outer - side * (7 - opening * 4), bottom + 7 + opening * 3); ctx.stroke();
      ctx.fillStyle = '#d5bd82'; ctx.fillRect(x - 2, bottom - 10, 4, 4);
    }
    ctx.restore();
  }

  _defenderFrame(image, pose) {
    const ctx = this.ctx, frame = pose.frame;
    if (pose.dead) {
      if (pose.wreckBlend < 1) {
        ctx.save(); ctx.globalAlpha *= 1 - pose.wreckBlend;
        this._defenderRig(image, pose, pose.unit.frames.idle); ctx.restore();
      }
      if (pose.wreckBlend > 0) {
        ctx.save(); ctx.globalAlpha *= pose.wreckBlend;
        this._defenderPart(image, { sourceRect: frame.sourceRect, pivot: frame.pivot }, { x: 0, y: 0 }, pose.scale); ctx.restore();
      }
      return;
    }
    this._defenderRig(image, pose, frame);
  }

  _defenderPart(image, part, point, scale, angle = 0) {
    const [sx, sy, sw, sh] = part.sourceRect, [px, py] = part.pivot, ctx = this.ctx;
    ctx.save(); ctx.translate(point.x, point.y); if (angle) ctx.rotate(angle); ctx.scale(scale, scale);
    ctx.drawImage(image, sx, sy, sw, sh, sx - px, sy - py, sw, sh); ctx.restore();
  }

  _defenderRig(image, pose, frame) {
    const ctx = this.ctx, scale = pose.scale;
    const [sx, sy, sw, sh] = frame.sourceRect, [px, py] = frame.pivot;
    const draw = (x, y, w, h) => {
      if (w > 0 && h > 0) ctx.drawImage(image, x, y, w, h, (x - px) * scale, (y - py) * scale, w * scale, h * scale);
    };
    if (pose.legs.length) {
      for (const leg of pose.legs) this._defenderPart(image, leg.part, leg.point, scale, leg.angle);
      ctx.save(); ctx.translate(pose.bodyOffset.x, pose.bodyOffset.y);
      if (pose.frameName === 'recover') {
        const rest = pose.unit.frames.idle, [rx, ry, rw] = rest.sourceRect;
        ctx.save();
        ctx.drawImage(image, rx, ry, rw, pose.unit.bodyCutY - ry, (rx - rest.pivot[0]) * scale, (ry - rest.pivot[1]) * scale, rw * scale, (pose.unit.bodyCutY - ry) * scale); ctx.restore();
        ctx.globalAlpha *= pose.recoverBlend;
      }
      draw(sx, sy, sw, pose.unit.bodyCutY - sy); ctx.restore(); return;
    }
    if (pose.wings.length) {
      for (const wing of pose.wings) this._defenderPart(image, wing.part, wing.point, wing.scale, wing.angle);
      this._defenderPart(image, pose.unit.body, { x: 0, y: 0 }, scale);
      // The source exposed frame includes its own folded arms. Reuse only its
      // native lid, keeping the core and bearings from the registered body.
      // A mechanical centre-out reveal keeps the machine opaque throughout.
      const opening = pose.openBlend, half = pose.unit.capOpen.sourceRect[2] * scale * opening / 2;
      if (opening < 1) {
        ctx.save();
        if (opening > 0) { ctx.beginPath(); ctx.rect(-pose.w, -pose.h - 5, pose.w - half, pose.h); ctx.rect(half, -pose.h - 5, pose.w - half, pose.h); ctx.clip(); }
        this._defenderPart(image, pose.unit.capClosed, { x: 0, y: 0 }, scale); ctx.restore();
      }
      if (opening > 0) {
        ctx.save(); ctx.beginPath(); ctx.rect(-half, -pose.h - 5, half * 2, pose.h); ctx.clip();
        this._defenderPart(image, pose.unit.capOpen, { x: 0, y: 0 }, scale); ctx.restore();
      }
      for (const bearing of pose.unit.bearings) this._defenderPart(image, bearing, { x: 0, y: 0 }, scale);
      for (let i = pose.charges; i < pose.unit.capacitors.length; i++) {
        const slot = pose.unit.capacitors[i], [x, y, w, h] = slot.sourceRect;
        const [rx, ry] = pose.unit.rigPivot;
        ctx.drawImage(image, x, y, w, h, (slot.center[0] - rx - w / 2) * scale, (slot.center[1] - ry - h / 2) * scale, w * scale, h * scale);
      }
      return;
    }
    if (frame.blade) {
      const part = frame.blade;
      this._defenderPart(image, part, { x: (part.pivot[0] - px) * scale, y: (part.pivot[1] - py) * scale }, scale, pose.bladeAngle);
      draw(sx, pose.unit.bodyCutY, sw, sy + sh - pose.unit.bodyCutY); return;
    }
    const barrel = frame.barrel;
    if (!barrel || !pose.muzzle) { draw(sx, sy, sw, sh); return; }
    // The receiver remains part of the body; only the native painted barrel
    // slides. Its front is omitted from the body crop so no second gun remains
    // underneath the registered muzzle or its event-driven kickback.
    const [cx, cy, cw, ch] = barrel.cutout;
    draw(sx, sy, sw, cy - sy); draw(sx, cy, cx - sx, ch);
    draw(cx + cw, cy, sx + sw - cx - cw, ch); draw(sx, cy + ch, sw, sy + sh - cy - ch);
    const [bx, by, bw, bh] = barrel.sourceRect, [mx, my] = barrel.muzzle;
    const kick = pose.recoil * 2 + pose.barrelCocking;
    ctx.drawImage(image, bx, by, bw, bh,
      pose.muzzle.x - kick + (bx - mx) * scale, pose.muzzle.y + (by - my) * scale, bw * scale, bh * scale);
  }

  _wardenPart(name, point, scale, angle = 0, widthScale = 1) {
    const part = this.assets.wardenMeta?.parts?.[name], image = this.assets.warden;
    if (!part || !ready(image)) return false;
    const [sx, sy, sw, sh] = part.sourceRect, [px, py] = part.pivot, ctx = this.ctx;
    ctx.save(); ctx.translate(point.x, point.y); if (angle) ctx.rotate(angle); ctx.scale(scale * widthScale, scale);
    ctx.drawImage(image, sx, sy, sw, sh, sx - px, sy - py, sw, sh); ctx.restore();
    return true;
  }

  _wardenLink(name, from, to, widthScale = 1) {
    const part = this.assets.wardenMeta?.parts?.[name];
    if (!part) return;
    const dx = part.tip[0] - part.pivot[0], dy = part.tip[1] - part.pivot[1];
    const tx = to.x - from.x, ty = to.y - from.y;
    const scale = Math.hypot(tx, ty) / Math.max(1, Math.hypot(dx, dy));
    const [sx, sy, sw, sh] = part.sourceRect, ctx = this.ctx;
    ctx.save(); ctx.translate(from.x, from.y); ctx.rotate(Math.atan2(ty, tx)); ctx.scale(scale, scale * widthScale); ctx.rotate(-Math.atan2(dy, dx));
    ctx.drawImage(this.assets.warden, sx, sy, sw, sh, sx - part.pivot[0], sy - part.pivot[1], sw, sh); ctx.restore();
  }

  _wardenTorso(pose) {
    const image = this.assets.warden, meta = this.assets.wardenMeta, ctx = this.ctx;
    const frame = meta.parts[pose.open ? 'torsoOpen' : 'torsoClosed'];
    const [sx, sy, sw, sh] = frame.sourceRect, [px, py] = frame.pivot;
    const cutY = frame.bodyStartY, scale = pose.torsoScale;
    // The painted lid is deliberately omitted from this crop. The same lid
    // is drawn once below, registered to the full physical stomp surface.
    ctx.drawImage(image, sx, cutY, sw, sy + sh - cutY,
      pose.torso.x + (sx - px) * pose.torsoScaleX, pose.torso.y + (cutY - py) * scale, sw * pose.torsoScaleX, (sy + sh - cutY) * scale);
    const cap = meta.parts.cap, [cx, cy, cw, ch] = cap.sourceRect;
    const scaleX = pose.cap.width / (cap.contactX[1] - cap.contactX[0]);
    ctx.drawImage(image, cx, cy, cw, ch,
      pose.cap.x + (cx - cap.pivot[0]) * scaleX, pose.cap.y + (cy - cap.pivot[1]) * scale, cw * scaleX, ch * scale);
  }

  _warden(enemy) {
    const ctx = this.ctx, meta = this.assets.wardenMeta, memory = this.enemyMemory.get(enemy.id);
    const shotAge = Number.isFinite(memory?.shotTime) ? (this.lastState?.time ?? this.clock) - memory.shotTime : Infinity;
    const pose = getWardenPose(enemy, { distance: memory?.distance || 0, shotAge, reducedMotion: this.reducedMotion,
      cinematic: this._cinematicActorMotion(enemy) }, meta);
    ctx.save(); ctx.translate(pose.origin.x, pose.origin.y); ctx.scale(pose.facing, 1);
    ctx.fillStyle = '#030b104f'; ctx.beginPath(); ctx.ellipse(0, 1, pose.w * .43, 3, 0, 0, TAU); ctx.fill();
    if (!ready(this.assets.warden) || !meta?.parts) {
      ctx.fillStyle = '#14252c'; for (const leg of pose.legs) ctx.fillRect(leg.foot.x - 7, -20, 14, 20);
      ctx.fillStyle = '#264a4e'; ctx.fillRect(-34, -pose.h + 8, 68, 44);
      ctx.fillStyle = '#b6985b'; ctx.fillRect(-pose.w / 2, -pose.h, pose.w, 8);
      ctx.fillStyle = '#dba64b'; ctx.fillRect(24, -pose.h + 16, 6, 7); ctx.restore(); return;
    }
    if (pose.wreck < 1) {
      ctx.save(); ctx.globalAlpha = 1 - pose.wreck;
      for (const leg of pose.legs) {
        ctx.save(); if (leg.rear) ctx.globalAlpha *= .78;
        this._wardenLink('upperLeg', leg.hip, leg.knee, leg.widthScale);
        this._wardenPart('lowerLegBoot', leg.foot, leg.lowerScale, leg.angle, leg.widthScale);
        ctx.restore();
      }
      this._wardenTorso(pose);
      this._wardenLink('ramArm', pose.shoulder, pose.armTip);
      ctx.restore();
    }
    if (pose.wreck > 0) {
      ctx.save(); ctx.globalAlpha = pose.wreck;
      const wreck = meta.parts.wreck;
      this._wardenPart('wreck', { x: 0, y: 0 }, (wreck.logicalWidth || 112) * pose.w / 104 / wreck.sourceRect[2]);
      ctx.restore();
    }
    if (pose.flash > 0) {
      const x = Number.isFinite(memory?.shotX) ? (memory.shotX - enemy.x) * pose.facing : pose.muzzle.x;
      const y = Number.isFinite(memory?.shotY) ? memory.shotY - pose.floor : pose.muzzle.y;
      const angle = Math.atan2((enemy.target?.y ?? pose.floor + y) - (pose.floor + y), ((enemy.target?.x ?? enemy.x + pose.facing * 200) - (enemy.x + x * pose.facing)) * pose.facing);
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.globalAlpha = pose.flash;
      ctx.fillStyle = '#f6dd9e'; ctx.beginPath(); ctx.moveTo(-2, -3); ctx.lineTo(8, -5); ctx.lineTo(17, 0); ctx.lineTo(8, 5); ctx.lineTo(-2, 3); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }

  _enemyWarnings(enemies) {
    const ctx = this.ctx;
    for (const enemy of enemies) {
      const warning = enemy.warning;
      if (!warning || enemy.defeated || !this._visible(enemy.x, enemy.y, 450, 300)) continue;
      const kind = enemy.kind || enemy.type, warden = kind === 'warden';
      const fromMuzzle = warning.kind === 'shot' && ['warden', 'turret', 'observer'].includes(kind);
      const origin = fromMuzzle ? { x: enemy.x + (enemy.facing < 0 ? -1 : 1) * (enemy.w / 2 + 8), y: enemy.y - (warden ? 8 : 3) } : warning;
      const dx = warning.toX - origin.x, dy = warning.toY - origin.y;
      const length = Math.max(1, Math.hypot(dx, dy)), p = clamp(warning.progress || 0, 0, 1);
      ctx.save(); ctx.strokeStyle = `rgba(224,161,110,${.20 + p * .3})`; ctx.lineWidth = 1;
      ctx.setLineDash([4, 8]);
      ctx.beginPath(); ctx.moveTo(origin.x + (fromMuzzle ? 0 : dx / length * enemy.w * .4), origin.y + (fromMuzzle ? 0 : dy / length * enemy.w * .4));
      ctx.lineTo(warning.toX, warning.toY); ctx.stroke(); ctx.setLineDash([]);
      const r = warning.kind === 'dive' ? enemy.w * .45 : 8;
      ctx.beginPath(); ctx.arc(warning.toX, warning.toY, r, -.8, .8); ctx.arc(warning.toX, warning.toY, r, Math.PI - .8, Math.PI + .8); ctx.stroke();
      ctx.restore();
    }
  }

  _dashAfterimages() {
    for (const ghost of this.playerAfterimages) this._player(ghost, null, false, ghost.life / .14 * .19, 2);
  }

  _wrench(player, attack) {
    if (!attack || !this._visible(player.x, player.y, 200, 180)) return;
    if (ready(this.assets.repairerRig) && this.assets.repairerRigMeta?.parts) {
      this._articulatedStrike(player, attack);
      return;
    }
    const ctx = this.ctx, progress = clamp(attack.progress, 0, 1), facing = attack.facing || player.facing || 1;
    const smooth = value => value * value * (3 - 2 * value);
    const combo = attack.combo || 1, backhand = attack.style === 'backhand' || combo === 2, overhead = attack.style === 'overhead' || combo === 3;
    const start = overhead ? -2.05 : backhand ? 1.12 : -1.04, end = overhead ? .94 : backhand ? -1.08 : .82;
    const angleAt = p => p < .17 ? start + (backhand ? -.40 : .40) * (1 - smooth(p / .17)) : p < .66 ? start + (end - start) * smooth((p - .17) / .49) : end + ((overhead ? .46 : .18) - end) * smooth((p - .66) / .34);
    const angle = angleAt(progress), reach = overhead ? 1.05 : 1;
    ctx.save(); ctx.translate(player.x + facing * (overhead ? 5 : 8), player.y - (overhead ? 10 : 5)); ctx.scale(facing, 1);
    const swinging = progress > .19 && progress < .66;
    if (swinging && !this.reducedMotion) {
      for (const age of [.12, .065]) {
        ctx.save(); ctx.globalAlpha = age > .1 ? .09 : .16; ctx.rotate(angleAt(Math.max(.17, progress - age))); ctx.scale(reach, reach); this._wrenchShape(); ctx.restore();
      }
      const trail = angleAt(Math.max(.17, progress - .15));
      ctx.strokeStyle = attack.parry ? 'rgba(221,243,215,.56)' : overhead ? 'rgba(239,202,143,.49)' : 'rgba(215,188,135,.37)';
      ctx.lineWidth = overhead ? 5 : 3; ctx.beginPath(); ctx.arc(0, 0, 68 * reach, trail, angle, backhand); ctx.stroke();
      ctx.strokeStyle = '#e9d7a6'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, 72 * reach, angleAt(Math.max(.17, progress - .065)), angle, backhand); ctx.stroke();
    }
    ctx.rotate(angle); ctx.scale(reach, reach); this._wrenchShape();
    ctx.restore();
  }

  _wrenchShape() {
    const ctx = this.ctx;
    ctx.fillStyle = '#25313a'; ctx.fillRect(4, -4, 23, 8);
    ctx.fillStyle = '#8c593f'; ctx.fillRect(7, -3, 17, 5);
    ctx.fillStyle = '#bea16c'; ctx.fillRect(21, -5, 10, 10);
    ctx.fillStyle = '#14232a'; ctx.fillRect(28, -4, 35, 8);
    ctx.fillStyle = '#95a49e'; ctx.fillRect(28, -2, 35, 5);
    ctx.fillStyle = '#e0cf9c'; ctx.fillRect(29, -2, 32, 1);
    ctx.fillStyle = '#26383b'; ctx.fillRect(59, -9, 12, 18);
    ctx.fillStyle = '#c2b280'; ctx.fillRect(60, -8, 12, 5); ctx.fillRect(60, 3, 12, 5); ctx.fillRect(59, -4, 5, 9);
    ctx.fillStyle = '#e2d5a9'; ctx.fillRect(62, -8, 9, 1); ctx.fillRect(62, 3, 9, 1);
  }

  _projectiles(projectiles) {
    const ctx = this.ctx;
    for (const shot of projectiles) {
      if (!this._visible(shot.x, shot.y, 80, 80)) continue;
      const friendly = shot.team === 'player' || shot.reflected;
      const color = friendly ? '#bde7cd' : '#e5ab77';
      if (shot.kind === 'shockwave') {
        const w = shot.w || 46, h = shot.h || 28, dir = Math.sign(shot.vx) || 1;
        ctx.save(); ctx.translate(shot.x, shot.y); ctx.scale(dir, 1);
        ctx.fillStyle = 'rgba(209,157,95,.12)';
        ctx.beginPath(); ctx.moveTo(-w / 2, h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(w * .22, -h / 2); ctx.lineTo(-w * .14, -h * .24); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#dbb780'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-w * .4, h * .2); ctx.lineTo(-w * .1, -h * .12); ctx.lineTo(w * .14, -h * .42); ctx.lineTo(w * .4, h * .4); ctx.stroke();
        ctx.fillStyle = '#b18a55'; ctx.fillRect(-w / 2, h / 2 - 3, w, 3);
        ctx.restore(); continue;
      }
      const r = shot.r || 8, length = Math.max(1, Math.hypot(shot.vx || 0, shot.vy || 0));
      const dx = (shot.vx || 0) / length, dy = (shot.vy || 0) / length;
      ctx.strokeStyle = friendly ? 'rgba(178,229,200,.46)' : 'rgba(210,133,84,.30)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(shot.x - dx * (r + 3), shot.y - dy * (r + 3)); ctx.lineTo(shot.x - dx * (r + 15), shot.y - dy * (r + 15)); ctx.stroke();
      if (shot.kind === 'cog') this._object(9, shot.x, shot.y, r * 2 + 3, r * 2 + 3, this.reducedMotion ? 0 : shot.angle || 0);
      else {
        ctx.save(); ctx.translate(shot.x, shot.y); ctx.rotate(Math.atan2(dy, dx));
        ctx.fillStyle = '#17272d'; ctx.fillRect(-r, -r * .6, r * 2, r * 1.2);
        ctx.fillStyle = '#a18456'; ctx.fillRect(-r + 1, -r * .4, r * 2 - 2, r * .8); ctx.restore();
      }
      ctx.fillStyle = color; ctx.fillRect(Math.round(shot.x - 2), Math.round(shot.y - 2), 4, 4);
      if (friendly) this._glow(shot.x, shot.y, r * 2.2, 'rgba(159,222,193,.12)');
    }
  }

  _cluePanel(x, y, w, h, status = '') {
    const ctx = this.ctx;
    x = Math.round(x - w / 2); y = Math.round(y - h / 2);
    ctx.fillStyle = '#0b151b'; ctx.fillRect(x + 3, y + 4, w, h);
    ctx.fillStyle = status === 'error' ? '#91624b' : '#86734e'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#c2a673'; ctx.fillRect(x + 2, y, w - 4, 2);
    ctx.fillStyle = '#2b3635'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    ctx.fillStyle = '#18262b'; ctx.fillRect(x + 6, y + 6, w - 12, h - 12);
    for (const dx of [5, w - 8]) for (const dy of [5, h - 8]) {
      ctx.fillStyle = '#c5ac79'; ctx.fillRect(x + dx, y + dy, 3, 3);
      ctx.fillStyle = '#5a5740'; ctx.fillRect(x + dx + 1, y + dy + 2, 2, 1);
    }
    ctx.fillStyle = status === 'error' ? '#d49372' : status === 'ready' ? '#abd9b8' : '#877d59';
    ctx.fillRect(x + w / 2 - 4, y + h - 5, 8, 2);
  }

  _glyph(value, x, y, size = 14, color = '#ddcca3') {
    const ctx = this.ctx;
    const raw = String(value ?? '').trim();
    const glyph = ({ 'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III' })[raw] || raw;
    ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 2;
    if (/^(I|II|III|IV|V)$/.test(glyph)) {
      const gap = Math.max(4, Math.round(size * .32)), line = Math.max(2, Math.round(size * .13));
      const width = glyph.length * gap - gap + line;
      for (let i = 0; i < glyph.length; i++) {
        const px = Math.round(x - width / 2 + i * gap), top = Math.round(y - size / 2);
        if (glyph[i] === 'I') {
          ctx.fillRect(px, top, line, size); ctx.fillRect(px - 1, top, line + 2, 2); ctx.fillRect(px - 1, top + size - 2, line + 2, 2);
        } else {
          ctx.beginPath(); ctx.moveTo(px - 2, top); ctx.lineTo(px + 2, top + size); ctx.lineTo(px + 6, top); ctx.stroke();
        }
      }
    } else if (['left', 'right', 'down', 'up', '←', '→'].includes(glyph)) {
      ctx.translate(Math.round(x), Math.round(y));
      if (glyph === 'left' || glyph === '←') ctx.rotate(Math.PI);
      if (glyph === 'down') ctx.rotate(Math.PI / 2);
      if (glyph === 'up') ctx.rotate(-Math.PI / 2);
      ctx.fillRect(-size / 2, -1, size - 3, 3);
      ctx.beginPath(); ctx.moveTo(size / 2, 0); ctx.lineTo(size / 2 - 6, -5); ctx.lineTo(size / 2 - 6, 6); ctx.closePath(); ctx.fill();
    } else {
      ctx.font = `600 ${size}px ui-monospace, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(glyph.slice(0, 5), x, y + .5);
    }
    ctx.restore();
  }

  _pressureGauge(x, y, width, pressure, readyState = false) {
    const ctx = this.ctx, h = width * 358 / 273;
    const value = clamp(pressure, 0, 1);
    this._mechanism(5, x, y, width, h);
    const dialY = y - h * .095, angle = Math.PI * (.75 + value * 1.5);
    ctx.strokeStyle = value > .65 ? '#a35238' : '#2b403b'; ctx.lineWidth = width > 40 ? 2 : 1.5;
    ctx.beginPath(); ctx.moveTo(x, dialY); ctx.lineTo(x + Math.cos(angle) * width * .28, dialY + Math.sin(angle) * width * .28); ctx.stroke();
    ctx.fillStyle = '#34413a'; ctx.fillRect(Math.round(x - 1), Math.round(dialY - 1), 3, 3);
    if (readyState) {
      ctx.fillStyle = '#a9dbbc'; ctx.fillRect(Math.round(x - 2), Math.round(y + h * .39), 4, 3);
    }
  }

  _bevelPath(x, y, w, h, cut = 12) {
    const ctx = this.ctx, l = x - w / 2, t = y - h / 2, r = x + w / 2, b = y + h / 2;
    ctx.beginPath(); ctx.moveTo(l + cut, t); ctx.lineTo(r - cut, t); ctx.lineTo(r, t + cut);
    ctx.lineTo(r, b - cut); ctx.lineTo(r - cut, b); ctx.lineTo(l + cut, b);
    ctx.lineTo(l, b - cut); ctx.lineTo(l, t + cut); ctx.closePath();
  }

  _keyCue(text, x, y, width = 28, scale = 1) {
    const ctx = this.ctx;
    ctx.save(); ctx.fillStyle = '#15242a'; ctx.fillRect(x - width / 2, y - 11 * scale, width, 22 * scale);
    ctx.strokeStyle = '#ad976e'; ctx.lineWidth = scale; ctx.strokeRect(x - width / 2 + .5 * scale, y - 10.5 * scale, width - scale, 21 * scale);
    ctx.fillStyle = '#e5d1a2'; ctx.font = `600 ${12 * scale}px "Noto Sans CJK KR", "Noto Sans KR", ui-monospace, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + .5 * scale); ctx.restore();
  }

  _pipeGeometry(portal) {
    const pipe = portal.pipe || {}, w = pipe.width || 104, h = pipe.height || 58;
    const baseY = pipe.baseY ?? portal.branch?.floorY ?? portal.y + 55;
    const rimY = pipe.rimY ?? baseY - h;
    const source = this.assets.pipeMeta?.sourceRect;
    const mouth = clamp(this.assets.pipeMeta?.mouthY ?? .17, .05, .4);
    const front = clamp(this.assets.pipeMeta?.frontY ?? .29, mouth, .5);
    const spriteH = (baseY - rimY) / (1 - mouth);
    return { x: portal.x, rimY, baseY, w, h: baseY - rimY, lip: w * .105,
      spriteY: rimY - mouth * spriteH, spriteH, source,
      frontY: ready(this.assets.pipe) ? rimY + (front - mouth) * spriteH : rimY + w * .055 };
  }

  _pipeSprite(geometry) {
    const image = this.assets.pipe;
    if (!ready(image)) return false;
    const { x, w, spriteY, spriteH } = geometry;
    const [sx, sy, sw, sh] = geometry.source || [0, 0, image.naturalWidth || image.width, image.naturalHeight || image.height];
    this.ctx.drawImage(image, sx, sy, sw, sh, Math.round(x - w / 2), Math.round(spriteY), w, Math.ceil(spriteH));
    return true;
  }

  _pipeShape(portal) {
    const g = this._pipeGeometry(portal), { x, rimY: y, baseY, w, lip } = g, ctx = this.ctx;
    if (this._pipeSprite(g)) return g;
    // Standalone fallback: one open cylinder. The dark mouth is above the
    // barrel and the lower half of its brass rim can cover a descending body.
    const half = w * .42, height = baseY - y;
    ctx.fillStyle = '#101e23'; ctx.fillRect(x - half - 3, y + 2, half * 2 + 6, height - 1);
    ctx.fillStyle = '#214045'; ctx.fillRect(x - half, y + 3, half * 2, height - 5);
    ctx.fillStyle = '#31575a'; ctx.fillRect(x - half + 5, y + 6, w * .17, height - 12);
    ctx.fillStyle = '#426665'; ctx.fillRect(x - half + 8, y + 8, 3, height - 15);
    ctx.fillStyle = '#182e34'; ctx.fillRect(x + w * .22, y + 5, w * .20, height - 10);
    ctx.fillStyle = '#4e665c'; ctx.fillRect(x - w * .07, y + 7, 2, height - 12);
    for (let i = 0; i < 12; i++) {
      const xx = x - half + 7 + hash(i, x) * (half * 2 - 14), yy = y + 14 + hash(i + 7, x) * Math.max(1, height - 24);
      ctx.fillStyle = i % 3 ? '#50645a' : '#8a7651'; ctx.fillRect(Math.round(xx), Math.round(yy), i % 2 + 1, 1);
    }
    ctx.fillStyle = '#14272c'; ctx.fillRect(x - w * .48, baseY - 7, w * .96, 8);
    ctx.fillStyle = '#78694a'; ctx.fillRect(x - w * .47, baseY - 7, w * .94, 3);
    ctx.fillStyle = '#c2a573'; ctx.fillRect(x - w * .43, baseY - 7, w * .68, 1);
    for (const side of [-1, 1]) { ctx.fillStyle = '#c2aa78'; ctx.fillRect(x + side * w * .38 - 2, baseY - 4, 4, 3); ctx.fillStyle = '#405054'; ctx.fillRect(x + side * w * .38, baseY - 3, 2, 1); }
    const ellipse = (rx, ry, cy, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, cy, rx, ry, 0, 0, TAU); ctx.fill(); };
    ellipse(w * .50, lip + 4, y + 3, '#17252a');
    ellipse(w * .49, lip + 2, y + 1, '#826740');
    ellipse(w * .48, lip, y - 1, '#c5a46b');
    ellipse(w * .39, lip * .70, y - 1, '#584b34');
    ellipse(w * .375, lip * .58, y, '#071219');
    ctx.strokeStyle = '#e0c58f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y - 1, w * .45, lip * .84, 0, Math.PI * 1.06, Math.PI * 1.84); ctx.stroke();
    ctx.strokeStyle = '#685738'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x, y + 2, w * .47, lip, 0, .13, Math.PI - .13); ctx.stroke();
    for (const angle of [.15, .85, 2.30, 2.98, 3.82, 5.55]) {
      const bx = Math.round(x + Math.cos(angle) * w * .435), by = Math.round(y - 1 + Math.sin(angle) * lip * .84);
      ctx.fillStyle = '#5e543e'; ctx.fillRect(bx - 2, by - 2, 4, 4); ctx.fillStyle = '#e1c48a'; ctx.fillRect(bx - 1, by - 2, 2, 1);
    }
    return g;
  }

  _portal(portal, playing) {
    const g = this._pipeGeometry(portal);
    if (!this._visible(g.x, (g.rimY + g.baseY) / 2, g.w + 30, g.h + 80)) return;
    this._pipeShape(portal);
    if (!playing || this.guidanceCue) return;
    const prompt = this._pipePrompt(portal, this.lastState);
    if (!prompt) return;
    this._drawPipePrompt(prompt);
  }

  _drawPipePrompt(prompt) {
    if (prompt.shifted) {
      const ctx = this.ctx;
      ctx.save(); ctx.strokeStyle = '#ad976e90'; ctx.lineWidth = prompt.scale;
      ctx.beginPath(); ctx.moveTo(prompt.x, prompt.y + prompt.h / 2); ctx.lineTo(prompt.targetX, prompt.targetY); ctx.stroke(); ctx.restore();
    }
    this._keyCue(prompt.text, prompt.x, prompt.y, prompt.w, prompt.scale);
  }

  _pipePrompt(portal, state) {
    const g = this._pipeGeometry(portal), player = state?.player, scale = this._displayScale();
    let prompt;
    if (portal.inRange) {
      const text = this.touchControls ? portal.return ? '내려가기 · 본선' : '내려가기' : portal.return ? '↓ · 본선으로' : '↓ · 들어가기';
      prompt = { text, x: g.x, y: g.rimY - 91, w: (this.touchControls && portal.return ? 120 : 106) * scale, h: 22 * scale, scale, targetX: g.x, targetY: g.rimY - 6 };
    } else {
      const approach = this._pipeApproach(portal, player);
      if (!approach) return null;
      prompt = { text: '토관 위로', x: approach.x, y: clamp(approach.y, this.camera.y + 106, this.camera.y + this.height - 132), w: 79 * scale, h: 22 * scale, scale, targetX: approach.targetX, targetY: approach.targetY };
    }
    // Grow upward on short screens: text stays 12 CSS pixels tall without
    // taking away the existing clearance above the repairer's head and rim.
    prompt.y -= 11 * (scale - 1);
    // The painted lip extends above its physical rim. Keep labels out of that
    // silhouette, the repairer's head, and each uncollected part's 34px glow.
    const pipeBounds = { x: g.x, y: (g.spriteY + g.baseY) / 2, w: g.w, h: g.baseY - g.spriteY };
    const playerBounds = player ? { x: player.x, y: player.y - 13, w: 64, h: 72 } : null;
    const occupied = [pipeBounds, playerBounds, ...(state?.collectibles || []).filter(core => !core.collected).map(core => ({ x: core.x, y: core.y, w: 68, h: 68 }))].filter(Boolean);
    const side = Math.sign(prompt.targetX - (player?.x ?? prompt.targetX)) || player?.facing || 1;
    const offset = prompt.w / 2 + 42, margin = prompt.w / 2 + 14 * scale;
    const candidates = [0, side * offset, -side * offset].map(dx => ({ ...prompt, x: clamp(prompt.x + dx, this.camera.x + margin, this.camera.x + this.width - margin) }));
    const placed = candidates.find(candidate => !occupied.some(item => rectsOverlap(candidate, item, 6))) || candidates[0];
    return { ...placed, shifted: Math.abs(placed.x - prompt.x) > 1, pipeBounds, playerBounds };
  }

  _pipeApproach(portal, player) {
    if (!player?.grounded) return null;
    const g = this._pipeGeometry(portal), branch = portal.branch || {}, foot = player.y + player.h / 2;
    if (foot <= g.rimY + 8 || player.y - g.rimY >= 165) return null;
    if (foot > g.baseY + 8 && Number.isFinite(branch.approachX) && Number.isFinite(branch.landingX)) {
      const side = Math.sign(branch.approachX - branch.landingX), edge = side > 0 ? branch.toX : branch.fromX;
      if (Math.abs(player.x - branch.approachX) > 95 || Number.isFinite(edge) && side * (player.x - edge) < player.w / 2 - 4) return null;
      return { x: branch.landingX, y: g.baseY - 62, targetX: branch.landingX, targetY: g.baseY - 7 };
    }
    if (Math.abs(player.x - g.x) >= 150) return null;
    return { x: g.x, y: g.rimY - 36, targetX: g.x, targetY: g.rimY - 5 };
  }

  _pipeTransitPose(state, transition) {
    if (!transition || !['enter', 'exit'].includes(transition.stage)) return null;
    const portal = (state.portals || []).find(item => item.id === transition.portalId);
    if (!portal) return null;
    const geometry = this._pipeGeometry(portal), progress = clamp(Number.isFinite(transition.progress) ? transition.progress : 0, 0, 1);
    const ease = value => { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t); };
    // Physics uses a compound body with a foot sensor. Its material foot is
    // not exactly h/2 from the centre, so retain the settled snapshot centre.
    const standingY = state.player.y, travel = 79;
    let x = geometry.x, y;
    if (transition.stage === 'enter') {
      const align = ease(progress / .20), descend = ease((progress - .18) / .70);
      const fromX = Number.isFinite(transition.fromX) ? transition.fromX : state.player.x;
      const fromY = Number.isFinite(transition.fromY) ? transition.fromY : state.player.y;
      x = fromX + (geometry.x - fromX) * align;
      y = fromY + descend * travel;
    } else y = standingY + (1 - ease((progress - .06) / .82)) * travel;
    return { portal, geometry, progress, stage: transition.stage,
      player: { ...state.player, x, y, vx: 0, vy: 0, grounded: false, pipeTransit: true } };
  }

  _pipeTraveller(transit) {
    const ctx = this.ctx, g = transit.geometry;
    ctx.save();
    ctx.beginPath(); ctx.rect(this.camera.x - 100, this.camera.y - 100, this.width + 200, Math.max(0, g.frontY - this.camera.y + 100)); ctx.clip();
    this._player(transit.player, null, false, 1, 0);
    ctx.restore();
    // Redraw only the lip and barrel in front. Normal jumps and falls never
    // enter this clipped path and keep their ordinary physical player pose.
    ctx.save(); ctx.beginPath(); ctx.rect(g.x - g.w / 2 - 2, g.frontY, g.w + 4, g.baseY - g.frontY + 3); ctx.clip();
    this._pipeShape(transit.portal); ctx.restore();
  }

  _pipeFade(transit) {
    const amount = transit.stage === 'enter' ? clamp((transit.progress - .90) / .10, 0, 1) : clamp(1 - transit.progress / .10, 0, 1);
    if (amount <= 0) return;
    this.ctx.save(); this.ctx.fillStyle = `rgba(5,13,18,${amount})`; this.ctx.fillRect(0, 0, this.width, this.height); this.ctx.restore();
  }

  _servicePipe(points, active = false) {
    if (!points || points.length < 2) return;
    const ctx = this.ctx;
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.strokeStyle = '#0c1a22'; ctx.lineWidth = 13; ctx.stroke();
    ctx.strokeStyle = '#394a47'; ctx.lineWidth = 9; ctx.stroke();
    ctx.strokeStyle = active ? '#829b78' : '#7b7552'; ctx.lineWidth = 2; ctx.stroke();
    for (const point of points) {
      ctx.fillStyle = '#1c2d31'; ctx.fillRect(point.x - 7, point.y - 6, 14, 12);
      ctx.fillStyle = '#837951'; ctx.fillRect(point.x - 7, point.y - 6, 14, 2);
      ctx.fillStyle = '#b09b69'; ctx.fillRect(point.x - 5, point.y - 3, 2, 2); ctx.fillRect(point.x + 3, point.y + 2, 2, 2);
    }
    ctx.restore();
  }

  _portalFacility(portal, state) {
    const g = this._pipeGeometry(portal), branch = portal.branch || {};
    const bottom = Math.max(g.baseY + 22, Math.min(g.baseY + 148, (branch.approachFloorY ?? g.baseY + 88) + 25));
    if (!this._visible(g.x, (g.baseY + bottom) / 2, g.w + 40, bottom - g.baseY + 30)) return;
    const ctx = this.ctx, half = g.w * .35;
    // A dim continuation descends behind the real walkway. Only the short,
    // bright pipe above its authored deck is a foreground collision body.
    ctx.save();
    ctx.fillStyle = '#0e2228'; ctx.fillRect(g.x - half - 3, g.baseY, half * 2 + 6, bottom - g.baseY);
    ctx.fillStyle = '#1b353b'; ctx.fillRect(g.x - half, g.baseY, half * 2, bottom - g.baseY);
    ctx.fillStyle = '#284448'; ctx.fillRect(g.x - half + 5, g.baseY, 7, bottom - g.baseY);
    ctx.fillStyle = '#10272e'; ctx.fillRect(g.x + half - 15, g.baseY, 15, bottom - g.baseY);
    for (let y = g.baseY + 27; y < bottom - 3; y += 63) {
      ctx.fillStyle = '#354c49'; ctx.fillRect(g.x - half - 3, y, half * 2 + 6, 6);
      ctx.fillStyle = '#756a4b'; ctx.fillRect(g.x - half + 3, y + 1, 3, 2); ctx.fillRect(g.x + half - 6, y + 1, 3, 2);
    }
    const machine = [...(state.lifts || []), ...(state.levers || []), ...(state.bodies || [])].find(item => item.id === portal.connectedMachineId);
    if (machine && Math.abs(machine.x - g.x) > g.w) {
      const side = Math.sign(machine.x - g.x), joinY = Math.min(bottom - 12, g.baseY + 38);
      this._servicePipe([{ x: g.x + side * half, y: joinY }, { x: machine.baseX ?? machine.x, y: joinY }, { x: machine.baseX ?? machine.x, y: Math.max(joinY, machine.baseY ?? machine.y) }], false);
    }
    ctx.restore();
  }

  _reward(reward) {
    if (reward.collected || !this._visible(reward.x, reward.y, 85, 110)) return;
    const ctx = this.ctx, x = reward.x, y = reward.y, readyState = reward.available !== false;
    ctx.save(); ctx.globalAlpha = readyState ? 1 : .48;
    ctx.fillStyle = '#1c2b2f'; ctx.fillRect(x - 21, y + 21, 42, 8);
    ctx.fillStyle = '#867450'; ctx.fillRect(x - 20, y + 21, 40, 2);
    if (reward.kind === 'capacitor') {
      ctx.fillStyle = '#a68b56'; ctx.fillRect(x - 13, y - 19, 26, 39);
      ctx.fillStyle = '#18353d'; ctx.fillRect(x - 9, y - 15, 18, 31);
      for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#a5905f' : '#d0bb82'; ctx.fillRect(x - 15, y - 12 + i * 6, 30, 3); }
      ctx.fillStyle = '#c7dac5'; ctx.fillRect(x - 5, y - 24, 10, 6); ctx.fillRect(x - 5, y + 17, 10, 5);
      ctx.fillStyle = readyState ? '#c4e1c7' : '#67756d'; ctx.fillRect(x - 2, y - 13, 4, 28);
    } else {
      ctx.fillStyle = '#a79061'; ctx.fillRect(x - 11, y - 24, 22, 7); ctx.fillRect(x - 12, y + 14, 24, 7);
      ctx.fillStyle = '#1a363a'; ctx.fillRect(x - 10, y - 17, 20, 31);
      ctx.fillStyle = readyState ? '#88af9c' : '#536a61'; ctx.fillRect(x - 7, y - 8, 14, 20);
      ctx.fillStyle = '#d1dfc9'; ctx.fillRect(x - 7, y - 14, 2, 24);
      ctx.fillStyle = '#e9dab0'; ctx.fillRect(x - 2, y - 5, 4, 13); ctx.fillRect(x - 6, y - 1, 12, 4);
    }
    if (readyState) this._glow(x, y, 43, 'rgba(173,220,184,.12)');
    ctx.restore();
  }

  _displayScale() {
    return clamp(this.height / Math.max(1, this.canvasRect?.height || this.height), 1, 2.4);
  }

  _chapterArrival(state) {
    const arrival = this.arrival;
    if (state.cinematic || !arrival?.name || arrival.age > 3.6 || state.dead || state.inputLocked || state.boss || (state.enemies || []).some(enemy => enemy.intro?.active)) return;
    const ctx = this.ctx, age = arrival.age, scale = this._displayScale();
    const alpha = Math.min(1, age / .45, (3.6 - age) / .75) * .94;
    if (alpha <= 0) return;
    const x = 28 * scale, y = (this.touchControls ? 118 : 94) * scale;
    const shift = this.reducedMotion ? 0 : (1 - Math.min(1, age / .65)) * 12;
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(-shift, 0);
    ctx.fillStyle = '#0b1922de'; ctx.fillRect(x - 10, y - 15 * scale, Math.min(this.width - x * 2, 370 * scale), 69 * scale);
    ctx.fillStyle = '#bea16d'; ctx.fillRect(x - 10, y - 15 * scale, 2, 69 * scale);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `600 ${22 * scale}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
    ctx.fillStyle = '#e6ddc9'; ctx.fillText(arrival.name, x + 4 * scale, y + 3 * scale, this.width - x * 2 - 18 * scale);
    if (arrival.objective) {
      ctx.font = `${12 * scale}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
      ctx.fillStyle = '#b6c3bb'; ctx.fillText(arrival.objective, x + 4 * scale, y + 32 * scale, this.width - x * 2 - 18 * scale);
    }
    ctx.restore();
  }

  _encounterName(state) {
    if (state.cinematic || this.level?.cinematics) return;
    const boss = state.boss, guardian = (state.enemies || []).find(enemy => enemy.intro?.active);
    let name = null, detail = '', progress = 0;
    if (guardian) {
      name = guardian.intro.headline || guardian.label;
      detail = guardian.intro.mechanic || '';
      progress = guardian.intro.progress || 0;
    } else if (boss && ['intro', 'hatching', 'ascending'].includes(boss.stage)) {
      name = boss.stage === 'intro' ? boss.name || '봉인기관' : boss.stage === 'ascending' ? '초침 · 최종명령' : '초침';
      const actual = boss.transitionProgress || 0;
      progress = boss.stage === 'hatching' ? (actual - .60) / .40 : boss.stage === 'ascending' ? (actual - .4) / .6 : actual;
      detail = boss.stage === 'intro' ? '유압 봉인을 끊어라' : boss.stage === 'hatching' ? '외피 안에서 깨어난 통제핵' : '탑의 마지막 명령';
    }
    if (!name || progress <= 0 || progress >= 1) return;
    const ctx = this.ctx, scale = this._displayScale();
    const alpha = Math.min(1, progress * 8, (1 - progress) * 6);
    const margin = 28 * scale, y = this.height - (this.touchControls ? 132 : 74) * scale;
    const panelWidth = Math.min(this.width - margin * 2, 560 * scale);
    const sweep = this.reducedMotion ? 1 : Math.min(1, progress / .24);
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.fillStyle = '#071219e8'; ctx.fillRect(margin - 12 * scale, y - 46 * scale, panelWidth, 91 * scale);
    ctx.fillStyle = '#bda06d'; ctx.fillRect(margin, y - 40 * scale, Math.min(panelWidth - 30 * scale, 160 * scale) * sweep, 2);
    ctx.font = `600 ${31 * scale}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e8ddc2'; ctx.fillText(String(name), margin, y - 12 * scale, panelWidth - 26 * scale);
    if (detail) {
      ctx.font = `${13 * scale}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
      ctx.fillStyle = '#c0c9bd'; ctx.fillText(detail, margin, y + 22 * scale, panelWidth - 26 * scale);
    }
    ctx.restore();
  }

  _cinematicFrame() {
    const shot = this.cinematicShot, weight = clamp(shot?.weight || 0, 0, 1);
    if (weight <= 0) return;
    const ctx = this.ctx, zoom = this.camera.zoom || 1;
    const focus = shot.framing?.focus || { x: this.camera.x + this.width / (2 * zoom), y: this.camera.y + this.height / (2 * zoom) };
    const x = (focus.x - this.camera.x) * zoom, y = (focus.y - this.camera.y) * zoom;
    ctx.save(); ctx.globalAlpha = weight;
    // Light falls away from the actors; no new magical aura or particles are
    // attached to the machines. The text itself belongs to the DOM layer.
    const edge = ctx.createRadialGradient(x, y, this.height * .15, x, y, Math.max(this.width * .65, this.height * .68));
    edge.addColorStop(0, 'rgba(2,8,13,0)'); edge.addColorStop(1, 'rgba(2,8,13,.27)');
    ctx.fillStyle = edge; ctx.fillRect(0, 0, this.width, this.height);
    const lower = ctx.createLinearGradient(0, this.height * .59, 0, this.height);
    lower.addColorStop(0, 'rgba(4,10,15,0)');
    lower.addColorStop(.52, 'rgba(4,10,15,.78)');
    lower.addColorStop(1, 'rgba(4,10,15,.97)');
    ctx.fillStyle = lower; ctx.fillRect(0, this.height * .59, this.width, this.height * .41);
    ctx.fillStyle = '#040a0f';
    ctx.fillRect(0, 0, this.width, Math.round(this.height * .04));
    ctx.fillRect(0, this.height - 10, this.width, 10);
    ctx.restore();
  }

  _enemyWeakPoints(enemies) {
    const ctx = this.ctx;
    for (const enemy of enemies) {
      if (!enemy.miniboss || enemy.defeated || !enemy.active || enemy.intro?.active || !enemy.vulnerable) continue;
      const target = enemy.cue?.weakPoint || { x: enemy.x, y: enemy.y, r: enemy.kind === 'warden' ? 22 : 25 };
      if (!this._visible(target.x, target.y, 100, 120)) continue;
      const radius = clamp(target.r || 23, 16, 42), remaining = clamp(enemy.cue?.progress ?? (1 - (enemy.stateProgress || 0)), 0, 1);
      ctx.save();
      ctx.strokeStyle = '#102d2c'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(target.x, target.y, radius + 6, -.5 * Math.PI, 1.5 * Math.PI); ctx.stroke();
      ctx.strokeStyle = '#b9e6c4'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(target.x, target.y, radius + 6, -.5 * Math.PI, -.5 * Math.PI + remaining * TAU); ctx.stroke();
      for (const side of [-1, 1]) {
        this._glyph(side < 0 ? 'right' : 'left', target.x + side * (radius + 17), target.y, 10, '#d4edd0');
      }
      this._keyCue(enemy.kind === 'warden' ? '장갑 열림' : '핵 노출', target.x, target.y - radius - 22, 77);
      ctx.restore();
    }
  }

  _ropeReleaseCue(state, options = {}) {
    const rope = state.rope, guide = this.guidance;
    const anchor = rope?.targetKind === 'anchor' && (state.anchors || []).find(item => item.id === rope.targetId);
    if (!guide || !anchor || !Number.isFinite(rope.b?.x) || !Number.isFinite(rope.b?.y) || !rope.facing) {
      if (guide) guide.releasePrompt = null;
      return null;
    }
    const age = Number.isFinite(rope.castAge) ? rope.castAge : state.time;
    if (!guide.releasePrompt || guide.releasePrompt.targetId !== rope.targetId || age < guide.releasePrompt.age) {
      guide.releasePrompt = { targetId: rope.targetId, age, crossedAt: null };
    }
    const prompt = guide.releasePrompt;
    prompt.age = age;
    // This is a release control reminder, not a prediction of a safe landing.
    // The cast direction remains valid when the swing begins to turn back.
    if (rope.facing * (state.player.x - rope.b.x) <= 55) return null;
    if (prompt.crossedAt === null) prompt.crossedAt = age;
    if (age - prompt.crossedAt > 2.8) return null;
    const text = options.grappleSource === 'pointer' ? '우클릭 놓기' : this.touchControls ? '고리 놓기' : 'E 놓기';
    return { id: 'release', text, x: rope.b.x, y: rope.b.y + 40, targetX: rope.b.x, targetY: rope.b.y + 13, compact: true };
  }

  _updateGuidance(state, options = {}) {
    this.guidanceCue = null;
    const player = state.player;
    if (!player || !this.guidance) return;
    const releaseCue = this._ropeReleaseCue(state, options);
    const canShow = (options.mode || 'playing') === 'playing' && options.showHints !== false && !state.dead && !state.inputLocked && !state.cinematic;
    if (canShow) this.guidanceCue = releaseCue;
    const teaching = this.level?.teaching;
    if (!teaching) return;
    const guide = this.guidance, completed = guide.completed;
    const enemy = (state.enemies || []).find(item => item.id === teaching.combat?.enemyId);
    const lever = (state.levers || []).find(item => item.id === teaching.leverId);
    const portal = (state.portals || []).find(item => item.id === teaching.portalId);
    if (guide.observedTime !== state.time) {
      guide.observedTime = state.time;
      for (const event of state.events || []) {
        if (event.type === 'jump') guide.jumped = true;
        if (event.type === 'enemyHit' || event.type === 'enemyStomp') {
          const targetId = event.targetId || event.id;
          if (event.type === 'enemyHit' && event.hitKind === 'melee') completed.add('attack');
          if (event.type === 'enemyStomp') completed.add('stomp');
          if (targetId === teaching.combat?.enemyId) completed.add('combat');
          completed.add(`danger:${targetId}`);
        }
        if (event.type === 'grapple') {
          completed.add('grapple');
          guide.lastRope = { targetId: event.id, initialLength: event.length };
        }
        if (event.type === 'release') guide.pendingRelease = true;
        if (event.type === 'ropeBlocked' || event.type === 'death') guide.pendingRelease = false;
        if (event.type === 'lever' && event.id === teaching.leverId) completed.add('lever');
        if (event.type === 'portal' && !event.return) completed.add('portal');
      }
    }
    if (player.x >= teaching.moveEndX) completed.add('move');
    if (player.grounded && player.x >= (teaching.jump?.landX ?? Infinity)) completed.add('jump');
    if (enemy?.defeated) completed.add('combat');
    if (lever?.active) completed.add('lever');
    if (portal?.completed) completed.add('portal');
    for (const threat of state.enemies || []) if (threat.topDanger && player.grounded && player.x > threat.x + threat.w / 2 + 50) completed.add(`danger:${threat.id}`);
    if (state.rope) {
      completed.add('grapple');
      if (guide.lastRope?.targetId !== state.rope.targetId || !Number.isFinite(guide.lastRope.initialLength)) guide.lastRope = { targetId: state.rope.targetId, initialLength: state.rope.length };
      if (guide.lastRope.initialLength - state.rope.length >= 24) completed.add('reel');
    } else guide.lastRope = null;
    if (player.grounded && player.x >= (teaching.grapple?.landingX ?? Infinity) - 100) {
      completed.add('crossing');
      if (!state.rope || guide.pendingRelease) { completed.add('release'); guide.pendingRelease = false; }
    }
    if (!canShow || this.guidanceCue) return;
    const touch = this.touchControls;
    const cue = (id, text, x, y, targetX = x, targetY = y + 22) => { this.guidanceCue = { id, text, x, y, targetX, targetY }; };
    if (!completed.has('move') && player.x <= teaching.moveEndX + 35) {
      cue('move', touch ? '◀ ▶ · 이동' : 'A · D  이동', player.x + 42, player.y - 88, player.x, player.y - 35);
      return;
    }
    const jump = teaching.jump, obstacle = (this.level.solids || []).find(item => item.id === jump?.obstacleId);
    if (jump && !completed.has('jump') && player.grounded && player.x >= jump.approachX - 25 && player.x < jump.landX + 8) {
      const x = obstacle?.x ?? player.x + 65, y = obstacle ? obstacle.y - obstacle.h / 2 - 39 : player.y - 88;
      cue('jump', touch ? '점프 · 발판 넘기' : 'SPACE · 발판 넘기', x, y, x, y + 29);
      return;
    }
    const combat = teaching.combat;
    if (combat && enemy && !enemy.defeated && player.x >= combat.fromX && player.x <= combat.toX) {
      const canStomp = enemy.stompable && (guide.jumped || completed.has('jump'));
      if (!completed.has('combat')) {
        const above = canStomp && !player.grounded && player.y < enemy.y - enemy.h * .35;
        cue(above ? 'stomp' : 'combat', above ? '윗판을 밟기' : touch ? '타격 · 기계 해제' : '클릭 · 기계 해제', enemy.x, enemy.y - enemy.h / 2 - 42, enemy.x, enemy.y - enemy.h / 2 - 6);
        return;
      }
      if (canStomp && !completed.has('stomp') && !player.grounded && player.y < enemy.y) {
        cue('stomp', '윗판을 밟기', enemy.x, enemy.y - enemy.h / 2 - 42, enemy.x, enemy.y - enemy.h / 2 - 6);
        return;
      }
    }
    const danger = (state.enemies || []).find(item => !item.defeated && item.topDanger && !completed.has(`danger:${item.id}`) && item.x - player.x > -45 && item.x - player.x < 220 && Math.abs(item.y - player.y) < 170);
    if (danger) {
      cue(`danger:${danger.id}`, danger.topArmor === 'spikes' ? '가시 · 옆에서 타격' : '회전날 · 옆에서 타격', danger.x, danger.y - danger.h / 2 - 45, danger.x, danger.y - danger.h / 2 - 8);
      return;
    }
    const grapple = teaching.grapple, inGrapple = grapple && player.x >= grapple.fromX && player.x <= grapple.toX;
    if (state.rope && inGrapple) {
      const nearingLanding = player.x >= grapple.landingX - 155;
      if (!completed.has('reel') && state.rope.length > 114 && !nearingLanding) {
        cue('reel', touch ? '감기 · 줄을 짧게' : 'W · 줄 감기', player.x + 38, player.y - 83, player.x, player.y - 28);
      } else if (!player.grounded && player.x < grapple.landingX - 155) {
        cue('swing', touch ? '▶ · 건너가기' : 'D · 건너가기', player.x + 40, player.y - 83, player.x, player.y - 28);
      }
      return;
    }
    if (inGrapple && !state.rope && !completed.has('crossing')) {
      const anchor = (state.anchors || []).find(item => item.id === grapple.anchorId);
      if (anchor) {
        const reachable = Math.hypot(anchor.x - player.x, anchor.y - player.y) < (state.grappleRules?.anchorRange || 400);
        if (reachable) cue('grapple', completed.has('grapple') ? touch ? '고리 · 다시 잡기' : 'E 누른 채 · 다시 잡기' : touch ? '고리 · 누른 채 잡기' : 'E 누른 채 · 고리 잡기', anchor.x, anchor.y + 49, anchor.x, anchor.y + 13);
        else if (player.grounded) cue('grapple-approach', touch ? '점프 · 고리 쪽으로' : 'SPACE · 고리 쪽으로', player.x + 44, player.y - 85, player.x, player.y - 30);
      }
      return;
    }
    if (lever && !completed.has('lever') && lever.enabled !== false && Math.hypot(lever.x - player.x, lever.y - player.y) <= (lever.radius || 95)) {
      cue('lever', touch ? '조작 · 레버 당기기' : 'F · 레버 당기기', lever.x, lever.y - 68, lever.x, lever.y - 31);
      return;
    }
    if (portal && !completed.has('portal')) {
      const prompt = this._pipePrompt(portal, state);
      if (prompt) cue(portal.inRange ? 'portal' : 'portal-jump', prompt.text, prompt.x, prompt.y, prompt.targetX, prompt.targetY);
    }
  }

  _guidedHints(state, playing) {
    const cue = this.guidanceCue;
    if (!playing || !cue) return;
    if (['portal', 'portal-jump'].includes(cue.id)) {
      const portal = (state.portals || []).find(item => item.id === this.level?.teaching?.portalId);
      const prompt = portal && this._pipePrompt(portal, state);
      if (prompt) this._drawPipePrompt(prompt);
      return;
    }
    const ctx = this.ctx;
    ctx.save();
    const scale = cue.compact ? Math.max(1, this.height / Math.max(1, this.canvasRect?.height || this.height)) : 1;
    ctx.font = `600 ${(cue.compact ? 12 : 13) * scale}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
    const width = Math.min(230 * scale, Math.ceil(ctx.measureText(cue.text).width) + 24 * scale);
    const x = clamp(cue.x, this.camera.x + width / 2 + 16 * scale, this.camera.x + this.width - width / 2 - 16 * scale);
    const top = cue.compact ? (this.touchControls ? 108 : 84) * scale : 106;
    const bottom = cue.compact ? (this.touchControls ? 122 : 72) * scale : 132;
    const y = clamp(cue.compact ? cue.targetY + 27 * scale : cue.y, this.camera.y + top, this.camera.y + this.height - bottom);
    const targetX = clamp(cue.targetX, this.camera.x + 18, this.camera.x + this.width - 18);
    const targetY = clamp(cue.targetY, this.camera.y + 94, this.camera.y + this.height - 112);
    const outside = targetX !== cue.targetX || targetY !== cue.targetY;
    ctx.strokeStyle = '#b8a27780'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y + (targetY > y ? 13 : -13) * scale); ctx.lineTo(targetX, targetY); ctx.stroke();
    if (outside) this._glyph(cue.targetX > targetX ? 'right' : cue.targetX < targetX ? 'left' : cue.targetY > targetY ? 'down' : 'up', targetX, targetY, 14, '#d7bf89');
    ctx.fillStyle = '#102027ed'; ctx.fillRect(Math.round(x - width / 2), Math.round(y - 13 * scale), width, 26 * scale);
    ctx.strokeStyle = '#ad9569'; ctx.strokeRect(Math.round(x - width / 2) + .5, Math.round(y - 13 * scale) + .5, width - 1, 26 * scale - 1);
    ctx.fillStyle = '#c7aa71'; ctx.fillRect(Math.round(x - width / 2 + 5 * scale), Math.round(y - 2 * scale), 3 * scale, 4 * scale);
    ctx.fillStyle = '#ead9b4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(cue.text, x + 3 * scale, y + .5);
    ctx.restore();
  }

  _puzzleClues(state) {
    const locks = Array.isArray(state.sequenceLocks) ? state.sequenceLocks : [];
    for (const clue of this.level.puzzleClues || []) {
      if (!this._visible(clue.x, clue.y, 230, 100)) continue;
      if (clue.kind === 'sequence') {
        const lock = locks.find(item => item.id === clue.sequenceId);
        const order = clue.order || (lock?.levers || []).map(id => {
          const lever = (state.levers || []).find(item => item.id === id);
          return lever?.glyph || lever?.label || '?';
        });
        if (!order.length) continue;
        const hints = clue.concealOrder && clue.orderingHints;
        const width = hints ? 136 : Math.max(90, order.length * 34 + 22);
        this._cluePanel(clue.x, clue.y, width, hints ? 88 : clue.concealOrder ? 28 : 48, lock?.failed ? 'error' : lock?.complete ? 'ready' : '');
        if (hints) {
          const color = '#ddcca3';
          this._glyph(hints.before?.[0], clue.x - 31, clue.y - 23, 16, color);
          this._glyph('right', clue.x, clue.y - 23, 12, '#9d8c65');
          this._glyph(hints.before?.[1], clue.x + 31, clue.y - 23, 16, color);
          this.ctx.fillStyle = '#6c654e'; this.ctx.fillRect(clue.x - 53, clue.y - 7, 106, 1);
          for (let i = 0; i < order.length; i++) {
            const x = clue.x + (i - (order.length - 1) / 2) * 30;
            this.ctx.strokeStyle = '#737864'; this.ctx.lineWidth = 1; this.ctx.strokeRect(x - 10, clue.y + 3, 20, 21);
            if (i === order.length - 1) this._glyph(hints.last, x, clue.y + 13, 15, color);
          }
        }
        const start = clue.x - (order.length - 1) * 17;
        for (let i = 0; i < order.length; i++) {
          if (!clue.concealOrder) {
            this._glyph(order[i], start + i * 34, clue.y - 2, 15, lock?.failed ? '#dba080' : '#ddcca3');
            if (i < order.length - 1) this._glyph('right', start + i * 34 + 17, clue.y - 2, 9, '#877d59');
          }
          this.ctx.fillStyle = i < (lock?.progress || 0) || lock?.complete ? '#abd9b8' : lock?.failed ? '#b87358' : '#49564b';
          this.ctx.fillRect(start + i * 34 - 4, clue.y + (hints ? 32 : clue.concealOrder ? -2 : 12), 8, 4);
        }
      } else if (clue.kind === 'pressure') {
        const circuit = (state.pressureCircuits || []).find(item => item.id === clue.pressureId);
        if (circuit) this._pressureControl(clue, circuit, state);
      } else if (clue.kind === 'direction') {
        const belt = (state.conveyors || []).find(item => item.leverId === clue.leverId || item.id === clue.conveyorId);
        this._cluePanel(clue.x, clue.y, 94, 39);
        this._glyph('left', clue.x - 23, clue.y, 23, belt?.speed < 0 ? '#e3d1a2' : '#556150');
        this._glyph('right', clue.x + 23, clue.y, 23, belt?.speed > 0 ? '#e3d1a2' : '#556150');
        this.ctx.fillStyle = '#8c805c'; this.ctx.fillRect(clue.x - 1, clue.y - 8, 2, 16);
      } else if (clue.kind === 'weight') {
        const count = Math.max(1, clue.requiredCount || 2);
        const linked = clue.plateId ? (state.plates || []).filter(item => item.id === clue.plateId) : clue.plateIds ? (state.plates || []).filter(item => clue.plateIds.includes(item.id)) : (state.plates || []);
        if (linked.some(item => item.balanceBeamId)) {
          this._balanceSign(clue.x, clue.y, linked.some(item => item.active));
          continue;
        }
        const filled = linked.length === 1 ? Math.floor(clamp(linked[0].weight / linked[0].minMass, 0, 1) * count + .001) : linked.filter(item => item.active).length;
        this._weightSign(clue.x, clue.y, count, filled, true);
        if (clue.requirements?.length) {
          const goals = linked.map((item, i) => `${Math.round((item.weight || 0) * 10) / 10} / ${clue.requirements[i] ?? item.minMass}`);
          this._worldCaption(goals.join('     ·     '), clue.x, clue.y + 37, { color: linked.every(item => item.active) ? '#b9dfc0' : '#dbc69a', force: true });
        }
      } else if (clue.kind === 'story' || clue.kind === 'combat') {
        const members = (state.enemies || []).filter(enemy => clue.groupId ? enemy.groupId === clue.groupId : true);
        const restored = !!state.boss?.defeated || members.length > 0 && members.every(enemy => enemy.defeated);
        const ctx = this.ctx, color = restored ? '#a2d4b8' : '#bf8055';
        this._cluePanel(clue.x, clue.y, 49, 57, restored ? 'ready' : '');
        this._controlMark(clue.x, clue.y - 3, 27, color);
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = restored ? '#8aa991' : '#5c6350';
          ctx.fillRect(clue.x - 12 + i * 9, clue.y + 17, 5, 2);
        }
        ctx.strokeStyle = '#2a3b3b'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(clue.x, clue.y + 29); ctx.lineTo(clue.x, clue.y + 45); ctx.lineTo(clue.x + 28, clue.y + 45); ctx.stroke();
        ctx.strokeStyle = restored ? '#9cbd92' : '#795f42'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
  }

  _pressureControl(clue, circuit, state) {
    const ctx = this.ctx, scale = this._displayScale();
    const width = Math.min(302 * scale, this.width - 32 * scale), height = 76 * scale;
    const x = clamp(clue.x, this.camera.x + width / 2 + 12 * scale, this.camera.x + this.width - width / 2 - 12 * scale), y = clue.y - (scale - 1) * 24;
    // Visible pipes tie each valve and the gate to the same measured tank.
    ctx.save();
    for (const [id, live] of [[circuit.inletId, circuit.inletOpen], [circuit.exhaustId, circuit.exhaustOpen], [circuit.powerId, circuit.delivering || circuit.complete]]) {
      const valve = (state.levers || []).find(item => item.id === id);
      if (!valve) continue;
      ctx.beginPath(); ctx.moveTo(x, y + height / 2); ctx.lineTo(x, y + height / 2 + 16);
      ctx.lineTo(valve.x, y + height / 2 + 16); ctx.lineTo(valve.x, valve.y - 26);
      ctx.strokeStyle = '#172a2e'; ctx.lineWidth = 7; ctx.stroke();
      ctx.strokeStyle = live ? '#9cceb5' : '#756647'; ctx.lineWidth = 2; ctx.stroke();
    }
    const gate = (state.doors || []).find(item => item.pressureCircuitId === circuit.id);
    if (gate) {
      ctx.beginPath(); ctx.moveTo(x + width / 2, y); ctx.lineTo(gate.x, y); ctx.lineTo(gate.x, gate.y - gate.h / 2);
      ctx.strokeStyle = '#172a2e'; ctx.lineWidth = 7; ctx.stroke();
      ctx.strokeStyle = circuit.complete ? '#a9dabb' : circuit.delivering ? '#dcc88b' : '#756647'; ctx.lineWidth = 2; ctx.stroke();
    }
    this._cluePanel(x, y, width, height, circuit.complete ? 'ready' : circuit.status === 'high' ? 'error' : '');
    const left = x - width / 2 + 20 * scale, barWidth = width - 40 * scale;
    ctx.fillStyle = '#513f35'; ctx.fillRect(left, y - 3 * scale, barWidth, 10 * scale);
    ctx.fillStyle = '#557d65'; ctx.fillRect(left + barWidth * circuit.safeMin / 100, y - 3 * scale, barWidth * (circuit.safeMax - circuit.safeMin) / 100, 10 * scale);
    const needle = left + barWidth * clamp(circuit.pressure / 100, 0, 1);
    ctx.fillStyle = circuit.safe ? '#d2ecd5' : '#efbe88'; ctx.fillRect(needle - scale, y - 8 * scale, 2 * scale, 20 * scale);
    ctx.font = `600 ${12 * scale}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#e4d8b9';
    ctx.fillText(`압력 ${Math.round(circuit.pressure)} / 100  ·  안전 ${circuit.safeMin}~${circuit.safeMax}`, x, y - 23 * scale, width - 24 * scale);
    const messages = {
      high: '압력이 높아요 · 배기를 열어 낮추세요', low: '압력이 낮아요 · 유입을 열어 채우세요',
      venting: circuit.powerOpen ? '배기로 새고 있어요 · 배기를 닫으세요' : '압력이 내려갑니다 · 계기를 보세요',
      ready: '안전 구간 · 동력을 열어 보내세요', powering: '관문에 동력을 보내고 있습니다', complete: '관문 동력 연결 · 통과하세요',
    };
    ctx.font = `${11 * scale}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
    ctx.fillStyle = circuit.complete ? '#b9e4c5' : '#e0cba5';
    ctx.fillText(messages[circuit.status] || '', x, y + 22 * scale, width - 22 * scale);
    ctx.fillStyle = '#293f3b'; ctx.fillRect(left, y + height / 2 - 5 * scale, barWidth, 3 * scale);
    ctx.fillStyle = '#b9ddad'; ctx.fillRect(left, y + height / 2 - 5 * scale, barWidth * (circuit.progress || 0), 3 * scale);
    ctx.restore();
  }

  _worldCaption(text, x, y, { color = '#e3d8bc', force = false } = {}) {
    if (this.lastState?.cinematic) return;
    const ctx = this.ctx, scale = this._displayScale(), font = 12 * scale;
    const available = Math.min(this.width - 36 * scale, 470 * scale);
    if (available <= 0) return;
    ctx.save(); ctx.font = `${font}px "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", sans-serif`;
    const measure = value => ctx.measureText(value)?.width ?? String(value).length * font * .65;
    const words = String(text).split(/\s+/), lines = []; let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > available - 24 * scale) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, 3), width = Math.min(available, Math.max(...shown.map(measure), 20 * scale) + 24 * scale), height = shown.length * 18 * scale + 12 * scale;
    x = clamp(x, this.camera.x + width / 2 + 14 * scale, this.camera.x + this.width - width / 2 - 14 * scale);
    y = clamp(y, this.camera.y + (this.touchControls ? 132 : 100) * scale + height / 2, this.camera.y + this.height - (this.touchControls ? 140 : 70) * scale - height / 2);
    ctx.fillStyle = '#0b1b22eb'; ctx.fillRect(x - width / 2, y - height / 2, width, height);
    ctx.fillStyle = force ? '#7b9d85' : '#8e7d56'; ctx.fillRect(x - width / 2, y - height / 2, 2, height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
    for (let i = 0; i < shown.length; i++) ctx.fillText(shown[i], x + 1, y + (i - (shown.length - 1) / 2) * 18 * scale, width - 20 * scale);
    ctx.restore();
  }

  _weightSign(x, y, count, filled, mounted = false, footY = null) {
    const ctx = this.ctx, width = Math.max(48, count * 26 + 16);
    if (!mounted) {
      const bottom = footY ?? y + 42;
      ctx.fillStyle = '#26363a'; ctx.fillRect(x - 3, y + 18, 6, bottom - y - 18);
      ctx.fillStyle = '#81724f'; ctx.fillRect(x - 3, y + 18, 1, bottom - y - 19); ctx.fillRect(x - 9, bottom - 3, 18, 3);
    }
    this._cluePanel(x, y, width, 41, filled >= count ? 'ready' : '');
    for (let i = 0; i < count; i++) {
      const px = x + (i - (count - 1) / 2) * 26;
      this._object(0, px, y - 3, 19, 19);
      ctx.fillStyle = i < filled ? '#b2dcb8' : '#515e50';
      ctx.fillRect(px - 4, y + 10, 8, 3);
      if (i < count - 1) {
        ctx.fillStyle = '#c8b988'; ctx.fillRect(px + 11, y - 4, 4, 1); ctx.fillRect(px + 12, y - 5, 1, 3);
      }
    }
  }

  _balanceSign(x, y, active) {
    this._cluePanel(x, y, 106, 56, active ? 'ready' : '');
    const ctx = this.ctx;
    ctx.strokeStyle = '#c7b185'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 30, y + 13); ctx.lineTo(x + 31, y + 1); ctx.stroke();
    ctx.fillStyle = '#9a8a60'; ctx.beginPath(); ctx.moveTo(x, y + 7); ctx.lineTo(x - 7, y + 18); ctx.lineTo(x + 7, y + 18); ctx.closePath(); ctx.fill();
    this._object(0, x - 24, y + 2, 15, 15);
    this._glyph('left', x + 13, y - 12, 21, active ? '#b6ddbe' : '#e2c48e');
  }

  _conveyorWiring(state) {
    const ctx = this.ctx;
    for (const belt of state.conveyors || []) {
      if (!belt.leverId) continue;
      const lever = (state.levers || []).find(item => item.id === belt.leverId);
      if (!lever) continue;
      const y = belt.y + belt.h / 2 + 12;
      ctx.strokeStyle = '#122026'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(lever.x, lever.y + 34); ctx.lineTo(lever.x, y); ctx.lineTo(belt.x, y); ctx.lineTo(belt.x, belt.y + 4); ctx.stroke();
      ctx.strokeStyle = belt.powered ? '#9d9b6d' : '#736343'; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  _powerWiring(state) {
    const ctx = this.ctx;
    for (const link of this.level.powerLinks || []) {
      const source = (state.enemies || []).find(enemy => enemy.id === link.fromEnemyId);
      const device = [...(state.lifts || []), ...(state.doors || []), ...(state.conveyors || [])].find(item => item.id === link.toDeviceId);
      if (!source || !device) continue;
      const live = source.defeated, sy = source.y + source.h / 2, bottom = Math.max(sy, device.baseY || device.y) + 35;
      ctx.strokeStyle = '#14262c'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(source.x, sy); ctx.lineTo(source.x, bottom); ctx.lineTo(device.x, bottom); ctx.lineTo(device.x, device.y + device.h / 2); ctx.stroke();
      ctx.strokeStyle = live ? '#8eae8f' : '#7c6745'; ctx.lineWidth = 2; ctx.stroke();
      for (let x = Math.min(source.x, device.x) + 20; x < Math.max(source.x, device.x); x += 65) {
        ctx.fillStyle = live ? '#b2d1a3' : '#464b3c'; ctx.fillRect(x - 2, bottom - 2, 4, 4);
      }
      this._controlMark(device.x - device.w * .3, device.y + device.h / 2 + 18, 12, live ? '#b2d8b0' : '#a88155');
    }
  }

  _valve(valve, player, playing, { next = false, completed = false, failed = false, enabled = true, boss = false } = {}) {
    if (!this._visible(valve.x, valve.y, 110, 160)) return;
    const ctx = this.ctx, color = failed ? '#de9c7d' : completed || next ? '#acd9ba' : enabled ? '#c5ad79' : '#657368';
    const centerY = valve.y - 4;
    ctx.fillStyle = '#25343a'; ctx.fillRect(valve.x - 6, centerY + 13, 12, 29);
    ctx.fillStyle = '#7c6c4c'; ctx.fillRect(valve.x - 4, centerY + 13, 2, 28); ctx.fillRect(valve.x - 19, valve.y + 34, 38, 6);
    if (next && enabled) this._glow(valve.x, centerY, 35, 'rgba(156,220,188,.16)');
    const angle = completed || valve.active ? Math.PI / 4 : 0;
    if (boss) this._bossSprite(6, valve.x, centerY, 47, 47, angle);
    else this._object(9, valve.x, centerY, 47, 47, angle);
    ctx.fillStyle = '#203039'; ctx.beginPath(); ctx.arc(valve.x, centerY, 6, 0, TAU); ctx.fill();
    ctx.fillStyle = color; ctx.fillRect(valve.x - 2, centerY - 2, 4, 4);
    if (valve.pressureRole) {
      const scale = this._displayScale(), labelY = valve.y - 31 - 16 * scale;
      this._cluePanel(valve.x, labelY, 50 * scale, 32 * scale, completed ? 'ready' : '');
      this._glyph(valve.label, valve.x, labelY - 7 * scale, 12 * scale, color);
      this._glyph(valve.active ? '열림' : '닫힘', valve.x, labelY + 7.5 * scale, 10 * scale, color);
    } else {
      this._cluePanel(valve.x, valve.y - 42, 31, 23, failed ? 'error' : completed ? 'ready' : '');
      this._glyph(valve.glyph || valve.label || '?', valve.x, valve.y - 42, 12, color);
    }
    if (next && enabled) this._glyph('down', valve.x, valve.y - 61, 9, '#c5e5c9');
    if (completed) {
      ctx.fillStyle = '#b8e0bd'; ctx.fillRect(valve.x - 8, valve.y + 27, 16, 3);
    }
    if (playing && enabled && !this.guidanceCue && (!valve.pressureRole || this._displayScale() <= 1.5) && Math.hypot(player.x - valve.x, player.y - valve.y) <= (valve.radius || 95)) {
      this._keyCue(this.touchControls ? '조작' : 'F', valve.x, valve.y - 84, this.touchControls ? 42 : 28);
    }
  }

  _bossNodes(boss) {
    if (!boss?.nodes?.length) return;
    const ctx = this.ctx, floor = boss.y + boss.h / 2;
    for (const node of boss.nodes) {
      const socketX = boss.x + (node.x < boss.x ? -1 : 1) * boss.w * .28;
      const top = node.y - node.h / 2;
      const compressed = typeof node.compressed === 'number' ? clamp(node.compressed, 0, 1) : node.compressed ? 1 : 0;
      const flash = typeof node.hitFlash === 'number' ? clamp(node.hitFlash, 0, 1) : node.hitFlash ? 1 : 0;
      ctx.strokeStyle = '#111e25'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(node.x, top + 18); ctx.lineTo(node.x, floor + 35); ctx.lineTo(socketX, floor + 35); ctx.lineTo(socketX, floor - 24); ctx.stroke();
      ctx.strokeStyle = '#806046'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = node.charged ? '#9dcaac' : '#b18d5a'; ctx.lineWidth = 1; ctx.stroke();
      this._object(7, node.x, top + 38, node.w + 22, 15);
      const height = 32 - compressed * 9;
      this._object(4, node.x, top + height / 2, node.w, height);
      const color = node.charged ? '#acdaba' : node.next ? '#e6bd7d' : node.required ? '#baa170' : '#6c7158';
      ctx.fillStyle = color; ctx.fillRect(node.x - node.w / 2 + 13, top, node.w - 26, 2);
      this._glyph(node.label || '?', node.x, top + 13, 12, color);
      for (const side of [-1, 1]) {
        ctx.fillStyle = node.charged ? '#b3e0bf' : node.next ? '#cfa56d' : '#526354';
        ctx.fillRect(node.x + side * (node.w / 2 - 22) - 3, top + 8, 6, 4);
      }
      if (node.next && !boss.defeated) {
        const beingTargeted = (boss.pistons || []).some(piston => ['warning', 'dropping'].includes(piston.state) && Math.abs(piston.targetX - node.x) < node.w * .65);
        if (!beingTargeted) this._glyph('down', node.x, top - 20, 12, '#e9c58c');
        this._glow(node.x, top + 4, node.w * .53, 'rgba(209,168,98,.07)');
      }
      if (flash > 0) this._glow(node.x, top, node.w * .62, `rgba(223,211,160,${flash * .18})`);
    }
  }

  _bossArena(boss) {
    if (!boss?.arena) return;
    const ctx = this.ctx, arena = boss.arena;
    this._arenaTransformation(boss);
    for (const lift of arena.lifts || []) {
      if (!lift.active || !this._visible(lift.x, lift.y, lift.w + 50, 620)) continue;
      const ceiling = arena.combatFloorY - 170, floor = arena.baseFloorY + 40;
      for (const side of [-1, 1]) {
        const x = lift.x + side * lift.w * .37;
        ctx.fillStyle = '#15262c'; ctx.fillRect(x - 6, ceiling, 12, floor - ceiling);
        ctx.fillStyle = '#78694c'; ctx.fillRect(x - 4, ceiling, 2, floor - ceiling);
        ctx.fillStyle = '#394940'; ctx.fillRect(x + 1, ceiling, 2, floor - ceiling);
        for (let y = ceiling + 15; y < floor; y += 27) { ctx.fillStyle = '#907a51'; ctx.fillRect(x - 5, y, 10, 3); }
        this._chain({ x, y: ceiling }, { x, y: lift.y - lift.h / 2 }, true);
      }
      this._object(9, lift.x, ceiling + 8, 38, 38, this.reducedMotion ? 0 : (lift.progress || 0) * Math.PI * 3);
    }
    for (const block of [...(arena.blocks || []), ...(arena.lifts || [])]) {
      if (!block.active || !this._visible(block.x, block.y, block.w, block.h + 40)) continue;
      if (block.h >= 60) this._stone(block);
      else {
        const count = Math.ceil(block.w / 170), piece = block.w / count;
        for (let i = 0; i < count; i++) this._object(7, block.x - block.w / 2 + piece * (i + .5), block.y, piece + 1, block.h, block.angle || 0);
        ctx.fillStyle = arena.mode === 'rooftop' ? '#a2b5aa' : '#c3ad7d'; ctx.fillRect(block.x - block.w / 2, block.y - block.h / 2, block.w, 3);
        ctx.fillStyle = '#10232a'; ctx.fillRect(block.x - block.w / 2 + 3, block.y + block.h / 2 - 4, block.w - 6, 4);
        if (/lift/.test(block.role)) {
          for (const side of [-1, 1]) this._object(9, block.x + side * block.w * .37, block.y + 2, 26, 26, this.reducedMotion ? 0 : (block.progress || 0) * Math.PI * 3);
        } else {
          for (const side of [-1, 1]) {
            const x = block.x + side * block.w * .36;
            const foundation = (arena.blocks || []).find(item => item.role === 'lower-floor');
            const footY = foundation ? foundation.y - foundation.h / 2 : arena.baseFloorY + 100;
            this._hydraulicLink({ x, y: block.y + block.h / 2 }, { x, y: footY }, 19);
            this._object(9, x, footY - 4, 25, 25);
          }
        }
      }
    }
  }

  _arenaTransformation(boss) {
    if (boss.stage !== 'hatching') return;
    const ctx = this.ctx, p = clamp(boss.transition?.fracture ?? ((boss.transitionProgress || 0) - .28) / .62, 0, 1);
    if (p <= 0) return;
    const floor = boss.arena.baseFloorY || 620, center = boss.shellX || 900;
    const visible = this.reducedMotion ? Math.min(1, p * 3) : p;
    ctx.save();
    for (const side of [-1, 1]) {
      const root = center + side * 165;
      ctx.strokeStyle = '#0c1419'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(root, floor - 2); ctx.lineTo(root + side * 29, floor - 13); ctx.lineTo(root + side * 55, floor + 4); ctx.lineTo(root + side * (55 + 140 * visible), floor - 4); ctx.stroke();
      ctx.strokeStyle = '#bcaf75'; ctx.lineWidth = 1; ctx.stroke();
      if (p > .18) for (let i = 0; i < 4; i++) {
        const t = clamp((p - .18 - i * .08) / .55, 0, 1);
        const x = root + side * (38 + i * 43 + (this.reducedMotion ? 0 : t * 18));
        const y = floor + (this.reducedMotion ? t * 24 : t * t * (105 + i * 17));
        ctx.globalAlpha = 1 - t * .75;
        this._bossSprite(7, x, y, 28 + i * 5, 23 + i * 3, this.reducedMotion ? 0 : side * t * (.4 + i * .15));
      }
    }
    ctx.restore();
  }

  _bossMechanisms(boss) {
    if (!boss?.mechanisms?.length) return;
    const ctx = this.ctx, floor = boss.arena?.baseFloorY || 620;
    for (const device of boss.mechanisms) {
      const { x, y, w, h } = device;
      if (!this._visible(x, y, w + 100, 300)) continue;
      if (device.kind === 'feedLock') {
        if (boss.phase !== 1 || !device.active) continue;
        const top = y - h / 2, side = x < boss.shellX ? -1 : 1;
        ctx.strokeStyle = '#162329'; ctx.lineWidth = 11;
        ctx.beginPath(); ctx.moveTo(x, top + 15); ctx.lineTo(x, top + 44); ctx.lineTo(boss.shellX + side * 150, top + 44); ctx.lineTo(boss.shellX + side * 150, floor - 40); ctx.stroke();
        ctx.strokeStyle = device.charged ? '#546556' : '#9f784f'; ctx.lineWidth = 5; ctx.stroke();
        this._object(4, x, top + 14, w, 28);
        ctx.fillStyle = device.charged ? '#a5d0b1' : '#c79f62'; ctx.fillRect(x - w / 2 + 7, top, w - 14, 3);
        this._controlMark(x, top + 14, 18, device.charged ? '#accfae' : '#e5bc76');
        if (!device.charged) {
          this._glyph('down', x, top - 22, 14, '#dab579');
          this._glow(x, top - 1, 55, 'rgba(211,164,92,.09)');
        }
      } else if (device.kind === 'counterweight') {
        if (boss.phase !== 2 || !device.active) continue;
        const top = (device.homeY || 320) - 75, end = (device.latchY || 400) + h / 2 + 13;
        for (const side of [-1, 1]) {
          ctx.fillStyle = '#14252b'; ctx.fillRect(x + side * (w / 2 + 11) - 5, top, 10, end - top);
          ctx.fillStyle = '#816c47'; ctx.fillRect(x + side * (w / 2 + 11) - 3, top, 2, end - top);
        }
        this._chain({ x, y: top }, { x, y: y - h / 2 }, true);
        this._object(0, x, y, w, h);
        this._object(2, x, y - 2, 29, 29);
        ctx.fillStyle = device.latched ? '#acd5b2' : '#c9a574'; ctx.fillRect(x - 16, y + h / 2 - 4, 32, 3);
        for (let i = 0; i < 4; i++) { ctx.fillStyle = i < Math.floor(device.progress * 4) ? '#bfd8b5' : '#444b3f'; ctx.fillRect(x + w / 2 + 17, top + 26 + i * 23, 4, 9); }
        if (!device.latched) {
          this._glyph('down', x, y + h / 2 + 24, 12, '#d7c48d');
          if (this.lastState?.rope?.targetId === device.id) this._keyCue('W', x + w / 2 + 39, y, 24);
        }
      } else if (device.kind === 'relay') {
        if (boss.phase !== 2 || boss.stage !== 'heart') continue;
        ctx.strokeStyle = '#203237'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(x, y - h / 2); ctx.lineTo(x, y - h / 2 - 45); ctx.stroke();
        ctx.strokeStyle = device.active ? '#b19b66' : '#605942'; ctx.lineWidth = 2; ctx.stroke();
        this._cluePanel(x, y, w + 10, h + 3, device.charged ? 'ready' : '');
        this._bossSprite(1, x, y - 4, w * .85, w * .85);
        this._controlMark(x, y - 4, 24, device.charged ? '#b1dfc3' : device.active ? '#e0b877' : '#6e7a6d');
        if (device.active && !device.charged) {
          for (const side of [-1, 1]) this._glyph(side < 0 ? 'right' : 'left', x + side * (w / 2 + 20), y - 3, 12, '#d4b47b');
        }
        this._glow(x, y, 48, device.charged ? 'rgba(152,222,192,.16)' : device.active ? 'rgba(213,168,97,.1)' : 'rgba(0,0,0,0)');
      } else if (device.kind === 'conductor') {
        if (boss.phase < 3 && boss.stage !== 'ascending') continue;
        const top = y - h / 2;
        this._object(7, x, y + 6, w, h + 13);
        ctx.fillStyle = device.required ? '#c4b17b' : '#6c7c6e'; ctx.fillRect(x - w / 2 + 3, top, w - 6, 3);
        for (let i = 0; i < 5; i++) {
          const px = x - 26 + i * 13;
          ctx.fillStyle = device.active || i / 5 < device.progress ? '#b9e0bf' : '#3c594f'; ctx.fillRect(px, top + 5, 7, 3);
        }
        ctx.strokeStyle = '#796748'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y + 19); ctx.lineTo(x, y + 42); ctx.lineTo(boss.shellX, y + 42); ctx.stroke();
        if (device.required && !boss.core.open) this._glyph('down', x, top - 20, 13, '#cce1b7');
        if (device.active) this._glow(x, top + 5, w * .5, 'rgba(167,225,185,.14)');
      } else if (device.kind === 'breaker') {
        if (boss.defeated || !device.active && !device.charged) continue;
        this._bossSprite(1, x, y, w + 26, h + 16);
        this._bossSprite(4, x, y + h * .56, 19, 33);
        this._mechanism(2, x, y - 1, 44, h + 3, device.charged ? .4 : 0);
        this._controlMark(x + w * .35, y - h * .3, 13, device.charged ? '#a6d8bc' : '#d7b680');
        this._glow(x, y, 70, 'rgba(210,189,121,.12)');
        if (boss.interaction?.inRange && device.interactable) this._keyCue('F', x, y - h / 2 - 26);
      }
    }
  }

  _bossEffects(boss, dt) {
    this.bossHitFlash = Math.max(0, this.bossHitFlash - dt * 4);
    if (!boss) { this.previousBoss = null; return; }
    const rushing = boss.attackState === 'active' && ['dive', 'orbit'].includes(boss.pattern);
    const spread = boss.core?.open ? .86 : rushing ? .05 : boss.landing?.active ? .28 : boss.attackState === 'warning' || boss.pattern === 'barrage' ? 1 : .58;
    const blend = this.reducedMotion ? 1 : 1 - Math.exp(-12 * dt);
    this.heartArt.spread += (spread - this.heartArt.spread) * blend;
    const blade = rushing ? (boss.bodyAngle || 0) * -.65 : boss.landing?.active ? .12 : Math.sin(this.clock * 2.1) * .045;
    this.heartArt.blade += (blade - this.heartArt.blade) * blend;
    const previous = this.previousBoss;
    if (previous?.stage === 'intro' && boss.stage !== 'intro') this.snapAfterIntro = true;
    if (!boss.stage || boss.stage === 'shell') this.shellSnapshot = { ...boss, core: { ...boss.core }, pistons: (boss.pistons || []).map(piston => ({ ...piston })) };
    this.bossStagger += ((boss.staggered ? 1 : 0) - this.bossStagger) * (this.reducedMotion ? 1 : 1 - Math.exp(-10 * dt));
    const opening = boss.core?.open || boss.defeated ? 1 : 0;
    this.bossOpen += (opening - this.bossOpen) * (this.reducedMotion ? 1 : 1 - Math.exp(-15 * dt));
    for (const node of boss.nodes || []) {
      if (!node.charged || !previous || previous.charged?.includes(node.id)) continue;
      this.burst(node.x, node.y - 12, '#d8bd88', this.reducedMotion ? 3 : 9, .65);
      for (let i = 0; i < (this.reducedMotion ? 2 : 8); i++) this.particles.push({
        kind: 'steam', x: node.x + (i % 2 ? 1 : -1) * node.w * .3, y: node.y,
        vx: (i % 2 ? 1 : -1) * (25 + Math.random() * 35), vy: -45 - Math.random() * 45,
        age: 0, life: .45 + Math.random() * .3, color: '#d4e3d6', size: 4 + Math.floor(Math.random() * 4), gravity: 0, drag: .1, opacity: .35,
      });
      this.shake(2.5);
    }
    if (previous?.id === boss.id && (boss.hp < previous.hp || boss.defeated && !previous.defeated || ['hatching', 'destroying'].includes(boss.stage) && previous.stage !== boss.stage)) {
      this.bossHitFlash = 1;
      const count = this.reducedMotion ? 5 : boss.defeated || ['hatching', 'destroying'].includes(boss.stage) ? 28 : 12;
      const core = boss.core || boss;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * TAU, speed = 60 + Math.random() * (boss.defeated ? 200 : 140);
        this.particles.push({
          kind: ['heart', 'crown', 'ascending', 'finisher', 'destroying', 'defeated'].includes(boss.stage) ? 'heart-scrap' : 'boss-scrap', x: core.x, y: core.y, vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 50, age: 0, life: .7 + Math.random() * .65,
          color: GOLD, size: 8 + Math.random() * 13, gravity: 260, drag: 1.2,
          angle, spin: (Math.random() - .5) * 10,
        });
      }
      if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
      this.shake(boss.defeated ? 6 : 3.5);
    }
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
    this.previousBoss = { id: boss.id, hp: boss.hp, stage: boss.stage, defeated: boss.defeated, charged: (boss.nodes || []).filter(node => node.charged).map(node => node.id) };
  }

  _bossArm(boss, piston, index) {
    const side = index ? 1 : -1;
    const bob = this.reducedMotion ? 0 : this.bossStagger * 4;
    const shoulder = { x: boss.x + side * boss.w * .38, y: boss.y - 14 + bob };
    const wrist = { x: piston.x, y: piston.y - piston.h / 2 + 5 };
    const extension = clamp(Math.abs(wrist.x - shoulder.x) * .18 + 70, 70, 150);
    const elbow = { x: side < 0 ? Math.min(shoulder.x, wrist.x) - extension : Math.max(shoulder.x, wrist.x) + extension, y: shoulder.y * .55 + wrist.y * .45 - 65 };
    return { shoulder, elbow, wrist };
  }

  _hydraulicLink(a, b, width) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2;
    this._bossSprite(4, (a.x + b.x) / 2, (a.y + b.y) / 2, width, length + 10, angle);
    const ctx = this.ctx;
    const nx = -(b.y - a.y) / Math.max(1, length), ny = (b.x - a.x) / Math.max(1, length);
    ctx.strokeStyle = '#10212a'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(a.x + nx * width * .55, a.y + ny * width * .55);
    ctx.quadraticCurveTo((a.x + b.x) / 2 + nx * (width + 7), (a.y + b.y) / 2 + ny * (width + 7), b.x + nx * width * .55, b.y + ny * width * .55); ctx.stroke();
    ctx.strokeStyle = '#8a674b'; ctx.lineWidth = 2; ctx.stroke();
  }

  _bossBody(boss) {
    if (!boss) return;
    if (boss.stage === 'destroying') { this._destroyingBoss(boss); return; }
    if (['heart', 'ascending', 'crown', 'finisher', 'defeated'].includes(boss.stage)) {
      this._shellWreck(boss);
      for (const ghost of this.heartAfterimages) {
        this.ctx.save(); this.ctx.globalAlpha = ghost.life / .15 * .12;
        this._heartBody(ghost, false); this.ctx.restore();
      }
      this._heartBody(boss);
      if (boss.stage === 'finisher') {
        const breaker = (boss.mechanisms || []).find(item => item.kind === 'breaker');
        if (breaker) {
          const ctx = this.ctx;
          for (const side of [-1, 1]) {
            ctx.strokeStyle = '#17282c'; ctx.lineWidth = 6;
            ctx.beginPath(); ctx.moveTo(boss.core.x + side * 31, boss.core.y + 26); ctx.quadraticCurveTo(breaker.x + side * 57, breaker.y - 58, breaker.x + side * 21, breaker.y - 27); ctx.stroke();
            ctx.strokeStyle = '#c4ad70'; ctx.lineWidth = 1; ctx.stroke();
          }
        }
      }
      return;
    }
    if (boss.stage !== 'hatching') { this._shellBody(boss); return; }
    const ctx = this.ctx, progress = clamp(boss.transitionProgress || 0, 0, 1);
    const sx = boss.shellX ?? boss.x, sy = boss.shellY ?? boss.y;
    const shell = this.shellSnapshot || { ...boss, x: sx, y: sy, w: boss.shellW || 560, h: boss.shellH || 540 };
    const opened = clamp(boss.transition?.shellSplit ?? (progress - .16) / .62, 0, 1), eased = opened * opened * (3 - 2 * opened);
    this._glow(sx, sy, 240, `rgba(204,228,181,${Math.sin(progress * Math.PI) * .19})`);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(sx + side * eased * (this.reducedMotion ? 65 : 205), sy + eased * (this.reducedMotion ? 18 : 145));
      ctx.rotate(this.reducedMotion ? 0 : side * eased * .23); ctx.translate(-sx, -sy);
      ctx.beginPath(); ctx.rect(side < 0 ? sx - 900 : sx, sy - 600, 900, 1400); ctx.clip();
      ctx.globalAlpha = 1 - clamp((progress - .72) / .28, 0, 1) * .9;
      this._shellBody({ ...shell, hp: 0, defeated: false, core: { ...shell.core, x: sx, y: sy, open: false } });
      ctx.restore();
    }
    if (progress > .60) {
      const reveal = clamp(boss.transition?.reveal ?? (progress - .60) / .40, 0, 1);
      const lift = this.reducedMotion ? 0 : (1 - reveal) ** 2 * 68;
      ctx.save(); ctx.globalAlpha = Math.min(1, reveal * 2.5);
      this._heartBody({ ...boss, stage: 'heart', x: sx, y: sy + lift, w: 112, h: 220, visualW: 370, visualH: 280, pattern: 'recover', attackState: 'waiting', bodyAngle: 0, core: { ...boss.core, x: sx, y: sy + 8 + lift, open: false } });
      ctx.restore();
    }
    if (progress > .78) { ctx.save(); ctx.globalAlpha = clamp((progress - .78) / .22, 0, 1); this._shellWreck(boss); ctx.restore(); }
  }

  _shellWreck(boss) {
    const x = boss.shellX ?? 900, floor = (boss.shellY ?? 350) + (boss.shellH ?? 540) / 2;
    const displaced = boss.arena?.mode === 'fractured' || boss.arena?.mode === 'rooftop';
    const spread = displaced ? 475 : 225;
    const ctx = this.ctx;
    ctx.save(); ctx.globalAlpha *= .68;
    this._bossSprite(7, x - spread, floor - 29, 162, 103, -.28);
    this._bossSprite(7, x + spread + 5, floor - 21, 145, 91, .32, true);
    this._bossSprite(6, x - spread - 70, floor + 5, 87, 87, .38);
    this._bossSprite(4, x + spread + 70, floor - 6, 29, 119, 1.28);
    ctx.restore();
  }

  _destroyingBoss(boss) {
    this._shellWreck(boss);
    const ctx = this.ctx, p = clamp(boss.transitionProgress || 0, 0, 1), core = boss.core || boss;
    const separation = this.reducedMotion ? p * 36 : Math.max(0, p - .12) * 210;
    const fall = this.reducedMotion ? p * 20 : Math.pow(Math.max(0, p - .16), 2) * 180;
    if (p < .25) this._heartBody({ ...boss, stage: 'crown', core: { ...core, open: true } });
    else {
      for (const side of [-1, 1]) this._atlasSprite('heart', 4, core.x + side * (70 + separation), core.y - 18 + fall, 134, 79, this.reducedMotion ? 0 : side * p * 1.25, side > 0);
      const anchor = this.assets.heartMeta?.cellFrames?.[0]?.coreAnchor || [.5, .39];
      ctx.save(); ctx.globalAlpha = 1 - clamp((p - .65) / .35, 0, 1) * .55;
      this._atlasSprite('heart', 0, core.x, core.y, 138, 245, this.reducedMotion ? 0 : -.12 + p * .27, false, anchor); ctx.restore();
      this._atlasSprite('heart', 7, core.x + 53 * Math.sin(p * 2.8), core.y + 55 + fall * .7, 52, 56, this.reducedMotion ? 0 : p * 2.3);
    }
    const release = Math.sin(Math.PI * p);
    this._glow(core.x, core.y, 100 + p * 80, `rgba(206,226,182,${release * .16})`);
    if (p < .65) {
      ctx.strokeStyle = `rgba(207,224,181,${Math.sin(Math.PI * p / .65) * .18})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(core.x, core.y, 25 + p * 210, 0, TAU); ctx.stroke();
    }
  }

  _bossMusicLight(boss) {
    if (this.reducedMotion || boss.defeated) return .35;
    const energy = clamp(Number.isFinite(boss.musicEnergy) ? boss.musicEnergy : .4, 0, 1);
    const accent = clamp(Number.isFinite(boss.beatAccent) ? boss.beatAccent : .5, 0, 1);
    const beat = Math.pow(1 - clamp(boss.beatPhase || 0, 0, 1), 3);
    // Only small lamps react to the analysed track; world exposure stays fixed.
    return (energy * .55 + accent * beat * .45) * (.18 + (boss.cinematicActivation ?? 1) * .82);
  }

  _heartBody(boss, details = true) {
    const ctx = this.ctx, core = boss.core || boss;
    const defeated = boss.stage === 'defeated' || boss.defeated;
    if (defeated) {
      const floor = (boss.shellY ?? 350) + (boss.shellH ?? 540) / 2;
      const fall = this.reducedMotion ? 1 : clamp(this.victoryTime / 1.2, 0, 1);
      const y = Math.min(floor - 42, boss.y + 240 * fall * fall);
      this._atlasSprite('heart', 6, boss.x, y, 230, 84);
      if (details) this._glow(boss.x - 20, y - 3, 48, 'rgba(157,225,189,.1)');
      return;
    }
    const exposed = !!core.open;
    this._heartArticulated(boss);
    if (!details) return;
    const musicLight = this._bossMusicLight(boss);
    if (!exposed) this._glow(core.x, core.y, 39, `rgba(230,181,121,${.025 + musicLight * .035})`);
    if (exposed) {
      this._glow(core.x, core.y, 70, `rgba(174,229,197,${.11 + musicLight * .045})`);
      ctx.strokeStyle = 'rgba(186,230,204,.45)'; ctx.lineWidth = 1;
      for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(core.x, core.y, core.r + 5, side < 0 ? Math.PI - .28 : -.28, side < 0 ? Math.PI + .28 : .28); ctx.stroke(); }
      if (core.pullProgress > 0) {
        ctx.strokeStyle = '#f0d5a1'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(core.x, core.y, core.r + 8, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(core.pullProgress, 0, 1)); ctx.stroke();
      }
    }
    if (boss.hurtFlash > 0 || this.bossHitFlash > 0) this._glow(core.x, core.y, 75, `rgba(246,231,178,${Math.max(boss.hurtFlash || 0, this.bossHitFlash) * .22})`);
  }

  _heartArticulated(boss) {
    const ctx = this.ctx, image = this.assets.heart, core = boss.core || boss;
    if (!ready(image)) return;
    const scene = this.lastState?.cinematic;
    const deploy = scene?.actorId === boss.id && scene.kind === 'bossPhase2' && !this.reducedMotion ? smooth(this.cinematicShot?.arrivalProgress ?? 1) : 1;
    const spread = mix(.12, this.heartArt.spread, deploy), exposed = !!core.open;
    const beat = this._bossMusicLight(boss);
    const shake = this.reducedMotion ? 0 : this.bossHitFlash * Math.sin(this.clock * 75) * .025;
    const flap = this.reducedMotion ? 0 : Math.sin(this.clock * (boss.attackState === 'warning' ? 6 : 3.1)) * .045;
    ctx.save(); ctx.translate(core.x, core.y); ctx.rotate((boss.bodyAngle || 0) + shake);
    // The original atlas already includes a separate hinged wing and blade.
    // Registered crops remove the baked wings from the cage: no duplicate
    // silhouette or decorative orbit floats above the real machine.
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(side * 42, -17); ctx.scale(-side, 1);
      ctx.rotate(-1.03 * (1 - spread) + flap * (side < 0 ? 1 : .84));
      ctx.drawImage(image, 33, 540, 424, 249, -385 * .32, -70 * .32, 424 * .32, 249 * .32);
      ctx.restore();
    }
    ctx.save(); ctx.translate(0, 37); ctx.rotate(this.heartArt.blade);
    ctx.drawImage(image, 618, 471, 81, 396, -7, -5, 14, 70);
    ctx.restore();
    const closed = { rect: [552, 129, 134, 141], pivot: [60, 46] };
    const opened = { rect: [1471, 134, 141, 143], pivot: [70, 59] };
    const part = exposed ? opened : closed, [sx, sy, sw, sh] = part.rect;
    ctx.drawImage(image, sx, sy, sw, sh, -part.pivot[0] * .65, -part.pivot[1] * .65, sw * .65, sh * .65);
    ctx.save(); ctx.translate(0, -30); ctx.rotate(this.reducedMotion ? 0 : Math.sin(this.clock * 1.6) * .018 - shake * .6);
    ctx.drawImage(image, 578, 9, 84, 125, -42 * .60, -114 * .60, 84 * .60, 125 * .60);
    ctx.restore();
    // Small, embedded vent lamps show the overload; they belong to the cage.
    if (boss.phase >= 3) for (const side of [-1, 1]) {
      const hot = boss.overload?.active ? .65 + beat * .35 : .3 + beat * .2;
      ctx.fillStyle = `rgba(231,139,80,${hot})`; ctx.fillRect(side * 31 - 1, -7, 3, 6); ctx.fillRect(side * 28 - 1, 7, 2, 4);
    }
    ctx.restore();
  }

  _shellBody(boss) {
    if (!boss || !this._visible(boss.x, boss.y, boss.w + 620, boss.h + 100)) return;
    const ctx = this.ctx, core = boss.core || { x: boss.x, y: boss.y, r: 44 };
    const musicLight = this._bossMusicLight(boss);
    const color = boss.phase >= 3 ? '#d9946c' : boss.phase === 2 ? '#d2ac75' : '#c7bb88';
    const bob = this.reducedMotion ? 0 : this.bossStagger * 4 + this.bossHitFlash * 3;
    // Each hammer is the end of the engine's hydraulic arm. The wrist follows
    // the actual Matter body, including the wind-up, impact and retraction.
    for (let i = 0; i < (boss.pistons || []).length; i++) {
      const piston = boss.pistons[i], arm = this._bossArm(boss, piston, i);
      this._hydraulicLink(arm.shoulder, arm.elbow, 42);
      this._hydraulicLink(arm.elbow, arm.wrist, 34);
      const angle = this.reducedMotion ? 0 : Math.atan2(arm.wrist.y - arm.elbow.y, arm.wrist.x - arm.elbow.x);
      this._bossSprite(6, arm.elbow.x, arm.elbow.y, 53, 53, angle);
      ctx.fillStyle = '#253039'; ctx.beginPath(); ctx.arc(arm.elbow.x, arm.elbow.y, 9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#bba274'; ctx.fillRect(arm.elbow.x - 3, arm.elbow.y - 3, 6, 6);
    }
    this._glow(core.x, core.y, boss.w * .52, boss.defeated ? 'rgba(156,214,179,.12)' : `rgba(124,105,66,${.045 + musicLight * .025})`);
    ctx.save();
    ctx.globalAlpha *= boss.defeated ? .78 : 1;
    this._bossSprite(0, boss.x, boss.y + bob, boss.w, boss.h);
    const rotation = this.reducedMotion || boss.defeated ? 0 : ((boss.beatIndex || 0) + (boss.beatPhase || 0)) * Math.PI / 8;
    // Stagger slows the transmission instead of adding a flashing overlay.
    const gearing = boss.staggered ? Math.floor(rotation * 4) / 4 : rotation;
    this._bossSprite(6, boss.x - boss.w * .215, boss.y - boss.h * .335 + bob, boss.w * .225, boss.w * .225, gearing);
    this._bossSprite(6, boss.x + boss.w * .215, boss.y - boss.h * .335 + bob, boss.w * .225, boss.w * .225, -gearing);
    for (let i = 0; i < (boss.pistons || []).length; i++) {
      const arm = this._bossArm(boss, boss.pistons[i], i), x = arm.shoulder.x, y = arm.shoulder.y;
      const angle = this.reducedMotion ? 0 : Math.atan2(arm.elbow.y - y, arm.elbow.x - x);
      this._bossSprite(6, x, y, 83, 83, angle);
      ctx.fillStyle = '#24313a'; ctx.beginPath(); ctx.arc(x, y, 13, 0, TAU); ctx.fill();
      ctx.fillStyle = boss.staggered || boss.defeated ? '#abd6b9' : color;
      ctx.fillRect(Math.round(x - 4), Math.round(y - 4), 8, 8);
      this._glow(x, y, 22, `rgba(218,180,112,${.025 + musicLight * .025})`);
    }
    for (const side of [-1, 1]) {
      this._object(7, boss.x + side * boss.w * .31, boss.y + boss.h * .493, boss.w * .28, 18);
      this._pressureGauge(boss.x + side * boss.w * .29, boss.y + boss.h * .275, 39, boss.pressure || 0, boss.nodeReady || boss.defeated);
    }
    // Chipped armour accumulates across phases without hiding the core target.
    if (boss.phase > 1 || boss.defeated) {
      ctx.strokeStyle = '#17262a'; ctx.lineWidth = 3;
      for (let i = 0; i < boss.phase - 1; i++) {
        const side = i ? 1 : -1, x = boss.x + side * boss.w * .23;
        ctx.beginPath(); ctx.moveTo(x, boss.y + 111); ctx.lineTo(x + side * 10, boss.y + 127);
        ctx.lineTo(x + side * 4, boss.y + 138); ctx.lineTo(x + side * 15, boss.y + 153); ctx.stroke();
        ctx.strokeStyle = '#9b8054'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    ctx.restore();
    const diameter = core.r * 4.05;
    const exposed = core.open || boss.defeated;
    const face = { x: boss.x, y: boss.y };
    const lowered = Math.max(0, core.y - face.y);
    if (exposed) this._glow(core.x, core.y, diameter * .72, `rgba(161,233,206,${.12 + musicLight * .065})`);
    this._bossSprite(1, face.x, face.y, diameter, diameter);
    const slide = this.bossOpen * core.r * 1.7;
    const shutterW = diameter * .53, shutterH = diameter * 1.08;
    this._bossSprite(5, face.x - shutterW / 2 - slide, face.y, shutterW, shutterH);
    this._bossSprite(5, face.x + shutterW / 2 + slide, face.y, shutterW, shutterH, 0, true);
    if (lowered > 10) {
      for (const side of [-1, 1]) this._bossSprite(4, face.x + side * 27, face.y + lowered / 2, 16, lowered + 25);
      this._object(7, core.x, core.y + 45, 111, 15);
    }
    if (exposed || lowered > 10) {
      const carriage = diameter - (diameter - 102) * clamp(lowered / 90, 0, 1);
      this._bossSprite(exposed ? 2 : 1, core.x, core.y, carriage, carriage);
      this._controlMark(core.x, core.y, exposed ? 15 : 10, exposed ? '#d5edcc' : '#b07a4d');
    } else this._controlMark(face.x, face.y, 16, '#c19660');
    const order = (boss.nodeOrder || []).map(id => (boss.nodes || []).find(node => node.id === id)).filter(Boolean);
    if (order.length) {
      const py = boss.y + boss.h * .35, panelWidth = 90 + order.length * 33;
      this._cluePanel(boss.x, py, panelWidth, 51, boss.nodeFailed ? 'error' : boss.nodeReady || boss.defeated ? 'ready' : '');
      const start = boss.x - panelWidth / 2 + 28;
      this._bossSprite(3, start, py - 4, 31, 20);
      this._glyph('right', start + 26, py - 4, 10, '#b7a071');
      for (let i = 0; i < order.length; i++) {
        const x = start + 51 + i * 33, node = order[i];
        this._glyph(node.label || '?', x, py - 4, 15, node.next ? '#ead39f' : node.charged ? '#b5debf' : '#a69a73');
        ctx.fillStyle = node.charged || boss.defeated ? '#b8e0bd' : node.next ? '#c1a16a' : '#45584e';
        ctx.fillRect(x - 4, py + 11, 8, 3);
        if (i < order.length - 1) this._glyph('right', x + 17, py - 4, 8, '#897c57');
      }
    }
    if (exposed && !boss.defeated) {
      ctx.strokeStyle = 'rgba(174,224,199,.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(core.x, core.y, core.r + 8, 0, TAU); ctx.stroke();
      if (core.pullProgress > 0) {
        ctx.strokeStyle = '#f0d5a1'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(core.x, core.y, core.r + 10, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(core.pullProgress, 0, 1)); ctx.stroke();
      }
    }
    if (this.bossHitFlash > 0) this._glow(core.x, core.y, diameter * .62, `rgba(237,236,187,${this.bossHitFlash * .3})`);
  }

  _bossPistons(boss) {
    if (!boss || boss.stage && !['intro', 'shell'].includes(boss.stage)) return;
    const ctx = this.ctx;
    for (const piston of boss.pistons || []) {
      if (!this._visible(piston.x, piston.y, piston.w + 60, 800)) continue;
      const top = piston.y - piston.h / 2;
      // The short wrist collar joins the articulated arm, never a floating rail.
      this._bossSprite(6, piston.x, top + 4, 31, 31);
      const image = this.assets.boss, frame = this.assets.bossMeta?.cellFrames?.[3];
      if (ready(image) && frame) {
        const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
        // The raised collar belongs to the shaft. Only the flat hammer body
        // maps onto the physical rectangle, so its striking edge stays exact.
        const collar = Math.round(bh * .3);
        ctx.drawImage(image, sx + bx, sy + by + collar, bw, bh - collar, piston.x - piston.w / 2, top, piston.w, piston.h);
      } else this._bossSprite(3, piston.x, piston.y, piston.w, piston.h);
      const live = ['dropping', 'holding', 'sweeping'].includes(piston.state) && !boss.defeated;
      ctx.fillStyle = live ? '#df9d67' : '#b9a77a';
      ctx.fillRect(piston.x - piston.w / 2 + 7, piston.y + piston.h / 2 - 3, piston.w - 14, 2);
    }
  }

  _bossDebris(boss) {
    if (!boss) return;
    const ctx = this.ctx;
    for (const block of boss.debris || []) {
      if (block.state === 'warning') continue;
      ctx.save(); ctx.translate(block.x, block.y); ctx.rotate(block.angle || 0);
      this._bossSprite(7, 0, 0, block.w, block.h);
      if (block.state === 'falling' && !this.reducedMotion) {
        ctx.strokeStyle = 'rgba(195,174,129,.24)'; ctx.lineWidth = 1;
        for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * block.w * .30, -block.h * .55); ctx.lineTo(side * block.w * .30 - 3, -block.h * .55 - 26); ctx.stroke(); }
      }
      ctx.restore();
    }
  }

  _bossWarnings(boss) {
    if (!boss || boss.defeated || boss.inputLocked || boss.stage === 'hatching') return;
    const ctx = this.ctx;
    for (const warning of boss.telegraphs || []) {
      if (warning.kind === 'slam') continue;
      const progress = clamp(warning.progress || 0, 0, 1);
      ctx.save(); ctx.lineWidth = 1;
      ctx.strokeStyle = `rgba(217,161,112,${.21 + progress * .29})`;
      ctx.fillStyle = '#d3ad79';
      if (warning.kind === 'debris') {
        const block = (boss.debris || []).find(item => item.id === warning.debrisId) || warning;
        const floor = block.impactY ?? warning.y, width = block.w || warning.w || 120, x = block.targetX ?? warning.x;
        const alpha = .15 + progress * .20;
        ctx.fillStyle = `rgba(215,147,94,${alpha})`;
        ctx.beginPath(); ctx.ellipse(x, floor - 2, width * .52, 7, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = `rgba(227,176,111,${.35 + progress * .35})`;
        ctx.beginPath(); ctx.moveTo(x - width / 2, floor - 4); ctx.lineTo(x + width / 2, floor - 4); ctx.stroke();
        for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + side * width / 2, floor - 4); ctx.lineTo(x + side * width / 2, floor - 15); ctx.stroke(); }
      } else if (warning.kind === 'dive') {
        const from = { x: warning.fromX, y: warning.fromY }, to = { x: warning.toX, y: warning.toY };
        const dx = to.x - from.x, dy = to.y - from.y, length = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / length, ny = dx / length, edge = (warning.w || 112) / 2;
        ctx.setLineDash([5, 10]);
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(from.x + nx * edge * side, from.y + ny * edge * side);
          ctx.lineTo(to.x + nx * edge * side, to.y + ny * edge * side); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(to.x - edge, to.y + (warning.h || 220) / 2); ctx.lineTo(to.x + edge, to.y + (warning.h || 220) / 2); ctx.stroke();
        const step = Math.min(length, 90 + progress * Math.max(0, length - 90));
        const x = from.x + dx / length * step, y = from.y + dy / length * step;
        ctx.translate(x, y); ctx.rotate(Math.atan2(dy, dx));
        this._glyph('right', 0, 0, 18, '#dfbd86');
      } else if (warning.kind === 'sweep' || warning.kind === 'orbit') {
        const left = warning.x - warning.w / 2, right = warning.x + warning.w / 2;
        const y = warning.y + warning.h / 2 - 2;
        ctx.setLineDash([10, 16]); ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke(); ctx.setLineDash([]);
        for (let i = 1; i <= 5; i++) this._glyph(warning.direction < 0 ? 'left' : 'right', left + warning.w * i / 6, y - 10, 13, '#c99f6c');
        const from = warning.direction < 0 ? right : left;
        this._glyph('down', from, y - warning.h + 7, 10, '#dbb57e');
      } else if (warning.kind === 'volley') {
        const dx = warning.toX - warning.x, dy = warning.toY - warning.y, length = Math.max(1, Math.hypot(dx, dy));
        ctx.setLineDash([3, 7]); ctx.beginPath(); ctx.moveTo(warning.x, warning.y);
        ctx.lineTo(warning.x + dx / length * Math.min(160, length), warning.y + dy / length * Math.min(160, length)); ctx.stroke(); ctx.setLineDash([]);
        this._controlMark(warning.x, warning.y, 29, '#e4b879');
      } else if (warning.kind === 'vent') {
        const bottom = warning.y + warning.h / 2;
        ctx.fillRect(warning.x - warning.w / 2, bottom - 3, warning.w, 2);
        for (const side of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(warning.x + side * warning.w / 2, bottom - 4);
          ctx.lineTo(warning.x + side * warning.w / 2, bottom - 24); ctx.stroke();
        }
        this._glyph('down', warning.x, bottom - 35, 11, '#ddb179');
      }
      ctx.restore();
    }
    for (const piston of boss.pistons || []) {
      const approachingImpact = piston.state === 'dropping' && !piston.impactEmitted;
      if (piston.state !== 'warning' && !approachingImpact) continue;
      const x = piston.targetX ?? piston.x, floor = piston.impactY ?? 620;
      const left = x - piston.w / 2;
      const progress = clamp(piston.warningProgress || 0, 0, 1);
      const totalBeats = piston.warningBeats || 4;
      const beats = Math.max(1, Math.ceil((1 - progress) * totalBeats));
      // A committed landing footprint makes the beat warning readable
      // without painting an opaque warning rectangle over the machine.
      this._glow(x, floor - 3, piston.w * .64, `rgba(213,147,93,${.06 + progress * .09})`);
      ctx.fillStyle = '#d8a174'; ctx.fillRect(left, floor - 3, piston.w, 3);
      ctx.fillRect(left - 2, floor - 12, 3, 12); ctx.fillRect(left + piston.w - 1, floor - 12, 3, 12);
      ctx.fillStyle = 'rgba(215,156,103,.46)';
      for (let px = left + 9; px < left + piston.w - 8; px += 15) {
        ctx.beginPath(); ctx.moveTo(px, floor - 4); ctx.lineTo(px + 6, floor - 10); ctx.lineTo(px + 9, floor - 10); ctx.lineTo(px + 3, floor - 4); ctx.closePath(); ctx.fill();
      }
      for (let i = 0; i < totalBeats; i++) {
        ctx.fillStyle = i < beats ? '#e7c18a' : '#514e3c';
        ctx.fillRect(x - (totalBeats - 1) * 6 - 2 + i * 12, floor - 20, 5, 5);
      }
      ctx.fillStyle = '#f1d7a4';
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(x + side * 29, floor - 34); ctx.lineTo(x + side * 29, floor - 25); ctx.lineTo(x + side * 24, floor - 29.5); ctx.closePath(); ctx.fill();
      }
    }
  }

  _conveyor(belt) {
    if (!this._visible(belt.x, belt.y, belt.w, belt.h + 30)) return;
    const ctx = this.ctx, top = belt.y - belt.h / 2;
    const count = Math.max(1, Math.ceil(belt.w / Math.max(110, belt.h * 4.5)));
    const segment = belt.w / count;
    for (let i = 0; i < count; i++) {
      const x = belt.x - belt.w / 2 + segment * (i + .5), bottom = belt.y + belt.h / 2;
      const support = (this.level.solids || []).filter(s => x >= s.x - s.w / 2 && x <= s.x + s.w / 2 && s.y - s.h / 2 >= bottom).sort((a, b) => a.y - a.h / 2 - b.y + b.h / 2)[0];
      const foot = support ? Math.min(bottom + 42, support.y - support.h / 2) : bottom;
      ctx.fillStyle = '#3b4844'; ctx.fillRect(x - 4, bottom, 8, foot - bottom);
      ctx.fillStyle = '#9d875c'; ctx.fillRect(x - 3, bottom, 2, foot - bottom);
      ctx.fillStyle = '#706448'; ctx.fillRect(x - 8, foot - 3, 16, 3);
    }
    for (let i = 0; i < count; i++) this._mechanism(0, belt.x - belt.w / 2 + segment * (i + .5), belt.y, segment + .5, belt.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(belt.x - belt.w / 2 + 3, top, belt.w - 6, 7); ctx.clip();
    ctx.fillStyle = '#45504c';
    ctx.fillRect(belt.x - belt.w / 2, top, belt.w, 5);
    const offset = this.reducedMotion ? 0 : ((this.clock * belt.speed) % 19 + 19) % 19;
    for (let x = belt.x - belt.w / 2 - 19 + offset; x < belt.x + belt.w / 2; x += 19) {
      ctx.fillStyle = '#b0a37b';
      ctx.fillRect(Math.floor(x), top, 13, 2);
      ctx.fillStyle = '#15242a';
      ctx.fillRect(Math.floor(x) + 14, top, 3, 5);
    }
    ctx.restore();
    // Mechanical direction tabs on the front casing, distinct from the tread.
    const direction = Math.sign(belt.speed || 0);
    ctx.fillStyle = '#c0a875';
    if (!direction) {
      ctx.fillRect(belt.x - 5, belt.y, 3, 8); ctx.fillRect(belt.x + 2, belt.y, 3, 8);
      return;
    }
    for (let i = -1; i <= 1; i++) {
      const x = belt.x + i * 13;
      ctx.beginPath(); ctx.moveTo(x + direction * 3, belt.y + 4);
      ctx.lineTo(x - direction * 3, belt.y); ctx.lineTo(x - direction * 3, belt.y + 8); ctx.closePath(); ctx.fill();
    }
  }

  _liftRails(lift) {
    const ctx = this.ctx;
    const vertical = lift.axis !== 'x';
    const baseX = lift.baseX ?? lift.x, baseY = lift.baseY ?? lift.y;
    const endX = baseX + (vertical ? 0 : lift.travel || 0);
    const endY = baseY + (vertical ? lift.travel || 0 : 0);
    const left = Math.min(baseX, endX) - lift.w / 2 - 11;
    const right = Math.max(baseX, endX) + lift.w / 2 + 11;
    const top = Math.min(baseY, endY) - 50;
    const bottom = Math.max(baseY, endY) + lift.h / 2 + 18;
    if (!this._visible((left + right) / 2, (top + bottom) / 2, right - left, bottom - top)) return;
    ctx.save();
    ctx.globalAlpha = .7;
    if (vertical) {
      for (const x of [left + 8, right - 8]) {
        ctx.fillStyle = '#111e25'; ctx.fillRect(x - 5, top, 10, bottom - top);
        ctx.fillStyle = '#6b6b54'; ctx.fillRect(x - 2, top, 2, bottom - top);
        for (let y = top + 13; y < bottom - 5; y += 43) {
          ctx.fillStyle = '#444e47'; ctx.fillRect(x - 7, y, 14, 5);
          ctx.fillStyle = '#ac9161'; ctx.fillRect(x - 1, y + 1, 2, 2);
        }
      }
      this._chain({ x: lift.x - lift.w * .36, y: top + 7 }, { x: lift.x - lift.w * .36, y: lift.y - lift.h / 2 }, true);
      this._chain({ x: lift.x + lift.w * .36, y: top + 7 }, { x: lift.x + lift.w * .36, y: lift.y - lift.h / 2 }, true);
      this._mechanism(7, left + 17, top + 12, 32, 27);
      this._mechanism(7, right - 17, top + 12, 32, 27, 0, true);
    } else {
      const y = baseY + lift.h / 2 + 13;
      ctx.fillStyle = '#1b2b30'; ctx.fillRect(left, y, right - left, 7);
      ctx.fillStyle = '#726e51'; ctx.fillRect(left, y, right - left, 2);
      for (let x = left; x < right; x += 38) { ctx.fillStyle = '#303b3a'; ctx.fillRect(x, y + 3, 5, 14); }
    }
    ctx.restore();
  }

  _lift(lift) {
    if (!this._visible(lift.x, lift.y, lift.w + 40, lift.h + 45)) return;
    const ctx = this.ctx, top = lift.y - lift.h / 2;
    // Exclude the source eyelets from the physical platform's height. They
    // attach to the cables above the exact collision top, rather than shifting it.
    const image = this.assets.mechanisms, frame = this.assets.mechanismsMeta?.cellFrames?.[1];
    if (ready(image) && frame) {
      const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
      const eyeletHeight = Math.round(bh * .27);
      ctx.drawImage(image, sx + bx, sy + by + eyeletHeight, bw, bh - eyeletHeight, lift.x - lift.w / 2, top, lift.w, lift.h);
    } else this._mechanism(1, lift.x, lift.y, lift.w, lift.h);
    ctx.fillStyle = '#d0b77e'; ctx.fillRect(lift.x - lift.w / 2 + 2, top, lift.w - 4, 2);
    for (const x of [lift.x - lift.w * .36, lift.x + lift.w * .36]) {
      ctx.strokeStyle = '#ac9161'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, top - 3, 3, 0, TAU); ctx.stroke();
    }
    ctx.fillStyle = lift.active ? '#a4d9bd' : '#8b7651';
    ctx.fillRect(lift.x - 3, lift.y + 1, 6, 3);
  }

  _fragile(beam) {
    if (!this._visible(beam.x, beam.y, beam.w + 40, Math.max(beam.h, beam.w) + 20)) return;
    const ctx = this.ctx;
    ctx.save(); ctx.translate(beam.x, beam.y); ctx.rotate(beam.angle || 0);
    this._mechanism(4, 0, 0, beam.w, beam.h);
    ctx.fillStyle = '#a89569'; ctx.fillRect(-beam.w / 2 + 2, -beam.h / 2, beam.w - 4, 2);
    if (beam.armed || beam.broken) {
      const progress = clamp(beam.progress || 0, 0, 1);
      ctx.strokeStyle = beam.broken ? '#594738' : progress > .65 ? '#d99461' : '#c3ad78';
      ctx.lineWidth = progress > .6 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(4, -beam.h / 2); ctx.lineTo(-4, -beam.h * .1);
      ctx.lineTo(3, beam.h * .12); ctx.lineTo(-6, beam.h / 2); ctx.stroke();
      if (!beam.broken) {
        ctx.fillStyle = progress > .65 ? '#cd8550' : '#c3ad78';
        const warningWidth = Math.min(beam.w - 8, 16 + progress * (beam.w - 24));
        ctx.fillRect(-warningWidth / 2, -beam.h / 2, warningWidth, 2);
      }
    }
    ctx.restore();
  }

  _lever(lever, player, playing, state) {
    if (!this._visible(lever.x, lever.y, 100, 140)) return;
    this._leverSupport(lever, state);
    const lock = (state?.sequenceLocks || []).find(item => item.levers?.includes(lever.id));
    if (lever.kind === 'valve' || lock) {
      this._valve(lever, player, playing, {
        completed: lever.pressureRole ? !!lever.active : !!lock?.complete || (lock?.levers || []).slice(0, lock?.progress || 0).includes(lever.id),
        failed: !!lock?.failed, enabled: lever.enabled !== false,
      });
      return;
    }
    const ctx = this.ctx, h = 72, w = 44;
    this._mechanism(2, lever.x, lever.y + 4, w, h, 0, !!lever.active);
    const indicatorX = lever.x + (lever.active ? -8 : 8);
    ctx.fillStyle = lever.active ? '#b0e2c8' : '#c99c60';
    ctx.fillRect(indicatorX - 1, lever.y - 5, 3, 8);
    const conveyor = (state?.conveyors || []).find(item => item.leverId === lever.id);
    if (conveyor) {
      this._cluePanel(lever.x + 33, lever.y + 7, 27, 21);
      this._glyph(conveyor.speed < 0 ? 'left' : 'right', lever.x + 33, lever.y + 7, 15, '#d4bd89');
    }
    if (playing && !this.guidanceCue && Math.hypot(player.x - lever.x, player.y - lever.y) <= (lever.radius || 92)) {
      this._keyCue(this.touchControls ? '조작' : 'F', Math.round(lever.x), Math.round(lever.y - h / 2 - 21), this.touchControls ? 42 : 28);
    }
  }

  _leverSupport(lever, state) {
    const ctx = this.ctx, lift = (state?.lifts || []).find(item => item.id === lever.parentLiftId);
    const bottom = lever.y + 40;
    let footX = lever.x, footY = bottom, sideMount = false;
    if (lift) {
      footY = lift.y - lift.h / 2;
      footX = clamp(lever.x, lift.x - lift.w / 2 + 12, lift.x + lift.w / 2 - 12);
    } else {
      let nearest = Infinity;
      for (const body of this.level.solids || []) {
        const left = body.x - body.w / 2, right = body.x + body.w / 2, top = body.y - body.h / 2;
        if (lever.x >= left && lever.x <= right && top >= bottom - 8 && top - bottom < nearest) {
          footX = lever.x; footY = top; nearest = Math.abs(top - bottom); sideMount = false;
        }
        if (lever.y + 20 >= top && lever.y + 20 <= body.y + body.h / 2) {
          const edge = Math.abs(lever.x - left) < Math.abs(lever.x - right) ? left : right;
          const distance = Math.abs(lever.x - edge);
          if (distance < nearest && distance < 130) { footX = edge; footY = lever.y + 20; nearest = distance; sideMount = true; }
        }
      }
    }
    ctx.save();
    ctx.strokeStyle = '#111e25'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(lever.x, lever.y + 22); ctx.lineTo(lever.x, footY); ctx.lineTo(footX, footY); ctx.stroke();
    ctx.strokeStyle = '#52605a'; ctx.lineWidth = 8; ctx.stroke();
    ctx.strokeStyle = '#9f8b5e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(lever.x - 3, lever.y + 22); ctx.lineTo(lever.x - 3, footY - 1); ctx.lineTo(footX, footY - 1); ctx.stroke();
    if (sideMount) {
      ctx.fillStyle = '#25353a'; ctx.fillRect(footX - 4, footY - 16, 9, 32);
      ctx.fillStyle = '#a08b60'; ctx.fillRect(footX - 3, footY - 16, 2, 32);
      for (const dy of [-11, 10]) { ctx.fillStyle = '#d2b77b'; ctx.fillRect(footX - 1, footY + dy, 3, 3); }
    } else {
      ctx.fillStyle = '#18282f'; ctx.fillRect(footX - 27, footY - 5, 54, 8);
      ctx.fillStyle = '#8e805b'; ctx.fillRect(footX - 25, footY - 5, 50, 3);
      ctx.fillStyle = '#c8b284'; ctx.fillRect(footX - 25, footY - 5, 50, 1);
      for (const dx of [-20, 18]) { ctx.fillStyle = '#d0b782'; ctx.fillRect(footX + dx, footY - 3, 3, 3); }
    }
    if (lift) {
      const motorX = lift.x + Math.sign(lever.x - lift.x || 1) * lift.w * .33;
      ctx.strokeStyle = '#14262b'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(lever.x + 11, lever.y + 23); ctx.lineTo(lever.x + 11, footY + 8); ctx.lineTo(motorX, footY + 8); ctx.stroke();
      ctx.strokeStyle = lever.active ? '#8caa8b' : '#79684a'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#172a30'; ctx.fillRect(lever.x - 18, lever.y + 9, 36, 22);
      ctx.fillStyle = '#6f755b'; ctx.fillRect(lever.x - 16, lever.y + 9, 32, 2);
      ctx.fillStyle = lever.active ? '#b6d9b9' : '#ad915d'; ctx.fillRect(lever.x - 3, lever.y + 22, 6, 3);
    }
    ctx.restore();
  }

  _steamSupply(jet) {
    if (!['left', 'right'].includes(jet.direction) || !this._visible(jet.x, jet.y, jet.w + 150, jet.h + 150)) return;
    const direction = jet.direction === 'right' ? 1 : -1;
    const x = jet.x - direction * (jet.w / 2 + 48);
    const support = (this.level.solids || []).filter(s => x >= s.x - s.w / 2 && x <= s.x + s.w / 2 && s.y - s.h / 2 >= jet.y).sort((a, b) => a.y - a.h / 2 - b.y + b.h / 2)[0];
    const bottom = support ? support.y - support.h / 2 : jet.y + jet.h / 2;
    const ctx = this.ctx;
    ctx.fillStyle = '#263638'; ctx.fillRect(x - 6, jet.y - 4, 12, bottom - jet.y + 9);
    ctx.fillStyle = '#8b805d'; ctx.fillRect(x - 3, jet.y, 2, bottom - jet.y);
    ctx.fillStyle = '#6c6249'; ctx.fillRect(x - 9, bottom - 10, 18, 6);
    ctx.fillRect(x - 9, jet.y + 8, 18, 6);
  }

  _steamJet(jet, dt) {
    if (!this._visible(jet.x, jet.y, jet.w + 130, jet.h + 130)) return;
    const pressure = clamp(jet.pressure || 0, 0, 1);
    const direction = jet.direction || 'up';
    const vector = direction === 'right' ? { x: 1, y: 0 } : direction === 'left' ? { x: -1, y: 0 } : { x: 0, y: -1 };
    const mouth = {
      x: jet.x - vector.x * jet.w / 2,
      y: jet.y - vector.y * jet.h / 2,
    };
    const angle = direction === 'right' ? Math.PI / 2 : direction === 'left' ? -Math.PI / 2 : 0;
    const ctx = this.ctx;
    ctx.save(); ctx.translate(mouth.x, mouth.y); ctx.rotate(angle);
    // The generated valve wheel extends to the right; align the vent opening,
    // rather than the bounding box centre, with the force-column origin.
    this._mechanism(3, 8, 24, 48, 50);
    ctx.fillStyle = jet.active ? jet.danger ? '#e5b07b' : '#cbdfcd' : '#776950';
    ctx.fillRect(-10, -1, 20, 2);
    ctx.restore();
    const gauge = { x: mouth.x + (direction === 'left' ? 30 : direction === 'right' ? -30 : 42), y: mouth.y + (direction === 'up' ? 20 : 39) };
    this._mechanism(5, gauge.x, gauge.y, 28, 37);
    const dialY = gauge.y - 3.5, needleAngle = Math.PI * (.75 + pressure * 1.5);
    ctx.strokeStyle = pressure > .65 ? '#9e5235' : '#263536'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(gauge.x, dialY); ctx.lineTo(gauge.x + Math.cos(needleAngle) * 8, dialY + Math.sin(needleAngle) * 8); ctx.stroke();
    ctx.fillStyle = '#38403a'; ctx.fillRect(gauge.x - 1, dialY - 1, 2, 2);

    if (!dt || pressure <= .03) return;
    let emission = (this.steamEmission.get(jet.id) || 0) + dt * (jet.active ? 30 : 7) * (this.reducedMotion ? .4 : 1);
    const length = direction === 'up' ? jet.h : jet.w;
    const span = direction === 'up' ? jet.w : jet.h;
    while (emission >= 1) {
      emission--;
      const spread = (Math.random() - .5) * Math.min(span * .65, 62);
      const speed = jet.active ? 190 + Math.random() * 100 : 30 + pressure * 70;
      this.particles.push({
        kind: 'steam', x: mouth.x + (vector.x ? 0 : spread), y: mouth.y + (vector.y ? 0 : spread),
        vx: vector.x * speed + (vector.x ? 0 : (Math.random() - .5) * 11),
        vy: vector.y * speed + (vector.y ? 0 : (Math.random() - .5) * 11),
        age: 0, life: jet.active ? clamp(length / speed, .35, 1.7) : .35,
        color: jet.danger ? '#dac7a4' : '#d4e3d6', size: 4 + Math.floor(Math.random() * 5), gravity: 0, drag: .1,
        opacity: jet.active ? .44 : .18,
      });
    }
    this.steamEmission.set(jet.id, emission);
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
  }

  _scenery(state) {
    const ctx = this.ctx;
    for (let i = 0; i < (this.level.scenery || []).length; i++) {
      const piece = this.level.scenery[i];
      if (this.level.escape?.finalCrossing && piece.x >= this.level.escape.finalCrossing.from) continue;
      if (!this._visible(piece.x, piece.y, (piece.r || 80) * 2, piece.h || (piece.r || 80) * 2)) continue;
      if (piece.kind === 'gear') {
        ctx.save();
        ctx.globalAlpha = .13;
        const angle = this.reducedMotion ? i * .4 : this.clock * .024 * (i % 2 ? -1 : 1) + i * .4;
        this._object(9, piece.x, piece.y, piece.r * 2, piece.r * 2, angle);
        ctx.restore();
      } else if (piece.kind === 'pipe') {
        ctx.save();
        ctx.globalAlpha = .3;
        ctx.fillStyle = '#101a22';
        ctx.fillRect(piece.x - 11, piece.y - piece.h / 2, 22, piece.h);
        ctx.fillStyle = '#63716d';
        ctx.fillRect(piece.x - 7, piece.y - piece.h / 2, 3, piece.h);
        ctx.fillStyle = '#4d4f43';
        for (let y = piece.y - piece.h / 2 + 12; y < piece.y + piece.h / 2; y += 58) ctx.fillRect(piece.x - 14, y, 28, 7);
        ctx.restore();
      } else if (piece.kind === 'heart') {
        this._glow(piece.x, piece.y, piece.r * 1.55, state.won ? 'rgba(164,233,199,.24)' : 'rgba(143,201,182,.12)');
        ctx.save();
        ctx.globalAlpha = .8;
        this._object(9, piece.x, piece.y, piece.r * 2, piece.r * 2, this.reducedMotion ? 0 : this.clock * .08);
        this._object(3, piece.x, piece.y, piece.r * .68, piece.r * .68);
        ctx.restore();
      }
    }
  }

  _pitDepth() {
    const ctx = this.ctx;
    for (const hazard of this.level.hazards || []) {
      if (!this._visible(hazard.x, hazard.y - 70, hazard.w, 230)) continue;
      const top = hazard.y - hazard.h / 2;
      const gradient = ctx.createLinearGradient(0, top - 160, 0, top + hazard.h);
      gradient.addColorStop(0, 'rgba(101,53,23,0)');
      gradient.addColorStop(.65, 'rgba(112,52,20,.13)');
      gradient.addColorStop(1, 'rgba(171,77,28,.30)');
      ctx.fillStyle = gradient;
      ctx.fillRect(hazard.x - hazard.w / 2, top - 160, hazard.w, hazard.h + 160);
      for (let i = 0; i < 8; i++) {
        const drift = this.reducedMotion ? 0 : (this.clock * (14 + i * 1.7) + i * 37) % 160;
        const y = top + 30 - drift;
        const x = hazard.x - hazard.w / 2 + hash(i, hazard.x) * hazard.w;
        ctx.fillStyle = `rgba(218,141,67,${Math.max(0, .4 - drift / 480)})`;
        ctx.fillRect(Math.round(x), Math.round(y), i % 3 ? 2 : 3, 2);
      }
    }
  }

  _body(body) {
    const w = body.w || body.r * 2, h = body.h || body.r * 2;
    if (!this._visible(body.x, body.y, Math.max(w, h), Math.max(w, h))) return;
    const ctx = this.ctx;
    if (body.kind === 'stone') {
      if (body.angle) {
        ctx.save(); ctx.translate(body.x, body.y); ctx.rotate(body.angle);
        this._stone({ ...body, x: 0, y: 0 }); ctx.restore();
      } else this._stone(body);
    } else if (body.kind === 'metal') {
      ctx.save();
      ctx.translate(body.x, body.y);
      ctx.rotate(body.angle || 0);
      ctx.fillStyle = '#19232a';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      if (w > h * 2) {
        const panels = Math.ceil(w / 225), pieceW = w / panels;
        for (let i = 0; i < panels; i++) this._object(7, -w / 2 + pieceW * (i + .5), 0, pieceW, h);
      } else {
        // Fixed steps have bolted panels, without a magnetic-crate emblem.
        // Only genuinely movable magnetic objects carry that affordance.
        ctx.fillStyle = '#38423f';
        ctx.fillRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);
        ctx.fillStyle = '#222e33';
        ctx.fillRect(-w / 2 + 9, -h / 2 + 9, w - 18, h - 18);
        this._object(7, 0, -h / 2 + 12, w, 24);
        this._object(7, 0, h / 2 - 11, w, 22);
        ctx.fillStyle = '#645e47';
        ctx.fillRect(-w / 2 + 5, -h / 2 + 21, 8, h - 42);
        ctx.fillRect(w / 2 - 13, -h / 2 + 21, 8, h - 42);
        ctx.fillStyle = '#b6a277';
        ctx.fillRect(-w / 2 + 7, -h / 2 + 27, 3, 3);
        ctx.fillRect(w / 2 - 11, -h / 2 + 27, 3, 3);
        if (h > w * 1.7) {
          // Tall collision headers are riveted tower columns, not blank bars.
          for (let y = -h / 2 + 44; y < h / 2 - 24; y += 79) {
            const panelH = Math.min(69, h / 2 - 24 - y);
            ctx.fillStyle = '#2c3b3e'; ctx.fillRect(-w / 2 + 18, y, w - 36, panelH);
            ctx.fillStyle = '#485048'; ctx.fillRect(-w / 2 + 18, y, w - 36, 2);
            ctx.fillStyle = '#19292f'; ctx.fillRect(-w / 2 + 21, y + 5, w - 42, Math.max(1, panelH - 10));
            this._object(7, 0, y + panelH - 2, w - 24, 18);
            for (const side of [-1, 1]) {
              const x = side * (w / 2 - 12);
              ctx.fillStyle = '#a28c60'; ctx.fillRect(x - 2, y + 20, 4, 4);
              ctx.fillStyle = '#101c22'; ctx.fillRect(x, y + 21, 1, 2);
            }
          }
        }
      }
      ctx.fillStyle = '#c6b789';
      ctx.fillRect(-w / 2, -h / 2, w, 2);
      ctx.restore();
    } else if (body.kind === 'crate' || body.kind === 'wood') {
      this._object(body.kind === 'wood' ? 1 : 0, body.x, body.y, w, h, body.angle);
    } else if (body.kind === 'plank') {
      this._object(7, body.x, body.y, w, h, body.angle);
      ctx.save();
      ctx.translate(body.x, body.y);
      ctx.rotate(body.angle);
      ctx.fillStyle = '#c4af78';
      ctx.fillRect(-w / 2 + 2, -h / 2, w - 4, 2);
      ctx.restore();
      if (body.angularSpring > 0 && body.pivot) {
        const pivot = body.pivot;
        ctx.fillStyle = '#233238'; ctx.fillRect(pivot.x - 5, pivot.y + 6, 10, 19);
        ctx.fillStyle = '#9b8257'; ctx.fillRect(pivot.x - 14, pivot.y + 23, 28, 4);
        this._object(9, pivot.x, pivot.y, 32, 32, body.angle || 0);
        ctx.strokeStyle = '#24343a'; ctx.lineWidth = 3; ctx.beginPath();
        for (let i = 0; i <= 56; i++) {
          const angle = i / 56 * Math.PI * 5 + (body.angle || 0), radius = 2 + i / 56 * 8;
          const x = pivot.x + Math.cos(angle) * radius, y = pivot.y + Math.sin(angle) * radius;
          if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke(); ctx.strokeStyle = '#d0b477'; ctx.lineWidth = 1; ctx.stroke();
      }
    } else if (body.kind === 'pendulum' || body.kind === 'ball') {
      this._object(9, body.x, body.y, w, h, body.angle);
      ctx.fillStyle = '#1a252b';
      ctx.beginPath();
      ctx.arc(body.x, body.y, Math.max(4, w * .115), 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#bca16c';
      ctx.fillRect(Math.round(body.x - 2), Math.round(body.y - 2), 4, 4);
    }
  }

  _stone(body) {
    const ctx = this.ctx, w = body.w, h = body.h;
    ctx.save();
    ctx.translate(Math.round(body.x - w / 2), Math.round(body.y - h / 2));
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.fillStyle = '#0e1921';
    ctx.fillRect(0, 0, w, h);
    const rows = Math.ceil(h / 30);
    const seed = body.collapseFloor ? (Number(String(body.id).match(/\d+$/)?.[0]) || 0) * 127.31 : body.x * .1 + body.y;
    const shades = ['#1b2b33', '#203038', '#22323a', '#1b2a32', '#26343a', '#192932'];
    for (let row = 0; row < rows; row++) {
      let x = row % 2 ? -31 : -2;
      let col = 0;
      while (x < w) {
        const blockW = 47 + Math.floor(hash(row + seed, col) * 29);
        const y = row * 30 + 9;
        ctx.fillStyle = shades[Math.floor(hash(col + seed, row + 7) * shades.length)];
        ctx.fillRect(x + 2, y, blockW - 3, 27);
        ctx.fillStyle = 'rgba(110,116,99,.16)';
        ctx.fillRect(x + 4, y, blockW - 7, 2);
        ctx.fillStyle = 'rgba(3,10,15,.48)';
        ctx.fillRect(x + 3, y + 24, blockW - 5, 3);
        if (hash(row + 16, col + seed) > .58) {
          const fleck = 6 + hash(row, col * 3) * (blockW - 18);
          ctx.fillStyle = '#34413f';
          ctx.fillRect(Math.round(x + fleck), y + 6, 5 + col % 7, 2);
        }
        x += blockW;
        col++;
      }
    }
    // Every highlighted ledge is exactly the top of its Matter body.
    ctx.fillStyle = '#77745b';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillStyle = '#3c4948';
    ctx.fillRect(0, 3, w, 5);
    ctx.fillStyle = '#111d25';
    ctx.fillRect(0, 8, w, 3);
    for (let x = 0; x < w; x += 62) {
      ctx.fillStyle = '#a49468';
      ctx.fillRect(x + 4, 0, 20 + Math.floor(hash(x, seed) * 28), 2);
      ctx.fillStyle = '#18262e';
      ctx.fillRect(x, 0, 3, 8);
    }
    ctx.fillStyle = 'rgba(8,16,22,.28)';
    ctx.fillRect(0, Math.min(h - 5, 104), w, h);
    // Small inset brass ties connect the masonry to the tower's machinery.
    for (let x = 40; x < w - 20; x += 134) {
      ctx.fillStyle = '#4b4d3d';
      ctx.fillRect(x, 9, 13, Math.min(33, h - 9));
      ctx.fillStyle = '#7e7150';
      ctx.fillRect(x + 2, 10, 2, Math.min(30, h - 12));
      ctx.fillStyle = '#c1a575';
      ctx.fillRect(x + 5, 15, 3, 3);
      ctx.fillStyle = '#20282a';
      ctx.fillRect(x + 5, 31, 3, 3);
    }
    ctx.restore();
  }

  _chain(a, b, background = false) {
    if (!a || !b) return;
    const ctx = this.ctx, dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 3) return;
    const angle = Math.atan2(dy, dx) - Math.PI / 2;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(angle);
    ctx.globalAlpha = background ? .58 : .96;
    ctx.strokeStyle = '#091319';
    ctx.lineWidth = background ? 5 : 6;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, length); ctx.stroke();
    const start = 3;
    for (let y = start, i = 0; y < length - 2; y += 10, i++) {
      if (i % 2) {
        ctx.fillStyle = background ? '#596052' : '#8c8464';
        ctx.fillRect(-1, y, 2, 8);
      } else {
        ctx.strokeStyle = background ? '#4b534d' : '#746d52';
        ctx.lineWidth = 2;
        ctx.strokeRect(-2, y, 4, 7);
        ctx.fillStyle = background ? '#858269' : '#c3ac78';
        ctx.fillRect(-2, y, 2, 3);
      }
    }
    ctx.restore();
  }

  _anchor(anchor, state) {
    if (!this._visible(anchor.x, anchor.y)) return;
    const attached = state.rope?.targetId === anchor.id;
    this._glow(anchor.x, anchor.y, attached ? 37 : 27, attached ? 'rgba(179,221,191,.18)' : 'rgba(137,211,195,.10)');
    // The ring is below the mounting bracket within the source sprite.
    this._object(2, anchor.x + 1, anchor.y - 10, 48, 56);
    const ctx = this.ctx;
    ctx.fillStyle = attached ? '#e2f3d3' : '#c1e4d4';
    ctx.fillRect(Math.round(anchor.x - 2), Math.round(anchor.y - 2), 4, 4);
  }

  _core(core) {
    if (!this._visible(core.x, core.y)) return;
    const bob = this.reducedMotion ? 0 : Math.sin(this.clock * 2.4 + core.x * .015) * 3;
    const y = core.y + bob;
    this._glow(core.x, y, 31, 'rgba(154,226,205,.16)');
    this._object(3, core.x, y, 29, 29);
    const ctx = this.ctx;
    ctx.fillStyle = '#c9e6d1';
    ctx.globalAlpha = .6;
    ctx.fillRect(core.x - 22, y - 1, 2, 2);
    ctx.fillRect(core.x + 21, y + 2, 2, 2);
    ctx.globalAlpha = 1;
  }

  _checkpoint(check, state) {
    if (!this._visible(check.x, check.y, 130, 150)) return;
    const foot = check.y + (check.h || 105) / 2;
    const activated = state.checkpoint?.id === check.id;
    const ctx = this.ctx;
    ctx.fillStyle = '#18242b';
    ctx.fillRect(check.x - 23, foot - 86, 7, 86);
    ctx.fillStyle = '#827357';
    ctx.fillRect(check.x - 23, foot - 86, 2, 84);
    ctx.fillRect(check.x - 28, foot - 4, 18, 4);
    this._glow(check.x + 8, foot - 32, activated ? 57 : 39, activated ? 'rgba(155,225,193,.17)' : 'rgba(239,183,91,.11)');
    this._object(8, check.x, foot - 43, 61, 85);
    if (this.level.theme === 'freight' || this.level.theme === 'boiler') this._mechanism(6, check.x - 46, foot - 20, 24, 40);
    if (activated) {
      ctx.fillStyle = '#b6e7ce';
      ctx.fillRect(check.x + 4, foot - 36, 6, 9);
      ctx.fillStyle = '#8ab4a0';
      ctx.fillRect(check.x - 25, foot - 77, 5, 3);
    }
  }

  _plateWiring(state) {
    const ctx = this.ctx;
    for (const plate of state.plates || []) {
      const door = (state.doors || []).find(d => d.id === plate.doorId || d.plateId === plate.id);
      if (!door) continue;
      const y = plate.y + 18;
      ctx.beginPath();
      ctx.moveTo(plate.x, plate.y + 4);
      ctx.lineTo(plate.x, y);
      ctx.lineTo(door.x - door.w / 2 - 8, y);
      ctx.lineTo(door.x - door.w / 2 - 8, door.y + door.h / 2 - 12);
      ctx.strokeStyle = '#0a1217';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = plate.active ? '#9daa78' : '#6c6043';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let x = plate.x + 14; x < door.x - 24; x += 33) {
        ctx.fillStyle = '#4d5448';
        ctx.fillRect(x, y - 3, 5, 6);
      }
    }
  }

  _plate(plate) {
    const top = plate.y - plate.h / 2;
    this._object(4, plate.x, top + 10, plate.w, 25);
    const ctx = this.ctx;
    ctx.fillStyle = '#111b20';
    ctx.fillRect(plate.x - plate.w / 2 + 14, top - 1, plate.w - 28, 4);
    ctx.fillStyle = plate.active ? '#a8d7ac' : '#b6a070';
    ctx.fillRect(plate.x - plate.w / 2 + 15, top - (plate.active ? 0 : 2), plate.w - 30, 3);
    const fraction = clamp(plate.weight / plate.minMass, 0, 1);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = fraction >= (i + 1) / 4 ? TEAL : '#42493f';
      ctx.fillRect(plate.x - 23 + i * 14, top + 9, 7, 3);
    }
    if (!plate.balanceBeamId) {
      const count = Math.max(1, plate.requiredCount || (plate.minMass >= 10 ? 2 : 1));
      this._weightSign(plate.x - plate.w / 2 - 40, top - 99, count, Math.floor(fraction * count + .001), false, top);
    }
  }

  _door(door) {
    if (!this._visible(door.x, door.y, 130, door.h + 100)) return;
    const ctx = this.ctx;
    const left = door.x - door.w / 2, top = door.y - door.h / 2;
    ctx.fillStyle = 'rgba(4,11,15,.8)';
    ctx.fillRect(left - 5, top, door.w + 10, door.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(left - 1, top, door.w + 2, door.h); ctx.clip();
    const panelTop = door.bodyY - door.h / 2;
    ctx.fillStyle = '#282e2c';
    ctx.fillRect(left, panelTop, door.w, door.h);
    for (let x = left + 3; x < left + door.w; x += 10) {
      ctx.fillStyle = '#586050';
      ctx.fillRect(x, panelTop, 2, door.h);
      ctx.fillStyle = '#111c22';
      ctx.fillRect(x + 5, panelTop, 3, door.h);
    }
    ctx.fillStyle = '#bca16a';
    ctx.fillRect(left, panelTop + door.h - 10, door.w, 7);
    ctx.fillStyle = '#c6b67e';
    ctx.fillRect(left, panelTop + door.h - 10, door.w, 2);
    ctx.restore();
    this._object(5, door.x, door.y - 2, door.w + 64, door.h + 8);
    ctx.fillStyle = door.targetOpen ? TEAL : '#d5ab64';
    ctx.fillRect(door.x - 3, top + 13, 6, 7);
    if (door.open) this._glow(door.x, top + 20, 36, 'rgba(168,223,207,.12)');
  }

  _exit(state) {
    const exit = this.level.exit;
    if (this.level.escape) { renderEscapeExit(this, state); return; }
    if (!exit || !this._visible(exit.x, exit.y, 200, 230)) return;
    const locked = state.boss && !state.boss.defeated;
    this._presentationDoor(exit, locked ? 0 : this.doorTransit?.stage === 'enter' ? this.doorTransit.open : .28, false, locked);
  }

  _presentationDoor(door, opening = 1, frontOnly = false, locked = false) {
    const ctx = this.ctx, w = door.w || 94, h = door.h || 150;
    const bottom = door.y + h / 2, top = bottom - h + 25, inner = w * .66, left = door.x - inner / 2;
    const open = clamp(opening, 0, 1), panelWidth = inner * .5 * (1 - open);
    ctx.save();
    if (!frontOnly) {
      const depth = ctx.createLinearGradient(0, top, 0, bottom);
      depth.addColorStop(0, '#08151c'); depth.addColorStop(.8, '#162b30'); depth.addColorStop(1, '#698275');
      ctx.fillStyle = depth; ctx.fillRect(left, top, inner, bottom - top);
      ctx.strokeStyle = '#3d5553'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, bottom); ctx.lineTo(door.x - inner * .2, bottom - 15);
      ctx.lineTo(door.x + inner * .2, bottom - 15); ctx.lineTo(left + inner, bottom); ctx.stroke();
    }
    if (panelWidth > .1) {
      for (const side of [-1, 1]) {
        const x = side < 0 ? left : left + inner - panelWidth;
        ctx.fillStyle = '#263b3d'; ctx.fillRect(x, top, panelWidth, bottom - top);
        ctx.fillStyle = '#536158'; ctx.fillRect(side < 0 ? x + panelWidth - 3 : x, top, 3, bottom - top);
        ctx.fillStyle = '#9f8d5d';
        for (let y = top + 12; y < bottom - 6; y += 31) ctx.fillRect(side < 0 ? x + panelWidth - 5 : x + 3, y, 2, 2);
      }
    }
    if (ready(this.assets.objects) && this.assets.objectsMeta?.cellFrames?.[5]) {
      this._object(5, door.x, bottom - (h + 6) / 2, w + 22, h + 6);
    } else {
      ctx.fillStyle = '#7e704e'; ctx.fillRect(door.x - w / 2, bottom - h, w, 20);
      ctx.fillRect(door.x - w / 2, bottom - h + 20, (w - inner) / 2, h - 20);
      ctx.fillRect(door.x + inner / 2, bottom - h + 20, (w - inner) / 2, h - 20);
    }
    ctx.fillStyle = locked ? '#a78c5d' : '#d3e1b6'; ctx.fillRect(door.x - 3, bottom - h + 15, 6, 6);
    ctx.fillStyle = '#9eac88'; ctx.fillRect(left, bottom - 3, inner, 3);
    ctx.restore();
  }

  _repairerPart(name, start, end = null, options = {}) {
    const part = this.assets.repairerRigMeta?.parts?.[name], image = this.assets.repairerRig;
    if (!part || !ready(image)) return;
    const ctx = this.ctx, [sx, sy, sw, sh] = options.sourceRect || part.rect;
    const pivot = part.pivot || [sw / 2, sh / 2], tip = part.tip || [pivot[0], sh];
    const sourceLength = Math.hypot(tip[0] - pivot[0], tip[1] - pivot[1]) || sh;
    const scale = end ? Math.hypot(end.x - start.x, end.y - start.y) / sourceLength : (options.height || sh) / sh;
    const angle = end ? Math.atan2(end.y - start.y, end.x - start.x) - Math.atan2(tip[1] - pivot[1], tip[0] - pivot[0]) : options.angle || 0;
    ctx.save(); ctx.translate(start.x, start.y); ctx.rotate(angle);
    ctx.globalAlpha *= options.alpha ?? 1;
    ctx.scale(scale * (options.widthScale || 1), scale);
    ctx.drawImage(image, sx, sy, sw, sh, -pivot[0], -pivot[1], sw, sh);
    ctx.restore();
  }

  _playerJointPose(player, rope, attack = this.lastState?.combat?.attack, allowPush = true) {
    const pushing = allowPush && !player.pipeTransit && !this.lastState?.cinematic
      ? this.pushMotion?.contact || player.pushing : null;
    const pose = getPlayerPose(player, { rope, attack, dash: this.lastState?.combat?.dash, time: this.clock,
      distance: this.runDistance, land: this.reducedMotion ? 0 : this.playerMotion.land, recoil: this.reducedMotion ? 0 : this.playerMotion.recoil,
      pushing, pushBlend: this.pushMotion?.contact ? this.pushMotion.blend : 1, pushDistance: this.pushMotion?.distance || 0,
      airborneBlend: this.reducedMotion ? 1 : this.playerMotion.flight,
      deathProgress: this.lastState?.dead ? clamp(this.deathClock / .48, 0, 1) : 0 });
    const escape = this.lastState?.escape;
    if (escape?.active && !player.grounded && !rope && !attack && !this.lastState?.dead && !player.pipeTransit) {
      const falling = clamp(((player.vy || 0) - 230) / 650, 0, 1);
      const rising = escape.routePhase === 'air' ? clamp((-(player.vy || 0) - 180) / 700, 0, 1) : 0;
      const weight = Math.max(falling, rising);
      if (weight > 0) {
        // Free limbs react to the actual vertical speed: the fall opens into
        // a brace, while the pump stretches the body upward with trailing
        // boots and scarf. Constrained cable/strike joints stay untouched.
        const lean = mix(pose.lean, rising > falling ? -.1 : .16, weight);
        const chest = { x: pose.hip.x + Math.sin(lean) * 14 + 1, y: pose.hip.y - Math.cos(lean) * 14 };
        pose.chest = chest; pose.neck = { x: chest.x + Math.sin(lean) * 5, y: chest.y - Math.cos(lean) * 5 };
        pose.head = { x: pose.neck.x + 2, y: pose.neck.y - 8 }; pose.lean = lean;
        pose.headAngle = mix(pose.headAngle || 0, falling > rising ? .15 : -.15, weight);
        const hands = rising > falling ? [{ x: -16, y: -4 }, { x: 12, y: -10 }] : [{ x: -25, y: -32 }, { x: 24, y: -25 }];
        for (let i = 0; i < 2; i++) {
          const start = { x: chest.x + (i ? 4 : -4), y: chest.y + 1 }, old = pose.arms[i].end;
          pose.arms[i] = solveLimb(start, { x: mix(old.x, hands[i].x, weight), y: mix(old.y, hands[i].y, weight) }, 15, 15, i ? 1 : -1);
        }
        const feet = rising > falling ? [{ x: -8, y: 17 }, { x: 7, y: 20 }] : [{ x: -12, y: 11 }, { x: 14, y: 6 }];
        for (let i = 0; i < 2; i++) {
          const old = pose.legs[i].end;
          pose.legs[i] = solveLimb(pose.legs[i].start, { x: mix(old.x, feet[i].x, weight), y: mix(old.y, feet[i].y, weight) }, 16, 15, i ? 1 : -1);
          pose.feet[i] = { point: pose.legs[i].end, angle: mix(pose.feet[i].angle, rising > falling ? .3 : -.18, weight) };
        }
        const flutter = this.reducedMotion ? 0 : Math.sin((escape.elapsed || 0) * 15) * .06;
        pose.scarfAngle = mix(pose.scarfAngle, rising > falling ? 1.05 + flutter : -1.1 + flutter, weight);
      }
    }
    const scene = this.lastState?.cinematic;
    if (scene && !attack && !rope && player.grounded && !this.reducedMotion) {
      const weight = this.cinematicShot?.weight || 0;
      const reply = scene.speaker === '수리공';
      const handoff = scene.stage === 'dialogue' ? Math.sin(Math.PI * clamp((this.cinematicShot?.lineAge || 0) / 1.05, 0, 1))
        : scene.stage === 'release' ? this.cinematicShot?.releaseGesture || 0 : 0;
      const gesture = reply ? handoff * weight : 0;
      const focus = scene.focus || player;
      const look = clamp((focus.y - player.y + 26) / Math.max(100, Math.abs(focus.x - player.x)) * .12, -.12, .06);
      pose.headAngle = pose.lean * .35 + look * weight + gesture * .065;
      // Only the two free hands act during a line. The upright pelvis, knees
      // and soles keep their normal grounded geometry throughout the shot.
      const rear = pose.arms[0], front = pose.arms[1];
      pose.arms[0] = solveLimb(rear.start, { x: mix(rear.end.x, -12, gesture), y: mix(rear.end.y, -14, gesture) }, 15, 15, 1);
      pose.arms[1] = solveLimb(front.start, { x: mix(front.end.x, 13, gesture), y: mix(front.end.y, -3, gesture) }, 15, 15, 1);
    }
    return pose;
  }

  _repairerMeshBottom(pose) {
    const parts = this.assets.repairerRigMeta.parts;
    let bottom = -Infinity;
    const include = (name, start, end = null, options = {}) => {
      const part = parts[name], [, , sw, sh] = part.rect, [px, py] = part.pivot;
      const [tx, ty] = part.tip, sourceLength = Math.hypot(tx - px, ty - py) || sh;
      const scale = end ? Math.hypot(end.x - start.x, end.y - start.y) / sourceLength : (options.height || sh) / sh;
      const angle = end ? Math.atan2(end.y - start.y, end.x - start.x) - Math.atan2(ty - py, tx - px) : options.angle || 0;
      const sin = Math.sin(angle), cos = Math.cos(angle);
      for (const [x, y] of part.opaqueHull || [[0, 0], [sw, 0], [sw, sh], [0, sh]]) bottom = Math.max(bottom, start.y + ((x - px) * sin + (y - py) * cos) * scale);
    };
    for (let i = 0; i < 2; i++) {
      const leg = pose.legs[i], arm = pose.arms[i];
      include('thigh', leg.start, leg.joint); include('shin', leg.joint, leg.end);
      include('boot', leg.end, null, { height: PLAYER_BOOT.height, angle: pose.feet[i].angle });
      include('upperArm', arm.start, arm.joint); include('forearm', arm.joint, arm.end);
    }
    include('torso', pose.hip, pose.neck);
    include('helmet', { x: pose.head.x, y: pose.head.y + 9 }, null, { height: 23, angle: pose.headAngle ?? pose.lean * .35 });
    include('scarf', pose.neck, { x: pose.neck.x - 23 * Math.cos(pose.scarfAngle), y: pose.neck.y + 23 * Math.sin(pose.scarfAngle) });
    return bottom;
  }

  _articulatedPlayer(player, rope, dead, opacity = 1, poseOverride = null) {
    const presented = !!poseOverride && typeof poseOverride === 'object';
    const ctx = this.ctx, attack = !presented && opacity === 1 ? this.lastState?.combat?.attack : null;
    const pose = presented ? poseOverride : this._playerJointPose(player, rope, attack, opacity === 1);
    const groundedDeath = dead && player.grounded && !['pit', 'fall'].includes(this.lastState?.death?.source);
    const corpseLift = groundedDeath ? Math.max(0, this._repairerMeshBottom(pose) - PLAYER_SOLE_OFFSET) : 0;
    const foot = player.y + (groundedDeath ? PLAYER_SOLE_OFFSET : player.h / 2);
    if (player.grounded && opacity === 1 && !player.pipeTransit) {
      ctx.fillStyle = 'rgba(3,9,13,.42)'; ctx.beginPath(); ctx.ellipse(player.x, foot + 1, 18, 3, 0, 0, TAU); ctx.fill();
    }
    const protectedPlayer = !presented && !player.pipeTransit && (this.lastState?.combat?.invulnerableFor > 0 || this.lastState?.boss?.invulnerable) && !this.lastState?.inputLocked && !this.lastState?.boss?.inputLocked && !this.reducedMotion;
    ctx.save(); ctx.translate(player.x, player.y - corpseLift); ctx.scale(pose.facing, 1);
    ctx.globalAlpha *= opacity * (dead ? .64 : protectedPlayer && Math.floor(this.clock * 8) % 2 ? .5 : 1);
    const leg = (limb, rear) => {
      this._repairerPart('thigh', limb.start, limb.joint, { alpha: rear ? .86 : 1 });
      this._repairerPart('shin', limb.joint, limb.end, { alpha: rear ? .86 : 1 });
      this._repairerPart('boot', limb.end, null, { height: PLAYER_BOOT.height, angle: pose.feet[rear ? 0 : 1].angle, alpha: rear ? .86 : 1 });
    };
    const arm = (limb, rear) => {
      const alpha = rear ? .85 : 1, pressing = pose.pushing?.weight || 0;
      this._repairerPart('upperArm', limb.start, limb.joint, { alpha });
      this._repairerPart('forearm', limb.joint, limb.end, { alpha: alpha * (1 - pressing) });
      if (pressing > 0) {
        const forearm = this.assets.repairerRigMeta.parts.forearm;
        const [sx, sy, sw, sh] = forearm.rect, [px, py] = forearm.pivot, [tx, ty] = forearm.tip;
        const [wx, wy] = forearm.attachments.wrist;
        const scale = Math.hypot(limb.end.x - limb.joint.x, limb.end.y - limb.joint.y) / Math.hypot(tx - px, ty - py);
        const angle = Math.atan2(limb.end.y - limb.joint.y, limb.end.x - limb.joint.x) - Math.atan2(ty - py, tx - px);
        const wrist = { x: limb.joint.x + ((wx - px) * Math.cos(angle) - (wy - py) * Math.sin(angle)) * scale,
          y: limb.joint.y + ((wx - px) * Math.sin(angle) + (wy - py) * Math.cos(angle)) * scale };
        this._repairerPart('forearm', limb.joint, limb.end, { alpha: alpha * pressing, sourceRect: [sx, sy, Math.min(sw, wx + 16), sh] });
        this._repairerPart('openHand', wrist, limb.end, { alpha: alpha * pressing });
      }
    };
    const scarfEnd = { x: pose.neck.x - 23 * Math.cos(pose.scarfAngle), y: pose.neck.y + 23 * Math.sin(pose.scarfAngle) };
    this._repairerPart('scarf', pose.neck, scarfEnd);
    arm(pose.arms[0], true); leg(pose.legs[0], true);
    this._repairerPart('torso', pose.hip, pose.neck);
    leg(pose.legs[1], false);
    this._repairerPart('helmet', { x: pose.head.x, y: pose.head.y + 9 }, null, { height: 23, angle: pose.headAngle ?? pose.lean * .35 });
    arm(pose.arms[1], false);
    if (pose.launcher) {
      const launcher = pose.launcher;
      this._repairerPart('launcher', launcher.wrist, launcher.muzzle);
      const cast = rope.castAge ?? 1;
      if (cast < .085 && !this.reducedMotion) {
        ctx.save(); ctx.translate(launcher.muzzle.x, launcher.muzzle.y); ctx.rotate(launcher.angle);
        ctx.fillStyle = '#e8d4a5'; ctx.fillRect(0, -1, 6 * (1 - cast / .085), 2); ctx.restore();
      }
    } else if (pose.presentationTool) {
      this._repairerPart('wrench', pose.presentationTool.from, pose.presentationTool.to);
    } else if (!attack && !dead) {
      const hand = pose.arms[1].end;
      const stowed = pose.pushing?.weight || 0;
      const grip = { x: mix(hand.x, pose.hip.x - 8, stowed), y: mix(hand.y, pose.hip.y + 4, stowed) };
      this._repairerPart('wrench', grip, { x: grip.x + mix(7, -3, stowed), y: grip.y + 19 });
    }
    ctx.restore();
  }

  _articulatedStrike(player, attack) {
    const pose = this._playerJointPose(player, this.lastState?.rope, attack), ctx = this.ctx;
    const p = attack.progress, active = p >= .26 && p <= .70;
    ctx.save(); ctx.translate(player.x, player.y); ctx.scale(pose.facing, 1);
    if (active && !this.reducedMotion) {
      const current = pose.strike.contact;
      for (const age of [.09, .045]) {
        const past = getPlayerPose(player, { attack: { ...attack, progress: Math.max(0, p - age) } }).strike.contact;
        ctx.strokeStyle = age > .05 ? 'rgba(217,187,134,.19)' : attack.parry ? 'rgba(207,233,210,.65)' : 'rgba(235,206,153,.43)';
        ctx.lineWidth = pose.attack.kick ? 3 : 2;
        ctx.beginPath(); ctx.moveTo((past.x - player.x) * pose.facing, past.y - player.y);
        ctx.lineTo((current.x - player.x) * pose.facing, current.y - player.y); ctx.stroke();
      }
    }
    if (pose.weapon) {
      const { grip, angle, length } = pose.weapon;
      this._repairerPart('wrench', grip, { x: grip.x + Math.cos(angle) * length, y: grip.y + Math.sin(angle) * length });
      this._repairerPart('fist', grip, null, { height: 7, angle });
    }
    ctx.restore();
  }

  _rope(rope) {
    if (!rope?.a || !rope?.b) return;
    const ctx = this.ctx;
    const cast = clamp((rope.castAge ?? 1) / .085, 0, 1);
    const tip = { x: rope.a.x + (rope.b.x - rope.a.x) * cast, y: rope.a.y + (rope.b.y - rope.a.y) * cast };
    const distance = Math.hypot(tip.x - rope.a.x, tip.y - rope.a.y);
    const slack = clamp(rope.length - distance, 0, 160);
    const sag = cast < 1 ? 0 : Math.min(80, slack * .6);
    const midX = (rope.a.x + tip.x) / 2;
    const midY = (rope.a.y + tip.y) / 2 + sag;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(rope.a.x, rope.a.y);
    ctx.quadraticCurveTo(midX, midY, tip.x, tip.y);
    ctx.strokeStyle = '#0b1318';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#88734c';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = rope.tension > .45 ? '#f0d8a0' : '#dbc38c';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.save(); ctx.translate(tip.x, tip.y); ctx.rotate(Math.atan2(tip.y - rope.a.y, tip.x - rope.a.x));
    ctx.strokeStyle = '#0e1a1d'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(4, 0); ctx.lineTo(1, -4); ctx.moveTo(4, 0); ctx.lineTo(1, 4); ctx.stroke();
    ctx.strokeStyle = '#c6b489'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
  }

  _player(player, rope, dead, opacity = 1, poseOverride = null) {
    const presented = !!poseOverride && typeof poseOverride === 'object';
    if (!presented && !this._visible(player.x, player.y, 100, 120)) return;
    if (ready(this.assets.repairerRig) && this.assets.repairerRigMeta?.parts) {
      this._articulatedPlayer(player, rope, dead, opacity, poseOverride);
      return;
    }
    const ctx = this.ctx;
    const image = this.assets.repairer;
    let frameIndex = 0;
    if (rope) frameIndex = 7;
    else if (!player.grounded) frameIndex = player.vy < -25 ? 5 : 6;
    else if (Math.abs(player.vx) > 24) frameIndex = [1, 2, 3, 4][Math.floor(this.runDistance / 29) % 4];
    if (poseOverride !== null) frameIndex = presented ? poseOverride.frame ?? 0 : poseOverride;
    const frame = this.assets.repairerMeta?.cellFrames?.[frameIndex];
    const foot = player.y + player.h / 2;
    if (player.grounded && opacity === 1 && !player.pipeTransit) {
      ctx.fillStyle = 'rgba(3,9,13,.42)';
      ctx.beginPath(); ctx.ellipse(player.x, foot + 1, 18, 3, 0, 0, TAU); ctx.fill();
    }
    if (ready(image) && frame) {
      const [sx, sy, sw, sh] = frame.sourceRect;
      const baseline = [403, 403, 403, 403, 413, 403, 403, 415][frameIndex];
      const scale = 65 / 386;
      ctx.save();
      ctx.translate(Math.round(player.x), Math.round(foot));
      if (!presented && !this.reducedMotion && opacity === 1 && !dead && !player.pipeTransit) {
        const land = this.playerMotion.land, recoil = this.playerMotion.recoil;
        const attack = this.lastState?.combat?.attack;
        const windup = attack && attack.progress < .2 ? Math.sin(attack.progress / .2 * Math.PI) : 0;
        const swing = attack ? Math.sin(clamp((attack.progress - .17) / .55, 0, 1) * Math.PI) : 0;
        const attackLean = attack?.combo === 2 ? -.035 : attack?.combo === 3 ? .095 : .045;
        ctx.rotate(this.playerMotion.lean + (player.facing || 1) * (swing * attackLean - windup * .045 - recoil * .055));
        ctx.scale(1 + land * .045, 1 - land * .07);
      }
      ctx.scale(player.facing < 0 ? -1 : 1, 1);
      const protectedPlayer = !presented && !player.pipeTransit && (this.lastState?.combat?.invulnerableFor > 0 || this.lastState?.boss?.invulnerable) && !this.lastState?.inputLocked && !this.lastState?.boss?.inputLocked && !this.reducedMotion;
      ctx.globalAlpha *= opacity * (dead ? .64 : protectedPlayer && Math.floor(this.clock * 8) % 2 ? .5 : 1);
      ctx.drawImage(image, sx, sy, sw, sh, -222 * scale, -baseline * scale, sw * scale, sh * scale);
      ctx.restore();
    } else {
      ctx.fillStyle = '#a04b35';
      ctx.fillRect(player.x - 13, player.y - 13, 26, 32);
      ctx.fillStyle = '#b2975b';
      ctx.fillRect(player.x - 14, player.y - 29, 28, 25);
      ctx.fillStyle = '#afdbcf';
      ctx.fillRect(player.x + (player.facing < 0 ? -11 : 3), player.y - 23, 8, 10);
    }
  }

  _particles(dt) {
    const ctx = this.ctx;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.gravity ?? 180) * dt;
      p.vx *= Math.exp(-(p.drag ?? 2.2) * dt);
      if (p.kind === 'boss-scrap' || p.kind === 'heart-scrap') p.angle += p.spin * dt;
      if (!this._visible(p.x, p.y, 4, 4)) continue;
      ctx.globalAlpha = p.kind === 'steam' ? Math.sin(p.age / p.life * Math.PI) * p.opacity : Math.min(1, (1 - p.age / p.life) * 1.7);
      ctx.fillStyle = p.color;
      if (p.kind === 'impact-ring') {
        const progress = p.age / p.life, radius = 9 + progress * (p.size || 28) * (p.strength || 1);
        ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1, 3 * (1 - progress));
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 1, radius, Math.max(2, radius * .21), 0, Math.PI * 1.08, Math.PI * 1.92); ctx.ellipse(p.x, p.y + 1, radius, Math.max(2, radius * .21), 0, .05, Math.PI * .95); ctx.stroke();
        continue;
      }
      if (p.kind === 'hit-spark') {
        const speed = Math.max(1, Math.hypot(p.vx, p.vy)), tail = 3 + Math.min(9, speed * .035);
        ctx.strokeStyle = p.color; ctx.lineWidth = p.size || 2;
        ctx.beginPath(); ctx.moveTo(Math.round(p.x), Math.round(p.y)); ctx.lineTo(p.x - p.vx / speed * tail, p.y - p.vy / speed * tail); ctx.stroke();
        continue;
      }
      if (p.kind === 'hit-flare') {
        const radius = p.size * (1 - p.age / p.life * .55);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle || 0);
        ctx.beginPath(); ctx.moveTo(-radius, -2); ctx.lineTo(-3, -3); ctx.lineTo(0, -radius * .64); ctx.lineTo(3, -3); ctx.lineTo(radius, 1); ctx.lineTo(3, 3); ctx.lineTo(0, radius * .64); ctx.lineTo(-3, 3); ctx.closePath(); ctx.fill(); ctx.restore();
        continue;
      }
      if (p.kind === 'reward-cue') {
        ctx.save(); ctx.font = '600 13px "Noto Sans CJK KR", "Noto Sans KR", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = '#0b171d'; ctx.shadowBlur = 4; ctx.fillText(p.text, Math.round(p.x), Math.round(p.y)); ctx.restore(); continue;
      }
      if (p.kind === 'boss-scrap') {
        this._bossSprite(7, p.x, p.y, p.size, p.size * .94, p.angle);
        continue;
      }
      if (p.kind === 'heart-scrap') {
        this._atlasSprite('heart', 7, p.x, p.y, p.size, p.size * .94, p.angle);
        continue;
      }
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.kind === 'steam' ? Math.max(2, Math.round(p.size * .6)) : p.size);
      if (p.kind === 'steam') ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) + 2, Math.max(2, p.size - 2), 2);
    }
    ctx.globalAlpha = 1;
  }

  _aim(pointer, state, aimTarget = null) {
    // The controller supplies PhysicsWorld.findGrappleTarget's authoritative
    // result, including reach and line-of-sight rules. Do not advertise a
    // different set of targets in the artwork.
    let target = null;
    if (aimTarget?.point && Number.isFinite(aimTarget.point.x) && Number.isFinite(aimTarget.point.y)) {
      const anchor = (state.anchors || []).find(item => item.id === aimTarget.id);
      const body = (state.bodies || []).find(item => item.id === aimTarget.id);
      const span = body ? Math.max(body.w || body.r * 2 || 0, body.h || body.r * 2 || 0) : 0;
      target = {
        x: body?.x ?? aimTarget.point.x, y: body?.y ?? aimTarget.point.y,
        radius: anchor?.kind === 'bossCore' ? (anchor.r || 44) + 10 : body ? clamp(span / 2 + 7, 24, 49) : 26,
      };
    }
    const ctx = this.ctx;
    if (target) {
      const radius = target.radius;
      ctx.strokeStyle = '#eed29a';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const angle = Math.PI / 4 + i * Math.PI / 2;
        ctx.beginPath(); ctx.arc(target.x, target.y, radius, angle - .17, angle + .17); ctx.stroke();
      }
      ctx.fillStyle = '#f4dfb1';
      for (const sign of [-1, 1]) {
        ctx.fillRect(target.x + sign * (radius + 3) - 2, target.y - 1, 4, 2);
        ctx.fillRect(target.x - 1, target.y + sign * (radius + 3) - 2, 2, 4);
      }
    }
    ctx.strokeStyle = target ? 'rgba(242,222,176,.9)' : 'rgba(207,212,196,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pointer.x - 5, pointer.y); ctx.lineTo(pointer.x - 2, pointer.y);
    ctx.moveTo(pointer.x + 2, pointer.y); ctx.lineTo(pointer.x + 5, pointer.y);
    ctx.moveTo(pointer.x, pointer.y - 5); ctx.lineTo(pointer.x, pointer.y - 2);
    ctx.moveTo(pointer.x, pointer.y + 2); ctx.lineTo(pointer.x, pointer.y + 5);
    ctx.stroke();
  }

  _glow(x, y, radius, color) {
    const ctx = this.ctx;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  _atmosphere() {
    const ctx = this.ctx;
    // Gentle edge shadow, kept clear of the centre and collision silhouettes.
    const edge = Math.min(140, this.width * .15);
    const left = ctx.createLinearGradient(0, 0, edge, 0);
    left.addColorStop(0, 'rgba(4,11,17,.22)'); left.addColorStop(1, 'rgba(4,11,17,0)');
    ctx.fillStyle = left; ctx.fillRect(0, 0, edge, this.height);
    const right = ctx.createLinearGradient(this.width - edge, 0, this.width, 0);
    right.addColorStop(0, 'rgba(4,11,17,0)'); right.addColorStop(1, 'rgba(4,11,17,.22)');
    ctx.fillStyle = right; ctx.fillRect(this.width - edge, 0, edge, this.height);
  }

  destroy() {
    this.particles.length = 0;
    this.steamEmission.clear();
    this.previousBoss = null;
    this.lastState = null;
    this.playerAfterimages.length = 0;
    this.heartAfterimages.length = 0;
    this.enemyMemory.clear();
    this.pushMotion = { blend: 0, distance: 0, contact: null, origin: null };
    this.shellSnapshot = null;
    this.cinematicShot = null;
    this.camera.zoom = 1;
  }
}

export default GameRenderer;
