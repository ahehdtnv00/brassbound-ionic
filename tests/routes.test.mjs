import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import Matter from 'matter-js';
import { PhysicsWorld, PHYSICS } from '../game-physics.js';
import { LEVELS } from '../levels.js';
import { BONUS_ROOMS } from '../bonus-rooms.js';

// Every route starts at the real spawn. It uses only walking, jumping,
// grappling/reeling, wrench attacks and the same nearby-lever action as F. No teleports, body
// forces, altered map data or pre-completed puzzle state are used.
function pilot(level, runState, { visitService = false, difficulty } = {}) {
  const world = new PhysicsWorld(Matter, level, { runState, difficulty });
  let state = world.getState(), blockedFrames = 0, releaseSceneInput = false;
  const visited = { checkpoints: new Set(), levers: new Set(), conveyors: new Set(), fragiles: new Set(), lifts: new Set(), steam: new Set(), enemies: new Set(), parries: new Set(), cargoStrikes: new Set(), portals: new Set(), serviceApproaches: new Set(), collected: new Map(), hits: [] };
  const step = (input = {}) => {
    // This suite measures physical routes. Skip narrative through the same
    // public action as the UI, then let its release animation advance normally.
    const inScene = !!state.cinematic;
    if (inScene) world.skipCinematic();
    const p = state.player;
    const nearby = state.enemies?.some(enemy => !enemy.defeated && Math.abs(enemy.x - p.x) < 125 && Math.abs(enemy.y - p.y) < 75);
    const incoming = state.combat?.projectiles.some(shot => shot.team === 'enemy' && Math.abs(shot.x - p.x) < 95 && Math.abs(shot.y - p.y) < 60);
    state = world.update(1 / 60, inScene || releaseSceneInput ? {} : { attack: !!(nearby || incoming), ...input });
    releaseSceneInput = inScene;
    for (const event of state.events) {
      if (event.type === 'collect') visited.collected.set(event.id, { time: state.time, x: state.player.x, y: state.player.y, beforeExit: !state.won });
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
    for (const item of state.portals || []) {
      if (item.inRange) visited.portals.add(item.id);
      if (Math.abs(item.x - state.player.x) < 320 && Math.abs(item.y - state.player.y) < 280) visited.serviceApproaches.add(item.id);
    }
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
        step({ move, jump, attackFacing: Math.sign(dx) || state.player.facing });
      }
      assert.equal(state.dead, false, `${id}: a real-input fight must survive`);
      assert.equal(state.enemies.find(item => item.id === id)?.defeated, true, `${id}: finish the defence encounter from ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)} to ${JSON.stringify(state.enemies.find(item => item.id === id))}`);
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
      const hazard = [...level.hazards, ...(level.practiceGaps || [])].find(item => item.id === hazardId), anchor = level.anchors.find(item => item.id === anchorId);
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
      this.moveTo(target.x - 12);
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
    pressure(id) {
      const system = () => state.pressureCircuits.find(item => item.id === id);
      const valve = (leverId, active) => {
        const target = level.levers.find(item => item.id === leverId);
        this.moveTo(target.x - 10); this.wait(12);
        assert.equal(world.interactNear(), true, `${leverId}: use the nearby valve`); step();
        assert.equal(state.levers.find(item => item.id === leverId).active, active);
      };
      assert.equal(system().status, 'high', 'the real starting tank is over the safe range');
      valve(system().exhaustId, true);
      for (let n = 0; n < 180 && system().pressure > 58; n++) step();
      // Close at the current position: no invisible timer or answer sequence.
      assert.equal(world.interactNear(), true); step();
      assert.equal(system().exhaustOpen, false);
      assert.ok(system().pressure >= 52 && system().pressure <= 60);
      const retained = system().pressure;
      this.wait(60);
      assert.ok(Math.abs(system().pressure - retained) < .001, 'the sealed tank gives time to read and walk');
      valve(system().powerId, true);
      for (let n = 0; n < 150 && !system().complete; n++) step();
      assert.equal(system().complete, true, 'safe stored pressure physically powers the gate');
      assert.ok(system().pressure < retained, 'the motor consumes pressure while delivering power');
      this.wait(40);
      assert.equal(state.doors.find(item => item.pressureCircuitId === id).open, true);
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
    serviceBranch() {
      if (!visitService) return;
      const portal = level.portals?.[0];
      assert.ok(portal?.branch && portal.supportId, 'an optional entrance belongs to authored service architecture');
      assert.ok(portal.branch.approachX < portal.branch.landingX && portal.branch.landingX < portal.x, 'the service climb must face the direction of progress');
      assert.ok(state.player.x <= portal.branch.approachX + 20, `${portal.id}: reach the branch from its left approach instead of walking past it and returning (${state.player.x.toFixed(1)} > ${portal.branch.approachX})`);
      this.moveTo(portal.branch.approachX);
      for (let n = 0; n < 120 && !state.player.grounded; n++) step();
      this.moveTo(portal.branch.approachX);
      this.wait(18);
      assert.equal(state.portals[0].inRange, false, 'walking the main corridor does not enter the raised branch');
      this.jumpTo(portal.branch.landingX, { precise: true });
      this.moveTo(portal.branch.landingX, { autoJump: false });
      this.wait(12);
      assert.ok(state.player.grounded && Math.abs(state.player.y + 25 - portal.branch.floorY) < 8, `${portal.id}: the first ordinary jump lands on the clear side of the real service deck: ${state.player.x.toFixed(1)},${state.player.y.toFixed(1)} vs ${portal.branch.floorY}`);
      assert.equal(state.portals[0].inRange, false, 'standing beside the solid pipe does not permit entering through its wall');
      this.jumpTo(portal.x, { precise: true });
      this.moveTo(portal.x, { autoJump: false });
      this.wait(12);
      assert.ok(state.player.grounded && Math.abs(state.player.y + 25 - portal.pipe.rimY) < 8, 'the second ordinary jump lands on the pipe rim');
      assert.equal(state.portals[0].inRange, true, 'the pipe opens only while standing over its mouth');
      const hp = state.combat.hp;
      const entry = step({ pipePressed: true, attack: false });
      assert.ok(entry.events.some(event => event.type === 'portal' && event.roomId === portal.roomId));
      const annex = new PhysicsWorld(Matter, BONUS_ROOMS[portal.roomId], { runState: world.exportRunState() });
      try {
        let roomState = annex.arriveAtPortal(annex.portals[0].id);
        for (let n = 0; n < 30; n++) roomState = annex.update(1 / 60);
        assert.equal(roomState.portals[0].inRange, true, 'the matching return pipe is available without solving the room');
        roomState = annex.update(1 / 60, { interactPressed: true });
        assert.ok(roomState.events.some(event => event.type === 'portal' && event.return));
        // The host keeps the parent world intact, then applies the shared run.
        world.portalPending = false;
        world.applyRunState(annex.exportRunState());
        world.combat.grantInvulnerability(.65);
        state = world.arriveAtPortal(portal.id);
      } finally { annex.destroy(); }
      this.wait(8);
      assert.equal(state.combat.hp, hp, 'entering and returning introduce no contact or fall damage');
      assert.ok(state.player.grounded && Math.abs(state.player.y + 25 - portal.pipe.rimY) < 8, 'returning emerges safely above the same solid pipe');
      this.walkTo(portal.branch.toX + 40);
      for (let n = 0; n < 120 && (!state.player.grounded || Math.abs(state.player.vx) > 35); n++) {
        const dx = portal.branch.toX + 40 - state.player.x, stopping = state.player.vx ** 2 / 1260 + 14;
        let move = Math.abs(dx) > 10 ? Math.sign(dx) : 0;
        if (Math.sign(state.player.vx) === Math.sign(dx) && Math.abs(dx) < stopping) move = -Math.sign(state.player.vx);
        step({ move });
      }
      assert.equal(state.dead, false);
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
      assert.equal(visited.checkpoints.size, level.checkpoints.length, `${level.id}: the route must reach every deliberately spaced checkpoint (visited ${[...visited.checkpoints]})`);
      for (const portal of level.portals || []) {
        assert.ok(visited.serviceApproaches.has(portal.id), `${portal.id}: the main corridor passes within view of its optional service branch`);
        if (visitService) assert.ok(visited.portals.has(portal.id), `${portal.id}: ordinary movement reaches the supported pipe mouth`);
      }
      assert.equal(state.sideRoom, false, 'the main route can finish without entering a bonus room');
    },
  };
}

function counterweightStart(bot) {
  bot.fight('g2-weight-keeper');
  for (let frame = 0; frame < 30 && !bot.state.bodies.some(body => body.id === 'g2-weight-b'); frame++) bot.step();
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

function heartPuzzle(bot, { grappleLastWeight = false } = {}) {
  bot.fight('g4-first-turret');
  bot.crossGap('g4-pit-a', 'g4-anchor-a');
  bot.fight('g4-high-drone');
  bot.crossGap('g4-pit-b', 'g4-anchor-b');
  bot.rideLift('g4-heart-lift', 2680);
  for (let n = 0; n < 900 && !bot.state.plates[0].active; n++) bot.step({ move: 1 });
  assert.equal(bot.state.plates[0].active, true, 'combine both six-unit weights on the ten-unit circuit');
  // Seat both crates fully: the repairer's own transient weight can light the
  // contact while a trailing box is still partly outside the scale.
  for (let n = 0; n < 20; n++) bot.step({ move: 1 });
  assert.ok(bot.state.plates[0].weight >= 10, JSON.stringify({ player: bot.state.player, weights: bot.state.bodies.filter(body => body.id.startsWith('g4-weight')).map(({ id, x, y }) => ({ id, x, y })), plate: bot.state.plates[0] }));
  bot.wait(35);
  assert.equal(bot.state.doors[0].open, false, 'one plate cannot open the combined lock');
  bot.jumpTo(2920);
  if (grappleLastWeight) {
    bot.jumpTo(3070, { precise: true });
    const weight = bot.state.bodies.find(body => body.id === 'g4-weight-c');
    assert.ok(weight.x < bot.state.player.x, 'approach the light weight from its far side using an ordinary jump');
    assert.equal(bot.world.setGrapple(weight.x, weight.y), true);
    // The repairer is temporarily standing on the scale too. Move the actual
    // cargo footprint fully onto it instead of mistaking that combined load
    // for a persistent solution before the cable has ever become taut.
    for (let n = 0; n < 300 && bot.state.bodies.find(body => body.id === 'g4-weight-c').x < 3005; n++) bot.step({ move: 1, reel: 1 });
    assert.ok(bot.state.bodies.find(body => body.id === 'g4-weight-c').x >= 3005);
    bot.world.releaseGrapple();
    bot.wait(120);
  } else {
    for (let n = 0; n < 900 && !bot.state.plates[1].active; n++) bot.step({ move: 1 });
  }
  bot.wait(40);
  assert.equal(bot.state.plates[0].active, true, 'both heavy weights must stay on the first circuit');
  assert.equal(bot.state.plates[1].active, true, 'reserve the four-unit weight for the second circuit');
  assert.equal(bot.state.doors[0].open, true, 'the allocated loads and lift power open the gate together');
  bot.jumpTo(3130);
  bot.walkTo(3420);
  bot.step({ move: 1, dashPressed: true });
  for (let n = 0; n < 18; n++) bot.step({ move: 1 });
  bot.walkTo(4170);
}

const routes = {
  gatehouse(bot) {
    bot.walkTo(275);
    bot.jumpTo(465, { precise: true });
    bot.walkTo(475);
    bot.fight('g1-watchman');
    bot.crossGap('g1-training-gap', 'g1-anchor-a', { settle: true });
    bot.fight('g1-training-turret');
    bot.gate('g1-gate-lever');
    bot.serviceBranch();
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
    bot.serviceBranch();
    // Step down from the optional pipe onto the quiet exit stairs.
    bot.moveTo(3165); bot.wait(40);
    bot.moveTo(3245); bot.wait(30);
    assert.ok(bot.visited.conveyors.has('g2-return-belt'));
    assert.ok(bot.visited.lifts.has('g2-workshop-lift'));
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
    // Land, then visit the lantern deliberately; an earlier aerial encounter
    // can change the pendulum phase and carry the landing past the light.
    bot.moveTo(1660);
    bot.wait(10);
    bot.walkTo(1740);
    bot.jumpTo(1960);
    bot.jumpTo(2190);
    bot.fight('g3-ferry-drone');
    bot.rideLift('g3-ferry', 3185);
    bot.serviceBranch();
    assert.ok(bot.visited.lifts.has('g3-ferry'), 'the ferry is the chapter payoff rather than a second generic bridge');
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
    bot.rideLift('fr-cargo-lift', 2505);
    assert.equal(bot.state.lifts[0].awaitingPassenger, false, 'actual passenger contact starts the automatic ride');
    bot.serviceBranch();
    bot.gate('fr-gate-lever');
    assert.equal(bot.visited.conveyors.size, 1, 'the delivery and guardian remain the two meaningful encounters');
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
    assert.equal(bot.state.plates[0].active, true, 'drop the transported casting into the lower cooling tray');
    assert.ok(cargo().y > 420 && cargo().y < 470, 'the casting descends into its own receiving slot instead of sitting on the player route');
    assert.equal(bot.state.doors[0].open, true);
    bot.step({ move: 1, jump: true });
    bot.serviceBranch();
    bot.fight('fo-heat-turret');
    bot.walkTo(2340);
    for (let n = 0; n < 900; n++) {
      if (bot.state.steamJets.slice(0, 2).every(jet => !jet.active && jet.remaining > 1.45)) break;
      bot.step();
    }
    bot.walkTo(2860, { autoJump: false });
    bot.crossGap('fo-cross-pit', 'fo-cross-anchor');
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
    bot.pressure('bo-pressure');
    bot.moveTo(3340); bot.wait(15); // The lantern is before the forward-only service approach.
    bot.serviceBranch();
    bot.rideLift('bo-pressure-lift', 3910);
    bot.fight('bo-upper-drone');
    bot.walkTo(4560);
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
    bot.walkTo(3330);
    assert.ok(bot.world.enemies.isGroupDefeated('ob-control-network'), 'the guardian is the final encounter before a short safe exit');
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
  assert.equal(exploration.reduce((sum, level) => sum + level.width, 0), 31450);
  assert.equal(LEVELS.reduce((sum, level) => sum + level.width, 0), 33250);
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
    assert.ok(level.pacing?.signature, 'each chapter declares its distinct mechanical payoff');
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

for (const difficulty of ['normal', 'easy']) for (const level of LEVELS.filter(level => !level.boss)) {
  test(`${level.id} / ${difficulty}: input-only route uses the authored machinery and reaches the exit`, () => {
    const bot = pilot(level, undefined, { difficulty });
    try {
      bot.wait(30); routes[level.id](bot); bot.finish();
      const approachRewards = { counterweight: ['g2-core-e', 'g2-core-f'], pendulums: ['g3-core-e'], freight: ['fr-core-e', 'fr-core-f'], foundry: ['fo-core-e', 'fo-core-f'], boiler: ['bo-core-f'], observatory: ['ob-core-d', 'ob-core-e', 'ob-core-f'] };
      if (process.env.ROUTE_LOOT_REPORT) console.log(`${level.id}/${difficulty} collected: ${[...bot.visited.collected.keys()].join(',')}; missed: ${level.collectibles.filter(c => !bot.visited.collected.has(c.id)).map(c => c.id).join(',')}`);
      for (const id of approachRewards[level.id] || []) {
        assert.ok(bot.visited.collected.get(id)?.beforeExit, `${id}: the ordinary forward route collects the approach reward before automatic exit contact`);
      }
      if (process.env.ROUTE_HP_REPORT) console.log(`${level.id}/${difficulty}: remaining HP ${bot.state.combat.hp}, duration ${bot.state.time.toFixed(2)}s, hits ${JSON.stringify(bot.visited.hits)}`);
    }
    finally { bot.world.destroy(); }
  });
}

// These are headless Matter input simulations, not browser playtest runs.
// Difficulty changes warning and recovery timing; the enlarged observer and
// the final cargo allocation and new pressure control must remain traversable.
for (const difficulty of ['easy', 'normal', 'hard']) {
  for (const id of ['freight', 'observatory', 'heart', 'boiler']) {
    test(`${id} / ${difficulty}: simulated inputs complete the guardian, allocation or pressure route`, () => {
      const level = LEVELS.find(item => item.id === id);
      const bot = pilot(level, undefined, { difficulty });
      try {
        bot.wait(30); routes[id](bot);
        if (id === 'heart') {
          bot.wait(180);
          assert.ok(bot.state.plates.every(plate => plate.active), 'the left-behind allocation remains physically loaded after the repairer leaves');
          assert.equal(bot.state.doors[0].open, true);
          assert.equal(bot.world.rope, null, 'the completed route does not rely on a cable keeping a load in place');
        } else if (id === 'boiler') {
          assert.equal(bot.state.pressureCircuits[0].complete, true, 'the actual tank powered the gate before the exit');
          assert.equal(bot.state.doors.find(door => door.pressureCircuitId)?.open, true);
        } else {
          assert.ok(bot.state.enemies.find(enemy => enemy.miniboss)?.defeated, 'the real guardian is disabled rather than bypassed through the exit');
        }
        bot.finish();
        assert.equal(bot.state.difficulty, difficulty);
        assert.equal(bot.state.dead, false);
        if (process.env.ROUTE_HP_REPORT) console.log(`${id}/${difficulty}: simulated ${bot.state.time.toFixed(2)}s, HP ${bot.state.combat.hp}, hits ${JSON.stringify(bot.visited.hits)}`);
      } finally { bot.world.destroy(); }
    });
  }
}

test('the final light weight can be pulled onto its scale and left after releasing the cable', () => {
  const bot = pilot(LEVELS.find(level => level.id === 'heart'));
  try {
    bot.wait(30);
    heartPuzzle(bot, { grappleLastWeight: true });
    assert.equal(bot.world.rope, null);
    assert.ok(bot.state.plates.every(plate => plate.active), JSON.stringify({ plates: bot.state.plates, weights: bot.state.bodies.filter(body => body.id.startsWith('g4-weight')).map(({ id, x, y, angle }) => ({ id, x, y, angle })) }));
    assert.equal(bot.state.doors[0].open, true, 'resting mass rather than an attached cable keeps the combined gate open');
    assert.equal(bot.state.dead, false);
  } finally { bot.world.destroy(); }
});

for (const level of LEVELS.filter(level => level.portals?.length)) {
  test(`${level.id}: ordinary input visits the raised service branch, returns safely and completes the main route`, () => {
    const bot = pilot(level, undefined, { visitService: true });
    try {
      bot.wait(30); routes[level.id](bot); bot.finish();
      for (const id of ({ counterweight: ['g2-core-d'], pendulums: ['g3-core-f'], freight: ['fr-core-c'] }[level.id] || [])) {
        assert.ok(bot.visited.collected.get(id)?.beforeExit, `${id}: the ordinary pipe approach reaches the visible reward above its support`);
      }
    }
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

test('the first movement lesson stops safely at its step before any enemy can touch the repairer', () => {
  const world = new PhysicsWorld(Matter, LEVELS.find(level => level.id === 'gatehouse'));
  try {
    let state;
    for (let n = 0; n < 600; n++) state = world.update(1 / 120, { move: 1 });
    assert.equal(state.combat.hp, 5);
    assert.equal(state.dead, false);
    assert.ok(state.player.x > 300 && state.player.x < 320, 'walking reaches the low practice step without crossing it');
    assert.equal(state.enemies.find(enemy => enemy.id === 'g1-watchman').active, false);
  } finally { world.destroy(); }
});

test('one ordinary jump can teach the first stomp, and a missed first grapple has a walkable recovery', () => {
  const world = new PhysicsWorld(Matter, LEVELS.find(level => level.id === 'gatehouse'));
  try {
    let state = world.getState(), jumped = false;
    const events = [];
    for (let n = 0; n < 360 && !state.enemies.find(enemy => enemy.id === 'g1-watchman').defeated; n++) {
      const jump = !jumped && state.player.x >= 275;
      jumped ||= jump;
      state = world.update(1 / 120, { move: 1, jump });
      events.push(...state.events);
    }
    assert.ok(events.some(event => event.type === 'enemyStomp' && event.id === 'g1-watchman'));
    assert.equal(state.combat.hp, 5);
    // Brake the rebound and deliberately walk into the trench without E.
    for (let n = 0; n < 120; n++) {
      const dx = 560 - state.player.x, stopping = state.player.vx ** 2 / 1260 + 14;
      let move = Math.abs(dx) > 10 ? Math.sign(dx) : 0;
      if (Math.sign(state.player.vx) === Math.sign(dx) && Math.abs(dx) < stopping) move = -Math.sign(state.player.vx);
      state = world.update(1 / 120, { move });
    }
    let touchedCatchFloor = false, recovered = false, blocked = 0;
    for (let n = 0; n < 900; n++) {
      touchedCatchFloor ||= state.player.x > 680 && state.player.x < 800 && state.player.y > 680;
      blocked = state.player.grounded && Math.abs(state.player.vx) < 25 ? blocked + 1 : 0;
      const jump = blocked > 10;
      if (jump) blocked = 0;
      state = world.update(1 / 120, { move: 1, jump });
      if (state.player.x > 900 && state.player.grounded) { recovered = true; break; }
    }
    assert.ok(touchedCatchFloor, 'the route genuinely drops into the first inspection trench');
    assert.ok(recovered, 'ordinary jumps climb the real recovery steps without a grapple');
    assert.equal(state.dead, false);
    assert.equal(state.combat.hp, 5);
  } finally { world.destroy(); }
});

test('the first enemy also permits one deliberate aerial wrench click after the movement step', () => {
  const world = new PhysicsWorld(Matter, LEVELS.find(level => level.id === 'gatehouse'));
  try {
    let state = world.getState(), jumped = false, clicked = false;
    const events = [];
    for (let n = 0; n < 360 && !state.enemies.find(enemy => enemy.id === 'g1-watchman').defeated; n++) {
      const jump = !jumped && state.player.x >= 275, attackPressed = !clicked && state.player.x >= 455;
      jumped ||= jump; clicked ||= attackPressed;
      state = world.update(1 / 120, { move: 1, jump, attackPressed, attackFacing: 1 });
      events.push(...state.events);
    }
    assert.ok(events.some(event => event.type === 'enemyDefeated' && event.id === 'g1-watchman'));
    assert.equal(events.filter(event => event.type === 'playerAttack').length, 1);
    assert.equal(events.some(event => event.type === 'enemyStomp'), false, 'this route teaches a click rather than relying on the alternate stomp');
    assert.equal(state.combat.hp, 5);
  } finally { world.destroy(); }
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

test('a delivered freight crate permits a flat doorway crossing and the following keyboard grapple', t => {
  const level = LEVELS.find(item => item.id === 'freight'), bot = pilot(level, undefined, { difficulty: 'normal' });
  const cargo = () => bot.world.bodyById.get('fr-cargo-a');
  try {
    assert.equal(level.solids.some(solid => solid.id === 'fr-delivery-stop'), false, 'the rejected raised bumper is removed');
    const launch = level.solids.find(solid => solid.id === 'fr-launch');
    assert.equal(launch.y - launch.h / 2, 620, 'the passage keeps a flat floor');
    assert.ok(!level.solids.some(solid => solid.x > 1060 && solid.x < 1490 && solid.y - solid.h / 2 < 620 && solid.y + solid.h / 2 > 416), 'no renamed bumper or hidden wall occupies the doorway');
    bot.fight('fr-entry-walker');
    bot.gate('fr-direction-lever');
    for (let frame = 0; frame < 1200 && !bot.state.plates[0].active; frame++) bot.step();
    bot.wait(40);
    assert.equal(bot.state.doors[0].open, true);
    const hp = bot.state.combat.hp;
    for (let frame = 0; frame < 1200 && bot.state.player.x < 1378 && !bot.state.dead; frame++) {
      bot.step({ move: 1 });
      assert.equal(bot.state.doors[0].jammed, false, 'pushing the real crate must not jam it in a closing door');
      if (bot.state.player.x > 1270) assert.equal(bot.state.doors[0].open, true, 'the wider scale stays active until the repairer has cleared the doorway');
    }
    assert.ok(bot.state.player.x >= 1378, 'ordinary walking/pushing passes the doorway without a mandatory bumper jump');
    assert.equal(bot.state.player.grounded, true);
    assert.equal(bot.state.combat.hp, hp);
    assert.equal(bot.state.dead, false);
    assert.equal(bot.world.rope, null, 'crossing must not require recovery by dragging the crate backward');
    t.diagnostic(`Cargo ${cargo().position.x.toFixed(1)}, weight ${bot.state.plates[0].weight.toFixed(1)}, repairer ${bot.state.player.x.toFixed(1)},${bot.state.player.y.toFixed(1)}; flat floor, ordinary inputs.`);

    // Use the actual keyboard selector as well as the targeted mouse route:
    // a displaced delivery crate must not capture E before the next ring.
    bot.walkTo(1425, { autoJump: false }); bot.wait(8);
    assert.equal(bot.state.player.grounded, true, 'start the next jump on the real flat departure floor');
    const source = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
    const from = source.indexOf('function tryAutoGrapple()'), to = source.indexOf('function nearbyDevice(', from);
    assert.ok(from >= 0 && to > from, 'exercise the shipped automatic-grapple function');
    const context = { world: bot.world, state: bot.state, mode: 'playing', PHYSICS, keys: new Set(['KeyD', 'KeyE', 'KeyW']), jumpQueued: false, touchDown: () => false, grappleSource: null };
    vm.createContext(context); vm.runInContext(source.slice(from, to), context);
    context.tryAutoGrapple();
    assert.equal(bot.world.rope?.targetId, 'fr-cargo-a', 'without jump intent the nearby real cargo remains available for pulling');
    bot.world.releaseGrapple();
    context.state = bot.world.getState(); context.keys.add('Space'); context.jumpQueued = true;
    t.diagnostic(`Departure ${bot.state.player.x.toFixed(1)},${bot.state.player.y.toFixed(1)}; ring candidate ${bot.world.findGrappleTarget(1610, 290)?.id || 'none'}, cargo ${cargo().position.x.toFixed(1)},${cargo().position.y.toFixed(1)}.`);
    context.tryAutoGrapple();
    assert.equal(bot.world.rope?.targetId, 'fr-anchor-a', 'forward jump plus E selects the relocated ring instead of the same nearby cargo');
    bot.step({ move: 1, jump: true, reel: 1 });
    for (let frame = 1; frame < 48; frame++) bot.step({ move: 1, reel: 1 });
    bot.world.releaseGrapple();
    for (let frame = 0; frame < 39; frame++) bot.step({ move: 1 });
    assert.equal(bot.state.dead, false);
    assert.ok(bot.state.player.x > 1795 && bot.state.player.y < 620, '800ms swing and 650ms forward release reach the real next floor');
    assert.equal(bot.state.combat.hp, hp);
    t.diagnostic(`Forward keyboard swing: repairer ${bot.state.player.x.toFixed(1)},${bot.state.player.y.toFixed(1)} after release; ordinary inputs from the authored spawn.`);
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
