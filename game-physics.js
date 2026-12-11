// BRASSBOUND physics. Matter handles contact, mass, friction and hinges;
// the controller supplies a limited walking force and a unilateral cable.
import { BossEncounter } from './game-boss.js?v=5.4.1';
import { CombatSystem } from './game-combat.js?v=5.2.0';
import { EnemyDirector } from './game-enemies.js?v=5.2.0';
import { normaliseRunState } from './game-run.js?v=5.1.0';
import { getGrappleGrip } from './game-player-motion.js?v=5.2.0';
import { getDifficulty, WORKSHOP_ITEMS } from './game-difficulty.js?v=5.1.0';
import { CollapseEscape } from './game-escape.js?v=5.4.1';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));
const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const cycle = value => ((value % 1) + 1) % 1;
const PLAYER_COLLISION_CATEGORY = 0x0002;
const overlaps = (a, b) => a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y;
const boxBounds = s => ({ min: { x: s.x - s.w / 2, y: s.y - s.h / 2 }, max: { x: s.x + s.w / 2, y: s.y + s.h / 2 } });
// Matter's broad-phase bounds include a velocity margin. Contact support and
// motor clearance need the actual material, excluding the player's foot sensor.
const materialBounds = body => {
  const parts = body.parts.length > 1 ? body.parts.slice(1).filter(part => !part.isSensor) : [body];
  const result = { min: { x: Infinity, y: Infinity }, max: { x: -Infinity, y: -Infinity } };
  for (const part of parts) for (const vertex of part.vertices) {
    result.min.x = Math.min(result.min.x, vertex.x); result.min.y = Math.min(result.min.y, vertex.y);
    result.max.x = Math.max(result.max.x, vertex.x); result.max.y = Math.max(result.max.y, vertex.y);
  }
  return result;
};
const localPoint = (body, point) => {
  const x = point.x - body.position.x, y = point.y - body.position.y;
  return { x: x * Math.cos(body.angle) + y * Math.sin(body.angle), y: -x * Math.sin(body.angle) + y * Math.cos(body.angle) };
};
const worldPoint = (body, point) => body ? {
  x: body.position.x + point.x * Math.cos(body.angle) - point.y * Math.sin(body.angle),
  y: body.position.y + point.x * Math.sin(body.angle) + point.y * Math.cos(body.angle),
} : { ...point };
const copyProgress = snapshot => ({
  runState: normaliseRunState(snapshot.runState),
  levers: (snapshot.levers || []).map(([id, active]) => [id, active]),
  sequences: (snapshot.sequences || []).map(([id, state]) => [id, { ...state }]),
  pressureCircuits: (snapshot.pressureCircuits || []).map(([id, state]) => [id, { ...state }]),
  enemies: snapshot.enemies ? { ...snapshot.enemies, defeated: [...(snapshot.enemies.defeated || [])], introduced: [...(snapshot.enemies.introduced || [])], cargoDrops: (snapshot.enemies.cargoDrops || []).map(drop => ({ ...drop })) } : null,
  collected: [...(snapshot.collected || [])],
});

export const PHYSICS = Object.freeze({
  step: 1 / 120, playerWidth: 36, playerHeight: 50,
  gravity: 1.5, walkSpeed: 5.8, jumpSpeed: 10.8,
  grappleRange: 400, propGrappleRange: 220, minRope: 90, maxRope: 400, reelSpeed: 125,
  coyoteSeconds: .105, jumpBufferSeconds: .13, interactBufferSeconds: .16,
});

export class PhysicsWorld {
  constructor(Matter, level = {}, { runState, difficulty } = {}) {
    if (!Matter?.Engine || !Matter?.Bodies) throw new Error('Matter.js must be loaded before PhysicsWorld.');
    this.M = Matter;
    this.level = level;
    this.difficulty = getDifficulty(difficulty ?? runState?.difficulty);
    this.entryRunState = normaliseRunState({ ...runState, difficulty: this.difficulty.id }, level.playerMaxHp || 5);
    if (this.entryRunState.hp <= 0) this.entryRunState.hp = this.entryRunState.maxHp / 2;
    this.eventSequence = 0;
    this.checkpoint = null;
    this.checkpointLevers = null;
    this.checkpointSequences = null;
    this.checkpointPressure = null;
    this.checkpointEnemies = null;
    this.checkpointRunState = null;
    this.checkpointCollected = [];
    this.entrySnapshot = null;
    this._create();
  }

  get inputLocked() { return !!(this.cinematic || this.boss?.inputLocked || this.enemies?.inputLocked || this.portalPending); }

  _create(spawnOverride) {
    const M = this.M;
    this.engine = M.Engine.create({ enableSleeping: false, positionIterations: 9, velocityIterations: 8, constraintIterations: 5 });
    this.engine.gravity.y = PHYSICS.gravity;
    this.engine.gravity.scale = .001;
    this.world = this.engine.world;
    this.time = 0;
    this.accumulator = 0;
    this.dead = false;
    this.death = null;
    this.won = false;
    this.grounded = false;
    this.pushing = null;
    this.facing = 1;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumpHeld = false;
    this.interactHeld = false;
    this.interactBuffer = 0;
    this.pipeHeld = false;
    this.pipeBuffer = 0;
    this.ignoreGroundUntil = 0;
    this.events = [];
    this.pendingEvents = [];
    this.updating = false;
    this.collected = new Set();
    this.bodies = [];
    this.bodyById = new Map();
    this.collidables = [];
    this.oneWayDecks = [];
    this.playerFeetBeforeStep = null;
    this.props = [];
    this.plates = [];
    this.doors = [];
    this.conveyors = [];
    this.lifts = [];
    this.levers = (this.level.levers || []).map((lever, i) => ({ ...lever, id: lever.id || `lever-${i}`, radius: Math.max(20, finite(lever.radius, 95)), active: !!lever.initial }));
    this.sequenceLocks = (this.level.sequenceLocks || []).map((lock, i) => {
      const levers = [...(lock.levers || [])];
      return { ...lock, id: lock.id || `sequence-${i}`, levers, total: levers.length, progress: lock.initial ? levers.length : 0, complete: !!lock.initial && levers.length > 0, failedUntil: 0 };
    });
    this.pressureCircuits = (this.level.pressureCircuits || []).map((circuit, i) => ({
      ...circuit, id: circuit.id || `pressure-${i}`, pressure: clamp(finite(circuit.initialPressure), 0, 100),
      safeMin: clamp(finite(circuit.safeMin, 40), 0, 99), safeMax: clamp(finite(circuit.safeMax, 70), 1, 100),
      inletRate: Math.max(0, finite(circuit.inletRate, 18)), exhaustRate: Math.max(0, finite(circuit.exhaustRate, 24)),
      powerDraw: Math.max(0, finite(circuit.powerDraw, 6)), holdTime: Math.max(.2, finite(circuit.holdTime, 1.1)),
      charge: 0, complete: false, delivering: false, inletOpen: false, exhaustOpen: false, powerOpen: false, flow: 0,
    }));
    this.fragiles = [];
    this.steamJets = [];
    this.boss = null;
    this.escape = null;
    this.combat = null;
    this.enemies = null;
    this.ridingLift = null;
    this.joints = [];
    this.rope = null;
    this.portalPending = false;
    this.cinematic = null;
    this.cinematicQueue = [];
    this.cinematicInputGate = new Set();
    this.cinematicEndedThisUpdate = false;
    this.portals = (this.level.portals || []).map(portal => ({ w: 100, h: 110, radius: 72, ...portal }));
    this.rewardPickups = (this.level.rewardPickups || []).map(reward => ({ r: 22, ...reward }));
    this.claimedRewards = new Set(this.entryRunState.claimedRewards);
    this.claimedParts = new Set(this.entryRunState.claimedParts);
    this.seenCinematics = new Set(this.entryRunState.seenCinematics);
    this.bossProgress = { ...this.entryRunState.bossProgress };
    this.purchases = this.entryRunState.purchases;
    this.resourceRevision = this.entryRunState.resourceRevision;
    this.lastImpact = new Map();
    this.spawn = { x: finite(this.level.spawn?.x, 100), y: finite(this.level.spawn?.y, 500), ...spawnOverride };
    this.anchors = (this.level.anchors || []).map((a, i) => ({ ...a, id: a.id || `anchor-${i}`, r: a.r || 12 }));
    this.collectibles = (this.level.collectibles || []).map((c, i) => ({ ...c, id: c.id || `core-${i}`, r: c.r || 14 }));
    for (const core of this.collectibles) if (this.claimedParts.has(core.id)) this.collected.add(core.id);

    (this.level.solids || []).forEach((s, i) => {
      const body = M.Bodies.rectangle(s.x, s.y, s.w, s.h, { isStatic: true, angle: finite(s.angle), friction: .48, restitution: .02 });
      this._add(body, { ...s, id: s.id || `solid-${i}`, kind: s.kind || 'stone', w: s.w, h: s.h, magnetic: !!s.magnetic });
    });
    for (const portal of this.portals.filter(item => item.kind === 'pipe' && item.pipe)) {
      const { rimY, baseY, width } = portal.pipe;
      portal.bodyId = `${portal.id}-body`;
      const body = M.Bodies.rectangle(portal.x, (rimY + baseY) / 2, width, baseY - rimY, { isStatic: true, friction: .55, restitution: 0 });
      this._add(body, { id: portal.bodyId, kind: 'pipe', portalId: portal.id, w: width, h: baseY - rimY, magnetic: false });
    }
    (this.level.props || []).forEach((p, i) => this._makeProp(p, i));
    (this.level.conveyors || []).forEach((c, i) => {
      const baseSpeed = clamp(finite(c.speed, 85), -240, 240);
      const item = { ...c, id: c.id || `conveyor-${i}`, w: c.w || 200, h: c.h || 22, onSpeed: c.reverseWhenActive ? -baseSpeed : baseSpeed, offSpeed: clamp(finite(c.offSpeed, c.reverseWhenActive ? baseSpeed : 0), -240, 240), phase: 0 };
      item.powered = !item.leverId || this.levers.some(lever => lever.id === item.leverId && lever.active);
      item.speed = item.powered ? item.onSpeed : item.offSpeed;
      item.active = item.speed !== 0;
      item.body = M.Bodies.rectangle(item.x, item.y, item.w, item.h, { isStatic: true, friction: .85, frictionStatic: 1 });
      this._add(item.body, { id: item.id, kind: 'conveyor', w: item.w, h: item.h, magnetic: !!c.magnetic });
      this.conveyors.push(item);
    });
    (this.level.lifts || []).forEach((l, i) => {
      const travel = finite(l.travel, -180), phase = cycle(finite(l.phase));
      const progress = (1 - Math.cos(phase * Math.PI * 2)) / 2;
      const endpointPause = clamp(finite(l.endpointPause), 0, 6);
      const item = { ...l, id: l.id || `lift-${i}`, baseX: l.x, baseY: l.y, w: l.w || 180, h: l.h || 22, axis: l.axis === 'x' ? 'x' : 'y', travel, period: Math.max(finite(l.period, 6), Math.abs(travel) * Math.PI / 240, 1), phase, progress, endpointPause, pauseRemaining: phase === 0 || phase === .5 ? endpointPause : 0, active: !l.leverId || this.levers.some(lever => lever.id === l.leverId && lever.active), blocked: false, clockDirection: 1, velocity: { x: 0, y: 0 } };
      item.x = item.baseX + (item.axis === 'x' ? progress * travel : 0);
      item.y = item.baseY + (item.axis === 'y' ? progress * travel : 0);
      item.body = M.Bodies.rectangle(item.x, item.y, item.w, item.h, { isStatic: true, friction: .75, frictionStatic: 1 });
      item.awaitingPassenger = !!l.waitForPassenger;
      this._add(item.body, { id: item.id, kind: 'lift', w: item.w, h: item.h, magnetic: l.magnetic !== false });
      this.lifts.push(item);
    });
    (this.level.fragiles || []).forEach((f, i) => {
      const item = { ...f, id: f.id || `fragile-${i}`, w: f.w || 160, h: f.h || 20, breakAfter: Math.max(.15, finite(f.breakAfter, .9)), armed: false, armedAt: null, broken: false, active: true, progress: 0 };
      item.remaining = item.breakAfter;
      item.body = M.Bodies.rectangle(item.x, item.y, item.w, item.h, { friction: .55, frictionStatic: .8, restitution: .04 });
      M.Body.setMass(item.body, Math.max(2, finite(f.mass, item.w * item.h * .002)));
      M.Body.setStatic(item.body, true);
      this._add(item.body, { id: item.id, kind: 'fragile', w: item.w, h: item.h, magnetic: f.magnetic !== false });
      this.fragiles.push(item);
    });
    (this.level.steamJets || []).forEach((j, i) => {
      const period = Math.max(1, finite(j.period, 4.8));
      const item = { ...j, id: j.id || `steam-${i}`, w: j.w || 90, h: j.h || 200, period, onFor: clamp(finite(j.onFor, 1.4), .15, period - .3), offset: cycle(finite(j.phase)), direction: ['left', 'right'].includes(j.direction) ? j.direction : 'up', strength: clamp(finite(j.strength, 2600), 0, 7500), active: false, phase: 0, pressure: 0, warmup: false, remaining: 0 };
      this._steamCycle(item, 0);
      this.steamJets.push(item);
    });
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
      collisionFilter: { category: PLAYER_COLLISION_CATEGORY },
    });
    M.Body.setMass(this.player, 1);
    M.Body.setInertia(this.player, Infinity);
    this.player.plugin.brassbound = { id: 'player', kind: 'player', w: PHYSICS.playerWidth, h: PHYSICS.playerHeight };
    M.Composite.add(this.world, this.player);
    this._onCollision = event => this._collisions(event);
    this._beforeSolve = () => { this._updateRope(); this._updateOneWayDecks(); };
    M.Events.on(this.engine, 'collisionStart', this._onCollision);
    M.Events.on(this.engine, 'beforeSolve', this._beforeSolve);
    this.combat = new CombatSystem(this);
    this.enemies = new EnemyDirector(this, this.level.enemies || []);
    if (this.level.escape) this.escape = new CollapseEscape(this, this.level.escape);
    if (this.level.boss) {
      this.boss = new BossEncounter(this, this.level.boss);
      const phase = this.bossProgress[this.level.id || this.boss.id] || 1;
      if (phase > 1) {
        this.pendingEvents = this.pendingEvents.filter(event => event.type !== 'bossIntro');
        this.boss.resumePhase(phase);
      } else this.boss.queueIntroduction();
    }
    this._syncLiftLevers();
    this._updatePressureCircuits(0);
  }

  _add(body, meta) {
    body.label = meta.id;
    body.plugin.brassbound = meta;
    this.bodies.push(body);
    this.bodyById.set(meta.id, body);
    this.collidables.push(body);
    this.M.Composite.add(this.world, body);
    if (meta.oneWay) this._registerOneWayDeck(body);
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
    return body;
  }

  _pushSurface(body, y, direction) {
    let nearest = null;
    const vertices = body.vertices;
    for (let index = 0; index < vertices.length; index++) {
      const a = vertices[index], b = vertices[(index + 1) % vertices.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dy) < .001 || y < Math.min(a.y, b.y) || y > Math.max(a.y, b.y)) continue;
      const x = a.x + dx * (y - a.y) / dy;
      const length = Math.hypot(dx, dy);
      let normal = { x: dy / length, y: -dx / length };
      if (normal.x * direction > 0) normal = { x: -normal.x, y: -normal.y };
      if (Math.abs(normal.x) < .55) continue;
      if (!nearest || x * direction < nearest.x * direction) {
        nearest = { x, y, normal, tangent: { x: -normal.y * direction, y: normal.x * -direction } };
      }
    }
    return nearest;
  }

  _updatePushing(move) {
    this.pushing = null;
    if (Math.abs(move) < .1 || !this.grounded || this.rope || this.inputLocked || this.dead || this.won || this.combat.attack || this.combat.dashRemaining > 0) return;
    const direction = Math.sign(move), player = this.player;
    const contacts = new Set();
    for (const pair of this.engine.pairs.list) {
      if (!pair.isActive || pair.isSensor || pair.bodyA.isSensor || pair.bodyB.isSensor || Math.abs(pair.collision.normal.x) < .55) continue;
      const a = pair.bodyA.parent, b = pair.bodyB.parent;
      if (a === player) contacts.add(b);
      else if (b === player) contacts.add(a);
    }
    for (const body of contacts) {
      if (body.isStatic || body.isSensor || !this.props.includes(body) || (body.position.x - player.position.x) * direction < 4) continue;
      const bounds = materialBounds(body);
      // Standing on a crate or brushing a low tile with the sole is not a
      // two-handed push. Both hands must reach the actual side material.
      if (bounds.min.y > player.position.y - 12 || bounds.max.y < player.position.y - 16) continue;
      const upper = this._pushSurface(body, clamp(player.position.y - 28, bounds.min.y + 4, bounds.max.y - 4), direction);
      const lower = this._pushSurface(body, clamp(player.position.y - 17, bounds.min.y + 4, bounds.max.y - 4), direction);
      if (!upper || !lower || Math.max(Math.abs(upper.x - player.position.x), Math.abs(lower.x - player.position.x)) > 42) continue;
      const contact = this._pushSurface(body, (upper.y + lower.y) / 2, direction);
      if (!contact) continue;
      const speed = body.velocity.x * 60;
      this.pushing = {
        bodyId: body.plugin.brassbound.id, direction,
        contact: { x: contact.x, y: contact.y },
        upperContact: { x: upper.x, y: upper.y }, lowerContact: { x: lower.x, y: lower.y },
        normal: contact.normal, tangent: contact.tangent,
        effort: clamp(.35 + body.mass / 12 - Math.abs(speed) / 750, .25, 1), speed,
      };
      break;
    }
  }

  _standsOn(body, surface) {
    if (body === surface || body.isStatic || surface.isSensor || body.velocity.y < -1.5) return false;
    if (body === this.player && !this._playerCollidesWith(surface)) return false;
    if (body === this.player && this.time < this.ignoreGroundUntil) return false;
    const a = materialBounds(body), b = materialBounds(surface);
    const overlap = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
    return overlap > Math.min(8, (a.max.x - a.min.x) * .2) && a.max.y >= b.min.y - 6 && a.max.y <= b.min.y + 7 && a.min.y < b.min.y - 4;
  }

  _playerCollidesWith(body) {
    return !body.plugin.brassbound?.oneWay || !!(body.collisionFilter.mask & PLAYER_COLLISION_CATEGORY);
  }

  _registerOneWayDeck(body) {
    if (this.oneWayDecks.some(item => item.body === body)) return;
    const solidMask = body.collisionFilter.mask;
    this.oneWayDecks.push({ body, solidMask, previousTop: materialBounds(body).min.y });
    // A new moving platform must not claim an overlapping player as a rider
    // before its first relative-contact test.
    body.collisionFilter.mask = solidMask & ~PLAYER_COLLISION_CATEGORY;
  }

  _unregisterOneWayDeck(body) {
    const index = this.oneWayDecks.findIndex(item => item.body === body);
    if (index < 0) return;
    body.collisionFilter.mask = this.oneWayDecks[index].solidMask;
    this.oneWayDecks.splice(index, 1);
  }

  _prepareOneWayDecks() {
    // Capture both surfaces before motors carry passengers or move a top face.
    this.playerFeetBeforeStep = materialBounds(this.player).max.y;
    for (const item of this.oneWayDecks) item.previousTop = materialBounds(item.body).min.y;
  }

  _updateOneWayDecks() {
    // Only the repairer passes the underside. Props and enemies keep ordinary
    // solid contact. Include passenger transport in the measured movement so
    // a descending platform cannot leave its standing rider behind.
    const feet = materialBounds(this.player).max.y;
    const previousFeet = this.playerFeetBeforeStep ?? feet;
    for (const { body, solidMask, previousTop } of this.oneWayDecks) {
      const top = materialBounds(body).min.y;
      const relativeTravel = (feet - previousFeet) - (top - previousTop);
      // The full material sole must have been above the old top. Merely
      // turning downward inside a lift, or a lift passing down through a
      // grounded player's head, cannot promote that player onto its top.
      const landFromAbove = relativeTravel >= -1e-6 && previousFeet <= previousTop + 1;
      body.collisionFilter.mask = landFromAbove ? solidMask : solidMask & ~PLAYER_COLLISION_CATEGORY;
    }
  }

  _liftPassengers(lift) {
    const result = [], supports = [lift.body];
    const remaining = [this.player, ...this.props].filter(body => !body.isStatic);
    // A crate on the lift can support another crate or the player.
    for (let pass = 0; pass < 5; pass++) {
      let found = false;
      for (const body of remaining) {
        if (result.includes(body) || !supports.some(surface => this._standsOn(body, surface))) continue;
        result.push(body); supports.push(body); found = true;
      }
      if (!found) break;
    }
    return result;
  }

  _motorClearance(movers, delta, platform) {
    const axis = Math.abs(delta.x) > 1e-10 ? 'x' : 'y', cross = axis === 'x' ? 'y' : 'x';
    const amount = delta[axis];
    if (Math.abs(amount) < 1e-10) return 1;
    const obstacles = this.collidables.filter(body => body.isStatic && !body.isSensor && body !== platform);
    let fraction = 1;
    for (const mover of movers) {
      const a = materialBounds(mover);
      for (const obstacle of obstacles) {
        const b = materialBounds(obstacle);
        if (Math.min(a.max[cross], b.max[cross]) - Math.max(a.min[cross], b.min[cross]) <= 2) continue;
        if (amount > 0 && a.max[axis] <= b.min[axis] + .5) {
          fraction = Math.min(fraction, clamp((b.min[axis] - a.max[axis] - .6) / amount));
        } else if (amount < 0 && a.min[axis] >= b.max[axis] - .5) {
          fraction = Math.min(fraction, clamp((a.min[axis] - b.max[axis] - .6) / -amount));
        }
      }
    }
    return fraction;
  }

  _updateLifts(dt) {
    const M = this.M, previousRide = this.ridingLift, carried = new Set();
    this.ridingLift = null;
    for (const lift of this.lifts) {
      lift.active = (!lift.leverId || this.levers.some(lever => lever.id === lift.leverId && lever.active)) && (!lift.combatGroupId || this.enemies?.isGroupDefeated(lift.combatGroupId));
      const passengers = this._liftPassengers(lift).filter(body => !carried.has(body));
      if (passengers.includes(this.player)) this.ridingLift = lift;
      lift.velocity = { x: 0, y: 0 }; lift.blocked = false;
      if (!lift.active || !lift.travel) continue;
      if (lift.awaitingPassenger) {
        if (!passengers.includes(this.player)) continue;
        lift.awaitingPassenger = false;
        this._emit('liftBoarded', { id: lift.id, x: lift.x, y: lift.y });
      }
      if (lift.pauseRemaining > 0) { lift.pauseRemaining = Math.max(0, lift.pauseRemaining - dt); continue; }
      let phaseStep = lift.clockDirection * dt / lift.period;
      const boundary = lift.clockDirection > 0 ? (Math.floor(lift.phase * 2 + 1e-8) + 1) / 2 : (Math.ceil(lift.phase * 2 - 1e-8) - 1) / 2;
      const reachesEndpoint = lift.endpointPause > 0 && (lift.clockDirection > 0 ? lift.phase + phaseStep >= boundary - 1e-9 : lift.phase + phaseStep <= boundary + 1e-9);
      if (reachesEndpoint) phaseStep = boundary - lift.phase;
      const phase = cycle(lift.phase + phaseStep);
      const progress = (1 - Math.cos(phase * Math.PI * 2)) / 2;
      const desired = { x: lift.baseX + (lift.axis === 'x' ? lift.travel * progress : 0), y: lift.baseY + (lift.axis === 'y' ? lift.travel * progress : 0) };
      const delta = { x: desired.x - lift.body.position.x, y: desired.y - lift.body.position.y };
      const safe = this._motorClearance([lift.body, ...passengers], delta, lift.body);
      delta.x *= safe; delta.y *= safe;
      lift.blocked = safe < .999;
      lift.phase = cycle(lift.phase + phaseStep * safe);
      if (lift.blocked) lift.clockDirection *= -1;
      else if (reachesEndpoint) lift.pauseRemaining = lift.endpointPause;
      // A kinematic motor transports its contact island in bounded steps. The
      // bodies retain their relative velocity and continue colliding normally.
      M.Body.translate(lift.body, delta);
      for (const body of passengers) { M.Body.translate(body, delta); carried.add(body); }
      lift.x = lift.body.position.x; lift.y = lift.body.position.y;
      lift.progress = clamp((lift.body.position[lift.axis] - (lift.axis === 'x' ? lift.baseX : lift.baseY)) / lift.travel);
      lift.velocity = { x: delta.x / dt, y: delta.y / dt };
    }
    this._syncLiftLevers();
    if (previousRide && !this.ridingLift) {
      // Stepping off carries the motor's world velocity into free flight.
      M.Body.setVelocity(this.player, { x: this.player.velocity.x + previousRide.velocity.x / 60, y: this.player.velocity.y + previousRide.velocity.y / 60 });
    }
  }

  _syncLiftLevers() {
    for (const lever of this.levers) {
      if (!lever.parentLiftId || !lever.localOffset) continue;
      const lift = this.lifts.find(item => item.id === lever.parentLiftId);
      if (!lift) continue;
      lever.x = lift.body.position.x + finite(lever.localOffset.x);
      lever.y = lift.body.position.y + finite(lever.localOffset.y);
    }
  }

  _updateConveyors(dt) {
    for (const conveyor of this.conveyors) {
      conveyor.powered = (!conveyor.leverId || this.levers.some(lever => lever.id === conveyor.leverId && lever.active)) && (!conveyor.combatGroupId || this.enemies?.isGroupDefeated(conveyor.combatGroupId));
      conveyor.speed = conveyor.powered ? conveyor.onSpeed : conveyor.offSpeed;
      conveyor.active = conveyor.speed !== 0;
      conveyor.phase = cycle(conveyor.phase + conveyor.speed * dt / 32);
      // Static geometry, moving contact surface: Matter's friction solver
      // transfers this belt velocity to boxes instead of teleporting them.
      if (dt > 0) {
        conveyor.body.deltaTime = dt * 1000;
        this.M.Body.setVelocity(conveyor.body, { x: conveyor.speed / 60, y: 0 });
      }
    }
  }

  _updateFragiles() {
    for (const fragile of this.fragiles) {
      if (fragile.broken) continue;
      if (!fragile.armed && [this.player, ...this.props].some(body => this._standsOn(body, fragile.body))) {
        fragile.armed = true; fragile.armedAt = this.time;
        this._emit('crack', { id: fragile.id, x: fragile.x, y: fragile.y });
      }
      if (!fragile.armed) continue;
      fragile.remaining = Math.max(0, fragile.breakAfter - (this.time - fragile.armedAt));
      fragile.progress = clamp(1 - fragile.remaining / fragile.breakAfter);
      if (fragile.remaining > 1e-8) continue;
      fragile.broken = true; fragile.active = false;
      this.M.Body.setStatic(fragile.body, false);
      this.props.push(fragile.body);
      this._emit('break', { id: fragile.id, x: fragile.body.position.x, y: fragile.body.position.y });
    }
  }

  _steamCycle(jet, time) {
    jet.phase = cycle(time / jet.period + jet.offset);
    const elapsed = jet.phase * jet.period, offFor = jet.period - jet.onFor;
    const warning = Math.min(.85, offFor * .6);
    jet.active = elapsed >= offFor;
    jet.warmup = !jet.active && elapsed >= offFor - warning;
    jet.pressure = jet.active ? 1 : jet.warmup ? .65 + .35 * clamp((elapsed - (offFor - warning)) / warning) : 0;
    jet.remaining = jet.active ? jet.period - elapsed : offFor - elapsed;
    jet.progress = jet.active ? (elapsed - offFor) / jet.onFor : elapsed / offFor;
  }

  _updateSteam() {
    for (const jet of this.steamJets) {
      const wasActive = jet.active;
      this._steamCycle(jet, this.time);
      if (jet.active !== wasActive) this._emit('steam', { id: jet.id, active: jet.active, x: jet.x, y: jet.y });
      if (!jet.active || !jet.strength) continue;
      const zone = boxBounds(jet), direction = jet.direction === 'left' ? { x: -1, y: 0 } : jet.direction === 'right' ? { x: 1, y: 0 } : { x: 0, y: -1 };
      for (const body of [this.player, ...this.props]) {
        if (body.isStatic) continue;
        const b = materialBounds(body);
        const left = Math.max(zone.min.x, b.min.x), right = Math.min(zone.max.x, b.max.x);
        const top = Math.max(zone.min.y, b.min.y), bottom = Math.min(zone.max.y, b.max.y);
        if (right <= left || bottom <= top) continue;
        const exposure = clamp((right - left) * (bottom - top) / ((b.max.x - b.min.x) * (b.max.y - b.min.y)));
        const force = body.mass * jet.strength * exposure / 1e6;
        this.M.Body.applyForce(body, { x: (left + right) / 2, y: (top + bottom) / 2 }, { x: direction.x * force, y: direction.y * force });
      }
    }
  }

  _portalInRange(portal) {
    if (!this.player) return false;
    if (portal.kind !== 'pipe' || !portal.pipe) return distance(this.player.position, portal) <= portal.radius;
    const body = this.bodyById.get(portal.bodyId);
    if (!body) return false;
    const playerBounds = materialBounds(this.player), pipeBounds = materialBounds(body);
    // A fully supported stance fits the actual mouth, including its edges.
    return this.grounded && playerBounds.min.x >= pipeBounds.min.x
      && playerBounds.max.x <= pipeBounds.max.x
      && Math.abs(playerBounds.max.y - portal.pipe.rimY) <= 6
      && this._standsOn(this.player, body);
  }

  _enterPortal(portal) {
    this.interactBuffer = 0;
    this.pipeBuffer = 0;
    this.portalPending = true;
    this.releaseGrapple();
    this._emit('portal', { id: portal.id, roomId: portal.roomId, return: !!portal.return, x: portal.x, y: portal.y });
    return true;
  }

  _tryPipe() {
    if (this.inputLocked) return false;
    const portal = this.portals.find(item => item.kind === 'pipe' && this._portalInRange(item));
    return portal ? this._enterPortal(portal) : false;
  }

  arriveAtPortal(id) {
    const portal = this.portals.find(item => item.id === id && item.kind === 'pipe' && item.pipe);
    if (!portal || !this.player || !this.engine) return this.getState();
    this.releaseGrapple(false);
    this.clearInputState();
    // Travel ends with a stationary emergence, even if the departure press
    // interrupted a dash or wrench swing. Ordinary pause still preserves them.
    this.combat.dashRemaining = 0;
    this.combat.attack = null;
    const body = this.player;
    this.M.Body.setAngle(body, 0);
    const feetOffset = materialBounds(body).max.y - body.position.y;
    this.M.Body.setPosition(body, { x: portal.x, y: portal.pipe.rimY - feetOffset });
    this.M.Body.setVelocity(body, { x: 0, y: 0 });
    this.M.Body.setAngularVelocity(body, 0);
    body.force.x = 0; body.force.y = 0; body.torque = 0;
    body.positionImpulse.x = 0; body.positionImpulse.y = 0;
    body.constraintImpulse.x = 0; body.constraintImpulse.y = 0; body.constraintImpulse.angle = 0;
    this.grounded = true;
    this.coyote = PHYSICS.coyoteSeconds;
    this.ignoreGroundUntil = 0;
    this.ridingLift = null;
    this.accumulator = 0;
    return this.getState();
  }

  arriveAtEntrance() {
    if (!this.player || !this.engine) return null;
    const body = this.player, feet = materialBounds(body);
    // Chapter spawns intentionally start a little above the floor. Settle an
    // arrival on its actual support before drawing a door at that support;
    // neither the door nor the exiting character should float above the room.
    const support = this.collidables.filter(item => item.isStatic && !item.isSensor
      && item.bounds.min.x <= feet.min.x && item.bounds.max.x >= feet.max.x
      && item.bounds.min.y >= feet.max.y - 2 && item.bounds.min.y <= feet.max.y + 100)
      .sort((a, b) => a.bounds.min.y - b.bounds.min.y)[0];
    if (!support) return null;
    const floorY = support.bounds.min.y, feetOffset = feet.max.y - body.position.y;
    this.clearInputState();
    this.M.Body.setPosition(body, { x: body.position.x, y: floorY - feetOffset });
    this.M.Body.setVelocity(body, { x: 0, y: 0 });
    this.M.Body.setAngularVelocity(body, 0);
    body.force.x = 0; body.force.y = 0; body.torque = 0;
    this.grounded = true; this.coyote = PHYSICS.coyoteSeconds;
    this.ignoreGroundUntil = 0; this.facing = 1; this.pushing = null;
    this.accumulator = 0;
    return { id: `${this.level.id}-entrance`, x: body.position.x - 48, y: floorY - 75, w: 94, h: 150 };
  }

  _tryInteract() {
    if (this.portalPending) return false;
    if (this.boss?.interactNear?.()) { this.interactBuffer = 0; return true; }
    if (this.inputLocked) return false;
    const nearest = this.levers.filter(lever => lever.enabled !== false).map(lever => ({ lever, distance: distance(this.player.position, lever) })).filter(item => item.distance <= item.lever.radius).sort((a, b) => a.distance - b.distance)[0]?.lever;
    const portal = this.portals.filter(item => this._portalInRange(item)).sort((a, b) => distance(this.player.position, a) - distance(this.player.position, b))[0];
    if (portal && (!nearest || distance(this.player.position, portal) < distance(this.player.position, nearest))) {
      return this._enterPortal(portal);
    }
    if (!nearest) return false;
    this.interactBuffer = 0;
    nearest.active = !nearest.active;
    this._emit('lever', { id: nearest.id, active: nearest.active, x: nearest.x, y: nearest.y });
    this._sequenceInput(nearest);
    return true;
  }

  _sequenceInput(lever) {
    for (const lock of this.sequenceLocks) {
      if (lock.complete || !lock.levers.includes(lever.id)) continue;
      if (lock.levers[lock.progress] === lever.id) {
        lock.progress++;
        lock.complete = lock.progress === lock.total;
        lock.failedUntil = 0;
        this._emit('sequenceProgress', { id: lock.id, progress: lock.progress, total: lock.total, complete: lock.complete, x: lever.x, y: lever.y });
      } else {
        lock.progress = 0;
        lock.failedUntil = this.time + .65;
        for (const member of this.levers) if (lock.levers.includes(member.id)) member.active = false;
        this._emit('sequenceReset', { id: lock.id, progress: 0, total: lock.total, x: lever.x, y: lever.y });
      }
    }
  }

  _updatePressureCircuits(dt) {
    for (const circuit of this.pressureCircuits) {
      const open = id => this.levers.some(lever => lever.id === id && lever.active);
      circuit.inletOpen = open(circuit.inletId);
      circuit.exhaustOpen = open(circuit.exhaustId);
      circuit.powerOpen = open(circuit.powerId);
      const safe = pressure => pressure >= circuit.safeMin && pressure <= circuit.safeMax;
      // The open exhaust bypasses the motor. A safety regulator refuses both
      // under-pressure and over-pressure; toggling a valve never records a code.
      const supplied = !circuit.complete && circuit.powerOpen && !circuit.exhaustOpen && safe(circuit.pressure);
      circuit.flow = (circuit.inletOpen ? circuit.inletRate : 0)
        - (circuit.exhaustOpen ? circuit.exhaustRate : 0) - (supplied ? circuit.powerDraw : 0);
      circuit.pressure = clamp(circuit.pressure + circuit.flow * dt, 0, 100);
      circuit.safe = safe(circuit.pressure);
      circuit.delivering = !circuit.complete && circuit.powerOpen && !circuit.exhaustOpen && circuit.safe;
      if (!circuit.complete) {
        circuit.charge = circuit.delivering ? Math.min(circuit.holdTime, circuit.charge + dt) : 0;
        if (circuit.charge >= circuit.holdTime - 1e-8) {
          circuit.complete = true;
          circuit.delivering = false;
          this._emit('pressureComplete', { id: circuit.id, x: circuit.x, y: circuit.y, pressure: circuit.pressure });
        }
      }
      circuit.progress = circuit.complete ? 1 : clamp(circuit.charge / circuit.holdTime);
      circuit.status = circuit.complete ? 'complete' : circuit.exhaustOpen ? 'venting'
        : circuit.pressure > circuit.safeMax ? 'high' : circuit.pressure < circuit.safeMin ? 'low'
          : circuit.delivering ? 'powering' : 'ready';
    }
  }

  interactNear() {
    if (!this.engine || this.dead || this.won) return false;
    if (this.cinematic) return this.advanceCinematic();
    this.interactBuffer = PHYSICS.interactBufferSeconds;
    return this._tryInteract();
  }

  queueCinematic(kind, { actorId, focus, onComplete } = {}) {
    const definition = this.level.cinematics?.[kind];
    const lines = (definition?.lines || []).filter(line => typeof line?.text === 'string' && line.text.trim()).map(line => ({ speaker: String(line.speaker || ''), text: line.text }));
    if (!definition || !lines.length) return false;
    const id = definition.id || `${this.level.id || 'room'}-${kind}`;
    if (this.seenCinematics.has(id)) return false;
    if (this.cinematic?.id === id || this.cinematicQueue.some(scene => scene.id === id)) return true;
    this.cinematicQueue.push({ id, kind, actorId, focus, lines, onComplete,
      arrivalDuration: clamp(finite(definition.arrivalDuration, 1), .25, 3),
      releaseDuration: clamp(finite(definition.releaseDuration, .5), .2, 1.5) });
    return true;
  }

  _startPendingCinematic() {
    if (this.cinematic || !this.cinematicQueue.length || this.dead || this.won || this.portalPending) return false;
    // A grapple or airborne arrival must remain controllable. In particular,
    // a supervisor cannot freeze the player halfway across its approach gap.
    if (!this.grounded || this.rope || this.combat.dashRemaining > 0 || Math.abs(this.player.velocity.y) > 1) return false;
    const support = this.collidables.find(body => !body.isSensor && this._standsOn(this.player, body));
    if (!support || support.plugin.brassbound?.kind === 'enemy') return false;
    const scene = this.cinematicQueue.shift();
    const focus = typeof scene.focus === 'function' ? scene.focus() : scene.focus;
    const position = { x: finite(focus?.x, this.player.position.x), y: finite(focus?.y, this.player.position.y) };
    this.cinematic = { ...scene, focus: position, stage: 'arrival', elapsed: 0, progress: 0, lineIndex: 0, skipped: false };
    this.clearInputState();
    this.combat.attack = null; this.combat.dashRemaining = 0;
    this.combat.clearProjectiles('enemy');
    this.M.Body.setVelocity(this.player, { x: 0, y: 0 });
    this.facing = Math.sign(position.x - this.player.position.x) || this.facing;
    this._emit('cinematicStart', { id: scene.id, kind: scene.kind, actorId: scene.actorId });
    return true;
  }

  _stepCinematic(dt) {
    const scene = this.cinematic;
    if (!scene) return;
    scene.elapsed += dt;
    if (scene.stage === 'arrival') {
      scene.progress = clamp(scene.elapsed / scene.arrivalDuration);
      if (scene.progress >= 1) { scene.stage = 'dialogue'; scene.elapsed = 0; scene.progress = 1; }
    } else if (scene.stage === 'release') {
      scene.progress = clamp(scene.elapsed / scene.releaseDuration);
      if (scene.progress >= 1) this._finishCinematic();
    }
  }

  advanceCinematic() {
    const scene = this.cinematic;
    if (!scene || scene.stage !== 'dialogue' || scene.elapsed < .16) return false;
    if (scene.lineIndex + 1 < scene.lines.length) { scene.lineIndex++; scene.elapsed = 0; }
    else { scene.stage = 'release'; scene.elapsed = 0; scene.progress = 0; }
    this.clearInputState();
    return true;
  }

  skipCinematic() {
    const scene = this.cinematic;
    if (!scene || scene.stage === 'release') return false;
    scene.skipped = true; scene.stage = 'release'; scene.elapsed = 0; scene.progress = 0;
    this.clearInputState();
    return true;
  }

  _finishCinematic() {
    const scene = this.cinematic;
    if (!scene) return;
    this.seenCinematics.add(scene.id);
    this.cinematic = null;
    this.clearInputState();
    // A press which closed the final line cannot become a jump, strike or
    // repair on the next frame. Each action rearms only after its release.
    this.cinematicInputGate = new Set(['jump', 'attack', 'dash', 'interact', 'pipe', 'repair']);
    this.cinematicEndedThisUpdate = true;
    this.combat.grantInvulnerability(.7);
    scene.onComplete?.();
    this._emit('cinematicEnd', { id: scene.id, kind: scene.kind, actorId: scene.actorId, skipped: scene.skipped });
  }

  _cinematicState() {
    const scene = this.cinematic;
    if (!scene) return null;
    const line = scene.lines[scene.lineIndex];
    return { id: scene.id, kind: scene.kind, stage: scene.stage, progress: scene.progress, focus: { ...scene.focus }, actorId: scene.actorId,
      speaker: line.speaker, text: line.text, lineIndex: scene.lineIndex, lineCount: scene.lines.length,
      canAdvance: scene.stage === 'dialogue' && scene.elapsed >= .16, canSkip: scene.stage !== 'release' };
  }

  clearInputState() {
    this.jumpBuffer = 0; this.jumpHeld = false;
    this.interactBuffer = 0; this.interactHeld = false;
    this.pipeBuffer = 0; this.pipeHeld = false;
    this.combat?.clearInputState();
  }

  cancelQueuedAction(action) {
    // A canceled touch may retract its waiting intent without erasing another
    // finger's held input, an active strike, a dash, or an attached cable.
    if (action === 'jump') { const had = this.jumpBuffer > 0; this.jumpBuffer = 0; return had; }
    if (action === 'attack' && this.combat) {
      const had = this.combat.attackQueued;
      this.combat.attackQueued = false; this.combat.queuedAttackFacing = null;
      return had;
    }
    if (action === 'dash' && this.combat) { const had = this.combat.dashQueued; this.combat.dashQueued = false; return had; }
    return false;
  }

  _emit(type, detail = {}) {
    if (['collect', 'reward', 'heal', 'repair', 'shieldBreak', 'playerHit', 'death', 'purchase'].includes(type)) this.resourceRevision = Math.min(1_000_000_000, (this.resourceRevision || 0) + 1);
    if (type === 'bossPhase' && this.bossProgress) {
      const id = this.level.id || detail.id;
      this.bossProgress[id] = Math.max(this.bossProgress[id] || 1, clamp(detail.phase, 1, 3));
    }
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
      const cargo = [a, b].find(body => body.plugin.brassbound?.dropSourceId);
      this._emit('impact', { x: p.x, y: p.y, speed, strength: clamp(speed / 12), bodyId: a === this.player ? b.label : a.label, cargoId: cargo?.label || null });
    }
  }

  update(dt, input = {}) {
    if (!this.engine) return this.getState();
    this.events = this.pendingEvents.splice(0);
    if (this.dead || this.won || this.portalPending) return this.getState();
    this.updating = true;
    this.cinematicEndedThisUpdate = false;
    if (this.cinematicInputGate.size) {
      input = { ...input };
      for (const action of this.cinematicInputGate) {
        const fields = action === 'jump' || action === 'attack' || action === 'dash' ? [action, `${action}Pressed`] : [`${action}Pressed`];
        if (fields.every(field => !input[field])) this.cinematicInputGate.delete(action);
        else for (const field of fields) input[field] = false;
      }
    }
    const jumping = !!input.jump;
    if (input.jumpPressed || (jumping && !this.jumpHeld)) this.jumpBuffer = PHYSICS.jumpBufferSeconds;
    this.jumpHeld = jumping;
    if (input.interactPressed && !this.interactHeld) this.interactBuffer = PHYSICS.interactBufferSeconds;
    this.interactHeld = !!input.interactPressed;
    if (input.pipePressed && !this.pipeHeld) this.pipeBuffer = PHYSICS.interactBufferSeconds;
    this.pipeHeld = !!input.pipePressed;
    this.combat.queueInput(input);
    this.accumulator = Math.min(.25, this.accumulator + clamp(dt, 0, .25));
    const move = clamp(input.move ?? input.axisX ?? 0, -1, 1);
    const reel = clamp(input.reel ?? 0, -1, 1);
    let steps = 0;
    while (this.accumulator + 1e-10 >= PHYSICS.step && steps++ < 30 && !this.dead && !this.won && !this.portalPending) {
      // The sample describes the end of this display frame. Substeps use the
      // corresponding earlier music position rather than jumping a full frame.
      const musicTime = Number.isFinite(input.musicTime) ? Math.max(0, input.musicTime - Math.max(0, this.accumulator - PHYSICS.step)) : undefined;
      this._step(move, reel, musicTime);
      this.accumulator -= PHYSICS.step;
    }
    this.updating = false;
    return this.getState();
  }

  _step(move, reelInput, musicTime) {
    const M = this.M, dt = PHYSICS.step, body = this.player;
    this.pushing = null;
    if (this.cinematicEndedThisUpdate) return;
    this._startPendingCinematic();
    // Dialogue has its own presentation clock. Freeze the entire simulation,
    // including belts, lifts, pressure and projectile timers, while it is read.
    // A stationary player alone would be carried into a gap by a moving belt.
    if (this.cinematic) { this._stepCinematic(dt); return; }
    this.time += dt;
    this._prepareOneWayDecks();
    this.enemies.beforeStep(dt);
    this.boss?.beforeStep(dt, musicTime);
    this.escape?.beforeStep(dt);
    this._startPendingCinematic();
    if (this.cinematic) { this._stepCinematic(dt); return; }
    if (this.inputLocked) {
      move = 0; reelInput = 0; this.jumpBuffer = 0;
      this.combat.attackQueued = false; this.combat.dashQueued = false;
      this.combat.attackHeld = false; this.combat.dashHeld = false;
    }
    this.combat.beforeStep(dt, move);
    if (this.pipeBuffer > 0) {
      if (!this._tryPipe()) this.pipeBuffer = Math.max(0, this.pipeBuffer - dt);
    }
    if (this.interactBuffer > 0) {
      if (!this._tryInteract()) this.interactBuffer = Math.max(0, this.interactBuffer - dt);
    }
    // Entering a pipe freezes the source scene before contacts or checkpoints
    // can advance. Returning resumes this same position and event sequence.
    if (this.portalPending) return;
    this._updateLifts(dt);
    this._updateConveyors(dt);
    this._updateFragiles();
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? PHYSICS.coyoteSeconds : Math.max(0, this.coyote - dt);
    if (move) this.facing = Math.sign(move);
    const velocity = body.velocity;
    let force = 0;
    if (this.grounded) {
      const belt = this.conveyors.find(conveyor => this._standsOn(body, conveyor.body));
      force = clamp((move * PHYSICS.walkSpeed + (belt?.speed || 0) / 60 - velocity.x) * .0016, -.0075, .0075);
    } else if (move && (Math.abs(velocity.x) < 10.8 || Math.sign(move) !== Math.sign(velocity.x))) {
      // A deliberate counter-steer should arrest a released swing before a
      // short landing ends. Keep attached swings and forward air speed intact.
      const braking = !this.rope && move * velocity.x < 0;
      force = .00064 * move * (braking ? 2.5 : 1);
    }
    if (!this.combat.dashRemaining) M.Body.applyForce(body, body.position, { x: force * body.mass, y: 0 });
    body.frictionAir = this.combat.dashRemaining ? 0 : this.rope ? .0017 : this.grounded ? .013 : .006;
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      M.Body.setVelocity(body, { x: body.velocity.x + (this.ridingLift?.velocity.x || 0) / 60, y: -PHYSICS.jumpSpeed + (this.ridingLift?.velocity.y || 0) / 60 });
      this.ridingLift = null;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.ignoreGroundUntil = this.time + .1;
      this._emit('jump', { x: body.position.x, y: body.position.y + PHYSICS.playerHeight / 2 });
    }
    if (this.rope) {
      if (reelInput) this.reel(reelInput * PHYSICS.reelSpeed * dt);
    }
    this._updatePressureCircuits(dt);
    this._updatePlatesAndDoors(dt);
    this._updateSteam();
    for (const prop of this.props) {
      const meta = prop.plugin.brassbound;
      if (meta.angularSpring > 0) prop.torque += -meta.angularSpring * (prop.angle - finite(meta.restAngle)) - finite(meta.angularDamping, 60) * prop.angularVelocity;
    }
    const oldGrounded = this.grounded;
    const fallingSpeed = body.velocity.y;
    M.Engine.update(this.engine, dt * 1000);
    this.boss?.afterStep(dt, reelInput);
    this.enemies.afterStep(dt);
    this.combat.afterStep(dt);
    this.escape?.afterStep(dt);
    // Capsule stays upright; high-speed travel stays bounded between fixed
    // contact steps, rather than teleporting through the thin stage pieces.
    if (Math.abs(body.velocity.x) > 24 || Math.abs(body.velocity.y) > 28) M.Body.setVelocity(body, { x: clamp(body.velocity.x, -24, 24), y: clamp(body.velocity.y, -28, 28) });
    this.grounded = this.time > this.ignoreGroundUntil && this._isGrounded();
    this._updatePushing(move);
    if (this.grounded && !oldGrounded && fallingSpeed > 1.4) this._emit('land', { x: body.position.x, y: body.position.y + PHYSICS.playerHeight / 2, strength: clamp(fallingSpeed / 13) });
    this._checkProgress();
  }

  _isGrounded() {
    // Query.collides does not apply Matter collision filters itself.
    const collisions = this.M.Query.collides(this.foot, this.collidables.filter(b => !b.isSensor && this._playerCollidesWith(b)));
    return collisions.some(c => {
      const other = c.bodyA.parent === this.player ? c.bodyB.parent : c.bodyA.parent;
      return other !== this.player && Math.abs(c.normal.y) > .46 && other.bounds.max.y > this.player.position.y + 12;
    });
  }

  _touchesTop(body, support) {
    const meta = support.plugin.brassbound;
    const halfWidth = Math.max(2, finite(meta.w, 20) / 2 - 1);
    const top = -finite(meta.h, 10) / 2 - .3;
    const a = worldPoint(support, { x: -halfWidth, y: top });
    const b = worldPoint(support, { x: halfWidth, y: top });
    const shapes = body.parts.length > 1 ? body.parts.slice(1).filter(part => !part.isSensor) : [body];
    // Matter may separate two resting surfaces by a small slop. Probe the
    // actual upper edge within that contact tolerance, not a rotated AABB.
    return this.M.Query.ray(shapes, a, b, 1.5).length > 0;
  }

  _updatePlatesAndDoors(dt) {
    const M = this.M;
    for (const plate of this.plates) {
      const top = plate.y - plate.h / 2;
      const beam = plate.balanceBeamId && this.bodyById.get(plate.balanceBeamId);
      if (beam) {
        // A hinged beam's own centred mass does not load a distant switch.
        // Transfer the moment of bodies actually resting on the beam through
        // its support arm, and only while the beam touches this pressure pad.
        const pivot = beam.plugin.brassbound.pivot || beam.position;
        const side = Math.sign(plate.x - pivot.x), arm = Math.max(1, Math.abs(plate.x - pivot.x));
        const touching = this._touchesTop(beam, plate.body);
        let moment = beam.mass * (beam.position.x - pivot.x) * side;
        if (touching) for (const body of [this.player, ...this.props]) {
          if (body === beam || body.isStatic || localPoint(beam, body.position).y >= 0) continue;
          if (this._touchesTop(body, beam)) moment += body.mass * (body.position.x - pivot.x) * side;
        }
        plate.weight = touching ? Math.max(0, moment / arm) : 0;
      } else plate.weight = [this.player, ...this.props].reduce((sum, body) => {
        const b = body.bounds;
        const overlap = Math.min(b.max.x, plate.x + plate.w / 2) - Math.max(b.min.x, plate.x - plate.w / 2);
        const rests = overlap > 10 && b.max.y >= top - 9 && b.max.y <= top + 17 && b.min.y < top && this._touchesTop(body, plate.body);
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
      const sequences = this.sequenceLocks.filter(lock => lock.id === door.sequenceLockId || lock.doorId === door.id);
      const signals = [];
      if (door.leverId) signals.push(this.levers.some(lever => lever.id === door.leverId && lever.active));
      if (linked.length || door.plateId || door.plateIds?.length) signals.push(linked.length > 0 && (door.requireAll ? linked.every(p => p.active) : linked.some(p => p.active)));
      if (sequences.length || door.sequenceLockId) signals.push(sequences.length > 0 && sequences.every(lock => lock.complete));
      if (door.pressureCircuitId) signals.push(this.pressureCircuits.some(circuit => circuit.id === door.pressureCircuitId && circuit.complete));
      if (door.enemyGroupId) signals.push(!!this.enemies?.isGroupDefeated(door.enemyGroupId));
      door.targetOpen = !!door.initiallyOpen || (signals.length > 0 && (door.conditionMode === 'all' ? signals.every(Boolean) : signals.some(Boolean)));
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
    if (this.dead) return;
    const p = this.player.position;
    const contact = boxBounds({ x: p.x, y: p.y, w: PHYSICS.playerWidth * .7, h: PHYSICS.playerHeight * .8 });
    const fatalHazard = (this.level.hazards || []).find(h => overlaps(contact, boxBounds(h)));
    if (p.y > (this.level.height || 900) + 80 || p.x < -160 || p.x > (this.level.width || 2400) + 160 || fatalHazard) {
      if (this.boss && ['hatching', 'ascending'].includes(this.boss.stage)) {
        const top = this.boss.centralDeck?.body.bounds.min.y ?? this.boss.baseFloorY;
        this.M.Body.setPosition(this.player, { x: this.boss.shellX, y: top - PHYSICS.playerHeight / 2 - 4 });
        this.M.Body.setVelocity(this.player, { x: 0, y: 0 });
        return;
      }
      this.killPlayer(fatalHazard ? 'pit' : 'fall');
      return;
    }
    for (const core of this.collectibles) {
      if (!this.collected.has(core.id) && distance(p, core) < core.r + 25) {
        this.collected.add(core.id);
        const earned = !this.claimedParts.has(core.id);
        this.claimedParts.add(core.id);
        if (earned) this.combat.inventory.parts = Math.min(999, this.combat.inventory.parts + 1);
        this._emit('collect', { id: core.id, x: core.x, y: core.y, count: this.collected.size, parts: this.combat.inventory.parts, earned });
      }
    }
    for (const reward of this.rewardPickups) {
      if (this.claimedRewards.has(reward.id) || !this.rewardAvailable(reward) || distance(p, reward) >= reward.r + 26) continue;
      this.claimedRewards.add(reward.id);
      if (reward.kind === 'repair') this.combat.inventory.repairKits++;
      else if (reward.kind === 'capacitor') this.combat.inventory.capacitors += Math.max(1, Math.floor(finite(reward.amount, 1)));
      this._emit('reward', { id: reward.id, kind: reward.kind, x: reward.x, y: reward.y });
    }
    const checkpoints = this.level.checkpoints || this.level.checkpoint || [];
    for (const check of Array.isArray(checkpoints) ? checkpoints : [checkpoints]) {
      if (this.checkpoint?.id === check.id || !overlaps(contact, boxBounds({ w: 70, h: 100, ...check }))) continue;
      this.checkpoint = { id: check.id || 'checkpoint', x: check.spawn?.x ?? check.x, y: check.spawn?.y ?? check.y };
      this.checkpointLevers = new Map(this.levers.filter(lever => lever.kind !== 'bossValve').map(lever => [lever.id, lever.active]));
      this.checkpointSequences = new Map(this.sequenceLocks.map(lock => [lock.id, { progress: lock.progress, complete: lock.complete }]));
      this.checkpointPressure = new Map(this.pressureCircuits.map(circuit => [circuit.id, { pressure: circuit.pressure, charge: circuit.charge, complete: circuit.complete }]));
      this.checkpointEnemies = this.enemies.exportState();
      this.checkpointRunState = this.exportRunState();
      this.checkpointCollected = [...this.collected];
      this._emit('checkpoint', { ...this.checkpoint });
    }
    const exit = this.level.exit;
    const required = exit?.requires || (this.level.requireCollectibles ? this.collectibles.map(c => c.id) : []);
    // The tall doorway is visible while a swing passes its lamp or a nearby
    // upper deck. Begin walking into it only from its actual floor. Eight
    // pixels cover contact slop and the heart doorway's 5px inset threshold.
    const atExitFloor = exit && this.grounded && Math.abs(materialBounds(this.player).max.y - (exit.y + finite(exit.h, 110) / 2)) <= 8;
    if (atExitFloor && (!this.boss || this.boss.defeated) && required.every(id => this.collected.has(id)) && overlaps(contact, boxBounds({ w: 72, h: 110, ...exit }))) {
      this.won = true;
      this.releaseGrapple();
      this.M.Body.setVelocity(this.player, { x: 0, y: 0 });
      this._emit('win', { x: p.x, y: p.y, collected: this.collected.size, total: this.collectibles.length, time: this.time });
    }
  }

  _grapplePathClear(origin, point, targetBody = null) {
    if (distance(origin, point) < 1) return true;
    const blockers = this.collidables.filter(body => body !== targetBody && body !== this.player && body.isStatic && !body.isSensor);
    return this.M.Query.ray(blockers, origin, point, 2).length === 0;
  }

  killPlayer(source = 'enemy') {
    if (this.dead || this.won || this.cinematic) return false;
    const p = this.player.position;
    this.death = { source, x: p.x, y: p.y, vx: this.player.velocity.x * 60, vy: this.player.velocity.y * 60, at: this.time };
    this.dead = true;
    this.combat.hp = 0;
    this.combat.attack = null; this.combat.dashRemaining = 0;
    this.releaseGrapple(false);
    this._emit('death', { ...this.death, hp: 0 });
    return true;
  }

  findGrappleTarget(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const aim = { x, y }, origin = worldPoint(this.player, { x: 0, y: -6 });
    const candidates = [];
    for (const anchor of [...this.anchors, ...(this.boss?.anchors() || [])]) {
      const aimDistance = distance(aim, anchor), reach = distance(origin, anchor);
      const range = Math.min(PHYSICS.grappleRange, finite(anchor.range, PHYSICS.grappleRange));
      if (aimDistance <= (anchor.aimRadius || 48) && reach <= range && this._grapplePathClear(origin, anchor)) candidates.push({ id: anchor.id, kind: anchor.kind || 'anchor', point: { x: anchor.x, y: anchor.y }, body: this.boss?.anchorBody(anchor.id) || null, score: aimDistance, reach });
    }
    for (const body of this.bodies) {
      const meta = body.plugin.brassbound;
      // Structural machinery is not a substitute for an authored travel ring.
      // Movable cargo can be pulled only at close range; a distant lift or
      // pendulum can no longer carry the player over an entire encounter.
      if (!meta.magnetic || body.isStatic || body.isSensor || (!['crate', 'ball'].includes(meta.kind) && meta.grappleable !== true)) continue;
      let near = aim;
      if (!this.M.Vertices.contains(body.vertices, aim)) {
        let closest = Infinity;
        for (let i = 0; i < body.vertices.length; i++) {
          const a = body.vertices[i], b = body.vertices[(i + 1) % body.vertices.length];
          const dx = b.x - a.x, dy = b.y - a.y;
          const t = clamp(((aim.x - a.x) * dx + (aim.y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy));
          const point = { x: a.x + t * dx, y: a.y + t * dy }, gap = distance(aim, point);
          if (gap < closest) { closest = gap; near = point; }
        }
      }
      const aimDistance = distance(aim, near), reach = distance(origin, near);
      if (aimDistance <= 24 && reach <= PHYSICS.propGrappleRange && this._grapplePathClear(origin, near, body)) candidates.push({ id: meta.id, kind: meta.kind, point: near, body, score: aimDistance + 12, reach });
    }
    return candidates.sort((a, b) => a.score - b.score || a.reach - b.reach)[0] || null;
  }

  setGrapple(x, y) {
    if (this.dead || this.won || this.inputLocked || this.combat?.dashRemaining > 0) return false;
    const target = this.findGrappleTarget(x, y);
    if (!target) { this._emit('miss', { x, y }); return false; }
    this.releaseGrapple(false);
    const facing = Math.sign(target.point.x - this.player.position.x) || this.facing;
    const grip = getGrappleGrip(this.player.position, target.point, facing, this.combat?.attack);
    const pointA = { ...grip.muzzle };
    const pointB = target.body ? localPoint(target.body, target.point) : { ...target.point };
    const a = worldPoint(this.player, pointA);
    const length = clamp(distance(a, target.point), PHYSICS.minRope, PHYSICS.maxRope);
    const constraintPointB = target.body ? { x: target.point.x - target.body.position.x, y: target.point.y - target.body.position.y } : { ...pointB };
    const constraint = this.M.Constraint.create({ bodyA: this.player, pointA: { ...pointA }, bodyB: target.body || undefined, pointB: constraintPointB, length, stiffness: .92, damping: .012 });
    this.M.Composite.add(this.world, constraint);
    this.rope = { constraint, pointA, pointB, targetBody: target.body, targetId: target.id, length, tension: 0, targetKind: target.kind, facing, castAt: this.time };
    this._emit('grapple', { id: target.id, x: target.point.x, y: target.point.y, fromX: a.x, fromY: a.y, length });
    return true;
  }

  _updateRope() {
    const rope = this.rope;
    if (!rope) return;
    const b = worldPoint(rope.targetBody, rope.pointB);
    const grip = getGrappleGrip(this.player.position, b, rope.facing, this.combat?.attack);
    rope.pointA.x = grip.muzzle.x; rope.pointA.y = grip.muzzle.y;
    rope.constraint.pointA.x = grip.muzzle.x; rope.constraint.pointA.y = grip.muzzle.y;
    const a = worldPoint(this.player, rope.pointA);
    if (!this._grapplePathClear(a, b, rope.targetBody)) {
      this.releaseGrapple(false);
      this._emit('ropeBlocked', { x: a.x, y: a.y });
      return;
    }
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

  rewardAvailable(reward) {
    const needs = reward.requires || {};
    const plateIds = [...(needs.plateIds || []), ...(needs.plateId ? [needs.plateId] : [])];
    const leverIds = [...(needs.leverIds || []), ...(needs.leverId ? [needs.leverId] : [])];
    return plateIds.every(id => this.plates.some(plate => plate.id === id && plate.active))
      && leverIds.every(id => this.levers.some(lever => lever.id === id && lever.active))
      && (!needs.sequenceId || this.sequenceLocks.some(lock => lock.id === needs.sequenceId && lock.complete))
      && (!needs.enemyGroupId || this.enemies.isGroupDefeated(needs.enemyGroupId));
  }

  exportRunState() {
    return normaliseRunState({ hp: this.combat.hp, maxHp: this.combat.maxHp, ...this.combat.inventory, difficulty: this.difficulty.id, purchases: this.purchases, resourceRevision: this.resourceRevision, claimedParts: [...this.claimedParts], seenCinematics: [...this.seenCinematics], bossProgress: this.bossProgress, claimedRewards: [...this.claimedRewards] });
  }
  applyRunState(value) {
    const run = normaliseRunState(value, this.combat.maxHp);
    this.combat.restoreResources(run);
    this.difficulty = getDifficulty(run.difficulty);
    this.claimedParts = new Set(run.claimedParts);
    this.seenCinematics = new Set(run.seenCinematics);
    this.bossProgress = { ...run.bossProgress };
    this.purchases = run.purchases;
    this.resourceRevision = run.resourceRevision;
    this.claimedRewards = new Set(run.claimedRewards);
  }
  getShopState() {
    const parts = this.combat.inventory.parts;
    return { parts, items: WORKSHOP_ITEMS.map(item => {
      const reason = this.dead || this.won ? '다음 구역에서 정비할 수 있습니다.' : this.inputLocked ? '지금은 정비할 수 없습니다.' : item.id === 'heart' && this.combat.maxHp >= 8 ? '장갑을 모두 보강했습니다.' : item.id === 'repair' && this.combat.inventory.repairKits >= 99 || item.id === 'capacitor' && this.combat.inventory.capacitors >= 99 ? '더는 보관할 수 없습니다.' : parts < item.cost ? `부품 ${item.cost - parts}개가 더 필요합니다.` : '';
      return { ...item, canBuy: !reason, reason };
    }) };
  }
  purchaseUpgrade(id) {
    const item = this.getShopState().items.find(candidate => candidate.id === id);
    if (!item?.canBuy) return { ok: false, id, reason: item?.reason || '없는 정비 항목입니다.' };
    this.combat.inventory.parts -= item.cost;
    this.purchases++;
    if (id === 'repair') this.combat.inventory.repairKits++;
    else if (id === 'capacitor') this.combat.inventory.capacitors++;
    else { this.combat.maxHp++; this.combat.heal(1, 'upgrade'); }
    // A paid upgrade must survive R as well as death. Commit its resources to
    // every existing resource snapshot without changing any respawn position.
    const run = this.exportRunState();
    this.entryRunState = normaliseRunState(run);
    if (this.checkpointRunState) this.checkpointRunState = normaliseRunState(run);
    if (this.entrySnapshot) this.entrySnapshot.runState = normaliseRunState(run);
    this._emit('purchase', { id, cost: item.cost, parts: run.parts });
    return { ok: true, id, cost: item.cost };
  }
  _mergePersistentRun(saved) {
    const base = normaliseRunState(saved), current = this.exportRunState();
    // R rewinds the room's mechanisms, never a consumed kit, broken shield or
    // damage. Old saves have revision zero and still restore their checkpoint.
    const resources = current.resourceRevision > base.resourceRevision || current.purchases > base.purchases ? current : base;
    const economy = current.claimedParts.length >= base.claimedParts.length && current.purchases >= base.purchases ? current : base;
    const bossProgress = { ...base.bossProgress };
    for (const [id, phase] of Object.entries(current.bossProgress)) bossProgress[id] = Math.max(phase, bossProgress[id] || 1);
    return normaliseRunState({ ...resources,
      parts: economy.parts, purchases: economy.purchases, claimedParts: [...new Set([...base.claimedParts, ...current.claimedParts])],
      seenCinematics: [...new Set([...base.seenCinematics, ...current.seenCinematics])],
      difficulty: this.difficulty.id, bossProgress });
  }
  commitReturnProgress() {
    const progress = {
      runState: this.exportRunState(),
      levers: this.levers.filter(lever => lever.kind !== 'bossValve').map(lever => [lever.id, lever.active]),
      sequences: this.sequenceLocks.map(lock => [lock.id, { progress: lock.progress, complete: lock.complete }]),
      pressureCircuits: this.pressureCircuits.map(circuit => [circuit.id, { pressure: circuit.pressure, charge: circuit.charge, complete: circuit.complete }]),
      enemies: this.enemies.exportState(), collected: [...this.collected],
    };
    // An earned maintenance reward becomes durable on return. Keep the last
    // lantern's respawn location while committing resources and claims together
    // with the main scene's progress. Before the first lantern, use the authored
    // entry instead of inventing a checkpoint at the pipe or trusting save XY.
    if (this.checkpoint) {
      this.checkpointLevers = new Map(progress.levers);
      this.checkpointSequences = new Map(progress.sequences);
      this.checkpointPressure = new Map(progress.pressureCircuits);
      this.checkpointEnemies = progress.enemies;
      this.checkpointRunState = progress.runState;
      this.checkpointCollected = progress.collected;
      this.entrySnapshot = null;
    } else this.entrySnapshot = copyProgress(progress);
    return this.exportCheckpoint();
  }
  exportCheckpoint() {
    if (!this.checkpoint) return this.entrySnapshot ? { anchor: 'entry', checkpoint: null, ...copyProgress(this.entrySnapshot) } : null;
    return { checkpoint: { ...this.checkpoint }, ...copyProgress({ runState: this.checkpointRunState,
      levers: [...(this.checkpointLevers || [])], sequences: [...(this.checkpointSequences || [])],
      pressureCircuits: [...(this.checkpointPressure || [])],
      enemies: this.checkpointEnemies, collected: this.checkpointCollected }) };
  }
  restoreCheckpoint(snapshot) {
    if (snapshot?.anchor === 'entry') {
      this.checkpoint = null;
      this.checkpointLevers = null; this.checkpointSequences = null; this.checkpointPressure = null; this.checkpointEnemies = null;
      this.checkpointRunState = null; this.checkpointCollected = [];
      this.entrySnapshot = copyProgress({ ...snapshot, runState: this._mergePersistentRun(snapshot.runState) });
      return this.reset({ checkpoint: true });
    }
    if (!snapshot?.checkpoint || !Number.isFinite(snapshot.checkpoint.x) || !Number.isFinite(snapshot.checkpoint.y)) return this.getState();
    const allowed = this.level.checkpoints || [];
    if (!allowed.some(item => item.id === snapshot.checkpoint.id)) return this.getState();
    const authored = allowed.find(item => item.id === snapshot.checkpoint.id);
    this.checkpoint = { id: authored.id, x: authored.spawn?.x ?? authored.x, y: authored.spawn?.y ?? authored.y };
    this.checkpointLevers = new Map(snapshot.levers || []);
    this.checkpointSequences = new Map(snapshot.sequences || []);
    this.checkpointPressure = new Map(snapshot.pressureCircuits || []);
    this.checkpointEnemies = snapshot.enemies;
    this.checkpointCollected = [...(snapshot.collected || [])];
    this.checkpointRunState = this._mergePersistentRun(snapshot.runState);
    this.entrySnapshot = null;
    return this.reset({ checkpoint: true });
  }

  getState() {
    const p = this.player;
    const support = p && this.grounded ? this.collidables.find(body => !body.isSensor && this._standsOn(p, body)) : null;
    return {
      player: p ? { x: p.position.x, y: p.position.y, vx: p.velocity.x * 60, vy: p.velocity.y * 60, angle: p.angle, grounded: this.grounded, groundKind: support?.plugin.brassbound?.kind || 'stone', facing: this.facing, w: PHYSICS.playerWidth, h: PHYSICS.playerHeight, hp: this.combat?.hp, maxHp: this.combat?.maxHp, pushing: this.dead || this.won || this.inputLocked || !this.grounded || this.rope || this.combat?.attack || this.combat?.dashRemaining > 0 ? null : this.pushing } : null,
      bodies: this.bodies.map(body => ({ ...body.plugin.brassbound, x: body.position.x, y: body.position.y, vx: body.velocity.x * 60, vy: body.velocity.y * 60, angle: body.angle, isStatic: body.isStatic, mass: body.mass, vertices: body.vertices.map(v => ({ x: v.x, y: v.y })) })),
      anchors: [...this.anchors.map(a => ({ ...a })), ...(this.boss?.anchors() || [])],
      grappleRules: { anchorRange: PHYSICS.grappleRange, propRange: PHYSICS.propGrappleRange },
      rope: this.rope ? { a: worldPoint(p, this.rope.pointA), b: worldPoint(this.rope.targetBody, this.rope.pointB), length: this.rope.length, tension: this.rope.tension, targetId: this.rope.targetId, targetKind: this.rope.targetKind, facing: this.rope.facing, castAge: Math.max(0, this.time - this.rope.castAt) } : null,
      joints: this.joints.map(j => ({ id: j.id, kind: j.kind, a: { ...j.pointA }, b: worldPoint(j.body, j.pointB), length: j.constraint.length })),
      plates: this.plates.map(({ body, ...plate }) => ({ ...plate })),
      doors: this.doors.map(({ body, ...door }) => ({ ...door, bodyY: body.position.y })),
      conveyors: this.conveyors.map(({ body, ...conveyor }) => ({ ...conveyor })),
      lifts: this.lifts.map(({ body, ...lift }) => ({ ...lift, velocity: { ...lift.velocity } })),
      levers: this.levers.map(lever => ({ ...lever, inRange: !!p && distance(p.position, lever) <= lever.radius })),
      sequenceLocks: this.sequenceLocks.map(({ failedUntil, ...lock }) => ({ ...lock, levers: [...lock.levers], failed: this.time < failedUntil })),
      pressureCircuits: this.pressureCircuits.map(circuit => ({ ...circuit })),
      fragiles: this.fragiles.map(({ body, ...fragile }) => ({ ...fragile, x: body.position.x, y: body.position.y, angle: body.angle })),
      steamJets: this.steamJets.map(jet => ({ ...jet })),
      boss: this.boss?.getState() || null,
      escape: this.escape?.getState() || null,
      combat: this.combat?.getState() || null,
      difficulty: this.difficulty.id, shop: this.getShopState(),
      enemies: this.enemies?.getState() || [],
      cinematic: this._cinematicState(),
      inputLocked: this.inputLocked, sideRoom: !!this.level.sideRoom,
      portals: this.portals.map(portal => ({ ...portal, inRange: this._portalInRange(portal), completed: (portal.rewardIds || []).some(id => this.claimedRewards.has(id)) })),
      rewardPickups: this.rewardPickups.map(reward => ({ ...reward, available: this.rewardAvailable(reward), collected: this.claimedRewards.has(reward.id) })),
      collectibles: this.collectibles.map(c => ({ ...c, collected: this.collected.has(c.id) })),
      collected: [...this.collected], checkpoint: this.checkpoint ? { ...this.checkpoint } : null, death: this.death ? { ...this.death } : null,
      events: [...this.events, ...this.pendingEvents], dead: this.dead, won: this.won, time: this.time,
    };
  }

  reset({ checkpoint = false } = {}) {
    if (this.dead) return this.retryAfterDeath();
    const snapshot = checkpoint ? this.exportCheckpoint() : null;
    const oldCheckpoint = snapshot?.checkpoint || null;
    const spawn = oldCheckpoint ? { x: oldCheckpoint.x, y: oldCheckpoint.y } : undefined;
    const savedLevers = snapshot ? new Map(snapshot.levers) : null;
    const savedSequences = snapshot ? new Map(snapshot.sequences) : null;
    const savedPressure = snapshot ? new Map(snapshot.pressureCircuits || []) : null;
    const savedEnemies = snapshot?.enemies || null;
    const savedCollected = snapshot ? [...snapshot.collected] : [];
    const savedRun = this._mergePersistentRun(snapshot?.runState || this.entryRunState);
    if (!checkpoint && this.level.boss) delete savedRun.bossProgress[this.level.id || this.boss.id];
    this.destroy();
    this.checkpoint = oldCheckpoint;
    this.checkpointLevers = oldCheckpoint ? savedLevers : null;
    this.checkpointSequences = oldCheckpoint ? savedSequences : null;
    this.checkpointPressure = oldCheckpoint ? savedPressure : null;
    this.checkpointEnemies = oldCheckpoint ? savedEnemies : null;
    this.checkpointRunState = oldCheckpoint ? normaliseRunState(savedRun) : null;
    this.checkpointCollected = oldCheckpoint ? [...savedCollected] : [];
    this.entrySnapshot = snapshot?.anchor === 'entry' ? copyProgress(snapshot) : null;
    const originalEntry = this.entryRunState;
    this.entryRunState = savedRun;
    this._create(spawn);
    this.entryRunState = originalEntry;
    this.applyRunState(savedRun);
    this.collected = new Set([...savedCollected, ...this.collectibles.filter(core => this.claimedParts.has(core.id)).map(core => core.id)]);
    if (savedLevers) for (const lever of this.levers) if (savedLevers.has(lever.id)) lever.active = savedLevers.get(lever.id);
    if (savedSequences) for (const lock of this.sequenceLocks) if (savedSequences.has(lock.id)) Object.assign(lock, savedSequences.get(lock.id));
    if (savedPressure) for (const circuit of this.pressureCircuits) {
      const saved = savedPressure.get(circuit.id);
      if (saved) Object.assign(circuit, { pressure: clamp(saved.pressure, 0, 100), charge: clamp(saved.charge, 0, circuit.holdTime), complete: !!saved.complete });
    }
    this._updatePressureCircuits(0);
    if (savedEnemies) this.enemies.restoreState(savedEnemies);
    for (const lift of this.lifts) lift.active = (!lift.leverId || this.levers.some(lever => lever.id === lift.leverId && lever.active)) && (!lift.combatGroupId || this.enemies.isGroupDefeated(lift.combatGroupId));
    this._updateConveyors(0);
    this.combat.grantInvulnerability(.7);
    return this.getState();
  }

  retryAfterDeath() {
    if (!this.dead) return this.getState();
    const run = this.exportRunState();
    run.hp = run.maxHp / 2;
    run.resourceRevision++;
    this.destroy();
    this.entryRunState = normaliseRunState(run);
    this.checkpoint = null; this.checkpointLevers = null; this.checkpointSequences = null; this.checkpointPressure = null;
    this.checkpointEnemies = null; this.checkpointRunState = null; this.checkpointCollected = []; this.entrySnapshot = null;
    this._create();
    this.combat.grantInvulnerability(1.4);
    this._emit('retry', { hp: this.combat.hp, maxHp: this.combat.maxHp, phase: this.boss?.phase || null });
    return this.getState();
  }

  destroy() {
    if (!this.engine) return;
    this.M.Events.off(this.engine, 'collisionStart', this._onCollision);
    this.M.Events.off(this.engine, 'beforeSolve', this._beforeSolve);
    for (const { body, solidMask } of this.oneWayDecks) body.collisionFilter.mask = solidMask;
    this.oneWayDecks = []; this.playerFeetBeforeStep = null;
    this.M.Composite.clear(this.engine.world, false);
    this.M.Engine.clear(this.engine);
    this.rope = null;
    this.engine = null;
  }
}
