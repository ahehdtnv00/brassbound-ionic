// Presentation-only doorway travel. The caller owns elapsed time and the
// room swap; no world position, inventory or checkpoint is changed here.
import { PLAYER_SOLE_OFFSET } from './game-player-motion.js?v=5.2.0';

const clamp = (value, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(value) ? value : a));
const smooth = value => { const p = clamp(value); return p * p * (3 - 2 * p); };
const slope = value => { const p = clamp(value); return 6 * p * (1 - p); };
const mix = (a, b, p) => a + (b - a) * p;
export const DOOR_DURATIONS = Object.freeze({ enter: 1.15, exit: .85 });

export function sampleDoorTransit(input) {
  if (!input || !['enter', 'exit'].includes(input.stage) || !Number.isFinite(input.door?.x) || !Number.isFinite(input.door?.y)) return null;
  const stage = input.stage, duration = DOOR_DURATIONS[stage];
  const elapsed = clamp(input.elapsed ?? (input.progress || 0) * duration, 0, duration);
  const progress = elapsed / duration, p = progress;
  const door = { ...input.door, w: Math.max(64, input.door.w || 94), h: Math.max(100, input.door.h || 150) };
  const floorY = door.y + door.h / 2;
  const fromX = Number.isFinite(input.fromX) ? input.fromX : door.x - 38;
  const fromY = Number.isFinite(input.fromY) ? input.fromY : floorY - PLAYER_SOLE_OFFSET;
  const facing = Math.sign(input.facing) || Math.sign(door.x - fromX) || 1;
  let x, footY, depth, distance, speed, open, fade, clipped;
  if (stage === 'enter') {
    const approach = smooth(p / .32);
    depth = smooth((p - .32) / .48);
    x = mix(fromX, door.x, approach);
    footY = mix(fromY + PLAYER_SOLE_OFFSET, floorY, approach) - depth * 10;
    distance = Math.abs(door.x - fromX) * approach + depth * 42;
    speed = Math.abs(door.x - fromX) * slope(p / .32) / (.32 * duration) + 42 * slope((p - .32) / .48) / (.48 * duration);
    open = (.28 + .72 * smooth(p / .2)) * (1 - smooth((p - .76) / .18));
    fade = smooth((p - .91) / .09);
    clipped = p >= .32;
  } else {
    const emerge = smooth((p - .16) / .42), walk = smooth((p - .58) / .42);
    depth = 1 - emerge;
    x = mix(door.x, fromX, walk);
    footY = mix(floorY - depth * 10, fromY + PLAYER_SOLE_OFFSET, walk);
    distance = emerge * 42 + Math.abs(fromX - door.x) * walk;
    speed = 42 * slope((p - .16) / .42) / (.42 * duration) + Math.abs(fromX - door.x) * slope((p - .58) / .42) / (.42 * duration);
    open = smooth((p - .06) / .25);
    fade = 1 - smooth(p / .14);
    clipped = p < .58;
  }
  return { ...input, stage, elapsed, duration, progress, complete: elapsed >= duration,
    fromX, fromY, facing, door, floorY, open, fade,
    actor: { x, y: footY - PLAYER_SOLE_OFFSET, floorY: footY, facing: stage === 'exit' ? Math.sign(fromX - door.x) || facing : Math.sign(door.x - fromX) || facing,
      scale: mix(1, .62, depth), widthScale: mix(1, .84, depth), shade: depth * .48,
      distance, speed, walking: speed > .1, clipped, depth } };
}
