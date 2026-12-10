import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';

const stage = extra => ({ width: 3000, height: 1800, spawn: { x: 200, y: 550 }, solids: [], ...extra });
const floor = { id: 'floor', x: 1500, y: 670, w: 3000, h: 100 };
function advance(world, seconds, input = {}, hz = 120) {
  const events = [];
  for (let n = 0; n < Math.round(seconds * hz); n++) events.push(...world.update(1 / hz, input).events);
  return events;
}
const close = (actual, expected, margin, message = '') => assert.ok(Math.abs(actual - expected) <= margin, `${message} ${actual} versus ${expected}`);

test('a moving belt carries an idle player and a heavy crate in either direction through contact', () => {
  for (const sign of [-1, 1]) {
    const world = new PhysicsWorld(Matter, stage({
      spawn: { x: 900, y: 550 },
      conveyors: [{ id: 'belt', x: 900, y: 620, w: 1600, h: 20, speed: 100 * sign }],
      props: [{ id: 'box', kind: 'crate', x: 1200, y: 560, mass: 8 }],
    }));
    try {
      advance(world, .6);
      const startPlayer = world.player.position.x, crate = world.bodyById.get('box'), startBox = crate.position.x;
      advance(world, 1);
      close((world.player.position.x - startPlayer) * sign, 100, 5, 'player rides the belt');
      close((crate.position.x - startBox) * sign, 100, 5, 'the eight-unit crate rides through friction');
      assert.ok(world.grounded);
      assert.equal(world.getState().bodies.find(body => body.id === 'belt').isStatic, true);
      close(world.bodyById.get('belt').position.x, 900, .001, 'belt geometry remains fixed');
    } finally { world.destroy(); }
  }
});

test('a conveyor cannot carry a crate through a wall or affect a body above its surface', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 200, y: 100 },
    conveyors: [{ id: 'belt', x: 600, y: 620, w: 1100, h: 20, speed: 150 }],
    solids: [{ id: 'stop', x: 750, y: 540, w: 30, h: 160 }],
    props: [{ id: 'box', kind: 'crate', x: 600, y: 570, mass: 6 }],
  }));
  try {
    advance(world, .25);
    close(world.player.position.x, 200, .001, 'airborne player receives no belt force');
    advance(world, 2);
    const box = world.bodyById.get('box');
    assert.ok(box.position.x < 712, 'colliding wall stops the driven crate');
    assert.ok(box.position.x > 680, 'belt actually delivered the crate to the wall');
  } finally { world.destroy(); }
});

test('a horizontal lift carries its passengers and transfers its velocity to a jump', () => {
  const world = new PhysicsWorld(Matter, stage({
    lifts: [{ id: 'lift', x: 350, y: 620, w: 500, h: 20, axis: 'x', travel: 240, period: 5 }],
    props: [{ id: 'box', kind: 'crate', x: 500, y: 560, mass: 6 }],
  }));
  try {
    advance(world, .5);
    const lift = world.lifts[0], box = world.bodyById.get('box');
    const playerOffset = world.player.position.x - lift.x, boxOffset = box.position.x - lift.x;
    advance(world, .8);
    assert.ok(lift.x > 470, 'motor travels along its rail');
    close(world.player.position.x - lift.x, playerOffset, 1, 'player stays on the same part of the deck');
    close(box.position.x - lift.x, boxOffset, 1, 'crate stays on the same part of the deck');
    assert.ok(world.grounded);
    const motorSpeed = lift.velocity.x;
    const state = world.update(1 / 120, { jump: true });
    assert.ok(state.player.vy < -600, 'jump remains responsive');
    assert.ok(state.player.vx > motorSpeed * .85, 'jump inherits forward motor speed');
    advance(world, .1);
    assert.ok(world.player.position.y < lift.y - 75, 'jump detaches from the moving surface');
  } finally { world.destroy(); }
});

test('a vertical lift carries the player and crate down as well as up without losing contact', () => {
  const world = new PhysicsWorld(Matter, stage({
    lifts: [{ id: 'lift', x: 350, y: 620, w: 500, h: 20, axis: 'y', travel: -200, period: 4 }],
    props: [{ id: 'box', kind: 'crate', x: 500, y: 560, mass: 6 }],
  }));
  try {
    advance(world, .4);
    const lift = world.lifts[0], box = world.bodyById.get('box');
    const playerOffset = world.player.position.y - lift.y, boxOffset = box.position.y - lift.y;
    let minimumY = lift.y, maximumError = 0;
    for (let n = 0; n < 420; n++) {
      world.update(1 / 120);
      minimumY = Math.min(minimumY, lift.y);
      maximumError = Math.max(maximumError, Math.abs(world.player.position.y - lift.y - playerOffset), Math.abs(box.position.y - lift.y - boxOffset));
    }
    assert.ok(minimumY < 421 && lift.y > 617, 'platform completes ascent and descent');
    assert.ok(maximumError < 2, `passenger contact error stays bounded: ${maximumError}`);
    assert.ok(world.grounded && !world.dead);
  } finally { world.destroy(); }
});

test('a lift reverses safely before pushing a passenger into a ceiling', () => {
  const world = new PhysicsWorld(Matter, stage({
    solids: [{ id: 'ceiling', x: 350, y: 450, w: 700, h: 30 }],
    levers: [{ id: 'switch', x: 200, y: 570, initial: true, parentLiftId: 'lift', localOffset: { x: -150, y: -50 } }],
    lifts: [{ id: 'lift', x: 350, y: 620, w: 500, h: 20, axis: 'y', travel: -250, period: 4, leverId: 'switch' }],
  }));
  try {
    let blocked = 0, minimumHead = Infinity, highestPlatform = Infinity;
    for (let n = 0; n < 720; n++) {
      world.update(1 / 120);
      blocked += Number(world.lifts[0].blocked);
      minimumHead = Math.min(minimumHead, ...world.player.parts[1].vertices.map(vertex => vertex.y));
      highestPlatform = Math.min(highestPlatform, world.lifts[0].y);
      close(world.levers[0].y, world.lifts[0].body.position.y - 50, .001, 'the control follows the actual deck through a blocked reversal');
    }
    assert.ok(blocked > 0, 'motor detects an obstructed passenger');
    assert.ok(minimumHead >= 465, `head is never inside the ceiling: ${minimumHead}`);
    assert.ok(highestPlatform > 510, 'motor stops its travel before crushing clearance');
    assert.ok(!world.dead && world.grounded);
  } finally { world.destroy(); }
});

test('deck controls remain in reach while riding and F stops and resumes either motor axis', () => {
  for (const axis of ['x', 'y']) {
    const world = new PhysicsWorld(Matter, stage({
      spawn: { x: 350, y: 550 },
      levers: [{ id: 'switch', x: 300, y: 570, radius: 80, parentLiftId: 'lift', localOffset: { x: -50, y: -50 } }],
      lifts: [{ id: 'lift', x: 350, y: 620, w: 300, h: 20, axis, travel: axis === 'x' ? 200 : -200, period: 4, leverId: 'switch' }],
    }));
    try {
      advance(world, .5);
      world.update(1 / 120, { interactPressed: true });
      advance(world, 1.2);
      const lift = world.lifts[0], control = world.getState().levers[0];
      assert.ok(lift.progress > .6, `${axis}: the passenger actually travelled away from the dock`);
      assert.ok(control.inRange, `${axis}: F follows the visible moving control`);
      assert.ok(Math.hypot(world.player.position.x - 300, world.player.position.y - 570) > control.radius, 'the original dock coordinates are no longer in reach');
      close(control.x, lift.body.position.x - 50, .001);
      close(control.y, lift.body.position.y - 50, .001);
      const stopped = { x: lift.x, y: lift.y, phase: lift.phase };
      const stop = world.update(1 / 120, { interactPressed: true });
      assert.equal(stop.levers[0].active, false, 'a fresh F press aboard the moving lift stops it');
      advance(world, .65);
      close(lift.x, stopped.x, .001); close(lift.y, stopped.y, .001); close(lift.phase, stopped.phase, .001);
      world.update(1 / 120, { interactPressed: true });
      assert.equal(world.levers[0].active, true, 'F aboard the stopped lift resumes its trip');
      let outbound = false, inbound = false;
      for (let n = 0; n < 252; n++) {
        const state = world.update(1 / 120);
        const speed = lift.velocity[axis] * Math.sign(lift.travel);
        outbound ||= speed > 1; inbound ||= speed < -1;
        close(state.levers[0].x, lift.body.position.x - 50, .001);
        close(state.levers[0].y, lift.body.position.y - 50, .001);
        assert.ok(state.levers[0].inRange, 'the interaction target stays aboard through the endpoint turn');
      }
      assert.ok(outbound && inbound, 'the resumed trip reaches the endpoint and reverses');
      assert.ok(world.grounded && !world.dead);
    } finally { world.destroy(); }
  }
});

test('checkpoint and serialized restoration place a mounted control on the rebuilt lift', () => {
  const definition = stage({
    spawn: { x: 100, y: 550 }, solids: [floor],
    checkpoints: [{ id: 'lantern', x: 100, y: 560, w: 70, h: 110 }],
    levers: [{ id: 'switch', x: 850, y: 540, initial: true, parentLiftId: 'lift', localOffset: { x: -50, y: -50 } }],
    lifts: [{ id: 'lift', x: 900, y: 590, w: 180, h: 20, axis: 'y', travel: -180, period: 4, phase: .25, leverId: 'switch' }],
  });
  const world = new PhysicsWorld(Matter, definition);
  try {
    advance(world, 1);
    assert.equal(world.checkpoint?.id, 'lantern');
    const snapshot = JSON.parse(JSON.stringify(world.exportCheckpoint()));
    const reset = world.reset({ checkpoint: true });
    close(reset.lifts[0].y, 500, .001, 'the lift rebuilds at its authored initial phase');
    close(reset.levers[0].y, 450, .001, 'the control immediately follows that phase before another frame');
    assert.equal(reset.levers[0].active, true, 'the saved motor switch stays powered');
    const resumed = new PhysicsWorld(Matter, definition);
    try {
      const restored = resumed.restoreCheckpoint(snapshot);
      close(restored.levers[0].x, restored.lifts[0].x - 50, .001);
      close(restored.levers[0].y, restored.lifts[0].y - 50, .001);
      assert.equal(restored.levers[0].active, true);
    } finally { resumed.destroy(); }
  } finally { world.destroy(); }
});

test('a short interaction is buffered near a lever and a held press toggles only once', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 100, y: 550 }, solids: [floor],
    levers: [{ id: 'switch', x: 210, y: 590, radius: 95 }],
    doors: [{ id: 'gate', x: 700, y: 535, w: 40, h: 170, leverId: 'switch' }],
  }));
  try {
    advance(world, .6);
    assert.equal(world.getState().levers[0].inRange, false);
    world.update(0, { interactPressed: true });
    const events = advance(world, .16, { move: 1 });
    assert.equal(world.levers[0].active, true, 'early press is accepted when the player walks into range');
    assert.equal(events.filter(event => event.type === 'lever').length, 1);
    advance(world, .6);
    assert.equal(world.doors[0].open, true, 'lever opens a real colliding gate');
    const heldEvents = advance(world, .6, { interactPressed: true });
    assert.equal(world.levers[0].active, false);
    assert.equal(heldEvents.filter(event => event.type === 'lever').length, 1, 'holding the interaction does not repeatedly toggle');
    assert.equal(world.doors[0].open, false);
  } finally { world.destroy(); }
});

test('clearing paused or transit input drops waiting actions without canceling an active attack, dash or cable', () => {
  const world = new PhysicsWorld(Matter, stage({
    solids: [floor], anchors: [{ id: 'ring', x: 200, y: 400 }],
    levers: [{ id: 'switch', x: 200, y: 580, radius: 95 }],
  }));
  try {
    advance(world, .5);
    assert.equal(world.setGrapple(200, 400), true);
    world.update(1 / 120, { attack: true, attackPressed: true });
    const activeAttack = world.combat.attack, cable = world.rope;
    assert.ok(activeAttack);
    world.update(0);
    world.update(0, { jumpPressed: true, interactPressed: true, attack: true, attackPressed: true, dash: true, dashPressed: true });
    assert.ok(world.jumpBuffer > 0 && world.interactBuffer > 0 && world.combat.attackQueued && world.combat.dashQueued);
    world.clearInputState();
    assert.equal(world.combat.attack, activeAttack, 'the swing already in progress is preserved');
    assert.equal(world.rope, cable, 'pausing does not detach the attached cable');
    const resumed = advance(world, .5);
    assert.equal(resumed.some(event => ['playerAttack', 'playerDash', 'jump', 'lever'].includes(event.type)), false, 'resuming without input cannot replay a buffered action');
    assert.equal(world.combat.attackSerial, 1);
    assert.equal(world.levers[0].active, false);
    assert.equal(world.rope, cable);
    world.update(1 / 120, { dash: true, dashPressed: true });
    const activeDash = world.combat.dashRemaining;
    assert.ok(activeDash > 0, 'a deliberate fresh input still starts a dash');
    world.clearInputState();
    assert.equal(world.combat.dashRemaining, activeDash, 'the dash already in progress is preserved');
    world.update(1 / 120);
    assert.ok(world.combat.dashRemaining > 0);
  } finally { world.destroy(); }
});

test('a lever stops a motor at its current position and restarts the same trip', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 100, y: 550 }, solids: [floor],
    levers: [{ id: 'switch', x: 100, y: 590 }],
    lifts: [{ id: 'lift', x: 900, y: 590, w: 180, h: 20, axis: 'y', travel: -180, period: 4, leverId: 'switch' }],
  }));
  try {
    advance(world, 1);
    close(world.lifts[0].y, 590, .001, 'unpowered lift stays at its base');
    assert.equal(world.interactNear(), true);
    advance(world, 1);
    assert.ok(world.lifts[0].y < 510);
    const stoppedY = world.lifts[0].y, phase = world.lifts[0].phase;
    assert.equal(world.interactNear(), true);
    advance(world, .75);
    close(world.lifts[0].y, stoppedY, .001, 'switch-off holds current motor position');
    close(world.lifts[0].phase, phase, .001, 'switch-off also freezes its clock');
    world.interactNear(); advance(world, .5);
    assert.ok(world.lifts[0].y < stoppedY - 50);
  } finally { world.destroy(); }
});

test('checkpoint retries preserve the lever state saved at the lantern; a full restart clears it', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 100, y: 550 }, solids: [floor],
    levers: [{ id: 'switch', x: 130, y: 590 }],
    checkpoints: [{ id: 'lantern', x: 400, y: 560, w: 70, h: 110 }],
  }));
  try {
    advance(world, .6);
    assert.equal(world.interactNear(), true);
    advance(world, 1, { move: 1 });
    assert.equal(world.checkpoint?.id, 'lantern');
    Matter.Body.setPosition(world.player, { x: 130, y: 590 });
    assert.equal(world.interactNear(), true);
    assert.equal(world.levers[0].active, false);
    let state = world.reset({ checkpoint: true });
    assert.equal(state.levers[0].active, true, 'snapshot restores a powered gate behind the checkpoint');
    close(state.player.x, 400, .01);
    state = world.reset();
    assert.equal(state.levers[0].active, false);
    assert.equal(state.checkpoint, null);
  } finally { world.destroy(); }
});

test('a fragile beam warns on contact, breaks after its delay, and falls as a rigid body', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 210, y: 560 },
    fragiles: [{ id: 'beam', x: 230, y: 620, w: 180, h: 20, breakAfter: .4 }],
    solids: [{ id: 'catch-floor', x: 500, y: 950, w: 1000, h: 100 }],
  }));
  try {
    const firstEvents = advance(world, .3);
    assert.equal(world.fragiles[0].armed, true);
    assert.equal(world.fragiles[0].broken, false);
    assert.equal(firstEvents.filter(event => event.type === 'crack').length, 1);
    assert.ok(world.getState().fragiles[0].remaining > 0);
    const laterEvents = advance(world, .6);
    const beam = world.bodyById.get('beam'), state = world.getState();
    assert.equal(laterEvents.filter(event => event.type === 'break').length, 1);
    assert.equal(beam.isStatic, false);
    assert.ok(Number.isFinite(beam.mass) && beam.mass > 0);
    assert.ok(beam.position.y > 680, 'released beam genuinely falls under gravity');
    assert.equal(state.fragiles[0].broken, true);
    close(state.fragiles[0].y, beam.position.y, .001, 'render snapshot follows the falling material');
    world.reset({ checkpoint: true });
    assert.equal(world.fragiles[0].broken, false);
    assert.equal(world.bodyById.get('beam').isStatic, true);
    close(world.bodyById.get('beam').position.y, 620, .001);
  } finally { world.destroy(); }
});

test('steam visibly warms up, lifts the player and a crate, then shuts off on schedule', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 250, y: 550 }, solids: [floor],
    props: [{ id: 'box', kind: 'crate', x: 500, y: 570, mass: 6 }],
    steamJets: [{ id: 'vent', x: 375, y: 440, w: 440, h: 360, period: 2.4, onFor: .8, direction: 'up', strength: 3200 }],
  }));
  try {
    advance(world, 1.3);
    let jet = world.getState().steamJets[0];
    assert.equal(jet.active, false);
    assert.equal(jet.warmup, true);
    assert.ok(jet.pressure >= .65 && jet.pressure < 1, 'warning pressure precedes the force pulse');
    const playerStart = world.player.position.y, boxStart = world.bodyById.get('box').position.y;
    const events = advance(world, 1);
    assert.ok(world.player.position.y < playerStart - 80, 'upward pressure launches the player');
    assert.ok(world.bodyById.get('box').position.y < boxStart - 80, 'jet applies actual force to dynamic props');
    assert.equal(events.filter(event => event.type === 'steam' && event.active).length, 1);
    advance(world, .25);
    jet = world.getState().steamJets[0];
    assert.equal(jet.active, false);
    assert.equal(jet.pressure, 0);
    assert.equal(world.dead, false, 'steam has no direct damage or death condition');
  } finally { world.destroy(); }
});

test('left and right steam push in their specified directions without affecting bodies outside the volume', () => {
  for (const sign of [-1, 1]) {
    const world = new PhysicsWorld(Matter, stage({
      spawn: { x: 900, y: 550 }, solids: [floor],
      props: [{ id: 'box', kind: 'crate', x: 300, y: 570, mass: 6 }],
      steamJets: [{ id: 'vent', x: 300, y: 520, w: 400, h: 200, period: 4, onFor: 1.4, phase: .7, direction: sign < 0 ? 'left' : 'right', strength: 1800 }],
    }));
    try {
      advance(world, .5);
      assert.ok((world.bodyById.get('box').position.x - 300) * sign > 45);
      close(world.player.position.x, 900, .001, 'player outside the volume receives no force');
    } finally { world.destroy(); }
  }
});

function walkTo(world, x, seconds = 6) {
  let state = world.getState();
  for (let frame = 0; frame < seconds * 120 && Math.abs(state.player.x - x) > 12; frame++) {
    state = world.update(1 / 120, { move: Math.sign(x - state.player.x) });
  }
  advance(world, .18);
  assert.ok(Math.abs(world.player.position.x - x) < 45, `walk reached ${world.player.position.x}, expected ${x}`);
}

test('a reversing conveyor changes actual cargo transport only after its linked lever is operated', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 100, y: 550 }, solids: [floor],
    levers: [{ id: 'direction', x: 100, y: 590 }],
    conveyors: [{ id: 'belt', x: 1000, y: 620, w: 1200, h: 20, speed: 120, offSpeed: -100, leverId: 'direction' }],
    props: [{ id: 'cargo', x: 1050, y: 560, kind: 'crate', mass: 6 }],
  }));
  try {
    advance(world, .6);
    const crate = world.bodyById.get('cargo'), start = crate.position.x;
    advance(world, 1);
    close(crate.position.x - start, -100, 5);
    assert.equal(world.getState().conveyors[0].powered, false);
    assert.equal(world.getState().conveyors[0].speed, -100);
    assert.equal(world.interactNear(), true);
    const turnedAt = crate.position.x;
    advance(world, 1);
    assert.ok(crate.position.x > turnedAt + 95, 'contact friction reverses real crate travel');
    assert.equal(world.getState().conveyors[0].speed, 120);
    assert.equal(world.getState().conveyors[0].powered, true);
    world.interactNear(); const reversedAt = crate.position.x;
    advance(world, 1);
    assert.ok(crate.position.x < reversedAt - 80);
    close(world.bodyById.get('belt').position.x, 1000, .001);
  } finally { world.destroy(); }
});

test('an ordered lock rejects the wrong valve, latches its solved gate, and persists only at the later checkpoint', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 150, y: 550 }, solids: [floor],
    levers: [{ id: 'I', x: 150, y: 590, radius: 75 }, { id: 'II', x: 420, y: 590, radius: 75 }, { id: 'III', x: 690, y: 590, radius: 75 }],
    sequenceLocks: [{ id: 'code', levers: ['II', 'I', 'III'] }],
    doors: [{ id: 'gate', x: 900, y: 535, w: 40, h: 170, sequenceLockId: 'code' }],
    checkpoints: [{ id: 'saved', x: 1100, y: 560, w: 80, h: 110 }],
  }));
  try {
    advance(world, .6);
    const operate = id => {
      walkTo(world, world.levers.find(lever => lever.id === id).x);
      assert.equal(world.interactNear(), true);
      return world.update(1 / 120);
    };
    let state = operate('II');
    assert.equal(state.sequenceLocks[0].progress, 1);
    state = operate('III');
    assert.equal(state.sequenceLocks[0].progress, 0);
    assert.equal(state.sequenceLocks[0].failed, true);
    assert.ok(state.events.some(event => event.type === 'sequenceReset'));
    assert.ok(state.levers.every(lever => !lever.active));
    assert.equal(state.doors[0].open, false);
    operate('II'); operate('I'); state = operate('III');
    assert.equal(state.sequenceLocks[0].complete, true);
    assert.equal(state.sequenceLocks[0].progress, 3);
    assert.ok(state.events.some(event => event.type === 'sequenceProgress' && event.complete));
    advance(world, .6);
    assert.equal(world.getState().doors[0].open, true);
    operate('II');
    assert.equal(world.getState().sequenceLocks[0].complete, true, 'a solved code latches rather than becoming a toggle puzzle');
    walkTo(world, 1100);
    assert.equal(world.checkpoint?.id, 'saved');
    state = world.reset({ checkpoint: true });
    assert.equal(state.sequenceLocks[0].complete, true);
    advance(world, .6);
    assert.equal(world.getState().doors[0].open, true);
    state = world.reset();
    assert.equal(state.sequenceLocks[0].complete, false);
    assert.equal(state.sequenceLocks[0].progress, 0);
    assert.ok(state.levers.every(lever => !lever.active));
  } finally { world.destroy(); }
});

test('a ten-unit pressure gate needs both six-unit crates delivered by ordinary pushing', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 280, y: 550 }, solids: [floor],
    props: [{ id: 'first', x: 540, y: 570, kind: 'crate', mass: 6 }, { id: 'second', x: 350, y: 570, kind: 'crate', mass: 6 }],
    plates: [{ id: 'scale', x: 600, y: 625, w: 240, h: 10, minMass: 10 }],
    doors: [{ id: 'gate', x: 1000, y: 535, w: 40, h: 170, plateId: 'scale' }],
  }));
  try {
    advance(world, .6);
    close(world.plates[0].weight, 6, .02);
    assert.equal(world.plates[0].active, false);
    assert.equal(world.doors[0].open, false);
    let state = world.getState();
    for (let frame = 0; frame < 5 * 120 && !state.plates[0].active; frame++) state = world.update(1 / 120, { move: 1 });
    assert.equal(state.plates[0].active, true);
    advance(world, .6);
    assert.equal(world.doors[0].open, true);
    assert.ok(world.bodyById.get('second').position.x > 480, 'the second heavy crate was physically delivered onto the scale');
    assert.ok(world.plates[0].weight >= 10);
  } finally { world.destroy(); }
});

test('a composite door requires both loaded plates and motor power, then closes if either load is removed', () => {
  const world = new PhysicsWorld(Matter, stage({
    spawn: { x: 800, y: 550 }, solids: [floor],
    levers: [{ id: 'power', x: 800, y: 590 }],
    props: [{ id: 'left-cargo', x: 600, y: 570, kind: 'crate', mass: 6 }, { id: 'right-cargo', x: 1000, y: 570, kind: 'crate', mass: 6 }],
    plates: [{ id: 'left', x: 600, y: 625, w: 90, h: 10, minMass: 4 }, { id: 'right', x: 1000, y: 625, w: 90, h: 10, minMass: 4 }],
    doors: [{ id: 'gate', x: 1300, y: 535, w: 40, h: 170, plateIds: ['left', 'right'], requireAll: true, leverId: 'power', conditionMode: 'all' }],
  }));
  try {
    advance(world, .6);
    assert.ok(world.plates.every(plate => plate.active)); assert.equal(world.doors[0].open, false);
    world.interactNear(); advance(world, .6);
    assert.equal(world.doors[0].open, true);
    const crate = world.bodyById.get('right-cargo');
    assert.equal(world.setGrapple(crate.position.x, crate.position.y), true);
    for (let frame = 0; frame < 3 * 120 && world.plates[1].active; frame++) world.update(1 / 120, { move: -1, reel: 1 });
    world.releaseGrapple(); advance(world, .6);
    assert.equal(world.levers[0].active, true);
    assert.equal(world.plates[0].active, true);
    assert.equal(world.plates[1].active, false);
    assert.equal(world.doors[0].open, false);
    assert.ok(crate.position.x < 960, 'a normal cable pull removed the actual load');
  } finally { world.destroy(); }
});

test('cargo lifts dwell at both endpoints with passengers before resuming their physical trip', () => {
  for (const axis of ['x', 'y']) {
    const travel = axis === 'x' ? 220 : -200;
    const world = new PhysicsWorld(Matter, stage({
      lifts: [{ id: 'cargo-lift', x: 350, y: 620, w: 500, h: 20, axis, travel, period: 4, endpointPause: .75 }],
      props: [{ id: 'box', x: 500, y: 560, kind: 'crate', mass: 6 }],
    }));
    try {
      advance(world, .6);
      const lift = world.lifts[0], box = world.bodyById.get('box');
      close(lift.progress, 0, .001, 'boarding dwell holds the starting station');
      let state = world.getState();
      for (let frame = 0; frame < 4 * 120 && !(state.lifts[0].progress > .9999 && state.lifts[0].pauseRemaining > .7); frame++) state = world.update(1 / 120);
      assert.ok(state.lifts[0].progress > .9999);
      assert.ok(state.lifts[0].pauseRemaining > .7);
      const end = lift.body.position[axis], playerOffset = world.player.position[axis] - end, cargoOffset = box.position[axis] - end;
      advance(world, .5);
      close(lift.body.position[axis], end, .001, 'upper station waits long enough to unload');
      close(world.player.position[axis] - end, playerOffset, 1);
      close(box.position[axis] - end, cargoOffset, 1);
      assert.equal(lift.velocity[axis], 0);
      advance(world, .6);
      assert.ok(Math.abs(lift.body.position[axis] - end) > 8, 'motor resumes after the dwell rather than freezing');
      assert.ok(world.grounded && !world.dead);
    } finally { world.destroy(); }
  }
});
