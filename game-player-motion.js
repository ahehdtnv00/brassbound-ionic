// BRASSBOUND — one continuous joint pose for drawing, striking and the cable.
// Coordinates are game pixels relative to the player's physical centre. The
// engine's 120 Hz contacts and any display rate sample the same authored arcs.
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));
const mix = (a, b, t) => a + (b - a) * t;
const ease = v => { const t = clamp(v); return t * t * (3 - 2 * t); };
const point = (x, y) => ({ x, y });
const blend = (a, b, t) => point(mix(a.x, b.x, t), mix(a.y, b.y, t));
const add = (a, b) => point(a.x + b.x, a.y + b.y);
const rotate = (p, a) => point(p.x * Math.cos(a) - p.y * Math.sin(a), p.x * Math.sin(a) + p.y * Math.cos(a));
const BOOT_SCALE = 9.06 / 94;
export const PLAYER_BOOT = Object.freeze({ toeX: 107 * BOOT_SCALE, toeY: 32 * BOOT_SCALE, height: 9.06, sole: 49 * BOOT_SCALE });
// The 36x50 chamfered capsule's sensor shifts the compound body's centre.
// Its material sole is 22.9095px below that centre, not height / 2. Register the
// painted boot to that measured vertex; a physics regression guards the value.
export const PLAYER_SOLE_OFFSET = 22.9095388862343;
const STANCE_Y = PLAYER_SOLE_OFFSET - PLAYER_BOOT.sole;

// Side-view two-bone IK. The end remains at the actual contact/hand position;
// the elbow or knee bends on a stable side instead of flipping at extension.
export function solveLimb(start, end, upper, lower, bend = 1) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const d = Math.hypot(dx, dy), reach = Math.max(Math.abs(upper - lower), Math.min(d, upper + lower));
  const ux = d > 1e-8 ? dx / d : 0, uy = d > 1e-8 ? dy / d : 1;
  const along = reach > 1e-8 ? (upper * upper - lower * lower + reach * reach) / (2 * reach) : 0;
  const across = Math.sqrt(Math.max(0, upper * upper - along * along)) * bend;
  const tip = point(start.x + ux * reach, start.y + uy * reach);
  return { start, joint: point(start.x + ux * along - uy * across, start.y + uy * along + ux * across), end: tip };
}

const SWINGS = [
  // time, hand x/y, wrench angle, torso lean, hip travel, leading foot x
  [[0, 14, 1, .7, 0, 0, 9], [.09, 24, -20, -.5, -.05, -1, 7], [.19, -11, -29, -1.9, -.16, -3, 5], [.30, 20, -35, -.95, -.02, 0, 9], [.44, 32, -11, -.04, .20, 5, 14], [.68, 23, 8, .77, .12, 3, 15], [1, 14, 1, .7, 0, 0, 9]],
  [[0, 14, 1, .7, 0, 0, 9], [.18, 16, 11.98, 1.45, .12, -2, 7], [.44, 32, -12, -.12, -.14, 4, 15], [.68, 16, -28, -1.4, -.08, 2, 13], [1, 14, 1, .7, 0, 0, 9]],
  [[0, 14, 1, .7, 0, 0, 9], [.25, 7, -19, 1.2, -.15, -2, 2], [.49, 3, -17, 1.5, -.22, 8, 42], [.67, 6, -16, 1.3, -.14, 5, 34], [1, 14, 1, .7, 0, 0, 9]],
];
const AIR_SWING = [[0, 14, 1, .7, 0, 0, 9], [.18, 5, -24, -.9, -.13, -2, 6], [.42, 13, 10, 1.15, .16, 2, 11], [.68, 7, 14, 1.55, .12, 2, 12], [1, 14, 1, .7, 0, 0, 9]];

export function getAttackMotion(attack) {
  const combo = Math.max(1, Math.min(3, attack?.combo || 1));
  const frames = attack?.airborne && combo !== 3 ? AIR_SWING : SWINGS[combo - 1], p = clamp(attack?.progress ?? ((attack?.age || 0) / (attack?.duration || 1)));
  let left = frames[0], right = frames[1];
  for (let i = 1; i < frames.length; i++) { right = frames[i]; if (p <= right[0]) break; left = right; }
  const t = ease((p - left[0]) / Math.max(.001, right[0] - left[0]));
  const value = i => mix(left[i], right[i], t);
  return { combo, progress: p, hand: point(value(1), value(2)), weaponAngle: value(3), lean: value(4), hipTravel: value(5), footX: value(6), kick: combo === 3, drive: Math.sin(clamp((p - .18) / .62) * Math.PI) };
}

// The launcher is carried at the wrist. Its muzzle is also Matter's pointA;
// keeping this pure avoids a cosmetically moved line with a torso attachment.
export function getGrappleGrip(player, target, facing = player?.facing || 1, attack = null) {
  // The same rear arm carries the launcher before, during and after a strike.
  // An attacking torso moves its shoulder, so physics samples that shared pose
  // instead of leaving a fixed front-shoulder attachment outside arm reach.
  const pose = getPlayerPose({ ...player, facing, grounded: true, vx: 0, vy: 0 }, { attack, pushing: null });
  const side = pose.facing, anchor = pose.arms[0].start;
  const shoulder = point(anchor.x * side, anchor.y);
  const angle = Math.atan2(target.y - player.y - shoulder.y, target.x - player.x - shoulder.x);
  const direction = point(Math.cos(angle), Math.sin(angle));
  const wrist = add(shoulder, point(direction.x * 25, direction.y * 25));
  const muzzle = add(wrist, point(direction.x * 7, direction.y * 7));
  return { shoulder, wrist, muzzle, angle, facing: side };
}

export function getPlayerStrike(player, attack) {
  const a = getAttackMotion(attack), facing = attack.facing < 0 ? -1 : 1;
  const heel = point(a.footX, mix(STANCE_Y, -3, a.drive));
  const from = a.kick ? heel : a.hand;
  const to = a.kick ? add(heel, rotate(point(PLAYER_BOOT.toeX, PLAYER_BOOT.toeY), -.15 * a.drive)) : add(from, point(Math.cos(a.weaponAngle) * 40, Math.sin(a.weaponAngle) * 40));
  const radius = a.kick ? 15 : 12;
  const x1 = player.x + facing * from.x, x2 = player.x + facing * to.x;
  const y1 = player.y + from.y, y2 = player.y + to.y;
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, w: Math.abs(x2 - x1) + radius * 2, h: Math.abs(y2 - y1) + radius * 2,
    contact: { x: x2, y: y2 }, from: { x: x1, y: y1 }, angle: Math.atan2(y2 - y1, x2 - x1), kind: a.kick ? 'kick' : 'wrench' };
}

export function getPlayerPose(player, options = {}) {
  const { rope = null, attack = null, dash = null } = options;
  const contact = options.pushing === undefined ? player.pushing : options.pushing;
  const canPush = contact && player.grounded && !rope && !attack && !dash?.active && !options.deathProgress
    && [contact.upperContact?.x, contact.upperContact?.y, contact.lowerContact?.x, contact.lowerContact?.y].every(Number.isFinite);
  const pushWeight = canPush ? ease(options.pushBlend ?? 1) : 0;
  const effort = pushWeight ? clamp(contact.effort ?? .6) : 0;
  const facing = attack?.facing || rope?.facing || (pushWeight > 0 ? contact.direction : 0) || player.facing || 1;
  const f = facing < 0 ? -1 : 1, time = options.time || 0;
  const speed = clamp(Math.abs(player.vx || 0) / 240), airborne = !player.grounded;
  const phase = (options.distance || 0) / 56 * Math.PI * 2;
  // Contacts own a constrained hand or an attack's boot positions. Additive
  // display-only offsets must not pull those joints away from the shared rope
  // or strike. Normal unconstrained landing/hit reactions remain available.
  // Physical knockback still moves the player and the complete attack together.
  const constrained = !!attack || !!rope || pushWeight > 0;
  const land = constrained ? 0 : clamp(options.land || 0), recoil = constrained ? 0 : clamp(options.recoil || 0);
  const a = attack ? getAttackMotion(attack) : null;
  const bob = airborne || a || rope ? 0 : Math.cos(phase * 2) * .65 * speed * (1 - pushWeight);
  const death = ease(options.deathProgress || 0);
  const ordinaryLean = a?.lean ?? (dash?.active ? .24 : clamp((player.vx || 0) * f / 3500, -.08, .08));
  const lean = mix(mix(ordinaryLean, .20 + effort * .18, pushWeight) - recoil * .18, 1.28, death);
  const planted = (side, phaseOffset) => {
    const cycle = ((phase + phaseOffset) / (Math.PI * 2) % 1 + 1) % 1;
    const swing = cycle >= .5, t = swing ? (cycle - .5) * 2 : cycle * 2;
    // During stance the boot travels back by exactly the distance the body
    // advances, keeping a planted sole still against the floor.
    const stride = swing ? mix(-14, 14, ease(t)) : mix(14, -14, t);
    const lift = swing ? Math.sin(Math.PI * t) * 8 * speed : 0;
    return point(side * 2 + stride * speed, STANCE_Y - lift);
  };
  let frontFoot = planted(1, 0), backFoot = planted(-1, Math.PI);
  let frontHand = point(9 - Math.cos(phase) * 10 * speed, 2 + Math.max(0, Math.sin(phase)) * 2 * speed);
  let backHand = point(-6 + Math.cos(phase) * 9 * speed, 0);
  if (airborne) {
    const rising = clamp(-(player.vy || 0) / 500);
    // The impulse starts immediately, while the free limbs fold over a short
    // takeoff interval. Weapon and cable contacts keep their exact pose.
    const takeoff = attack || rope ? 1 : ease(options.airborneBlend ?? 1);
    frontFoot = blend(frontFoot, point(10 + rising * 4, STANCE_Y - 4 - rising * 10), takeoff);
    backFoot = blend(backFoot, point(-9, STANCE_Y - 4 - (1 - rising) * 4), takeoff);
    frontHand = blend(frontHand, point(18, -9 - rising * 8), takeoff);
    backHand = blend(backHand, point(-13, -5 - rising * 10), takeoff);
  }
  if (dash?.active) {
    frontFoot = point(18, STANCE_Y - 7); backFoot = point(-18, STANCE_Y - 4);
    frontHand = point(20, -10); backHand = point(-16, -8);
  }
  if (pushWeight > 0) {
    const travel = clamp(Math.abs(contact.speed || 0) / 35);
    const pushPhase = (options.pushDistance ?? options.distance ?? 0) / 32 * Math.PI * 2;
    const pushFoot = (side, offset) => {
      const cycle = ((pushPhase + offset) / (Math.PI * 2) % 1 + 1) % 1;
      const swing = cycle >= .5, t = swing ? (cycle - .5) * 2 : cycle * 2;
      // A 16px stance travels back by 16px as the body advances. The shorter
      // cycle reads as deliberate shuffling, with no time-driven moonwalk
      // when the load is too heavy to move.
      const stride = swing ? mix(-8, 8, ease(t)) : mix(8, -8, t);
      const stepping = point(side * 3 + stride, STANCE_Y - (swing ? Math.sin(Math.PI * t) * 3.5 : 0));
      return blend(point(side > 0 ? 7 : -11, STANCE_Y), stepping, travel);
    };
    frontFoot = blend(frontFoot, pushFoot(1, 0), pushWeight);
    backFoot = blend(backFoot, pushFoot(-1, Math.PI), pushWeight);
    // Walking and pushing have different step lengths. During the handoff,
    // keep one sole planted even when their swing halves briefly overlap.
    const settle = Math.min(STANCE_Y - frontFoot.y, STANCE_Y - backFoot.y);
    frontFoot.y += settle; backFoot.y += settle;
  }
  // A 31px leg used to carry the pelvis only 21px above the ankle. The
  // resulting permanent knee bend read as crouching. Stand almost at full
  // extension, then yield only enough at the stride extremes to keep both
  // physical soles planted. A strike lowers into its authored brace smoothly.
  const attackBrace = a ? ease(a.progress / .18) * ease((1 - a.progress) / .18) : 0;
  const rise = 9.5 * (1 - attackBrace) * (1 - death);
  const hipX = mix(a?.hipTravel || 0, -1.5 * effort, pushWeight) - recoil * 3 + death * 7;
  let hipY = mix(-3 - rise + bob, -10.5 + effort * 1.2, pushWeight) + land * 2.4 + death * 18;
  if (!a && !airborne && !rope && !dash?.active && death === 0) {
    for (const [foot, side] of [[backFoot, -1], [frontFoot, 1]]) {
      const dx = foot.x - (hipX + side * 4);
      hipY = Math.max(hipY, foot.y - Math.sqrt(Math.max(0, 30.85 ** 2 - dx ** 2)));
    }
  }
  if (a && death === 0) {
    // A wider attack stance needs slightly more knee room than idle. Yield
    // only the required fraction of a pixel at its entry/recovery so raising
    // the resting pose never pulls the authored strike boot off its contact.
    const targets = [[point(-11 + a.hipTravel * .3, STANCE_Y), -1],
      [point(a.footX, a.kick ? mix(STANCE_Y, -3, a.drive) : STANCE_Y), 1]];
    for (const [foot, side] of targets) {
      const dx = foot.x - (hipX + side * 4);
      hipY = Math.max(hipY, foot.y - Math.sqrt(Math.max(0, 30.99 ** 2 - dx ** 2)));
    }
  }
  const hip = point(hipX, hipY);
  const chest = add(hip, rotate(point(1, -14), lean));
  const neck = add(chest, rotate(point(0, -5), lean));
  const shoulder = add(chest, point(4, 1)), rearShoulder = add(chest, point(-4, 1));
  const head = add(neck, rotate(point(2, -8), lean * death));
  if (a) {
    // A kick's free fist stays ahead of its shoulder. The old world-space
    // guard crossed that joint during recovery and flipped the elbow in 1ms.
    frontHand = a.kick ? add(shoulder, point(mix(9, 8, a.drive), mix(17, -6, a.drive))) : a.hand;
    frontFoot = point(a.footX, a.kick ? mix(STANCE_Y, -3, a.drive) : STANCE_Y);
    backFoot = point(-11 + a.hipTravel * .3, STANCE_Y);
    backHand = point(-10 - a.drive * 5, -3 - a.drive * 10);
  }
  if (pushWeight > 0) {
    const local = p => point((p.x - player.x) * f, p.y - player.y);
    frontHand = blend(frontHand, local(contact.upperContact), pushWeight);
    backHand = blend(backHand, local(contact.lowerContact), pushWeight);
  }
  if (death > 0) {
    frontFoot = blend(frontFoot, point(17, STANCE_Y), death); backFoot = blend(backFoot, point(-9, STANCE_Y), death);
    frontHand = blend(frontHand, point(38, 19), death); backHand = blend(backHand, point(5, 20), death);
  }
  let launcher = null;
  if (rope?.a && rope?.b) {
    const angle = Math.atan2(rope.b.y - rope.a.y, rope.b.x - rope.a.x);
    const wrist = point((rope.a.x - player.x - Math.cos(angle) * 7) * f, rope.a.y - player.y - Math.sin(angle) * 7);
    launcher = { wrist, muzzle: point((rope.a.x - player.x) * f, rope.a.y - player.y), angle: Math.atan2(Math.sin(angle), Math.cos(angle) * f) };
    backHand = wrist;
    if (airborne && !a) { frontHand = point(6, -19); frontFoot.x -= clamp((player.vx || 0) * f / 80, -5, 5); }
  }
  const frontHip = add(hip, point(4, 0)), rearHip = add(hip, point(-4, 0));
  const arms = [solveLimb(rearShoulder, backHand, 15, 15, 1), solveLimb(shoulder, frontHand, 15, 15, 1)];
  const legs = [solveLimb(rearHip, backFoot, 16, 15, -1), solveLimb(frontHip, frontFoot, 16, 15, -1)];
  const feet = legs.map((limb, i) => ({ point: limb.end, angle: a?.kick && i === 1 ? -.15 * a.drive : airborne ? -.13 : -.1 * clamp((STANCE_Y - limb.end.y) / 8) }));
  const scarfAngle = -.22 + Math.sin(time * 6 - speed * 1.7) * (.06 + speed * .11) - clamp((player.vy || 0) / 2500, -.2, .2);
  const world = p => point(player.x + p.x * f, player.y + p.y);
  return { facing: f, hip, chest, neck, head, lean, arms, legs, feet, launcher, scarfAngle, attack: a,
    pushing: pushWeight > 0 ? { bodyId: contact.bodyId, weight: pushWeight, effort, normal: contact.normal, hands: arms.map(limb => limb.end) } : null,
    weapon: a && !a.kick ? { grip: frontHand, angle: a.weaponAngle, length: 40 } : null,
    world, strike: a ? getPlayerStrike(player, attack) : null };
}
