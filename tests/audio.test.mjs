import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GameAudio, FOLEY_SAMPLES } from '../game-audio.js';

// A Web Audio graph stand-in verifies lifecycle and scheduled sources without
// claiming to audition a browser's audio output. PCM assets are checked below.
class Param {
  constructor(value = 0) { this.value = value; }
  setValueAtTime(value) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
  cancelScheduledValues() {}
}
class Node {
  constructor(context, kind) {
    this.context = context; this.kind = kind; this.connections = new Set();
    for (const name of ['gain', 'frequency', 'Q', 'pan', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release']) this[name] = new Param(name === 'playbackRate' ? 1 : 0);
    context.nodes.push(this);
  }
  connect(node) { this.connections.add(node); return node; }
  disconnect() { this.connections.clear(); }
  start(time = 0) { this.startAt = time; this.context.starts.push(this); this.running = true; }
  stop(time = this.context.currentTime) { this.endAt = time; if (time <= this.context.currentTime) this.finish(); }
  finish() { this.running = false; this.onended?.(); }
}
class Context {
  constructor() { this.currentTime = 0; this.sampleRate = 22050; this.state = 'suspended'; this.nodes = []; this.starts = []; this.destination = {}; }
  createGain() { return new Node(this, 'gain'); }
  createBufferSource() { return new Node(this, 'sample'); }
  createOscillator() { return new Node(this, 'tone'); }
  createBiquadFilter() { return new Node(this, 'filter'); }
  createStereoPanner() { return new Node(this, 'panner'); }
  createDynamicsCompressor() { return new Node(this, 'compressor'); }
  createBuffer(channels, length, sampleRate) { return { duration: length / sampleRate, getChannelData: () => new Float32Array(length) }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  advance(dt) {
    this.currentTime += dt;
    for (const node of this.starts) if (node.running && !node.loop) {
      const end = node.endAt ?? node.startAt + (node.buffer?.duration || .4) / node.playbackRate.value;
      if (end <= this.currentTime) node.finish();
    }
  }
}
globalThis.AudioContext = Context;
const prepare = async () => {
  const audio = new GameAudio({ samples: false }); await audio.unlock();
  return audio;
};
const addPipeRecordings = async audio => {
  const attribution = JSON.parse(await readFile(new URL('../sfx/attribution.json', import.meta.url), 'utf8'));
  audio.sampleManifest = { metalStep: FOLEY_SAMPLES.metalStep, heavy: FOLEY_SAMPLES.heavy };
  for (const name of Object.values(audio.sampleManifest).flat()) {
    audio.sampleBuffers.set(name, { duration: attribution.files.find(file => file.file === `${name}.wav`).duration });
  }
};
const snapshot = (x = 0, grounded = true, vx = 200) => ({
  player: { x, y: 597, vx, vy: 0, grounded, groundKind: 'metal' }, time: x / 200,
  rope: { tension: .7 }, bodies: [{ id: 'cargo', kind: 'crate', x: 140, y: 580, vx: 90, vy: 0 }],
  conveyors: [{ x: 150, y: 620, speed: 140 }], lifts: [{ x: 500, y: 500, active: true, velocity: { x: 0, y: -60 } }],
  steamJets: [{ x: 700, y: 500, active: true, pressure: 1 }],
});

test('effects wait for a gesture and every transient/ambience node is disconnected on destroy', async () => {
  const audio = new GameAudio({ samples: false });
  audio.attack(); audio.update(snapshot()); assert.equal(audio.context, null);
  await audio.unlock(); const ctx = audio.context;
  audio.bossImpact(); audio.update(snapshot(), 1 / 60, { reel: 1 });
  assert.ok(ctx.starts.some(node => node.running));
  audio.destroy();
  assert.equal(ctx.state, 'closed');
  assert.ok(ctx.starts.every(node => !node.running));
  assert.ok(ctx.nodes.every(node => node.connections.size === 0));
  assert.equal(audio.sources.size, 0);
});

test('mute and pause silence pending hits and all ambience; resuming does not replay queued impacts', async () => {
  const audio = await prepare(), ctx = audio.context;
  audio.hatch(); audio.update(snapshot(), 1 / 60, { reel: 1 });
  assert.ok(audio.sources.size > 0); assert.ok([...audio.loops.values()].some(loop => loop.gain.gain.value > 0));
  audio.setPaused(true);
  assert.equal(ctx.state, 'suspended'); assert.equal(audio.master.gain.value, 0);
  assert.equal(audio.sources.size, 0); assert.ok([...audio.loops.values()].every(loop => loop.gain.gain.value === 0));
  const starts = ctx.starts.length; audio.bossImpact(); audio.setPaused(false);
  assert.equal(ctx.starts.length, starts, 'resume must not recreate queued impact sources');
  audio.update(snapshot(), 1 / 60, { reel: 1 });
  audio.setMuted(true); audio.attack(); audio.update(snapshot(10), 1 / 60, { reel: 1 });
  assert.equal(ctx.starts.length, starts); assert.equal(audio.master.gain.value, 0);
  audio.setVolume(.8); assert.equal(audio.master.gain.value, 0);
  audio.setMuted(false); assert.equal(audio.master.gain.value, .8);
  audio.destroy();
});

test('room and death transitions stop machinery but let their final one-shot finish', async () => {
  const audio = await prepare(), ctx = audio.context;
  audio.update(snapshot(), 1 / 60, { reel: 1 });
  assert.ok([...audio.loops.values()].some(loop => loop.gain.gain.value > 0));
  audio.death();
  const deathSources = [...audio.sources];
  assert.ok(deathSources.length > 0);
  audio.setAmbiencePaused(true);
  audio.update({ ...snapshot(), dead: true }, 1 / 60, { paused: false });
  assert.equal(ctx.state, 'running');
  assert.ok(deathSources.every(source => source.running));
  assert.ok([...audio.loops.values()].every(loop => loop.gain.gain.value === 0));
  ctx.advance(.4);
  assert.equal(audio.sources.size, 0, 'death finishes normally during its transition');
  audio.checkpoint();
  ctx.advance(.5);
  assert.equal(audio.sources.size, 0, 'the delayed completion note also finishes');
  audio.setAmbiencePaused(false);
  audio.update(snapshot(), 1 / 60, { reel: 1 });
  assert.ok(audio.loops.get('rope').gain.gain.value > 0);
  audio.enemyStomp({ x: 0, y: 597, kind: 'stun' });
  audio.setPaused(true);
  assert.equal(ctx.state, 'suspended');
  assert.equal(audio.sources.size, 0, 'explicit pause still cuts every effect immediately');
  audio.destroy();
});

test('pipe departure and arrival stay local, finish within 700 ms, and release their complete filtered graphs', async () => {
  const audio = await prepare(), ctx = audio.context;
  await addPipeRecordings(audio);
  audio.setEmitter({ x: 9000, y: 7000 });
  const previousEmitter = audio.emitter, pipeNodes = [], pipeSources = [];
  for (const entering of [true, false]) {
    const beforeNodes = ctx.nodes.length, beforeStarts = ctx.starts.length;
    audio.pipeTravel(entering);
    const sources = ctx.starts.slice(beforeStarts);
    assert.ok(sources.length > 0, 'both directions play even within the other direction cooldown');
    assert.ok(sources.some(source => source.buffer !== audio.noise), 'the mechanical rim uses a bundled recording');
    assert.ok(sources.every(source => source.kind !== 'tone' && !source.loop), 'pipe movement has no musical tone or persistent source');
    const end = Math.max(...sources.map(source => source.endAt ?? source.startAt + source.buffer.duration / source.playbackRate.value));
    assert.ok(end - ctx.currentTime >= .5 && end - ctx.currentTime <= .7, `pipe effect lasts ${end - ctx.currentTime}s`);
    assert.equal(audio.emitter, previousEmitter, 'changing room coordinates must not change the next world emitter');
    const nodes = ctx.nodes.slice(beforeNodes);
    assert.ok(nodes.some(node => node.kind === 'filter' && node.type === 'lowpass'), 'recorded metal is softened inside the pipe');
    assert.ok(nodes.filter(node => node.kind === 'panner').every(node => node.pan.value === 0), 'stale world coordinates cannot pan the transition away');
    const count = ctx.starts.length;
    audio.pipeTravel(entering);
    assert.equal(ctx.starts.length, count, 'a repeated animation callback cannot stack the same departure or arrival');
    pipeNodes.push(...nodes); pipeSources.push(...sources);
  }
  assert.equal(audio.loops.size, 6);
  ctx.advance(.71);
  assert.ok(pipeSources.every(source => !source.running));
  assert.equal(audio.sources.size, 0); assert.equal(audio.voiceNodes.size, 0);
  assert.ok(pipeNodes.every(node => node.connections.size === 0), 'sample filters and scheduled rim sources must disconnect on natural completion');
  audio.destroy();
});

test('pipe effects obey gesture, mute and pause gating without replaying a delayed arrival rim', async () => {
  const audio = new GameAudio({ samples: false });
  audio.pipeTravel(); assert.equal(audio.context, null);
  await audio.unlock(); await addPipeRecordings(audio);
  const ctx = audio.context;
  audio.update(snapshot(), 0);
  audio.setAmbiencePaused(true);
  audio.pipeTravel(false);
  const shots = [...audio.sources], nodes = shots.flatMap(source => [source, ...audio.voiceNodes.get(source)]);
  assert.ok(shots.some(source => source.startAt > ctx.currentTime), 'arrival schedules a rim contact after the air movement begins');
  assert.ok([...audio.loops.values()].every(loop => loop.gain.gain.value === 0), 'passage mode allows only its transient movement sound');
  audio.setPaused(true);
  assert.equal(audio.sources.size, 0); assert.equal(audio.voiceNodes.size, 0);
  assert.ok(shots.every(source => !source.running));
  assert.ok(nodes.every(node => node.connections.size === 0));
  const starts = ctx.starts.length;
  audio.pipeTravel(true); audio.setPaused(false);
  assert.equal(ctx.starts.length, starts, 'resume cannot replay the scheduled rim');
  audio.setMuted(true); audio.pipeTravel(true); audio.pipeTravel(false);
  audio.setMuted(false);
  assert.equal(ctx.starts.length, starts, 'unmuting cannot queue a previously muted movement');
  ctx.advance(.8);
  audio.sampleBuffers.clear();
  audio.pipeTravel(true);
  assert.ok(audio.sources.size > 0, 'filtered mechanical fallback still plays while recordings load');
  ctx.advance(.71);
  assert.equal(audio.sources.size, 0, 'fallback voices have the same bounded lifetime');
  audio.destroy(); audio.pipeTravel();
  assert.equal(audio.context, null);
});

test('physical collisions and stomps remain spatial, rate limited, and within the voice budget', async () => {
  const audio = await prepare(), ctx = audio.context;
  audio.update(snapshot(), 0);
  audio.materialImpact({ x: 0, y: 597, strength: .08 });
  assert.equal(audio.sources.size, 0, 'resting contacts must not chatter');
  audio.materialImpact({ x: 120, y: 597, strength: 1.1, bodyKind: 'crate' });
  const firstCount = ctx.starts.length;
  assert.ok(audio.sources.size > 0);
  audio.materialImpact({ x: 120, y: 597, strength: 1.1 });
  assert.equal(ctx.starts.length, firstCount, 'contacts in one frame share a short cooldown');
  ctx.advance(.08);
  audio.materialImpact({ x: 4000, y: 597, strength: 1.1 });
  audio.enemyStomp({ x: 4000, y: 597, kind: 'kill' });
  assert.equal(ctx.starts.length, firstCount, 'offscreen distant impacts remain silent');
  for (let i = 0; i < 90; i++) {
    ctx.advance(.08);
    audio.materialImpact({ x: 120, y: 597, strength: 1.4, bodyKind: i % 2 ? 'plank' : 'crate' });
    audio.enemyStomp({ x: 120, y: 597, kind: i % 2 ? 'stun' : 'kill' });
    assert.ok(audio.sources.size <= 24);
  }
  audio.setMuted(true);
  const mutedCount = ctx.starts.length;
  ctx.advance(.2);
  audio.materialImpact({ strength: 1.4 }); audio.enemyStomp({ kind: 'kill' });
  assert.equal(ctx.starts.length, mutedCount);
  audio.destroy();
});

test('distance controls attenuation and stereo direction for the same metal hit', async () => {
  const audio = await prepare(); audio.update(snapshot(), 0, { listenerX: 100, listenerY: 597, width: 800 });
  const near = audio.spatial({ x: 120, y: 597 }), right = audio.spatial({ x: 700, y: 597 }), left = audio.spatial({ x: -500, y: 597 });
  assert.ok(near.gain > right.gain * 2);
  assert.ok(right.pan > .5 && left.pan < -.5);
  assert.equal(audio.spatial({ x: 3000, y: 597 }).gain, 0);
  audio.setEmitter({ x: 700, y: 597 }); audio.metalHit();
  assert.ok(audio.context.nodes.some(node => node.kind === 'panner' && node.pan.value > .5));
  audio.destroy();
});

test('footsteps follow ground travel, never stationary time, flight, or teleport distance', async () => {
  const audio = await prepare(), ctx = audio.context; let hits = 0;
  audio.footstep = () => { hits++; };
  for (let i = 0; i < 40; i++) { ctx.advance(1 / 60); audio.update(snapshot(0), 1 / 60); }
  assert.equal(hits, 0);
  for (let i = 1; i <= 120; i++) { ctx.advance(1 / 60); audio.update(snapshot(i * 200 / 60), 1 / 60); }
  assert.ok(hits >= 6 && hits <= 7, `400px should match roughly seven contacts in the sprite's run cycle, got ${hits}`);
  const groundedHits = hits;
  for (let i = 1; i <= 60; i++) { ctx.advance(1 / 60); audio.update(snapshot(400 + i * 4, false), 1 / 60); }
  audio.update(snapshot(3000), 1 / 60); audio.update(snapshot(3000), 1 / 60);
  assert.equal(hits, groundedHits);
  audio.destroy();
});

test('dense combat respects the voice cap and removing moving machinery fades its loop target to zero', async () => {
  const audio = await prepare(), ctx = audio.context;
  for (let i = 0; i < 80; i++) {
    ctx.advance(.08); audio.bossImpact(); audio.shot(); audio.metalHit(); audio.attack(); audio.pipeTravel(i % 2 === 0);
    assert.ok(audio.sources.size <= 24);
  }
  assert.ok(audio.sources.size <= 24); assert.equal(audio.loops.size, 6);
  audio.update(snapshot(), 1 / 60, { reel: 1 });
  assert.ok(audio.loops.get('lift').gain.gain.value > 0);
  assert.ok(audio.loops.get('scrape').gain.gain.value > 0);
  audio.update({ player: snapshot().player, time: 1 }, 1 / 60);
  for (const kind of ['lift', 'belt', 'steam', 'scrape', 'rope']) assert.equal(audio.loops.get(kind).gain.gain.value, 0);
  audio.destroy();
});

test('all bundled Foley references are actual short mono PCM WAV recordings with attribution', async () => {
  const names = [...new Set(Object.values(FOLEY_SAMPLES).flat())];
  const attribution = JSON.parse(await readFile(new URL('../sfx/attribution.json', import.meta.url), 'utf8'));
  assert.equal(attribution.license, 'CC0 1.0'); assert.equal(names.length, 18);
  for (const name of names) {
    const bytes = await readFile(new URL(`../sfx/${name}.wav`, import.meta.url));
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF'); assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
    assert.ok(bytes.length > 4000 && bytes.length < 80000);
    assert.ok(attribution.files.some(file => file.file === `${name}.wav` && file.duration > .05 && file.peak > .1));
  }
});
