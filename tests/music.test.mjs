import test from 'node:test';
import assert from 'node:assert/strict';
import { GameMusic } from '../game-music.js';

class AudioStandIn {
  constructor(source) { this.source = source; this.paused = true; this.volume = 1; this.currentTime = 0; this.readyState = 4; this.duration = 179.6; }
  addEventListener() {}
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  removeAttribute() {}
  load() {}
}

globalThis.Audio = AudioStandIn;
const settle = () => new Promise(resolve => setImmediate(resolve));
const advance = music => { for (let i = 0; i < 180; i++) music.update(1 / 60); };
const makeMusic = async () => {
  const music = new GameMusic({ volume: .32, bundled: {} });
  await music.ready;
  music.install('title', 'menu.mp3', { name: 'Menu', local: false });
  music.install('explore', 'explore.mp3', { name: 'Explore', local: false });
  return music;
};

test('soundtrack waits for a user gesture, then fades between scene tracks', async () => {
  const music = await makeMusic();
  const title = music.tracks.get('title').audio;
  const explore = music.tracks.get('explore').audio;
  advance(music);
  assert.equal(title.paused, true);
  music.unlock();
  await settle();
  advance(music);
  assert.equal(title.paused, false);
  assert.ok(Math.abs(title.volume - .32) < .001);
  music.setScene('explore');
  await settle();
  music.update(.1);
  assert.ok(title.volume > 0 && explore.volume > 0, 'both sources overlap during transition');
  advance(music);
  assert.equal(title.paused, true);
  assert.ok(Math.abs(explore.volume - .32) < .001);
  music.destroy();
});

test('pause freezes playback, while mute silences without stopping the rhythm clock', async () => {
  const music = await makeMusic();
  music.setScene('explore');
  music.unlock();
  await settle();
  advance(music);
  const audio = music.tracks.get('explore').audio;
  audio.currentTime = 37;
  music.setPaused(true);
  assert.equal(audio.paused, true);
  assert.equal(audio.volume, 0);
  assert.equal(audio.currentTime, 37);
  music.setPaused(false);
  await settle();
  advance(music);
  assert.equal(audio.paused, false);
  assert.equal(audio.currentTime, 37);
  music.setMuted(true);
  assert.equal(audio.paused, false);
  assert.equal(audio.muted, true);
  assert.equal(audio.volume, 0);
  music.destroy();
});

test('missing tracks stay silent, finale selects tension, and ending reuses the first theme without looping', async () => {
  const music = await makeMusic();
  const tension = music.install('tension', 'tension.mp3', { name: 'Tension', local: false });
  music.setScene('finale');
  music.unlock();
  await settle();
  advance(music);
  assert.equal(tension.audio.paused, false);
  assert.equal(tension.audio.loop, true);
  music.setScene('ending');
  assert.equal(music.scene, 'title');
  assert.equal(music.tracks.get('title').audio.loop, false);
  music.setScene('missing');
  advance(music);
  assert.equal(tension.audio.paused, true);
  assert.equal(music.info('missing'), null);
  music.destroy();
});

test('boss rhythm time remains continuous at a music loop and resets for a new attempt', async () => {
  const music = await makeMusic();
  const track = music.install('boss', 'boss.mp3', { name: 'Boss', local: false });
  music.setScene('boss'); music.unlock(); await settle();
  track.audio.currentTime = 179.45;
  assert.equal(music.getClock('boss').time, 179.45);
  track.audio.currentTime = .12;
  assert.ok(Math.abs(music.getClock('boss').time - 179.72) < 1e-9);
  assert.ok(Math.abs(music.getClock('boss').time - 179.72) < 1e-9, 'repeated reads must not count a loop twice');
  music.setMuted(true); track.audio.currentTime = .62;
  assert.ok(music.getClock('boss').time > 180);
  music.restart('boss');
  assert.equal(music.getClock('boss').time, 0);
  music.destroy();
});

test('previewing a track can restore the exact paused battle position', async () => {
  const music = await makeMusic();
  const track = music.install('boss', 'boss.mp3', { name: 'Boss', local: false });
  music.setScene('boss'); music.unlock(); await settle();
  track.audio.currentTime = 43.25;
  music.setPaused(true);
  const snapshot = music.capturePosition();
  music.setPaused(false);
  track.audio.currentTime = 47.4;
  music.restorePosition(snapshot);
  music.setPaused(true);
  assert.equal(music.getClock('boss').time, 43.25);
  assert.equal(track.audio.paused, true);
  await assert.rejects(music.importFile('boss', { type: 'audio/mpeg', name: 'different.mp3', size: 100 }), /전용 음악/);
  music.destroy();
});

test('non-audio and oversized files are rejected before playback or storage', async () => {
  const music = await makeMusic();
  await assert.rejects(music.importFile('title', { type: 'image/png', name: 'image.png', size: 100 }), /음악 파일/);
  await assert.rejects(music.importFile('title', { type: 'audio/mpeg', name: 'large.mp3', size: 31 * 1024 * 1024 }), /30 MB/);
  assert.equal(music.info('title').name, 'Menu');
  music.destroy();
});

test('a mechanical impact briefly makes room in the mix without restarting or seeking the beat clock', async () => {
  const music = await makeMusic();
  const track = music.install('boss', 'boss.mp3', { name: 'Boss', local: false });
  music.setScene('boss'); music.unlock(); await settle(); advance(music);
  track.audio.currentTime = 43.25;
  const normal = track.audio.volume;
  music.duck(.4);
  for (let i = 0; i < 12; i++) music.update(1 / 60);
  assert.ok(track.audio.volume < normal * .75);
  assert.equal(track.audio.currentTime, 43.25); assert.equal(track.audio.paused, false);
  advance(music); assert.ok(Math.abs(track.audio.volume - normal) < .001);
  music.destroy();
});
