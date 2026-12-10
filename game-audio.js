// Small, original mechanical sounds. No external recordings and no autoplay.
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));

export class GameAudio {
  constructor({ muted = false, volume = .36 } = {}) {
    this.muted = muted;
    this.volume = clamp(volume);
    this.context = null;
    this.master = null;
    this.noise = null;
    this.sources = new Set();
    this.cooldowns = new Map();
    this.unlocked = false;
    this.paused = false;
    this.destroyed = false;
    this._visibility = () => {
      if (!this.context) return;
      if (document.hidden) this.context.suspend().catch(() => {});
      else if (this.unlocked && !this.muted && !this.paused) this.context.resume().catch(() => {});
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
        this.master.connect(this.context.destination);
        this.noise = this.makeNoise();
        this.wind = this.loopNoise(155, .7, 'lowpass');
        this.motor = this.loopNoise(410, 1.3, 'bandpass');
        this.wind.gain.gain.value = 0;
        this.motor.gain.gain.value = 0;
      }
      this.unlocked = true;
      if (!this.muted && !this.paused) {
        await this.context.resume();
        this.wind.gain.gain.setTargetAtTime(.016, this.context.currentTime, .7);
      }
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
    source.connect(filter); filter.connect(gain); gain.connect(this.master);
    source.start();
    return { source, filter, gain };
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (!this.context) return;
    const now = this.context.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, .025);
    if (this.muted) this.stopShots();
    else if (this.unlocked && !this.paused && !globalThis.document?.hidden) this.context.resume().catch(() => {});
  }

  setPaused(paused) {
    this.paused = !!paused;
    if (!this.context) return;
    const now = this.context.currentTime;
    this.wind.gain.gain.setTargetAtTime(this.paused ? 0 : .016, now, .15);
    this.motor.gain.gain.setTargetAtTime(0, now, .03);
    if (this.paused) this.stopShots();
  }

  setVolume(volume) {
    this.volume = clamp(volume);
    if (this.master) this.master.gain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.context.currentTime, .025);
  }

  canPlay(name, spacing = .035) {
    const ctx = this.context;
    if (!ctx || !this.unlocked || this.muted || this.paused || this.destroyed || ctx.state !== 'running') return false;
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
    source.onended = () => {
      this.sources.delete(source);
      for (const node of [source, ...nodes]) { try { node.disconnect(); } catch {} }
    };
  }

  tone({ hz = 220, end = hz, duration = .12, gain = .08, type = 'triangle', delay = 0, pan = 0 } = {}) {
    const ctx = this.context;
    if (!ctx || this.sources.size >= 24) return;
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
    if (!ctx || !this.noise || this.sources.size >= 24) return;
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
    source.connect(filter); filter.connect(envelope); envelope.connect(this.master);
    this.track(source, [filter, envelope]);
    source.start(start, .04); source.stop(start + duration + .025);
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
    this.impact({ frequency: 190 + force * 75, duration: .065 + force * .035, gain: .065 + force * .06, q: .85, type: 'lowpass' });
    this.tone({ hz: 75 + force * 13, end: 42, duration: .095, gain: .035 * force, type: 'sine' });
  }

  grapple() {
    if (!this.canPlay('grapple', .08)) return;
    this.impact({ frequency: 1700, duration: .045, gain: .07, q: .9 });
    this.tone({ hz: 460, end: 322, duration: .13, gain: .075, type: 'triangle' });
    this.tone({ hz: 862, end: 805, duration: .08, gain: .023, type: 'sine' });
  }

  release() {
    if (!this.canPlay('release', .08)) return;
    this.impact({ frequency: 1200, duration: .04, gain: .035, q: .7 });
    this.tone({ hz: 235, end: 155, duration: .07, gain: .025 });
  }

  collect(index = 0) {
    if (!this.canPlay('collect', .075)) return;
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

  death() {
    if (!this.canPlay('death', .35)) return;
    this.motor?.gain.gain.setTargetAtTime(0, this.context.currentTime, .02);
    this.impact({ frequency: 550, duration: .23, gain: .11, q: .7, type: 'lowpass' });
    this.tone({ hz: 138, end: 44, duration: .33, gain: .09 });
  }

  gate(open = true) {
    if (!this.canPlay('gate', .35)) return;
    this.impact({ frequency: 270, duration: .36, gain: .075, q: 1.1 });
    this.tone({ hz: open ? 92 : 132, end: open ? 132 : 72, duration: .31, gain: .05, type: 'sawtooth' });
    this.impact({ frequency: 520, duration: .09, gain: .09, q: 1.7, delay: .29 });
  }

  lever(active = true) {
    if (!this.canPlay('lever', .12)) return;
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
    this.impact({ frequency: broken ? 420 : 950, duration: broken ? .22 : .07, gain: broken ? .12 : .06, q: .6 });
    if (broken) this.tone({ hz: 125, end: 53, duration: .19, gain: .04 });
  }

  steam() {
    if (!this.canPlay('steam', .32)) return;
    this.impact({ frequency: 1250, duration: .62, gain: .065, q: .42 });
  }

  attack() {
    if (!this.canPlay('attack', .15)) return;
    this.impact({ frequency: 1900, duration: .105, gain: .047, q: .45 });
    this.tone({ hz: 325, end: 110, duration: .115, gain: .029, type: 'triangle' });
    this.impact({ frequency: 820, duration: .035, gain: .045, q: 2.3, delay: .04 });
  }

  dash() {
    if (!this.canPlay('dash', .24)) return;
    this.impact({ frequency: 2200, duration: .19, gain: .08, q: .45 });
    this.impact({ frequency: 290, duration: .10, gain: .08, q: .8, type: 'lowpass' });
    this.tone({ hz: 156, end: 64, duration: .15, gain: .035 });
  }

  parry() {
    if (!this.canPlay('parry', .075)) return;
    this.impact({ frequency: 1850, duration: .075, gain: .105, q: 2.8 });
    this.tone({ hz: 1260, end: 1218, duration: .26, gain: .055, type: 'sine' });
    this.tone({ hz: 1890, end: 1810, duration: .15, gain: .025, type: 'sine', delay: .012 });
    this.impact({ frequency: 300, duration: .065, gain: .075, type: 'lowpass' });
  }

  metalHit() {
    if (!this.canPlay('metal-hit', .065)) return;
    this.impact({ frequency: 890, duration: .10, gain: .095, q: 2.5 });
    this.tone({ hz: 438, end: 413, duration: .16, gain: .039, type: 'sine' });
    this.tone({ hz: 697, end: 675, duration: .105, gain: .025, type: 'sine' });
  }

  enemyWarning() {
    if (!this.canPlay('enemy-warning', .20)) return;
    this.impact({ frequency: 920, duration: .12, gain: .038, q: 3 });
    this.tone({ hz: 182, end: 248, duration: .14, gain: .026, type: 'sawtooth' });
  }

  shot() {
    if (!this.canPlay('shot', .07)) return;
    this.impact({ frequency: 1100, duration: .065, gain: .07, q: 1.7 });
    this.tone({ hz: 138, end: 55, duration: .07, gain: .04 });
  }

  enemyBreak(miniboss = false) {
    if (!this.canPlay('enemy-break', .14)) return;
    this.impact({ frequency: 240, duration: miniboss ? .38 : .20, gain: miniboss ? .14 : .08, type: 'lowpass' });
    this.tone({ hz: miniboss ? 98 : 144, end: 37, duration: .27, gain: .045 });
    for (let i = 0; i < (miniboss ? 4 : 2); i++) {
      this.impact({ frequency: 640 + i * 360, duration: .055, gain: .042 / (1 + i * .3), q: 2.5, delay: .06 + i * .095 });
    }
  }

  hatch() {
    if (!this.canPlay('hatch', 2)) return;
    this.impact({ frequency: 260, duration: 1.9, gain: .075, q: 1.4 });
    this.tone({ hz: 68, end: 138, duration: 1.8, gain: .045, type: 'sawtooth' });
    for (let i = 0; i < 3; i++) {
      this.impact({ frequency: 430 + i * 230, duration: .20, gain: .095, q: 2, delay: .16 + i * .56 });
      this.tone({ hz: 145 + i * 58, end: 58, duration: .24, gain: .04, delay: .17 + i * .56 });
    }
  }

  bossImpact() {
    if (!this.canPlay('boss-impact', .12)) return;
    this.impact({ frequency: 160, duration: .29, gain: .18, q: .8, type: 'lowpass' });
    this.tone({ hz: 74, end: 37, duration: .24, gain: .12, type: 'sine' });
    this.impact({ frequency: 1400, duration: .09, gain: .055, q: 1.6, delay: .025 });
  }

  bossWarning() {
    if (!this.canPlay('boss-warning', .4)) return;
    this.impact({ frequency: 710, duration: .48, gain: .045, q: 1.1 });
    this.tone({ hz: 82, end: 145, duration: .42, gain: .035, type: 'sawtooth' });
    this.impact({ frequency: 1550, duration: .045, gain: .035, delay: .12, q: 2 });
  }

  bossHit() {
    if (!this.canPlay('boss-hit', .25)) return;
    this.impact({ frequency: 620, duration: .25, gain: .12, q: 1.5 });
    [196, 294, 392].forEach((hz, i) => this.tone({ hz, end: hz * .96, duration: .43, gain: .045, delay: i * .035 }));
  }

  playerHit() {
    if (!this.canPlay('player-hit', .3)) return;
    this.impact({ frequency: 440, duration: .14, gain: .12, q: .8 });
    this.tone({ hz: 146, end: 62, duration: .18, gain: .06, type: 'sawtooth' });
  }

  win(final = false) {
    if (!this.canPlay('win', .8)) return;
    const notes = final ? [220, 294, 440, 587] : [220, 330, 440];
    notes.forEach((hz, index) => {
      this.tone({ hz, end: hz, duration: final ? 1.15 : .65, gain: .065, type: 'sine', delay: index * .12 });
      this.tone({ hz: hz * 2, end: hz * 1.998, duration: .32, gain: .017, type: 'triangle', delay: index * .12 });
    });
  }

  update(state = {}) {
    if (!this.context || !this.motor || this.muted || this.paused || this.destroyed) return;
    const rope = state.rope;
    const tension = clamp(state.tension ?? rope?.tension ?? 0);
    const moving = state.reeling || state.reel || 0;
    const gain = rope && moving ? .02 + tension * .025 : rope && tension > .2 ? .008 + tension * .008 : 0;
    const now = this.context.currentTime;
    this.motor.gain.gain.setTargetAtTime(gain, now, .065);
    this.motor.filter.frequency.setTargetAtTime(260 + tension * 310 + Math.abs(moving) * 90, now, .08);
  }

  stopShots() {
    for (const source of this.sources) { try { source.stop(); } catch {} }
    this.sources.clear();
  }

  destroy() {
    this.destroyed = true;
    this.stopShots();
    for (const loop of [this.wind, this.motor]) {
      try { loop?.source.stop(); } catch {}
      for (const node of [loop?.source, loop?.filter, loop?.gain]) { try { node?.disconnect(); } catch {} }
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this._visibility);
    try { this.master?.disconnect(); } catch {}
    this.context?.close().catch(() => {});
    this.context = null;
  }
}

export default GameAudio;
