// Shared combat: real Matter bodies, one health/invulnerability clock, and
// identical wrench/parry rules for ordinary machines and the final encounter.
import { getPlayerStrike } from './game-player-motion.js?v=5.2.0';
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;

export class CombatSystem {
  constructor(world) {
    this.world = world; this.M = world.M;
    this.maxHp = clamp(Math.round(finite(world.level.playerMaxHp, 5)), 1, 12);
    this.hp = this.maxHp; this.invulnerableUntil = 0;
    this.inventory = { repairKits: 0, capacitors: 0, parts: 0 };
    this.restoreResources(world.entryRunState);
    this.targets = new Map(); this.projectiles = [];
    this.attack = null; this.attackSerial = 0; this.projectileSerial = 0;
    this.combo = 0; this.lastAttackAt = -Infinity;
    this.attackCooldown = 0; this.dashCooldown = 0; this.dashRemaining = 0;
    this.dashDirection = 1; this.airDashUsed = false;
    this.attackQueued = false; this.dashQueued = false;
    this.attackHeld = false; this.dashHeld = false;
    this.attackFacing = null; this.queuedAttackFacing = null;
    this.lastAttackPressed = false; this.lastDashPressed = false;
    this.lastRepairPressed = false;
  }

  addTarget(target) {
    if (!target?.id || !target.body || typeof target.onHit !== 'function') return false;
    this.targets.set(target.id, target); return true;
  }
  removeTarget(id) { this.targets.delete(id); }
  clearInputState() {
    this.attackQueued = false; this.dashQueued = false;
    this.attackHeld = false; this.dashHeld = false; this.attackFacing = null; this.queuedAttackFacing = null;
    this.lastAttackPressed = false; this.lastDashPressed = false; this.lastRepairPressed = false;
  }
  cancelQueuedPointerAttack() {
    if (this.queuedAttackFacing == null) return false;
    this.attackQueued = false; this.queuedAttackFacing = null;
    return true;
  }
  queueInput(input) {
    if (this.world.level.escape) { input = { ...input, dash: false, dashPressed: false }; this.dashQueued = false; this.dashHeld = false; this.lastDashPressed = false; }
    this.attackFacing = Number.isFinite(input.attackFacing) && input.attackFacing !== 0 ? Math.sign(input.attackFacing) : null;
    if (input.repairPressed && !this.lastRepairPressed) this.useRepairKit();
    this.lastRepairPressed = !!input.repairPressed;
    if (this.world.inputLocked) return;
    if (input.attackPressed && !this.lastAttackPressed) { this.attackQueued = true; this.queuedAttackFacing = this.attackFacing; }
    if (input.dashPressed && !this.lastDashPressed) this.dashQueued = true;
    if (input.attack && !this.attackHeld) { this.attackQueued = true; this.queuedAttackFacing = this.attackFacing; }
    if (input.dash && !this.dashHeld) this.dashQueued = true;
    this.lastAttackPressed = !!input.attackPressed; this.lastDashPressed = !!input.dashPressed;
    this.attackHeld = !!input.attack; this.dashHeld = !!input.dash;
  }

  beforeStep(dt, move) {
    if (this.world.level.escape) { this.dashQueued = false; this.dashHeld = false; this.dashRemaining = 0; }
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.dashRemaining = Math.max(0, this.dashRemaining - dt);
    if (this.world.grounded) this.airDashUsed = false;
    if (this.dashQueued) {
      this.dashQueued = false;
      if (this.dashCooldown <= 0 && (this.world.grounded || !this.airDashUsed)) {
        this.dashDirection = Math.sign(move) || this.world.facing;
        this.dashRemaining = .18; this.dashCooldown = this.world.difficulty.dashCooldown;
        this.airDashUsed = !this.world.grounded; this.attack = null;
        this.invulnerableUntil = Math.max(this.invulnerableUntil, this.world.time + .20);
        this.world.releaseGrapple();
        this.world._emit('playerDash', { x: this.world.player.position.x, y: this.world.player.position.y, direction: this.dashDirection, duration: .18 });
      }
    }
    if (this.dashRemaining > 0) {
      this.M.Body.setVelocity(this.world.player, { x: this.dashDirection * 12.5, y: this.world.player.velocity.y });
    } else if ((this.attackQueued || this.attackHeld) && this.attackCooldown <= 0) {
      const deliberatePress = this.attackQueued;
      const attackFacing = (deliberatePress ? this.queuedAttackFacing : this.attackFacing) || Math.sign(move) || this.world.facing;
      this.attackQueued = false; this.attackCooldown = .34;
      this.queuedAttackFacing = null;
      this.combo = this.world.time - this.lastAttackAt <= .75 ? this.combo % 3 + 1 : 1;
      this.lastAttackAt = this.world.time;
      const combo = this.combo, style = ['swing', 'backhand', 'kick'][combo - 1], power = [1, 1.15, 1.4][combo - 1];
      // The finishing swing has more reach and physical shove, not extra HP
      // damage. Boss exposure budgets and armour mechanisms remain intact.
      this.attack = { id: ++this.attackSerial, age: 0, duration: combo === 3 ? .31 : .28, facing: attackFacing, range: [84, 88, 82][combo - 1], height: 76, combo, style, power, airborne: !this.world.grounded, hits: new Set(), active: false, parryEligible: deliberatePress, parry: false, hitPause: 0, swingEmitted: false };
      this.attack.body = this.M.Bodies.rectangle(0, 0, this.attack.range, this.attack.height, { isSensor: true, isStatic: true });
      this.world._emit('playerAttack', { id: this.attack.id, x: this.world.player.position.x, y: this.world.player.position.y, facing: this.attack.facing, duration: this.attack.duration, combo, style, power });
    }
    if (this.attack) {
      if (this.attack.hitPause > 0) this.attack.hitPause = Math.max(0, this.attack.hitPause - dt);
      else this.attack.age += dt;
      if (this.attack.age >= this.attack.duration) this.attack = null;
      else {
        const progress = this.attack.age / this.attack.duration;
        this.attack.active = progress >= .26 && progress <= .70;
        this.attack.parry = this.attack.parryEligible && progress >= .17 && this.attack.age <= this.world.difficulty.parryWindow;
        this._positionAttack();
        if (this.attack.active && !this.attack.swingEmitted) {
          this.attack.swingEmitted = true;
          this.world._emit('playerSwing', { id: this.attack.id, x: this.attack.x, y: this.attack.y, combo: this.attack.combo, style: this.attack.style, power: this.attack.power });
        }
      }
    }
    for (const shot of this.projectiles) {
      shot.age += dt;
      if (shot.gravityScale !== 1) this.M.Body.applyForce(shot.body, shot.body.position, { x: 0, y: -shot.body.mass * this.world.engine.gravity.y * this.world.engine.gravity.scale * (1 - shot.gravityScale) });
    }
  }

  _positionAttack() {
    const attack = this.attack, strike = getPlayerStrike(this.world.player.position, attack);
    attack.x = strike.x; attack.y = strike.y; attack.contact = strike.contact;
    const oldW = attack.body.bounds.max.x - attack.body.bounds.min.x;
    const oldH = attack.body.bounds.max.y - attack.body.bounds.min.y;
    this.M.Body.scale(attack.body, strike.w / Math.max(.01, oldW), strike.h / Math.max(.01, oldH));
    this.M.Body.setPosition(attack.body, { x: strike.x, y: strike.y });
  }

  damagePlayer({ damage = 1, x, y, source = 'enemy', knockback } = {}) {
    if (this.world.dead || this.world.won || this.world.inputLocked || this.world.time < this.invulnerableUntil || this.world.boss?.stage === 'hatching') return false;
    damage = Math.max(0, damage) * this.world.difficulty.damageMultiplier;
    const shielded = this.inventory.capacitors > 0 && damage > 0;
    if (shielded) this.inventory.capacitors--;
    else this.hp = Math.max(0, this.hp - Math.max(0, damage));
    const invulnerableFor = this.world.difficulty.hurtInvulnerability;
    this.invulnerableUntil = this.world.time + invulnerableFor;
    const player = this.world.player, direction = player.position.x < finite(x, player.position.x - this.world.facing) ? -1 : 1;
    this.world.releaseGrapple();
    this.M.Body.setVelocity(player, { x: finite(knockback?.x, direction * 7.8), y: finite(knockback?.y, -5.4) });
    this.world.grounded = false; this.world.ignoreGroundUntil = this.world.time + .13;
    this.world._emit(shielded ? 'shieldBreak' : 'playerHit', { x: player.position.x, y: player.position.y, damage: shielded ? 0 : damage, hp: this.hp, maxHp: this.maxHp, source, invulnerableFor });
    if (this.hp <= 0) {
      this.world.killPlayer(source);
    }
    return true;
  }

  heal(amount = this.maxHp, source = 'checkpoint') {
    const before = this.hp; this.hp = Math.min(this.maxHp, this.hp + Math.max(0, amount));
    if (this.hp > before) this.world._emit('heal', { x: this.world.player.position.x, y: this.world.player.position.y, amount: this.hp - before, hp: this.hp, maxHp: this.maxHp, source });
  }
  restoreResources(value = {}) {
    if (!value) return;
    this.maxHp = clamp(Math.round(finite(value.maxHp, this.maxHp)), 1, 12);
    this.hp = clamp(Math.round(finite(value.hp, this.maxHp) * 2) / 2, 0, this.maxHp);
    this.inventory.repairKits = clamp(Math.floor(finite(value.repairKits)), 0, 99);
    this.inventory.capacitors = clamp(Math.floor(finite(value.capacitors)), 0, 99);
    this.inventory.parts = clamp(Math.floor(finite(value.parts)), 0, 999);
  }
  useRepairKit() {
    if (this.world.dead || this.world.won || this.world.inputLocked || this.hp >= this.maxHp || this.inventory.repairKits < 1) return false;
    this.inventory.repairKits--;
    this.heal(2, 'repair-kit');
    this.world._emit('repair', { x: this.world.player.position.x, y: this.world.player.position.y, hp: this.hp, maxHp: this.maxHp });
    return true;
  }
  grantInvulnerability(seconds) { this.invulnerableUntil = Math.max(this.invulnerableUntil, this.world.time + seconds); }

  spawnProjectile(spec = {}) {
    const r = Math.max(3, finite(spec.r, 9)), kind = spec.kind || 'cog';
    const body = spec.w ? this.M.Bodies.rectangle(spec.x, spec.y, spec.w, spec.h || r * 2, { isSensor: true, frictionAir: 0 }) : this.M.Bodies.circle(spec.x, spec.y, r, { isSensor: true, frictionAir: 0 });
    this.M.Body.setMass(body, .12); this.M.Body.setInertia(body, Infinity);
    this.M.Body.setVelocity(body, { x: finite(spec.vx) / 60, y: finite(spec.vy) / 60 });
    this.M.Composite.add(this.world.world, body);
    const shot = { ...spec, id: spec.id || `shot-${++this.projectileSerial}`, body, r, kind, team: spec.team || 'enemy', damage: finite(spec.damage, 1), reflectable: spec.reflectable !== false && kind !== 'shockwave', reflected: false, ttl: Math.max(.2, finite(spec.ttl, 5)), age: 0, gravityScale: finite(spec.gravityScale), terrain: spec.terrain !== false && kind !== 'shockwave' };
    this.projectiles.push(shot);
    this.world._emit('projectile', { id: shot.id, ownerId: shot.ownerId, x: spec.x, y: spec.y, kind });
    return shot.id;
  }

  _removeProjectile(shot) {
    this.M.Composite.remove(this.world.world, shot.body);
    const i = this.projectiles.indexOf(shot); if (i >= 0) this.projectiles.splice(i, 1);
  }
  clearProjectiles(team = null) {
    for (const shot of [...this.projectiles]) if (!team || shot.team === team) this._removeProjectile(shot);
  }
  removeOwnerProjectiles(ownerId) {
    for (const shot of [...this.projectiles]) if (shot.ownerId === ownerId) this._removeProjectile(shot);
  }

  _reflect(shot) {
    const owner = this.targets.get(shot.ownerId);
    const target = owner || [...this.targets.values()].sort((a, b) => Math.hypot(a.body.position.x - shot.body.position.x, a.body.position.y - shot.body.position.y) - Math.hypot(b.body.position.x - shot.body.position.x, b.body.position.y - shot.body.position.y))[0];
    let dx = target ? target.body.position.x - shot.body.position.x : this.attack.facing, dy = target ? target.body.position.y - shot.body.position.y : -.08;
    const length = Math.hypot(dx, dy) || 1, speed = Math.max(620, Math.hypot(shot.body.velocity.x, shot.body.velocity.y) * 60 * 1.4);
    this.M.Body.setVelocity(shot.body, { x: dx / length * speed / 60, y: dy / length * speed / 60 });
    shot.team = 'player'; shot.reflected = true; shot.damage = finite(shot.reflectedDamage, 2); shot.age = 0;
    this.world._emit('parry', { id: shot.id, x: shot.body.position.x, y: shot.body.position.y, ownerId: shot.ownerId });
  }

  afterStep() {
    const M = this.M, playerShape = this.world.player.parts.find(part => part !== this.world.player && !part.isSensor) || this.world.player;
    if (this.attack) this._positionAttack();
    for (const shot of [...this.projectiles]) {
      if (!this.projectiles.includes(shot)) continue;
      if (shot.age > shot.ttl || shot.body.position.y > (this.world.level.height || 900) + 100 || shot.body.position.x < -100 || shot.body.position.x > (this.world.level.width || 2400) + 100) { this._removeProjectile(shot); continue; }
      if (shot.team === 'enemy' && shot.reflectable && this.attack?.parry && M.Query.collides(this.attack.body, [shot.body]).length) this._reflect(shot);
      if (shot.team === 'player') {
        let spent = false;
        for (const target of [...this.targets.values()]) {
          if (M.Query.collides(shot.body, [target.body]).length && target.onHit(shot.damage, { kind: 'reflected', x: shot.body.position.x, y: shot.body.position.y, attackId: shot.id, sourceId: shot.ownerId, direction: Math.sign(shot.body.velocity.x), power: 1.45 })) { spent = true; break; }
        }
        if (spent) { this._removeProjectile(shot); continue; }
      } else if (M.Query.collides(shot.body, [playerShape]).length) {
        this.damagePlayer({ damage: shot.damage, x: shot.body.position.x, y: shot.body.position.y, source: shot.ownerId || shot.kind });
        this._removeProjectile(shot); continue;
      }
      if (shot.terrain && M.Query.collides(shot.body, this.world.collidables.filter(body => body.isStatic && !body.isSensor)).length) this._removeProjectile(shot);
    }
    const attack = this.attack;
    if (attack?.active) for (const target of [...this.targets.values()]) {
      if (this.attack !== attack) break;
      if (attack.hits.has(target.id) || !M.Query.collides(attack.body, [target.body]).length || !this.world._grapplePathClear(this.world.player.position, target.body.position, target.body)) continue;
      attack.hits.add(target.id);
      const accepted = target.onHit(1, { kind: 'melee', x: attack.x, y: attack.y, attackId: attack.id, sourceId: 'player', direction: attack.facing, combo: attack.combo, style: attack.style, power: attack.power });
      if (accepted) attack.hitPause = attack.combo === 3 ? .045 : .028;
      this.world._emit(accepted ? 'meleeHit' : 'armorHit', { id: target.id, x: attack.contact?.x ?? attack.x, y: attack.contact?.y ?? attack.y, attackId: attack.id, direction: attack.facing, combo: attack.combo, style: attack.style, strength: attack.power });
    }
  }

  getState() {
    const attack = this.attack;
    return {
      hp: this.hp, maxHp: this.maxHp, inventory: { ...this.inventory }, invulnerableFor: Math.max(0, this.invulnerableUntil - this.world.time), attackCooldown: this.attackCooldown,
      attack: attack ? { id: attack.id, x: attack.x, y: attack.y, facing: attack.facing, range: attack.range, height: attack.height, combo: attack.combo, style: attack.style, power: attack.power, airborne: attack.airborne, active: attack.active, parry: attack.parry, progress: clamp(attack.age / attack.duration) } : null,
      dash: { enabled: !this.world.level.escape, active: !this.world.level.escape && this.dashRemaining > 0, progress: this.dashRemaining > 0 ? 1 - this.dashRemaining / .18 : 0, cooldown: this.dashCooldown, ready: !this.world.level.escape && this.dashCooldown <= 0 && (this.world.grounded || !this.airDashUsed), direction: this.dashDirection },
      projectiles: this.projectiles.map(({ body, ...shot }) => ({ ...shot, x: body.position.x, y: body.position.y, vx: body.velocity.x * 60, vy: body.velocity.y * 60, angle: shot.age * (shot.team === 'player' ? -14 : 10), remaining: Math.max(0, shot.ttl - shot.age) })),
    };
  }
}
