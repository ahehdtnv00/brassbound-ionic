// The tower's small defence machines share the player's combat rules. Bodies,
// cargo impacts and movement remain Matter objects; only intent is authored here.
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const CARGO_RELEASE_DELAY = .24;
const materialBounds = body => {
  const shapes = body.parts.length > 1 ? body.parts.slice(1).filter(part => !part.isSensor) : [body];
  const bounds = { min: { x: Infinity, y: Infinity }, max: { x: -Infinity, y: -Infinity } };
  for (const shape of shapes) for (const point of shape.vertices) {
    bounds.min.x = Math.min(bounds.min.x, point.x); bounds.min.y = Math.min(bounds.min.y, point.y);
    bounds.max.x = Math.max(bounds.max.x, point.x); bounds.max.y = Math.max(bounds.max.y, point.y);
  }
  return bounds;
};
const DEFAULTS = {
  walker: { w: 48, h: 42, hp: 2, mass: 2.6, range: 260, windup: .62, speed: 245, recovery: .9, label: '태엽보행자', topArmor: 'soft', stompBehavior: 'kill' },
  drone: { w: 58, h: 38, hp: 2, mass: 1.8, range: 360, windup: .75, speed: 310, recovery: 1.05, label: '경비드론', topArmor: 'blade', stompBehavior: 'armored' },
  turret: { w: 52, h: 58, hp: 2, mass: 7, range: 560, windup: .9, speed: 255, recovery: 1.15, label: '통제 포탑', topArmor: 'spikes', stompBehavior: 'armored' },
  warden: { w: 104, h: 84, hp: 6, mass: 9, range: 390, windup: .95, speed: 335, recovery: 1.55, label: '운송반장', topArmor: 'shell', stompBehavior: 'stun' },
  observer: { w: 124, h: 76, stompWidth: 68, hp: 6, mass: 4, range: 480, windup: .95, speed: 345, recovery: 1.65, label: '감시기', topArmor: 'blade', stompBehavior: 'armored' },
};

export class EnemyDirector {
  constructor(world, definitions = []) {
    this.world = world;
    this.M = world.M;
    this.units = [];
    this.clearedGroups = new Set();
    this.lastAirborneFall = -Infinity;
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
      cargoHits: new Map(), beforeVelocity: { x: 0, y: 0 }, dropCreated: false, cargoDrop: null,
      introduced: false, introDuration: finite(definition.introDuration, 1.45), jammedUntil: 0, shieldCharges: type === 'observer' ? 2 : 0,
      blockedUntil: 0,
      hitStunUntil: 0, impulseUntil: 0, impactKind: null, impactFacing: 1,
    };
    unit.windup *= finite(this.world.difficulty?.enemyWindup, 1);
    unit.recovery *= finite(this.world.difficulty?.enemyRecovery, 1);
    unit.stompable = definition.stompable ?? !['spikes', 'blade'].includes(unit.topArmor);
    unit.miniboss = type === 'warden' || type === 'observer';
    unit.flying = type === 'drone' || type === 'observer';
    const bodyOptions = {
      isStatic: type === 'turret', chamfer: { radius: type === 'turret' ? 3 : 7 },
      friction: type === 'turret' ? .28 : 0, frictionStatic: 0, frictionAir: .018, restitution: .02, slop: .02,
    };
    if (unit.dropCargo) {
      unit.dropCargo = { kind: 'crate', w: 64, h: 68, mass: 6, magnetic: true, label: '6', ...unit.dropCargo, id: unit.dropCargo.id || `${unit.id}-cargo` };
      const cargo = unit.dropCargo;
      unit.chassis = { w: unit.w, h: unit.h };
      unit.chassisBody = this.M.Bodies.rectangle(unit.home.x, unit.home.y, unit.w, unit.h, { ...bodyOptions, isStatic: false });
      // The carried weight is already real material. Its top is the stomp
      // surface, and the same dimensions/position become the loose prop.
      unit.cargoPart = this.M.Bodies.rectangle(unit.home.x, unit.home.y - unit.h / 2 - cargo.h / 2 + 4, cargo.w, cargo.h, { chamfer: { radius: 3 }, friction: .22, restitution: .02 });
      this.M.Body.setMass(unit.chassisBody, unit.mass);
      this.M.Body.setMass(unit.cargoPart, cargo.mass);
      unit.body = this.M.Body.create({ ...bodyOptions, parts: [unit.chassisBody, unit.cargoPart] });
      const bounds = materialBounds(unit.body);
      this.M.Body.setCentre(unit.body, { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 });
      unit.w = bounds.max.x - bounds.min.x; unit.h = bounds.max.y - bounds.min.y;
      unit.mass += cargo.mass;
      unit.home = { ...unit.body.position };
    } else unit.body = this.M.Bodies.rectangle(unit.home.x, unit.home.y, unit.w, unit.h, bodyOptions);
    if (!unit.body.isStatic) {
      this.M.Body.setMass(unit.body, unit.mass);
      this.M.Body.setInertia(unit.body, Infinity);
    }
    this.world._add(unit.body, { id: unit.id, kind: 'enemy', enemyKind: type, w: unit.w, h: unit.h, magnetic: false });
    this.world.combat.addTarget({ id: unit.id, body: unit.body, onHit: (damage, hit) => this._hit(unit, damage, hit) });
    this.units.push(unit);
  }

  get inputLocked() { return this.units.some(unit => !unit.defeated && unit.state === 'intro'); }

  _beginIntro(unit) {
    unit.introduced = true;
    unit.mechanic = unit.kind === 'warden'
      ? '화물로 돌진을 막고, 열린 장갑을 타격하세요.'
      : '급강하를 피한 뒤, 내려온 핵을 타격하세요.';
    unit.emblem = unit.kind === 'warden' ? 'freight' : 'observatory';
    if (this.world.level.cinematics?.[unit.kind]) {
      const queued = this.world.queueCinematic(unit.kind, {
        actorId: unit.id, focus: () => ({ ...unit.body.position }),
        onComplete: () => { unit.introduced = true; if (!unit.defeated) this._transition(unit, 'idle', .8); },
      });
      unit.introduced = !queued;
      this._transition(unit, queued ? 'arrivalPending' : 'idle', .8);
      this.world.combat.clearProjectiles('enemy');
      if (queued) this.world._emit('guardianIntro', { id: unit.id, name: unit.label, x: unit.body.position.x, y: unit.body.position.y, duration: 1, mechanic: unit.mechanic, emblem: unit.emblem });
      return;
    }
    this._transition(unit, 'intro', unit.introDuration);
    for (const other of this.units) if (other !== unit && !other.defeated && other.active) this._transition(other, 'idle', .75);
    this.world.combat.clearProjectiles('enemy');
    this.world.combat.grantInvulnerability(unit.introDuration + .2);
    this.world._emit('guardianIntro', { id: unit.id, name: unit.label, x: unit.body.position.x, y: unit.body.position.y, duration: unit.introDuration, mechanic: unit.mechanic, emblem: unit.emblem });
  }

  _exposed(unit) {
    if (!unit.miniboss) return true;
    if (unit.kind === 'observer') return unit.shieldCharges === 0;
    return unit.state === 'stunned' || this.world.time < unit.jammedUntil;
  }

  _canStomp(unit) {
    // The observer folds its cutters only after its existing shield/dive
    // mechanism exposes the core. Jumping cannot bypass its shield circuit.
    if (unit.kind === 'observer') return unit.shieldCharges === 0 && ['recover', 'stunned'].includes(unit.state);
    return unit.stompable && !['spikes', 'blade'].includes(unit.topArmor);
  }

  _topLanding(unit, playerShape) {
    const previous = this.playerBefore, before = unit.beforeBounds;
    if (!previous || !before || previous.vy < 55 || previous.vy - unit.beforeVelocity.y < 60 || this.world.time - this.lastAirborneFall > .08) return false;
    const player = materialBounds(playerShape), enemy = materialBounds(unit.body);
    const halfCap = Math.min(unit.w, unit.stompWidth || unit.w) / 2;
    const capLeft = Math.max(enemy.min.x, unit.body.position.x - halfCap);
    const capRight = Math.min(enemy.max.x, unit.body.position.x + halfCap);
    const overlap = Math.min(player.max.x, capRight) - Math.max(player.min.x, capLeft);
    // A side collision can also leave a positive AABB overlap after Matter
    // resolves it. Require a genuine approach from above and a substantial sole
    // contact, using material vertices rather than velocity-expanded bounds.
    return previous.bounds.max.y <= before.min.y + 7 && player.max.y <= enemy.min.y + 12 && overlap >= 12;
  }

  _stomp(unit) {
    const top = materialBounds(unit.body).min.y, player = this.world.player;
    const behavior = unit.kind === 'observer' ? 'stun' : unit.stompBehavior;
    const alreadyJammed = unit.kind === 'warden' && this.world.time < unit.jammedUntil;
    // The supervisor's pressure cap opens its armour; bouncing repeatedly
    // cannot remove HP without following up with the shared combat tools.
    const damage = behavior === 'kill' ? unit.hp : unit.kind === 'warden' ? 0 : unit.kind === 'observer' ? 2 : 1;
    const accepted = !alreadyJammed && this._hit(unit, damage, { kind: 'stomp', x: player.position.x, y: top, direction: Math.sign(unit.body.position.x - player.position.x) || unit.facing, power: 1.35 });
    const feet = materialBounds(player).max.y;
    if (feet > top - 1) this.M.Body.translate(player, { x: 0, y: top - 1 - feet });
    const bounceSpeed = this.world.jumpHeld ? 11.4 : 9.2;
    this.M.Body.setVelocity(player, { x: player.velocity.x, y: -bounceSpeed });
    this.world.releaseGrapple();
    this.world.grounded = false; this.world.coyote = 0; this.world.jumpBuffer = 0;
    this.world.ignoreGroundUntil = this.world.time + .12;
    this.lastAirborneFall = -Infinity;
    this.world._emit('enemyStomp', { id: unit.id, targetId: unit.id, x: player.position.x, y: top, kind: accepted ? behavior : 'bounce', strength: 1.35, direction: unit.impactFacing, bounceSpeed: bounceSpeed * 60, topArmor: unit.topArmor });
  }

  _finishRush(unit) {
    if (unit.kind === 'warden' && unit.state === 'charge') {
      // A braced crate interrupts this motor before its stamping pulse. The
      // unobstructed rush instead finishes with a low, non-reflectable wave.
      const x = unit.body.position.x + unit.facing * (unit.w / 2 + 24);
      this.world.combat.spawnProjectile({ ownerId: unit.id, x, y: unit.floorY - 15, vx: unit.facing * 310, vy: 0, w: 42, h: 26, r: 13, kind: 'shockwave', reflectable: false, damage: 1, ttl: 1.6 });
      this.world._emit('guardianSlam', { id: unit.id, x, y: unit.floorY, direction: unit.facing });
    }
    if (unit.kind === 'observer' && unit.state === 'dive') {
      unit.shieldCharges = 0;
      this.world._emit('guardianOpening', { id: unit.id, reason: 'dive', duration: unit.recovery, x: unit.body.position.x, y: unit.body.position.y });
    }
    this._transition(unit, 'recover', unit.recovery);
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
    // The authored freight crate sits between a safe waiting position and the
    // supervisor. That demonstrated distance must invite the first charge;
    // otherwise obeying the intro would make it shoot over the crate instead.
    const far = Math.abs(player.x - unit.body.position.x) > (unit.kind === 'warden' ? 290 : 210);
    unit.attackKind = unit.kind === 'turret' ? 'shot' : unit.kind === 'observer' ? (unit.action % 3 === 1 ? 'dive' : 'shot') : unit.kind === 'warden' ? (unit.action % 2 === 1 || far ? 'shot' : 'charge') : unit.flying ? 'dive' : 'charge';
    unit.action++;
    this._transition(unit, 'windup', unit.windup);
    unit.warning = { kind: unit.attackKind, x: unit.body.position.x, y: unit.body.position.y, toX: player.x, toY: player.y, progress: 0 };
    this.world._emit('enemyWarning', { id: unit.id, kind: unit.attackKind, enemyKind: unit.kind, x: unit.body.position.x, y: unit.body.position.y });
  }

  _shoot(unit, spread = 0) {
    const p = unit.body.position;
    const origin = { x: p.x + unit.facing * (unit.w / 2 + 8), y: p.y - (unit.kind === 'warden' ? 8 : 3) };
    const angle = Math.atan2(unit.target.y - origin.y, unit.target.x - origin.x) + spread;
    const speed = unit.projectileSpeed || (unit.kind === 'observer' ? 285 : unit.kind === 'warden' ? 270 : 250);
    this.world.combat.spawnProjectile({ ownerId: unit.id, x: origin.x, y: origin.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: unit.miniboss ? 10 : 8, kind: unit.miniboss ? 'cog' : 'bolt', damage: 1, reflectable: true, ttl: 5 });
    this.world._emit('enemyAttack', { id: unit.id, kind: 'shot', enemyKind: unit.kind, x: origin.x, y: origin.y });
  }

  _advance(unit, dt) {
    const p = unit.body.position, player = this.world.player.position;
    unit.stateTime += dt;
    if (!unit.active) {
      if (player.x >= finite(unit.activationX, -Infinity) && distance(p, player) <= unit.range && this._lineClear(unit, player)) {
        unit.active = true;
        if (unit.miniboss && !unit.introduced) this._beginIntro(unit);
        else this._transition(unit, 'idle', unit.miniboss ? .9 : .7);
      }
      return;
    }
    if (unit.state === 'intro') {
      if (unit.stateTime >= unit.stateDuration) this._transition(unit, 'idle', .65);
      return;
    }
    if (unit.state === 'arrivalPending') return;
    if (unit.warning) {
      unit.warning.x = p.x; unit.warning.y = p.y;
      unit.warning.progress = clamp(unit.stateTime / unit.stateDuration, 0, 1);
    }
    if (unit.stateTime < unit.stateDuration) return;
    if (unit.state === 'windup') {
      if (unit.attackKind === 'shot') {
        for (const spread of unit.kind === 'observer' ? [-.22, 0, .22] : [0]) this._shoot(unit, spread);
        unit.secondShot = false;
        this._transition(unit, 'fire', .25);
      } else {
        const aim = unit.attackKind === 'dive' ? { x: clamp(unit.target.x, unit.left, unit.right), y: Math.min(unit.target.y, unit.floorY - unit.h / 2) } : unit.target;
        const dx = aim.x - p.x, dy = aim.y - p.y, length = Math.max(1, Math.hypot(dx, dy));
        unit.attackVelocity = unit.attackKind === 'dive' ? { x: dx / length * unit.speed, y: dy / length * unit.speed } : { x: unit.facing * unit.speed, y: 0 };
        this._transition(unit, unit.attackKind === 'dive' ? 'dive' : 'charge', unit.attackKind === 'dive' ? .62 : .6);
        this.world._emit('enemyAttack', { id: unit.id, kind: unit.state, enemyKind: unit.kind, x: p.x, y: p.y });
      }
      return;
    }
    if (unit.state === 'fire') {
      if (unit.secondShot) { this._shoot(unit, .065); unit.secondShot = false; }
      this._transition(unit, 'recover', unit.recovery);
      return;
    }
    if (unit.state === 'charge' || unit.state === 'dive') {
      this._finishRush(unit);
      return;
    }
    if (unit.state === 'recover' || unit.state === 'stunned') {
      // A successfully returned shot is lasting progress. The two shield
      // contacts refill only after a real opening, not after every shot, so a
      // novice does not have to reflect an entire fan inside one short window.
      if (unit.kind === 'observer' && unit.shieldCharges === 0) unit.shieldCharges = 2;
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
    if (this.world.time < unit.impulseUntil) {
      if (unit.flying) this.M.Body.applyForce(body, p, { x: 0, y: -body.mass * this.world.engine.gravity.y * this.world.engine.gravity.scale });
      return;
    }
    let desiredX = 0, desiredY = null;
    if (unit.state === 'charge' || unit.state === 'dive') {
      desiredX = unit.attackVelocity.x;
      if (unit.state === 'dive') desiredY = unit.attackVelocity.y;
      if ((desiredX > 0 && p.x >= unit.right) || (desiredX < 0 && p.x <= unit.left) || (unit.flying && p.y >= unit.floorY - unit.h / 2 - 1)) {
        this._finishRush(unit);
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
    this.playerBefore = { bounds: materialBounds(this.world.player), vy: this.world.player.velocity.y * 60 };
    if (!this.world.grounded && this.playerBefore.vy >= 55) this.lastAirborneFall = this.world.time;
    for (const unit of this.units) {
      if (unit.defeated) {
        unit.stateTime += dt;
        if (unit.dropCargo && !unit.dropCreated && unit.stateTime >= CARGO_RELEASE_DELAY) this._releaseCargo(unit);
        if (unit.cargoDrop?.phase === 'airborne') unit.cargoDrop.fallingSpeed = (this.world.bodyById.get(unit.dropCargo.id)?.velocity.y || 0) * 60;
        continue;
      }
      unit.beforeVelocity = { x: unit.body.velocity.x * 60, y: unit.body.velocity.y * 60 };
      unit.beforeBounds = materialBounds(unit.body);
      if ((!this.inputLocked || unit.state === 'intro') && this.world.time >= unit.hitStunUntil) this._advance(unit, dt);
      this._drive(unit, dt);
    }
  }

  afterStep() {
    if (this.inputLocked || this.world.cinematic) return;
    const playerShape = this.world.player.parts.find(part => part !== this.world.player && !part.isSensor) || this.world.player;
    const physicalContacts = new Set();
    for (const pair of this.world.engine.pairs.list) {
      if (!pair.isActive || pair.isSensor || pair.bodyA.isSensor || pair.bodyB.isSensor) continue;
      const a = pair.bodyA.parent, b = pair.bodyB.parent;
      if (a === this.world.player) physicalContacts.add(b);
      else if (b === this.world.player) physicalContacts.add(a);
    }
    for (const unit of this.units) {
      if (unit.defeated) { this._landCargo(unit); continue; }
      if (unit.state === 'arrivalPending') continue;
      const p = unit.body.position;
      if (p.y > (this.world.level.height || 900) + 60) { this._defeat(unit, 'fall'); continue; }
      // The solver can leave a tiny gap after a head/underside impact. Its
      // actual non-sensor contact pair must still count for this frame.
      const solvedContact = physicalContacts.has(unit.body) && this.world._grapplePathClear(this.world.player.position, unit.body.position, unit.body);
      const contact = solvedContact || this.M.Query.collides(unit.body, [playerShape]).length > 0;
      const topLanding = contact && this._topLanding(unit, playerShape);
      if (topLanding && this._canStomp(unit)) { this._stomp(unit); continue; }
      if (contact && (!['stunned', 'intro', 'arrivalPending'].includes(unit.state) || topLanding && !this._canStomp(unit))) {
        const hit = this.world.combat.damagePlayer({ damage: 1, x: p.x, y: p.y, source: unit.id, knockback: { x: (Math.sign(this.world.player.position.x - p.x) || unit.facing) * 5.5, y: -4.5 } });
        if (hit && ['charge', 'dive'].includes(unit.state)) {
          if (unit.kind === 'observer') unit.shieldCharges = 0;
          this._transition(unit, 'recover', unit.recovery);
        }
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
    if (unit.defeated || unit.state === 'arrivalPending' || this.inputLocked || this.world.cinematic || this.world.time < unit.immuneUntil) return false;
    if (hit.attackId && unit.lastAttackId === hit.attackId) return false;
    const exposed = this._exposed(unit);
    if (hit.kind === 'stomp' && !this._canStomp(unit)) return false;
    const behind = (this.world.player.position.x - unit.body.position.x) * unit.facing < -unit.w * .22;
    if (unit.miniboss && hit.kind === 'melee' && !exposed && (unit.kind === 'observer' || !behind)) {
      unit.blockedUntil = this.world.time + 1.3;
      this.world._emit('enemyBlocked', { id: unit.id, x: unit.body.position.x, y: unit.body.position.y,
        hint: unit.kind === 'warden' ? '장갑이 닫혔습니다. 화물로 막거나 탄을 반사하세요.' : '차폐 중입니다. 급강하 뒤 반격하거나 탄을 반사하세요.' });
      return false;
    }
    unit.lastAttackId = hit.attackId || null;
    // The observatory's two orbiting shields absorb part of each reflected
    // cog. Breaking both exposes its core; one returned fan cannot erase the
    // entire guardian before its distinctive dive/recovery cycle is seen.
    const dealt = hit.kind === 'reflected' ? unit.kind === 'observer' && unit.shieldCharges > 0 ? 1 : Math.max(2, damage) : damage;
    if (unit.kind === 'observer' && hit.kind === 'reflected') {
      unit.shieldCharges = Math.max(0, unit.shieldCharges - 1);
      this.world._emit('guardianShield', { id: unit.id, remaining: unit.shieldCharges, x: unit.body.position.x, y: unit.body.position.y });
    }
    unit.hp = Math.max(0, unit.hp - dealt);
    unit.hitUntil = this.world.time + .17;
    unit.immuneUntil = this.world.time + .12;
    const direction = Math.sign(finite(hit.direction, 0)) || Math.sign(unit.body.position.x - finite(hit.x, this.world.player.position.x)) || this.world.facing;
    const strength = clamp(finite(hit.power, hit.kind === 'cargo' ? 1.6 : hit.kind === 'reflected' ? 1.45 : 1), .5, 1.8);
    const mobility = unit.miniboss ? .38 : 1;
    const knockback = { x: direction * (2.2 + strength * 1.2) * mobility, y: hit.kind === 'stomp' ? 0 : -(1.1 + strength * .5) * mobility };
    unit.impactKind = hit.kind || 'melee'; unit.impactFacing = direction;
    if (!unit.body.isStatic) {
      this.M.Body.setVelocity(unit.body, knockback);
      unit.impulseUntil = this.world.time + (unit.miniboss ? .075 : .105);
    }
    unit.hitStunUntil = this.world.time + (unit.miniboss ? .07 : .11);
    this.world._emit('enemyHit', { id: unit.id, damage: dealt, kind: hit.kind, hitKind: hit.kind, style: hit.style, enemyKind: unit.kind, hp: unit.hp, maxHp: unit.maxHp, defeated: unit.hp === 0, x: unit.body.position.x, y: unit.body.position.y, direction, strength, combo: hit.combo || 0, knockback: { x: knockback.x * 60, y: knockback.y * 60 } });
    if (!unit.hp) { this._defeat(unit, hit.kind || 'melee'); return true; }
    if (hit.kind === 'stomp') {
      const duration = (unit.kind === 'warden' ? 1.1 : .65) * finite(this.world.difficulty?.exposureMultiplier, 1);
      unit.jammedUntil = this.world.time + duration;
      this._transition(unit, 'stunned', duration);
    } else if (hit.kind === 'reflected' || hit.kind === 'cargo') {
      if (unit.kind !== 'observer' || unit.shieldCharges === 0 || hit.kind === 'cargo') {
        const duration = (unit.miniboss ? 1.65 : .6) * finite(this.world.difficulty?.exposureMultiplier, 1);
        unit.jammedUntil = this.world.time + duration;
        if (unit.kind === 'observer') unit.shieldCharges = 0;
        this._transition(unit, 'stunned', duration);
      }
    }
    else if (!unit.miniboss) this._transition(unit, 'stunned', .25);
    if (unit.miniboss && !exposed && this._exposed(unit)) this.world._emit('guardianOpening', {
      id: unit.id, reason: hit.kind, duration: unit.stateDuration,
      x: unit.body.position.x, y: unit.body.position.y,
    });
    return true;
  }

  _cue(unit) {
    if (!unit.miniboss || !unit.active || unit.defeated) return null;
    const observer = unit.kind === 'observer';
    const goal = observer ? '화물 + 수호자 해제 → 관문' : '감독관 해제 → 승강기';
    const remaining = Math.max(0, unit.stateDuration - unit.stateTime);
    const progress = clamp(remaining / unit.stateDuration, 0, 1);
    const cue = (kind, title, action, detail = '') => ({ kind, title, action, detail, goal, remaining, progress, weakPoint: null });
    if (unit.state === 'intro') return cue('intro', unit.label, unit.mechanic,
      observer ? '탄을 두 번 되돌려도 차폐가 열립니다.' : '탄 반사나 윗판 밟기도 장갑을 엽니다.');
    if (this._exposed(unit)) return {
      ...cue('opening', observer ? '핵 노출' : '장갑 개방', '다가가서 클릭 · J', observer ? '접힌 중앙부를 밟아도 됩니다.' : '열린 동안 연속으로 타격하세요.'),
      remaining: Math.max(remaining, unit.jammedUntil - this.world.time, 0),
      weakPoint: { x: unit.body.position.x, y: unit.body.position.y, r: observer ? 24 : 19 },
    };
    if (unit.state === 'windup') {
      if (unit.attackKind === 'dive') return cue('dodge', '급강하 준비', '표시된 자리에서 벗어나세요', '착지하면 핵이 열립니다.');
      if (unit.attackKind === 'charge') return cue('brace', '돌진 준비', '상자 뒤에서 기다리세요', '화물과 부딪히면 장갑이 열립니다.');
      return cue('reflect', observer ? '반사 기회' : '톱니탄 준비', '탄이 닿기 직전 클릭 · J', observer ? `차폐 ${unit.shieldCharges}개 남음` : '되돌린 탄이 장갑을 엽니다.');
    }
    if (unit.state === 'dive') return cue('dodge', '급강하', '착지 지점에서 비키세요', '멈추면 반격하세요.');
    if (unit.state === 'charge') return cue('dodge', '돌진', '상자 뒤 또는 점프', '돌진 끝의 낮은 파동도 뛰어넘으세요.');
    if (unit.state === 'fire') return cue('reflect', '탄 반사', '탄이 닿기 직전 클릭 · J', observer ? `차폐 ${unit.shieldCharges}개 남음` : '반사한 뒤 가까이 다가가세요.');
    if (this.world.time < unit.blockedUntil) return cue('blocked', '지금은 막혀 있습니다', observer ? '급강하 뒤 반격 · 탄 반사' : '화물로 막기 · 탄 반사', '주황 장갑에는 정면 타격이 통하지 않습니다.');
    if (!observer && unit.state === 'recover' && unit.attackKind === 'charge') return cue('jump', '낮은 충격파', 'Space로 뛰어넘으세요', '화물이 돌진을 막으면 파동도 멈춥니다.');
    return cue('read', observer ? '차폐 작동 중' : '장갑 작동 중', observer ? '급강하를 유도하거나 탄을 반사하세요' : '화물 뒤에서 돌진을 유도하세요', observer ? `차폐 ${unit.shieldCharges}개 · 열린 핵에 반격` : '윗판을 밟아도 잠시 열립니다.');
  }

  _removeUnitBody(unit) {
    if (unit.bodyRemoved) return;
    unit.bodyRemoved = true;
    this.M.Composite.remove(this.world.world, unit.body);
    this.world.bodies = this.world.bodies.filter(body => body !== unit.body);
    this.world.collidables = this.world.collidables.filter(body => body !== unit.body);
    this.world.bodyById.delete(unit.id);
  }

  _releaseCargo(unit, saved = null, silent = false) {
    if (!unit.dropCargo || unit.dropCreated) return;
    const definition = unit.dropCargo;
    const origin = unit.cargoPart?.position || unit.body.position;
    const direction = Math.sign(unit.impactFacing) || Math.sign(origin.x - this.world.player.position.x) || 1;
    const velocity = saved ? { x: finite(saved.vx, 0) / 60, y: finite(saved.vy, 0) / 60 } : {
      x: clamp(unit.body.velocity.x * .35, -1.2, 1.2) + direction * .65,
      y: clamp(unit.body.velocity.y - 1.7, -5, 6),
    };
    this._removeUnitBody(unit);
    // Stable authored IDs make restore idempotent, even if an older snapshot
    // already contains the prop or is applied twice in one session.
    const body = this.world.bodyById.get(definition.id) || this.world._makeProp({
      ...definition, x: finite(saved?.x, origin.x), y: finite(saved?.y, origin.y),
      angle: finite(saved?.angle, unit.cargoPart?.angle || 0), velocity,
      angularVelocity: saved ? finite(saved.angularVelocity, 0) : direction * .012,
      dropSourceId: unit.id,
    }, this.world.props.length);
    unit.dropCreated = true;
    unit.cargoDrop = {
      phase: saved?.phase === 'landed' ? 'landed' : 'airborne',
      releasedAt: this.world.time - (saved ? Math.max(0, finite(saved.releasedAgo, unit.stateTime - CARGO_RELEASE_DELAY)) : 0),
      landedAt: saved?.phase === 'landed' ? this.world.time - Math.max(0, finite(saved.landedAgo, .2)) : null,
      fallingSpeed: body.velocity.y * 60,
    };
    if (!silent) this.world._emit('enemyCargoRelease', { id: definition.id, sourceId: unit.id, x: body.position.x, y: body.position.y, strength: .35 });
  }

  _landCargo(unit) {
    if (unit.cargoDrop?.phase !== 'airborne') return;
    const body = this.world.bodyById.get(unit.dropCargo.id);
    if (!body) return;
    const bounds = materialBounds(body);
    const supported = this.world.engine.pairs.list.some(pair => {
      if (!pair.isActive || pair.isSensor || pair.bodyA.isSensor || pair.bodyB.isSensor || Math.abs(pair.collision.normal.y) < .45) return false;
      const a = pair.bodyA.parent, b = pair.bodyB.parent;
      const other = a === body ? b : b === body ? a : null;
      if (!other || other === this.world.player || other.plugin.brassbound?.kind === 'enemy' || !this.world.collidables.includes(other)) return false;
      return bounds.max.y <= materialBounds(other).min.y + 10 && body.position.y < other.position.y;
    });
    if (!supported) return;
    unit.cargoDrop.phase = 'landed'; unit.cargoDrop.landedAt = this.world.time;
    const speed = Math.max(0, unit.cargoDrop.fallingSpeed || 0);
    this.world._emit('enemyCargoLand', { id: unit.dropCargo.id, sourceId: unit.id, x: body.position.x, y: bounds.max.y, speed, strength: clamp(speed / 650, .1, 1) });
  }

  _cargoState(unit) {
    if (!unit.dropCargo) return null;
    const cargo = unit.dropCargo, body = unit.dropCreated ? this.world.bodyById.get(cargo.id) : unit.cargoPart;
    const phase = unit.defeated ? unit.cargoDrop?.phase || 'separating' : 'carried';
    const age = unit.defeated ? unit.stateTime : 0;
    const progress = phase === 'separating' ? clamp(age / CARGO_RELEASE_DELAY, 0, 1) : phase === 'landed' ? clamp((this.world.time - unit.cargoDrop.landedAt) / .2, 0, 1) : phase === 'airborne' ? clamp((this.world.time - unit.cargoDrop.releasedAt) / .6, 0, 1) : 0;
    return {
      id: cargo.id, bodyId: cargo.id, phase, progress, age, releaseDelay: CARGO_RELEASE_DELAY,
      x: body?.position.x ?? unit.body.position.x, y: body?.position.y ?? unit.body.position.y,
      w: cargo.w, h: cargo.h, mass: cargo.mass, label: cargo.label, angle: body?.angle || 0,
      source: { x: unit.chassisBody?.position.x ?? unit.body.position.x, y: unit.chassisBody?.position.y ?? unit.body.position.y },
    };
  }

  _defeat(unit, cause, silent = false, savedDrop = null) {
    if (unit.defeated) return;
    unit.hp = 0; unit.defeated = true;
    this._transition(unit, 'offline', .7);
    this.world.combat.removeTarget(unit.id);
    if (unit.dropCargo && !unit.dropCreated) {
      unit.cargoDrop = { phase: 'separating', releasedAt: null, landedAt: null, fallingSpeed: 0 };
      if (silent) {
        unit.stateTime = Math.max(0, finite(savedDrop?.age, 1));
        if (savedDrop && Number.isFinite(savedDrop.carrierX) && Number.isFinite(savedDrop.carrierY)) {
          this.M.Body.setPosition(unit.body, { x: savedDrop.carrierX, y: savedDrop.carrierY });
          this.M.Body.setVelocity(unit.body, { x: finite(savedDrop.carrierVx, 0) / 60, y: finite(savedDrop.carrierVy, 0) / 60 });
        }
        if (savedDrop?.phase !== 'separating') this._releaseCargo(unit, savedDrop || { phase: 'landed', x: unit.home.x, y: unit.floorY - unit.dropCargo.h / 2, vx: 0, vy: 0, angle: 0, angularVelocity: 0 }, true);
      }
      // Keep the loaded compound in contact during the brief separation. The
      // loose body replaces its actual cargo part only when the latch releases.
    } else this._removeUnitBody(unit);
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

  exportState() {
    return {
      defeated: this.units.filter(unit => unit.defeated).map(unit => unit.id),
      introduced: this.units.filter(unit => unit.introduced).map(unit => unit.id),
      cargoDrops: this.units.filter(unit => unit.defeated && unit.dropCargo).map(unit => {
        const drop = this._cargoState(unit), body = unit.dropCreated ? this.world.bodyById.get(unit.dropCargo.id) : unit.cargoPart;
        return { enemyId: unit.id, phase: drop.phase, age: drop.age, x: drop.x, y: drop.y, angle: drop.angle,
          vx: (body?.velocity.x || 0) * 60, vy: (body?.velocity.y || 0) * 60, angularVelocity: body?.angularVelocity || 0,
          releasedAgo: unit.cargoDrop.releasedAt == null ? null : this.world.time - unit.cargoDrop.releasedAt,
          landedAgo: unit.cargoDrop.landedAt == null ? null : this.world.time - unit.cargoDrop.landedAt,
          carrierX: unit.body.position.x, carrierY: unit.body.position.y, carrierVx: unit.body.velocity.x * 60, carrierVy: unit.body.velocity.y * 60 };
      }),
    };
  }

  restoreState(saved = {}) {
    const defeated = new Set(saved.defeated || []);
    const introduced = new Set(saved.introduced || []);
    for (const unit of this.units) if (introduced.has(unit.id)) unit.introduced = true;
    const drops = new Map((saved.cargoDrops || []).map(drop => [drop.enemyId, drop]));
    for (const unit of this.units) if (defeated.has(unit.id)) this._defeat(unit, 'checkpoint', true, drops.get(unit.id));
  }

  getState() {
    return this.units.map(unit => ({
      id: unit.id, kind: unit.kind, type: unit.kind, groupId: unit.groupId,
      name: unit.label, label: unit.label, miniboss: unit.miniboss,
      x: unit.body.position.x, y: unit.body.position.y, w: unit.w, h: unit.h, angle: unit.body.angle, facing: unit.facing,
      chassis: unit.chassis ? { x: unit.chassisBody.position.x, y: unit.chassisBody.position.y, w: unit.chassis.w, h: unit.chassis.h, angle: unit.chassisBody.angle } : null,
      cargoDrop: this._cargoState(unit),
      vx: unit.body.velocity.x * 60, vy: unit.body.velocity.y * 60,
      hp: unit.hp, maxHp: unit.maxHp, active: unit.active, defeated: unit.defeated, dead: unit.defeated,
      state: unit.state, attackKind: unit.attackKind || null, stateProgress: clamp(unit.stateTime / unit.stateDuration, 0, 1), offlineTime: unit.defeated ? unit.stateTime : 0,
      vulnerable: this._exposed(unit), shielded: unit.miniboss && !this._exposed(unit), shieldCharges: unit.kind === 'observer' ? unit.shieldCharges : unit.miniboss && !this._exposed(unit) ? 1 : 0,
      contactDanger: !unit.defeated && !['stunned', 'intro', 'arrivalPending'].includes(unit.state) && !this.inputLocked && !this.world.cinematic,
      topArmor: unit.topArmor, stompable: !unit.defeated && this._canStomp(unit), topDanger: !unit.defeated && !this._canStomp(unit), stompWidth: unit.stompWidth || unit.w, stompBehavior: unit.stompBehavior,
      stompHint: unit.kind === 'warden' ? '윗판을 밟으면 잠시 장갑이 열립니다' : unit.kind === 'observer' ? this._canStomp(unit) ? '날개가 접힌 동안 밟기 가능' : '날개 칼날 위험 · 반사 또는 급강하 뒤 반격' : this._canStomp(unit) ? '위에서 밟으면 파괴' : unit.topArmor === 'spikes' ? '가시 위에 닿으면 피해' : '회전날 위에 닿으면 피해',
      visualScale: unit.visualScale || 1, hitFlash: this.world.time < unit.hitUntil, impactKind: unit.impactKind, impactFacing: unit.impactFacing,
      intro: unit.miniboss ? { active: unit.state === 'intro', progress: unit.state === 'intro' ? clamp(unit.stateTime / unit.stateDuration, 0, 1) : 1, duration: unit.introDuration, headline: unit.label, mechanic: unit.mechanic || '', emblem: unit.emblem || (unit.kind === 'warden' ? 'freight' : 'observatory') } : null,
      cue: this._cue(unit),
      target: { ...unit.target }, warning: unit.warning ? { ...unit.warning } : null,
    }));
  }
}
