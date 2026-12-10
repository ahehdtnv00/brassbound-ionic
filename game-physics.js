// BRASSBOUND physics. Matter handles contact, mass, friction and hinges;
// the controller supplies a limited walking force and a unilateral cable.
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));
const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const overlaps = (a, b) => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y;
const boxBounds = s => ({ min: { x: s.x - s.w / 2, y: s.y - s.h / 2 }, max: { x: s.x + s.w / 2, y: s.y + s.h / 2 } });
const localPoint = (body, point) => {
  const x = point.x - body.position.x, y = point.y - body.position.y;
  return { x: x * Math.cos(body.angle) + y * Math.sin(body.angle), y: -x * Math.sin(body.angle) + y * Math.cos(body.angle) };
};
const worldPoint = (body, point) => body ? {
  x: body.position.x + point.x * Math.cos(body.angle) - point.y * Math.sin(body.angle),
  y: body.position.y + point.x * Math.sin(body.angle) + point.y * Math.cos(body.angle),
} : { ...point };

export const PHYSICS = Object.freeze({
  step: 1 / 120, playerWidth: 36, playerHeight: 50,
  gravity: 1.5, walkSpeed: 5.8, jumpSpeed: 10.8,
  grappleRange: 540, minRope: 60, maxRope: 560, reelSpeed: 125,
  coyoteSeconds: .105, jumpBufferSeconds: .13,
});

export class PhysicsWorld {
  constructor(Matter, level = {}) {
    if (!Matter?.Engine || !Matter?.Bodies) throw new Error('Matter.js must be loaded before PhysicsWorld.');
    this.M = Matter;
    this.level = level;
    this.eventSequence = 0;
    this.checkpoint = null;
    this._create();
  }

  _create(spawnOverride) {
    const M = this.M;
    this.engine = M.Engine.create({ enableSleeping: false, positionIterations: 9, velocityIterations: 8, constraintIterations: 5 });
    this.engine.gravity.y = PHYSICS.gravity;
    this.engine.gravity.scale = .001;
    this.world = this.engine.world;
    this.time = 0;
    this.accumulator = 0;
    this.dead = false;
    this.won = false;
    this.grounded = false;
    this.facing = 1;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumpHeld = false;
    this.ignoreGroundUntil = 0;
    this.events = [];
    this.pendingEvents = [];
    this.updating = false;
    this.collected = new Set();
    this.bodies = [];
    this.bodyById = new Map();
    this.collidables = [];
    this.props = [];
    this.plates = [];
    this.doors = [];
    this.joints = [];
    this.rope = null;
    this.lastImpact = new Map();
    this.spawn = { x: finite(this.level.spawn?.x, 100), y: finite(this.level.spawn?.y, 500), ...spawnOverride };
    this.anchors = (this.level.anchors || []).map((a, i) => ({ ...a, id: a.id || `anchor-${i}`, r: a.r || 12 }));
    this.collectibles = (this.level.collectibles || []).map((c, i) => ({ ...c, id: c.id || `core-${i}`, r: c.r || 14 }));

    (this.level.solids || []).forEach((s, i) => {
      const body = M.Bodies.rectangle(s.x, s.y, s.w, s.h, { isStatic: true, angle: finite(s.angle), friction: .48, restitution: .02 });
      this._add(body, { ...s, id: s.id || `solid-${i}`, kind: s.kind || 'stone', w: s.w, h: s.h, magnetic: !!s.magnetic });
    });
    (this.level.props || []).forEach((p, i) => this._makeProp(p, i));
    (this.level.plates || []).forEach((p, i) => {
      const item = { ...p, id: p.id || `plate-${i}`, w: p.w || 84, h: p.h || 10, minMass: p.minMass ?? 4, active: false, weight: 0, releaseAt: 0 };
      item.body = M.Bodies.rectangle(item.x, item.y, item.w, item.h, { isStatic: true, friction: .5 });
      this._add(item.body, { id: item.id, kind: 'plate', w: item.w, h: item.h, magnetic: false });
      this.plates.push(item);
    });
    (this.level.doors || []).forEach((d, i) => {
      const item = { ...d, id: d.id || `door-${i}`, w: d.w || 48, h: d.h || 170, progress: 0, open: false, targetOpen: false, jammed: false };
      item.travel = d.travel || item.h + 18;
      item.body = M.Bodies.rectangle(item.x, item.y, item.w, item.h, { isStatic: true, friction: .3 });
      this._add(item.body, { id: item.id, kind: 'door', w: item.w, h: item.h, magnetic: false });
      this.doors.push(item);
    });

    const shape = M.Bodies.rectangle(this.spawn.x, this.spawn.y, PHYSICS.playerWidth, PHYSICS.playerHeight, {
      chamfer: { radius: 10 }, friction: 0, frictionStatic: 0, restitution: 0,
    });
    this.foot = M.Bodies.rectangle(this.spawn.x, this.spawn.y + PHYSICS.playerHeight / 2 - 1, PHYSICS.playerWidth - 13, 7, { isSensor: true });
    this.player = M.Body.create({
      label: 'player', parts: [shape, this.foot], friction: 0, frictionStatic: 0,
      frictionAir: .013, restitution: 0, slop: .015,
    });
    M.Body.setMass(this.player, 1);
    M.Body.setInertia(this.player, Infinity);
    this.player.plugin.brassbound = { id: 'player', kind: 'player', w: PHYSICS.playerWidth, h: PHYSICS.playerHeight };
    M.Composite.add(this.world, this.player);
    this._onCollision = event => this._collisions(event);
    this._beforeSolve = () => this._updateRope();
    M.Events.on(this.engine, 'collisionStart', this._onCollision);
    M.Events.on(this.engine, 'beforeSolve', this._beforeSolve);
  }

  _add(body, meta) {
    body.label = meta.id;
    body.plugin.brassbound = meta;
    this.bodies.push(body);
    this.bodyById.set(meta.id, body);
    this.collidables.push(body);
    this.M.Composite.add(this.world, body);
    return body;
  }

  _makeProp(p, i) {
    const M = this.M;
    const kind = p.kind || 'crate';
    const defaults = kind === 'plank' ? { w: 180, h: 20, mass: 3 } : kind === 'pendulum' ? { r: 27, mass: 10 } : kind === 'ball' ? { r: 24, mass: 5 } : { w: 52, h: 52, mass: 6 };
    const meta = { ...defaults, ...p, id: p.id || `prop-${i}`, kind, magnetic: p.magnetic !== false };
    const options = { angle: finite(p.angle), friction: p.friction ?? .22, frictionStatic: p.frictionStatic ?? .48, frictionAir: p.frictionAir ?? .002, restitution: p.restitution ?? .08, slop: .02 };
    const body = meta.r ? M.Bodies.circle(p.x, p.y, meta.r, options) : M.Bodies.rectangle(p.x, p.y, meta.w, meta.h, { ...options, chamfer: { radius: kind === 'crate' ? 3 : 1 } });
    M.Body.setMass(body, meta.mass);
    this._add(body, meta);
    this.props.push(body);
    if (p.pivot) {
      const hinge = kind === 'plank' && !p.length;
      const offset = hinge ? localPoint(body, p.pivot) : { x: 0, y: 0 };
      const attachment = worldPoint(body, offset);
      const constraint = M.Constraint.create({ pointA: { ...p.pivot }, bodyB: body, pointB: { x: attachment.x - body.position.x, y: attachment.y - body.position.y }, length: hinge ? 0 : p.length ?? distance(p.pivot, body.position), stiffness: .98, damping: .012 });
      M.Composite.add(this.world, constraint);
      this.joints.push({ id: `${meta.id}-joint`, body, pointA: { ...p.pivot }, pointB: offset, constraint, kind: hinge ? 'hinge' : 'chain' });
    }
    if (p.velocity) M.Body.setVelocity(body, p.velocity);
    if (p.angularVelocity) M.Body.setAngularVelocity(body, p.angularVelocity);
  }

  _emit(type, detail = {}) {
    const event = { type, seq: ++this.eventSequence, time: this.time, ...detail };
    (this.updating ? this.events : this.pendingEvents).push(event);
  }

  _collisions(event) {
    for (const pair of event.pairs) {
      if (pair.isSensor || pair.bodyA.isSensor || pair.bodyB.isSensor) continue;
      const a = pair.bodyA.parent, b = pair.bodyB.parent;
      const speed = Math.hypot(a.velocity.x - b.velocity.x, a.velocity.y - b.velocity.y);
      if (speed < 1.6) continue;
      const key = [a.id, b.id].sort((x, y) => x - y).join(':');
      if (this.time - (this.lastImpact.get(key) ?? -100) < .1) continue;
      this.lastImpact.set(key, this.time);
      const p = pair.collision.supports.find(Boolean) || a.position;
      this._emit('impact', { x: p.x, y: p.y, speed, strength: clamp(speed / 12), bodyId: a === this.player ? b.label : a.label });
    }
  }

  update(dt, input = {}) {
    if (!this.engine) return this.getState();
    this.events = this.pendingEvents.splice(0);
    if (this.dead || this.won) return this.getState();
    this.updating = true;
    const jumping = !!input.jump;
    if (input.jumpPressed || (jumping && !this.jumpHeld)) this.jumpBuffer = PHYSICS.jumpBufferSeconds;
    this.jumpHeld = jumping;
    this.accumulator = Math.min(.25, this.accumulator + clamp(dt, 0, .25));
    const move = clamp(input.move ?? input.axisX ?? 0, -1, 1);
    const reel = clamp(input.reel ?? 0, -1, 1);
    let steps = 0;
    while (this.accumulator + 1e-10 >= PHYSICS.step && steps++ < 30 && !this.dead && !this.won) {
      this._step(move, reel);
      this.accumulator -= PHYSICS.step;
    }
    this.updating = false;
    return this.getState();
  }

  _step(move, reelInput) {
    const M = this.M, dt = PHYSICS.step, body = this.player;
    this.time += dt;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? PHYSICS.coyoteSeconds : Math.max(0, this.coyote - dt);
    if (move) this.facing = Math.sign(move);
    const velocity = body.velocity;
    let force = 0;
    if (this.grounded) {
      force = clamp((move * PHYSICS.walkSpeed - velocity.x) * .0016, -.0075, .0075);
    } else if (move && (Math.abs(velocity.x) < 10.8 || Math.sign(move) !== Math.sign(velocity.x))) {
      force = .00064 * move;
    }
    M.Body.applyForce(body, body.position, { x: force * body.mass, y: 0 });
    body.frictionAir = this.rope ? .0017 : this.grounded ? .013 : .006;
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      M.Body.setVelocity(body, { x: body.velocity.x, y: -PHYSICS.jumpSpeed });
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.ignoreGroundUntil = this.time + .1;
      this._emit('jump', { x: body.position.x, y: body.position.y + PHYSICS.playerHeight / 2 });
    }
    if (this.rope) {
      if (reelInput) this.reel(reelInput * PHYSICS.reelSpeed * dt);
    }
    this._updatePlatesAndDoors(dt);
    const oldGrounded = this.grounded;
    const fallingSpeed = body.velocity.y;
    M.Engine.update(this.engine, dt * 1000);
    // Capsule stays upright; high-speed travel stays bounded between fixed
    // contact steps, rather than teleporting through the thin stage pieces.
    if (Math.abs(body.velocity.x) > 24 || Math.abs(body.velocity.y) > 28) M.Body.setVelocity(body, { x: clamp(body.velocity.x, -24, 24), y: clamp(body.velocity.y, -28, 28) });
    this.grounded = this.time > this.ignoreGroundUntil && this._isGrounded();
    if (this.grounded && !oldGrounded && fallingSpeed > 1.4) this._emit('land', { x: body.position.x, y: body.position.y + PHYSICS.playerHeight / 2, strength: clamp(fallingSpeed / 13) });
    this._checkProgress();
  }

  _isGrounded() {
    const collisions = this.M.Query.collides(this.foot, this.collidables.filter(b => !b.isSensor));
    return collisions.some(c => {
      const other = c.bodyA.parent === this.player ? c.bodyB.parent : c.bodyA.parent;
      return other !== this.player && Math.abs(c.normal.y) > .46 && other.bounds.max.y > this.player.position.y + 12;
    });
  }

  _updatePlatesAndDoors(dt) {
    const M = this.M;
    for (const plate of this.plates) {
      const top = plate.y - plate.h / 2;
      plate.weight = [this.player, ...this.props].reduce((sum, body) => {
        const b = body.bounds;
        const overlap = Math.min(b.max.x, plate.x + plate.w / 2) - Math.max(b.min.x, plate.x - plate.w / 2);
        const rests = overlap > 10 && b.max.y >= top - 9 && b.max.y <= top + 17 && b.min.y < top;
        // A box that only grazes the plate still rests mostly on the floor.
        // Apportion its load across the supported footprint instead of
        // crediting its entire mass at the first few overlapping pixels.
        const supported = clamp(overlap / Math.min(plate.w, b.max.x - b.min.x));
        return sum + (rests ? body.mass * supported : 0);
      }, 0);
      const pressed = plate.weight >= plate.minMass - .001;
      if (pressed) plate.releaseAt = this.time + .25;
      const active = pressed || this.time < plate.releaseAt;
      if (active !== plate.active) this._emit('plate', { id: plate.id, active, x: plate.x, y: plate.y });
      plate.active = active;
    }
    for (const door of this.doors) {
      const linked = this.plates.filter(p => p.id === door.plateId || p.doorId === door.id || door.plateIds?.includes(p.id));
      door.targetOpen = door.initiallyOpen || (linked.length > 0 && (door.requireAll ? linked.every(p => p.active) : linked.some(p => p.active)));
      const oldProgress = door.progress;
      let next = clamp(oldProgress + (door.targetOpen ? 1 : -1) * dt * 2.2);
      door.jammed = false;
      if (next < oldProgress) {
        const bounds = boxBounds({ x: door.x, y: door.y - door.travel * next, w: door.w + 3, h: door.h + 3 });
        door.jammed = [this.player, ...this.props].some(body => overlaps(bounds, body.bounds));
        if (door.jammed) next = oldProgress;
      }
      door.progress = next;
      const open = next > .995;
      if (open !== door.open) this._emit('door', { id: door.id, open, x: door.x, y: door.y });
      door.open = open;
      M.Body.setPosition(door.body, { x: door.x, y: door.y - door.travel * next });
      door.body.isSensor = open;
    }
  }

  _checkProgress() {
    const p = this.player.position;
    const contact = boxBounds({ x: p.x, y: p.y, w: PHYSICS.playerWidth * .7, h: PHYSICS.playerHeight * .8 });
    if (p.y > (this.level.height || 900) + 120 || p.x < -160 || p.x > (this.level.width || 2400) + 160 || (this.level.hazards || []).some(h => overlaps(contact, boxBounds(h)))) {
      this.dead = true;
      this.releaseGrapple();
      this._emit('death', { x: p.x, y: p.y });
      return;
    }
    for (const core of this.collectibles) {
      if (!this.collected.has(core.id) && distance(p, core) < core.r + 25) {
        this.collected.add(core.id);
        this._emit('collect', { id: core.id, x: core.x, y: core.y, count: this.collected.size });
      }
    }
    const checkpoints = this.level.checkpoints || this.level.checkpoint || [];
    for (const check of Array.isArray(checkpoints) ? checkpoints : [checkpoints]) {
      if (this.checkpoint?.id === check.id || !overlaps(contact, boxBounds({ w: 70, h: 100, ...check }))) continue;
      this.checkpoint = { id: check.id || 'checkpoint', x: check.spawn?.x ?? check.x, y: check.spawn?.y ?? check.y };
      this._emit('checkpoint', { ...this.checkpoint });
    }
    const exit = this.level.exit;
    const required = exit?.requires || (this.level.requireCollectibles ? this.collectibles.map(c => c.id) : []);
    if (exit && required.every(id => this.collected.has(id)) && overlaps(contact, boxBounds({ w: 72, h: 110, ...exit }))) {
      this.won = true;
      this.releaseGrapple();
      this.M.Body.setVelocity(this.player, { x: 0, y: 0 });
      this._emit('win', { x: p.x, y: p.y, collected: this.collected.size, total: this.collectibles.length, time: this.time });
    }
  }

  findGrappleTarget(x, y) {
    const aim = { x: finite(x), y: finite(y) }, origin = this.player.position;
    const candidates = [];
    for (const anchor of this.anchors) {
      const aimDistance = distance(aim, anchor), reach = distance(origin, anchor);
      if (aimDistance <= (anchor.aimRadius || 76) && reach <= PHYSICS.grappleRange) candidates.push({ id: anchor.id, kind: 'anchor', point: { x: anchor.x, y: anchor.y }, body: null, score: aimDistance, reach });
    }
    for (const body of this.bodies) {
      const meta = body.plugin.brassbound;
      if (!meta.magnetic || body.isSensor) continue;
      const near = { x: clamp(aim.x, body.bounds.min.x, body.bounds.max.x), y: clamp(aim.y, body.bounds.min.y, body.bounds.max.y) };
      const aimDistance = distance(aim, near), reach = distance(origin, near);
      if (aimDistance <= 38 && reach <= PHYSICS.grappleRange) candidates.push({ id: meta.id, kind: meta.kind, point: near, body, score: aimDistance + 12, reach });
    }
    return candidates.sort((a, b) => a.score - b.score || a.reach - b.reach)[0] || null;
  }

  setGrapple(x, y) {
    if (this.dead || this.won) return false;
    const target = this.findGrappleTarget(x, y);
    if (!target) { this._emit('miss', { x, y }); return false; }
    this.releaseGrapple(false);
    const pointA = { x: 0, y: -6 };
    const pointB = target.body ? localPoint(target.body, target.point) : { ...target.point };
    const a = worldPoint(this.player, pointA);
    const length = clamp(distance(a, target.point), PHYSICS.minRope, PHYSICS.maxRope);
    const constraintPointB = target.body ? { x: target.point.x - target.body.position.x, y: target.point.y - target.body.position.y } : { ...pointB };
    const constraint = this.M.Constraint.create({ bodyA: this.player, pointA: { ...pointA }, bodyB: target.body || undefined, pointB: constraintPointB, length, stiffness: .92, damping: .012 });
    this.M.Composite.add(this.world, constraint);
    this.rope = { constraint, pointA, pointB, targetBody: target.body, targetId: target.id, length, tension: 0, targetKind: target.kind };
    this._emit('grapple', { id: target.id, x: target.point.x, y: target.point.y, length });
    return true;
  }

  _updateRope() {
    const rope = this.rope;
    if (!rope) return;
    const a = worldPoint(this.player, rope.pointA), b = worldPoint(rope.targetBody, rope.pointB);
    const d = distance(a, b), stretch = d - rope.length;
    rope.constraint.length = rope.length;
    // A slack cable supplies no compression. Matter's rigid constraint is
    // enabled only at extension, so swinging preserves tangential motion.
    const taut = stretch > 0;
    rope.constraint.stiffness = taut ? .92 : 0;
    rope.constraint.damping = taut ? .006 : 0;
    if (!taut) {
      // This runs after Matter integrates velocity (beforeSolve). Choosing
      // tautness before integration would push a jumping player away from
      // the anchor for one solver step, as if the cable were a solid rod.
      this.player.constraintImpulse.x = 0;
      this.player.constraintImpulse.y = 0;
      this.player.constraintImpulse.angle = 0;
    }
    rope.tension = clamp((stretch + .5) / 9);
  }

  reel(amount) {
    if (!this.rope || !Number.isFinite(amount)) return;
    this.rope.length = clamp(this.rope.length - amount, PHYSICS.minRope, PHYSICS.maxRope);
  }

  releaseGrapple(emit = true) {
    if (!this.rope) return;
    const rope = this.rope;
    this.M.Composite.remove(this.world, rope.constraint);
    this.rope = null;
    this.player.constraintImpulse.x = 0;
    this.player.constraintImpulse.y = 0;
    this.player.constraintImpulse.angle = 0;
    if (emit) this._emit('release', { x: this.player.position.x, y: this.player.position.y, targetId: rope.targetId });
  }

  getState() {
    const p = this.player;
    return {
      player: p ? { x: p.position.x, y: p.position.y, vx: p.velocity.x * 60, vy: p.velocity.y * 60, angle: p.angle, grounded: this.grounded, facing: this.facing, w: PHYSICS.playerWidth, h: PHYSICS.playerHeight } : null,
      bodies: this.bodies.map(body => ({ ...body.plugin.brassbound, x: body.position.x, y: body.position.y, angle: body.angle, isStatic: body.isStatic, mass: body.mass, vertices: body.vertices.map(v => ({ x: v.x, y: v.y })) })),
      anchors: this.anchors.map(a => ({ ...a })),
      rope: this.rope ? { a: worldPoint(p, this.rope.pointA), b: worldPoint(this.rope.targetBody, this.rope.pointB), length: this.rope.length, tension: this.rope.tension, targetId: this.rope.targetId, targetKind: this.rope.targetKind } : null,
      joints: this.joints.map(j => ({ id: j.id, kind: j.kind, a: { ...j.pointA }, b: worldPoint(j.body, j.pointB), length: j.constraint.length })),
      plates: this.plates.map(({ body, ...plate }) => ({ ...plate })),
      doors: this.doors.map(({ body, ...door }) => ({ ...door, bodyY: body.position.y })),
      collectibles: this.collectibles.map(c => ({ ...c, collected: this.collected.has(c.id) })),
      collected: [...this.collected], checkpoint: this.checkpoint ? { ...this.checkpoint } : null,
      events: [...this.events, ...this.pendingEvents], dead: this.dead, won: this.won, time: this.time,
    };
  }

  reset({ checkpoint = false } = {}) {
    const spawn = checkpoint && this.checkpoint ? { x: this.checkpoint.x, y: this.checkpoint.y } : undefined;
    const oldCheckpoint = checkpoint ? this.checkpoint : null;
    const savedCollected = checkpoint ? [...this.collected] : [];
    this.destroy();
    this.checkpoint = oldCheckpoint;
    this._create(spawn);
    this.collected = new Set(savedCollected);
    return this.getState();
  }

  destroy() {
    if (!this.engine) return;
    this.M.Events.off(this.engine, 'collisionStart', this._onCollision);
    this.M.Events.off(this.engine, 'beforeSolve', this._beforeSolve);
    this.M.Composite.clear(this.engine.world, false);
    this.M.Engine.clear(this.engine);
    this.rope = null;
    this.engine = null;
  }
}
