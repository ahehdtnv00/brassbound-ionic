import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const boiler = LEVELS.find(level => level.id === 'boiler');
const authored = boiler.pressureCircuits[0];
const fixture = (initialPressure = authored.initialPressure) => ({
  id: 'pressure-control', width: 1000, height: 900, spawn: { x: 120, y: 590 },
  solids: [{ id: 'floor', x: 500, y: 670, w: 1000, h: 100 }],
  levers: ['inlet', 'exhaust', 'power'].map((role, i) => ({ id: role, kind: 'valve', pressureRole: role, x: 180 + i * 120, y: 580, radius: 85 })),
  pressureCircuits: [{ ...authored, id: 'tank', initialPressure, inletId: 'inlet', exhaustId: 'exhaust', powerId: 'power' }],
  doors: [{ id: 'gate', x: 580, y: 518, w: 48, h: 204, pressureCircuitId: 'tank' }],
  checkpoints: [{ id: 'after-pressure', x: 750, y: 565 }],
});
const tank = world => world.getState().pressureCircuits[0];
const advance = (world, frames, input = {}) => { for (let n = 0; n < frames; n++) world.update(1 / 60, input); };

// Controlled room geometry isolates the regulator; all valve actions below use
// actual walking and F input, without assigning pressure or completion at runtime.
function walkTo(world, x) {
  for (let frame = 0; frame < 300 && Math.abs(world.player.position.x - x) > 14; frame++) {
    world.update(1 / 60, { move: Math.sign(x - world.player.position.x) });
  }
  assert.ok(Math.abs(world.player.position.x - x) <= 14, `walk to ${x}`);
  advance(world, 10);
}
function setValve(world, id, active) {
  const lever = world.levers.find(item => item.id === id);
  walkTo(world, lever.x - 10);
  if (lever.active !== active) {
    world.update(1 / 60, { interactPressed: true });
    world.update(1 / 60);
  }
  assert.equal(lever.active, active, `${id} changes through its nearest F interaction`);
}
function waitFor(world, predicate, frames = 600) {
  for (let frame = 0; frame < frames && !predicate(tank(world)); frame++) world.update(1 / 60);
  assert.ok(predicate(tank(world)), `pressure condition reached: ${JSON.stringify(tank(world))}`);
}
function closeHere(world) {
  world.update(1 / 60, { interactPressed: true }); world.update(1 / 60);
}
function storedPressureSolution(world) {
  setValve(world, 'exhaust', true);
  waitFor(world, item => item.pressure <= 58);
  closeHere(world);
  assert.equal(tank(world).exhaustOpen, false);
  setValve(world, 'power', true);
  waitFor(world, item => item.complete, 100);
  advance(world, 35);
  assert.equal(world.getState().doors[0].open, true);
}

test('the boiler replaces its sequence lock with a real pressure circuit linked to the physical gate', () => {
  assert.equal(boiler.sequenceLocks.length, 0);
  assert.equal(boiler.doors.find(door => door.id === 'bo-gate').pressureCircuitId, authored.id);
  assert.equal(boiler.puzzleClues.find(clue => clue.id === 'bo-valve-clue').kind, 'pressure');
  const world = new PhysicsWorld(Matter, fixture());
  try {
    advance(world, 120);
    assert.equal(tank(world).pressure, 78, 'sealed stored pressure stays readable without a countdown');
    assert.equal(world.getState().doors[0].open, false);
    setValve(world, 'power', true);
    advance(world, 240);
    assert.equal(tank(world).status, 'high');
    assert.equal(tank(world).complete, false, 'over-pressure is blocked by the regulator even when power is requested');
    assert.equal(tank(world).pressure, 78, 'blocked motor cannot bleed the puzzle into a free solution');
  } finally { world.destroy(); }
});

test('inlet and exhaust change measured pressure over time, and closed valves hold it', () => {
  const world = new PhysicsWorld(Matter, fixture(30));
  try {
    setValve(world, 'inlet', true);
    const before = tank(world).pressure;
    advance(world, 60);
    assert.ok(Math.abs(tank(world).pressure - before - authored.inletRate) < .001);
    closeHere(world);
    const stored = tank(world).pressure;
    advance(world, 180);
    assert.ok(Math.abs(tank(world).pressure - stored) < .001);
    setValve(world, 'exhaust', true);
    const high = tank(world).pressure;
    advance(world, 30);
    assert.ok(Math.abs(high - tank(world).pressure - authored.exhaustRate / 2) < .001);
    assert.equal(tank(world).complete, false, 'valve changes themselves never count as a secret ordered answer');
  } finally { world.destroy(); }
});

test('safe stored pressure must power the motor for a real interval and the gate then stays open', () => {
  const world = new PhysicsWorld(Matter, fixture());
  try {
    storedPressureSolution(world);
    assert.ok(tank(world).pressure < 58, 'the motor uses the stored pressure');
    setValve(world, 'power', false);
    setValve(world, 'exhaust', true);
    advance(world, 240);
    assert.equal(tank(world).pressure, 0);
    assert.equal(world.getState().doors[0].open, true, 'the powered gate latches so the exit is not a timed sprint');
  } finally { world.destroy(); }
});

test('opening all valves bypasses the motor; emptying too far can be recovered by filling with power already open', () => {
  const world = new PhysicsWorld(Matter, fixture());
  try {
    setValve(world, 'power', true);
    setValve(world, 'inlet', true);
    setValve(world, 'exhaust', true);
    advance(world, 300);
    assert.equal(tank(world).status, 'venting');
    assert.equal(tank(world).complete, false, 'an open exhaust actually diverts pressure away from the drive');
    setValve(world, 'inlet', false);
    waitFor(world, item => item.pressure < 18);
    setValve(world, 'exhaust', false);
    assert.equal(tank(world).status, 'low');
    assert.equal(tank(world).complete, false);
    setValve(world, 'inlet', true);
    waitFor(world, item => item.complete, 360);
    advance(world, 35);
    assert.equal(world.getState().doors[0].open, true, 'a different order and continuous inlet can also supply the safe motor');
    assert.equal(world.dead, false, 'a mistaken pressure setting has no irreversible failure or damage');
  } finally { world.destroy(); }
});

test('interrupted power must stabilize again, so a brief pass through the safe band cannot open the door', () => {
  const world = new PhysicsWorld(Matter, fixture(43));
  try {
    setValve(world, 'power', true);
    waitFor(world, item => item.status === 'low', 100);
    assert.equal(tank(world).charge, 0);
    assert.equal(tank(world).complete, false);
    assert.equal(world.getState().doors[0].open, false);
    setValve(world, 'inlet', true);
    waitFor(world, item => item.complete, 240);
    assert.equal(tank(world).progress, 1);
  } finally { world.destroy(); }
});

test('a solved pressure gate survives lantern and save reload, while death restarts its authored pressure', () => {
  const level = fixture();
  const world = new PhysicsWorld(Matter, level);
  let resumed;
  try {
    storedPressureSolution(world);
    walkTo(world, 750);
    assert.equal(world.checkpoint?.id, 'after-pressure');
    const checkpoint = JSON.parse(JSON.stringify(world.exportCheckpoint()));
    assert.equal(new Map(checkpoint.pressureCircuits).get('tank').complete, true);
    world.reset({ checkpoint: true }); advance(world, 40);
    assert.equal(world.getState().doors[0].open, true);
    resumed = new PhysicsWorld(Matter, level, { runState: world.exportRunState() });
    resumed.restoreCheckpoint(checkpoint); advance(resumed, 40);
    assert.equal(resumed.getState().doors[0].open, true);
    resumed.killPlayer('test'); resumed.retryAfterDeath();
    assert.equal(tank(resumed).pressure, 78);
    assert.equal(tank(resumed).complete, false);
    assert.equal(resumed.checkpoint, null);
    assert.equal(resumed.getState().doors[0].open, false);
  } finally { world.destroy(); resumed?.destroy(); }
});
