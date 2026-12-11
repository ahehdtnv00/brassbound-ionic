import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

const track = JSON.parse(readFileSync(new URL('../music/boss-beats.json', import.meta.url), 'utf8'));
const authored = LEVELS.find(level => level.id === 'engine');
const arena = (dialogue = false) => ({ ...authored, cinematics: dialogue ? authored.cinematics : undefined, boss: { ...authored.boss, ...track, musicDuration: track.duration } });
const choices = { 1: ['slam', 'volley', 'slam', 'sweep', 'vent'], 2: ['barrage', 'orbit', 'barrage', 'dive'], 3: ['debris', 'orbit', 'storm', 'dive'] };
function advance(world, seconds, input = {}, hz = 120) {
  const events = [];
  for (let frame = 0; frame < seconds * hz && !world.dead && !world.won; frame++) {
    const controls = typeof input === 'function' ? input(world.getState()) : input;
    events.push(...world.update(1 / hz, { ...controls, musicTime: world.time + 1 / hz }).events);
  }
  return events;
}
// These isolated fixtures position the actors for collision/budget assertions.
// The complete route at the bottom never assigns positions, HP, phases or time.
function fixture(phase = 1, difficulty = 'normal') {
  const world = new PhysicsWorld(Matter, arena(), { difficulty, runState: { bossProgress: { engine: phase } } });
  if (phase === 1) world.interactNear();
  world.boss._clearAttacks(); world.boss.nextPatternBeat = Infinity;
  return world;
}
function stand(world, x) {
  const shape = world.player.parts.find(part => part !== world.player && !part.isSensor);
  Matter.Body.translate(world.player, { x: x - world.player.position.x, y: world.boss.combatFloorY - shape.bounds.max.y - .1 });
  Matter.Body.setVelocity(world.player, { x: 0, y: 0 });
}
function start(world, pattern) {
  world.boss.patternIndex = choices[world.boss.phase].indexOf(pattern) - 1;
  world.boss._startPattern(Math.max(0, world.boss.beatIndex) + 1);
}

function combatControls(world, state, memory = {}) {
  const boss = state.boss, player = state.player;
  let goal = 835, jump = false, dash = false, attack = false, interactPressed = boss.stage === 'intro';
  if (boss.attackState === 'warning' && memory.patternBeat !== world.boss.patternBeat) {
    memory.patternBeat = world.boss.patternBeat;
    memory.side = player.x < 900 ? 1 : -1;
  }
  if (['shell', 'heart', 'crown'].includes(boss.stage)) {
    if (boss.attackState === 'warning' || boss.attackState === 'active') goal = memory.side > 0 ? 1000 : 800;
    if (boss.core.open) {
      goal = boss.core.x + (player.x < boss.core.x ? -62 : 62); attack = true;
      if (['heart', 'crown'].includes(boss.stage)) {
        // A recovery may finish while the boss is still below the deck. Do
        // not immediately walk back into that pit to chase its open core.
        const deck = world.boss.centralDeck;
        goal = Math.max(deck.x - deck.w / 2 + 35, Math.min(deck.x + deck.w / 2 - 35, goal));
      }
    }
    if (boss.pattern === 'sweep' && boss.pistons.some(piston => piston.state === 'sweeping' && Math.abs(player.x - piston.x) < 230) && player.grounded) jump = true;
    if (boss.pattern === 'vent' && boss.attackState !== 'recover') goal = boss.steamJets[0]?.x < 900 ? 1050 : 750;
    if (boss.pattern === 'debris' && boss.safeLanes.length && boss.attackState !== 'recover') goal = boss.safeLanes.find(lane => lane.x > 900)?.x ?? 1044;
    if (['heart', 'crown'].includes(boss.stage)) {
      const floor = boss.stage === 'heart' ? 520 : 390;
      if (memory.climbing?.stage !== boss.stage) memory.climbing = null;
      if (!memory.climbing && player.y > floor + 25) memory.climbing = { stage: boss.stage, side: player.x < 900 ? 0 : 1, mode: 'board' };
      if (memory.climbing) {
        const route = memory.climbing, lift = boss.arena.lifts[route.side], top = lift.y - lift.h / 2;
        const aboard = player.grounded && world._standsOn(world.player, world.bodyById.get(lift.id));
        // Passing through the underside is not a landing. Stay over the lift
        // until actually supported, ride it, then jump toward the upper deck.
        // The former y-only shortcut hopped on every contact and walked off
        // mid-jump; the solid underside happened to interrupt those hops.
        goal = lift.x; attack = false;
        if (route.mode === 'board' && !aboard && player.grounded && Math.abs(player.x - lift.x) < 75 && top > player.y - 100) jump = true;
        if (aboard && top <= floor + 20) { route.mode = 'return'; jump = true; }
        if (route.mode === 'return') {
          goal = route.side === 0 ? 800 : 1000;
          if (player.grounded && world._standsOn(world.player, world.boss.centralDeck.body)) memory.climbing = null;
          else if (player.y > floor + 70) route.mode = 'board';
        }
      }
    }
  }
  if (['heart', 'crown'].includes(boss.stage) && boss.attackState === 'active' && ['orbit', 'dive'].includes(boss.pattern) && Math.abs(player.x - boss.x) < 140 && Math.abs(player.y - boss.y) < 160 && state.combat.dash.ready) {
    dash = true; goal = player.x + (player.x < boss.x ? 220 : -220);
  }
  const wave = state.combat.projectiles.find(shot => shot.kind === 'shockwave' && shot.team === 'enemy' && Math.abs(shot.x - player.x) < 145 && (shot.x - player.x) * shot.vx < 0);
  if (wave && player.grounded) jump = true;
  if (boss.stage === 'finisher') { goal = boss.interaction.x; interactPressed = boss.interaction.inRange; }
  if (boss.defeated) goal = 1700;
  const move = Math.abs(goal - player.x) > 10 ? Math.sign(goal - player.x) : .001 * Math.sign(boss.core.x - player.x);
  return { move, jump, dashPressed: dash, attack, interactPressed };
}

test('every complete attack leaves a limited recovery opening without powered machinery', () => {
  for (const [phase, patterns] of Object.entries(choices)) for (const pattern of new Set(patterns)) {
    const world = fixture(Number(phase), 'hard');
    try {
      stand(world, 835); advance(world, .1); start(world, pattern);
      let state = world.getState(); const memory = {}, events = [];
      for (let frame = 0; frame < 10 * 120 && !state.boss.core.open && !state.dead; frame++) {
        const input = combatControls(world, state, memory); input.attack = false;
        state = world.update(1 / 120, { ...input, musicTime: world.time + 1 / 120 }); events.push(...state.events);
      }
      assert.equal(state.dead, false, `${phase}/${pattern}: approach survives`);
      assert.equal(state.boss.core.open, true, `${phase}/${pattern}: an unpowered recovery must be attackable`);
      assert.equal(state.boss.vulnerability.reason, 'recovery');
      assert.equal(state.boss.vulnerability.budget, Number(phase) === 3 ? 1 : 2);
      assert.equal(state.boss.contactDanger, false);
      assert.ok(state.boss.vulnerability.remaining > 1.7, `${phase}/${pattern}: even hard retains an approach and attack interval`);
      assert.equal(events.some(event => event.type === 'bossMechanism'), false, `${phase}/${pattern}: no machinery opened this window`);
      // Budget assertions are isolated from a new, separately earned plate
      // charge if the dodge has left the player standing at its edge.
      if (Number(phase) === 3) stand(world, 900);
      const hp = world.boss.hp, serial = world.boss.exposureSerial, deadline = world.boss.exposureUntil, budget = state.boss.vulnerability.budget;
      for (let hit = 0; hit < budget; hit++) {
        if (hit) advance(world, .45);
        assert.equal(world.boss._receiveHit(1, { kind: 'melee' }), true);
      }
      assert.equal(world.boss.hp, hp - budget); assert.equal(world.boss.core.open, false);
      advance(world, .45); world.boss._recover(world.boss.nextPatternBeat);
      assert.equal(world.boss._receiveHit(1, { kind: 'melee' }), false, `${phase}/${pattern}: a second recovery callback cannot refill the same attack budget`);
      assert.equal(world.boss.exposureSerial, serial); assert.equal(world.boss.exposureUntil, deadline);
    } finally { world.destroy(); }
  }
});

test('the lowered shell carriage accepts all three grounded wrench poses from either side', () => {
  for (const x of [835, 965]) {
    const world = fixture();
    try {
      stand(world, x); world.boss._expose(6); advance(world, .45);
      assert.ok(Math.abs(world.boss.core.y - (world.boss.baseFloorY - 60)) < 2);
      const events = [];
      for (let hit = 0; hit < 3; hit++) {
        assert.equal(world.grounded, true);
        events.push(...advance(world, .13, { attackPressed: true, move: x < 900 ? .001 : -.001 }));
        events.push(...advance(world, .42));
      }
      assert.deepEqual(events.filter(event => event.type === 'meleeHit' && event.id === world.boss.core.id).map(event => event.combo), [1, 2, 3]);
      assert.equal(world.boss.shellHp, 3); assert.equal(world.boss.core.open, false);
      assert.equal(world.grounded, true); assert.equal(world.combat.hp, 5);
      assert.equal(world.boss.feedLocks.some(lock => lock.charged), false);
    } finally { world.destroy(); }
  }
});

test('a real returned cog interrupts closed armour once and cannot reopen or damage twice', () => {
  for (const phase of [1, 2, 3]) {
    const world = fixture(phase);
    try {
      stand(world, phase === 1 ? 700 : 825);
      if (world.boss.heartBody) {
        Matter.Body.setPosition(world.boss.heartBody, { x: 1000, y: world.boss.combatFloorY - 110 });
        Matter.Body.setVelocity(world.boss.heartBody, { x: 0, y: 0 });
        world.boss.heartTarget = { ...world.boss.heartBody.position };
      }
      advance(world, .1); start(world, phase === 1 ? 'volley' : phase === 2 ? 'barrage' : 'storm');
      const before = world.boss.hp, events = []; let reflectedHit = null;
      for (let frame = 0; frame < 7 * 120 && !reflectedHit && !world.dead; frame++) {
        const state = world.getState(), p = state.player;
        const incoming = state.combat.projectiles.some(shot => shot.team === 'enemy' && shot.reflectable && Math.abs(shot.x - p.x) < 125 && Math.abs(shot.y - p.y) < 80 && (shot.x - p.x) * shot.vx < 0);
        const after = world.update(1 / 120, { move: .001, attackPressed: incoming && state.combat.attackCooldown < .03, musicTime: world.time + 1 / 120 });
        events.push(...after.events); reflectedHit = after.events.find(event => event.type === 'bossHit' && event.method === 'reflected');
      }
      assert.ok(reflectedHit, `phase ${phase}: an actually parried boss projectile returns to the armour`);
      const parry = events.find(event => event.type === 'parry'); assert.ok(parry);
      assert.equal(world.boss.hp, before - 2); assert.equal(world.boss.exposureReason, 'reflection');
      assert.equal(world.boss.patternInterrupted, true); assert.equal(world.boss.getState().contactDanger, false);
      assert.equal(world.combat.projectiles.length, 0, 'the interrupt removes the returned shot and the rest of its volley');
      assert.equal(world.boss.burstBeats.length, 0);
      const serial = world.boss.exposureSerial, deadline = world.boss.exposureUntil;
      advance(world, .45);
      assert.equal(world.boss._receiveHit(2, { kind: 'reflected', sourceId: world.boss.core.id, attackId: parry.id }), false, 'the consumed physical projectile cannot be accepted a second time');
      assert.equal(world.boss.hp, before - 2); assert.equal(world.boss.exposureSerial, serial); assert.equal(world.boss.exposureUntil, deadline);
    } finally { world.destroy(); }
  }
});

test('only an actual boss-owned return can turn closed armour into a counterattack window', () => {
  const world = fixture(2);
  try {
    start(world, 'barrage'); const serial = world.boss.exposureSerial;
    assert.equal(world.boss._receiveHit(2, { kind: 'reflected', sourceId: 'other-enemy', attackId: 'foreign' }), false);
    assert.equal(world.boss._receiveHit(1, { kind: 'melee' }), false);
    assert.equal(world.boss._receiveHit(1, { kind: 'grapple' }), false);
    assert.equal(world.boss.hp, 8); assert.equal(world.boss.core.open, false); assert.equal(world.boss.exposureSerial, serial);
  } finally { world.destroy(); }
});

test('last recovery hits enter each protected transition exactly once without spilling damage into the next phase', () => {
  for (const phase of [1, 2, 3]) {
    const world = fixture(phase);
    try {
      if (phase === 3) stand(world, 600);
      world.boss.hp = 1;
      world.boss._expose(3, { reason: 'recovery', budget: phase === 3 ? 1 : 2 });
      assert.equal(world.boss._receiveHit(1, { kind: 'melee', attackId: 'last-swing' }), true);
      assert.equal(world.boss.stage, phase === 1 ? 'hatching' : phase === 2 ? 'ascending' : 'finisher');
      assert.equal(world.boss.hp, 0); assert.equal(world.boss.core.open, false); assert.equal(world.boss.defeated, false);
      advance(world, .5);
      assert.equal(world.boss._receiveHit(2, { kind: 'reflected', sourceId: world.boss.core.id, attackId: 'late-shot' }), false);
      assert.equal(world.boss.hp, 0);
      if (phase < 3) {
        advance(world, 3);
        assert.equal(world.boss.phase, phase + 1); assert.equal(world.boss.hp, world.boss.maxHp);
        assert.equal(world.boss.core.open, false); assert.equal(world.combat.hp, 5);
      } else assert.equal(world.interactNear(), false, 'HP zero still needs the real reachable breaker');
    } finally { world.destroy(); }
  }
});

for (const difficulty of ['easy', 'normal', 'hard']) test(`${difficulty}: normal controls finish all three stages from half HP without machinery, reflection or supplies`, t => {
  const world = new PhysicsWorld(Matter, arena(true), { difficulty, runState: { hp: 2.5, maxHp: 5, inventory: { repairKits: 0, capacitors: 0 } } });
  try {
    let state = world.getState(), wasCinematic = false; const events = [], memory = {};
    for (let frame = 0; frame < 100 * 60 && !state.dead && !state.won; frame++) {
      const cinematic = !!state.cinematic;
      if (cinematic) world.skipCinematic();
      state = world.update(1 / 60, { ...(cinematic || wasCinematic ? {} : combatControls(world, state, memory)), musicTime: world.time + 1 / 60 });
      wasCinematic = cinematic; events.push(...state.events);
    }
    assert.equal(state.won, true, `${state.boss.stage}, boss HP ${state.boss.hp}, player HP ${state.combat.hp}`);
    assert.equal(state.dead, false); assert.ok(state.combat.hp > 0 && state.combat.hp <= 2.5);
    assert.equal(events.some(event => ['bossMechanism', 'repair', 'heal', 'parry'].includes(event.type)), false);
    const hits = events.filter(event => event.type === 'bossHit');
    assert.equal(hits.length, 20); assert.ok(hits.every(event => event.method === 'melee' && event.damage === 1));
    assert.deepEqual([...new Set(hits.map(event => event.phase))], [1, 2, 3]);
    assert.deepEqual(events.filter(event => event.type === 'cinematicEnd').map(event => event.id), ['engine-intro', 'engine-phase-2', 'engine-phase-3']);
    assert.ok(events.some(event => event.type === 'bossMotion' && event.action === 'return'));
    assert.ok(events.some(event => event.type === 'bossDebris' && event.action === 'impact'));
    assert.ok(events.some(event => event.type === 'bossFinish' && event.action === 'triggered'));
    assert.equal(events.filter(event => event.type === 'bossDefeated').length, 1);
    t.diagnostic(`Input-only, no machinery: ${world.time.toFixed(2)}s; HP ${state.combat.hp}/5; 20 material wrench hits. Not a browser playtest.`);
  } finally { world.destroy(); }
});
