// Attacks commit to the score and leave a physical counterattack opportunity.
// Machinery and reflected shots create longer interruptions, rather than being
// prerequisites for all damage. A cable still operates machinery, never HP.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const mod = (value, size) => ((value % size) + size) % size;
const LOCKED = new Set(['intro', 'hatching', 'ascending', 'destroying']);
const PATTERNS = {
  slam: { name: '유압 낙하', hint: '유압 상승' },
  sweep: { name: '수평 쓸기', hint: '팔 가동' },
  volley: { name: '톱니탄 연사', hint: '장전' },
  vent: { name: '압력 분출', hint: '과열' },
  dive: { name: '초침의 돌진', hint: '돌진' },
  barrage: { name: '날개 탄막', hint: '장전' },
  orbit: { name: '왕복 돌진', hint: '왕복 돌진' },
  storm: { name: '최종명령', hint: '과부하' },
  debris: { name: '천장 붕괴', hint: '천장 균열' },
};

export class BossEncounter {
  constructor(world, definition) {
    this.world = world; this.M = world.M; this.definition = definition;
    this.id = definition.id || 'clockwork-engine';
    this.shellX = finite(definition.x, 900); this.shellY = finite(definition.y, 350);
    this.shellW = finite(definition.w, 560); this.shellH = finite(definition.h, 540);
    this.x = this.shellX; this.y = this.shellY; this.w = this.shellW; this.h = this.shellH;
    this.shellMaxHp = Math.max(1, finite(definition.shellMaxHp, 6));
    this.heartMaxHp = Math.max(1, finite(definition.heartMaxHp, 8));
    this.crownMaxHp = Math.max(1, finite(definition.crownMaxHp, 6));
    this.shellHp = this.shellMaxHp; this.heartHp = this.heartMaxHp; this.crownHp = this.crownMaxHp;
    this.hp = this.shellHp; this.maxHp = this.shellMaxHp;
    this.stage = 'intro'; this.phase = 1; this.defeated = false;
    this.dialoguePending = false;
    this.arena = { left: 100, right: (world.level.width || 1800) - 100, floorY: 620, ...definition.arena };
    this.baseFloorY = this.arena.floorY; this.combatFloorY = this.baseFloorY; this.arenaMode = 'hall';
    this.arenaBlocks = []; this.arenaLifts = []; this.originalFloor = null; this.arenaStarted = world.time;
    this.fractureSlabs = []; this.fractureStarted = false;
    this.core = { id: definition.core?.id || 'engine-core', x: this.x, y: this.y, r: 44, open: false, pullProgress: 0 };
    this.coreBody = this.M.Bodies.circle(this.x, this.y, this.core.r, { isStatic: true, isSensor: true });
    this.M.Composite.add(world.world, this.coreBody);
    world.combat.addTarget({ id: this.core.id, body: this.coreBody, onHit: (damage, hit) => this._receiveHit(damage, hit) });
    this.heartBody = null; this.bodyAngle = 0;
    this.damageUntil = 0; this.damageThisPattern = 0; this.exposureUntil = 0; this.exposureSerial = 0;
    this.exposureReason = 'mechanism'; this.exposureBudget = 3; this.reflectionPattern = null;
    this.acceptedReflections = new Set();
    this.transitionProgress = 0; this.transitionStart = world.time; this.transitionDuration = 3.2; this.transitionMusicEnd = 0;
    this.hatchStart = 0; this.hatchEnd = 0; this.hatchWorldStart = 0;
    this.bpm = clamp(finite(definition.bpm, 95.45), 30, 240);
    this.offset = Math.max(0, finite(definition.offset, .6086)); this.musicDuration = Math.max(0, finite(definition.musicDuration));
    this.beatTimes = (definition.beatTimes || []).filter(time => Number.isFinite(time) && time >= 0 && (!this.musicDuration || time < this.musicDuration)).sort((a, b) => a - b).filter((time, i, values) => !i || time > values[i - 1] + .02);
    this.musicTime = 0; this.beatIndex = -1; this.beatPhase = 0; this.cycleIndex = 0; this.cycleBeat = 0;
    this.waiting = true; this.lastPosition = null; this.musicEnergy = .4; this.beatAccent = .5;
    this.firstWarningBeat = 4;
    while (this.firstWarningBeat < 15 && this.timeAtBeat(this.firstWarningBeat) < 3) this.firstWarningBeat++;
    this.nextPatternBeat = Infinity; this.patternIndex = -1; this.pattern = 'slam'; this.patternBeat = this.firstWarningBeat;
    this.attackState = 'intro'; this.recoverUntil = 0; this.hurtFlash = 0;
    this.telegraphs = []; this.steamJets = []; this.burstBeats = [];
    this.heartMotion = null; this.heartTarget = { x: this.x, y: 330 };
    this.attackSequence = null; this.landing = null; this.pendingOrbit = null;
    this.debris = []; this.safeLanes = []; this.patternInterrupted = false;
    this.overloadAnnounced = false; this.lastOverloadBeat = -Infinity;
    this.destructionPulse = 0; this.collapseEmitted = false;
    this.pistonGroup = this.M.Body.nextGroup(true);
    this.pistons = [0, 1].map(index => this._createPiston(index));
    this.feedLocks = [this.shellX - 280, this.shellX + 280].map((x, i) => {
      const item = { id: `${this.id}-feed-${i + 1}`, kind: 'feedLock', x, y: this.baseFloorY + 5, w: 112, h: 10, charged: false, active: true, progress: 0, required: true };
      item.body = this.M.Bodies.rectangle(x, item.y, item.w, item.h, { isStatic: true, friction: .8 });
      world._add(item.body, { id: item.id, kind: 'bossMechanism', w: item.w, h: item.h, magnetic: false }); return item;
    });
    this.counterweight = null; this.relay = null; this.conductors = []; this.nextConductor = 0;
    this.breaker = { id: `${this.id}-breaker`, kind: 'breaker', x: this.shellX, y: this.baseFloorY - 280, w: 62, h: 70, active: false, charged: false };
    this._emit('bossIntro', { x: this.x, y: this.y, duration: 3.2, name: this.name });
  }

  get playerHp() { return this.world.combat.hp; }
  get playerMaxHp() { return this.world.combat.maxHp; }
  get invulnerableUntil() { return this.world.combat.invulnerableUntil; }
  get inputLocked() { return this.dialoguePending ? !!this.world.cinematic : LOCKED.has(this.stage); }
  get name() { return this.phase === 1 ? '중앙기관' : '초침'; }
  get subtitle() { return this.phase === 1 ? 'THE SEALING ENGINE' : this.phase === 2 ? 'THE SECOND HAND' : 'THE FINAL COMMAND'; }
  _emit(type, detail = {}) { this.world._emit(type, { id: this.id, ...detail }); }

  queueIntroduction() {
    if (!this.world.level.cinematics?.bossIntro) return;
    this.dialoguePending = this.world.queueCinematic('bossIntro', {
      actorId: this.id, focus: () => ({ x: this.shellX, y: this.shellY }),
      onComplete: () => { this.dialoguePending = false; this._beginShell(); this.dialogueRecoveryBeats = 2; },
    });
    if (!this.dialoguePending) this._beginShell();
  }

  _queuePhaseDialogue(kind) {
    this.dialoguePending = this.world.queueCinematic(kind, {
      actorId: this.id, focus: () => ({ x: this.x, y: this.y }),
      onComplete: () => {
        this.dialoguePending = false;
        // The score may keep playing while the reader waits. Give the next
        // attack its entire warning instead of resuming a stale beat budget.
        this.lastPosition = null;
        this.nextPatternBeat = this.beatIndex + 3;
        this.dialogueRecoveryBeats = 3;
      },
    });
    if (this.dialoguePending) this._clearAttacks();
  }

  _createPiston(index) {
    const x = this.shellX + (index ? 250 : -250), homeY = 95, w = 116, h = 70;
    const body = this.M.Bodies.rectangle(x, homeY, w, h, { friction: 0, frictionStatic: 0, frictionAir: 0, restitution: .035, slop: .01, collisionFilter: { group: this.pistonGroup } });
    this.M.Body.setMass(body, 32); this.M.Body.setInertia(body, Infinity); this.M.Body.setStatic(body, true);
    const id = `${this.id}-piston-${index + 1}`;
    this.world._add(body, { id, kind: 'bossPiston', w, h, magnetic: false });
    return { id, body, x, y: homeY, w, h, homeY, targetX: x, capturedX: x, state: 'idle', warningBeat: -Infinity, warningBeats: 2, warningProgress: 0, impactY: this.baseFloorY, impactBeat: -1, impactTime: 0, dropAt: 0, holdUntil: 0, impactEmitted: false };
  }
  clockAt(time) {
    const times = this.beatTimes, period = 60 / this.bpm;
    if (times.length > 1) {
      const loop = this.musicDuration ? Math.floor(time / this.musicDuration) : 0;
      const local = this.musicDuration ? time - loop * this.musicDuration : time;
      let low = 0, high = times.length;
      while (low < high) { const mid = (low + high) >>> 1; if (times[mid] <= local) low = mid + 1; else high = mid; }
      const index = low - 1;
      if (index < 0) {
        if (!loop) return { index: -1, phase: 0, position: -1, waiting: true };
        const start = (loop - 1) * this.musicDuration + times.at(-1), end = loop * this.musicDuration + times[0];
        const phase = clamp((time - start) / Math.max(.03, end - start));
        return { index: loop * times.length - 1, phase, position: loop * times.length - 1 + phase, waiting: false };
      }
      const start = loop * this.musicDuration + times[index];
      if (index === times.length - 1 && !this.musicDuration) {
        const extra = Math.max(0, (time - start) / period), whole = Math.floor(extra);
        return { index: index + whole, phase: extra - whole, position: index + extra, waiting: false };
      }
      const end = index < times.length - 1 ? loop * this.musicDuration + times[index + 1] : (loop + 1) * this.musicDuration + times[0];
      const phase = clamp((time - start) / Math.max(.03, end - start));
      return { index: loop * times.length + index, phase, position: loop * times.length + index + phase, waiting: false };
    }
    const position = (time - this.offset) / period;
    if (position < 0) return { index: -1, phase: 0, position: -1, waiting: true };
    return { index: Math.floor(position), phase: mod(position, 1), position, waiting: false };
  }

  timeAtBeat(beat) {
    if (!Number.isInteger(beat)) {
      const low = Math.floor(beat), amount = beat - low;
      return this.timeAtBeat(low) * (1 - amount) + this.timeAtBeat(low + 1) * amount;
    }
    const times = this.beatTimes, period = 60 / this.bpm;
    if (times.length > 1) {
      if (this.musicDuration) return Math.floor(beat / times.length) * this.musicDuration + times[mod(beat, times.length)];
      if (beat < times.length) return times[Math.max(0, beat)];
      return times.at(-1) + (beat - times.length + 1) * period;
    }
    return this.offset + beat * period;
  }

  _removeMaterial(body) {
    if (!body) return;
    this.world._unregisterOneWayDeck(body);
    this.M.Composite.remove(this.world.world, body);
    for (const list of [this.world.bodies, this.world.collidables]) { const i = list.indexOf(body); if (i >= 0) list.splice(i, 1); }
    const id = body.plugin.brassbound?.id;
    if (this.world.bodyById.get(id) === body) this.world.bodyById.delete(id);
  }
  _block(id, x, top, w, h, role, lift = false) {
    const body = this.M.Bodies.rectangle(x, top + h / 2, w, h, { isStatic: true, friction: .75, restitution: 0 });
    const item = { id: `${this.id}-${id}`, body, x, y: top + h / 2, w, h, role, active: true, velocity: { x: 0, y: 0 }, baseTop: top };
    this.world._add(body, { id: item.id, kind: 'bossArena', role, w, h, magnetic: false, ...(lift ? { oneWay: true } : {}) });
    (lift ? this.arenaLifts : this.arenaBlocks).push(item); return item;
  }
  _fractureArena() {
    if (this.fractureStarted) return;
    this.fractureStarted = true;
    const floor = this.world.bodyById.get('engine-floor') || this.world.bodies.find(body => body.isStatic && (body.plugin.brassbound?.w || 0) >= (this.world.level.width || 1800) - 10 && Math.abs(body.bounds.min.y - this.baseFloorY) < 3);
    if (floor) { this.originalFloor = floor; this._removeMaterial(floor); }
    for (const lock of this.feedLocks) { this._removeMaterial(lock.body); lock.active = false; }
    this.arenaMode = 'fractured'; this.combatFloorY = this.baseFloorY - 100; this.arenaStarted = this.world.time;
    this._block('left-apron', 250, this.baseFloorY, 500, 100, 'apron');
    this._block('right-apron', 1550, this.baseFloorY, 500, 100, 'apron');
    this.catchFloor = this._block('catch-floor', this.shellX, this.baseFloorY + 100, 800, 90, 'lower-floor');
    this.centralDeck = this._block('central-deck', this.shellX, this.baseFloorY, 320, 30, 'relay-deck');
    if (this.stage === 'hatching') this.fractureSlabs = [620, 1180].map((x, index) => this._block(`falling-deck-${index}`, x, this.baseFloorY, 240, 40, 'falling-floor'));
    for (const x of [this.shellX - 275, this.shellX + 275]) this._block(`lift-${x}`, x, this.baseFloorY, 190, 24, 'relay-lift', true);
    const id = `${this.id}-counterweight`, homeY = this.baseFloorY - 300;
    const body = this.M.Bodies.rectangle(this.shellX, homeY, 46, 52, { isSensor: true, frictionAir: .035 });
    this.M.Body.setMass(body, .32); this.M.Body.setInertia(body, Infinity);
    this.world._add(body, { id, kind: 'bossMechanism', w: 46, h: 52, magnetic: false });
    this.counterweight = { id, kind: 'counterweight', body, x: this.shellX, y: homeY, w: 46, h: 52, homeY, latchY: homeY + 80, latched: false, active: true, progress: 0, held: 0 };
    const relayBody = this.M.Bodies.rectangle(this.shellX, this.combatFloorY - 48, 72, 86, { isStatic: true, isSensor: true });
    this.M.Composite.add(this.world.world, relayBody);
    this.relay = { id: `${this.id}-relay`, kind: 'relay', body: relayBody, x: this.shellX, y: this.combatFloorY - 48, w: 72, h: 86, active: false, charged: false, progress: 0 };
    this.world.combat.addTarget({ id: this.relay.id, body: relayBody, onHit: (damage, hit) => {
      if (this.stage !== 'heart' || !this.counterweight.latched || this.relay.charged || hit.kind !== 'reflected') return false;
      this.relay.charged = true; this.relay.progress = 1; this.relay.active = true;
      this._emit('bossMechanism', { mechanismId: this.relay.id, kind: 'relay', action: 'charged', x: this.relay.x, y: this.relay.y, phase: this.phase });
      this._expose(6); this._interruptForPunish(); return true;
    } });
    this._emit('bossArena', { phase: 2, mode: this.arenaMode, x: this.shellX, y: this.combatFloorY });
  }
  _raiseArena() {
    this.arenaMode = 'rooftop'; this.arenaStarted = this.world.time; this.combatFloorY = this.baseFloorY - 230;
    if (this.counterweight) { this.counterweight.active = false; this._removeMaterial(this.counterweight.body); }
    if (this.relay) { this.relay.active = false; this.world.combat.removeTarget(this.relay.id); this.M.Composite.remove(this.world.world, this.relay.body); }
    for (const lift of this.arenaLifts) this._removeMaterial(lift.body);
    this.arenaLifts = [];
    if (this.centralDeck) {
      this.M.Body.scale(this.centralDeck.body, 720 / this.centralDeck.w, 1);
      this.centralDeck.w = 720; this.centralDeck.body.plugin.brassbound.w = 720; this.centralDeck.role = 'upper-gantry';
    }
    for (const x of [450, 1350]) this._block(`roof-lift-${x}`, x, this.baseFloorY, 160, 24, 'roof-lift', true);
    this.conductors = [this.shellX - 180, this.shellX + 180].map((x, i) => {
      const item = { id: `${this.id}-conductor-${i + 1}`, kind: 'conductor', x, y: this.combatFloorY + 5, w: 125, h: 12, active: false, charged: false, progress: 0, required: i === 0, index: i };
      item.body = this.M.Bodies.rectangle(item.x, item.y, item.w, item.h, { isStatic: true });
      this.world._add(item.body, { id: item.id, kind: 'bossMechanism', w: item.w, h: item.h, magnetic: false });
      item.body.isSensor = true; return item;
    });
    this.nextConductor = 0;
    this._emit('bossArena', { phase: 3, mode: this.arenaMode, x: this.shellX, y: this.combatFloorY });
  }
  _moveBlock(item, targetY, dt) {
    const body = item.body, dy = targetY - body.position.y;
    const riders = [this.world.player, ...this.world.props].filter(rider => !rider.isStatic && rider.velocity.y >= -.5 && this.world._standsOn(rider, body));
    this.M.Body.setPosition(body, { x: item.x, y: targetY });
    item.velocity = { x: 0, y: dy / dt }; item.y = targetY;
    for (const rider of riders) this.M.Body.translate(rider, { x: 0, y: dy });
  }
  _moveArena(dt) {
    if (this.arenaMode === 'hall' || this.defeated) return;
    if (this.arenaMode === 'fractured' && this.centralDeck) {
      const u = this.stage === 'hatching' ? clamp((this.transitionProgress - .38) / .58) : 1;
      this._moveBlock(this.centralDeck, this.baseFloorY - 100 * (u * u * (3 - 2 * u)) + this.centralDeck.h / 2, dt);
    }
    for (const slab of [...this.fractureSlabs]) {
      const u = clamp((this.transitionProgress - .38) / .5);
      this._moveBlock(slab, this.baseFloorY + 140 * u * u + slab.h / 2, dt);
      if (u >= 1 || this.stage !== 'hatching') {
        this._removeMaterial(slab.body);
        this.arenaBlocks.splice(this.arenaBlocks.indexOf(slab), 1);
        this.fractureSlabs.splice(this.fractureSlabs.indexOf(slab), 1);
      }
    }
    if (this.arenaMode === 'rooftop' && this.centralDeck) {
      const u = this.stage === 'ascending' ? this.transitionProgress : 1;
      const progress = u * u * (3 - 2 * u);
      this._moveBlock(this.centralDeck, this.baseFloorY - 100 - 130 * progress + this.centralDeck.h / 2, dt);
      // The old heart pit rises with the upper arena, meeting the side
      // aprons and lift bases. A fallen player can walk to either lift.
      if (this.catchFloor) this._moveBlock(this.catchFloor, this.baseFloorY + 100 * (1 - progress) + this.catchFloor.h / 2, dt);
    }
    for (const lift of this.arenaLifts) {
      const height = this.arenaMode === 'rooftop' ? 230 : 220;
      const phase = (this.world.time - this.arenaStarted) / (this.arenaMode === 'rooftop' ? 6.4 : 5.4);
      const progress = .5 - .5 * Math.cos(phase * Math.PI * 2);
      lift.progress = progress;
      const top = this.arenaMode === 'fractured' ? this.stage === 'hatching' ? this.baseFloorY + 100 * clamp((this.transitionProgress - .38) / .5) : this.baseFloorY + 100 - height * progress : this.baseFloorY - height * progress;
      this._moveBlock(lift, top + lift.h / 2, dt);
    }
    for (const plate of this.conductors) {
      const y = (this.centralDeck?.body.position.y || this.combatFloorY + 15) - 15 + 5;
      this.M.Body.setPosition(plate.body, { x: plate.x, y }); plate.y = y;
      plate.body.isSensor = this.stage === 'ascending';
    }
  }
  _restoreExitFloor() {
    for (const item of [...this.arenaBlocks, ...this.arenaLifts, ...this.conductors]) this._removeMaterial(item.body);
    this.arenaBlocks = []; this.arenaLifts = []; this.conductors = [];
    if (this.originalFloor) this.world._add(this.originalFloor, this.originalFloor.plugin.brassbound);
    this.arenaMode = 'restored'; this.combatFloorY = this.baseFloorY;
  }
  _updateMechanisms(dt, reelInput = 0) {
    const item = this.counterweight;
    if (['hatching', 'heart'].includes(this.stage) && item?.active && !item.latched) {
      const body = item.body;
      this.M.Body.setPosition(body, { x: item.x, y: clamp(body.position.y, item.homeY - 5, item.latchY + 4) });
      this.M.Body.setVelocity(body, { x: 0, y: body.velocity.y });
      const desiredY = clamp((item.homeY - body.position.y) * .045, -2, 2);
      this.M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * .0015 + (desiredY - body.velocity.y) * body.mass * .00045 });
      item.y = body.position.y; item.progress = clamp((item.y - item.homeY) / (item.latchY - item.homeY));
      const pulling = this.stage === 'heart' && this.world.rope?.targetId === item.id && this.world.rope.tension > .005 && reelInput > 0;
      item.held = pulling && item.progress >= .95 ? item.held + dt : 0;
      if (item.held >= .1) {
        item.latched = true; item.progress = 1; item.y = item.latchY;
        this.M.Body.setStatic(body, true); this.M.Body.setPosition(body, { x: item.x, y: item.latchY }); this.M.Body.setVelocity(body, { x: 0, y: 0 });
        this.world.releaseGrapple(); this.relay.active = true;
        this._emit('bossMechanism', { mechanismId: item.id, kind: item.kind, action: 'latched', x: item.x, y: item.y, phase: this.phase });
        // A clearly aimed, isolated pair gives the newly powered relay a fair
        // first test; later volleys keep offering the same physical solution.
        this._clearAttacks(); this.attackState = 'waiting';
        this.nextPatternBeat = this.beatIndex + 2; this.patternIndex = 1;
      }
    }
    if (this.stage !== 'crown') return;
    for (const plate of this.conductors) {
      // Spending this opening's two hits completes the circuit. The next
      // indicated plate can charge immediately, while an unused opening still
      // owns its full timer. Contact time and alternating sides stay required.
      const canGround = this.musicTime >= this.exposureUntil || this.exposureReason === 'recovery' || (!this.core.open && this.damageThisPattern >= this.exposureBudget);
      plate.required = plate.index === this.nextConductor;
      const feet = this.world.player.bounds.max.y;
      plate.active = this.world._standsOn(this.world.player, plate.body) && feet > plate.y - plate.h / 2 - 5 && feet < plate.y + 12;
      if (plate.required && canGround && plate.active) plate.progress = clamp(plate.progress + dt / .3);
      else if (plate.required && !plate.active) plate.progress = Math.max(0, plate.progress - dt * 2);
      if (plate.required && plate.progress >= 1 && canGround) {
        plate.charged = true; plate.progress = 0; this.nextConductor = 1 - plate.index;
        this._emit('bossMechanism', { mechanismId: plate.id, kind: plate.kind, action: 'grounded', x: plate.x, y: plate.y, phase: this.phase });
        this._expose(6);
        this._interruptForPunish({ x: plate.x + (plate.index ? -90 : 90), y: this.combatFloorY - this.h / 2, floorY: this.combatFloorY });
      }
    }
  }
  _park(piston) {
    piston.body.isSensor = true; this.M.Body.setStatic(piston.body, true); this.M.Body.setPosition(piston.body, { x: piston.targetX, y: piston.homeY });
    this.M.Body.setVelocity(piston.body, { x: 0, y: 0 }); piston.state = 'idle'; piston.warningProgress = 0; piston.impactEmitted = false;
  }
  _clearAttacks() {
    this.telegraphs = []; this.steamJets = []; this.burstBeats = []; this.heartMotion = null;
    this.attackSequence = null; this.pendingOrbit = null; this.pendingDive = null; this.landing = null;
    this.patternInterrupted = true; this.safeLanes = [];
    this._clearDebris();
    if (this.heartBody) this.M.Body.setVelocity(this.heartBody, { x: 0, y: 0 });
    for (const piston of this.pistons) this._park(piston);
    this.world.combat.removeOwnerProjectiles(this.core.id);
    if (this.relay) this.world.combat.removeOwnerProjectiles(this.relay.id);
  }
  _clearDebris() {
    for (const item of this.debris) this.M.Composite.remove(this.world.world, item.body);
    this.debris = [];
  }
  _interruptForPunish(target = null) {
    this._clearAttacks(); this.attackState = 'recover';
    this.recoverUntil = this.exposureUntil;
    this.nextPatternBeat = Math.max(this.nextPatternBeat, this.beatIndex + 3);
    if (this.heartBody) {
      const landing = target || this._landingAt(clamp(this.heartBody.position.x, 800, 1000));
      this.heartTarget = { x: landing.x, y: landing.y };
      this.landing = { ...landing, active: true, emitted: false };
    }
  }
  _unshielded() {
    return this.stage === 'shell' ? this.feedLocks.every(lock => lock.charged) : this.stage === 'heart' ? !!this.relay?.charged : this.stage === 'crown' && this.musicTime < this.exposureUntil;
  }
  _setOpen(open) {
    this.core.open = !!open && this.damageThisPattern < this.exposureBudget && !this.inputLocked && !this.defeated;
  }
  _expose(beats = 4, { reason = 'mechanism', budget = this.phase === 3 ? 2 : 3 } = {}) {
    beats *= this.world.difficulty.exposureMultiplier;
    this.exposureUntil = this.timeAtBeat(Math.max(0, this.beatIndex + this.beatPhase) + beats);
    this.recoverUntil = this.exposureUntil; this.damageThisPattern = 0; this.exposureSerial++; this.exposurePattern = this.patternBeat;
    this.exposureReason = reason; this.exposureBudget = budget;
    this._setOpen(true);
    if (this.heartBody) this.heartTarget = { x: clamp(this.heartBody.position.x, 740, 1060), y: this.combatFloorY - 110 };
  }
  _recover(untilBeat) {
    this.attackState = 'recover'; this.recoverUntil = this.timeAtBeat(untilBeat);
    if (this.exposurePattern !== this.patternBeat) {
      const budget = this.phase === 3 ? 1 : this._unshielded() ? 3 : 2;
      this._expose(Math.max(3, untilBeat - this.beatIndex), { reason: 'recovery', budget });
    }
    else this._setOpen(this.musicTime < this.exposureUntil);
    if (this.heartBody) {
      const target = this._landingAt(this.captured?.x ?? this.heartBody.position.x);
      this.heartTarget = { x: target.x, y: target.y };
      this.landing = { ...target, active: true, emitted: false };
    }
  }
  _telegraph(kind, beat, durationBeats, geometry) {
    const item = { id: `${this.id}-${kind}-${beat}`, kind, startBeat: beat, endBeat: beat + durationBeats, progress: 0, ...geometry };
    this.telegraphs.push(item); return item;
  }
  _surfaceAt(x) {
    if (this.phase === 1 || x < 500 || x > 1300) return this.baseFloorY;
    if (this.phase === 3 && x >= 540 && x <= 1260) return this.combatFloorY;
    return x >= 740 && x <= 1060 ? this.combatFloorY : this.baseFloorY + 100;
  }
  _landingAt(x) {
    // Keep the whole 112px body over an actual floor or deck. A landing is a
    // real motion target, never a visual offset applied to an airborne collider.
    if (this.phase === 3) x = clamp(x, 600, 1200);
    else if (x < 500) x = clamp(x, 120, 440);
    else if (x > 1300) x = clamp(x, 1360, 1680);
    else if (x >= 740 && x <= 1060) x = clamp(x, 800, 1000);
    else x = clamp(x, 560, 1240);
    const floorY = this._surfaceAt(x);
    return { x, y: floorY - this.h / 2, floorY };
  }
  _landRecovery(target, untilBeat) {
    this._recover(untilBeat);
    this.heartMotion = null;
    this.M.Body.setVelocity(this.heartBody, { x: 0, y: 0 });
    this.heartTarget = { x: target.x, y: target.y };
    this.landing = { ...target, active: true, emitted: false };
    if (this.attackSequence) this.attackSequence = { index: 2, count: 2, phase: 'landed', startBeat: this.beatIndex, endBeat: untilBeat };
  }
  _beginOrbitPass(index, beat) {
    const target = index === 1 ? this.pendingOrbit.outbound : this.pendingOrbit.return;
    this.attackState = 'active';
    this.attackSequence = { index, count: 2, phase: index === 1 ? 'rush' : 'return', startBeat: beat, endBeat: beat + 1 };
    this.heartMotion = { from: { ...this.heartBody.position }, to: { x: target.x, y: target.y }, start: this.musicTime, end: this.timeAtBeat(beat + 1) };
    this._emit('bossMotion', { action: index === 1 ? 'rush' : 'return', index, count: 2, x: this.x, y: this.y, toX: target.x, toY: target.y, strength: this.phase === 3 ? 1.35 : 1, material: 'metal', phase: this.phase });
  }
  _turnOrbit(beat) {
    this.attackState = 'warning'; this.heartMotion = null;
    this.M.Body.setVelocity(this.heartBody, { x: 0, y: 0 });
    this.heartTarget = { ...this.heartBody.position };
    this.attackSequence = { index: 2, count: 2, phase: 'turn', startBeat: beat, endBeat: beat + 1 };
    const from = this.heartBody.position, to = this.pendingOrbit.return;
    this._telegraph('orbit', beat, 1, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, w: Math.abs(to.x - from.x) + this.w, h: this.h, direction: Math.sign(to.x - from.x), fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, index: 2, count: 2 });
    this._emit('bossMotion', { action: 'turn', index: 2, count: 2, x: from.x, y: from.y, toX: to.x, toY: to.y, strength: 1, material: 'metal', phase: this.phase });
  }
  _startPattern(beat) {
    if (this.inputLocked || this.defeated || this.stage === 'finisher') return;
    const choices = this.phase === 1 ? ['slam', 'volley', 'slam', 'sweep', 'vent'] : this.phase === 2 ? ['barrage', 'orbit', 'barrage', 'dive'] : ['debris', 'orbit', 'storm', 'dive'];
    this.patternIndex++; this.pattern = choices[this.patternIndex % choices.length];
    this.patternBeat = beat; this.nextPatternBeat = beat + (this.pattern === 'orbit' ? 8 : this.pattern === 'debris' ? 6 : this.phase === 3 ? 5 : 6);
    this.attackState = 'warning'; this.patternInterrupted = false;
    this._setOpen(false);
    this.telegraphs = []; this.steamJets = []; this.burstBeats = [];
    this.attackSequence = null; this.landing = null; this.pendingOrbit = null; this.pendingDive = null; this.heartMotion = null;
    this._clearDebris(); this.safeLanes = [];
    this.captured = { x: this.world.player.position.x, y: this.world.player.position.y };
    this._emit('bossAttack', { pattern: this.pattern, attackName: PATTERNS[this.pattern].name, phase: this.phase, beat, x: this.x, y: this.y });
    if (this.pattern === 'slam') {
      const piston = this.pistons[this.captured.x > this.shellX ? 1 : 0];
      piston.targetX = clamp(this.captured.x, 70, (this.world.level.width || 1800) - 70); this._park(piston);
      piston.state = 'warning'; piston.warningBeat = beat; piston.warningBeats = 2; piston.impactBeat = beat + 2;
      piston.impactTime = this.timeAtBeat(beat + 2); piston.dropAt = piston.impactTime - .34;
      this._telegraph('slam', beat, 2, { x: piston.targetX, y: this.baseFloorY - 10, w: piston.w, h: 20 });
      this._emit('bossWarning', { x: piston.targetX, y: this.baseFloorY, pistonId: piston.id, warningBeats: 2, phase: this.phase, pattern: this.pattern });
    } else if (this.pattern === 'sweep') {
      this.sweepDirection = this.captured.x < this.shellX ? 1 : -1;
      this._telegraph('sweep', beat, 2, { x: this.shellX, y: this.baseFloorY - 45, w: (this.world.level.width || 1800) - 240, h: 70, direction: this.sweepDirection });
    } else if (['volley', 'barrage', 'storm'].includes(this.pattern)) {
      this._telegraph('volley', beat, 1, { x: this.x, y: this.y, w: 100, h: 100, toX: this.captured.x, toY: this.captured.y });
      this.burstBeats = [beat + 1, beat + 2];
      if (this.musicEnergy > .65 || this.pattern === 'storm') this.burstBeats.push(beat + 3);
    } else if (this.pattern === 'vent') {
      const floorY = this.phase === 3 ? this.combatFloorY : this.baseFloorY;
      const xs = [clamp(this.captured.x, this.phase === 3 ? 610 : 220, this.phase === 3 ? 1190 : 1580)];
      if (this.musicEnergy > .65 && Math.abs(xs[0] - this.shellX) > 140) xs.push(2 * this.shellX - xs[0]);
      this.steamJets = xs.map((x, i) => ({ id: `${this.id}-vent-${i}`, x, y: floorY - 115, w: 155, h: 230, floorY, direction: 'up', strength: 3000, pressure: .65, warmup: true, active: false, phase: 0 }));
      for (const jet of this.steamJets) this._telegraph('vent', beat, 2, { x: jet.x, y: jet.y, w: jet.w, h: jet.h });
    } else if (this.pattern === 'dive') {
      const from = { ...this.heartBody.position }, to = this._landingAt(this.captured.x);
      this.pendingDive = { from, to }; this.heartTarget = { ...from };
      this._telegraph('dive', beat, 2, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, w: 112, h: 220, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y });
    } else if (this.pattern === 'orbit') {
      const direction = this.heartBody.position.x < this.shellX ? 1 : -1;
      this.orbitDirection = direction;
      const left = this.phase === 3 ? 590 : 660, right = this.phase === 3 ? 1210 : 1140;
      const from = { x: direction > 0 ? left : right, y: this.combatFloorY - 135 };
      const outbound = { x: direction > 0 ? right : left, y: from.y };
      this.pendingOrbit = { outbound, return: this._landingAt(clamp(this.captured.x, 800, 1000)) };
      this.heartTarget = from;
      this.attackSequence = { index: 1, count: 2, phase: 'windup', startBeat: beat, endBeat: beat + 2 };
      this._telegraph('orbit', beat, 2, { x: this.shellX, y: from.y, w: right - left + this.w, h: this.h, direction, fromX: from.x, fromY: from.y, toX: outbound.x, toY: outbound.y, index: 1, count: 2 });
    } else if (this.pattern === 'debris') {
      this._prepareDebris(beat);
    }
  }
  _onBeat(beat) {
    if (this.inputLocked || this.defeated || this.stage === 'finisher') return;
    if (this.phase === 3 && this.hp <= 2 && beat >= this.lastOverloadBeat + 2) {
      this.lastOverloadBeat = beat;
      this._emit('bossOverload', { action: 'pulse', x: this.x, y: this.y, strength: .7, material: 'metal', phase: 3, beat });
    }
    if (beat >= this.nextPatternBeat) {
      // Every earned opening owns its complete window, including the short
      // recovery route. A new warning cannot close it halfway through a swing.
      if (this.core.open && this.musicTime < this.exposureUntil) { this.nextPatternBeat = beat + 1; return; }
      this._startPattern(beat);
    }
    if (this.patternInterrupted) return;
    const local = beat - this.patternBeat;
    if (this.burstBeats.includes(beat)) { this.attackState = 'active'; this._fireBurst(); }
    if (this.pattern === 'sweep' && local === 2) {
      const piston = this.pistons[this.sweepDirection > 0 ? 0 : 1]; this.M.Body.setStatic(piston.body, false); piston.body.isSensor = false;
      piston.state = 'sweeping'; piston.sweepFrom = this.sweepDirection > 0 ? 150 : 1650; piston.sweepTo = this.sweepDirection > 0 ? 1650 : 150;
      piston.sweepStart = this.musicTime; piston.sweepEnd = this.timeAtBeat(beat + 2);
      this.M.Body.setPosition(piston.body, { x: piston.sweepFrom, y: this.baseFloorY - 45 }); this.attackState = 'active';
    }
    if (this.heartBody && local === 2 && this.pattern === 'dive') {
      const to = this.pendingDive.to;
      this.attackState = 'active'; this.heartMotion = { from: { ...this.heartBody.position }, to, start: this.musicTime, end: this.timeAtBeat(beat + 1) };
      this._emit('bossMotion', { action: 'dive', x: this.x, y: this.y, toX: to.x, toY: to.y, strength: 1.3, material: 'metal', phase: this.phase });
    }
    if (this.pattern === 'orbit') {
      if (local === 2) this._beginOrbitPass(1, beat);
      if (local === 3) this._turnOrbit(beat);
      if (local === 4) this._beginOrbitPass(2, beat);
      if (local === 5) this._landRecovery(this.pendingOrbit.return, this.nextPatternBeat);
    }
    if (local === 3 && this.pattern === 'dive') this._landRecovery(this.pendingDive.to, this.nextPatternBeat);
    else if (['volley', 'barrage', 'storm'].includes(this.pattern)) {
      if (beat === this.burstBeats.at(-1) + 1) this._recover(this.nextPatternBeat);
    } else if (local === 3 && !['sweep', 'vent', 'orbit'].includes(this.pattern)) this._recover(this.nextPatternBeat);
    if (local === 4 && this.pattern === 'vent') this._recover(this.nextPatternBeat);
  }
  _fireBurst() {
    const source = this.heartBody ? this.heartBody.position : { x: this.shellX, y: 365 };
    const dx = this.captured.x - source.x, dy = this.captured.y - source.y, angle = Math.atan2(dy, dx);
    const relayShot = this.stage === 'heart' && this.counterweight?.latched && !this.relay.charged;
    const spread = relayShot || this.pattern === 'volley' ? [0] : (this.musicEnergy > .65 || this.pattern === 'storm' ? [-.32, -.16, 0, .16, .32] : [-.22, 0, .22]);
    for (const offset of spread) this.world.combat.spawnProjectile({ ownerId: relayShot ? this.relay.id : this.core.id, x: source.x, y: source.y, vx: Math.cos(angle + offset) * 320, vy: Math.sin(angle + offset) * 320, r: relayShot || this.pattern === 'volley' ? 11 : 8, kind: 'cog', reflectable: true, damage: 1, reflectedDamage: 2, ttl: 5 });
    this._emit('bossVolley', { x: source.x, y: source.y, count: spread.length, pattern: this.pattern, strength: spread.length > 3 ? 1.25 : .8, material: 'metal', phase: this.phase });
  }
  _prepareDebris(beat) {
    const massive = this.hp <= 2, floorY = this.combatFloorY;
    const columns = massive ? [{ x: this.shellX, w: 240, h: 92 }] : [-288, 0, 288].map(dx => ({ x: this.shellX + dx, w: 76, h: 76 }));
    const safeXs = massive ? [this.shellX - 240, this.shellX + 240] : [this.shellX - 144, this.shellX + 144];
    this.safeLanes = safeXs.map(x => ({ x, y: floorY - 38, w: 160, h: 76, untilBeat: beat + 3 }));
    this.debris = columns.map((column, index) => {
      const id = `${this.id}-debris-${beat}-${index}`, y = floorY - column.h / 2 - 430;
      const body = this.M.Bodies.rectangle(column.x, y, column.w, column.h, { friction: 0, frictionAir: 0, restitution: 0, slop: .01 });
      this.M.Body.setMass(body, massive ? 32 : 12); this.M.Body.setInertia(body, Infinity);
      body.plugin.brassbound = { id, kind: 'bossDebris', w: column.w, h: column.h, magnetic: false };
      const item = { id, body, ...column, targetX: column.x, impactY: floorY, impactBeat: beat + 2, impactTime: this.timeAtBeat(beat + 2), dropAt: this.timeAtBeat(beat + 2) - .46, state: 'warning', warningBeat: beat, strength: massive ? 1.8 : 1, impactUntil: 0 };
      this._telegraph('debris', beat, 2, { x: column.x, y: floorY - column.h / 2, w: column.w, h: column.h, impactY: floorY, impactBeat: beat + 2, debrisId: id });
      return item;
    });
    this._emit('bossDebris', { action: 'warning', x: this.shellX, y: floorY, count: columns.length, massive, strength: massive ? 1.4 : .8, material: 'metal', phase: this.phase, impactBeat: beat + 2 });
  }
  _moveDebris(dt) {
    for (const item of this.debris) {
      if (item.state !== 'warning' || this.musicTime < item.dropAt) continue;
      const duration = Math.max(dt, item.impactTime - this.musicTime + dt);
      const acceleration = this.world.engine.gravity.y * this.world.engine.gravity.scale * 1e6;
      const distance = item.impactY - item.h / 2 - item.body.position.y;
      this.M.Body.setVelocity(item.body, { x: 0, y: Math.max(0, (distance - .5 * acceleration * duration * (duration + dt)) / duration / 60) });
      this.M.Composite.add(this.world.world, item.body);
      item.state = 'falling'; this.attackState = 'active';
      this._emit('bossDebris', { action: 'drop', debrisId: item.id, x: item.body.position.x, y: item.body.position.y, w: item.w, h: item.h, strength: item.strength, material: 'metal', phase: this.phase, impactBeat: item.impactBeat });
    }
    this.debris = this.debris.filter(item => item.state !== 'impact' || this.world.time < item.impactUntil);
    this.safeLanes = this.safeLanes.filter(item => this.beatIndex + this.beatPhase < item.untilBeat);
  }
  _debrisImpact(item, playerContact = false) {
    if (item.state !== 'falling') return;
    item.state = 'impact'; item.impactUntil = this.world.time + .32;
    this.M.Composite.remove(this.world.world, item.body);
    this._emit('bossDebris', { action: 'impact', debrisId: item.id, x: item.body.position.x, y: item.body.bounds.max.y, w: item.w, h: item.h, strength: item.strength, material: 'metal', phase: this.phase, playerContact, musicTime: this.musicTime, targetTime: item.impactTime, impactBeat: item.impactBeat });
  }
  _updateDestruction() {
    const thresholds = [.18, .36, .52];
    while (this.destructionPulse < thresholds.length && this.transitionProgress >= thresholds[this.destructionPulse]) {
      this.destructionPulse++;
      this._emit('bossOverload', { action: 'pulse', x: this.x, y: this.y, index: this.destructionPulse, strength: 1 + this.destructionPulse * .2, material: 'metal', phase: 3 });
    }
    if (!this.collapseEmitted && this.transitionProgress >= .62) {
      this.collapseEmitted = true;
      this._emit('bossOverload', { action: 'collapse', x: this.x, y: this.y, strength: 2, material: 'metal', phase: 3 });
    }
  }
  _musicDynamics() {
    const localBeat = this.beatTimes.length ? mod(this.beatIndex, this.beatTimes.length) : this.beatIndex;
    this.beatAccent = clamp(finite(this.definition.beatAccents?.[localBeat], .5));
    const phrase = this.definition.phraseEnergy?.find(item => localBeat >= item.startBeat && localBeat < item.endBeat);
    this.musicEnergy = clamp(finite(phrase?.energy, .4));
  }
  beforeStep(dt, musicTime) {
    this.musicTime = Math.max(0, Number.isFinite(musicTime) ? musicTime : this.world.time);
    const clock = this.clockAt(this.musicTime);
    this.waiting = clock.waiting; this.beatIndex = clock.index; this.beatPhase = clock.phase;
    this.cycleIndex = clock.waiting ? 0 : Math.floor(clock.position / 8); this.cycleBeat = clock.waiting ? 0 : mod(clock.position, 8);
    this._musicDynamics();
    if (this.dialogueRecoveryBeats) {
      this.nextPatternBeat = Math.max(2, clock.index + this.dialogueRecoveryBeats);
      this.lastPosition = clock.position;
      this.dialogueRecoveryBeats = 0;
    }
    const seek = this.lastPosition !== null && (clock.position < this.lastPosition - .1 || clock.position - this.lastPosition > 2);
    if (seek && !this.inputLocked && !this.dialoguePending && !this.defeated) { this._clearAttacks(); this._setOpen(false); this.exposureUntil = 0; this.nextPatternBeat = clock.index + 2; this.attackState = 'waiting'; }
    if (!this.dialoguePending && this.inputLocked) {
      this.transitionProgress = clamp((this.world.time - this.transitionStart) / this.transitionDuration);
      if (this.stage === 'hatching' && this.transitionProgress >= .38) this._fractureArena();
      if (this.stage === 'destroying') this._updateDestruction();
      if (this.stage === 'intro' && this.transitionProgress >= 1) this._beginShell();
      else if (this.stage !== 'intro' && this.transitionProgress >= 1 && this.musicTime >= this.transitionMusicEnd) {
        if (this.stage === 'hatching') this._releaseHeart(clock.index);
        else if (this.stage === 'ascending') this._releaseCrown(clock.index);
        else if (this.stage === 'destroying') this._defeat();
      }
    } else if (!this.dialoguePending && !this.defeated && this.stage !== 'finisher' && this.stage !== 'intro' && !clock.waiting) {
      if (this.lastPosition === null || seek || this.lastPosition < 0) {
        if (clock.index >= this.nextPatternBeat) this._onBeat(clock.index);
      } else for (let beat = Math.floor(this.lastPosition) + 1; beat <= clock.index; beat++) this._onBeat(beat);
    }
    this.lastPosition = clock.position;
    for (const item of this.telegraphs) item.progress = clamp((clock.position - item.startBeat) / (item.endBeat - item.startBeat));
    this.telegraphs = this.telegraphs.filter(item => clock.position < item.endBeat + .05);
    this._moveArena(dt);
    for (const piston of this.pistons) this._movePiston(piston, clock.position, dt);
    this._moveDebris(dt);
    this._updateVents(clock.position, dt);
    if (this.heartBody && this.stage !== 'destroying' && !this.defeated) this._moveHeart(dt);
    else if (this.stage === 'shell' || this.stage === 'intro' || this.stage === 'hatching') {
      this.core.x = this.shellX;
      this.core.y += ((this.core.open ? this.baseFloorY - 60 : this.shellY) - this.core.y) * Math.min(1, dt * 12);
      this.M.Body.setPosition(this.coreBody, { x: this.core.x, y: this.core.y });
    }
    if (this.core.open && this.musicTime >= this.exposureUntil) this._setOpen(false);
    if (this.stage === 'destroying' && this.heartBody) {
      this.M.Body.setVelocity(this.heartBody, { x: Math.sin(this.world.time * 11) * .3, y: this.transitionProgress < .6 ? 1.3 : 3.2 });
      this.x = this.heartBody.position.x; this.y = this.heartBody.position.y; this.core.x = this.x; this.core.y = this.y;
    }
  }
  _movePiston(piston, beat, dt) {
    const M = this.M, body = piston.body;
    if (piston.state === 'warning' || piston.state === 'dropping') piston.warningProgress = clamp((beat - piston.warningBeat) / piston.warningBeats);
    if (piston.state === 'warning' && this.musicTime >= piston.dropAt) {
      M.Body.setStatic(body, false); body.isSensor = false;
      const duration = Math.max(dt, piston.impactTime - this.musicTime + dt);
      const acceleration = this.world.engine.gravity.y * this.world.engine.gravity.scale * 1e6 + 1200;
      const distance = this.arena.floorY - piston.h / 2 - body.position.y;
      M.Body.setVelocity(body, { x: 0, y: clamp((distance - .5 * acceleration * duration * (duration + dt)) / duration / 60, 0, 38) });
      piston.state = 'dropping'; this.attackState = 'active';
    }
    if (piston.state === 'holding' && this.world.time >= piston.holdUntil) { piston.state = 'retracting'; body.isSensor = true; }
    if (piston.state === 'dropping') {
      M.Body.setPosition(body, { x: piston.targetX, y: body.position.y });
      M.Body.setVelocity(body, { x: 0, y: clamp(body.velocity.y, -1, 40) });
      M.Body.applyForce(body, body.position, { x: 0, y: body.mass * .0012 });
    } else if (piston.state === 'sweeping') {
      const remaining = Math.max(dt, piston.sweepEnd - this.musicTime);
      M.Body.setVelocity(body, { x: clamp((piston.sweepTo - body.position.x) / remaining / 60, -25, 25), y: 0 });
      M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * .0015 });
      if (this.musicTime >= piston.sweepEnd) { piston.targetX = body.position.x; piston.state = 'retracting'; body.isSensor = true; this._recover(this.nextPatternBeat); }
    } else if (piston.state === 'retracting') {
      if (body.isStatic) M.Body.setStatic(body, false);
      if (body.position.y <= piston.homeY + 3) this._park(piston);
      else { M.Body.setVelocity(body, { x: 0, y: -22 }); M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * .0015 }); }
    }
  }

  _updateVents(beat, dt) {
    for (const jet of this.steamJets) {
      const local = beat - this.patternBeat;
      jet.warmup = !this.inputLocked && local >= 0 && local < 2;
      jet.active = !this.inputLocked && local >= 2 && local < 3.5;
      jet.pressure = jet.active ? 1 : jet.warmup ? .65 + .35 * clamp(local / 2) : 0;
      jet.phase = jet.active ? (local - 2) / 2 : 0;
      if (!jet.active) continue;
      for (const body of [this.world.player, ...this.world.props]) {
        if (body.isStatic || Math.abs(body.position.x - jet.x) > jet.w / 2 + 12 || body.position.y < jet.y - jet.h / 2 || body.position.y > jet.floorY) continue;
        this.M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * jet.strength / 1e6 });
        if (body === this.world.player) this.world.combat.damagePlayer({ x: jet.x, y: jet.y, source: 'steam', knockback: { x: (body.position.x < jet.x ? -1 : 1) * 5, y: -7.5 } });
      }
    }
  }

  _moveHeart(dt) {
    const body = this.heartBody, M = this.M;
    M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * .0015 });
    if (this.heartMotion) {
      const motion = this.heartMotion, remain = Math.max(dt, motion.end - this.musicTime);
      M.Body.setVelocity(body, { x: clamp((motion.to.x - body.position.x) / remain / 60, -24, 24), y: clamp((motion.to.y - body.position.y) / remain / 60, -16, 16) });
      if (this.musicTime >= motion.end) { this.heartMotion = null; if (this.attackState !== 'recover') this.heartTarget = { ...motion.to }; M.Body.setVelocity(body, { x: 0, y: 0 }); }
    } else {
      const target = this.heartTarget;
      const desired = { x: clamp((target.x - body.position.x) * 3.5 / 60, -7, 7), y: clamp((target.y - body.position.y) * 3.5 / 60, -7, 7) };
      M.Body.applyForce(body, body.position, { x: (desired.x - body.velocity.x) * body.mass * .0016, y: (desired.y - body.velocity.y) * body.mass * .0016 });
    }
    this.x = body.position.x; this.y = body.position.y;
    this.core.x = this.x; this.core.y = this.y + 8;
    this.bodyAngle = this.landing?.active ? 0 : this.attackState === 'active' && this.pattern === 'dive' ? clamp(body.velocity.x / 35, -.25, .25) : Math.sin(this.world.time * 2.4) * .035;
    M.Body.setAngle(body, this.bodyAngle);
  }

  _impact(piston) {
    if (piston.impactEmitted) return;
    piston.impactEmitted = true;
    const contactY = Math.max(...piston.body.vertices.map(vertex => vertex.y));
    this._emit('bossImpact', { x: piston.targetX, y: this.baseFloorY, contactY, pistonId: piston.id, phase: this.phase, musicTime: this.musicTime, targetTime: piston.impactTime, beatIndex: piston.impactBeat });
    let brokeLock = false;
    if (this.stage === 'shell') for (const lock of this.feedLocks) {
      const overlap = Math.min(piston.body.bounds.max.x, lock.body.bounds.max.x) - Math.max(piston.body.bounds.min.x, lock.body.bounds.min.x);
      if (lock.charged || overlap < 62 || contactY < this.baseFloorY - .6) continue;
      lock.charged = true; lock.progress = 1; brokeLock = true;
      this._emit('bossMechanism', { mechanismId: lock.id, kind: lock.kind, action: 'broken', x: lock.x, y: this.baseFloorY, phase: this.phase });
    }
    if (brokeLock) {
      const contact = { ...piston.body.position };
      this._expose(4); this._interruptForPunish();
      // Cancel the attack without snapping the head from its impact point
      // back to the ceiling. Its real, now harmless body retracts normally.
      this.M.Body.setStatic(piston.body, false); piston.body.isSensor = true;
      this.M.Body.setPosition(piston.body, contact); this.M.Body.setVelocity(piston.body, { x: 0, y: -22 });
      piston.state = 'retracting';
      return;
    }
    for (const direction of [-1, 1]) this.world.combat.spawnProjectile({ ownerId: this.core.id, x: piston.targetX + direction * 70, y: this.baseFloorY - 15, w: 46, h: 28, r: 14, vx: direction * 350, vy: 0, kind: 'shockwave', reflectable: false, damage: 1, ttl: 2.5 });
  }
  hitPlayer(x, source) { return this.world.combat.damagePlayer({ x, source }); }
  afterStep(dt, reelInput) {
    // The conductor already exists while the shell splits. Keep its physical
    // suspension working before combat unlocks; otherwise it falls below the
    // room, freezes there during dialogue, then snaps back on the next frame.
    if (this.stage === 'hatching') this._updateMechanisms(dt, 0);
    if (this.inputLocked || this.defeated || this.stage === 'finisher') return;
    this._updateMechanisms(dt, reelInput);
    const playerShape = this.world.player.parts.find(part => part !== this.world.player && !part.isSensor) || this.world.player;
    for (const piston of this.pistons) {
      if (!['dropping', 'holding', 'sweeping'].includes(piston.state)) continue;
      if (this.M.Query.collides(piston.body, [playerShape]).length) {
        this.hitPlayer(piston.body.position.x, piston.id); piston.state = 'retracting'; piston.body.isSensor = true; this.M.Body.setVelocity(piston.body, { x: 0, y: 0 });
      } else if (piston.state === 'dropping' && Math.max(...piston.body.vertices.map(vertex => vertex.y)) >= this.baseFloorY - .5) {
        this._impact(piston);
        if (!this.patternInterrupted) { piston.state = 'holding'; piston.holdUntil = this.world.time + .15; }
      }
    }
    for (const item of this.debris) {
      if (item.state !== 'falling') continue;
      // A solid body can already be separated by Matter's contact solver.
      // Its active material pair still records the actual crushing contact.
      const touchesPlayer = this.M.Query.collides(item.body, [playerShape]).length || this.world.engine.pairs.list.some(pair => pair.isActive && ((pair.bodyA === item.body && pair.bodyB.parent === this.world.player) || (pair.bodyB === item.body && pair.bodyA.parent === this.world.player)));
      if (touchesPlayer) {
        this.hitPlayer(item.body.position.x, item.id); this._debrisImpact(item, true);
      } else if (item.body.bounds.max.y >= item.impactY - .5) this._debrisImpact(item);
    }
    if (this.heartBody) {
      this.x = this.heartBody.position.x; this.y = this.heartBody.position.y; this.core.x = this.x; this.core.y = this.y + 8;
      if (this.attackState === 'active' && ['dive', 'orbit'].includes(this.pattern) && this.M.Query.collides(this.heartBody, [playerShape]).length) this.hitPlayer(this.x, this.core.id);
      if (this.landing?.active && !this.landing.emitted && Math.hypot(this.x - this.landing.x, this.y - this.landing.y) < 12) {
        this.landing.emitted = true;
        this._emit('bossMotion', { action: 'land', x: this.x, y: this.y, floorY: this.landing.floorY, strength: this.pattern === 'orbit' ? 1.3 : 1, material: 'metal', phase: this.phase });
      }
    }
    // Deliberately no rope-to-health conversion. Only the actual conductor
    // travel above can use reel input, and it opens a circuit rather than HP.
    this.core.pullProgress = 0;
  }
  _receiveHit(damage, hit = {}) {
    if (!['melee', 'reflected'].includes(hit.kind) || !['shell', 'heart', 'crown'].includes(this.stage) || this.defeated || this.inputLocked || this.dialoguePending || this.world.time < this.damageUntil) return false;
    if (hit.kind === 'reflected' && hit.attackId && this.acceptedReflections.has(hit.attackId)) return false;
    const freshReturn = hit.kind === 'reflected' && hit.sourceId === this.core.id && ['volley', 'barrage', 'storm'].includes(this.pattern) && !this.patternInterrupted && this.reflectionPattern !== this.patternBeat && (this.exposurePattern !== this.patternBeat || this.damageThisPattern === 0);
    if (freshReturn) {
      this.reflectionPattern = this.patternBeat;
      this._expose(4, { reason: 'reflection' }); this._interruptForPunish();
    }
    if (!this.core.open) return false;
    const budget = this.exposureBudget;
    const amount = Math.min(Math.max(1, damage), budget - this.damageThisPattern, this.hp);
    if (amount <= 0) return false;
    if (hit.kind === 'reflected' && hit.attackId) this.acceptedReflections.add(hit.attackId);
    this.damageThisPattern += amount; this.hp -= amount; this.damageUntil = this.world.time + .42; this.hurtFlash = this.world.time + .18;
    if (this.phase === 1) this.shellHp = this.hp; else if (this.phase === 2) this.heartHp = this.hp; else this.crownHp = this.hp;
    this._emit('bossHit', { x: this.core.x, y: this.core.y, damage: amount, hp: this.hp, maxHp: this.maxHp, phase: this.phase, stage: this.stage, method: hit.kind, strength: finite(hit.power, amount), material: 'metal' });
    if (this.phase === 3 && this.hp > 0 && this.hp <= 2 && !this.overloadAnnounced) {
      this.overloadAnnounced = true;
      this._emit('bossOverload', { action: 'charged', x: this.x, y: this.y, strength: 1.2, material: 'metal', phase: 3 });
    }
    if (!this.hp) {
      if (this.stage === 'shell') this._hatch();
      else if (this.stage === 'heart') this._ascend();
      else this._finishReady();
    } else if (this.damageThisPattern >= budget) this._setOpen(false);
    return true;
  }
  _beginShell() {
    if (this.stage !== 'intro') return;
    this.stage = 'shell'; this.attackState = 'waiting'; this.transitionProgress = 1;
    this.nextPatternBeat = Math.max(2, this.beatIndex + 2); this.firstWarningBeat = this.nextPatternBeat;
    this._emit('bossPhase', { phase: 1, stage: this.stage, x: this.x, y: this.y, hp: this.hp, maxHp: this.maxHp, name: this.name, subtitle: this.subtitle });
  }
  _transition(stage, minimumSeconds, beats) {
    this.stage = stage; this.attackState = 'transition'; this._setOpen(false); this._clearAttacks(); this.world.releaseGrapple();
    this.world.combat.attack = null; this.world.combat.dashRemaining = 0;
    this.M.Body.setVelocity(this.world.player, { x: 0, y: Math.min(0, this.world.player.velocity.y) });
    this.transitionStart = this.world.time; this.transitionDuration = minimumSeconds; this.transitionProgress = 0;
    const next = Math.ceil(Math.max(0, this.beatIndex + this.beatPhase));
    this.transitionMusicEnd = Math.max(this.musicTime + minimumSeconds, this.timeAtBeat(next + beats));
    this.transitionDuration = this.transitionMusicEnd - this.musicTime;
    this.exposureUntil = 0; this.damageThisPattern = 0;
    this.exposurePattern = null; this.reflectionPattern = null;
  }
  _hatch() {
    this._transition('hatching', 2.4, 4);
    this.hatchStart = this.musicTime; this.hatchEnd = this.transitionMusicEnd; this.hatchWorldStart = this.world.time;
    this._emit('bossHatch', { x: this.shellX, y: this.shellY, duration: this.hatchEnd - this.musicTime, nextName: '초침', nextSubtitle: 'THE SECOND HAND' });
  }
  _releaseHeart(beat, { cinematic = true } = {}) {
    this.stage = 'heart'; this.phase = 2; this.hp = this.heartHp; this.maxHp = this.heartMaxHp; this.w = 112; this.h = 220;
    this.exposureBudget = 3; this.exposureReason = 'mechanism';
    this.transitionProgress = 1; this.patternIndex = -1; this.pattern = 'barrage'; this.nextPatternBeat = beat + 3; this.attackState = 'waiting';
    this.M.Composite.remove(this.world.world, this.coreBody);
    this.heartBody = this.M.Bodies.rectangle(this.shellX, this.shellY, this.w, this.h, { chamfer: { radius: 28 }, isSensor: true, frictionAir: .008 });
    this.M.Body.setMass(this.heartBody, 18); this.M.Body.setInertia(this.heartBody, Infinity); this.M.Composite.add(this.world.world, this.heartBody); this.coreBody = this.heartBody;
    this.world.combat.addTarget({ id: this.core.id, body: this.heartBody, onHit: (damage, hit) => this._receiveHit(damage, hit) });
    this.heartTarget = { x: this.shellX, y: 300 }; this._fractureArena();
    // Finish any moving debris before returning control. The surviving deck
    // has already risen during hatching; do not replay its ascent now.
    for (const slab of this.fractureSlabs) { this._removeMaterial(slab.body); this.arenaBlocks.splice(this.arenaBlocks.indexOf(slab), 1); }
    this.fractureSlabs = [];
    this.arenaStarted = this.world.time;
    if (this.centralDeck) this._moveBlock(this.centralDeck, this.combatFloorY + this.centralDeck.h / 2, 1 / 120);
    this.world.combat.grantInvulnerability(1.2);
    this._emit('bossPhase', { phase: 2, stage: this.stage, x: this.shellX, y: this.shellY, hp: this.hp, maxHp: this.maxHp, name: this.name, subtitle: this.subtitle });
    if (cinematic) this._queuePhaseDialogue('bossPhase2');
  }
  _ascend() {
    this._transition('ascending', 2.8, 4); this._raiseArena();
    this.heartTarget = { x: this.shellX, y: this.combatFloorY - 130 };
    this._emit('bossArena', { phase: 3, mode: 'ascending', x: this.shellX, y: this.combatFloorY, duration: this.transitionDuration });
  }
  _releaseCrown(beat, { cinematic = true } = {}) {
    this.stage = 'crown'; this.phase = 3; this.hp = this.crownHp; this.maxHp = this.crownMaxHp;
    this.exposureBudget = 2; this.exposureReason = 'mechanism';
    this.patternIndex = -1; this.pattern = 'debris'; this.attackState = 'waiting'; this.nextPatternBeat = beat + 3; this.transitionProgress = 1;
    this._emit('bossPhase', { phase: 3, stage: this.stage, x: this.x, y: this.y, hp: this.hp, maxHp: this.maxHp, name: this.name, subtitle: this.subtitle });
    if (cinematic) this._queuePhaseDialogue('bossPhase3');
  }
  resumePhase(phase) {
    if (phase < 2) return;
    this._clearAttacks();
    this.shellHp = 0;
    this._releaseHeart(0, { cinematic: false });
    if (phase >= 3) {
      this.heartHp = 0;
      this._raiseArena();
      this._releaseCrown(0, { cinematic: false });
      if (this.centralDeck) this._moveBlock(this.centralDeck, this.combatFloorY + this.centralDeck.h / 2, 1 / 120);
      if (this.catchFloor) this._moveBlock(this.catchFloor, this.baseFloorY + this.catchFloor.h / 2, 1 / 120);
    }
    const spawn = phase >= 3 ? { x: this.shellX, y: this.combatFloorY - 30 } : { x: 250, y: this.baseFloorY - 30 };
    this.M.Body.setPosition(this.world.player, spawn);
    this.M.Body.setVelocity(this.world.player, { x: 0, y: 0 });
    this.x = this.shellX; this.y = this.combatFloorY - 170;
    this.M.Body.setPosition(this.heartBody, { x: this.x, y: this.y });
    this.M.Body.setVelocity(this.heartBody, { x: 0, y: 0 });
    this.heartTarget = { x: this.x, y: this.y };
    this.core.x = this.x; this.core.y = this.y;
    this.transitionProgress = 1; this.lastPosition = null; this.nextPatternBeat = 4;
    this.world.combat.grantInvulnerability(1.4);
    this._emit('bossResume', { phase: this.phase, name: this.name });
  }
  _finishReady() {
    this.stage = 'finisher'; this.attackState = 'disabled'; this._setOpen(false); this._clearAttacks(); this.world.releaseGrapple();
    this.heartTarget = { x: this.shellX, y: this.combatFloorY - 130 }; this.breaker.active = true;
    this._emit('bossFinish', { action: 'ready', x: this.breaker.x, y: this.breaker.y, phase: 3 });
    this._emit('bossOverload', { action: 'ready', x: this.x, y: this.y, strength: 1.3, material: 'metal', phase: 3 });
  }
  interactNear() {
    if (this.stage === 'intro') {
      if (this.dialoguePending || this.world.cinematic) return false;
      this._beginShell(); return true;
    }
    if (['hatching', 'ascending'].includes(this.stage) && this.transitionProgress >= .15) {
      this.transitionProgress = 1;
      if (this.stage === 'hatching') this._releaseHeart(this.beatIndex);
      else { this._moveArena(1 / 120); this._releaseCrown(this.beatIndex); }
      return true;
    }
    if (this.stage !== 'finisher' || Math.hypot(this.world.player.position.x - this.breaker.x, this.world.player.position.y - this.breaker.y) > 105) return false;
    this.breaker.charged = true; this.breaker.active = false; this._transition('destroying', 3.2, 5);
    this.destructionPulse = 0; this.collapseEmitted = false;
    this.world.combat.removeTarget(this.core.id);
    this._emit('bossOverload', { action: 'discharge', x: this.x, y: this.y, strength: 1.5, material: 'metal', phase: 3 });
    this._emit('bossFinish', { action: 'triggered', x: this.breaker.x, y: this.breaker.y, duration: 3.2, phase: 3 }); return true;
  }
  _defeat() {
    this.defeated = true; this.stage = 'defeated'; this.attackState = 'defeated'; this._setOpen(false); this._clearAttacks();
    this.world.combat.removeTarget(this.core.id); this._restoreExitFloor();
    if (this.heartBody) { this.M.Body.setStatic(this.heartBody, true); this.M.Body.setVelocity(this.heartBody, { x: 0, y: 0 }); }
    this._emit('bossDefeated', { x: this.x, y: this.y, stage: 'crown', phases: 3 });
  }
  anchorBody(id) { return this.counterweight?.active && !this.counterweight.latched && id === this.counterweight.id ? this.counterweight.body : null; }
  anchors() {
    const item = this.counterweight;
    return this.stage === 'heart' && item?.active && !item.latched ? [{ id: item.id, x: item.body.position.x, y: item.body.position.y, r: 28, aimRadius: 54, kind: 'bossMechanism', priority: 100 }] : [];
  }
  getState() {
    const invulnerableFor = Math.max(0, this.world.combat.invulnerableUntil - this.world.time);
    const labels = { intro: '봉인의 문턱', shell: '유압 봉인', hatching: '외피 붕괴', heart: '끊어진 중계회로', ascending: '상부 회랑 상승', crown: '최종명령', finisher: '마지막 차단기', destroying: '명령망 붕괴', defeated: '다시 흐르는 시간' };
    const objective = this.stage === 'intro' ? '중앙기관' : this.core.open ? '장갑 개방' : this.stage === 'shell' ? `공급잠금 ${this.feedLocks.filter(lock => lock.charged).length}/2` : this.stage === 'hatching' ? '외피 붕괴' : this.stage === 'heart' ? this.relay?.charged ? '중계 충전' : '초침' : this.stage === 'ascending' ? '회랑 상승' : this.stage === 'crown' ? '최종명령' : this.stage === 'finisher' ? 'F · 차단기' : this.stage === 'destroying' ? '전원 차단' : '';
    const transitionSkip = ['hatching', 'ascending'].includes(this.stage) && this.transitionProgress >= .15;
    const interaction = this.stage === 'intro' && !this.dialoguePending || transitionSkip ? { id: `${this.id}-intro`, x: this.world.player.position.x, y: this.world.player.position.y, label: transitionSkip ? '전환 건너뛰기' : '소개 건너뛰기', inRange: true } : this.stage === 'finisher' ? { id: this.breaker.id, x: this.breaker.x, y: this.breaker.y, label: '최종명령 차단', inRange: Math.hypot(this.world.player.position.x - this.breaker.x, this.world.player.position.y - this.breaker.y) <= 105 } : null;
    const material = item => ({ id: item.id, x: item.body.position.x, y: item.body.position.y, w: item.w, h: item.h, kind: 'bossArena', role: item.role, active: item.active, angle: item.body.angle, velocity: { ...item.velocity }, progress: item.progress || 0 });
    const mechanisms = [...this.feedLocks, ...(this.counterweight ? [this.counterweight] : []), ...(this.relay ? [this.relay] : []), ...this.conductors, this.breaker].map(item => ({ id: item.id, kind: item.kind, x: item.body?.position.x ?? item.x, y: item.body?.position.y ?? item.y, w: item.w, h: item.h, active: !!item.active, charged: !!item.charged, latched: !!item.latched, progress: finite(item.progress), required: !!item.required, interactable: item.kind === 'breaker' && this.stage === 'finisher', homeY: item.homeY, latchY: item.latchY, hint: item.kind === 'feedLock' ? item.charged ? '공급 차단' : '공급잠금' : item.kind === 'counterweight' ? item.latched ? '도체 고정' : '도체' : item.kind === 'relay' ? item.charged ? '충전' : '중계기' : item.kind === 'conductor' ? item.required ? '접지' : '대기' : 'F · 차단기' }));
    return {
      id: this.id, x: this.x, y: this.y, w: this.w, h: this.h, visualW: this.heartBody ? 370 : this.shellW, visualH: this.heartBody ? 280 : this.shellH,
      shellX: this.shellX, shellY: this.shellY, shellW: this.shellW, shellH: this.shellH, bodyAngle: this.bodyAngle,
      name: this.name, subtitle: this.subtitle, stage: this.stage, phase: this.phase, phaseLabel: this.phase === 1 ? '유압 봉인' : this.phase === 2 ? '중계회로' : '최종명령', stageName: labels[this.stage], objective,
      hp: this.hp, maxHp: this.maxHp, shellHp: this.shellHp, shellMaxHp: this.shellMaxHp, heartHp: this.heartHp, heartMaxHp: this.heartMaxHp, crownHp: this.crownHp, crownMaxHp: this.crownMaxHp,
      playerHp: this.world.combat.hp, playerMaxHp: this.world.combat.maxHp, invulnerable: invulnerableFor > 0 || this.inputLocked, invulnerableFor,
      defeated: this.defeated, waiting: this.waiting, inputLocked: this.inputLocked, transitionProgress: this.transitionProgress, transitionDuration: this.transitionDuration, interaction,
      transition: { kind: this.inputLocked ? this.stage : null, progress: this.transitionProgress, fracture: this.stage === 'hatching' ? clamp((this.transitionProgress - .38) / .5) : this.fractureStarted ? 1 : 0, shellSplit: this.stage === 'hatching' ? clamp((this.transitionProgress - .12) / .6) : this.phase > 1 ? 1 : 0, reveal: this.stage === 'hatching' ? clamp((this.transitionProgress - .6) / .36) : this.phase > 1 ? 1 : 0 },
      musicTime: this.musicTime, beatIndex: this.beatIndex, beatPhase: this.beatPhase, cycleIndex: this.cycleIndex, cycleBeat: this.cycleBeat, beatAccent: this.beatAccent, musicEnergy: this.musicEnergy,
      pattern: this.pattern, attackName: PATTERNS[this.pattern]?.name || '', attackState: this.attackState, hint: this.inputLocked || this.stage === 'finisher' ? objective : this.core.open ? '장갑 개방' : PATTERNS[this.pattern]?.hint || objective,
      core: { ...this.core }, vulnerability: { open: this.core.open, remaining: this.core.open ? Math.max(0, this.exposureUntil - this.musicTime) : 0, reason: this.core.open ? this.exposureReason : 'shielded', budget: this.exposureBudget, remainingHits: this.core.open ? Math.max(0, this.exposureBudget - this.damageThisPattern) : 0 }, shielded: !this.core.open,
      contactDanger: this.attackState === 'active' && ['dive', 'orbit'].includes(this.pattern), mechanisms,
      arena: { mode: this.arenaMode, phase: this.phase, baseFloorY: this.baseFloorY, combatFloorY: this.combatFloorY, blocks: this.arenaBlocks.map(material), lifts: this.arenaLifts.map(material), gaps: this.arenaMode === 'fractured' ? [{ x: 620, y: this.baseFloorY, w: 240 }, { x: 1180, y: this.baseFloorY, w: 240 }] : [], transitionProgress: this.transitionProgress },
      camera: { x: this.shellX, y: this.arenaMode === 'rooftop' ? 330 : 420, zoom: this.inputLocked ? .92 : 1, blend: this.inputLocked ? .75 : .12 },
      hurtFlash: clamp((this.hurtFlash - this.world.time) / .18), telegraphs: this.telegraphs.map(item => ({ ...item })),
      attackSequence: this.attackSequence ? { index: this.attackSequence.index, count: this.attackSequence.count, phase: this.attackSequence.phase, progress: clamp((this.beatIndex + this.beatPhase - this.attackSequence.startBeat) / (this.attackSequence.endBeat - this.attackSequence.startBeat)) } : null,
      landing: this.landing ? { x: this.landing.x, y: this.landing.y, floorY: this.landing.floorY, active: this.landing.active } : null,
      debris: this.debris.map(item => ({ id: item.id, x: item.body.position.x, y: item.body.position.y, w: item.w, h: item.h, angle: item.body.angle, state: item.state, targetX: item.targetX, impactY: item.impactY, impactBeat: item.impactBeat, progress: item.state === 'impact' ? clamp(1 - (item.impactUntil - this.world.time) / .32) : clamp((this.musicTime - this.timeAtBeat(item.warningBeat)) / (item.impactTime - this.timeAtBeat(item.warningBeat))), danger: item.state === 'falling' })),
      safeLanes: this.safeLanes.map(item => ({ ...item })),
      overload: { active: this.phase === 3 && this.hp <= 2, stage: this.stage === 'defeated' || this.stage === 'destroying' && this.transitionProgress >= .62 ? 'collapse' : this.stage === 'destroying' ? 'discharge' : this.stage === 'finisher' ? 'ready' : 'charged', progress: this.stage === 'destroying' ? this.transitionProgress : this.stage === 'finisher' || this.defeated ? 1 : clamp((2 - this.hp) / 2) },
      pistons: this.pistons.map(({ body, ...piston }) => ({ ...piston, x: body.position.x, y: body.position.y, angle: body.angle })),
      steamJets: this.steamJets.map(jet => ({ ...jet })), shockwaves: [], nodes: [], nodeOrder: [], nodeProgress: 0, nodeReady: false, nodeFailed: false, pressure: this.core.open ? 0 : 1,
      staggered: this.inputLocked, staggerRemaining: this.inputLocked ? Math.max(0, this.transitionDuration - (this.world.time - this.transitionStart)) : 0,
    };
  }
}
