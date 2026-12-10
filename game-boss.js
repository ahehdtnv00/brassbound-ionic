// The engine encounter uses the soundtrack's onset clock for its score and
// Matter bodies for the machinery. No attack follows the player after warning.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const mod = (value, size) => ((value % size) + size) % size;

export class BossEncounter {
  constructor(world, definition) {
    this.world = world;
    this.M = world.M;
    this.definition = definition;
    this.id = definition.id || 'clockwork-engine';
    this.x = finite(definition.x, 900); this.y = finite(definition.y, 350);
    this.w = finite(definition.w, 560); this.h = finite(definition.h, 540);
    this.maxHp = Math.max(1, Math.round(finite(definition.maxHp, 6)));
    this.hp = this.maxHp;
    this.playerMaxHp = Math.max(1, Math.round(finite(definition.playerMaxHp, 3)));
    this.playerHp = this.playerMaxHp;
    this.phase = 1;
    this.defeated = false;
    this.invulnerableUntil = 0;
    this.lastDamageCycle = -1;
    this.pullSeconds = clamp(finite(definition.pullSeconds, .55), .45, .7);
    this.pullTime = 0;
    this.arena = { left: 400, right: 1400, floorY: 620, ...definition.arena };
    this.core = { id: definition.core?.id || 'engine-core', x: finite(definition.core?.x, this.x), y: finite(definition.core?.y, this.y), r: finite(definition.core?.r, 44), open: false, pullProgress: 0 };
    this.nodes = [0, 1].map(index => {
      const node = { id: `${this.id}-node-${index ? 'right' : 'left'}`, x: this.x + (index ? 300 : -300), y: this.arena.floorY + 10, w: 148, h: 20, label: index ? 'Ⅱ' : 'Ⅰ', ...definition.overloadNodes?.[index] };
      node.body = this.M.Bodies.rectangle(node.x, node.y, node.w, node.h, { isStatic: true, friction: .65, slop: .01 });
      world._add(node.body, { id: node.id, kind: 'bossNode', w: node.w, h: node.h, magnetic: false });
      return { ...node, charged: false, hitAt: -Infinity, compressed: 0 };
    });
    this.nodeOrder = []; this.nodeProgress = 0; this.nodeFailedUntil = 0;
    this.nodeReady = false; this.pressure = 1;
    this.staggerUntil = 0; this.staggered = false; this.steamSuppressedCycle = -1;
    this._prepareNodes();
    this.bpm = clamp(finite(definition.bpm, 95.45), 30, 240);
    this.offset = Math.max(0, finite(definition.offset, .6086));
    this.musicDuration = Math.max(0, finite(definition.musicDuration, 0));
    this.beatTimes = (definition.beatTimes || []).filter(time => Number.isFinite(time) && time >= 0 && (!this.musicDuration || time < this.musicDuration)).sort((a, b) => a - b).filter((time, i, values) => !i || time > values[i - 1] + .02);
    this.firstWarningBeat = 4;
    while (this.firstWarningBeat < 15 && this.timeAtBeat(this.firstWarningBeat) < 3) this.firstWarningBeat++;
    this.musicTime = 0; this.beatIndex = -1; this.beatPhase = 0; this.cycleIndex = 0; this.cycleBeat = 0;
    this.waiting = true; this.lastPosition = null; this.lastMusicTime = null;
    this.pistonGroup = this.M.Body.nextGroup(true);
    this.pistons = [0, 1].map(index => this._createPiston(index));
    const middle = (this.arena.left + this.arena.right) / 2;
    this.steamJets = [
      { id: `${this.id}-steam-left`, x: this.arena.left + 150, y: this.arena.floorY - 75, w: 300, h: 150, direction: 'right' },
      { id: `${this.id}-steam-right`, x: this.arena.right - 150, y: this.arena.floorY - 75, w: 300, h: 150, direction: 'left' },
      { id: `${this.id}-steam-up`, x: middle, y: this.arena.floorY - 90, w: 140, h: 180, direction: 'up' },
    ].map(jet => ({ ...jet, active: false, warmup: false, pressure: 0, strength: 0, phase: 0 }));
  }

  _createPiston(index) {
    const x = this.x + (index ? 250 : -250), homeY = 95, w = 116, h = 70;
    const body = this.M.Bodies.rectangle(x, homeY, w, h, { friction: 0, frictionStatic: 0, frictionAir: 0, restitution: .035, slop: .01, collisionFilter: { group: this.pistonGroup } });
    this.M.Body.setMass(body, 32);
    this.M.Body.setInertia(body, Infinity);
    this.M.Body.setStatic(body, true);
    const id = `${this.id}-piston-${index + 1}`;
    this.world._add(body, { id, kind: 'bossPiston', w, h, magnetic: false });
    return { id, body, x, y: homeY, w, h, homeY, targetX: x, capturedX: x, state: 'idle', warningBeat: -Infinity, warningProgress: 0, impactY: this.arena.floorY, impactBeat: -1, impactTime: 0, dropAt: 0, holdUntil: 0, impactEmitted: false };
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
    const times = this.beatTimes, period = 60 / this.bpm;
    if (times.length > 1) {
      if (this.musicDuration) return Math.floor(beat / times.length) * this.musicDuration + times[mod(beat, times.length)];
      if (beat < times.length) return times[Math.max(0, beat)];
      return times.at(-1) + (beat - times.length + 1) * period;
    }
    return this.offset + beat * period;
  }

  _emit(type, detail = {}) { this.world._emit(type, { id: this.id, ...detail }); }

  _prepareNodes() {
    const first = (this.maxHp - this.hp) % this.nodes.length;
    this.nodeOrder = this.phase < 3 ? [this.nodes[first].id] : [this.nodes[first].id, this.nodes[1 - first].id];
    this.nodeProgress = 0; this.nodeFailedUntil = 0;
    for (const node of this.nodes) { node.charged = false; node.compressed = 0; }
    this._refreshNodes();
  }

  _refreshNodes() {
    this.nodeReady = this.nodeProgress >= this.nodeOrder.length;
    this.pressure = 1 - this.nodeProgress / Math.max(1, this.nodeOrder.length);
    for (const node of this.nodes) {
      const index = this.nodeOrder.indexOf(node.id);
      node.required = index >= 0;
      node.order = index + 1;
      node.next = !this.defeated && index >= 0 && index === this.nodeProgress;
    }
  }

  _nodeImpact(piston) {
    if (this.defeated || this.nodeReady) return;
    const bounds = piston.body.bounds;
    const node = this.nodes.find(item => {
      const overlap = Math.min(bounds.max.x, item.x + item.w / 2) - Math.max(bounds.min.x, item.x - item.w / 2);
      return overlap >= piston.w * .55 && this.M.Query.collides(piston.body, [item.body]).length > 0;
    });
    if (!node) return;
    node.hitAt = this.world.time;
    if (node.id === this.nodeOrder[this.nodeProgress]) {
      node.charged = true; node.compressed = 1;
      this.nodeProgress++; this.nodeFailedUntil = 0;
      this._refreshNodes();
      this._emit('bossNodeCharge', { nodeId: node.id, progress: this.nodeProgress, total: this.nodeOrder.length, ready: this.nodeReady, x: node.x, y: this.arena.floorY });
      if (this.nodeReady) {
        this.staggerUntil = this.timeAtBeat(piston.impactBeat + 4);
        this.staggered = true; this.steamSuppressedCycle = this.cycleIndex;
        this.core.open = true; this.core.lockedReason = null;
        for (const head of this.pistons) if (head.state !== 'idle') head.state = 'retracting';
        for (const jet of this.steamJets) { jet.active = false; jet.warmup = false; jet.pressure = 0; }
        this._emit('bossStagger', { x: this.x, y: this.y, duration: Math.max(0, this.staggerUntil - this.musicTime), untilMusicTime: this.staggerUntil });
      }
    } else {
      this.nodeProgress = 0; this.nodeFailedUntil = this.world.time + .75;
      for (const item of this.nodes) { item.charged = false; item.compressed = 0; }
      this._refreshNodes();
      this._emit('bossNodeWrong', { nodeId: node.id, progress: 0, total: this.nodeOrder.length, x: node.x, y: this.arena.floorY });
    }
  }

  _park(piston) {
    this.M.Body.setStatic(piston.body, true);
    this.M.Body.setPosition(piston.body, { x: piston.targetX, y: piston.homeY });
    this.M.Body.setVelocity(piston.body, { x: 0, y: 0 });
    piston.state = 'idle'; piston.warningProgress = 0; piston.impactEmitted = false;
  }

  _warn(piston, beat) {
    const capturedX = this.world.player.position.x;
    piston.capturedX = capturedX;
    // Both edges are attackable. The marked lane still commits only once, so
    // moving away during the full warning is safe while standing still is not.
    piston.targetX = clamp(capturedX, piston.w / 2 + 3, (this.world.level.width || 1800) - piston.w / 2 - 3);
    this._park(piston);
    piston.state = 'warning'; piston.warningBeat = beat; piston.warningProgress = 0;
    piston.impactBeat = beat + 4;
    piston.impactTime = this.timeAtBeat(piston.impactBeat);
    piston.dropAt = piston.impactTime - .4;
    this._emit('bossWarning', { x: piston.targetX, y: this.arena.floorY, pistonId: piston.id, warningBeats: 4, phase: this.phase });
  }

  _onBeat(beat) {
    if (this.staggered) return;
    const local = mod(beat, 16);
    // The first warning follows the title card and time to enter the arena.
    // Later phrases return to the regular, score-aligned 0 / 6 pattern.
    const scheduled = beat < 16 ? beat === this.firstWarningBeat : local === 0 || local === 6 && this.phase >= 2;
    if (!scheduled) return;
    const preferred = this.world.player.position.x <= this.x ? 0 : 1;
    const piston = this.pistons[preferred];
    const occupied = ['warning', 'dropping', 'holding'].includes(piston.state);
    this._warn(occupied ? this.pistons[1 - preferred] : piston, beat);
  }

  beforeStep(dt, musicTime) {
    this.musicTime = Math.max(0, Number.isFinite(musicTime) ? musicTime : this.world.time);
    const clock = this.clockAt(this.musicTime);
    this.waiting = clock.waiting;
    this.beatIndex = clock.index; this.beatPhase = clock.phase;
    this.cycleIndex = clock.waiting ? 0 : Math.floor(clock.position / 16);
    this.cycleBeat = clock.waiting ? 0 : mod(clock.position, 16);
    this.staggered = !this.defeated && this.musicTime < this.staggerUntil;
    const jump = this.lastPosition !== null && (clock.position < this.lastPosition - .1 || clock.position - this.lastPosition > 2);
    if (jump) {
      // A seek cannot manufacture an unannounced strike. Resume the score at
      // its next warning, while the exposure window still follows the music.
      for (const piston of this.pistons) this._park(piston);
      this.pullTime = 0;
    }
    if (!this.defeated && !clock.waiting) {
      if (this.lastPosition === null || jump || this.lastPosition < 0) {
        if (this.cycleBeat < .15) this._onBeat(clock.index);
      } else {
        for (let beat = Math.floor(this.lastPosition) + 1; beat <= clock.index; beat++) this._onBeat(beat);
      }
    }
    this.lastPosition = clock.position; this.lastMusicTime = this.musicTime;
    this._refreshNodes();
    const open = !this.defeated && !clock.waiting && this.nodeReady;
    if (!open && this.core.open) {
      if (this.world.rope?.targetId === this.core.id) this.world.releaseGrapple();
      this.pullTime = 0;
    }
    this.core.open = open;
    this.core.lockedReason = open ? null : this.defeated ? 'defeated' : 'overload';
    for (const piston of this.pistons) this._movePiston(piston, clock.position, dt);
    this._updateSteam();
  }

  _movePiston(piston, beat, dt) {
    const M = this.M, body = piston.body;
    if (piston.state === 'warning' || piston.state === 'dropping') piston.warningProgress = clamp((beat - piston.warningBeat) / 4);
    if (piston.state === 'warning') {
      if (!this.defeated && this.musicTime >= piston.dropAt) {
        M.Body.setStatic(body, false);
        // Start falling just before the scored impact. Matter uses a discrete
        // velocity-first step, so include its half-step acceleration term when
        // solving the initial speed. Geometry and contacts remain dynamic.
        const duration = Math.max(dt, piston.impactTime - this.musicTime + dt);
        const acceleration = this.world.engine.gravity.y * this.world.engine.gravity.scale * 1e6 + 1200;
        const distance = this.arena.floorY - piston.h / 2 - body.position.y;
        const speed = (distance - .5 * acceleration * duration * (duration + dt)) / duration;
        M.Body.setVelocity(body, { x: 0, y: clamp(speed / 60, 0, 34) });
        piston.state = 'dropping';
      }
    }
    if ((this.defeated || this.staggered) && piston.state !== 'idle') piston.state = 'retracting';
    if (piston.state === 'holding' && this.world.time >= piston.holdUntil) piston.state = 'retracting';
    if (this.cycleBeat >= 11.35 && (piston.state === 'holding' || piston.state === 'dropping')) piston.state = 'retracting';
    if (piston.state === 'dropping') {
      M.Body.setPosition(body, { x: piston.targetX, y: body.position.y });
      M.Body.setVelocity(body, { x: 0, y: clamp(body.velocity.y, -1, 35) });
      M.Body.applyForce(body, body.position, { x: 0, y: body.mass * .0012 });
    } else if (piston.state === 'retracting') {
      if (body.isStatic) M.Body.setStatic(body, false);
      if (body.position.y <= piston.homeY + 3) this._park(piston);
      else {
        M.Body.setPosition(body, { x: piston.targetX, y: body.position.y });
        M.Body.setVelocity(body, { x: 0, y: -18 });
        M.Body.applyForce(body, body.position, { x: 0, y: -body.mass * .0015 });
      }
    }
  }

  _updateSteam() {
    const beat = this.cycleBeat, pair = this.cycleIndex % 2;
    for (let index = 0; index < this.steamJets.length; index++) {
      const jet = this.steamJets[index];
      const enabled = !this.defeated && !this.waiting && !this.staggered && this.cycleIndex > this.steamSuppressedCycle && (this.phase === 3 || index === pair);
      const begin = index === 2 ? 8 : 6, end = index === 2 ? 10.5 : 10;
      jet.warmup = enabled && beat >= begin - 1.5 && beat < begin;
      jet.active = enabled && beat >= begin && beat < end;
      jet.pressure = jet.active ? 1 : jet.warmup ? .65 + .35 * clamp((beat - (begin - 1.5)) / 1.5) : 0;
      jet.phase = jet.active ? (beat - begin) / (end - begin) : 0;
      jet.strength = index === 2 ? 2600 : this.phase === 3 ? 2100 : this.phase === 2 ? 1800 : 1500;
      if (!jet.active) continue;
      const direction = jet.direction === 'up' ? { x: 0, y: -1 } : { x: jet.direction === 'right' ? 1 : -1, y: 0 };
      for (const body of [this.world.player, ...this.world.props]) {
        if (body.isStatic) continue;
        const b = body.bounds;
        const dx = Math.min(b.max.x, jet.x + jet.w / 2) - Math.max(b.min.x, jet.x - jet.w / 2);
        const dy = Math.min(b.max.y, jet.y + jet.h / 2) - Math.max(b.min.y, jet.y - jet.h / 2);
        if (dx <= 0 || dy <= 0) continue;
        const exposure = clamp(dx * dy / Math.max(1, (b.max.x - b.min.x) * (b.max.y - b.min.y)));
        const force = body.mass * jet.strength * exposure / 1e6;
        this.M.Body.applyForce(body, body.position, { x: direction.x * force, y: direction.y * force });
      }
    }
  }

  _impact(piston) {
    if (piston.impactEmitted) return;
    piston.impactEmitted = true;
    this._emit('bossImpact', { x: piston.targetX, y: this.arena.floorY, pistonId: piston.id, phase: this.phase, musicTime: this.musicTime, targetTime: piston.impactTime, beatIndex: piston.impactBeat });
  }

  hitPlayer(sourceX, source) {
    if (this.defeated || this.world.dead || this.world.time < this.invulnerableUntil) return false;
    this.playerHp = Math.max(0, this.playerHp - 1);
    this.invulnerableUntil = this.world.time + 1.3;
    const player = this.world.player, direction = player.position.x < sourceX ? -1 : 1;
    this.world.releaseGrapple();
    this.M.Body.setVelocity(player, { x: direction * 9.5, y: -6.4 });
    this.world.grounded = false;
    this.world.ignoreGroundUntil = this.world.time + .16;
    this._emit('playerHit', { x: player.position.x, y: player.position.y, damage: 1, hp: this.playerHp, maxHp: this.playerMaxHp, source, invulnerableFor: 1.3 });
    if (!this.playerHp) {
      this.world.dead = true;
      this.world._emit('death', { x: player.position.x, y: player.position.y, source: 'boss' });
    }
    return true;
  }

  afterStep(dt, reelInput) {
    const playerShape = this.world.player.parts.find(part => part !== this.world.player && !part.isSensor) || this.world.player;
    for (const piston of this.pistons) {
      const body = piston.body;
      if (!this.defeated && (piston.state === 'dropping' || piston.state === 'holding')) {
        const contact = this.M.Query.collides(body, [playerShape]).length > 0 && this.world.player.position.y > body.position.y;
        if (contact) {
          this.hitPlayer(body.position.x, piston.id);
          this._impact(piston);
          piston.state = 'retracting';
        } else if (piston.state === 'dropping' && Math.max(...body.vertices.map(vertex => vertex.y)) >= this.arena.floorY - .5) {
          this._impact(piston);
          piston.state = 'holding'; piston.holdUntil = this.world.time + .22;
          this._nodeImpact(piston);
        }
      }
      piston.x = body.position.x; piston.y = body.position.y;
    }
    if (this.world.dead) return;
    const rope = this.world.rope;
    const pulling = this.core.open && rope?.targetId === this.core.id && reelInput > 0 && rope.tension > .02;
    this.pullTime = pulling ? this.pullTime + dt : Math.max(0, this.pullTime - dt * 2.5);
    this.core.pullProgress = clamp(this.pullTime / this.pullSeconds);
    if (this.core.open && this.core.pullProgress >= 1) this._damage();
  }

  _damage() {
    this.lastDamageCycle = this.cycleIndex;
    this.hp = Math.max(0, this.hp - 1);
    this.pullTime = 0; this.core.pullProgress = 0; this.core.open = false;
    this.world.releaseGrapple();
    this._emit('bossHit', { x: this.core.x, y: this.core.y, damage: 1, hp: this.hp, maxHp: this.maxHp, phase: this.phase });
    if (!this.hp) {
      this.defeated = true;
      this._refreshNodes();
      for (const jet of this.steamJets) { jet.active = false; jet.warmup = false; jet.pressure = 0; }
      this._emit('bossDefeated', { x: this.x, y: this.y });
      return;
    }
    const phase = this.hp / this.maxHp > 2 / 3 ? 1 : this.hp / this.maxHp > 1 / 3 ? 2 : 3;
    if (phase !== this.phase) {
      this.phase = phase;
      this._emit('bossPhase', { x: this.x, y: this.y, phase });
    }
    // A fresh overload must be produced physically for every counterattack.
    // Earned node progress otherwise survives as many cycles as the player needs.
    this._prepareNodes();
  }

  anchors() {
    return this.core.open ? [{ id: this.core.id, x: this.core.x, y: this.core.y, r: this.core.r, aimRadius: 86, kind: 'bossCore', priority: 100 }] : [];
  }

  getState() {
    const invulnerableFor = Math.max(0, this.invulnerableUntil - this.world.time);
    return {
      id: this.id, x: this.x, y: this.y, w: this.w, h: this.h, hp: this.hp, maxHp: this.maxHp,
      phase: this.phase, phaseLabel: ['가동', '압력 상승', '과부하'][this.phase - 1],
      playerHp: this.playerHp, playerMaxHp: this.playerMaxHp, invulnerable: invulnerableFor > 0, invulnerableFor,
      defeated: this.defeated, waiting: this.waiting, musicTime: this.musicTime,
      beatIndex: this.beatIndex, beatPhase: this.beatPhase, cycleIndex: this.cycleIndex, cycleBeat: this.cycleBeat,
      core: { ...this.core },
      nodes: this.nodes.map(({ body, hitAt, ...node }) => ({ ...node, hitFlash: clamp(1 - (this.world.time - hitAt) / .5) })),
      nodeOrder: [...this.nodeOrder], nodeProgress: this.nodeProgress, nodeReady: this.nodeReady, nodeFailed: this.world.time < this.nodeFailedUntil,
      pressure: this.pressure, staggered: this.staggered, staggerRemaining: Math.max(0, this.staggerUntil - this.musicTime),
      valves: [], valveOrder: [], valveProgress: 0, valveReady: true, valveFailed: false,
      pistons: this.pistons.map(({ body, ...piston }) => ({ ...piston, x: body.position.x, y: body.position.y, angle: body.angle })),
      steamJets: this.steamJets.map(jet => ({ ...jet })),
    };
  }
}
