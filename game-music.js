// Four original Suno tracks supplied by 강서준 / Joy K.
// Playback gains match integrated loudness without rewriting the supplied MP3s.
export const MUSIC_SCENES = {
  title: '처음 화면 · 입구 · 저울의 방',
  explore: '진자의 회랑 · 운송로 · 주조소',
  tension: '증기기관실 · 관측실 · 마지막 태엽',
  boss: '최종 보스전',
};
export const BUNDLED_TRACKS = {
  title: './music/tower.mp3', explore: './music/works.mp3',
  tension: './music/pressure.mp3', boss: './music/boss.mp3',
};
const TRACK_GAIN = { title: .7816, explore: .7516, tension: .6974, boss: .5662 };
const TRACK_NAMES = {
  title: 'The Sleeping Tower', explore: 'The Sleeping Tower (1)',
  tension: 'The Sleeping Tower (2)', boss: 'The Sleeping Tower (BOSS)',
};
const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));
const AUDIO_FILE = /\.(mp3|wav|ogg|m4a|aac|flac|webm)$/i;

export class GameMusic {
  constructor({ muted = false, volume = .32, bundled = BUNDLED_TRACKS } = {}) {
    this.muted = muted;
    this.volume = clamp(volume);
    this.scene = 'title';
    this.paused = false;
    this.unlocked = false;
    this.tracks = new Map();
    this.db = null;
    this.onchange = () => {};
    this.duckRemaining = 0;
    this.duckLevel = 1;
    this.bundled = bundled;
    for (const [key, source] of Object.entries(bundled)) {
      if (source) this.install(key, new URL(source, import.meta.url).href, { name: TRACK_NAMES[key] || MUSIC_SCENES[key], local: false, gain: TRACK_GAIN[key] || 1 });
    }
    this.ready = this.restore();
  }

  async restore() {
    try {
      this.db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('brassbound.soundtrack', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('tracks', { keyPath: 'key' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Audio storage is busy.'));
      });
      const rows = await new Promise((resolve, reject) => {
        const request = this.db.transaction('tracks').objectStore('tracks').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const row of rows) {
        if (!(row.key in MUSIC_SCENES) || row.key === 'boss' || !(row.blob instanceof Blob)) continue;
        this.install(row.key, URL.createObjectURL(row.blob), { name: row.name, local: true });
      }
    } catch { /* Music still works for this visit if private storage is unavailable. */ }
    this.sync();
    this.onchange();
  }

  install(key, source, { name, local, gain = 1 }) {
    const previous = this.tracks.get(key);
    if (previous) this.dispose(previous);
    const audio = new Audio(source);
    audio.preload = 'metadata';
    audio.loop = true;
    audio.volume = 0;
    audio.muted = this.muted;
    if (typeof document !== 'undefined') {
      audio.hidden = true;
      audio.dataset.soundtrack = key;
      audio.setAttribute('aria-hidden', 'true');
      document.body.append(audio);
    }
    const track = { audio, name, source, local, gain, level: 0, failed: false, pending: false, blocked: false, loops: 0, lastPosition: 0 };
    audio.addEventListener('error', () => {
      track.failed = true;
      audio.pause();
      this.onchange();
    });
    this.tracks.set(key, track);
    return track;
  }

  async importFile(key, file) {
    if (!(key in MUSIC_SCENES)) throw new Error('곡을 넣을 장면을 선택해 주세요.');
    if (key === 'boss') throw new Error('보스전은 공격 박자에 맞춘 전용 음악을 사용합니다.');
    if (!file || !(file.type.startsWith('audio/') || AUDIO_FILE.test(file.name))) throw new Error('MP3, WAV 등 음악 파일을 선택해 주세요.');
    if (!file.size || file.size > 30 * 1024 * 1024) throw new Error('30 MB 이하의 음악 파일을 선택해 주세요. MP3를 권장합니다.');
    await this.ready;
    const source = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('음악을 읽는 데 시간이 걸립니다. MP3 파일로 다시 시도해 주세요.')), 12000);
        probe.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
        probe.onerror = () => { clearTimeout(timer); reject(new Error('이 브라우저에서 재생할 수 없는 파일입니다. MP3로 다시 저장해 주세요.')); };
        probe.src = source;
      });
    } catch (error) {
      URL.revokeObjectURL(source);
      throw error;
    } finally {
      probe.onloadedmetadata = null;
      probe.onerror = null;
      probe.removeAttribute('src');
      probe.load();
    }
    this.install(key, source, { name: file.name, local: true });
    let saved = false;
    if (this.db) {
      try {
        await this.transaction(store => store.put({ key, blob: file, name: file.name }));
        saved = true;
      } catch { /* Storage quota must not stop a valid file playing. */ }
    }
    this.sync();
    this.onchange();
    return { saved };
  }

  transaction(action) {
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction('tracks', 'readwrite');
      action(transaction.objectStore('tracks'));
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  }

  async remove(key) {
    await this.ready;
    if (this.db) await this.transaction(store => store.delete(key));
    const track = this.tracks.get(key);
    if (track) this.dispose(track);
    this.tracks.delete(key);
    if (this.bundled[key]) this.install(key, new URL(this.bundled[key], import.meta.url).href, { name: TRACK_NAMES[key] || MUSIC_SCENES[key], local: false, gain: TRACK_GAIN[key] || 1 });
    this.sync();
    this.onchange();
  }

  info(key) {
    const track = this.tracks.get(key);
    return track ? { name: track.name, local: track.local, failed: track.failed } : null;
  }

  unlock() { this.unlocked = true; this.sync(); }
  setScene(scene) {
    this.scene = scene === 'finale' ? 'tension' : scene === 'ending' ? 'title' : scene;
    for (const [key, track] of this.tracks) track.audio.loop = !(scene === 'ending' && key === 'title');
    this.sync();
  }
  setVolume(volume) { this.volume = clamp(volume); this.sync(); }
  setMuted(muted) {
    this.muted = !!muted;
    for (const track of this.tracks.values()) {
      track.audio.muted = this.muted;
      if (this.muted) { track.level = 0; track.audio.volume = 0; }
    }
    this.sync();
  }
  setPaused(paused) {
    this.paused = !!paused;
    if (this.paused) this.silence();
    else this.sync();
  }

  sync() {
    if (!this.unlocked || this.paused) return;
    const track = this.tracks.get(this.scene);
    if (!track || track.failed || track.pending || !track.audio.paused) return;
    track.pending = true;
    Promise.resolve(track.audio.play()).then(() => { track.blocked = false; }).catch(() => {
      track.blocked = true;
    }).finally(() => { track.pending = false; });
  }

  update(dt) {
    const active = this.unlocked && !this.paused;
    const blend = 1 - Math.exp(-Math.min(.1, dt) * 3.4);
    this.duckRemaining = Math.max(0, this.duckRemaining - Math.max(0, dt));
    const duckTarget = this.duckRemaining > 0 ? .62 : 1;
    this.duckLevel += (duckTarget - this.duckLevel) * (1 - Math.exp(-Math.min(.1, dt) * (duckTarget < this.duckLevel ? 24 : 5)));
    for (const [key, track] of this.tracks) {
      const selected = active && key === this.scene && !track.failed;
      const target = selected && !this.muted ? this.volume * track.gain : 0;
      track.level += (target - track.level) * blend;
      track.audio.volume = clamp(track.level * this.duckLevel);
      if (!selected && track.level < .002) { track.level = 0; track.audio.volume = 0; track.audio.pause(); }
      this.readPosition(track);
    }
  }

  duck(seconds = .35) { this.duckRemaining = Math.max(this.duckRemaining, Math.min(2, Math.max(0, seconds))); }

  readPosition(track) {
    const position = Number(track.audio.currentTime) || 0;
    if (track.audio.loop && position < track.lastPosition - 1) track.loops++;
    track.lastPosition = position;
    return position + track.loops * (Number.isFinite(track.audio.duration) ? track.audio.duration : 0);
  }

  getClock(key = this.scene) {
    const track = this.tracks.get(key);
    if (!track || track.failed || track.blocked) return null;
    const time = this.readPosition(track);
    return { time, position: track.lastPosition, ready: track.audio.readyState >= 2, playing: !track.audio.paused, local: track.local };
  }

  restart(key = this.scene) {
    const track = this.tracks.get(key);
    if (!track) return;
    track.loops = 0;
    track.lastPosition = 0;
    try { track.audio.currentTime = 0; } catch {}
    this.sync();
  }

  capturePosition() {
    const track = this.tracks.get(this.scene);
    if (!track) return null;
    this.readPosition(track);
    return { key: this.scene, source: track.source, position: track.lastPosition, loops: track.loops };
  }

  restorePosition(snapshot) {
    const track = snapshot && this.tracks.get(snapshot.key);
    if (!track || track.source !== snapshot.source) return;
    track.loops = snapshot.loops;
    track.lastPosition = snapshot.position;
    try { track.audio.currentTime = snapshot.position; } catch {}
  }

  silence() {
    for (const track of this.tracks.values()) {
      track.level = 0;
      track.audio.volume = 0;
      track.audio.pause();
    }
  }

  dispose(track) {
    track.audio.pause();
    track.audio.removeAttribute('src');
    track.audio.load();
    track.audio.remove?.();
    if (track.local) URL.revokeObjectURL(track.source);
  }

  destroy() {
    this.silence();
    for (const track of this.tracks.values()) this.dispose(track);
    this.tracks.clear();
    this.db?.close();
  }
}
