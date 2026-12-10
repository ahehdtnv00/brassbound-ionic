import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld, PHYSICS } from '../game-physics.js';
import { LEVELS } from '../levels.js';

// Every route starts at the real spawn. It uses only walking, jumping,
// grappling/reeling, wrench attacks and the same nearby-lever action as F. No teleports, body
// forces, altered map data or pre-completed puzzle state are used.
function pilot(level, runState) {
  const world = new PhysicsWorld(Matter, level, { runState });
  let state = world.getState(), blockedFrames = 0;
  const visited = { checkpoints: new Set(), levers: new Set(), conveyors: new Set(), fragiles: new Set(), lifts: new Set(), steam: new Set(), enemies: new Set(), parries: new Set(), cargoStrikes: new Set(), portals: new Set(), hits: [] };
  const step = (input = {}) => {
    const p = state.player;
    const nearby = state.enemies?.some(enemy => !enemy.defeated && Math.abs(enemy.x - p.x) < 125 && Math.abs(enemy.y - p.y) < 75);
    const incoming = state.combat?.projectiles.some(shot => shot.team === 'enemy' && Math.abs(shot.x - p.x) < 95 && Math.abs(shot.y - p.y) < 60);
    state = world.update(1 / 60, { attack: !!(nearby || incoming), ...input });
    for (const event of state.events) {
      if (event.type === 'checkpoint') visited.checkpoints.add(event.id);
      if (event.type === 'lever' && event.active) visited.levers.add(event.id);
      if (event.type === 'crack') visited.fragiles.add(event.id);
      if (event.type === 'enemyDefeated') visited.enemies.add(event.id);
      if (event.type === 'parry') visited.parries.add(event.id);
      if (event.type === 'cargoStrike') visited.cargoStrikes.add(event.id);
      if (event.type === 'playerHit') visited.hits.push({ source: event.source, time: state.time, x: state.player.x, y: state.player.y });
    }
    for (const item of state.conveyors) if (Math.abs(state.player.y + 25 - (item.y - item.h / 2)) < 12 && Math.abs(state.player.x - item.x) < item.w / 2) visited.conveyors.add(item.id);
    for (const item of state.lifts) if (item.active && Math.abs(state.player.y + 25 - (item.y - item.h / 2)) < 14 && Math.abs(state.player.x - item.x) < item.w / 2) visited.lifts.add(item.id);
    for (const item of state.steamJets) if (item.active && Math.abs(state.player.x - item.x) < item.w / 2 + 14 && Math.abs(state.player.y - item.y) < item.h / 2 + 22) visited.steam.add(item.id);
    for (const item of state.portals || []) if (item.inRange) visited.portals.add(item.id);
    return state;
  };
  return {
    level, world, visited,
    get state() { return state; },
    step,
    wait(frames = 30) { for (let n = 0; n < frames && !state.dead && !state.won; n++) step(); },
    resetCheckpoint() { state = world.reset({ checkpoint: true }); return state; },
    fight(id, { limit = 1800 } = {}) {
      for (let frame = 0; frame < limit && !state.dead; frame++) {
        const enemy = state.enemies.find(item => item.id === id);
        assert.ok(enemy, `${id}: use an authored defence machine`);
        if (enemy.defeated) return;
        const dx = enemy.x - state.player.x;
        const incoming = state.combat.projectiles.filter(shot => shot.team === 'enemy').sort((a, b) => Math.abs(a.x - state.player.x) - Math.abs(b.x - state.player.x))[0];
        const reach = enemy.kind === 'turret' && Math.abs(enemy.y - state.player.y) > 55 ? 40 : enemy.miniboss ? 150 : 90;
        let move = Math.abs(dx) > reach ? Math.sign(dx) : 0;
        let jump = false;
        const diving = enemy.warning && ['charge', 'dive'].includes(enemy.warning.kind);
        if (diving && enemy.warning.progress > .55 && state.player.grounded && Math.abs(dx) < 240) {
          jump = true; move = Math.sign(dx);
        }
        if (enemy.vulnerable && Math.abs(enemy.y - state.player.y) < 100 && Math.abs(dx) > 95) move = Math.sign(dx);
        if (incoming && Math.abs(incoming.x - state.player.x) < 120 && Math.abs(incoming.y - state.player.y) < 75) move = Math.sign(incoming.x - state.player.x) * .01;
        step({ move, jump });
      }
      assert.equal(state.dead, false, `${id}: a real-input fight must survive`);
      assert.equal(state.enemies.find(item => item.id === id)?.defeated, true, `${id}: finish the defence encounter`);
    },
    moveTo(x, { limit = 1800, autoJump = true } = {}) {
      const direction = Math.sign(x - state.player.x);
      for (let n = 0; n < limit && !state.dead && !state.won && (x - state.player.x) * direction > 6; n++) {
        blockedFrames = Math.abs(state.player.vx) < 25 && state.player.grounded ? blockedFrames + 1 : 0;
        const jump = autoJump && blockedFrames > 9;
        if (jump) blockedFrames = 0;
        step({ move: direction, jump });
      }
      assert.equal(state.dead, false, `${level.id}: moving to ${x} must survive`);
      assert.ok((x - state.player.x) * direction <= 6 || state.won, `${level.id}: move to ${x} stopped at ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)}`);
    },
    jumpTo(x, { brake = true, precise = false } = {}) {
      if (brake) this.wait(8);
      const direction = Math.sign(x - state.player.x);
      step({ move: direction, jump: true });
      for (let n = 0; n < 180 && !state.dead; n++) {
        const dx = x - state.player.x;
        let move = Math.abs(dx) > 28 ? Math.sign(dx) : Math.abs(state.player.vx) > 45 ? -Math.sign(state.player.vx) : 0;
        if (precise) {
          const stopping = state.player.vx ** 2 / 1260 + 14;
          move = Math.abs(dx) < 14 && Math.abs(state.player.vx) < 45 ? 0 : Math.sign(dx);
          if (Math.sign(state.player.vx) === Math.sign(dx) && Math.abs(dx) < stopping) move = -Math.sign(state.player.vx);
        }
        step({ move });
        if (n > 8 && state.player.grounded) break;
      }
      assert.equal(state.dead, false, `${level.id}: jump toward ${x} must survive (${state.player.x.toFixed(1)},${state.player.y.toFixed(1)})`);
      assert.ok(state.player.grounded, `${level.id}: jump to ${x} must land`);
    },
    walkTo(x, { limit = 1800, autoJump = true } = {}) {
      for (let n = 0; n < limit && !state.dead && !state.won && state.player.x < x; n++) {
        blockedFrames = Math.abs(state.player.vx) < 25 && state.player.grounded ? blockedFrames + 1 : 0;
        const jump = autoJump && blockedFrames > 9;
        if (jump) blockedFrames = 0;
        step({ move: 1, jump });
      }
      assert.equal(state.dead, false, `${level.id}: walking toward ${x} must survive (at ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)})`);
      assert.ok(state.won || state.player.x >= x, `${level.id}: reach x=${x}, stopped at ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)}`);
    },
    crossGap(hazardId, anchorId, { settle = false } = {}) {
      const hazard = level.hazards.find(item => item.id === hazardId), anchor = level.anchors.find(item => item.id === anchorId);
      assert.ok(hazard && anchor, 'the route uses an authored gap and anchor');
      const left = hazard.x - hazard.w / 2, right = hazard.x + hazard.w / 2;
      this.walkTo(left - 65);
      this.wait(8);
      step({ move: 1, jump: true, reel: 1 });
      for (let n = 0; n < 35 && !state.dead && !world.rope; n++) {
        if (Math.hypot(state.player.x - anchor.x, state.player.y - anchor.y) < PHYSICS.grappleRange - 2) world.setGrapple(anchor.x, anchor.y);
        step({ move: 1, reel: 1 });
      }
      assert.ok(world.rope, `${anchor.id}: approach by jumping before attaching the shorter cable`);
      for (let n = 0; n < 420 && !state.dead; n++) {
        if (state.player.x > anchor.x + 55 && state.player.y < 535) break;
        step({ move: 1, reel: 1 });
      }
      assert.equal(state.dead, false, `swing from ${anchor.id} must survive`);
      world.releaseGrapple();
      if (settle) {
        // Brake while still in the air so a fast swing does not carry the
        // player straight over a short landing and into the following gap.
        for (let n = 0; n < 180 && !state.dead && !state.player.grounded; n++) {
          const dx = right + 90 - state.player.x;
          const stopping = state.player.vx ** 2 / 1260 + 14;
          let move = Math.sign(dx);
          if (Math.sign(state.player.vx) === Math.sign(dx) && Math.abs(dx) < stopping) move = -Math.sign(state.player.vx);
          step({ move });
        }
        assert.ok(state.player.grounded, `${anchor.id}: brake and land before the next jump`);
        this.wait(12);
      }
      this.walkTo(right + 65, { limit: 600 });
    },
    toggle(id) {
      const target = level.levers.find(item => item.id === id);
      assert.ok(target);
      assert.equal(world.interactNear(), true, `${id} must be reachable from ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)}`);
      step();
      assert.equal(state.levers.find(item => item.id === id).active, true, `${id} must switch on`);
    },
    gate(id) {
      const target = level.levers.find(item => item.id === id);
      this.walkTo(target.x - 12);
      this.wait(18);
      this.toggle(id);
      this.wait(40);
    },
    sequence(id) {
      const lock = level.sequenceLocks.find(item => item.id === id);
      for (let n = 0; n < lock.levers.length; n++) {
        const target = level.levers.find(item => item.id === lock.levers[n]);
        this.moveTo(target.x - 10);
        this.wait(18);
        assert.equal(world.interactNear(), true);
        step();
        const current = state.sequenceLocks.find(item => item.id === id);
        assert.equal(current.progress, n + 1, `follow the visible order at ${lock.levers[n]}`);
      }
      assert.equal(state.sequenceLocks.find(item => item.id === id).complete, true);
      this.wait(40);
    },
    rideLift(id, arrivalX) {
      const definition = level.lifts.find(item => item.id === id);
      this.walkTo(definition.x - 140);
      this.walkTo(definition.x - 15, { autoJump: false });
      this.wait(22);
      assert.ok(state.player.grounded, `${id}: physically board before starting the ride`);
      if (definition.leverId) this.toggle(definition.leverId);
      let reached = false;
      for (let n = 0; n < 900 && !state.dead; n++) {
        const platform = state.lifts.find(item => item.id === id);
        if (platform.progress > .985) { reached = true; break; }
        step();
      }
      assert.equal(reached, true, `${id}: the motor must reach the other landing`);
      assert.ok(visited.lifts.has(id), `${id}: player must physically ride the moving platform`);
      this.walkTo(arrivalX);
    },
    finish() {
      this.walkTo(level.exit.x + 10);
      for (let n = 0; n < 180 && !state.won && !state.dead; n++) {
        const dx = level.exit.x - state.player.x, stopping = state.player.vx ** 2 / 1260 + 14;
        let move = Math.abs(dx) < 12 && Math.abs(state.player.vx) < 35 ? 0 : Math.sign(dx);
        if (Math.sign(state.player.vx) === Math.sign(dx) && Math.abs(dx) < stopping) move = -Math.sign(state.player.vx);
        step({ move });
      }
      assert.equal(state.won, true, `${level.id}: exit must complete the room at ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)}`);
      assert.equal(state.dead, false);
      assert.ok(state.time < level.parTime, `${level.id}: route takes ${state.time.toFixed(1)} seconds`);
      assert.equal(visited.checkpoints.size, level.checkpoints.length, `${level.id}: the route must reach every deliberately spaced checkpoint`);
      for (const portal of level.portals || []) assert.ok(visited.portals.has(portal.id), `${portal.id}: the optional pipe is within interaction reach from the main route`);
      assert.equal(state.sideRoom, false, 'the main route can finish without entering a bonus room');
    },
  };
}

function counterweightStart(bot) {
  bot.fight('g2-weight-keeper');
  assert.ok(bot.state.bodies.some(body => body.id === 'g2-weight-b'), 'the disabled keeper releases a real six-unit weight');
  for (let n = 0; n < 1500 && !bot.state.plates[0].active; n++) bot.step({ move: 1 });
  assert.equal(bot.state.plates[0].active, true, 'push both six-unit crates onto the ten-unit plate');
  for (let n = 0; n < 10; n++) bot.step({ move: 1 });
  bot.wait(40);
  assert.ok(bot.state.plates[0].weight >= 10);
  bot.step({ move: 1, jump: true });
  bot.walkTo(1260);
  assert.equal(bot.state.plates[0].active, true, 'both crates keep the plate pressed after the player leaves');
  assert.equal(bot.state.doors[0].open, true);
}

function heartPuzzle(bot) {
  bot.fight('g4-first-turret');
  bot.crossGap('g4-pit-a', 'g4-anchor-a');
  bot.fight('g4-high-drone');
  bot.crossGap('g4-pit-b', 'g4-anchor-b');
  bot.rideLift('g4-heart-lift', 2680);
  for (let n = 0; n < 900 && !bot.state.plates[0].active; n++) bot.step({ move: 1 });
  assert.equal(bot.state.plates[0].active, true, 'leave the first crate on its own plate');
  bot.wait(35);
  assert.equal(bot.state.doors[0].open, false, 'one plate cannot open the combined lock');
  bot.jumpTo(2860);
  for (let n = 0; n < 900 && !bot.state.plates[1].active; n++) bot.step({ move: 1 });
  bot.wait(40);
  assert.equal(bot.state.plates[0].active, true, 'the first weight must stay in place');
  assert.equal(bot.state.plates[1].active, true, 'the second weight reaches its separate plate');
  assert.equal(bot.state.doors[0].open, true, 'both weights and lift power open the gate together');
  bot.jumpTo(3130);
  bot.walkTo(3420);
  bot.step({ move: 1, dashPressed: true });
  for (let n = 0; n < 18; n++) bot.step({ move: 1 });
  bot.walkTo(4170);
}

const routes = {
  gatehouse(bot) {
    bot.fight('g1-watchman');
    bot.crossGap('g1-pit-a', 'g1-anchor-a');
    bot.fight('g1-training-turret');
    bot.gate('g1-gate-lever');
    bot.walkTo(2780);
    bot.crossGap('g1-pit-b', 'g1-anchor-b');
    assert.ok(bot.visited.conveyors.has('g1-training-belt'));
    assert.ok(bot.visited.fragiles.size >= 2, 'walk on the first safe crumbling bridge');
  },
  counterweight(bot) {
    counterweightStart(bot);
    bot.crossGap('g2-pit-a', 'g2-anchor-a');
    bot.fight('g2-return-turret');
    bot.rideLift('g2-workshop-lift', 2900);
    bot.walkTo(3980);
    bot.crossGap('g2-pit-b', 'g2-anchor-b');
    assert.ok(bot.visited.conveyors.has('g2-return-belt'));
    assert.ok(bot.visited.fragiles.size >= 2);
  },
  pendulums(bot) {
    bot.fight('g3-first-drone');
    bot.walkTo(470);
    bot.jumpTo(665);
    bot.jumpTo(930);
    bot.walkTo(1030);
    bot.jumpTo(1260);
    bot.walkTo(1400);
    bot.jumpTo(1600, { brake: false });
    bot.walkTo(1740);
    bot.jumpTo(1960);
    bot.jumpTo(2190);
    bot.fight('g3-ferry-drone');
    bot.rideLift('g3-ferry', 3240);
    bot.gate('g3-gate-lever');
    bot.fight('g3-bridge-turret');
    bot.walkTo(4260);
    bot.crossGap('g3-pit-d', 'g3-anchor-d');
    assert.ok(bot.visited.fragiles.size >= 2);
  },
  freight(bot) {
    bot.fight('fr-entry-walker');
    bot.gate('fr-direction-lever');
    for (let n = 0; n < 1200 && !bot.state.plates[0].active; n++) bot.step();
    assert.equal(bot.state.plates[0].active, true, 'the reversed conveyor delivers its real cargo onto the scale');
    bot.wait(40);
    assert.equal(bot.state.doors[0].open, true);
    bot.crossGap('fr-pit-a', 'fr-anchor-a');
    assert.equal(bot.state.lifts[0].active, false, 'the supervisor still interrupts the lift circuit');
    bot.fight('fr-warden');
    assert.ok(bot.world.enemies.isGroupDefeated('fr-control-network'));
    bot.wait(60);
    assert.equal(bot.state.lifts[0].active, true, 'defeating the supervisor directly restores the marked motor circuit');
    assert.equal(bot.state.lifts[0].awaitingPassenger, true, 'the powered lift stays at the dock until the repairer boards');
    assert.equal(bot.state.lifts[0].progress, 0);
    assert.equal(bot.level.levers.some(lever => lever.id === 'fr-lift-lever'), false, 'no misleading second power switch remains');
    bot.rideLift('fr-cargo-lift', 2570);
    assert.equal(bot.state.lifts[0].awaitingPassenger, false, 'actual passenger contact starts the automatic ride');
    bot.gate('fr-gate-lever');
    bot.walkTo(3450);
    bot.fight('fr-belt-turret');
    bot.walkTo(4540);
    bot.crossGap('fr-pit-b', 'fr-anchor-b');
    assert.equal(bot.visited.conveyors.size, 2, 'cross both directions of conveyor');
    assert.ok(bot.visited.fragiles.size >= 2);
  },
  foundry(bot) {
    bot.fight('fo-loading-walker');
    const cargo = () => bot.state.bodies.find(body => body.id === 'fo-casting');
    for (let n = 0; n < 1500 && cargo().x < 1040; n++) bot.step({ move: 1 });
    assert.ok(cargo().x >= 1040 && cargo().x < 1050, 'load the real casting on the right half of the elevator');
    bot.wait(20);
    bot.toggle('fo-cargo-lever');
    for (let n = 0; n < 1200 && bot.state.lifts[0].progress < .999; n++) bot.step();
    assert.ok(bot.state.lifts[0].progress >= .999);
    assert.ok(cargo().y < 400, 'the platform must lift the actual cargo to the upper workshop');
    for (let n = 0; n < 1200 && !bot.state.plates[0].active; n++) bot.step({ move: 1 });
    bot.wait(40);
    assert.equal(bot.state.plates[0].active, true, 'push the transported casting onto the upper scale');
    assert.equal(bot.state.doors[0].open, true);
    bot.step({ move: 1, jump: true });
    bot.fight('fo-heat-turret');
    bot.walkTo(2340);
    for (let n = 0; n < 900; n++) {
      if (bot.state.steamJets.slice(0, 2).every(jet => !jet.active && jet.remaining > 1.45)) break;
      bot.step();
    }
    bot.walkTo(2860, { autoJump: false });
    bot.crossGap('fo-cross-pit', 'fo-cross-anchor');
    bot.rideLift('fo-cooling-lift', 4180);
    bot.fight('fo-cooling-drone');
    assert.ok(bot.visited.lifts.has('fo-cargo-lift'));
    assert.ok(bot.visited.fragiles.size >= 3);
  },
  boiler(bot) {
    bot.fight('bo-warmup-walker');
    bot.walkTo(540, { autoJump: false });
    bot.wait(250); // Watch a full safe steam pulse, then continue normally.
    bot.crossGap('bo-pit-a', 'bo-anchor-a');
    bot.walkTo(2420);
    bot.fight('bo-valve-turret');
    bot.sequence('bo-valve-lock');
    bot.rideLift('bo-pressure-lift', 3910);
    bot.fight('bo-upper-drone');
    bot.walkTo(4560);
    bot.crossGap('bo-pit-b', 'bo-anchor-b');
    assert.ok(bot.visited.steam.has('bo-training-steam'), 'the safe introduction must physically expose the player to steam');
    assert.ok(bot.visited.fragiles.size >= 3, 'cross the unsupported crumbling bridge');
    assert.ok(bot.visited.conveyors.has('bo-cooling-belt'));
  },
  observatory(bot) {
    bot.fight('ob-entry-turret');
    const weight = () => bot.state.bodies.find(body => body.id === 'ob-balance-weight');
    const cargo = () => bot.state.bodies.find(body => body.id === 'ob-ferry-cargo');
    const run = (frames, input) => { for (let n = 0; n < frames; n++) bot.step(input); };
    bot.wait(30);
    bot.walkTo(590);
    bot.step({ move: 1, jump: true }); run(28, { move: 1 }); bot.wait(45);
    bot.moveTo(755); bot.wait(25);
    bot.step({ move: 1, jump: true }); run(48, { move: 1 }); bot.wait(30);
    for (let n = 0; n < 1800 && weight().x > 750; n++) bot.step({ move: -1 });
    bot.wait(30);
    assert.ok(weight().x < 750, 'move the six-unit weight to the left side of the sprung beam');
    assert.equal(bot.state.plates[0].active, true);
    run(25, { move: 1 }); bot.step({ move: 1, jump: true }); run(45, { move: 1 });
    bot.walkTo(1660);
    assert.equal(bot.state.doors[0].open, true, 'the left-behind weight keeps the first gate open');
    bot.walkTo(1940);
    bot.jumpTo(2095, { precise: true }); bot.wait(25);
    bot.toggle('ob-ferry-lever');
    for (let n = 0; n < 1200 && bot.state.lifts[0].progress < .999; n++) bot.step();
    assert.ok(bot.state.lifts[0].progress >= .999, 'ride the cargo ferry to the opposite station');
    assert.ok(cargo().x > 2400 && cargo().y < 625, 'the ferry carries the real cargo across the pit');
    assert.equal(bot.world.setGrapple(cargo().x, cargo().y), true);
    for (let n = 0; n < 900 && cargo().x < 2560 && !bot.state.dead; n++) bot.step({ move: 1, reel: 1 });
    bot.world.releaseGrapple();
    assert.ok(cargo().x >= 2560, 'pull the transported cargo onto the unloading belt');
    bot.fight('ob-observer');
    bot.walkTo(3070);
    for (let n = 0; n < 900 && !bot.state.plates[1].active; n++) bot.step();
    bot.wait(40);
    assert.equal(bot.state.plates[1].active, true);
    assert.equal(bot.state.doors[1].open, true, 'the delivered cargo opens the second distinct gate');
    bot.walkTo(3800);
    bot.fight('ob-return-walker');
    bot.walkTo(3980);
    bot.crossGap('ob-pit-a', 'ob-anchor-a');
    bot.crossGap('ob-pit-b', 'ob-anchor-b');
    assert.ok(bot.visited.fragiles.size >= 3);
  },
  heart(bot) {
    heartPuzzle(bot);
    bot.fight('g4-last-turret');
    bot.crossGap('g4-pit-c', 'g4-anchor-c', { settle: true });
    bot.crossGap('g4-pit-d', 'g4-anchor-d');
    assert.ok(bot.visited.fragiles.size >= 3);
    assert.ok(bot.visited.conveyors.has('g4-heart-belt'));
  },
};

test('eight exploration rooms retain 48 optional cores and twenty deliberately spaced checkpoints', () => {
  assert.deepEqual(LEVELS.map(level => level.id), ['gatehouse', 'counterweight', 'pendulums', 'freight', 'foundry', 'boiler', 'observatory', 'heart', 'engine']);
  const exploration = LEVELS.filter(level => !level.boss), arena = LEVELS.at(-1);
  assert.equal(exploration.reduce((sum, level) => sum + level.width, 0), 39200);
  assert.equal(LEVELS.reduce((sum, level) => sum + level.width, 0), 41000);
  assert.equal(LEVELS.reduce((sum, level) => sum + level.collectibles.length, 0), 48);
  assert.equal(exploration.reduce((sum, level) => sum + level.checkpoints.length, 0), 20);
  for (const level of exploration) {
    assert.equal(level.collectibles.length, 6);
    assert.equal(level.sections.length, 3);
    assert.equal(level.sections[0].from, 0);
    assert.equal(level.sections.at(-1).to, level.width);
    assert.equal(level.exit.requires, undefined);
    assert.ok(level.checkpoints.length >= 2 && level.checkpoints.length <= 4);
    assert.ok(level.difficulty);
    assert.ok(level.lifts.every(lift => lift.magnetic === false));
  }
  assert.equal(arena.id, 'engine');
  assert.equal(arena.collectibles.length, 0);
  assert.equal(arena.music, 'boss');
  assert.equal(arena.boss.shellMaxHp, 6);
  assert.equal(arena.boss.heartMaxHp, 8);
  assert.equal(arena.playerMaxHp, 5);
  assert.ok(arena.checkpoints.length >= 1);
});

for (const level of LEVELS.filter(level => !level.boss)) {
  test(`${level.id}: input-only route uses the authored machinery and reaches the exit`, () => {
    const bot = pilot(level);
    try { bot.wait(30); routes[level.id](bot); bot.finish(); if (process.env.ROUTE_HP_REPORT) console.log(`${level.id}: remaining HP ${bot.state.combat.hp}, duration ${bot.state.time.toFixed(2)}s, hits ${JSON.stringify(bot.visited.hits)}`); }
    finally { bot.world.destroy(); }
  });
}

test('all eight exploration chapters form a continuous campaign without mandatory bonus rewards or free checkpoint healing', () => {
  let runState;
  const health = [];
  for (const level of LEVELS.filter(level => !level.boss)) {
    const bot = pilot(level, runState);
    try {
      const initialHp = bot.state.combat.hp;
      bot.wait(30); routes[level.id](bot); bot.finish();
      runState = bot.world.exportRunState();
      health.push({ id: level.id, before: initialHp, after: runState.hp });
      assert.equal(runState.repairKits, 0);
      assert.equal(runState.capacitors, 0);
      assert.deepEqual(runState.claimedRewards, []);
    } finally { bot.world.destroy(); }
  }
  assert.ok(runState.hp > 0, `the full optional-room-free campaign must survive: ${JSON.stringify(health)}`);
  if (process.env.ROUTE_HP_REPORT) console.log('Campaign health:', JSON.stringify(health));
});

test('the observatory balance stays unsolved with its centered cargo during thirty seconds of idle play', () => {
  const bot = pilot(LEVELS.find(level => level.id === 'observatory'));
  try {
    bot.wait(1800);
    const weight = bot.state.bodies.find(body => body.id === 'ob-balance-weight');
    const plate = bot.state.plates.find(item => item.id === 'ob-balance-pad');
    assert.equal(bot.state.dead, false);
    assert.ok(Math.abs(weight.x - 870) < 8 && weight.y < 580, 'the centered cargo must remain on the sprung beam until moved');
    assert.ok(plate.weight < plate.minMass, 'an unloaded contact cannot count the whole beam mass');
    assert.equal(plate.active, false);
    assert.equal(bot.state.doors.find(item => item.id === 'ob-balance-gate').open, false, 'the first puzzle cannot solve itself while the player waits at spawn');
  } finally { bot.world.destroy(); }
});

test('walking against the freight belt cannot bypass its direction and cargo interlock', () => {
  const bot = pilot(LEVELS.find(level => level.id === 'freight'));
  try {
    for (let frame = 0; frame < 1800; frame++) bot.step({ move: 1 });
    assert.equal(bot.state.dead, false);
    assert.equal(bot.state.levers.find(item => item.id === 'fr-direction-lever').active, false);
    assert.equal(bot.state.plates[0].active, false);
    assert.equal(bot.state.doors[0].open, false);
    assert.ok(bot.state.player.x < 1200, 'walking without switching the visible direction lever cannot cross the delivery gate');
  } finally { bot.world.destroy(); }
});

test('the final integrated puzzle checkpoint restores a playable forward route after its crates reset', () => {
  const bot = pilot(LEVELS.find(level => level.id === 'heart'));
  try {
    bot.wait(30);
    heartPuzzle(bot);
    assert.ok(bot.visited.checkpoints.has('g4-check-e'), 'the checkpoint follows the completed two-scale encounter');
    bot.resetCheckpoint();
    assert.ok(bot.state.player.x >= 4100, 'retry starts beyond the solved encounter');
    assert.equal(bot.state.doors[0].open, false, 'the rebuilt weights may close the gate behind the checkpoint');
    bot.fight('g4-last-turret');
    bot.crossGap('g4-pit-c', 'g4-anchor-c', { settle: true });
    bot.crossGap('g4-pit-d', 'g4-anchor-d');
    bot.finish();
  } finally { bot.world.destroy(); }
});

test('authored fragile bridges leave clearance so a broken tile falls between intact neighbours', () => {
  // Every authored bridge uses the same physical clearance, rather than
  // overlapping tile edges that could wedge a released beam in place.
  for (const level of LEVELS) {
    const tiles = [...level.fragiles].sort((a, b) => a.x - b.x);
    for (let n = 1; n < tiles.length; n++) {
      const gap = tiles[n].x - tiles[n].w / 2 - (tiles[n - 1].x + tiles[n - 1].w / 2);
      assert.ok(gap >= 1.99, `${level.id}: neighbouring fragile tiles need physical clearance`);
    }
  }
  // Reach the unsupported boiler bridge through the real first encounter.
  // Stop on its first tile and deliberately let it break under the player.
  const level = LEVELS.find(item => item.id === 'boiler');
  const bot = pilot(level);
  try {
    bot.wait(30);
    bot.crossGap('bo-pit-a', 'bo-anchor-a');
    bot.walkTo(level.fragiles[0].x - 15, { autoJump: false });
    bot.wait(180);
    const first = bot.state.fragiles.find(item => item.id === level.fragiles[0].id);
    const neighbour = bot.state.fragiles.find(item => item.id === level.fragiles[1].id);
    assert.equal(first.broken, true, 'standing on the tile releases it');
    assert.equal(neighbour.broken, false, 'the neighbouring tile remains a static support');
    assert.ok(first.y > level.fragiles[0].y + 100, `the released tile must fall, not wedge at y=${first.y.toFixed(1)}`);
  } finally { bot.world.destroy(); }
});
