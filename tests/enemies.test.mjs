import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';

const floor = { id: 'floor', x: 800, y: 720, w: 1600, h: 200 };
const makeWorld = (enemies, options = {}) => new PhysicsWorld(Matter, {
  id: 'defence-fixture', width: 1600, height: 900, spawn: { x: 200, y: 564 },
  solids: [floor], enemies, ...options,
});

function simulate(world, frames, input = () => ({}), done = () => false) {
  const events = [];
  let state = world.getState();
  for (let frame = 0; frame < frames && !state.dead && !state.won && !done(state); frame++) {
    state = world.update(1 / 60, input(state, frame));
    events.push(...state.events);
  }
  return { state, events };
}

test('a walking machine warns at a captured position before its physical charge begins', () => {
  const world = makeWorld([{ id: 'walker', kind: 'walker', x: 420, y: 599, floorY: 620, left: 270, right: 550 }]);
  try {
    let result = simulate(world, 180, () => ({}), state => !!state.enemies[0].warning);
    assert.equal(result.state.enemies[0].warning.kind, 'charge');
    const captured = result.state.enemies[0].warning.toX;
    result = simulate(world, 12, () => ({ move: -1 }));
    assert.equal(result.state.enemies[0].warning.toX, captured, 'the warning does not secretly track a dodging player');
    assert.ok(result.state.player.x < captured);
    assert.equal(result.state.combat.hp, 5, 'the warning itself does not damage the player');
    simulate(world, 120, () => ({ move: -1 }), state => state.enemies[0].state === 'charge');
    result = simulate(world, 10, () => ({ move: -1 }));
    assert.ok(world.bodyById.get('walker').velocity.x * 60 < -100, 'the motor accelerates a real contact body into the warned lane');
    assert.ok(result.state.enemies[0].x < 420);
  } finally { world.destroy(); }
});

test('ordinary movement and a held wrench attack disable a walking machine through contact', () => {
  const world = makeWorld([{ id: 'walker', kind: 'walker', x: 410, y: 599, floorY: 620, left: 340, right: 500 }]);
  try {
    const result = simulate(world, 480, () => ({ move: 1, attack: true }), state => state.enemies[0].defeated);
    assert.equal(result.state.enemies[0].defeated, true);
    assert.equal(result.state.dead, false);
    assert.ok(result.events.some(event => event.type === 'enemyHit' && event.kind === 'melee'));
    assert.ok(result.events.some(event => event.type === 'enemyDefeated'));
    assert.equal(world.combat.targets.has('walker'), false);
  } finally { world.destroy(); }
});

test('a distant turret can be disabled by returning its own visible projectile without a melee hit', () => {
  const world = makeWorld([{ id: 'turret', kind: 'turret', x: 700, y: 591, floorY: 620 }], { spawn: { x: 300, y: 564 } });
  try {
    const result = simulate(world, 900, state => ({
      attack: state.combat.projectiles.some(shot => shot.team === 'enemy' && shot.x > state.player.x && Math.abs(shot.x - state.player.x) < 105 && Math.abs(shot.y - state.player.y) < 60),
    }), state => state.enemies[0].defeated);
    assert.equal(result.state.enemies[0].defeated, true);
    assert.equal(result.state.combat.hp, 5);
    assert.ok(result.events.some(event => event.type === 'parry'));
    assert.ok(result.events.some(event => event.type === 'enemyHit' && event.kind === 'reflected'));
    assert.equal(result.events.some(event => event.type === 'enemyHit' && event.kind === 'melee'), false);
  } finally { world.destroy(); }
});

test('a drone commits to its warning line and descends into a reachable recovery window', () => {
  const world = makeWorld([{ id: 'drone', kind: 'drone', x: 500, y: 495, floorY: 620, left: 300, right: 620 }], { spawn: { x: 300, y: 564 } });
  try {
    let result = simulate(world, 180, () => ({}), state => !!state.enemies[0].warning);
    const target = { ...result.state.enemies[0].target };
    result = simulate(world, 12, () => ({ move: -1 }));
    assert.deepEqual(result.state.enemies[0].target, target);
    result = simulate(world, 240, state => ({ move: state.player.x > 190 ? -1 : 0 }), state => state.enemies[0].state === 'recover');
    assert.equal(result.state.enemies[0].vulnerable, true);
    result = simulate(world, 18);
    assert.ok(result.state.enemies[0].y > 560, 'the airborne defence descends within the wrench and jump reach');
    assert.equal(result.state.dead, false);
  } finally { world.destroy(); }
});

test('a real six-unit crate stops a supervisor charge and inflicts impact damage', () => {
  const world = makeWorld([{ id: 'warden', kind: 'warden', x: 550, y: 584, floorY: 620, left: 350, right: 700 }], {
    spawn: { x: 390, y: 564 }, props: [{ id: 'cargo', kind: 'crate', x: 450, y: 586, w: 64, h: 68, mass: 6 }],
  });
  try {
    const result = simulate(world, 360, () => ({}), state => state.enemies[0].hp < state.enemies[0].maxHp);
    const impact = result.events.find(event => event.type === 'cargoStrike');
    assert.ok(impact, 'cargo and the charging body must physically collide');
    assert.ok(impact.speed > 105);
    assert.equal(result.state.enemies[0].hp, 3);
    assert.equal(result.state.enemies[0].state, 'stunned');
    assert.equal(result.state.combat.hp, 5, 'the cargo absorbs the charge before it reaches the repairer');
    assert.equal(result.events.some(event => event.type === 'playerAttack'), false, 'the environmental solution uses no hidden attack input');
  } finally { world.destroy(); }
});

test('resting cargo does not repeatedly damage a machine without a material impact', () => {
  const world = makeWorld([{ id: 'warden', kind: 'warden', x: 550, y: 584, floorY: 620, activationX: 1400 }], {
    props: [{ id: 'cargo', kind: 'crate', x: 474, y: 586, w: 64, h: 68, mass: 6 }],
  });
  try {
    const result = simulate(world, 300);
    assert.equal(result.state.enemies[0].hp, 6);
    assert.equal(result.events.some(event => event.type === 'cargoStrike'), false);
  } finally { world.destroy(); }
});

test('touching an idle hostile body deals damage with shared immunity between contacts', () => {
  const world = makeWorld([{ id: 'idle-machine', kind: 'walker', x: 300, y: 599, floorY: 620, activationX: 1400 }]);
  try {
    const result = simulate(world, 110, () => ({ move: 1 }));
    const hits = result.events.filter(event => event.type === 'playerHit');
    assert.equal(result.state.enemies[0].state, 'idle', 'the machine need not begin an attack to be physically dangerous');
    assert.equal(result.state.enemies[0].active, false);
    assert.equal(result.state.enemies[0].contactDanger, true);
    assert.equal(result.state.combat.hp, 3);
    assert.equal(hits.length, 2, 'sustained contact cannot subtract health every physics frame');
    assert.ok(hits.every(event => event.source === 'idle-machine'));
    assert.equal(result.events.some(event => event.type === 'enemyAttack'), false);
  } finally { world.destroy(); }
});

test('the ground sensor alone does not turn a nearby machine into a damaging collision', () => {
  // A narrow test fixture lies below the material soles but inside the 7px
  // grounding probe. Its real body never touches the repairer capsule.
  const world = makeWorld([{ id: 'below-soles', kind: 'turret', x: 200, y: 622, w: 16, h: 2, activationX: 1400 }]);
  try {
    const result = simulate(world, 60);
    const body = world.bodyById.get('below-soles');
    const material = world.player.parts.find(part => part !== world.player && !part.isSensor);
    assert.ok(Matter.Query.collides(world.foot, [body]).length);
    assert.equal(Matter.Query.collides(material, [body]).length, 0);
    assert.equal(result.state.combat.hp, 5);
    assert.equal(result.events.some(event => event.type === 'playerHit'), false);
  } finally { world.destroy(); }
});

test('a guardian introduces its own mechanism briefly while all hostile attacks and player inputs are held', () => {
  const world = makeWorld([
    { id: 'warden', kind: 'warden', x: 550, y: 578, floorY: 620 },
    { id: 'nearby-turret', kind: 'turret', x: 850, y: 591, floorY: 620 },
  ], { spawn: { x: 390, y: 564 } });
  try {
    let result = simulate(world, 65, () => ({ move: 1, jump: true, attack: true, dash: true }));
    const guardian = result.state.enemies[0];
    assert.equal(guardian.intro.active, true);
    assert.equal(world.inputLocked, true);
    assert.ok(guardian.intro.progress > .5 && guardian.intro.progress < 1);
    assert.ok(guardian.intro.mechanic.includes('화물'));
    assert.ok(Math.abs(result.state.player.x - 390) < 2);
    assert.equal(result.state.combat.hp, 5);
    assert.equal(result.state.combat.projectiles.length, 0);
    assert.equal(result.events.filter(event => event.type === 'guardianIntro').length, 1);
    assert.equal(result.events.some(event => ['enemyAttack', 'playerAttack', 'playerDash', 'playerHit'].includes(event.type)), false);
    result = simulate(world, 30);
    assert.equal(result.state.enemies[0].intro.active, false);
    assert.equal(world.inputLocked, false);
    assert.deepEqual(world.enemies.exportState().introduced, ['warden']);
    assert.equal(result.events.some(event => event.type === 'guardianIntro'), false);
  } finally { world.destroy(); }
});

test('an unblocked supervisor charge stamps a low wave, while cargo interruption prevents that follow-up', () => {
  const world = makeWorld([{ id: 'warden', kind: 'warden', x: 550, y: 578, floorY: 620, left: 330, right: 720 }], { spawn: { x: 390, y: 564 } });
  try {
    const result = simulate(world, 600, state => ({ move: state.enemies[0].warning && state.player.x > 200 ? -1 : 0 }), state => state.combat.projectiles.some(shot => shot.kind === 'shockwave'));
    const wave = result.state.combat.projectiles.find(shot => shot.kind === 'shockwave');
    assert.ok(wave, 'the supervisor has a distinct ground attack after its physical charge');
    assert.equal(wave.reflectable, false);
    assert.ok(wave.y > 595 && wave.y < 620, 'jumping clears the low travelling wave');
    assert.ok(result.events.some(event => event.type === 'guardianSlam'));
    assert.equal(result.state.enemies[0].shielded, true, 'ordinary recovery does not silently remove its frontal armour');
    assert.equal(result.state.combat.hp, 5, 'moving out of the captured charge lane is a fair response');
  } finally { world.destroy(); }

  const braced = makeWorld([{ id: 'warden', kind: 'warden', x: 550, y: 578, floorY: 620, left: 350, right: 700 }], {
    spawn: { x: 390, y: 564 }, props: [{ id: 'cargo', kind: 'crate', x: 450, y: 586, w: 64, h: 68, mass: 6 }],
  });
  try {
    const result = simulate(braced, 360, () => ({}), state => state.enemies[0].state === 'stunned');
    assert.equal(result.state.enemies[0].vulnerable, true);
    assert.equal(result.state.enemies[0].contactDanger, false, 'the visibly jammed guardian is safe to counterattack at close range');
    assert.equal(result.events.some(event => event.type === 'guardianSlam'), false);
    assert.equal(result.state.combat.projectiles.some(shot => shot.kind === 'shockwave'), false);
  } finally { braced.destroy(); }
});

test('returning the observatory fan breaks two real shield charges before its core is fully exposed', () => {
  const world = makeWorld([{ id: 'observer', kind: 'observer', x: 650, y: 495, floorY: 620, left: 360, right: 740 }], { spawn: { x: 300, y: 564 } });
  try {
    let sawFan = false, sawOneShield = false, sawExposed = false;
    const result = simulate(world, 1800, state => {
      const enemy = state.enemies[0], dx = enemy.x - state.player.x;
      const shots = state.combat.projectiles.filter(shot => shot.team === 'enemy');
      if (shots.length >= 3) sawFan = true;
      if (enemy.shieldCharges === 1 && enemy.shielded) sawOneShield = true;
      if (!enemy.shieldCharges && enemy.vulnerable) sawExposed = true;
      const shot = shots.sort((a, b) => Math.abs(a.x - state.player.x) - Math.abs(b.x - state.player.x))[0];
      let move = Math.abs(dx) > 220 ? Math.sign(dx) : 0;
      if (shot && Math.abs(shot.x - state.player.x) < 120) move = Math.sign(shot.x - state.player.x) * .01;
      const jump = enemy.warning?.kind === 'dive' && enemy.warning.progress > .55 && state.player.grounded;
      return { move, jump, attack: !!shot && Math.abs(shot.x - state.player.x) < 105 && Math.abs(shot.y - state.player.y) < 70 };
    }, state => state.enemies[0].defeated);
    assert.equal(sawFan, true);
    assert.equal(sawOneShield, true);
    assert.equal(sawExposed, true);
    assert.ok(result.events.some(event => event.type === 'guardianShield' && event.remaining === 1));
    assert.ok(result.events.some(event => event.type === 'guardianShield' && event.remaining === 0));
    assert.equal(result.events.some(event => event.type === 'enemyHit' && event.kind === 'melee'), false, 'its own returned cogs are a complete alternative to close combat');
    assert.equal(result.state.enemies[0].defeated, true);
    assert.equal(result.state.dead, false);
  } finally { world.destroy(); }
});

test('an actual descending sole contact destroys a soft head and rebounds at every display rate', () => {
  for (const hz of [30, 60, 120]) {
    const world = makeWorld([{ id: 'soft-head', kind: 'walker', x: 420, y: 599, floorY: 620, activationX: 1500 }], { spawn: { x: 420, y: 420 } });
    try {
      const events = [];
      let state = world.getState();
      for (let n = 0; n < hz && !events.some(event => event.type === 'enemyStomp'); n++) {
        state = world.update(1 / hz);
        events.push(...state.events);
      }
      assert.equal(state.enemies[0].defeated, true, `${hz} Hz: downward material contact, with no attack input, defeats the soft machine`);
      assert.equal(state.combat.hp, 5);
      assert.ok(state.player.vy < -400, 'stomping produces a physical rebound, not just an animation');
      assert.equal(events.filter(event => event.type === 'enemyStomp').length, 1);
      assert.equal(events.find(event => event.type === 'enemyStomp').kind, 'kill');
      assert.equal(events.some(event => event.type === 'playerHit'), false);
      assert.equal(events.some(event => event.type === 'playerAttack'), false);
    } finally { world.destroy(); }
  }
});

test('spikes and live rotors punish a downward contact instead of treating every enemy as a platform', () => {
  for (const [kind, h, topArmor] of [['turret', 58, 'spikes'], ['drone', 38, 'blade'], ['observer', 76, 'blade']]) {
    const world = makeWorld([{ id: 'dangerous-head', kind, x: 420, y: 620 - h / 2, floorY: 620, activationX: 1500 }], { spawn: { x: 420, y: 420 } });
    try {
      const result = simulate(world, 90, () => ({}), state => state.combat.hp < 5);
      assert.equal(result.state.enemies[0].topArmor, topArmor);
      assert.equal(result.state.enemies[0].topDanger, true);
      assert.equal(result.state.enemies[0].hp, result.state.enemies[0].maxHp);
      assert.equal(result.state.combat.hp, 4);
      assert.equal(result.events.some(event => event.type === 'enemyStomp'), false);
    } finally { world.destroy(); }
  }
});

test('a descending sole landing near the edge of a soft head still counts as a stomp', () => {
  const world = makeWorld([{ id: 'edge-head', kind: 'walker', x: 420, y: 599, floorY: 620, activationX: 1500 }], { spawn: { x: 442, y: 420 } });
  try {
    const result = simulate(world, 90, () => ({}), state => state.enemies[0].defeated || state.combat.hp < 5);
    assert.equal(result.state.enemies[0].defeated, true, 'a real top contact with half the sole supported does not require the player centre to be over the cap centre');
    assert.equal(result.state.combat.hp, 5);
    assert.ok(result.events.some(event => event.type === 'enemyStomp'));
    assert.ok(result.state.player.vy < -400);
  } finally { world.destroy(); }
});

test('the folded observer accepts a stomp on its central cap, while its outer wing remains a body contact', () => {
  for (const [x, safe] of [[420, true], [475, false]]) {
    const world = makeWorld([{ id: 'folded-observer', kind: 'observer', x: 420, y: 582, floorY: 620, activationX: 1500 }], { spawn: { x, y: 420 } });
    try {
      // Start this collision fixture at the legitimate post-shield recovery
      // state; the complete reflected-shot shield route is tested separately.
      const unit = world.enemies.units[0];
      unit.shieldCharges = 0; unit.state = 'recover'; unit.stateDuration = 3;
      const result = simulate(world, 90, () => ({}), state => state.enemies[0].hp < 6 || state.combat.hp < 5);
      assert.equal(result.state.enemies[0].stompWidth, 68);
      assert.equal(result.events.some(event => event.type === 'enemyStomp'), safe);
      assert.equal(result.state.enemies[0].hp, safe ? 4 : 6);
      assert.equal(result.state.combat.hp, safe ? 5 : 4);
      if (safe) assert.ok(result.state.player.vy < -400);
    } finally { world.destroy(); }
  }
});

test('jumping into the underside of a safe head is contact damage, never a stomp', () => {
  const world = makeWorld([{ id: 'underside', kind: 'turret', x: 420, y: 490, floorY: 620, activationX: 1500, topArmor: 'soft', stompable: true, stompBehavior: 'kill' }], { spawn: { x: 420, y: 570 } });
  try {
    simulate(world, 30);
    const result = simulate(world, 90, () => ({ jump: true }), state => state.combat.hp < 5);
    assert.equal(result.state.combat.hp, 4);
    assert.equal(result.state.enemies[0].hp, 2);
    assert.equal(result.events.some(event => event.type === 'enemyStomp'), false);
  } finally { world.destroy(); }
});

test('a supervisor head stomp opens armour and rebounds without becoming an endless HP attack', () => {
  const world = makeWorld([{ id: 'supervisor-cap', kind: 'warden', x: 420, y: 578, floorY: 620, activationX: 1500 }], { spawn: { x: 420, y: 420 } });
  try {
    const first = simulate(world, 90, () => ({}), state => state.enemies[0].state === 'stunned');
    const guardian = world.enemies.units[0], jamEnd = guardian.jammedUntil;
    assert.equal(first.state.combat.hp, 5);
    assert.equal(first.state.enemies[0].vulnerable, true);
    assert.equal(first.state.enemies[0].hp, 6, 'the pressure cap opens the armour for a follow-up rather than removing guardian HP');
    assert.ok(first.state.player.vy < -400);
    const bounce = simulate(world, 48);
    assert.ok(bounce.events.some(event => event.type === 'enemyStomp' && event.kind === 'bounce'));
    assert.equal(guardian.jammedUntil, jamEnd, 'a second bounce inside the opening cannot keep extending its stun');
    assert.equal(guardian.hp, 6);
  } finally { world.destroy(); }
});

test('a wrench hit moves a real machine and preserves the hit direction, strength and brief recoil', () => {
  const world = makeWorld([{ id: 'recoil-machine', kind: 'walker', x: 300, y: 599, floorY: 620, hp: 4, activationX: 1500 }], { spawn: { x: 220, y: 570 } });
  try {
    simulate(world, 30);
    const result = simulate(world, 20, () => ({ attackPressed: true }), state => state.enemies[0].hp < 4);
    const hit = result.events.find(event => event.type === 'enemyHit');
    assert.equal(hit.hitKind, 'melee'); assert.equal(hit.direction, 1); assert.equal(hit.combo, 1);
    assert.ok(hit.strength >= 1); assert.ok(hit.knockback.x > 100);
    const body = world.enemies.units[0].body, x = body.position.x;
    assert.ok(body.velocity.x > 2, 'the hit has an actual outward body velocity');
    const after = simulate(world, 5);
    assert.ok(body.position.x > x + 8);
    assert.equal(after.state.enemies[0].state, 'stunned');
    assert.equal(after.state.enemies[0].contactDanger, false);
  } finally { world.destroy(); }
});

test('guardian guidance follows the real cargo interruption and counts down only the reachable opening', () => {
  const world = makeWorld([{ id: 'guided-warden', kind: 'warden', x: 550, y: 578, floorY: 620, left: 350, right: 700 }], {
    spawn: { x: 390, y: 564 }, props: [{ id: 'cargo', kind: 'crate', x: 450, y: 586, w: 64, h: 68, mass: 6 }],
  });
  try {
    let result = simulate(world, 360, () => ({}), state => state.enemies[0].state === 'windup');
    assert.equal(result.state.enemies[0].cue.kind, 'brace');
    assert.equal(result.state.enemies[0].cue.weakPoint, null, 'a warning must not imply the closed armour is already vulnerable');
    result = simulate(world, 240, () => ({}), state => state.enemies[0].vulnerable);
    const guardian = result.state.enemies[0], opening = guardian.cue;
    assert.equal(opening.kind, 'opening');
    assert.equal(guardian.contactDanger, false);
    assert.equal(guardian.hp, 3, 'the cue changes because the real crate absorbed the rush');
    assert.ok(opening.remaining > 1.5);
    assert.equal(opening.weakPoint.x, guardian.x);
    assert.equal(opening.weakPoint.y, guardian.y);
    assert.ok(result.events.some(event => event.type === 'guardianOpening' && event.reason === 'cargo'));
    const later = simulate(world, 20).state.enemies[0].cue;
    assert.ok(later.remaining < opening.remaining);
    assert.ok(later.progress < opening.progress);
    assert.equal(world.getState().combat.hp, 5);
  } finally { world.destroy(); }
});

test('one physically returned cog remains shield progress after the observatory firing recovery', () => {
  const world = makeWorld([{ id: 'shield-memory', kind: 'observer', x: 650, y: 495, floorY: 620, left: 360, right: 740 }], { spawn: { x: 300, y: 564 } });
  try {
    // Begin at a legitimate shot, then send one already-returned cog through
    // the shared projectile solver. The test observes a full recovery cycle,
    // rather than setting shield flags or calling the hit callback directly.
    let result = simulate(world, 480, () => ({}), state => state.enemies[0].state === 'fire');
    const guardian = result.state.enemies[0];
    world.combat.spawnProjectile({ ownerId: guardian.id, team: 'player', x: guardian.x - 135, y: guardian.y, vx: 620, vy: 0, kind: 'cog', damage: 2 });
    result = simulate(world, 100, () => ({}), state => state.enemies[0].shieldCharges === 1);
    assert.equal(result.state.enemies[0].shieldCharges, 1);
    assert.equal(result.state.enemies[0].shielded, true);
    result = simulate(world, 360, () => ({}), state => state.enemies[0].state === 'patrol');
    assert.equal(result.state.enemies[0].state, 'patrol');
    assert.equal(result.state.enemies[0].shieldCharges, 1, 'ordinary firing recovery cannot erase a successfully returned shot');
    assert.ok(result.state.enemies[0].cue.detail.includes('1'));
    assert.equal(result.state.dead, false);
  } finally { world.destroy(); }
});
