import { PhysicsWorld, PHYSICS } from './game-physics.js';
import { GameRenderer } from './game-renderer.js';
import { GameAudio } from './game-audio.js';
import { LEVELS } from './levels.js';

const $ = id => document.getElementById(id);
const canvas = $('game');
const storageKey = 'brassbound.records.v1';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const bound = (value, low, high) => Math.max(low, Math.min(high, value));
const formatTime = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function readSave() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
    const records = {};
    for (const level of LEVELS) {
      const entry = stored.records?.[level.id];
      if (entry && Number.isFinite(entry.time) && entry.time > 0) records[level.id] = {
        time: entry.time,
        cores: bound(Math.floor(Number(entry.cores) || 0), 0, level.collectibles.length),
      };
    }
    return { records, current: Number.isInteger(stored.current) ? bound(stored.current, 0, LEVELS.length - 1) : null, muted: stored.muted === true };
  } catch { return { records: {}, current: null, muted: false }; }
}

const save = readSave();
function persist() { try { localStorage.setItem(storageKey, JSON.stringify(save)); } catch { /* Play remains available in private browsing. */ } }
const audio = new GameAudio({ muted: save.muted, volume: .36 });
let renderer, world, state;
let mode = 'loading', chapterIndex = 0, elapsed = 0, lastEvent = 0;
let previousFrame = 0, lastHud = '', nextAutoAim = 0, nextMissToast = 0;
let introUntil = 0, toastUntil = 0, respawnAt = 0;
let pointer = null, pointerClient = null, primaryPointer = null, grappleSource = null, jumpQueued = false;
const keys = new Set();
const touchPointers = new Map();
const touchDown = name => [...touchPointers.values()].some(value => value === name);
const screens = ['loading', 'title', 'play', 'pause', 'complete', 'ending'];

function setMode(next) {
  mode = next;
  document.body.dataset.mode = next;
  const playVisible = ['playing', 'paused', 'dying', 'complete'].includes(next);
  for (const screen of screens) $(screen + '-screen').hidden = screen === 'play' ? !playVisible : !(
    (screen === 'pause' && next === 'paused') || screen === next
  );
  if (playVisible) requestAnimationFrame(() => renderer?.resize());
}

function clearInputs() {
  keys.clear();
  jumpQueued = false;
  touchPointers.clear();
  document.querySelectorAll('[data-touch]').forEach(button => button.classList.remove('held'));
  if (primaryPointer !== null && canvas.hasPointerCapture(primaryPointer)) canvas.releasePointerCapture(primaryPointer);
  primaryPointer = null;
  grappleSource = null;
  world?.releaseGrapple(false);
}

function toast(message, duration = 2300) {
  $('game-toast').textContent = message;
  $('game-toast').classList.add('show');
  toastUntil = performance.now() + duration;
}

function updateSoundLabel() {
  $('mute-button').setAttribute('aria-pressed', String(save.muted));
  $('mute-button').setAttribute('aria-label', save.muted ? '소리 켜기' : '소리 끄기');
  $('mute-button').textContent = save.muted ? '소리 꺼짐' : '소리 켜짐';
}

function title() {
  clearInputs();
  world?.destroy();
  world = null;
  state = null;
  audio.setPaused(true);
  $('continue-button').hidden = save.current === null;
  if (save.current !== null) $('continue-button').textContent = `${String(save.current + 1).padStart(2, '0')} · 이어하기`;
  setMode('title');
}

function startChapter(index) {
  if (!renderer || !LEVELS[index]) return;
  clearInputs();
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  world?.destroy();
  chapterIndex = index;
  const level = LEVELS[index];
  world = new PhysicsWorld(window.Matter, level);
  state = world.getState();
  lastEvent = 0;
  lastHud = '';
  elapsed = 0;
  pointer = null;
  pointerClient = null;
  renderer.setLevel(level);
  save.current = index;
  persist();
  audio.setPaused(false);
  audio.unlock();
  $('chapter-number').textContent = `${String(index + 1).padStart(2, '0')} / 04`;
  $('chapter-name').textContent = level.name;
  $('chapter-objective').textContent = level.objective;
  $('intro-subtitle').textContent = level.subtitle;
  $('intro-name').textContent = level.name;
  $('intro-description').textContent = level.description;
  $('chapter-intro').classList.add('show');
  $('death-flash').classList.remove('show');
  $('game-toast').classList.remove('show');
  introUntil = performance.now() + 3100;
  nextAutoAim = 0;
  setMode('playing');
  canvas.focus({ preventScroll: true });
  updateHud();
}

function pause() {
  if (mode !== 'playing') return;
  // Keep an attached cable while paused, but never leave a held input running.
  keys.clear();
  jumpQueued = false;
  touchPointers.clear();
  document.querySelectorAll('[data-touch]').forEach(button => button.classList.remove('held'));
  const heldPointer = primaryPointer;
  primaryPointer = null;
  grappleSource = null;
  if (heldPointer !== null && canvas.hasPointerCapture(heldPointer)) canvas.releasePointerCapture(heldPointer);
  audio.setPaused(true);
  setMode('paused');
  $('resume-button').focus({ preventScroll: true });
}

function resume() {
  if (mode !== 'paused') return;
  audio.setPaused(false);
  audio.unlock();
  grappleSource = world?.rope ? 'auto' : null;
  previousFrame = performance.now();
  setMode('playing');
  canvas.focus({ preventScroll: true });
  if (world?.rope) toast('매달린 줄을 유지했습니다. E를 한 번 누르면 놓습니다.', 2400);
}

function checkpointReset() {
  if (!world) return;
  clearInputs();
  state = world.reset({ checkpoint: true });
  lastEvent = world.eventSequence;
  $('death-flash').classList.remove('show');
  audio.setPaused(false);
  audio.unlock();
  setMode('playing');
  canvas.focus({ preventScroll: true });
  toast(state.checkpoint ? '밝혀 둔 랜턴에서 다시 시작합니다.' : '다시 해볼까요. 다음 고리를 향해 뛰어 보세요.');
  updateHud();
}

function finishChapter() {
  const level = LEVELS[chapterIndex];
  const cores = state.collected.length;
  const prior = save.records[level.id];
  save.records[level.id] = { time: prior ? Math.min(prior.time, elapsed) : elapsed, cores: Math.max(prior?.cores || 0, cores) };
  save.current = Math.min(chapterIndex + 1, LEVELS.length - 1);
  persist();
  clearInputs();
  $('complete-eyebrow').textContent = `${String(chapterIndex + 1).padStart(2, '0')} / 04 · CHAMBER RESTORED`;
  $('complete-title').textContent = chapterIndex === 3 ? '태엽의 심장이 깨어났습니다.' : '시계가 한 칸 움직였습니다.';
  $('complete-description').textContent = cores === level.collectibles.length ? '흩어진 코어를 모두 되찾았습니다.' : '길이 열렸습니다. 남은 코어는 언제든 다시 찾을 수 있습니다.';
  $('result-time').textContent = formatTime(elapsed);
  $('result-cores').textContent = `${cores} / ${level.collectibles.length}`;
  $('next-button').textContent = chapterIndex === 3 ? '깨어난 도시 보기' : `${String(chapterIndex + 2).padStart(2, '0')} · 다음 방으로`;
  $('chapter-intro').classList.remove('show');
  setMode('complete');
  $('next-button').focus({ preventScroll: true });
}

function ending() {
  const total = LEVELS.reduce((sum, level) => sum + (save.records[level.id]?.cores || 0), 0);
  $('ending-cores').textContent = `${total} / 12`;
  setMode('ending');
  $('ending-replay').focus({ preventScroll: true });
}

function openChapters() {
  const list = $('chapter-list');
  list.replaceChildren();
  LEVELS.forEach((level, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chapter-row';
    const number = document.createElement('span');
    number.className = 'chapter-index';
    number.textContent = String(index + 1).padStart(2, '0');
    const copy = document.createElement('span');
    copy.className = 'chapter-copy';
    const name = document.createElement('strong');
    name.textContent = level.name;
    const subtitle = document.createElement('span');
    subtitle.textContent = level.subtitle;
    copy.append(name, subtitle);
    const record = document.createElement('span');
    record.className = 'chapter-record';
    const best = save.records[level.id];
    record.textContent = best ? `◆ ${best.cores}/3 · ${formatTime(best.time)}` : '들어가기 →';
    button.append(number, copy, record);
    button.addEventListener('click', () => startChapter(index));
    list.append(button);
  });
  $('chapters-dialog').showModal();
}

function tryAutoGrapple() {
  if (!world || mode !== 'playing' || state.rope) return;
  const player = state.player;
  const facing = (keys.has('KeyD') || keys.has('ArrowRight') || touchDown('right')) ? 1 :
    (keys.has('KeyA') || keys.has('ArrowLeft') || touchDown('left')) ? -1 : player.facing;
  const candidates = [
    ...state.anchors.map(anchor => ({ ...anchor, anchor: true })),
    ...state.bodies.filter(body => body.magnetic && !body.isStatic),
  ].map(target => {
    const distance = Math.hypot(target.x - player.x, target.y - player.y);
    const behind = (target.x - player.x) * facing < -70;
    return { target, distance, score: distance + (behind ? 330 : 0) + (target.anchor ? 0 : 150) };
  }).filter(item => item.distance < PHYSICS.grappleRange - 4).sort((a, b) => a.score - b.score);
  const target = candidates[0]?.target;
  if (target) {
    world.setGrapple(target.x, target.y);
    grappleSource = 'auto';
  }
}

function updateHud() {
  if (!state) return;
  const label = `${state.collected.length} / ${LEVELS[chapterIndex].collectibles.length}`;
  const time = formatTime(elapsed);
  const signature = `${label}:${time}`;
  if (signature !== lastHud) {
    $('core-count').textContent = label;
    $('run-time').textContent = time;
    lastHud = signature;
  }
  // Public readouts also let assistive/debugging tools inspect the live game
  // without exposing or mutating the simulation itself.
  Object.assign(canvas.dataset, {
    level: LEVELS[chapterIndex].id, phase: mode,
    playerX: Math.round(state.player.x), playerY: Math.round(state.player.y),
    grounded: state.player.grounded, rope: !!state.rope,
    collected: state.collected.length, checkpoint: state.checkpoint?.id || '',
    plateActive: state.plates.some(plate => plate.active),
    doorOpen: state.doors.some(door => door.open),
  });
}

function processEvents(now) {
  for (const event of state.events) {
    if (event.seq <= lastEvent) continue;
    lastEvent = event.seq;
    switch (event.type) {
      case 'jump': audio.jump(); renderer.burst(event.x, event.y, '#a29579', 6, .4); break;
      case 'land':
        audio.landing(event.strength);
        renderer.burst(event.x, event.y, '#a29579', 4 + Math.floor(event.strength * 8), .5);
        if (!reducedMotion && event.strength > .62) renderer.shake(2.2);
        break;
      case 'impact':
        if (event.strength > .55) renderer.burst(event.x, event.y, '#b99a66', 5, .6);
        break;
      case 'grapple': audio.grapple(); renderer.burst(event.x, event.y, '#dfc486', 9, .75); break;
      case 'release': audio.release(); break;
      case 'collect':
        audio.collect(state.collected.length);
        renderer.burst(event.x, event.y, '#a8e4cf', 18, .85);
        if (state.collected.length === LEVELS[chapterIndex].collectibles.length) toast('이 방의 코어를 모두 되찾았습니다.');
        break;
      case 'checkpoint':
        audio.checkpoint(); renderer.burst(event.x, event.y, '#e8bc72', 16, .6);
        toast('랜턴을 밝혔습니다. 여기서 다시 시작할 수 있어요.'); break;
      case 'door': audio.gate(event.open); if (event.open) toast('무게판이 눌렸습니다. 관문이 열립니다.'); break;
      case 'death':
        audio.death(); clearInputs(); setMode('dying');
        if (!reducedMotion) renderer.shake(5);
        $('death-flash').classList.add('show'); respawnAt = now + 650; break;
      case 'win': audio.win(chapterIndex === LEVELS.length - 1); finishChapter(); break;
      case 'miss':
        if (now > nextMissToast) { toast('황동 고리나 금속 상자를 가까이에서 잡아 보세요.', 1900); nextMissToast = now + 5000; }
        break;
    }
  }
}

function frame(now) {
  const dt = Math.min(.1, Math.max(0, (now - previousFrame) / 1000 || 0));
  previousFrame = now;
  if (mode === 'playing' && world) {
    if ((keys.has('KeyE') || touchDown('grapple')) && !world.rope && now > nextAutoAim) {
      tryAutoGrapple(); nextAutoAim = now + 120;
    }
    const input = {
      move: Number(keys.has('KeyD') || keys.has('ArrowRight') || touchDown('right')) - Number(keys.has('KeyA') || keys.has('ArrowLeft') || touchDown('left')),
      jump: keys.has('Space') || touchDown('jump'),
      jumpPressed: jumpQueued,
      reel: Number(keys.has('KeyW') || keys.has('ArrowUp') || touchDown('reel')) - Number(keys.has('KeyS') || keys.has('ArrowDown')),
    };
    state = world.update(dt, input);
    jumpQueued = false;
    elapsed += dt;
    processEvents(now);
    audio.update({ rope: !!state.rope, tension: state.rope?.tension || 0, reel: input.reel });
  } else if (mode === 'dying' && now >= respawnAt) checkpointReset();
  if (world && state && ['playing', 'paused', 'dying', 'complete'].includes(mode)) {
    if (pointerClient) pointer = renderer.toWorld(pointerClient.x, pointerClient.y);
    renderer.draw(state, mode === 'paused' ? 0 : dt, { pointer, mode, reducedMotion });
    updateHud();
  }
  if (now >= introUntil) $('chapter-intro').classList.remove('show');
  if (now >= toastUntil) $('game-toast').classList.remove('show');
  requestAnimationFrame(frame);
}

const gameKeys = new Set(['KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyE', 'KeyR', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if (event.code === 'Escape') {
    if (mode === 'playing') { event.preventDefault(); pause(); }
    else if (mode === 'paused') { event.preventDefault(); resume(); }
    return;
  }
  if (mode !== 'playing' || !gameKeys.has(event.code)) return;
  event.preventDefault();
  keys.add(event.code);
  if (event.code === 'Space' && !event.repeat) jumpQueued = true;
  if (event.code === 'KeyR' && !event.repeat) checkpointReset();
  if (event.code === 'KeyE' && !event.repeat) tryAutoGrapple();
});
addEventListener('keyup', event => {
  keys.delete(event.code);
  if (mode === 'playing' && event.code === 'KeyE' && grappleSource === 'auto' && !touchDown('grapple')) {
    world?.releaseGrapple(); grappleSource = null;
  }
});

canvas.addEventListener('pointermove', event => {
  pointerClient = { x: event.clientX, y: event.clientY };
  pointer = renderer?.toWorld(event.clientX, event.clientY) || null;
});
canvas.addEventListener('pointerleave', () => { if (primaryPointer === null) { pointer = null; pointerClient = null; } });
canvas.addEventListener('pointerdown', event => {
  if (mode !== 'playing' || event.button !== 0 || primaryPointer !== null) return;
  event.preventDefault();
  canvas.focus({ preventScroll: true });
  primaryPointer = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
  pointerClient = { x: event.clientX, y: event.clientY };
  pointer = renderer.toWorld(event.clientX, event.clientY);
  world.setGrapple(pointer.x, pointer.y);
  grappleSource = 'pointer';
});
function releasePointer(event) {
  if (event.pointerId !== primaryPointer) return;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  primaryPointer = null;
  if (grappleSource === 'pointer') { world?.releaseGrapple(); grappleSource = null; }
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);
canvas.addEventListener('lostpointercapture', releasePointer);
canvas.addEventListener('contextmenu', event => event.preventDefault());
canvas.addEventListener('wheel', event => {
  if (mode !== 'playing' || !world?.rope) return;
  event.preventDefault();
  world.reel(bound(-event.deltaY * .28, -50, 50));
}, { passive: false });

document.querySelectorAll('[data-touch]').forEach(button => {
  button.addEventListener('pointerdown', event => {
    if (mode !== 'playing') return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    touchPointers.set(event.pointerId, button.dataset.touch);
    button.classList.add('held');
    if (button.dataset.touch === 'jump') jumpQueued = true;
    if (button.dataset.touch === 'grapple') tryAutoGrapple();
  });
  const release = event => {
    const action = touchPointers.get(event.pointerId);
    touchPointers.delete(event.pointerId);
    if (!touchDown(button.dataset.touch)) button.classList.remove('held');
    if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
    if (mode === 'playing' && action === 'grapple' && !touchDown('grapple') && !keys.has('KeyE')) { world?.releaseGrapple(); grappleSource = null; }
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('contextmenu', event => event.preventDefault());
});

$('start-button').addEventListener('click', () => startChapter(0));
$('continue-button').addEventListener('click', () => startChapter(save.current ?? 0));
$('chapters-button').addEventListener('click', openChapters);
$('howto-button').addEventListener('click', () => $('help-dialog').showModal());
$('credits-button').addEventListener('click', () => $('credits-dialog').showModal());
$('pause-button').addEventListener('click', pause);
$('resume-button').addEventListener('click', resume);
$('restart-button').addEventListener('click', checkpointReset);
$('pause-help-button').addEventListener('click', () => $('help-dialog').showModal());
$('home-button').addEventListener('click', title);
$('replay-button').addEventListener('click', () => startChapter(chapterIndex));
$('next-button').addEventListener('click', () => chapterIndex === LEVELS.length - 1 ? ending() : startChapter(chapterIndex + 1));
$('ending-replay').addEventListener('click', () => startChapter(0));
$('ending-chapters').addEventListener('click', openChapters);
$('reload-button').addEventListener('click', () => location.reload());
$('mute-button').addEventListener('click', () => {
  save.muted = !save.muted;
  audio.unlock(); audio.setMuted(save.muted); updateSoundLabel(); persist();
});
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('resize', () => renderer?.resize());
addEventListener('pagehide', () => { clearInputs(); audio.setPaused(true); });

async function loadAssets() {
  const assets = {};
  const items = [
    ['repairer', './assets/repairer-atlas.png'],
    ['objects', './assets/objects-atlas.png'],
    ['interior', './assets/tower-interior.png'],
    ['roof', './assets/tower-roof.png'],
    ['cover', './assets/cover.png'],
  ];
  let loaded = 0;
  const progress = () => { $('loading-detail').textContent = `${++loaded} / 7 · 그림과 기계를 준비하고 있습니다`; };
  await Promise.all([
    ...items.map(async ([key, path]) => {
      const img = new Image();
      img.src = new URL(path, import.meta.url).href;
      await img.decode();
      assets[key] = img;
      progress();
    }),
    ...[['repairerMeta', './assets/repairer-atlas.json'], ['objectsMeta', './assets/objects-atlas.json']].map(async ([key, path]) => {
      const response = await fetch(new URL(path, import.meta.url));
      if (!response.ok) throw new Error(`Could not load ${path}`);
      assets[key] = await response.json();
      progress();
    }),
  ]);
  return assets;
}

try {
  if (!window.Matter) throw new Error('The physics engine did not load.');
  const assets = await loadAssets();
  renderer = new GameRenderer(canvas, assets);
  updateSoundLabel();
  title();
  previousFrame = performance.now();
  requestAnimationFrame(frame);
} catch (error) {
  console.error('BRASSBOUND could not start:', error);
  $('loading-label').textContent = '시계탑을 불러오지 못했습니다.';
  $('loading-detail').textContent = '연결을 확인한 뒤 다시 불러와 주세요.';
  $('reload-button').hidden = false;
}
