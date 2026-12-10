// Two different machines share one continuous, audio-authored beat clock.
// Telegraphs commit to a lane; impacts, projectiles and the released heart use
// Matter bodies. All damage passes through the same player combat rules.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const mod = (value, size) => ((value % size) + size) % size;
const PATTERNS = {
  slam: { name: '박자 낙하', hint: '낙하선을 피하고 충격파를 뛰어넘으세요.' },
  sweep: { name: '수평 쓸기', hint: '낮게 훑는 팔을 점프하거나 대시로 피하세요.' },
  volley: { name: '톱니탄 연사', hint: '다가오는 톱니탄을 렌치로 튕겨 돌려보내세요.' },
  vent: { name: '압력 분출', hint: '끓는 배관에서 벗어난 뒤 열린 코어를 노리세요.' },
  dive: { name: '초침의 돌진', hint: '표시된 돌진선을 벗어나 착지 뒤 반격하세요.' },
  barrage: { name: '날개 탄막', hint: '탄 사이로 이동하거나 렌치로 반사하세요.' },
  orbit: { name: '진자 횡단', hint: '날개를 접은 초침을 대시로 통과하세요.' },
};

export class BossEncounter {
  constructor(world, definition) {
    this.world = world; this.M = world.M; this.definition = definition;
    this.id = definition.id || 'clockwork-engine';
    this.shellX = finite(definition.x, 900); this.shellY = finite(definition.y, 350);
    this.shellW = finite(definition.w, 560); this.shellH = finite(definition.h, 540);
    this.x = this.shellX; this.y = this.shellY; this.w = this.shellW; this.h = this.shellH;
    this.shellMaxHp = Math.max(1, finite(definition.shellMaxHp, 6)); this.heartMaxHp = Math.max(1, finite(definition.heartMaxHp, 8));
    this.shellHp = this.shellMaxHp; this.heartHp = this.heartMaxHp;
    this.hp = this.shellHp; this.maxHp = this.shellMaxHp;
    this.stage = 'shell'; this.phase = 1; this.defeated = false;
    this.arena = { left: 100, right: (world.level.width || 1800) - 100, floorY: 620, ...definition.arena };
    this.core = { id: definition.core?.id || 'engine-core', x: this.x, y: this.y, r: 44, open: false, pullProgress: 0 };
    this.coreBody = this.M.Bodies.circle(this.x, this.y, this.core.r, { isStatic: true, isSensor: true });
    this.M.Composite.add(world.world, this.coreBody);
    world.combat.addTarget({ id: this.core.id, body: this.coreBody, onHit: (damage, hit) => this._receiveHit(damage, hit) });
    this.heartBody = null; this.bodyAngle = 0;
    this.pullTime = 0; this.damageUntil = 0; this.damageThisPattern = 0;
    this.transitionProgress = 0; this.hatchStart = 0; this.hatchEnd = 0; this.hatchWorldStart = 0;
    this.bpm = clamp(finite(definition.bpm, 95.45), 30, 240);
    this.offset = Math.max(0, finite(definition.offset, .6086));
    this.musicDuration = Math.max(0, finite(definition.musicDuration));
    this.beatTimes = (definition.beatTimes || []).filter(time => Number.isFinite(time) && time >= 0 && (!this.musicDuration || time < this.musicDuration)).sort((a, b) => a - b).filter((time, i, values) => !i || time > values[i - 1] + .02);
    this.musicTime = 0; this.beatIndex = -1; this.beatPhase = 0; this.cycleIndex = 0; this.cycleBeat = 0;
    this.waiting = true; this.lastPosition = null; this.musicEnergy = .4; this.beatAccent = .5;
    this.firstWarningBeat = 4;
    while (this.firstWarningBeat < 15 && this.timeAtBeat(this.firstWarningBeat) < 3) this.firstWarningBeat++;
    this.nextPatternBeat = this.firstWarningBeat; this.patternIndex = -1; this.pattern = 'slam'; this.patternBeat = this.firstWarningBeat;
    this.attackState = 'waiting'; this.recoverUntil = 0; this.hurtFlash = 0;
    this.telegraphs = []; this.steamJets = []; this.burstBeats = [];
    this.heartMotion = null; this.heartTarget = { x: this.x, y: 330 };
    this.pistonGroup = this.M.Body.nextGroup(true);
    this.pistons = [0, 1].map(index => this._createPiston(index));
  }

  get playerHp() { return this.world.combat.hp; }
  get playerMaxHp() { return this.world.combat.maxHp; }
  get invulnerableUntil() { return this.world.combat.invulnerableUntil; }
  get name() { return this.stage === 'shell' || this.stage === 'hatching' ? '봉인기관' : '초침'; }
  get subtitle() { return this.stage === 'shell' || this.stage === 'hatching' ? 'THE SEALING ENGINE' : 'THE SECOND HAND'; }
  _emit(type, detail = {}) { this.world._emit(type, { id: this.id, ...detail }); }

  _createPiston(index) {
    const x = this.shellX + (index ? 250 : -250), homeY = 95, w = 116, h = 70;
    const body = this.M.Bodies.rectangle(x, homeY, w, h, { friction: 0, frictionStatic: 0, frictionAir: 0, restitution: .035, slop: .01, collisionFilter: { group: this.pistonGroup } });
    this.M.Body.setMass(body, 32); this.M.Body.setInertia(body, Infinity); this.M.Body.setStatic(body, true);
    const id = `${this.id}-piston-${index + 1}`;
    this.world._add(body, { id, kind: 'bossPiston', w, h, magnetic: false });
    return { id, body, x, y: homeY, w, h, homeY, targetX: x, capturedX: x, state: 'idle', warningBeat: -Infinity, warningBeats: 2, warningProgress: 0, impactY: this.arena.floorY, impactBeat: -1, impactTime: 0, dropAt: 0, holdUntil: 0, impactEmitted: false };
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

  _park(piston) {
    this.M.Body.setStatic(piston.body, true);
    this.M.Body.setPosition(piston.body, { x: piston.targetX, y: piston.homeY });
    this.M.Body.setVelocity(piston.body, { x: 0, y: 0 });
    piston.state = 'idle'; piston.warningProgress = 0; piston.impactEmitted = false;
  }
  _clearAttacks() {
    this.telegraphs = []; this.steamJets = []; this.burstBeats = []; this.heartMotion = null;
    for (const piston of this.pistons) this._park(piston);
    this.world.combat.removeOwnerProjectiles(this.core.id);
  }
  _setOpen(open) {
    this.core.open = open && this.damageThisPattern < 2 && !this.defeated && this.stage !== 'hatching';
    if (!this.core.open && this.world.rope?.targetId === this.core.id) this.world.releaseGrapple();
  }
  _recover(untilBeat) {
    this.attackState = 'recover'; this.recoverUntil = this.timeAtBeat(untilBeat);
    this._setOpen(true);
    if (this.stage === 'heart') this.heartTarget = { x: clamp(this.heartBody.position.x, 360, (this.world.level.width || 1800) - 360), y: this.arena.floorY - 125 };
  }
  _telegraph(kind, beat, durationBeats, geometry) {
    const item = { id: `${this.id}-${kind}-${beat}`, kind, startBeat: beat, endBeat: beat + durationBeats, progress: 0, ...geometry };
    this.telegraphs.push(item); return item;
  }
  _startPattern(beat) {
    if (this.stage === 'hatching' || this.defeated) return;
    const choices = this.stage === 'shell' ? ['slam', 'sweep', 'volley', 'vent'] : ['dive', 'barrage', 'orbit'];
    this.patternIndex++; this.pattern = choices[this.patternIndex % choices.length];
    this.patternBeat = beat; this.nextPatternBeat = beat + (this.stage === 'shell' ? 8 : 6);
    this.damageThisPattern = 0; this.pullTime = 0; this.core.pullProgress = 0;
    this.attackState = 'warning'; this._setOpen(false);
    this.telegraphs = []; this.steamJets = []; this.burstBeats = [];
    this.captured = { x: this.world.player.position.x, y: this.world.player.position.y };
    this._emit('bossAttack', { pattern: this.pattern, attackName: PATTERNS[this.pattern].name, phase: this.phase, beat, x: this.x, y: this.y });
    if (this.pattern === 'slam') {
      const piston = this.pistons[this.captured.x > this.shellX ? 1 : 0];
      piston.targetX = clamp(this.captured.x, 70, (this.world.level.width || 1800) - 70); this._park(piston);
      piston.state = 'warning'; piston.warningBeat = beat; piston.warningBeats = 2; piston.impactBeat = beat + 2;
      piston.impactTime = this.timeAtBeat(beat + 2); piston.dropAt = piston.impactTime - .34;
      this._telegraph('slam', beat, 2, { x: piston.targetX, y: this.arena.floorY - 10, w: piston.w, h: 20 });
      this._emit('bossWarning', { x: piston.targetX, y: this.arena.floorY, pistonId: piston.id, warningBeats: 2, phase: this.phase, pattern: this.pattern });
    } else if (this.pattern === 'sweep') {
      this.sweepDirection = this.captured.x < this.shellX ? 1 : -1;
      this._telegraph('sweep', beat, 2, { x: this.shellX, y: this.arena.floorY - 45, w: (this.world.level.width || 1800) - 240, h: 70, direction: this.sweepDirection });
    } else if (this.pattern === 'volley' || this.pattern === 'barrage') {
      this._telegraph('volley', beat, 1, { x: this.x, y: this.y, w: 100, h: 100, toX: this.captured.x, toY: this.captured.y });
      this.burstBeats = this.pattern === 'volley' ? [beat + 1, beat + 2, beat + 3] : [beat + 1, beat + 2];
      if (this.musicEnergy > .65) this.burstBeats.push(beat + (this.pattern === 'volley' ? 4 : 3));
    } else if (this.pattern === 'vent') {
      const xs = [clamp(this.captured.x, 220, (this.world.level.width || 1800) - 220)];
      const mirrored = 2 * this.shellX - xs[0]; if (Math.abs(xs[0] - mirrored) > 220) xs.push(mirrored);
      this.steamJets = xs.map((x, index) => ({ id: `${this.id}-vent-${index}`, x, y: this.arena.floorY - 125, w: 170, h: 250, direction: 'up', strength: 3300, pressure: .65, warmup: true, active: false, phase: 0 }));
      for (const jet of this.steamJets) this._telegraph('vent', beat, 2, { x: jet.x, y: jet.y, w: jet.w, h: jet.h });
    } else if (this.pattern === 'dive') {
      const from = { ...this.heartBody.position };
      const to = { x: clamp(this.captured.x, 220, (this.world.level.width || 1800) - 220), y: this.arena.floorY - 112 };
      this.pendingDive = { from, to };
      this.heartTarget = { ...from };
      this._telegraph('dive', beat, 2, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, w: 112, h: 220, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y });
    } else if (this.pattern === 'orbit') {
      const direction = this.heartBody.position.x < this.shellX ? 1 : -1;
      this.orbitDirection = direction;
      this.heartTarget = { x: direction > 0 ? 260 : (this.world.level.width || 1800) - 260, y: this.arena.floorY - 120 };
      this._telegraph('orbit', beat, 2, { x: this.shellX, y: this.arena.floorY - 120, w: (this.world.level.width || 1800) - 400, h: 220, direction });
    }
  }

  _onBeat(beat) {
    if (this.stage === 'hatching' || this.defeated) return;
    if (beat >= this.nextPatternBeat) this._startPattern(beat);
    const local = beat - this.patternBeat;
    if (this.burstBeats.includes(beat)) { this.attackState = 'active'; this._fireBurst(); }
    if (this.pattern === 'sweep' && local === 2) {
      const piston = this.pistons[this.sweepDirection > 0 ? 0 : 1];
      this.M.Body.setStatic(piston.body, false);
      piston.state = 'sweeping'; piston.sweepFrom = this.sweepDirection > 0 ? 150 : (this.world.level.width || 1800) - 150;
      piston.sweepTo = this.sweepDirection > 0 ? (this.world.level.width || 1800) - 150 : 150;
      piston.sweepStart = this.musicTime; piston.sweepEnd = this.timeAtBeat(beat + 2.5);
      if (!Number.isFinite(piston.sweepEnd)) piston.sweepEnd = this.musicTime + 1.6;
      this.M.Body.setPosition(piston.body, { x: piston.sweepFrom, y: this.arena.floorY - 45 });
      this.attackState = 'active';
    }
    if (this.stage === 'shell' && local === 4 && this.pattern !== 'sweep') this._recover(this.patternBeat + 8);
    if (this.stage === 'heart') {
      if (this.pattern === 'dive' && local === 2) {
        this.attackState = 'active'; this.heartMotion = { from: { ...this.heartBody.position }, to: this.pendingDive.to, start: this.musicTime, end: this.timeAtBeat(beat + 1) };
      }
      if (this.pattern === 'orbit' && local === 2) {
        this.attackState = 'active'; this.heartMotion = { from: { ...this.heartBody.position }, to: { x: this.orbitDirection > 0 ? (this.world.level.width || 1800) - 260 : 260, y: this.arena.floorY - 120 }, start: this.musicTime, end: this.timeAtBeat(beat + 1) };
      }
      if (local === 3) this._recover(this.patternBeat + 6);
    }
  }

  _fireBurst() {
    const source = this.stage === 'heart' ? this.heartBody.position : { x: this.shellX, y: 365 };
    const dx = this.captured.x - source.x, dy = this.captured.y - source.y, angle = Math.atan2(dy, dx);
    const spread = this.pattern === 'barrage' ? (this.musicEnergy > .65 ? [-.32, -.16, 0, .16, .32] : [-.22, 0, .22]) : [0];
    for (const offset of spread) this.world.combat.spawnProjectile({ ownerId: this.core.id, x: source.x, y: source.y, vx: Math.cos(angle + offset) * 345, vy: Math.sin(angle + offset) * 345, r: this.pattern === 'barrage' ? 8 : 11, kind: 'cog', reflectable: true, damage: 1, reflectedDamage: 2, ttl: 5 });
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
    const seek = this.lastPosition !== null && (clock.position < this.lastPosition - .1 || clock.position - this.lastPosition > 2);
    if (seek && this.stage !== 'hatching') { this._clearAttacks(); this._setOpen(false); this.nextPatternBeat = clock.index + 2; this.attackState = 'waiting'; this.pullTime = 0; }
    if (this.stage === 'hatching') {
      this.transitionProgress = clamp((this.musicTime - this.hatchStart) / Math.max(2.4, this.hatchEnd - this.hatchStart));
      if (this.musicTime >= this.hatchEnd && this.world.time - this.hatchWorldStart >= 2.4) this._releaseHeart(clock.index);
    } else if (!this.defeated && !clock.waiting) {
      if (this.lastPosition === null || seek || this.lastPosition < 0) { if (clock.index === this.firstWarningBeat) this._onBeat(clock.index); }
      else for (let beat = Math.floor(this.lastPosition) + 1; beat <= clock.index; beat++) this._onBeat(beat);
    }
    this.lastPosition = clock.position;
    for (const item of this.telegraphs) item.progress = clamp((clock.position - item.startBeat) / (item.endBeat - item.startBeat));
    this.telegraphs = this.telegraphs.filter(item => clock.position < item.endBeat + .05);
    for (const piston of this.pistons) this._movePiston(piston, clock.position, dt);
    this._updateVents(clock.position, dt);
    if (this.stage === 'heart') this._moveHeart(dt);
    else if (this.stage === 'shell') {
      this.core.x = this.shellX;
      this.core.y += ((this.core.open ? this.arena.floorY - 100 : this.shellY) - this.core.y) * Math.min(1, dt * 12);
      this.M.Body.setPosition(this.coreBody, { x: this.core.x, y: this.core.y });
    }
    if (this.defeated && this.heartBody) { this.M.Body.setVelocity(this.heartBody, { x: 0, y: 0 }); this.M.Body.applyForce(this.heartBody, this.heartBody.position, { x: 0, y: -this.heartBody.mass * .0015 }); }
  }

  _movePiston(piston, beat, dt) {
    const M = this.M, body = piston.body;
    if (piston.state === 'warning' || piston.state === 'dropping') piston.warningProgress = clamp((beat - piston.warningBeat) / piston.warningBeats);
    if (piston.state === 'warning' && this.musicTime >= piston.dropAt) {
      M.Body.setStatic(body, false);
      const duration = Math.max(dt, piston.impactTime - this.musicTime + dt);
      const acceleration = this.world.engine.gravity.y * this.world.engine.gravity.scale * 1e6 + 1200;
      const distance = this.arena.floorY - piston.h / 2 - body.position.y;
      M.Body.setVelocity(body, { x: 0, y: clamp((distance - .5 * acceleration * duration * (duration + dt)) / duration / 60, 0, 38) });
      piston.state = 'dropping'; this.attackState = 'active';
    }
    if (piston.state === 'holding' && this.world.time >= piston.holdUntil) piston.state = 'retracting';
    if (piston.state === 'dropping') {
      M.Body.setPosition(body, { x: piston.targetX, y: body.position.y });
      M.Body.setVelocity(body, { x: 0, y: clamp(body.velocity.y, -1, 40) });
      M.Body.applyForce(body, body.position, { x: 0, y: body.mass * .0012 });
    } else if (piston.state === 'sweeping') {
      const remaining = Math.max(dt, piston.sweepEnd - this.musicTime);
      M.Body.setVelocity(body, { x: clamp((piston.sweepTo - body.position.x) / remaining / 60, -25, 25), y: 0 });
      M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * .0015 });
      if (this.musicTime >= piston.sweepEnd) { piston.targetX = body.position.x; piston.state = 'retracting'; this._recover(this.patternBeat + 8); }
    } else if (piston.state === 'retracting') {
      if (body.isStatic) M.Body.setStatic(body, false);
      if (body.position.y <= piston.homeY + 3) this._park(piston);
      else { M.Body.setVelocity(body, { x: 0, y: -22 }); M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * .0015 }); }
    }
  }

  _updateVents(beat, dt) {
    for (const jet of this.steamJets) {
      const local = beat - this.patternBeat;
      jet.warmup = this.stage === 'shell' && local >= 0 && local < 2;
      jet.active = this.stage === 'shell' && local >= 2 && local < 4;
      jet.pressure = jet.active ? 1 : jet.warmup ? .65 + .35 * clamp(local / 2) : 0;
      jet.phase = jet.active ? (local - 2) / 2 : 0;
      if (!jet.active) continue;
      for (const body of [this.world.player, ...this.world.props]) {
        if (body.isStatic || Math.abs(body.position.x - jet.x) > jet.w / 2 + 12 || body.position.y < jet.y - jet.h / 2 || body.position.y > this.arena.floorY) continue;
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
      if (this.musicTime >= motion.end) { this.heartMotion = null; this.heartTarget = { ...motion.to }; M.Body.setVelocity(body, { x: 0, y: 0 }); }
    } else {
      const target = this.heartTarget;
      const desired = { x: clamp((target.x - body.position.x) * 3.5 / 60, -7, 7), y: clamp((target.y - body.position.y) * 3.5 / 60, -7, 7) };
      M.Body.applyForce(body, body.position, { x: (desired.x - body.velocity.x) * body.mass * .0016, y: (desired.y - body.velocity.y) * body.mass * .0016 });
    }
    this.x = body.position.x; this.y = body.position.y;
    this.core.x = this.x; this.core.y = this.y + 8;
    this.bodyAngle = this.attackState === 'active' && this.pattern === 'dive' ? clamp(body.velocity.x / 35, -.25, .25) : Math.sin(this.world.time * 2.4) * .035;
    M.Body.setAngle(body, this.bodyAngle);
  }

  _impact(piston) {
    if (piston.impactEmitted) return;
    piston.impactEmitted = true;
    this._emit('bossImpact', { x: piston.targetX, y: this.arena.floorY, contactY: Math.max(...piston.body.vertices.map(vertex => vertex.y)), pistonId: piston.id, phase: this.phase, musicTime: this.musicTime, targetTime: piston.impactTime, beatIndex: piston.impactBeat });
    for (const direction of [-1, 1]) this.world.combat.spawnProjectile({ ownerId: this.core.id, x: piston.targetX + direction * 70, y: this.arena.floorY - 15, w: 46, h: 28, r: 14, vx: direction * 365, vy: 0, kind: 'shockwave', reflectable: false, damage: 1, ttl: 2.5 });
  }

  hitPlayer(x, source) { return this.world.combat.damagePlayer({ x, source }); }
  afterStep(dt, reelInput) {
    if (this.stage === 'hatching' || this.defeated) return;
    const playerShape = this.world.player.parts.find(part => part !== this.world.player && !part.isSensor) || this.world.player;
    for (const piston of this.pistons) {
      if (!['dropping', 'holding', 'sweeping'].includes(piston.state)) continue;
      if (this.M.Query.collides(piston.body, [playerShape]).length) {
        this.hitPlayer(piston.body.position.x, piston.id);
        if (piston.state !== 'sweeping') piston.state = 'retracting';
      } else if (piston.state === 'dropping' && Math.max(...piston.body.vertices.map(vertex => vertex.y)) >= this.arena.floorY - .5) {
        this._impact(piston); piston.state = 'holding'; piston.holdUntil = this.world.time + .15;
        this._recover(this.patternBeat + 8);
      }
    }
    if (this.stage === 'heart') {
      this.x = this.heartBody.position.x; this.y = this.heartBody.position.y; this.core.x = this.x; this.core.y = this.y + 8;
      if (this.attackState === 'active' && ['dive', 'orbit'].includes(this.pattern) && this.M.Query.collides(this.heartBody, [playerShape]).length) this.hitPlayer(this.x, this.core.id);
    }
    const pulling = this.core.open && this.world.rope?.targetId === this.core.id && reelInput > 0 && this.world.rope.tension > .02;
    this.pullTime = pulling ? this.pullTime + dt : Math.max(0, this.pullTime - dt * 2.5);
    this.core.pullProgress = clamp(this.pullTime / .34);
    if (this.core.open && this.pullTime >= .34) this._receiveHit(1, { kind: 'grapple', x: this.core.x, y: this.core.y, sourceId: 'player' });
  }

  _receiveHit(damage, hit) {
    if (this.defeated || this.stage === 'hatching' || this.world.time < this.damageUntil || this.damageThisPattern >= 2 || this.attackState === 'waiting') return false;
    if (!this.core.open && hit.kind !== 'reflected') return false;
    const amount = Math.min(Math.max(1, damage), 2 - this.damageThisPattern, this.hp);
    this.damageThisPattern += amount; this.hp -= amount; this.damageUntil = this.world.time + .42;
    this.pullTime = 0; this.core.pullProgress = 0; this.hurtFlash = this.world.time + .18;
    if (this.stage === 'shell') this.shellHp = this.hp; else this.heartHp = this.hp;
    this._emit('bossHit', { x: this.core.x, y: this.core.y, damage: amount, hp: this.hp, maxHp: this.maxHp, phase: this.phase, stage: this.stage, method: hit.kind });
    if (!this.hp) {
      if (this.stage === 'shell') this._hatch(); else this._defeat();
    } else if (this.damageThisPattern >= 2) this._setOpen(false);
    return true;
  }

  _hatch() {
    this.stage = 'hatching'; this.attackState = 'transition'; this._setOpen(false); this._clearAttacks();
    const next = Math.ceil(Math.max(0, this.beatIndex + this.beatPhase));
    this.hatchStart = this.timeAtBeat(next); this.hatchEnd = Math.max(this.hatchStart + 2.4, this.timeAtBeat(next + 4)); this.hatchWorldStart = this.world.time;
    this.transitionProgress = 0;
    this.world.combat.heal(2, 'phase'); this.world.combat.grantInvulnerability(this.hatchEnd - this.musicTime + .45);
    this._emit('bossHatch', { x: this.shellX, y: this.shellY, duration: this.hatchEnd - this.musicTime, nextName: '초침', nextSubtitle: 'THE SECOND HAND' });
  }
  _releaseHeart(beat) {
    this.stage = 'heart'; this.phase = 2; this.hp = this.heartHp; this.maxHp = this.heartMaxHp; this.w = 112; this.h = 220;
    this.transitionProgress = 1; this.patternIndex = -1; this.pattern = 'dive'; this.nextPatternBeat = beat + 1; this.damageThisPattern = 0; this.attackState = 'waiting';
    this.M.Composite.remove(this.world.world, this.coreBody);
    this.heartBody = this.M.Bodies.rectangle(this.shellX, this.shellY, this.w, this.h, { chamfer: { radius: 28 }, isSensor: true, frictionAir: .008 });
    this.M.Body.setMass(this.heartBody, 18); this.M.Body.setInertia(this.heartBody, Infinity); this.M.Composite.add(this.world.world, this.heartBody);
    this.coreBody = this.heartBody;
    this.world.combat.addTarget({ id: this.core.id, body: this.heartBody, onHit: (damage, hit) => this._receiveHit(damage, hit) });
    this.heartTarget = { x: this.shellX, y: 330 };
    this._emit('bossPhase', { phase: 2, stage: 'heart', x: this.shellX, y: this.shellY, hp: this.hp, maxHp: this.maxHp, name: this.name, subtitle: this.subtitle });
  }
  _defeat() {
    this.defeated = true; this.stage = 'defeated'; this.attackState = 'defeated'; this._setOpen(false); this._clearAttacks();
    this.world.combat.removeTarget(this.core.id); this.world.combat.grantInvulnerability(5);
    this._emit('bossDefeated', { x: this.x, y: this.y, stage: 'heart' });
  }
  anchorBody(id) { return id === this.core.id ? this.coreBody : null; }
  anchors() { return this.core.open ? [{ id: this.core.id, x: this.core.x, y: this.core.y, r: this.core.r, aimRadius: 72, kind: 'bossCore', priority: 100 }] : []; }
  getState() {
    const invulnerableFor = Math.max(0, this.world.combat.invulnerableUntil - this.world.time);
    return {
      id: this.id, x: this.x, y: this.y, w: this.w, h: this.h, visualW: this.stage === 'heart' || this.stage === 'defeated' ? 370 : this.shellW, visualH: this.stage === 'heart' || this.stage === 'defeated' ? 280 : this.shellH,
      shellX: this.shellX, shellY: this.shellY, shellW: this.shellW, shellH: this.shellH, bodyAngle: this.bodyAngle,
      name: this.name, subtitle: this.subtitle, stage: this.stage, phase: this.phase, phaseLabel: this.phase === 1 ? '외피' : '초침', hp: this.hp, maxHp: this.maxHp,
      shellHp: this.shellHp, shellMaxHp: this.shellMaxHp, heartHp: this.heartHp, heartMaxHp: this.heartMaxHp,
      playerHp: this.world.combat.hp, playerMaxHp: this.world.combat.maxHp, invulnerable: invulnerableFor > 0, invulnerableFor,
      defeated: this.defeated, waiting: this.waiting, transitionProgress: this.transitionProgress,
      musicTime: this.musicTime, beatIndex: this.beatIndex, beatPhase: this.beatPhase, cycleIndex: this.cycleIndex, cycleBeat: this.cycleBeat, beatAccent: this.beatAccent, musicEnergy: this.musicEnergy,
      pattern: this.pattern, attackName: PATTERNS[this.pattern]?.name || '', attackState: this.attackState,
      hint: this.stage === 'hatching' ? '봉인 안에서 무언가 깨어납니다.' : this.defeated ? '오른쪽 출구로 이동하세요.' : this.stage === 'heart' && this.attackState === 'waiting' ? '초침의 궤적을 살피세요. 돌진 뒤 반격할 수 있습니다.' : this.core.open ? '노출된 코어 · 렌치로 치거나 갈고리로 당기세요.' : PATTERNS[this.pattern]?.hint || '',
      core: { ...this.core }, vulnerability: { open: this.core.open, remaining: Math.max(0, this.recoverUntil - this.musicTime), reason: this.core.open ? 'recovery' : 'armored' },
      hurtFlash: clamp((this.hurtFlash - this.world.time) / .18), telegraphs: this.telegraphs.map(item => ({ ...item })),
      pistons: this.pistons.map(({ body, ...piston }) => ({ ...piston, x: body.position.x, y: body.position.y, angle: body.angle })),
      steamJets: this.steamJets.map(jet => ({ ...jet })), shockwaves: [], nodes: [], nodeOrder: [], nodeProgress: 0, nodeReady: false, nodeFailed: false, pressure: this.core.open ? 0 : 1, staggered: this.stage === 'hatching', staggerRemaining: this.stage === 'hatching' ? Math.max(0, this.hatchEnd - this.musicTime) : 0,
    };
  }
}
