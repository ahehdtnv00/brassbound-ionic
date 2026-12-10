// The tower's small defence machines share the player's combat rules. Bodies,
// cargo impacts and movement remain Matter objects; only intent is authored here.
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const DEFAULTS = {
  walker: { w: 48, h: 42, hp: 2, mass: 2.6, range: 260, windup: .62, speed: 245, recovery: .9, label: '태엽보행자' },
  drone: { w: 58, h: 38, hp: 2, mass: 1.8, range: 360, windup: .75, speed: 310, recovery: 1.05, label: '경비드론' },
  turret: { w: 52, h: 58, hp: 2, mass: 7, range: 560, windup: .9, speed: 255, recovery: 1.15, label: '통제 포탑' },
  warden: { w: 88, h: 72, hp: 6, mass: 7, range: 390, windup: .86, speed: 335, recovery: 1.55, label: '운송감독관' },
  observer: { w: 108, h: 66, hp: 6, mass: 4, range: 480, windup: .95, speed: 345, recovery: 1.55, label: '관측관' },
};

export class EnemyDirector {
  constructor(world, definitions = []) {
    this.world = world;
    this.M = world.M;
    this.units = [];
    this.clearedGroups = new Set();
    for (const [index, definition] of definitions.entries()) this._create(definition, index);
  }

  _create(definition, index) {
    const type = DEFAULTS[definition.kind] ? definition.kind : 'walker';
    const base = DEFAULTS[type];
    const unit = {
      ...base, ...definition, kind: type, id: definition.id || `enemy-${index}`,
      maxHp: finite(definition.hp, base.hp), hp: finite(definition.hp, base.hp),
      floorY: finite(definition.floorY, definition.y + base.h / 2),
      home: { x: definition.x, y: definition.y },
      left: finite(definition.left, definition.x - 100), right: finite(definition.right, definition.x + 100),
      facing: definition.facing === -1 ? -1 : 1, state: 'idle', stateTime: 0, stateDuration: .7,
      active: false, defeated: false, hitUntil: 0, immuneUntil: 0, lastAttackId: null,
      action: 0, target: { x: definition.x, y: definition.y }, warning: null,
      cargoHits: new Map(), beforeVelocity: { x: 0, y: 0 }, dropCreated: false,
    };
    unit.miniboss = type === 'warden' || type === 'observer';
    unit.flying = type === 'drone' || type === 'observer';
    unit.body = this.M.Bodies.rectangle(unit.home.x, unit.home.y, unit.w, unit.h, {
      isStatic: type === 'turret', chamfer: { radius: type === 'turret' ? 3 : 7 },
      friction: type === 'turret' ? .28 : 0, frictionStatic: 0, frictionAir: .018, restitution: .02, slop: .02,
    });
    if (!unit.body.isStatic) {
      this.M.Body.setMass(unit.body, unit.mass);
      this.M.Body.setInertia(unit.body, Infinity);
    }
    this.world._add(unit.body, { id: unit.id, kind: 'enemy', enemyKind: type, w: unit.w, h: unit.h, magnetic: false });
    this.world.combat.addTarget({ id: unit.id, body: unit.body, onHit: (damage, hit) => this._hit(unit, damage, hit) });
    this.units.push(unit);
  }

  _transition(unit, state, duration) {
    unit.state = state;
    unit.stateTime = 0;
    unit.stateDuration = Math.max(.01, duration);
    if (state !== 'windup') unit.warning = null;
  }

  _lineClear(unit, point) {
    const blocks = this.world.collidables.filter(body => body !== unit.body && body.isStatic && !body.isSensor);
    return this.M.Query.ray(blocks, unit.body.position, point, 2).length === 0;
  }

  _beginAttack(unit) {
    const player = this.world.player.position;
    unit.target = { x: player.x, y: player.y };
    unit.facing = Math.sign(player.x - unit.body.position.x) || unit.facing;
    const far = Math.abs(player.x - unit.body.position.x) > 210;
    unit.attackKind = unit.kind === 'turret' ? 'shot' : unit.kind === 'observer' ? (unit.action % 3 === 1 ? 'dive' : 'shot') : unit.kind === 'warden' ? (unit.action % 2 === 1 || far ? 'shot' : 'charge') : unit.flying ? 'dive' : 'charge';
    unit.action++;
    this._transition(unit, 'windup', unit.windup);
    unit.warning = { kind: unit.attackKind, x: unit.body.position.x, y: unit.body.position.y, toX: player.x, toY: player.y, progress: 0 };
    this.world._emit('enemyWarning', { id: unit.id, kind: unit.attackKind, x: unit.body.position.x, y: unit.body.position.y });
  }

  _shoot(unit, spread = 0) {
    const p = unit.body.position;
    const origin = { x: p.x + unit.facing * (unit.w / 2 + 8), y: p.y - (unit.kind === 'warden' ? 8 : 3) };
    const angle = Math.atan2(unit.target.y - origin.y, unit.target.x - origin.x) + spread;
    const speed = unit.projectileSpeed || (unit.kind === 'observer' ? 285 : unit.kind === 'warden' ? 270 : 250);
    this.world.combat.spawnProjectile({ ownerId: unit.id, x: origin.x, y: origin.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: unit.miniboss ? 10 : 8, kind: unit.miniboss ? 'cog' : 'bolt', damage: 1, reflectable: true, ttl: 5 });
    this.world._emit('enemyAttack', { id: unit.id, kind: 'shot', x: origin.x, y: origin.y });
  }

  _advance(unit, dt) {
    const p = unit.body.position, player = this.world.player.position;
    unit.stateTime += dt;
    if (!unit.active) {
      if (player.x >= finite(unit.activationX, -Infinity) && distance(p, player) <= unit.range && this._lineClear(unit, player)) {
        unit.active = true;
        this._transition(unit, 'idle', unit.miniboss ? .9 : .7);
      }
      return;
    }
    if (unit.warning) {
      unit.warning.x = p.x; unit.warning.y = p.y;
      unit.warning.progress = clamp(unit.stateTime / unit.stateDuration, 0, 1);
    }
    if (unit.stateTime < unit.stateDuration) return;
    if (unit.state === 'windup') {
      if (unit.attackKind === 'shot') {
        this._shoot(unit, unit.kind === 'observer' ? -.065 : 0);
        unit.secondShot = unit.kind === 'observer';
        this._transition(unit, 'fire', unit.secondShot ? .32 : .17);
      } else {
        const aim = unit.attackKind === 'dive' ? { x: clamp(unit.target.x, unit.left, unit.right), y: Math.min(unit.target.y, unit.floorY - unit.h / 2) } : unit.target;
        const dx = aim.x - p.x, dy = aim.y - p.y, length = Math.max(1, Math.hypot(dx, dy));
        unit.attackVelocity = unit.attackKind === 'dive' ? { x: dx / length * unit.speed, y: dy / length * unit.speed } : { x: unit.facing * unit.speed, y: 0 };
        this._transition(unit, unit.attackKind === 'dive' ? 'dive' : 'charge', unit.attackKind === 'dive' ? .62 : .6);
        this.world._emit('enemyAttack', { id: unit.id, kind: unit.state, x: p.x, y: p.y });
      }
      return;
    }
    if (unit.state === 'fire') {
      if (unit.secondShot) { this._shoot(unit, .065); unit.secondShot = false; }
      this._transition(unit, 'recover', unit.recovery);
      return;
    }
    if (unit.state === 'charge' || unit.state === 'dive') {
      this._transition(unit, 'recover', unit.recovery);
      return;
    }
    if (unit.state === 'recover' || unit.state === 'stunned') {
      this._transition(unit, 'patrol', unit.miniboss ? .48 : .65);
      return;
    }
    const inRange = Math.abs(p.x - player.x) < unit.range && Math.abs(p.y - player.y) < 245;
    const airborneReady = !unit.flying || Math.abs(p.y - unit.home.y) < 48;
    if (inRange && airborneReady && this._lineClear(unit, player)) this._beginAttack(unit);
    else this._transition(unit, 'patrol', .22);
  }

  _drive(unit, dt) {
    if (unit.body.isStatic) return;
    const body = unit.body, p = body.position, velocity = { x: body.velocity.x * 60, y: body.velocity.y * 60 };
    let desiredX = 0, desiredY = null;
    if (unit.state === 'charge' || unit.state === 'dive') {
      desiredX = unit.attackVelocity.x;
      if (unit.state === 'dive') desiredY = unit.attackVelocity.y;
      if ((desiredX > 0 && p.x >= unit.right) || (desiredX < 0 && p.x <= unit.left) || (unit.flying && p.y >= unit.floorY - unit.h / 2 - 1)) {
        this._transition(unit, 'recover', unit.recovery);
        desiredX = 0; desiredY = 0;
      }
    } else if (unit.active && unit.state === 'patrol') {
      if (p.x <= unit.left + 8) unit.facing = 1;
      else if (p.x >= unit.right - 8) unit.facing = -1;
      else if (Math.abs(p.x - this.world.player.position.x) > 95) unit.facing = Math.sign(this.world.player.position.x - p.x);
      desiredX = unit.facing * (unit.flying ? 28 : 38);
    }
    // Ground machines brake before their authored patrol edge; a knockback or
    // cargo collision still moves their real body and may throw it off a ledge.
    if ((p.x <= unit.left && desiredX < 0) || (p.x >= unit.right && desiredX > 0)) desiredX = 0;
    const accelX = clamp((desiredX - velocity.x) * (unit.state === 'charge' || unit.state === 'dive' ? 16 : 10), -3600, 3600);
    let accelY = 0;
    if (unit.flying) {
      const gravity = this.world.engine.gravity.y * this.world.engine.gravity.scale * 1e6;
      const restY = unit.state === 'recover' || unit.state === 'stunned' ? unit.floorY - unit.h / 2 : unit.home.y;
      accelY = -gravity + (desiredY === null ? clamp((restY - p.y) * 24 - velocity.y * 9, -2400, 2400) : clamp((desiredY - velocity.y) * 14, -3600, 3600));
    }
    this.M.Body.applyForce(body, p, { x: body.mass * accelX / 1e6, y: body.mass * accelY / 1e6 });
  }

  beforeStep(dt) {
    this.cargoVelocity = new Map(this.world.props.map(body => [body.id, { x: body.velocity.x * 60, y: body.velocity.y * 60 }]));
    for (const unit of this.units) {
      if (unit.defeated) { unit.stateTime += dt; continue; }
      unit.beforeVelocity = { x: unit.body.velocity.x * 60, y: unit.body.velocity.y * 60 };
      this._advance(unit, dt);
      this._drive(unit, dt);
    }
  }

  afterStep() {
    for (const unit of this.units) {
      if (unit.defeated) continue;
      const p = unit.body.position;
      if (p.y > (this.world.level.height || 900) + 60) { this._defeat(unit, 'fall'); continue; }
      if ((unit.state === 'charge' || unit.state === 'dive') && this.M.Query.collides(unit.body, [this.world.player]).length) {
        const hit = this.world.combat.damagePlayer({ damage: 1, x: p.x, y: p.y, source: unit.id, knockback: { x: (Math.sign(this.world.player.position.x - p.x) || unit.facing) * 5.5, y: -4.5 } });
        if (hit) this._transition(unit, 'recover', unit.recovery);
      }
      for (const collision of this.M.Query.collides(unit.body, this.world.props)) {
        const other = collision.bodyA.parent === unit.body ? collision.bodyB.parent : collision.bodyA.parent;
        if (other.mass < 3 || other.isStatic || this.world.time - (unit.cargoHits.get(other.id) ?? -100) < .65) continue;
        const velocity = this.cargoVelocity.get(other.id) || { x: 0, y: 0 };
        const relative = Math.hypot(velocity.x - unit.beforeVelocity.x, velocity.y - unit.beforeVelocity.y);
        if (relative < 105) continue;
        unit.cargoHits.set(other.id, this.world.time);
        if (this._hit(unit, relative > 240 ? 3 : 2, { kind: 'cargo', x: other.position.x, y: other.position.y, sourceId: other.plugin.brassbound?.id })) {
          this.world._emit('cargoStrike', { id: unit.id, sourceId: other.plugin.brassbound?.id, speed: relative, x: p.x, y: p.y });
        }
      }
    }
  }

  _hit(unit, damage = 1, hit = {}) {
    if (unit.defeated || this.world.time < unit.immuneUntil) return false;
    if (hit.attackId && unit.lastAttackId === hit.attackId) return false;
    const exposed = unit.state === 'recover' || unit.state === 'stunned';
    const behind = (this.world.player.position.x - unit.body.position.x) * unit.facing < -unit.w * .22;
    if (unit.miniboss && hit.kind === 'melee' && !exposed && !behind) {
      this.world._emit('enemyBlocked', { id: unit.id, x: unit.body.position.x, y: unit.body.position.y });
      return false;
    }
    unit.lastAttackId = hit.attackId || null;
    const dealt = hit.kind === 'reflected' ? Math.max(2, damage) : damage;
    unit.hp = Math.max(0, unit.hp - dealt);
    unit.hitUntil = this.world.time + .17;
    unit.immuneUntil = this.world.time + .12;
    this.world._emit('enemyHit', { id: unit.id, damage: dealt, kind: hit.kind, hp: unit.hp, x: unit.body.position.x, y: unit.body.position.y });
    if (!unit.hp) { this._defeat(unit, hit.kind || 'melee'); return true; }
    if (hit.kind === 'reflected' || hit.kind === 'cargo') this._transition(unit, 'stunned', unit.miniboss ? 1.15 : .6);
    else if (!unit.miniboss) this._transition(unit, 'stunned', .25);
    return true;
  }

  _defeat(unit, cause, silent = false) {
    if (unit.defeated) return;
    unit.hp = 0; unit.defeated = true;
    this._transition(unit, 'offline', .7);
    this.world.combat.removeTarget(unit.id);
    this.M.Composite.remove(this.world.world, unit.body);
    this.world.bodies = this.world.bodies.filter(body => body !== unit.body);
    this.world.collidables = this.world.collidables.filter(body => body !== unit.body);
    this.world.bodyById.delete(unit.id);
    if (unit.dropCargo && !unit.dropCreated) {
      const drop = unit.dropCargo;
      this.world._makeProp({ kind: 'crate', w: 64, h: 68, mass: 6, magnetic: true, label: '6', ...drop, x: unit.body.position.x, y: unit.floorY - (drop.h || 68) / 2 }, this.world.props.length);
      unit.dropCreated = true;
    }
    if (!silent) this.world._emit('enemyDefeated', { id: unit.id, groupId: unit.groupId, miniboss: unit.miniboss, cause, x: unit.body.position.x, y: unit.body.position.y });
    if (unit.groupId && this.isGroupDefeated(unit.groupId) && !this.clearedGroups.has(unit.groupId)) {
      this.clearedGroups.add(unit.groupId);
      if (!silent) this.world._emit('enemyGroupCleared', { id: unit.groupId, x: unit.body.position.x, y: unit.body.position.y });
    }
  }

  isGroupDefeated(id) {
    const members = this.units.filter(unit => unit.groupId === id);
    return members.length > 0 && members.every(unit => unit.defeated);
  }

  exportState() { return { defeated: this.units.filter(unit => unit.defeated).map(unit => unit.id) }; }

  restoreState(saved = {}) {
    const defeated = new Set(saved.defeated || []);
    for (const unit of this.units) if (defeated.has(unit.id)) this._defeat(unit, 'checkpoint', true);
  }

  getState() {
    return this.units.map(unit => ({
      id: unit.id, kind: unit.kind, type: unit.kind, groupId: unit.groupId,
      name: unit.label, label: unit.label, miniboss: unit.miniboss,
      x: unit.body.position.x, y: unit.body.position.y, w: unit.w, h: unit.h, angle: unit.body.angle, facing: unit.facing,
      hp: unit.hp, maxHp: unit.maxHp, active: unit.active, defeated: unit.defeated, dead: unit.defeated,
      state: unit.state, stateProgress: clamp(unit.stateTime / unit.stateDuration, 0, 1), offlineTime: unit.defeated ? unit.stateTime : 0,
      vulnerable: !unit.miniboss || unit.state === 'recover' || unit.state === 'stunned', hitFlash: this.world.time < unit.hitUntil,
      target: { ...unit.target }, warning: unit.warning ? { ...unit.warning } : null,
    }));
  }
}
