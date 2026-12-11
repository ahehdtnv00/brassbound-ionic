// Kenney CC0 material recordings, with original short mechanical layers.
// Source attribution and unmodified licence: ./sfx/attribution.json.
// Audio is only unlocked by a user gesture; six ambience beds + 24 transient
// voices are the hard upper bound, independent of the number of world objects.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));
export const FOLEY_SAMPLES = Object.freeze({
  stone: ['stone-step-1', 'stone-step-2', 'stone-step-3'],
  wood: ['wood-step-1', 'wood-step-2', 'wood-step-3'],
  metalStep: ['metal-step-1', 'metal-step-2'], metal: ['metal-hit-1', 'metal-hit-2'],
  heavy: ['metal-heavy-1', 'metal-heavy-2'], plate: ['plate-hit'],
  plateHeavy: ['plate-heavy'], latch: ['tin-latch'], timber: ['wood-hit'],
  glass: ['glass-ping'], bell: ['bell'],
});

// These are pre-rendered original mechanical layers plus attributed CC0
// recordings. The same loading path decodes them into real AudioBuffers.
export const COMBAT_SAMPLES = Object.freeze({
  swingLight: ['combat-wrench-light'], swingBackhand: ['combat-wrench-backhand'],
  attackReady: ['combat-ready'], kickSwish: ['combat-kick-swish'], kickImpact: ['combat-kick-impact'],
  armorRicochet: ['combat-armor-ricochet'], warningWalker: ['combat-walker-ratchet'],
  warningDrone: ['combat-drone-rotor'], warningTurret: ['combat-turret-charge'],
  warningWarden: ['combat-warden-hydraulic'], wingMotion: ['combat-observer-wing'],
  enemyBolt: ['combat-enemy-bolt'], enemyCog: ['combat-enemy-cog'],
  mechanismRush: ['combat-mechanism-rush'], mechanismTurn: ['combat-mechanism-turn'],
  heavyLanding: ['combat-heavy-land'], coreFracture: ['combat-core-fracture'],
  overloadCharge: ['combat-overload-charge'], overloadDischarge: ['combat-overload-discharge'],
  metalCollapse: ['combat-metal-collapse'], debrisWarning: ['combat-debris-warning'],
  debrisImpact: ['combat-debris-impact'], fallWind: ['combat-fall-wind'], playerDeath: ['combat-player-death'],
});
export const SFX_SAMPLES = Object.freeze({ ...FOLEY_SAMPLES, ...COMBAT_SAMPLES });

export class GameAudio {
  constructor({ muted = false, volume = .36, samples = SFX_SAMPLES } = {}) {
    this.muted = muted;
    this.volume = clamp(volume);
    this.context = null;
    this.master = null;
    this.noise = null;
    this.sources = new Set();
    this.voiceNodes = new Map();
    this.loops = new Map();
    this.sampleManifest = samples;
    this.sampleBuffers = new Map();
    this.sampleCursor = new Map();
    this.sampleReady = null;
    this.sampleAbort = null;
    this.listener = { x: 0, y: 0, width: 1280 };
    this.emitter = null;
    this.lastPlayer = null;
    this.lastStateTime = null;
    this.stepDistance = 0;
    this.stepCount = 0;
    this.groundKind = 'stone';
    this.cooldowns = new Map();
    this.unlocked = false;
    this.paused = false;
    this.ambiencePaused = false;
    this.destroyed = false;
    this._visibility = () => {
      if (!this.context) return;
      this._syncPlayback();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this._visibility);
  }

  async unlock() {
    if (this.destroyed) return false;
    try {
      if (!this.context) {
        const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AudioContextClass) return false;
        this.context = new AudioContextClass();
        this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        if (this.context.createDynamicsCompressor) {
          this.limiter = this.context.createDynamicsCompressor();
          this.limiter.threshold.value = -13; this.limiter.knee.value = 12;
          this.limiter.ratio.value = 4; this.limiter.attack.value = .003; this.limiter.release.value = .18;
          this.master.connect(this.limiter);
        }
        const output = this.limiter || this.master;
        if (this.context.createWaveShaper) {
          this.safety = this.context.createWaveShaper();
          const curve = new Float32Array(2048);
          for (let i = 0; i < curve.length; i++) {
            const x = i / (curve.length - 1) * 2 - 1, a = Math.abs(x);
            curve[i] = Math.sign(x) * (a <= .66 ? a : .66 + .28 * (1 - Math.exp(-(a - .66) / .28)));
          }
          this.safety.curve = curve; this.safety.oversample = '2x';
          output.connect(this.safety); this.safety.connect(this.context.destination);
        } else output.connect(this.context.destination);
        this.noise = this.makeNoise();
        for (const [key, hz, q, type] of [['wind', 155, .7, 'lowpass'], ['rope', 410, 1.3, 'bandpass'], ['lift', 195, 2.2, 'bandpass'], ['belt', 280, 1.5, 'bandpass'], ['steam', 1350, .7, 'highpass'], ['scrape', 740, 1.1, 'bandpass']]) this.loops.set(key, this.loopNoise(hz, q, type));
        this.wind = this.loops.get('wind'); this.motor = this.loops.get('rope');
        this.sampleReady = this.loadSamples();
      }
      this.unlocked = true;
      await this._syncPlayback();
      return true;
    } catch { return false; }
  }

  makeNoise() {
    const length = Math.ceil(this.context.sampleRate * 1.2);
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 183716, brown = 0;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 4294967296 * 2 - 1;
      brown = (brown + white * .028) / 1.024;
      data[i] = white * .48 + brown * 2.2;
    }
    return buffer;
  }

  loopNoise(frequency, q, type) {
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.noise;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.value = 0;
    const panner = this.context.createStereoPanner?.();
    source.connect(filter); filter.connect(gain);
    if (panner) { gain.connect(panner); panner.connect(this.master); } else gain.connect(this.master);
    source.start();
    return { source, filter, gain, panner };
  }

  async loadSamples() {
    const ctx = this.context;
    if (!ctx || !this.sampleManifest || typeof fetch !== 'function') return 0;
    this.sampleAbort = new AbortController();
    const names = [...new Set(Object.values(this.sampleManifest).flat())];
    await Promise.allSettled(names.map(async name => {
      const response = await fetch(new URL(`./sfx/${name}.wav`, import.meta.url), { signal: this.sampleAbort.signal });
      if (!response.ok) return;
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      if (!this.destroyed && ctx === this.context) this.sampleBuffers.set(name, buffer);
    }));
    return this.sampleBuffers.size;
  }

  _syncPlayback() {
    const ctx = this.context;
    if (!ctx || this.destroyed) return Promise.resolve();
    const silent = this.muted || this.paused || !!globalThis.document?.hidden || !this.unlocked;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(silent ? 0 : this.volume, now);
    if (silent) {
      this.stopShots();
      for (const loop of this.loops.values()) { loop.gain.gain.cancelScheduledValues(now); loop.gain.gain.setValueAtTime(0, now); }
      this.stepDistance = 0; this.lastPlayer = null;
      return Promise.resolve(ctx.suspend()).catch(() => {});
    }
    return Promise.resolve(ctx.resume()).catch(() => {});
  }

  setEmitter(position = null) {
    this.emitter = Number.isFinite(position?.x) ? { x: position.x, y: Number.isFinite(position.y) ? position.y : this.listener.y } : null;
  }

  spatial(position = this.emitter) {
    if (!position) return { gain: 1, pan: 0 };
    const dx = position.x - this.listener.x, dy = (position.y - this.listener.y) * .55;
    const distance = Math.hypot(dx, dy);
    return { gain: distance > 1800 ? 0 : 1 / (1 + Math.pow(Math.max(0, distance - 100) / 420, 2)), pan: clamp(dx / Math.max(240, this.listener.width * .55), -.9, .9) };
  }

  setMuted(muted) {
    this.muted = !!muted;
    this._syncPlayback();
  }

  setPaused(paused) {
    this.paused = !!paused;
    this._syncPlayback();
  }

  setAmbiencePaused(paused) {
    this.ambiencePaused = !!paused;
    if (!this.ambiencePaused || !this.context) return;
    const now = this.context.currentTime;
    for (const loop of this.loops.values()) {
      loop.gain.gain.cancelScheduledValues(now);
      loop.gain.gain.setValueAtTime(0, now);
    }
    this.stepDistance = 0;
    this.lastPlayer = null;
  }

  setVolume(volume) {
    this.volume = clamp(volume);
    if (this.master && this.context && !this.destroyed) this.master.gain.setTargetAtTime(this.muted || this.paused || globalThis.document?.hidden ? 0 : this.volume, this.context.currentTime, .025);
  }

  canPlay(name, spacing = .035) {
    const ctx = this.context;
    if (!ctx || !this.unlocked || this.muted || this.paused || this.destroyed || globalThis.document?.hidden || ctx.state !== 'running') return false;
    const now = ctx.currentTime;
    if (now - (this.cooldowns.get(name) ?? -Infinity) < spacing) return false;
    this.cooldowns.set(name, now);
    return true;
  }

  track(source, nodes) {
    if (this.sources.size >= 24) {
      const oldest = this.sources.values().next().value;
      try { oldest?.stop(); } catch {}
      this.sources.delete(oldest);
    }
    this.sources.add(source);
    this.voiceNodes.set(source, nodes);
    source.onended = () => {
      this.sources.delete(source);
      this.voiceNodes.delete(source);
      for (const node of [source, ...nodes]) { try { node.disconnect(); } catch {} }
    };
  }

  tone({ hz = 220, end = hz, duration = .12, gain = .08, type = 'triangle', delay = 0, pan = 0 } = {}) {
    const ctx = this.context;
    if (!ctx || this.sources.size >= 24 || this.muted || this.paused || this.destroyed) return;
    const space = this.spatial(); gain *= space.gain; pan += space.pan;
    if (gain < .0002) return;
    const start = ctx.currentTime + Math.max(0, delay);
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, hz), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), start + duration);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(gain, start + Math.min(.008, duration * .1));
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
    osc.connect(envelope);
    const nodes = [envelope];
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      envelope.connect(panner); panner.connect(this.master); nodes.push(panner);
    } else envelope.connect(this.master);
    this.track(osc, nodes);
    osc.start(start); osc.stop(start + duration + .02);
  }

  impact({ frequency = 380, duration = .09, gain = .1, q = 1.2, delay = 0, type = 'bandpass' } = {}) {
    const ctx = this.context;
    if (!ctx || !this.noise || this.sources.size >= 24 || this.muted || this.paused || this.destroyed) return;
    const space = this.spatial(); gain *= space.gain;
    if (gain < .0002) return;
    const start = ctx.currentTime + Math.max(0, delay);
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const envelope = ctx.createGain();
    source.buffer = this.noise;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(gain, start + .003);
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
    source.connect(filter); filter.connect(envelope);
    const nodes = [filter, envelope], panner = ctx.createStereoPanner?.();
    if (panner) { panner.pan.value = space.pan; envelope.connect(panner); panner.connect(this.master); nodes.push(panner); }
    else envelope.connect(this.master);
    this.track(source, nodes);
    source.start(start, .04); source.stop(start + duration + .025);
  }

  sample(kind, { gain = .22, rate = 1, delay = 0, lowpass = 0, pan = 0 } = {}) {
    const ctx = this.context, list = this.sampleManifest?.[kind];
    if (!ctx || !list?.length || !this.unlocked || ctx.state !== 'running' || globalThis.document?.hidden || this.sources.size >= 24 || this.muted || this.paused || this.destroyed) return false;
    const index = this.sampleCursor.get(kind) || 0, buffer = this.sampleBuffers.get(list[index % list.length]);
    this.sampleCursor.set(kind, index + 1);
    if (!buffer) return false;
    const space = this.spatial(); gain *= space.gain;
    if (gain < .0002) return false;
    const source = ctx.createBufferSource(), envelope = ctx.createGain(), panner = ctx.createStereoPanner?.();
    source.buffer = buffer; source.playbackRate.value = clamp(rate, .55, 1.6);
    envelope.gain.value = clamp(gain, 0, .65);
    const nodes = [envelope];
    if (lowpass > 0) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = Math.max(40, lowpass); filter.Q.value = .6;
      source.connect(filter); filter.connect(envelope); nodes.push(filter);
    } else source.connect(envelope);
    if (panner) { panner.pan.value = clamp(space.pan + pan, -1, 1); envelope.connect(panner); panner.connect(this.master); nodes.push(panner); }
    else envelope.connect(this.master);
    this.track(source, nodes); source.start(ctx.currentTime + Math.max(0, delay));
    return true;
  }

  jump() {
    if (!this.canPlay('jump', .08)) return;
    this.impact({ frequency: 680, duration: .055, gain: .055, q: .65 });
    this.tone({ hz: 126, end: 192, duration: .09, gain: .045 });
  }

  landing(strength = 1) {
    if (!this.canPlay('landing', .11)) return;
    const raw = typeof strength === 'object' ? strength.strength ?? strength.speed ?? 1 : strength;
    const force = clamp(raw > 2 ? raw / 12 : raw, .15, 1.6);
    if (typeof strength === 'object' && Number.isFinite(strength.x)) this.setEmitter(strength);
    const wood = /wood/.test(this.groundKind);
    const recorded = force > .75 && !wood && this.sample('heavyLanding', { gain: .19 + force * .13, rate: .94 });
    if (!recorded) this.sample(wood ? 'timber' : 'heavy', { gain: .16 + force * .15, rate: .88 + force * .08 });
    this.impact({ frequency: 190 + force * 75, duration: .065 + force * .035, gain: .065 + force * .06, q: .85, type: 'lowpass' });
    this.tone({ hz: 75 + force * 13, end: 42, duration: .095, gain: .035 * force, type: 'sine' });
  }

  grapple() {
    if (!this.canPlay('grapple', .08)) return;
    this.sample('latch', { gain: .25, rate: 1.2 });
    this.impact({ frequency: 1700, duration: .045, gain: .07, q: .9 });
    this.tone({ hz: 460, end: 322, duration: .13, gain: .075, type: 'triangle' });
    this.tone({ hz: 862, end: 805, duration: .08, gain: .023, type: 'sine' });
  }

  release() {
    if (!this.canPlay('release', .08)) return;
    this.sample('metalStep', { gain: .08, rate: 1.2 });
    this.impact({ frequency: 1200, duration: .04, gain: .035, q: .7 });
    this.tone({ hz: 235, end: 155, duration: .07, gain: .025 });
  }

  collect(index = 0) {
    if (!this.canPlay('collect', .075)) return;
    this.sample('glass', { gain: .13, rate: 1.08 });
    const semitone = [0, 3, 7][Math.abs(Number(index) || 0) % 3];
    const base = 440 * Math.pow(2, semitone / 12);
    this.tone({ hz: base, end: base * .998, duration: .32, gain: .085, type: 'sine' });
    this.tone({ hz: base * 2, end: base * 1.995, duration: .18, gain: .03, type: 'triangle', delay: .035 });
  }

  checkpoint() {
    if (!this.canPlay('checkpoint', .5)) return;
    this.tone({ hz: 294, end: 294, duration: .26, gain: .06, type: 'sine' });
    this.tone({ hz: 440, end: 440, duration: .34, gain: .05, type: 'sine', delay: .095 });
  }

  death(event = {}) {
    if (!this.canPlay('death', .35)) return;
    this.motor?.gain.gain.setTargetAtTime(0, this.context.currentTime, .02);
    const previous = this.emitter;
    this.emitter = null;
    try {
      const fall = /pit|fall|void/.test(String(event?.source || event?.reason || ''));
      if (fall) this.sample('fallWind', { gain: .27, rate: 1.04 });
      if (!this.sample('playerDeath', { gain: .32, delay: fall ? .18 : 0, rate: fall ? .92 : 1.04 })) {
        this.impact({ frequency: 550, duration: .23, gain: .11, q: .7, type: 'lowpass' });
        this.tone({ hz: 138, end: 44, duration: .33, gain: .09 });
      }
    } finally { this.emitter = previous; }
  }

  gate(open = true) {
    if (!this.canPlay('gate', .35)) return;
    this.sample('plateHeavy', { gain: .19, rate: open ? .78 : .9, delay: .2 });
    this.impact({ frequency: 270, duration: .36, gain: .075, q: 1.1 });
    this.tone({ hz: open ? 92 : 132, end: open ? 132 : 72, duration: .31, gain: .05, type: 'sawtooth' });
    this.impact({ frequency: 520, duration: .09, gain: .09, q: 1.7, delay: .29 });
  }

  lever(active = true) {
    if (!this.canPlay('lever', .12)) return;
    this.sample('latch', { gain: .18, rate: active ? 1.05 : .84 });
    this.impact({ frequency: 1100, duration: .055, gain: .085, q: 2.1 });
    this.tone({ hz: active ? 290 : 360, end: active ? 360 : 235, duration: .12, gain: .035 });
    this.impact({ frequency: 235, duration: .09, gain: .06, delay: .065 });
  }

  puzzleStep(progress = 1, complete = false) {
    if (!this.canPlay('puzzle-step', .12)) return;
    progress = Math.max(1, Math.min(4, Math.floor(Number(progress) || 1)));
    this.impact({ frequency: 740 + Math.min(3, progress) * 130, duration: .08, gain: .065, q: 2.5 });
    this.tone({ hz: complete ? 330 : 165 + progress * 33, end: complete ? 330 : 156 + progress * 33, duration: complete ? .38 : .17, gain: .045, type: 'sine' });
    if (complete) this.impact({ frequency: 230, duration: .25, gain: .075, delay: .1 });
  }

  puzzleReset() {
    if (!this.canPlay('puzzle-reset', .25)) return;
    this.impact({ frequency: 460, duration: .18, gain: .075, q: 1.7 });
    this.tone({ hz: 185, end: 92, duration: .19, gain: .045, type: 'triangle' });
  }

  crack(broken = false) {
    if (!this.canPlay(broken ? 'break' : 'crack', .1)) return;
    this.sample(broken ? 'plateHeavy' : 'metalStep', { gain: broken ? .23 : .12, rate: broken ? .8 : 1.12 });
    this.impact({ frequency: broken ? 420 : 950, duration: broken ? .22 : .07, gain: broken ? .12 : .06, q: .6 });
    if (broken) this.tone({ hz: 125, end: 53, duration: .19, gain: .04 });
  }

  steam() {
    if (!this.canPlay('steam', .32)) return;
    this.impact({ frequency: 1250, duration: .62, gain: .065, q: .42 });
  }

  attackReady(event = {}) {
    if (!this.canPlay('attack-ready', .12)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    if (!this.sample('attackReady', { gain: event.style === 'kick' ? .10 : .13, rate: event.combo === 3 ? .88 : 1.03 }))
      this.impact({ frequency: 740, duration: .055, gain: .025, q: .6 });
  }

  attack(event = {}) {
    if (!this.canPlay('attack', .12)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const { combo = 1, power = 1, style = '' } = event;
    const kick = style === 'kick', heavy = combo === 3 || style === 'overhead', backhand = combo === 2 || style === 'backhand';
    const force = clamp(power, 1, 1.4);
    const kind = kick ? 'kickSwish' : backhand ? 'swingBackhand' : 'swingLight';
    if (!this.sample(kind, { gain: (kick ? .25 : heavy ? .28 : .22) * force, rate: heavy && !kick ? .82 : 1 }))
      this.impact({ frequency: kick ? 760 : heavy ? 1250 : 2100, duration: heavy ? .17 : .12, gain: .055 * force, q: .45 });
  }

  dash() {
    if (!this.canPlay('dash', .24)) return;
    this.impact({ frequency: 2200, duration: .19, gain: .08, q: .45 });
    this.impact({ frequency: 290, duration: .10, gain: .08, q: .8, type: 'lowpass' });
    this.tone({ hz: 156, end: 64, duration: .15, gain: .035 });
  }

  parry() {
    if (!this.canPlay('parry', .075)) return;
    if (!this.sample('armorRicochet', { gain: .43, rate: 1.08 })) {
      this.sample('plate', { gain: .28, rate: 1.16 });
      this.impact({ frequency: 1850, duration: .075, gain: .105, q: 2.8 });
    }
    this.sample('metalStep', { gain: .11, rate: 1.3, delay: .018 });
  }

  armorHit(event = {}) {
    if (!this.canPlay('armor-hit', .085)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    if (!this.sample('armorRicochet', { gain: .29, rate: event.style === 'kick' ? .79 : .96 }))
      this.impact({ frequency: 1700, duration: .12, gain: .08, q: 2.4 });
    this.sample('latch', { gain: .09, rate: .82, delay: .035 });
  }

  metalHit({ combo = 1, strength = 1, hitKind = 'melee', style = '' } = {}) {
    if (!this.canPlay('metal-hit', .065)) return;
    const force = clamp(strength, .45, 1.6), heavy = combo === 3 || hitKind === 'cargo';
    if ((style === 'kick' || hitKind === 'kick') && this.sample('kickImpact', { gain: .28 + force * .08, rate: .95 })) return;
    this.sample(heavy ? 'heavy' : 'metal', { gain: .23 + force * .06, rate: heavy ? .77 : .92 + (this.stepCount % 3) * .045 });
    this.impact({ frequency: heavy ? 560 : 890, duration: heavy ? .15 : .10, gain: .075 + force * .02, q: 2.5 });
    this.tone({ hz: 438, end: 413, duration: .16, gain: .039, type: 'sine' });
    this.tone({ hz: 697, end: 675, duration: .105, gain: .025, type: 'sine' });
    if (heavy) this.tone({ hz: 92, end: 48, duration: .14, gain: .048, type: 'triangle' });
  }

  materialImpact(event = {}) {
    const force = clamp(event.strength ?? (event.speed || 0) / 12, 0, 1.6);
    if (force < .16 || !this.canPlay('material-impact', .075)) return;
    this.setEmitter(event);
    const wood = /wood|plank|timber/.test(String(event.material || event.bodyKind || event.bodyId || ''));
    this.sample(wood ? 'timber' : force > .65 ? 'heavy' : 'metal', { gain: .11 + force * .19, rate: 1.12 - Math.min(1, force) * .28 });
    this.impact({ frequency: wood ? 330 : 620, duration: .055 + force * .075, gain: .025 + force * .055, q: wood ? .7 : 1.7 });
    if (force > .55) this.tone({ hz: wood ? 86 : 112, end: 42, duration: .12, gain: force * .035, type: 'triangle' });
  }

  enemyStomp(event = {}) {
    if (!this.canPlay('enemy-stomp', .12)) return;
    this.setEmitter(event);
    const force = clamp(event.strength ?? 1, .5, 1.6), armored = event.kind === 'stun' || event.topArmor === 'shell';
    this.sample(armored ? 'plateHeavy' : 'heavy', { gain: .24 + force * .07, rate: armored ? .72 : .9 });
    this.impact({ frequency: armored ? 340 : 225, duration: .16, gain: .09 + force * .025, q: .8, type: 'lowpass' });
    this.tone({ hz: armored ? 112 : 86, end: 43, duration: .18, gain: .05, type: 'triangle' });
    this.sample('metalStep', { gain: .10, rate: 1.28, delay: .045 });
    this.tone({ hz: 174, end: 246, duration: .105, gain: .024, delay: .035 });
  }

  _enemyKind(event = {}) {
    const known = ['walker', 'drone', 'turret', 'warden', 'observer'];
    const tag = String(event.enemyKind || event.enemyType || event.type || event.kind || '').toLowerCase();
    return known.find(kind => tag === kind) || known.find(kind => String(event.id || '').includes(kind)) || (event.kind === 'dive' ? 'drone' : event.kind === 'charge' ? 'walker' : 'turret');
  }

  enemyWarning(event = {}) {
    if (typeof event === 'string') event = { kind: event };
    const kind = this._enemyKind(event);
    if (!this.canPlay('enemy-warning-' + kind + '-' + (event.id || ''), .22)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const sample = ({ walker: 'warningWalker', drone: 'warningDrone', turret: 'warningTurret', warden: 'warningWarden', observer: 'wingMotion' })[kind];
    if (!this.sample(sample, { gain: kind === 'warden' || kind === 'observer' ? .27 : .21, rate: event.kind === 'dive' ? 1.08 : 1 }))
      this.impact({ frequency: kind === 'drone' ? 1500 : kind === 'warden' ? 340 : 920, duration: .22, gain: .045, q: 1.5 });
  }

  enemyAttack(event = {}) {
    if (typeof event === 'string') event = { kind: event };
    const kind = this._enemyKind(event), action = event.action || event.attackKind || event.kind || 'shot';
    if (!this.canPlay('enemy-attack-' + (event.id || kind), .075)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const shot = action === 'shot' || action === 'fire' || !['charge', 'dive', 'rush'].includes(action);
    const sample = shot ? kind === 'warden' || kind === 'observer' ? 'enemyCog' : 'enemyBolt' : kind === 'observer' ? 'wingMotion' : kind === 'drone' ? 'warningDrone' : 'mechanismRush';
    if (!this.sample(sample, { gain: shot ? .28 : .24, rate: kind === 'warden' ? .84 : kind === 'drone' ? 1.14 : 1 }))
      this.impact({ frequency: shot ? 1100 : 700, duration: shot ? .085 : .2, gain: .075, q: 1.2 });
  }

  shot(event = {}) { this.enemyAttack({ ...event, kind: 'shot' }); }

  enemyBreak(value = false) {
    if (!this.canPlay('enemy-break', .14)) return;
    const event = typeof value === 'object' ? value : {}, miniboss = typeof value === 'boolean' ? value : !!value.miniboss;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    if (this.sample('metalCollapse', { gain: miniboss ? .42 : .25, rate: miniboss ? .82 : 1.25 })) return;
    this.sample(miniboss ? 'plateHeavy' : 'heavy', { gain: miniboss ? .36 : .25, rate: miniboss ? .7 : .92 });
    this.impact({ frequency: 240, duration: miniboss ? .38 : .20, gain: miniboss ? .14 : .08, type: 'lowpass' });
    this.tone({ hz: miniboss ? 98 : 144, end: 37, duration: .27, gain: .045 });
    for (let i = 0; i < (miniboss ? 4 : 2); i++) {
      this.impact({ frequency: 640 + i * 360, duration: .055, gain: .042 / (1 + i * .3), q: 2.5, delay: .06 + i * .095 });
    }
  }

  hatch() {
    if (!this.canPlay('hatch', 2)) return;
    if (!this.sample('overloadCharge', { gain: .35, rate: .74 })) this.sample('plateHeavy', { gain: .28, rate: .7 });
    this.sample('metalCollapse', { gain: .32, rate: .85, delay: .64 });
    this.impact({ frequency: 260, duration: 1.45, gain: .055, q: 1.1 });
  }

  bossImpact(event = {}) {
    if (!this.canPlay('boss-impact', .12)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    if (!this.sample('heavyLanding', { gain: .46, rate: .82 })) {
      this.sample('plateHeavy', { gain: .38, rate: .72 });
      this.impact({ frequency: 160, duration: .29, gain: .16, q: .8, type: 'lowpass' });
    }
    this.sample('debrisImpact', { gain: .16, rate: 1.1, delay: .025 });
  }

  bossWarning(event = {}) {
    if (!this.canPlay('boss-warning', .4)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    if (!this.sample('warningWarden', { gain: .28, rate: .86 }))
      this.impact({ frequency: 710, duration: .48, gain: .055, q: 1.1 });
  }

  bossHit(event = {}) {
    if (!this.canPlay('boss-hit', .25)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    if (!this.sample('coreFracture', { gain: .43, rate: .88 + clamp(event.phase || 1, 1, 3) * .04 })) {
      this.sample('metal', { gain: .32, rate: .85 });
      this.impact({ frequency: 620, duration: .25, gain: .12, q: 1.5 });
    }
  }

  bossMotion(event = {}) {
    const action = event.action || event.kind || 'rush';
    if (!this.canPlay('boss-motion-' + action, action === 'land' ? .14 : .24)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const sample = action === 'land' ? 'heavyLanding' : action === 'turn' ? 'mechanismTurn' : action === 'return' ? 'wingMotion' : 'mechanismRush';
    if (!this.sample(sample, { gain: action === 'land' ? .40 : .29, rate: action === 'return' ? .88 : action === 'rush' ? 1.02 : .91 }))
      this.impact({ frequency: action === 'land' ? 210 : 760, duration: .25, gain: .07, q: .8 });
  }

  bossDebris(event = {}) {
    const action = event.action || event.kind || 'warning';
    if (!this.canPlay('boss-debris-' + action, action === 'impact' ? .08 : .22)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const sample = action === 'impact' ? 'debrisImpact' : action === 'drop' ? 'fallWind' : 'debrisWarning';
    if (!this.sample(sample, { gain: action === 'impact' ? .29 : action === 'drop' ? .12 : .24, rate: action === 'drop' ? 1.35 : 1 }))
      this.impact({ frequency: action === 'impact' ? 480 : 1250, duration: .19, gain: .05, q: 1.6 });
  }

  bossOverload(event = {}) {
    const action = event.action || event.kind || 'charged';
    if (!this.canPlay('boss-overload-' + action, action === 'pulse' ? .14 : .3)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const sample = action === 'collapse' ? 'metalCollapse' : action === 'discharge' ? 'overloadDischarge' : action === 'ready' ? 'mechanismTurn' : 'overloadCharge';
    const gain = action === 'pulse' ? .13 : action === 'ready' ? .21 : action === 'collapse' ? .43 : .34;
    if (!this.sample(sample, { gain, rate: action === 'pulse' ? 1.45 : action === 'collapse' ? .78 : 1 }))
      this.impact({ frequency: action === 'discharge' ? 750 : 380, duration: action === 'collapse' ? .5 : .3, gain: .08, q: .8 });
  }

  bossVolley(event = {}) {
    if (!this.canPlay('boss-volley', .13)) return;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const count = clamp(event.count || 1, 1, 12);
    if (!this.sample('enemyCog', { gain: .28, rate: .87 + clamp(event.phase || 1, 1, 3) * .035 }))
      this.impact({ frequency: 1050, duration: .12, gain: .08, q: 1.4 });
    // One extra breech gives a volley breadth without one voice per projectile.
    if (count > 1) this.sample('enemyBolt', { gain: .12 + Math.min(5, count) * .008, rate: 1.12, delay: .035, pan: .08 });
  }

  playerHit() {
    if (!this.canPlay('player-hit', .3)) return;
    if (!this.sample('kickImpact', { gain: .29, rate: .85 }))
      this.impact({ frequency: 440, duration: .18, gain: .12, q: .8 });
  }

  win(final = false) {
    if (!this.canPlay('win', .8)) return;
    const notes = final ? [220, 294, 440, 587] : [220, 330, 440];
    notes.forEach((hz, index) => {
      this.tone({ hz, end: hz, duration: final ? 1.15 : .65, gain: .065, type: 'sine', delay: index * .12 });
      this.tone({ hz: hz * 2, end: hz * 1.998, duration: .32, gain: .017, type: 'triangle', delay: index * .12 });
    });
  }

  guardianIntro(kind = 'warden') {
    if (!this.canPlay('guardian-intro', 1.8)) return;
    const event = typeof kind === 'object' ? kind : {}, name = typeof kind === 'object' ? kind.enemyKind || kind.kind || kind.id || '' : kind;
    if (Number.isFinite(event.x)) this.setEmitter(event);
    const flying = /observer|observatory/.test(String(name)), boss = /boss|engine|heart|crown/.test(String(name));
    if (!this.sample(boss ? 'overloadCharge' : flying ? 'wingMotion' : 'warningWarden', { gain: boss ? .34 : .29, rate: .82 }))
      this.impact({ frequency: flying ? 1450 : 250, duration: .65, gain: .065, q: 1.4 });
    this.sample('plateHeavy', { gain: boss ? .21 : .12, rate: .82, delay: .33 });
  }

  pipeTravel(entering = true) {
    // An arrival can follow its departure before the same-direction cooldown.
    if (!this.canPlay(entering ? 'pipe-enter' : 'pipe-exit', .65)) return;
    const previousEmitter = this.emitter;
    // A scene switch changes coordinates before the next listener update. This
    // close movement belongs to the player, not an emitter in the previous room.
    this.emitter = null;
    try {
      const ctx = this.context, start = ctx.currentTime, duration = entering ? .58 : .54;
      if (this.noise && this.sources.size < 24) {
        const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), envelope = ctx.createGain();
        source.buffer = this.noise;
        filter.type = 'bandpass'; filter.Q.value = .8;
        // Descending closes the pipe's bright opening; ascending opens it again.
        // Filtered air supplies the movement rather than a pitched teleport tone.
        filter.frequency.setValueAtTime(entering ? 800 : 220, start);
        filter.frequency.exponentialRampToValueAtTime(entering ? 220 : 820, start + duration * .8);
        envelope.gain.setValueAtTime(0, start);
        envelope.gain.linearRampToValueAtTime(entering ? .13 : .14, start + (entering ? .055 : .12));
        envelope.gain.exponentialRampToValueAtTime(.045, start + duration * .62);
        envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
        source.connect(filter); filter.connect(envelope); envelope.connect(this.master);
        this.track(source, [filter, envelope]);
        source.start(start, .12); source.stop(start + duration + .025);
      }
      const rimDelay = entering ? 0 : .36;
      if (!this.sample('metalStep', { gain: entering ? .13 : .15, rate: entering ? .88 : 1.1, delay: rimDelay, lowpass: entering ? 850 : 1250 })) {
        this.impact({ frequency: 920, duration: .07, gain: .065, q: 1.8, delay: rimDelay });
      }
      if (!this.sample('heavy', { gain: .085, rate: entering ? .78 : .86, delay: entering ? .12 : 0, lowpass: 380 })) {
        this.impact({ frequency: 280, duration: .14, gain: .08, q: .7, type: 'lowpass', delay: entering ? .12 : 0 });
      }
      this.impact({ frequency: entering ? 205 : 240, duration: entering ? .48 : .4, gain: .11, q: 2.8, delay: entering ? .07 : .1 });
    } finally {
      this.emitter = previousEmitter;
    }
    this.lastPlayer = null; this.stepDistance = 0;
  }

  roomTransition(entering = true) { this.pipeTravel(entering); }

  reward(kind = 'repair') {
    if (!this.canPlay('reward', .25)) return;
    this.sample(kind === 'capacitor' ? 'bell' : 'glass', { gain: .2, rate: kind === 'capacitor' ? 1.25 : 1.02 });
    this.tone({ hz: kind === 'capacitor' ? 392 : 330, end: kind === 'capacitor' ? 588 : 495, duration: .24, gain: .04 });
    this.sample('latch', { gain: .09, rate: 1.3, delay: .1 });
  }

  repair() {
    if (!this.canPlay('repair', .6)) return;
    this.sample('latch', { gain: .14, rate: 1.25 });
    this.impact({ frequency: 1650, duration: .48, gain: .04, q: .7 });
    this.tone({ hz: 294, end: 440, duration: .42, gain: .042, type: 'sine' });
  }

  shieldBreak() {
    if (!this.canPlay('shield-break', .25)) return;
    if (!this.sample('coreFracture', { gain: .30, rate: 1.23 })) this.sample('glass', { gain: .29, rate: .78 });
    this.sample('armorRicochet', { gain: .16, rate: 1.15, delay: .025 });
  }

  footstep(kind = this.groundKind, speed = 160) {
    if (!this.canPlay('footstep', .105)) return;
    const material = /wood/.test(kind) ? 'wood' : 'stone';
    const metal = /metal|crate|beam|lift|conveyor|fragile|door|plate|bossArena|bossMechanism/.test(kind);
    const pace = clamp(speed / 280, .2, 1), rate = .93 + (this.stepCount++ % 3) * .05;
    const recorded = this.sample(material, { gain: .12 + pace * .11, rate });
    if (metal) this.sample('metalStep', { gain: .045 + pace * .025, rate: rate * .91 });
    if (!recorded) this.impact({ frequency: metal ? 720 : material === 'wood' ? 300 : 420, duration: .045, gain: .035 + pace * .025, q: metal ? 2.3 : .65 });
  }

  _bed(name, gain, frequency, position = null) {
    const loop = this.loops.get(name);
    if (!loop) return;
    const now = this.context.currentTime, space = this.spatial(position);
    loop.gain.gain.setTargetAtTime(Math.max(0, gain) * space.gain, now, name === 'wind' ? .5 : .09);
    if (frequency) loop.filter.frequency.setTargetAtTime(Math.max(40, frequency), now, .12);
    loop.panner?.pan.setTargetAtTime(space.pan, now, .1);
  }

  update(state = {}, dt = 1 / 60, options = {}) {
    this.setEmitter(null);
    const player = state.player;
    if (Number.isFinite(options.listenerX ?? player?.x)) this.listener.x = options.listenerX ?? player.x;
    if (Number.isFinite(options.listenerY ?? player?.y)) this.listener.y = options.listenerY ?? player.y;
    if (Number.isFinite(options.width)) this.listener.width = Math.max(320, options.width);
    if (typeof options.paused === 'boolean' && options.paused !== this.paused) this.setPaused(options.paused);
    if (!this.context || !this.unlocked || this.muted || this.paused || this.destroyed || globalThis.document?.hidden || this.context.state !== 'running') return;
    if (this.ambiencePaused) { this.stepDistance = 0; this.lastPlayer = null; return; }
    const tension = clamp(state.tension ?? state.rope?.tension ?? 0), reel = options.reel ?? state.reeling ?? state.reel ?? 0;
    this._bed('rope', state.rope ? (reel ? .019 + tension * .027 : tension > .2 ? .006 + tension * .01 : 0) : 0, 260 + tension * 310 + Math.abs(reel) * 90);
    // Reuse the existing bounded ambience voices for the collapse. Its low
    // roar fills the spaces between real impacts, without adding one loop per
    // falling part or leaving a rumble behind after the escape ends.
    const collapse = state.escape?.active && !state.dead && !state.won
      ? clamp((state.escape.intensity || 0) * .75 + (state.escape.surge || 0) * .25) : 0;
    this._bed('wind', state.dead ? .002 : collapse ? .014 + collapse * .015 : state.sideRoom ? .004 : .007,
      collapse ? 105 + collapse * 85 : state.sideRoom ? 120 : 155);
    const nearest = (items, volume) => items.map(item => ({ item, gain: volume(item) })).filter(row => row.gain > 0).sort((a, b) => b.gain * this.spatial(b.item).gain - a.gain * this.spatial(a.item).gain)[0];
    const lift = nearest([...(state.lifts || []), ...(state.boss?.arena?.lifts || [])], item => item.active ? clamp(Math.hypot(item.velocity?.x || 0, item.velocity?.y || 0) / 110, 0, 1) * .028 : 0);
    const belt = nearest(state.conveyors || [], item => item.active === false ? 0 : clamp(Math.abs(item.speed || 0) / 180) * .019);
    const pressureColumns = !state.dead && !state.won ? (state.escape?.airColumns || []).map(column => ({
      ...column, y: clamp(player?.y ?? column.bottom, column.top, column.bottom),
      warmup: column.phase === 'charging',
    })) : [];
    const jet = nearest([...(state.steamJets || []), ...(state.boss?.steamJets || []), ...pressureColumns], item => item.active ? .035 * clamp(item.pressure || 1) : item.warmup ? .009 : 0);
    const crate = nearest((state.bodies || []).filter(body => body.kind === 'crate' && !body.isStatic), body => Math.abs(body.vy || 0) < 45 && Math.abs(body.vx || 0) > 10 ? clamp(Math.abs(body.vx) / 190) * .032 : 0);
    this._bed('lift', lift?.gain || 0, 180 + Math.hypot(lift?.item.velocity?.x || 0, lift?.item.velocity?.y || 0), lift?.item);
    this._bed('belt', belt?.gain || 0, 220 + Math.abs(belt?.item.speed || 0) * .7, belt?.item);
    this._bed('steam', jet?.gain || 0, 1100 + (jet?.item.pressure || 0) * 800, jet?.item);
    this._bed('scrape', collapse ? .005 + collapse * .009 : crate?.gain || 0,
      collapse ? 310 + collapse * 170 : 500 + Math.abs(crate?.item.vx || 0) * 1.8,
      collapse ? { x: player?.x ?? this.listener.x, y: player?.y ?? this.listener.y } : crate?.item);
    if (!player) return;
    this.groundKind = String(player.groundKind || 'stone');
    const elapsed = clamp(dt, 0, .1);
    const reset = this.lastStateTime !== null && Number.isFinite(state.time) && state.time < this.lastStateTime;
    const distance = this.lastPlayer ? Math.abs(player.x - this.lastPlayer.x) : 0;
    if (reset || distance > 100 || !player.grounded || state.dead) this.stepDistance = 0;
    else if (elapsed > 0 && this.lastPlayer?.grounded && Math.abs(player.vx || 0) > 32) {
      this.stepDistance += Math.min(distance, 40);
      // Two foot contacts per four-frame, 116px repairer run cycle.
      if (this.stepDistance >= 58) { this.stepDistance %= 58; this.footstep(this.groundKind, Math.abs(player.vx)); }
    }
    this.lastPlayer = { x: player.x, grounded: player.grounded };
    this.lastStateTime = state.time;
  }

  stopShots() {
    for (const source of this.sources) {
      try { source.stop(); } catch {}
      for (const node of [source, ...(this.voiceNodes.get(source) || [])]) { try { node.disconnect(); } catch {} }
      source.onended = null;
    }
    this.sources.clear();
    this.voiceNodes.clear();
  }

  destroy() {
    this.destroyed = true;
    this.sampleAbort?.abort();
    this.stopShots();
    for (const loop of this.loops.values()) {
      try { loop?.source.stop(); } catch {}
      for (const node of [loop?.source, loop?.filter, loop?.gain, loop?.panner]) { try { node?.disconnect(); } catch {} }
    }
    this.loops.clear(); this.sampleBuffers.clear();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this._visibility);
    try { this.master?.disconnect(); } catch {}
    try { this.limiter?.disconnect(); } catch {}
    try { this.safety?.disconnect(); } catch {}
    this.context?.close().catch(() => {});
    this.context = null;
    this.master = null; this.limiter = null; this.safety = null; this.wind = null; this.motor = null;
  }
}

export default GameAudio;
