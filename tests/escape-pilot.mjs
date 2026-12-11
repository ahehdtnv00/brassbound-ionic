// Deterministic ordinary controls for captures and route checks. This helper
// does not set a position, health, stage, clock or collision flag.
export function escapeControls(world, state, memory = {}) {
  const p = state.player, level = world.level, route = level.escape;
  let move = 1, jump = false, reel = 0;
  const gap = route.gaps.find(([a,b,top]) => p.x < a + 20 && a - p.x < Math.max(42, Math.min(100, Math.abs(p.vx) * .2)) && Math.abs(p.y + 23 - top) < 65);
  const block = level.solids.find(body => body.id.startsWith('escape-rubble') && body.x + body.w / 2 > p.x && body.x - body.w / 2 > p.x - 18
    && body.x - body.w / 2 - p.x < 90 && body.y - body.h / 2 < p.y + 11 && body.y + body.h / 2 > p.y - 100);
  jump = !!(p.grounded && (gap || block));
  memory.pumpsDone ||= new Set();
  const pump = route.airColumns.find(column => !memory.pumpsDone.has(column.id) && p.x > column.x - column.w / 2 - 130 && p.x < column.landingX + 100 && p.y > column.top - 250);
  if (pump) {
    if (p.y + 23 < pump.landingY - 80) memory.pumpsDone.add(pump.id);
    else { const dx = pump.x - p.x; move = Math.abs(dx) > 14 ? Math.sign(dx) : 0; jump = false; }
  }
  const crossing = route.grappleCrossings.find(item => p.x > item.from - 200 && p.x < item.to + 100) || route.finalCrossing;
  if (p.x > crossing.from - 200 && p.x < crossing.to + 80) {
    reel = 1;
    // Mirror the controller's held-E forward-ring transfer: 120ms retries,
    // old ring >=30px behind, new ring >15px ahead, actual range/path check.
    if (world.time >= (memory.nextGrapple || 0)) {
      memory.nextGrapple = world.time + .12;
      const old = state.rope && state.anchors.find(a => a.id === state.rope.targetId);
      if (!old || p.x - old.x >= 30) {
        const choices = state.anchors.filter(a => crossing.anchorIds.includes(a.id) && a.x > p.x + 15 && a.id !== old?.id)
          .map(a => ({ anchor: a, target: world.findGrappleTarget(a.x,a.y) })).filter(item => item.target?.id === item.anchor.id)
          .sort((a,b)=>Math.hypot(a.anchor.x-p.x,a.anchor.y-p.y)-Math.hypot(b.anchor.x-p.x,b.anchor.y-p.y));
        if (choices[0]) world.setGrapple(choices[0].anchor.x,choices[0].anchor.y);
      }
    }
  } else if (p.x >= crossing.to + 80 && state.rope) world.releaseGrapple();
  return { move, jump, reel };
}

export const ESCAPE_DISPLAY_SCHEDULES = Object.freeze({
  '30 Hz': [1 / 30],
  '60 Hz': [1 / 60],
  '144 Hz': [1 / 144],
  jitter: [1 / 45, 1 / 90, 1 / 55, 1 / 120, 1 / 40],
  'slow frames': [1 / 60, 1 / 60, 1 / 60, 1 / 15, 1 / 60, 1 / 20, 1 / 30],
});

// A second human-input pattern releases the controls briefly on real landings
// and on first seeing each pump charge. It also releases the cable when E is
// released; the helper never preserves an attachment the real controller loses.
export function escapeRouteInput(world, state, memory = {}, hesitate = false) {
  if (hesitate) {
    if (state.player.grounded && !memory.wasGrounded && state.time > 1) {
      memory.releaseUntil = state.time + .16;
      memory.releases = (memory.releases || 0) + 1;
    }
    memory.pumpDelays ||= new Set();
    const pump = state.escape.airColumns.find(item => item.phase === 'charging' && !memory.pumpDelays.has(item.id));
    if (pump) {
      memory.pumpDelays.add(pump.id);
      memory.releaseUntil = Math.max(memory.releaseUntil || 0, state.time + .18);
      memory.releases = (memory.releases || 0) + 1;
    }
  }
  memory.wasGrounded = state.player.grounded;
  if (state.time < (memory.releaseUntil || 0)) {
    if (state.rope) world.releaseGrapple();
    return {};
  }
  return escapeControls(world, state, memory);
}
