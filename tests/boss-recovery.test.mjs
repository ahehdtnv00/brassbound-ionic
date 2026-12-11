import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const track = JSON.parse(readFileSync(new URL('../music/boss-beats.json', import.meta.url), 'utf8'));
const authored = LEVELS.find(level => level.id === 'engine');
const arena = { ...authored, cinematics: undefined, boss: { ...authored.boss, ...track, musicDuration: track.duration } };
const near = (actual, expected, tolerance = .2) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} versus ${expected}`);
const retry = (phase, difficulty = 'normal') => new PhysicsWorld(Matter, arena, {
  difficulty, runState: { hp: 2.5, maxHp: 5, bossProgress: { engine: phase }, seenCinematics: ['engine-intro', 'engine-phase-2', 'engine-phase-3'] },
});

test('the real lower floor and its passenger rise continuously into the side aprons during ascent', () => {
  for (const hz of [30, 60, 144]) {
    const world = retry(2);
    try {
      const floor = world.boss.catchFloor, body = floor.body;
      near(body.bounds.min.y, 720);
      // Isolate a passenger on the existing physical lower floor. The normal
      // fall-and-return routes below use no body, phase or health assignments.
      const shape = world.player.parts.find(part => part !== world.player && !part.isSensor);
      Matter.Body.translate(world.player, { x: 900 - world.player.position.x, y: body.bounds.min.y - shape.bounds.max.y - .1 });
      Matter.Body.setVelocity(world.player, { x: 0, y: 0 });
      for (let frame = 0; frame < 12; frame++) world.update(1 / 120, { musicTime: world.time + 1 / 120 });
      assert.equal(world._standsOn(world.player, body), true);
      const originalY = world.player.position.y, hp = world.combat.hp, events = [];
      let previousFloor = body.bounds.min.y, previousPlayer = originalY, maxFloorStep = 0, maxPlayerStep = 0;
      world.boss._ascend();
      for (let frame = 0; frame < 5 * hz && world.boss.stage === 'ascending'; frame++) {
        const state = world.update(1 / hz, { musicTime: world.time + 1 / hz }); events.push(...state.events);
        assert.equal(world.boss.catchFloor.body, body, 'the same material floor moves; it is not replaced by a teleport trigger');
        const top = body.bounds.min.y;
        assert.ok(top <= previousFloor + .01 && top >= 619.9);
        maxFloorStep = Math.max(maxFloorStep, Math.abs(top - previousFloor));
        maxPlayerStep = Math.max(maxPlayerStep, Math.abs(state.player.y - previousPlayer));
        previousFloor = top; previousPlayer = state.player.y;
        assert.equal(state.combat.hp, hp);
      }
      assert.equal(world.boss.stage, 'crown'); near(body.bounds.min.y, 620);
      near(originalY - world.player.position.y, 100);
      near(shape.bounds.max.y, body.bounds.min.y);
      assert.ok(maxFloorStep < 3 && maxPlayerStep < 3, `continuous ${hz}Hz transport: floor ${maxFloorStep}, passenger ${maxPlayerStep}`);
      assert.equal(world._standsOn(world.player, body), true);
      for (const apron of world.boss.arenaBlocks.filter(item => item.role === 'apron')) near(apron.body.bounds.min.y, body.bounds.min.y);
      assert.equal(world.boss.hp, 6); assert.equal(world.combat.hp, 2.5);
      assert.equal(events.some(event => ['heal', 'repair', 'retry', 'bossHit'].includes(event.type)), false);
      assert.ok(world.collidables.includes(body));
    } finally { world.destroy(); }
  }
});

for (const difficulty of ['easy', 'normal', 'hard']) for (const side of [-1, 1]) {
  test(`${difficulty}: a normal fall to the ${side < 0 ? 'left' : 'right'} lower side can return through its real lift`, t => {
    const world = retry(3, difficulty);
    try {
      near(world.boss.catchFloor.body.bounds.min.y, 620, .01);
      let state = world.getState(), previous = state.player, maxFrameTravel = 0, sawLiftContact = false;
      const events = [];
      const step = input => {
        state = world.update(1 / 60, { ...input, musicTime: world.time + 1 / 60 });
        events.push(...state.events);
        maxFrameTravel = Math.max(maxFrameTravel, Math.hypot(state.player.x - previous.x, state.player.y - previous.y));
        previous = state.player;
      };
      const hold = (milliseconds, input) => {
        for (let frame = 0; frame < Math.round(milliseconds * .06) && !state.dead; frame++) step(input);
      };
      // Walk beyond the upper edge, reverse underneath it, and land below.
      // This mirrors the native stranded position without changing any body.
      hold(1200, { move: side }); hold(500, { move: -side }); hold(150, { move: side }); hold(1200, {});
      assert.equal(state.dead, false); assert.equal(state.player.grounded, true);
      near(state.player.y, 597.12, 1);
      assert.ok(side < 0 ? state.player.x > 540 && state.player.x < 630 : state.player.x > 1170 && state.player.x < 1260);
      assert.equal(world._standsOn(world.player, world.boss.catchFloor.body), true);
      const landedAt = world.time; let mode = 'approach', returned = false;
      for (let frame = 0; frame < 16 * 60 && !state.dead; frame++) {
        const p = state.player, lift = state.boss.arena.lifts[side < 0 ? 0 : 1], top = lift.y - lift.h / 2;
        let goal = side < 0 ? 580 : 1220, jump = false;
        if (mode === 'approach' && p.grounded && Math.abs(p.x - goal) < 14 && top > 540) { mode = 'board'; jump = true; }
        if (mode === 'board' || mode === 'ride') {
          goal = lift.x;
          if (p.grounded && Math.abs(p.x - lift.x) < 75 && p.y < 590) {
            mode = 'ride';
            sawLiftContact ||= world._standsOn(world.player, world.boss.arenaLifts[side < 0 ? 0 : 1].body);
          }
          if (mode === 'board' && p.grounded && p.y > 593 && world.time > landedAt + 4) mode = 'approach';
          if (mode === 'ride' && p.grounded && p.y < 460) { mode = 'return'; jump = true; }
        }
        if (mode === 'return') goal = side < 0 ? 800 : 1000;
        step({ move: Math.abs(goal - p.x) > 10 ? Math.sign(goal - p.x) : 0, jump });
        if (mode === 'return' && state.player.grounded && state.player.y < 380 && state.player.x > 750 && state.player.x < 1050) { returned = true; break; }
      }
      assert.equal(returned, true, `return position ${state.player.x}, ${state.player.y}; HP ${state.combat.hp}`);
      assert.equal(sawLiftContact, true); assert.equal(state.dead, false);
      assert.equal(world._standsOn(world.player, world.boss.centralDeck.body), true);
      assert.ok(state.combat.hp > 0 && state.combat.hp <= 2.5);
      assert.equal(state.boss.phase, 3); assert.equal(state.boss.hp, 6);
      assert.equal(events.some(event => ['heal', 'repair', 'retry', 'bossHit'].includes(event.type)), false);
      assert.ok(events.some(event => event.type === 'bossAttack'), 'the recovery route keeps the real encounter running');
      assert.ok(maxFrameTravel < 18, `ordinary 60Hz motion, no position snap: ${maxFrameTravel}`);
      t.diagnostic(`Normal-input ${side < 0 ? 'left' : 'right'} recovery: ${(world.time - landedAt).toFixed(2)}s; HP ${state.combat.hp}/5. Not a browser playtest.`);
    } finally { world.destroy(); }
  });
}
