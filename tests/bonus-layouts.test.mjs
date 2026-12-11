import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { BONUS_ROOMS } from '../bonus-rooms.js';

// Start at each authored entrance and use the public movement/interaction API.
// Solving, claiming and returning never set a body, force, time or puzzle state.
function pilot(level) {
  const world = new PhysicsWorld(Matter, level);
  let state = world.getState();
  const events = [];
  const step = (input = {}) => {
    state = world.update(1 / 60, input);
    events.push(...state.events);
    assert.equal(state.dead, false, `${level.id}: optional maintenance must remain survivable`);
    return state;
  };
  return {
    world, level, events,
    get state() { return state; },
    step,
    wait(frames = 30) { for (let n = 0; n < frames; n++) step(); },
    run(frames, input) { for (let n = 0; n < frames; n++) step(input); },
    until(predicate, input = {}, frames = 1200, reason = 'reach the authored mechanism') {
      for (let n = 0; n < frames && !predicate(state); n++) step(typeof input === 'function' ? input(state) : input);
      assert.ok(predicate(state), `${level.id}: ${reason}; player ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)}`);
    },
    moveTo(x, { jump = true, limit = 1200 } = {}) {
      const direction = Math.sign(x - state.player.x);
      let blocked = 0;
      this.until(() => (x - state.player.x) * direction < 6, s => {
        blocked = s.player.grounded && Math.abs(s.player.vx) < 25 ? blocked + 1 : 0;
        const shouldJump = jump && blocked > 10;
        if (shouldJump) blocked = 0;
        return { move: direction, jump: shouldJump };
      }, limit, `walk to ${x}`);
    },
    jumpTo(x) {
      this.wait(8);
      step({ move: Math.sign(x - state.player.x), jump: true });
      for (let n = 0; n < 180; n++) {
        const dx = x - state.player.x, stopping = state.player.vx ** 2 / 1260 + 14;
        let move = Math.abs(dx) < 14 && Math.abs(state.player.vx) < 45 ? 0 : Math.sign(dx);
        if (Math.sign(state.player.vx) === Math.sign(dx) && Math.abs(dx) < stopping) move = -Math.sign(state.player.vx);
        step({ move });
        if (n > 8 && state.player.grounded) break;
      }
      assert.ok(state.player.grounded, `${level.id}: the jump must land`);
    },
    interact(id) {
      const target = level.levers.find(item => item.id === id);
      assert.ok(target);
      assert.equal(world.interactNear(), true, `${id}: use F beside the visible device`);
      step();
    },
    claimAndReturn() {
      const pickup = level.rewardPickups[0];
      this.moveTo(pickup.x - 8);
      this.wait(12);
      assert.equal(state.rewardPickups[0].collected, true, 'the solved cabinet contains a real collectible');
      assert.equal(state.combat.inventory[pickup.kind === 'repair' ? 'repairKits' : 'capacitors'], 1, 'one authored reward enters the shared inventory');
      assert.equal(state.combat.hp, 5, 'a repair kit is stored rather than automatically consumed');
      const portal = level.portals[0];
      this.moveTo(portal.branch.landingX);
      this.wait(18);
      assert.equal(state.portals[0].inRange, false, 'returning from the puzzle first reaches the side of the solid pipe');
      this.jumpTo(portal.x);
      this.moveTo(portal.x, { jump: false });
      this.wait(20);
      assert.ok(state.portals[0].inRange, 'one ordinary jump lands over the return pipe mouth after claiming');
      assert.equal(world.interactNear(), true);
      state = world.getState();
      assert.ok(state.events.some(event => event.type === 'portal' && event.return), 'F at the entrance requests the preserved parent world');
      assert.equal(state.won, false, 'a side room never completes or skips a chapter');
    },
  };
}

const routes = {
  'service-weight'(bot) {
    bot.until(state => state.plates[0].active, { move: 1 }, 600, 'leave the cargo on the scale');
    bot.wait(20);
    bot.jumpTo(830);
  },
  'service-sequence'(bot) {
    const sequence = bot.level.sequenceLocks[0];
    for (let n = 0; n < sequence.levers.length; n++) {
      const id = sequence.levers[n], lever = bot.level.levers.find(item => item.id === id);
      bot.moveTo(lever.x - 8);
      bot.wait(18);
      bot.interact(id);
      assert.equal(bot.state.sequenceLocks[0].progress, n + 1, 'the engraved order advances once per F press');
    }
  },
  'service-belt'(bot) {
    bot.moveTo(300);
    bot.wait(18);
    bot.interact('sb-direction');
    bot.until(state => state.plates[0].active, { move: 1 }, 900, 'reverse the belt and deliver its real cargo');
    bot.wait(20);
    bot.jumpTo(1160);
  },
  'service-hoist'(bot) {
    bot.until(state => state.bodies.find(body => body.id === 'sh-cargo').x >= 654, { move: 1 }, 900, 'load the right half of the stopped freight lift');
    bot.wait(20);
    bot.interact('sh-motor');
    bot.until(state => state.lifts[0].progress >= .999, {}, 900, 'ride the lift with its physical cargo');
    assert.ok(bot.state.bodies.find(body => body.id === 'sh-cargo').y < 420);
    bot.until(state => state.plates[0].active, { move: 1 }, 900, 'push the elevated cargo onto its own scale');
    bot.wait(20);
    bot.jumpTo(1180);
  },
  'service-dual-load'(bot) {
    bot.until(state => state.plates[0].active, { move: 1 }, 600, 'leave the first weight on its own circuit');
    bot.wait(20);
    assert.equal(bot.state.rewardPickups[0].available, false, 'one scale alone cannot unlock the two-circuit cabinet');
    bot.jumpTo(735);
    bot.until(state => state.plates[1].active, { move: 1 }, 600, 'leave the second weight on the other circuit');
    bot.wait(20);
    assert.ok(bot.state.plates.every(plate => plate.active));
    bot.jumpTo(1200);
  },
  'service-balance'(bot) {
    bot.moveTo(590);
    bot.step({ move: 1, jump: true }); bot.run(28, { move: 1 }); bot.wait(45);
    bot.moveTo(755); bot.wait(25);
    bot.step({ move: 1, jump: true }); bot.run(48, { move: 1 }); bot.wait(30);
    bot.until(state => state.bodies.find(body => body.id === 'sx-counterweight').x < 750, { move: -1 }, 600, 'shift the six-unit counterweight across the hinge');
    bot.wait(30);
    assert.ok(bot.state.plates[0].active, 'the weighted end must physically press the contact');
    bot.run(25, { move: 1 }); bot.step({ move: 1, jump: true }); bot.run(45, { move: 1 });
  },
};

test('six optional pipes lead to distinct real puzzle annexes without adding required cores', () => {
  assert.equal(Object.keys(BONUS_ROOMS).length, 6);
  const entrances = LEVELS.flatMap(level => level.portals || []);
  assert.equal(entrances.length, 6);
  assert.equal(LEVELS.reduce((n, level) => n + level.collectibles.length, 0), 48);
  assert.equal(LEVELS.filter(level => !level.boss).reduce((n, level) => n + level.checkpoints.length, 0), 20);
  for (const entrance of entrances) {
    const room = BONUS_ROOMS[entrance.roomId];
    const main = LEVELS.find(level => level.portals?.some(portal => portal.id === entrance.id));
    const support = main.solids.find(solid => solid.id === entrance.supportId);
    assert.ok(room, `${entrance.id}: authored destination exists`);
    assert.ok(support, `${entrance.id}: the pipe is mounted on a real collision surface`);
    assert.equal(support.y - support.h / 2, entrance.branch.floorY);
    assert.equal(entrance.kind, 'pipe');
    assert.equal(entrance.pipe.baseY, entrance.branch.floorY);
    assert.equal(entrance.pipe.rimY + entrance.pipe.height, entrance.pipe.baseY);
    assert.ok(Math.abs(entrance.x - support.x) + entrance.pipe.width / 2 <= support.w / 2, 'the whole pipe has real support');
    assert.ok(Math.abs(entrance.branch.landingX - support.x) + 18 <= support.w / 2, 'the deck has a clear body-width landing beside the pipe');
    assert.ok(Math.abs(entrance.branch.landingX - entrance.x) >= entrance.pipe.width / 2 + 18, 'the first landing is outside the pipe wall');
    assert.ok(entrance.branch.approachFloorY - entrance.branch.floorY <= 90, 'the first climb fits the normal jump');
    assert.ok(entrance.branch.approachX < entrance.branch.fromX && entrance.branch.landingX < entrance.x, 'all main-room approaches and first landings are left of the pipe');
    assert.ok(entrance.branch.approachFloorY - (support.y + support.h / 2) >= 50, 'the repairer can continue along the main floor beneath the optional pipe deck');
    assert.ok([...main.doors, ...main.lifts].some(device => device.id === entrance.connectedMachineId), 'the branch serves an actual nearby machine');
    assert.equal(room.connection.levelId, main.id);
    assert.equal(room.connection.portalId, entrance.id);
    assert.equal(room.portals[0].branch.fixture, entrance.branch.fixture, 'both sides use the same service installation');
    assert.ok(room.solids.some(solid => solid.id === room.portals[0].supportId));
    assert.equal(room.sideRoom, true);
    assert.equal(room.exit, undefined);
    assert.equal(room.collectibles.length, 0);
    assert.ok(room.portals[0].return);
    assert.equal(room.rewardPickups.length, 1);
    assert.ok(Object.keys(room.rewardPickups[0].requires).length, 'the cabinet is gated by a real mechanism');
  }
});

test('every manually controlled authored lift has its switch attached inside the moving deck', () => {
  for (const level of [...LEVELS, ...Object.values(BONUS_ROOMS)]) {
    for (const lift of (level.lifts || []).filter(item => item.leverId)) {
      const control = level.levers.find(item => item.id === lift.leverId);
      assert.equal(control?.parentLiftId, lift.id, `${lift.id}: the platform carries its own F control`);
      assert.ok(Math.abs(control.localOffset.x) <= lift.w / 2 - 15, `${lift.id}: the control has physical deck support`);
      assert.equal(control.localOffset.y, -lift.h / 2 - 40);
    }
  }
});

for (const room of Object.values(BONUS_ROOMS)) {
  test(`${room.id}: ordinary input solves, collects once, and returns through the entrance`, () => {
    const bot = pilot(room);
    try {
      bot.wait(30);
      assert.equal(bot.state.rewardPickups[0].available, false);
      assert.equal(bot.state.rewardPickups[0].collected, false);
      routes[room.id](bot);
      assert.equal(bot.state.rewardPickups[0].available, true, 'the actual solved mechanism unlocks the cabinet');
      bot.claimAndReturn();
      assert.equal(bot.events.filter(event => event.type === 'reward').length, 1);
    } finally { bot.world.destroy(); }
  });
}
