import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

// End-to-end route checks use only the same walking, jump and grapple inputs
// exposed to a player. They never set body positions, velocities or map data.
function pilot(level) {
  const world = new PhysicsWorld(Matter, level);
  let state = world.getState();
  let lastAutoJump = -10;
  const step = (input = {}) => (state = world.update(1 / 60, input));
  return {
    world,
    get state() { return state; },
    step,
    walkTo(x, limit = 900) {
      for (let n = 0; n < limit && !state.dead && !state.won && state.player.x < x; n++) {
        const jump = Math.abs(state.player.vx) < 25 && state.player.grounded && state.time - lastAutoJump > .35;
        if (jump) lastAutoJump = state.time;
        step({ move: 1, jump });
      }
      assert.equal(state.dead, false, `walking toward ${x} must survive`);
      assert.ok(state.won || state.player.x >= x, `route must reach x=${x}; stopped at ${state.player.x.toFixed(1)}`);
    },
    crossGap(hazard, anchor) {
      const left = hazard.x - hazard.w / 2, right = hazard.x + hazard.w / 2;
      this.walkTo(left - 70);
      assert.equal(world.setGrapple(anchor.x, anchor.y), true, `${anchor.id} must be in reach from its approach`);
      step({ move: 1, jump: true, reel: 1 });
      for (let n = 0; n < 420 && !state.dead; n++) {
        if (state.player.x > anchor.x + 55 && state.player.y < 535) break;
        step({ move: 1, reel: 1 });
      }
      assert.equal(state.dead, false, `swing from ${anchor.id} must survive`);
      world.releaseGrapple();
      this.walkTo(right + 70, 600);
    },
  };
}

for (const id of ['gatehouse', 'pendulums', 'heart']) {
  test(`${id}: an input-only route crosses every gap and reaches the exit`, () => {
    const level = LEVELS.find(level => level.id === id);
    const bot = pilot(level);
    try {
      for (let n = 0; n < 30; n++) bot.step();
      for (let n = 0; n < level.hazards.length; n++) bot.crossGap(level.hazards[n], level.anchors[n]);
      bot.walkTo(level.exit.x + 10, 1500);
      assert.equal(bot.state.won, true);
      assert.equal(bot.state.dead, false);
      assert.ok(bot.state.time < level.parTime);
    } finally { bot.world.destroy(); }
  });
}

test('counterweight: the crate can hold the plate while the player crosses the gate and exits', () => {
  const level = LEVELS.find(level => level.id === 'counterweight');
  const bot = pilot(level);
  try {
    for (let n = 0; n < 30; n++) bot.step();
    for (let n = 0; n < 900 && !bot.state.plates[0].active; n++) bot.step({ move: 1 });
    assert.equal(bot.state.plates[0].active, true, 'a physically pushed crate must reach the plate without catching on its edge');
    for (let n = 0; n < 39; n++) bot.step();
    assert.equal(bot.state.plates[0].active, true, 'the plate remains pressed after the player stops pushing');
    bot.step({ move: 1, jump: true });
    bot.walkTo(1250, 900);
    assert.equal(bot.state.doors[0].open, true, 'the crate keeps the door open while the player leaves it behind');
    bot.crossGap(level.hazards[0], level.anchors[0]);
    bot.walkTo(level.exit.x + 10, 1200);
    assert.equal(bot.state.won, true);
    assert.equal(bot.state.dead, false);
  } finally { bot.world.destroy(); }
});

test('counterweight: the advertised magnetic pulling route also opens the gate and reaches the exit', () => {
  const level = LEVELS.find(level => level.id === 'counterweight');
  const bot = pilot(level);
  const weight = () => bot.state.bodies.find(body => body.id === 'g2-weight');
  try {
    for (let n = 0; n < 30; n++) bot.step();
    for (let n = 0; n < 200 && bot.state.player.x < 650; n++) bot.step({ move: 1 });
    bot.step({ move: 1, jump: true });
    for (let n = 0; n < 100 && !bot.state.player.grounded; n++) bot.step({ move: 1 });
    for (let n = 0; n < 20; n++) bot.step();
    assert.ok(bot.state.player.x > weight().x + 80, 'the player can jump to the far side of the weight');
    assert.equal(bot.world.setGrapple(weight().x, weight().y), true);
    const stablePlacementX = level.plates[0].x - level.plates[0].w * .34;
    for (let n = 0; n < 360 && weight().x < stablePlacementX; n++) bot.step({ move: 1, reel: 1 });
    assert.ok(weight().x >= stablePlacementX, 'walking and winding the cable can pull the crate onto the plate');
    bot.world.releaseGrapple();
    for (let n = 0; n < 30; n++) bot.step();
    for (let n = 0; n < 300 && bot.state.player.x < 1260; n++) bot.step({ move: 1 });
    assert.ok(bot.state.player.x >= 1260);
    assert.equal(bot.state.plates[0].active, true, 'the crate alone keeps the plate down after the player has left');
    assert.equal(bot.state.doors[0].open, true);
    bot.crossGap(level.hazards[0], level.anchors[0]);
    bot.walkTo(level.exit.x + 10, 1200);
    assert.equal(bot.state.won, true);
    assert.equal(bot.state.dead, false);
  } finally { bot.world.destroy(); }
});
