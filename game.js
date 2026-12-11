import { PhysicsWorld, PHYSICS } from './game-physics.js?v=5.5.0';
import { GameRenderer } from './game-renderer.js?v=5.5.0';
import { GameAudio } from './game-audio.js?v=5.5.0';
import { GameMusic } from './game-music.js?v=5.1.0';
import { LEVELS } from './levels.js?v=5.3.1';
import { BONUS_ROOMS } from './bonus-rooms.js?v=5.3.1';
import { normaliseRunState } from './game-run.js?v=5.1.0';
import { normaliseDifficulty } from './game-difficulty.js?v=5.1.0';
import { sampleDoorTransit } from './game-transitions.js?v=5.3.1';
import { getEndingFrame, ENDING_CREDITS_START, ENDING_DURATION, ENDING_REPAIR_START, ENDING_REPAIR_CUES, ENDING_EXTERIOR_CUES } from './game-ending.js?v=5.5.0';
import { createEscapeLevel } from './game-escape.js?v=5.5.0';

const $ = id => document.getElementById(id);
const canvas = $('game');
const ordinaryCanvasInstructions = canvas.getAttribute('aria-label');
const storageKey = 'brassbound.records.v5';
const LAST_CHAPTER = LEVELS.length - 1;
let reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarsePointer = matchMedia('(pointer: coarse)');
const bound = (value, low, high) => Math.max(low, Math.min(high, value));
const formatTime = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function readSave() {
  try {
    const currentSave = localStorage.getItem(storageKey);
    const stored = JSON.parse(currentSave || '{}') || {};
    // Combat changes route times. Keep earlier records untouched;
    // carry forward the selected chapter and sound preferences only.
    const previousV4 = currentSave ? null : JSON.parse(localStorage.getItem('brassbound.records.v4') || 'null');
    const previousV3 = currentSave || previousV4 ? null : JSON.parse(localStorage.getItem('brassbound.records.v3') || 'null');
    const previousV2 = currentSave || previousV3 ? null : JSON.parse(localStorage.getItem('brassbound.records.v2') || 'null');
    const previousV1 = currentSave || previousV3 || previousV2 ? null : JSON.parse(localStorage.getItem('brassbound.records.v1') || '{}');
    const previous = previousV4 || previousV3 || previousV2 || previousV1;
    const oldId = previousV4?.currentId || (previousV4 && LEVELS[previousV4.current]?.id) || previousV3?.currentId || (previousV3 && LEVELS[previousV3.current]?.id) || previousV2?.currentId || (previousV2 && ['gatehouse', 'counterweight', 'pendulums', 'freight', 'boiler', 'heart', 'engine'][previousV2.current]) || ['gatehouse', 'counterweight', 'pendulums', 'heart'][previousV1?.current];
    const currentId = stored.currentId || oldId;
    const currentIndex = LEVELS.findIndex(level => level.id === currentId);
    const records = {};
    for (const level of LEVELS) {
      const entry = stored.records?.[level.id];
      if (entry && Number.isFinite(entry.time) && entry.time > 0) records[level.id] = {
        time: entry.time,
        cores: bound(Math.floor(Number(entry.cores) || 0), 0, level.collectibles.length),
      };
    }
    const current = currentIndex >= 0 ? currentIndex : Number.isInteger(stored.current) ? bound(stored.current, 0, LAST_CHAPTER) : null;
    const preferences = currentSave ? stored : previous;
    return { records, current, currentId: current === null ? null : LEVELS[current].id,
      difficulty: normaliseDifficulty(stored.difficulty), reducedMotion: stored.reducedMotion, showHints: stored.showHints !== false,
      muted: (currentSave ? stored.muted : previous?.muted) === true,
      journey: stored.journey && LEVELS.some(level => level.id === stored.journey.levelId) ? stored.journey : null,
      sfxVolume: Number.isFinite(preferences?.sfxVolume) ? bound(preferences.sfxVolume, 0, 1) : .72,
      musicVolume: Number.isFinite(preferences?.musicVolume) ? bound(preferences.musicVolume, 0, 1) : .28 };
  } catch { return { records: {}, current: null, currentId: null, journey: null, difficulty: 'normal', muted: false, sfxVolume: .72, musicVolume: .28 }; }
}

const save = readSave();
if (typeof save.reducedMotion === 'boolean') reducedMotion = save.reducedMotion;
function persist() { try { localStorage.setItem(storageKey, JSON.stringify(save)); } catch { /* Play remains available in private browsing. */ } }
const audio = new GameAudio({ muted: save.muted, volume: save.sfxVolume });
const music = new GameMusic({ muted: save.muted, volume: save.musicVolume });
let renderer, world, state;
let mode = 'loading', chapterIndex = 0, elapsed = 0, lastEvent = 0;
let previousFrame = 0, lastHud = '', nextAutoAim = 0;
let lastTimingSample = 0;
let respawnAt = 0;
let pointer = null, pointerClient = null, primaryPointer = null, grappleSource = null, jumpQueued = false, interactQueued = false;
let attackQueued = false, dashQueued = false;
let queuedAttackFacing = null;
let attackPointer = null;
let sectionIndex = -1, hurtUntil = 0;
let repairQueued = false, pipeQueued = false, practiceMode = false, roomParent = null, pendingRoom = null;
let pipeTransit = null, pausedMode = 'playing';
let doorTransit = null, endingElapsed = 0, endingFrame = null, endingScene = '';
let collapsePrelude = null, escapeContext = null;
let noticeUntil = 0, workshopSignature = '';
let cinematicKey = '';
const roomWorlds = new Map();
const keys = new Set();
const touchPointers = new Map();
const touchQueueOwners = new Map();
const touchDown = name => [...touchPointers.values()].some(value => value === name);
const screens = ['loading', 'title', 'play', 'pause', 'ending'];

function setMode(next) {
  mode = next;
  document.body.dataset.mode = next;
  updatePresentationReadout();
  const inEnding = next === 'ending' || (next === 'paused' && pausedMode === 'ending');
  document.body.dataset.ending = String(inEnding);
  document.body.dataset.escape = String(!!world?.level.escape || !!collapsePrelude);
  const playVisible = ['playing', 'paused', 'dying', 'travel', 'passage', 'collapse', 'ending'].includes(next);
  for (const screen of screens) $(screen + '-screen').hidden = screen === 'play' ? !playVisible : !(
    (screen === 'pause' && next === 'paused') || screen === next
  );
  $('play-screen').inert = next === 'paused' || next === 'ending';
  if (playVisible) requestAnimationFrame(() => renderer?.resize());
  audio.setAmbiencePaused(['dying', 'travel', 'passage', 'collapse', 'ending'].includes(next));
  if (next === 'paused') {
    $('pause-location').textContent = inEnding ? (endingFrame?.scene === 'credits' ? '제작진' : '에필로그') : world?.level.name || '';
    $('restart-button').disabled = pausedMode !== 'playing' || !!state?.inputLocked;
    $('pause-workshop-button').disabled = pausedMode !== 'playing' || !!state?.inputLocked || !!world?.level.escape;
    $('restart-button').textContent = world?.level.escape ? '탈출 다시 시작' : '랜턴에서 다시 시작';
    storeJourney();
  }
  syncMusic();
}

function syncMusic() {
  const inEnding = mode === 'ending' || (mode === 'paused' && pausedMode === 'ending');
  const scene = mode === 'title' ? 'title' : inEnding ? (endingElapsed < ENDING_EXTERIOR_CUES.depart ? 'tension' : 'ending') : collapsePrelude || world?.level.escape ? 'tension' : state?.boss?.defeated ? 'ending' : LEVELS[chapterIndex].music || 'explore';
  music.setScene(scene);
  music.setPaused(document.hidden || mode === 'paused' || mode === 'loading');
}

function clearInputs() {
  world?.clearInputState?.();
  keys.clear();
  jumpQueued = false;
  interactQueued = false;
  pipeQueued = false;
  attackQueued = false;
  queuedAttackFacing = null;
  dashQueued = false;
  repairQueued = false;
  const heldTouches = [...touchPointers.keys()];
  touchPointers.clear(); touchQueueOwners.clear();
  document.querySelectorAll('[data-touch]').forEach(button => {
    button.classList.remove('held');
    for (const id of heldTouches) if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
  });
  for (const id of new Set([primaryPointer, attackPointer])) if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  primaryPointer = null;
  attackPointer = null;
  grappleSource = null;
  world?.releaseGrapple(false);
}

function announce(message) {
  $('game-toast').textContent = message;
}

function clearNotice() {
  noticeUntil = 0;
  $('field-notice').textContent = '';
  $('field-notice').classList.remove('visible');
  $('game-toast').textContent = '';
}

// Keep resources and the reached boss phase durable without inventing a new
// checkpoint at an arbitrary position. A death always saves a fresh map entry.
function storeJourney({ afterDeath = false } = {}) {
  if (!world || practiceMode || !save.journey || world.won || collapsePrelude) return;
  const run = world.exportRunState();
  if (world.dead && !afterDeath) return;
  if (afterDeath) run.hp = run.maxHp / 2;
  if (world.level.escape) {
    save.journey = { levelId: LEVELS[LAST_CHAPTER].id, stage: 'escape', runState: run,
      checkpoint: null, elapsed, completionCores: escapeContext?.cores || 0 };
    persist();
    return;
  }
  const mainWorld = roomParent?.world || world;
  const checkpoint = afterDeath && !roomParent ? null : mainWorld.exportCheckpoint();
  if (checkpoint) checkpoint.runState = normaliseRunState(run);
  save.journey = { levelId: LEVELS[chapterIndex].id, runState: run, checkpoint, elapsed };
  persist();
}

function refreshDifficulty() {
  const labels = { easy: '쉬움', normal: '보통', hard: '어려움' };
  const descriptions = {
    easy: '피해가 줄고, 반격할 틈이 넉넉합니다.',
    normal: '피해량과 반격 시간이 기본값입니다.',
    hard: '짧은 빈틈을 읽고 정확하게 반격해야 합니다.',
  };
  document.querySelectorAll('[data-difficulty]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.difficulty === save.difficulty));
  });
  $('difficulty-description').textContent = descriptions[save.difficulty];
  const continuing = save.journey?.runState?.difficulty || 'normal';
  const current = LEVELS.find(level => level.id === save.journey?.levelId);
  $('continue-detail').textContent = current ? `${save.journey?.stage === 'escape' ? '시계탑 탈출' : current.name} · ${labels[normaliseDifficulty(continuing)]}` : '';
  $('practice-difficulty').value = save.difficulty;
}

function renderWorkshop() {
  if (!world || !state) return;
  const shop = state.shop || world.getShopState?.();
  if (!shop) return;
  const signature = JSON.stringify(shop);
  if (signature === workshopSignature) return;
  workshopSignature = signature;
  const focusedItem = document.activeElement?.dataset?.shopItem;
  $('workshop-parts').textContent = shop.parts;
  $('workshop-list').replaceChildren(...shop.items.map(item => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'workshop-item';
    button.dataset.shopItem = item.id;
    button.disabled = !item.canBuy;
    button.setAttribute('aria-label', `${item.label} · 부품 ${item.cost}개${item.reason ? ` · ${item.reason}` : ''}`);
    const copy = document.createElement('span');
    const name = document.createElement('strong'); name.textContent = item.label;
    const detail = document.createElement('small'); detail.textContent = item.description;
    copy.append(name, detail);
    const price = document.createElement('span'); price.className = 'workshop-price'; price.textContent = `부품 ${item.cost}`;
    button.append(copy, price);
    button.addEventListener('click', () => {
      const result = world.purchaseUpgrade(item.id);
      if (!result.ok) { $('workshop-message').textContent = result.reason; return; }
      state = world.getState();
      storeJourney(); renderWorkshop(); updateHud();
      $('workshop-message').textContent = item.id === 'heart' ? `최대 체력 ${state.combat.maxHp}칸.` : `${item.label} 1개를 챙겼습니다.`;
      audio.unlock(); audio.reward(item.id === 'capacitor' ? 'capacitor' : 'repair');
    });
    return button;
  }));
  if (focusedItem && $('workshop-dialog').open) {
    const replacement = [...$('workshop-list').children].find(button => button.dataset.shopItem === focusedItem && !button.disabled);
    (replacement || $('workshop-title')).focus({ preventScroll: true });
  }
}

function openWorkshop() {
  if (!['playing', 'paused'].includes(mode) || state?.inputLocked || world?.level.escape || (mode === 'paused' && pausedMode !== 'playing')) return;
  if (mode === 'playing') pause();
  renderWorkshop();
  $('workshop-dialog').showModal();
  $('workshop-title').focus({ preventScroll: true });
}

function updateSoundLabel() {
  $('mute-button').setAttribute('aria-pressed', String(save.muted));
  $('mute-button').setAttribute('aria-label', save.muted ? '소리 켜기' : '소리 끄기');
  $('mute-button').textContent = save.muted ? '소리 꺼짐' : '소리 켜짐';
  $('music-toggle').setAttribute('aria-pressed', String(!save.muted));
  $('sound-state').textContent = save.muted ? '꺼짐' : '켜짐';
}

function title() {
  clearInputs();
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  disposeWorlds();
  world = null;
  state = null;
  document.body.dataset.encounter = 'false';
  document.body.dataset.cinematic = 'false';
  cinematicKey = '';
  audio.setPaused(true);
  $('continue-button').hidden = !save.journey;
  refreshDifficulty();
  setMode('title');
  (save.journey ? $('continue-button') : $('start-button')).focus({ preventScroll: true });
}

function disposeWorlds() {
  for (const cached of roomWorlds.values()) cached.destroy();
  roomWorlds.clear();
  roomParent?.world.destroy();
  roomParent = null; pendingRoom = null; pipeTransit = null;
  doorTransit = null; endingFrame = null; endingElapsed = 0; endingScene = '';
  collapsePrelude = null; escapeContext = null;
  world?.destroy();
}

function startChapter(index, { runState, practice = false, resumeSave = false, arrival = false } = {}) {
  if (!renderer || !LEVELS[index]) return;
  if (resumeSave && save.journey?.levelId === LEVELS[LAST_CHAPTER].id && save.journey.stage === 'escape') {
    startEscape({ resumeSave: true, practice: false });
    return;
  }
  clearInputs();
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  disposeWorlds();
  practiceMode = practice;
  chapterIndex = index;
  const level = LEVELS[index];
  const savedJourney = resumeSave && save.journey?.levelId === level.id ? save.journey : null;
  const resources = savedJourney?.runState || runState;
  const entry = normaliseRunState({ ...resources, difficulty: resources?.difficulty || save.difficulty });
  world = new PhysicsWorld(window.Matter, level, { runState: entry, difficulty: entry.difficulty });
  if (savedJourney?.checkpoint) world.restoreCheckpoint(savedJourney.checkpoint);
  const arrivalDoor = arrival ? world.arriveAtEntrance() : null;
  state = world.getState();
  lastEvent = 0;
  lastHud = '';
  elapsed = savedJourney?.checkpoint && Number.isFinite(savedJourney.elapsed) ? Math.max(0, savedJourney.elapsed) : 0;
  sectionIndex = -1;
  pointer = null;
  pointerClient = null;
  renderer.resetGuidance?.(level.id);
  renderer.setLevel(level);
  renderer.snapTo?.(state.player);
  if (!practiceMode) {
    save.current = index;
    save.currentId = level.id;
    save.journey = { levelId: level.id, runState: entry, checkpoint: savedJourney?.checkpoint || null, elapsed };
    persist();
  }
  audio.setPaused(false);
  audio.unlock();
  if (level.boss) music.restart('boss');
  music.unlock();
  $('chapter-number').textContent = `${String(index + 1).padStart(2, '0')} / ${String(LEVELS.length).padStart(2, '0')}`;
  $('chapter-name').textContent = level.name;
  $('chapter-objective').textContent = level.objective;
  $('death-flash').classList.remove('show');
  $('game-toast').textContent = '';
  $('field-notice').classList.remove('visible');
  workshopSignature = ''; $('workshop-message').textContent = '';
  nextAutoAim = 0;
  if (arrivalDoor) {
    doorTransit = sampleDoorTransit({ stage: 'exit', elapsed: 0, door: arrivalDoor, fromX: state.player.x, fromY: state.player.y, facing: 1 });
    setMode('travel');
  } else setMode('playing');
  canvas.focus({ preventScroll: true });
  updateHud();
}

// Boss victory is durable before the tower gives way. The escape is a
// transient final sequence, not a tenth chapter or a second boss attempt.
function beginCollapse() {
  if (collapsePrelude || world?.level.escape || mode !== 'playing' || chapterIndex !== LAST_CHAPTER || !state?.boss?.defeated) return false;
  const run = world.exportRunState();
  run.hp = Math.max(run.hp, run.maxHp / 2);
  escapeContext = { runState: run, cores: state.collected.length, elapsed };
  if (!practiceMode) {
    save.current = LAST_CHAPTER; save.currentId = LEVELS[LAST_CHAPTER].id;
    save.journey = { levelId: save.currentId, stage: 'escape', runState: run, checkpoint: null, elapsed, completionCores: escapeContext.cores };
    persist();
  }
  clearInputs(); clearNotice();
  collapsePrelude = { elapsed: 0, duration: 2.4 };
  music.restart('tension');
  setMode('collapse');
  return true;
}

function advanceCollapse(dt) {
  if (mode !== 'collapse' || !collapsePrelude || document.hidden) return;
  collapsePrelude.elapsed = Math.min(collapsePrelude.duration, collapsePrelude.elapsed + Math.max(0, dt));
  if (collapsePrelude.elapsed < collapsePrelude.duration) return;
  startEscape({ runState: escapeContext.runState, practice: practiceMode, arrival: true,
    inheritedElapsed: escapeContext.elapsed, completionCores: escapeContext.cores, fromBoss: true });
}

function startEscape({ runState, practice = false, resumeSave = false, arrival = false, inheritedElapsed = 0, completionCores = 0, fromBoss = false } = {}) {
  if (!renderer) return;
  const savedJourney = resumeSave && save.journey?.stage === 'escape' && save.journey.levelId === LEVELS[LAST_CHAPTER].id ? save.journey : null;
  const resources = savedJourney?.runState || runState;
  const entry = normaliseRunState({ ...resources, difficulty: resources?.difficulty || save.difficulty });
  if (entry.hp <= 0) entry.hp = entry.maxHp / 2;
  const carriedElapsed = savedJourney?.elapsed ?? inheritedElapsed;
  const cores = savedJourney?.completionCores ?? completionCores;
  clearInputs();
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
  disposeWorlds();
  chapterIndex = LAST_CHAPTER; practiceMode = practice;
  const level = createEscapeLevel();
  world = new PhysicsWorld(window.Matter, level, { runState: entry, difficulty: entry.difficulty });
  const arrivalDoor = arrival ? world.arriveAtEntrance() : null;
  state = world.getState();
  escapeContext = { cores: bound(Math.floor(Number(cores) || 0), 0, LEVELS[LAST_CHAPTER].collectibles.length), recordCampaign: !practice || fromBoss };
  elapsed = Math.max(0, Number(carriedElapsed) || 0);
  lastEvent = 0; lastHud = ''; sectionIndex = -1; pointer = null; pointerClient = null; nextAutoAim = 0;
  renderer.resetGuidance?.(level.id); renderer.setLevel(level); renderer.snapTo?.(state.player);
  $('chapter-number').textContent = '';
  $('chapter-name').textContent = '탈출'; $('chapter-objective').textContent = '';
  $('death-flash').classList.remove('show'); clearNotice();
  workshopSignature = ''; $('workshop-message').textContent = '';
  if (!practiceMode) {
    save.current = LAST_CHAPTER; save.currentId = LEVELS[LAST_CHAPTER].id;
    save.journey = { levelId: save.currentId, stage: 'escape', runState: entry, checkpoint: null, elapsed, completionCores: escapeContext.cores };
    persist();
  }
  audio.setPaused(false); audio.unlock(); music.restart('tension'); music.unlock();
  if (arrivalDoor) {
    doorTransit = sampleDoorTransit({ stage: 'exit', elapsed: 0, door: arrivalDoor, fromX: state.player.x, fromY: state.player.y, facing: 1 });
    setMode('travel');
  } else setMode('playing');
  canvas.focus({ preventScroll: true }); updateHud();
}

function enterBonus(event) {
  if (roomParent || !BONUS_ROOMS[event.roomId]) { world.portalPending = false; return; }
  const mainWorld = world, runState = mainWorld.exportRunState();
  clearInputs();
  roomParent = { world: mainWorld, elapsed, sectionIndex, level: mainWorld.level, portalId: event.id };
  mainWorld.portalPending = false;
  const room = BONUS_ROOMS[event.roomId];
  const cached = roomWorlds.get(event.roomId);
  world = cached || new PhysicsWorld(window.Matter, room, { runState });
  world.entryRunState = normaliseRunState(runState);
  world.applyRunState(runState);
  world.portalPending = false;
  if (cached) {
    window.Matter.Body.setPosition(world.player, { ...room.spawn });
    window.Matter.Body.setVelocity(world.player, { x: 0, y: 0 });
  }
  const returnPipe = world.portals.find(portal => portal.return);
  if (returnPipe) world.arriveAtPortal(returnPipe.id);
  roomWorlds.set(event.roomId, world);
  state = world.getState(); lastEvent = world.eventSequence; lastHud = ''; sectionIndex = -1;
  renderer.setLevel(room); renderer.snapTo(state.player);
  $('chapter-name').textContent = room.name;
  $('chapter-number').textContent = '정비 배관';
  $('chapter-objective').textContent = '';
  audio.setPaused(false);
  world.combat.grantInvulnerability(.5);
}

function leaveBonus() {
  if (!roomParent) return;
  const runState = world.exportRunState(), parent = roomParent;
  clearInputs();
  world.portalPending = false;
  roomParent = null; world = parent.world;
  world.portalPending = false;
  world.applyRunState(runState); world.combat.grantInvulnerability(.65);
  if (parent.portalId) world.arriveAtPortal(parent.portalId);
  const returnedProgress = world.commitReturnProgress();
  if (!practiceMode) {
    save.journey = { levelId: world.level.id, runState: normaliseRunState(world.entryRunState), checkpoint: returnedProgress, elapsed };
    persist();
  }
  state = world.getState(); lastEvent = world.eventSequence; lastHud = ''; sectionIndex = -1;
  renderer.setLevel(parent.level); renderer.snapTo(state.player);
  $('chapter-name').textContent = parent.level.name;
  $('chapter-number').textContent = `${String(chapterIndex + 1).padStart(2, '0')} / ${String(LEVELS.length).padStart(2, '0')}`;
  audio.setPaused(false);
}

function beginPipeTravel(event) {
  if (pipeTransit) return;
  pendingRoom = event;
  pipeTransit = { stage: 'enter', portalId: event.id, progress: 0, elapsed: 0, duration: .72, fromX: state.player.x, fromY: state.player.y };
  clearInputs();
  setMode('passage');
  audio.pipeTravel(true);
}

function advancePipeTravel(dt) {
  if (!pipeTransit || document.hidden) return;
  pipeTransit.elapsed += dt;
  pipeTransit.progress = bound(pipeTransit.elapsed / pipeTransit.duration, 0, 1);
  if (pipeTransit.progress < 1) return;
  if (pipeTransit.stage === 'enter') {
    const request = pendingRoom;
    const destinationId = request?.return ? roomParent?.portalId : BONUS_ROOMS[request?.roomId]?.portals.find(portal => portal.return)?.id;
    const previousWorld = world;
    pendingRoom = null;
    if (request?.return) leaveBonus(); else if (request) enterBonus(request);
    if (world === previousWorld || !destinationId) {
      pipeTransit = null; world.portalPending = false; state = world.getState();
      clearInputs(); setMode('playing'); canvas.focus({ preventScroll: true });
      return;
    }
    world.portalPending = true;
    state = world.getState();
    pipeTransit = { stage: 'exit', portalId: destinationId, progress: 0, elapsed: 0, duration: .58, fromX: state.player.x, fromY: state.player.y };
    audio.pipeTravel(false);
  } else {
    pipeTransit = null;
    world.portalPending = false;
    world.combat.grantInvulnerability(.45);
    clearInputs(); state = world.getState();
    setMode('playing'); canvas.focus({ preventScroll: true });
  }
}

function pause() {
  // A focus change during the death fade must not leave a fresh escape
  // running unattended. Finish the retry, then pause it before any input step.
  if (mode === 'dying' && world?.dead) checkpointReset();
  if (!['playing', 'passage', 'travel', 'collapse', 'ending'].includes(mode)) return;
  pausedMode = mode;
  world?.clearInputState?.();
  // Keep an attached cable while paused, but never leave a held input running.
  keys.clear();
  jumpQueued = false;
  interactQueued = false;
  pipeQueued = false;
  attackQueued = false;
  queuedAttackFacing = null;
  dashQueued = false;
  repairQueued = false;
  const heldTouches = [...touchPointers.keys()];
  touchPointers.clear(); touchQueueOwners.clear();
  document.querySelectorAll('[data-touch]').forEach(button => {
    button.classList.remove('held');
    for (const id of heldTouches) if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
  });
  const heldPointers = new Set([primaryPointer, attackPointer]);
  primaryPointer = null;
  attackPointer = null;
  grappleSource = null;
  for (const id of heldPointers) if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  audio.setPaused(true);
  setMode('paused');
  $('resume-button').focus({ preventScroll: true });
}

function resume() {
  if (mode !== 'paused') return;
  audio.setPaused(false);
  audio.unlock();
  music.unlock();
  grappleSource = world?.rope ? 'auto' : null;
  previousFrame = performance.now();
  const next = pausedMode === 'passage' && pipeTransit ? 'passage' : pausedMode === 'travel' && doorTransit ? 'travel' : pausedMode === 'collapse' && collapsePrelude ? 'collapse' : pausedMode === 'ending' ? 'ending' : 'playing';
  setMode(next);
  (next === 'ending' ? $(endingFrame?.complete ? 'ending-home' : 'ending-skip') : canvas).focus({ preventScroll: true });
}

function checkpointReset() {
  if (!world || mode === 'travel' || mode === 'collapse' || mode === 'ending' || (mode === 'paused' && pausedMode !== 'playing')) return;
  const died = world.dead;
  pipeTransit = null; pendingRoom = null;
  clearInputs();
  for (const [id, cached] of roomWorlds) { if (cached !== world) { cached.destroy(); roomWorlds.delete(id); } }
  state = died ? world.retryAfterDeath() : world.reset({ checkpoint: true });
  if (world.level.boss) music.restart('boss');
  if (world.level.escape) music.restart('tension');
  renderer.snapTo?.(state.player);
  lastEvent = world.eventSequence;
  $('death-flash').classList.remove('show');
  audio.setPaused(false);
  audio.unlock();
  music.unlock();
  setMode('playing');
  canvas.focus({ preventScroll: true });
  storeJourney();
  clearNotice();
  updateHud();
}

function finishChapter() {
  if (doorTransit || mode !== 'playing') return;
  if (chapterIndex === LAST_CHAPTER && !world.level.escape) { beginCollapse(); return; }
  const level = LEVELS[chapterIndex];
  const cores = world.level.escape ? escapeContext?.cores || 0 : state.collected.length;
  const prior = save.records[level.id];
  if (!world.level.escape || escapeContext?.recordCampaign) {
    save.records[level.id] = { time: prior ? Math.min(prior.time, elapsed) : elapsed, cores: Math.max(prior?.cores || 0, cores) };
  }
  if (!practiceMode) {
    save.current = Math.min(chapterIndex + 1, LEVELS.length - 1);
    save.currentId = LEVELS[save.current].id;
    save.journey = chapterIndex === LAST_CHAPTER ? null : { levelId: save.currentId, runState: world.exportRunState(), checkpoint: null, elapsed: 0 };
  }
  persist();
  clearInputs();
  clearNotice();
  if (world.level.escape) { ending({ afterEscape: true }); return; }
  doorTransit = sampleDoorTransit({ stage: 'enter', elapsed: 0, door: { ...world.level.exit }, fromX: state.player.x, fromY: state.player.y, facing: state.player.facing });
  setMode('travel');
}

function advanceDoorTravel(dt) {
  if (mode !== 'travel' || !doorTransit || document.hidden) return;
  doorTransit = sampleDoorTransit({ ...doorTransit, elapsed: doorTransit.elapsed + Math.max(0, dt) });
  if (!doorTransit.complete) return;
  if (doorTransit.stage === 'enter') {
    if (world.level.escape) ending({ afterEscape: true });
    else startChapter(chapterIndex + 1, { runState: world.exportRunState(), practice: practiceMode, arrival: true });
  } else {
    doorTransit = null;
    clearInputs();
    world.combat.grantInvulnerability(.45);
    state = world.getState();
    setMode('playing');
    canvas.focus({ preventScroll: true });
  }
}

function openCredits() {
  hudHidden('credits-epilogue', !save.records[LEVELS[LAST_CHAPTER].id]);
  $('credits-dialog').showModal();
}

function replaySavedEnding() {
  if (mode !== 'title' || !save.records[LEVELS[LAST_CHAPTER].id]) return false;
  $('credits-dialog').close();
  ending();
  return true;
}

function ending({ afterEscape = false } = {}) {
  clearInputs(); clearNotice();
  doorTransit = null;
  collapsePrelude = null;
  endingElapsed = 0; endingScene = '';
  endingFrame = getEndingFrame(endingElapsed, { reducedMotion });
  audio.setPaused(false);
  audio.unlock();
  // Prepare the later epilogue from its beginning while the escape track
  // carries through the exterior jump and collapse without restarting.
  music.restart('title');
  if (!afterEscape) music.restart('tension');
  music.unlock();
  setMode('ending');
  updateEnding();
  $('ending-skip').focus({ preventScroll: true });
}

function updateEnding() {
  endingFrame = getEndingFrame(endingElapsed, { reducedMotion });
  updatePresentationReadout();
  const credits = endingFrame.scene === 'credits', done = endingFrame.complete;
  hudHidden('ending-credits', !credits);
  hudHidden('ending-card', !done);
  hudHidden('ending-controls', done);
  hudData($('ending-screen'), 'reducedMotion', reducedMotion);
  hudData($('ending-screen'), 'scene', endingFrame.scene);
  const scroll = Number((endingFrame.creditsProgress * 100).toFixed(3));
  hudTransform('ending-roll', reducedMotion ? 'none' : `translate3d(0, calc(-${scroll}svh - ${scroll}%), 0)`);
  hudAttribute('ending-skip', 'aria-label', credits ? '크레딧 건너뛰기' : '이야기 건너뛰고 크레딧 보기');
  if (endingScene !== endingFrame.scene) {
    endingScene = endingFrame.scene;
    const descriptions = {
      exterior: '수리공이 무너지는 시계탑에서 뛰어내려 착지합니다.',
      dawn: '수리공이 새벽 거리를 걸어갑니다.',
      repair: '수리공이 작업대에서 작은 시계를 고칩니다.',
      city: '시계를 고친 수리공이 거리로 걸어갑니다.',
      credits: 'Ionic Studio에서 제작. 강서준/Joy K 제작.',
      done: '엔딩이 끝났습니다.',
    };
    hudText('ending-description', descriptions[endingScene] || '');
    if (done) $('ending-home').focus({ preventScroll: true });
  }
}

function advanceEnding(dt) {
  if (mode !== 'ending' || document.hidden || endingFrame?.complete) return;
  const before = endingElapsed;
  endingElapsed = Math.min(ENDING_DURATION, endingElapsed + Math.max(0, dt));
  audio.setEmitter(null);
  for (const key of ['launch', 'landing', 'collapse']) {
    const at = ENDING_EXTERIOR_CUES[key];
    if (before < at && endingElapsed >= at) {
      if (key === 'landing') audio.landing(1.3);
      else audio.bossOverload({ action: 'collapse' });
    }
  }
  if (before < ENDING_EXTERIOR_CUES.depart && endingElapsed >= ENDING_EXTERIOR_CUES.depart) syncMusic();
  // These cues follow the same clock as the repairer's wrench and the repaired
  // clock. Skipping a scene never plays all of its sounds at once.
  for (const turn of ENDING_REPAIR_CUES.turns) {
    const at = ENDING_REPAIR_START + turn;
    if (before < at && endingElapsed >= at) audio.metalHit();
  }
  const restart = ENDING_REPAIR_START + ENDING_REPAIR_CUES.restart;
  if (before < restart && endingElapsed >= restart) audio.checkpoint();
  updateEnding();
}

function skipEnding() {
  if (mode !== 'ending' || endingFrame?.complete) return;
  endingElapsed = endingElapsed < ENDING_CREDITS_START ? ENDING_CREDITS_START : ENDING_DURATION;
  syncMusic();
  updateEnding();
}

function openChapters() {
  $('practice-difficulty').value = save.difficulty;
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
    subtitle.textContent = level.difficulty ? `${level.difficulty} · ${level.subtitle}` : level.subtitle;
    copy.append(name, subtitle);
    const record = document.createElement('span');
    record.className = 'chapter-record';
    const best = save.records[level.id];
    record.textContent = best ? `${level.boss ? '격파' : `${best.cores}/${level.collectibles.length}`} · ${formatTime(best.time)}` : '';
    button.append(number, copy, record);
    button.addEventListener('click', () => startChapter(index, { practice: true }));
    list.append(button);
  });
  if (save.records[LEVELS[LAST_CHAPTER].id] || save.journey?.stage === 'escape') {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'chapter-row';
    button.dataset.escapePractice = 'true';
    const number = document.createElement('span'); number.className = 'chapter-index'; number.textContent = '10';
    const copy = document.createElement('span'); copy.className = 'chapter-copy';
    const name = document.createElement('strong'); name.textContent = '시계탑 탈출'; copy.append(name);
    const record = document.createElement('span'); record.className = 'chapter-record';
    button.append(number, copy, record);
    button.addEventListener('click', () => startEscape({ practice: true }));
    list.append(button);
  }
  $('chapters-dialog').showModal();
}

function tryAutoGrapple() {
  if (!world || mode !== 'playing') return;
  const player = state.player;
  const horizontalIntent = Number(keys.has('KeyD') || keys.has('ArrowRight') || touchDown('right')) -
    Number(keys.has('KeyA') || keys.has('ArrowLeft') || touchDown('left'));
  const facing = horizontalIntent || player.facing;
  const attached = world.rope;
  const handover = !!(attached && world.level.escape && grappleSource === 'auto' && horizontalIntent && !attached.targetBody);
  if (attached && !handover) return;
  if (handover) {
    const current = state.anchors.find(anchor => anchor.id === attached.targetId);
    if (!current || (player.x - current.x) * facing < 30) return;
  }
  // A jump toward a travel ring should not hook the crate just pushed through
  // a doorway. Ordinary grounded hauling keeps its nearby-cargo preference.
  const jumpingForward = horizontalIntent && (jumpQueued || keys.has('Space') || touchDown('jump'));
  const candidates = [
    ...state.anchors.map(anchor => ({ ...anchor, anchor: true })),
    ...state.bodies.filter(body => body.magnetic && !body.isStatic),
  ].map(target => {
    const distance = Math.hypot(target.x - player.x, target.y - player.y);
    const behind = (target.x - player.x) * facing < -70;
    return { target, distance, behind, score: distance + (behind ? 330 : 0) + (target.anchor ? 0 : 150) };
  }).filter(item => {
    if (item.distance >= PHYSICS.grappleRange + 6) return false;
    // The unsupported escape span can be crossed with one held grapple input.
    // Transfer only after swinging past this ring, and only to an actually
    // reachable forward ring. Steering and cable length remain player input.
    if (handover && (!item.target.anchor || item.target.id === attached.targetId || (item.target.x - player.x) * facing <= 15)) return false;
    const attachment = world.findGrappleTarget(item.target.x, item.target.y);
    item.travelRing = !!(attachment && item.target.anchor && !attachment.body && !item.behind);
    // While travelling, wait for the next ring to enter reach instead of
    // catching the one behind. Cargo and body-backed boss weights can still
    // be pulled while walking away from them.
    return attachment && !(horizontalIntent && item.behind && item.target.anchor && !attachment.body);
  })
    .sort((a, b) => (jumpingForward ? Number(b.travelRing) - Number(a.travelRing) : 0) || a.score - b.score);
  const target = candidates[0]?.target;
  if (target && world.setGrapple(target.x, target.y)) {
    grappleSource = 'auto';
  }
}

function nearbyDevice() {
  if (!state) return null;
  if (state.boss?.interaction?.inRange) return { ...state.boss.interaction, deviceKind: 'boss' };
  return [...(state.levers || []), ...(state.portals || []).filter(portal => portal.inRange).map(portal => ({ ...portal, deviceKind: 'portal' }))].filter(lever => lever.enabled !== false && (lever.deviceKind === 'portal' || Math.hypot(lever.x - state.player.x, lever.y - state.player.y) <= (lever.radius || 95)))
    .sort((a, b) => Math.hypot(a.x - state.player.x, a.y - state.player.y) - Math.hypot(b.x - state.player.x, b.y - state.player.y))[0] || null;
}

// The HUD follows the simulation without rewriting unchanged DOM every frame.
// This also keeps screen readers and browser observers from receiving repeats.
function hudText(id, value) {
  const node = $(id), text = String(value);
  if (node.textContent !== text) node.textContent = text;
}
function hudAttribute(id, name, value) {
  const node = $(id), text = String(value);
  if (node.getAttribute(name) !== text) node.setAttribute(name, text);
}
function hudHidden(id, value) { const node = $(id); if (node.hidden !== value) node.hidden = value; }
function hudTransform(id, value) { const node = $(id); if (node.style.transform !== value) node.style.transform = value; }
function hudClass(node, name, value) { if (node.classList.contains(name) !== value) node.classList.toggle(name, value); }
function hudData(node, key, value) { const text = String(value); if (node.dataset[key] !== text) node.dataset[key] = text; }

function updatePresentationReadout() {
  hudData(canvas, 'phase', mode);
  hudData(canvas, 'endingScene', endingFrame?.scene || '');
  hudData(canvas, 'endingElapsed', endingFrame ? Number(endingElapsed.toFixed(3)) : '');
  hudData(canvas, 'collapseElapsed', collapsePrelude ? Number(collapsePrelude.elapsed.toFixed(3)) : '');
}

function updateCinematic() {
  const scene = state?.cinematic;
  const nextKey = scene ? `${scene.id}:${scene.stage}:${scene.lineIndex}` : '';
  if (cinematicKey !== nextKey) {
    clearInputs();
    if (cinematicKey && !scene) {
      canvas.focus({ preventScroll: true });
      storeJourney();
    }
    cinematicKey = nextKey;
  }
  hudData(document.body, 'cinematic', !!scene);
  hudHidden('scene-dialogue', !scene);
  if (scene) {
    document.querySelector('.scene-line').hidden = scene.stage !== 'dialogue';
    hudText('scene-speaker', scene.speaker || '');
    hudText('scene-text', scene.text || '');
    $('scene-next').disabled = !scene.canAdvance;
    $('scene-skip').disabled = !scene.canSkip;
  }
  hudData(canvas, 'cinematicId', scene?.id || '');
  hudData(canvas, 'cinematicStage', scene?.stage || '');
  hudData(canvas, 'cinematicLine', scene?.lineIndex ?? '');
}

function advanceScene(skip = false) {
  if (mode !== 'playing' || !state?.cinematic) return;
  clearInputs();
  if (skip) world.skipCinematic();
  else world.advanceCinematic();
  state = world.getState();
  updateCinematic();
  canvas.focus({ preventScroll: true });
}

function updateHud() {
  if (!state) return;
  updateCinematic();
  const level = world.level;
  hudAttribute('game', 'aria-label', state.escape
    ? '무너지는 시계탑 탈출. A와 D 또는 방향키로 이동, Space로 점프, E를 누르거나 고리를 오른쪽 마우스로 눌러 매달리기, W와 S로 줄 길이 조절, Esc로 일시정지.'
    : ordinaryCanvasInstructions);
  const label = `${state.collected.length} / ${level.collectibles.length}`;
  const time = formatTime(elapsed);
  const signature = `${label}:${time}`;
  if (signature !== lastHud) {
    $('core-count').textContent = label;
    $('run-time').textContent = time;
    lastHud = signature;
  }
  const sections = level.sections || [];
  const foundSection = sections.findIndex(section => state.player.x >= section.from && state.player.x < section.to);
  const nextSection = foundSection < 0 ? (state.player.x >= (sections.at(-1)?.to || Infinity) ? sections.length - 1 : 0) : foundSection;
  if (sectionIndex !== nextSection && sections[nextSection]) {
    sectionIndex = nextSection;
    $('section-name').textContent = `${nextSection + 1} / ${sections.length} · ${sections[nextSection].name}`;
    $('chapter-objective').textContent = sections[nextSection].hint || level.objective;
  }
  const progress = bound((state.player.x - level.spawn.x) / Math.max(1, (level.exit?.x || level.width) - level.spawn.x), 0, 1);
  hudTransform('journey-progress', `scaleX(${Number(progress.toFixed(3))})`);
  const nearby = nearbyDevice();
  hudHidden('interact-button', !nearby || mode !== 'playing');
  if (nearby) {
    const isValve = (state.sequenceLocks || []).some(lock => lock.levers.includes(nearby.id));
    const action = nearby.deviceKind === 'portal' ? (nearby.return ? '본선으로' : '들어가기') : nearby.deviceKind === 'boss' ? nearby.label : isValve ? `밸브 ${nearby.label || nearby.glyph || ''}` : nearby.label || '레버';
    const input = nearby.deviceKind === 'portal' ? '↓ · ' : 'F · ';
    hudText('interact-button', `${coarsePointer.matches ? '' : input}${action}`);
  }
  const combat = state.combat;
  const playerHp = Math.max(0, combat?.hp ?? state.player.hp ?? state.boss?.playerHp ?? 5);
  const playerMaxHp = combat?.maxHp ?? state.player.maxHp ?? 5;
  hudHidden('player-health', false);
  const health = $('player-health');
  if (health.children.length !== Math.ceil(playerMaxHp)) health.replaceChildren(...Array.from({ length: Math.ceil(playerMaxHp) }, () => {
    const cell = document.createElement('i'); cell.setAttribute('aria-hidden', 'true'); return cell;
  }));
  [...health.children].forEach((cell, i) => cell.style.setProperty('--fill', bound(playerHp - i, 0, 1)));
  hudAttribute('player-health', 'aria-label', `남은 체력 ${playerHp} / ${playerMaxHp}`);
  hudClass(health, 'low-health', playerHp <= 1);
  const inventory = combat?.inventory || { repairKits: 0, capacitors: 0 };
  hudText('parts-count', inventory.parts || 0);
  hudAttribute('workshop-button', 'aria-label', `정비 · 보유 부품 ${inventory.parts || 0}개`);
  $('workshop-button').disabled = !!state.inputLocked || mode !== 'playing' || !!state.escape;
  if ($('workshop-dialog').open) renderWorkshop();
  hudData(document.body, 'supplies', inventory.repairKits > 0 || inventory.capacitors > 0);
  hudHidden('supply-controls', inventory.repairKits <= 0 && inventory.capacitors <= 0);
  hudHidden('repair-button', inventory.repairKits <= 0);
  const repairDisabled = playerHp >= playerMaxHp || !!state.inputLocked;
  if ($('repair-button').disabled !== repairDisabled) $('repair-button').disabled = repairDisabled;
  hudText('repair-count', inventory.repairKits);
  hudAttribute('repair-button', 'aria-label', `수리 키트 ${inventory.repairKits}개 · 체력 2 회복 · H`);
  hudHidden('shield-counter', inventory.capacitors <= 0);
  hudText('shield-count', inventory.capacitors);
  hudAttribute('shield-counter', 'aria-label', `방호판 ${inventory.capacitors}개 · 공격 피해 1회 방어`);
  const dash = combat?.dash;
  const dashEnabled = !state.escape;
  const dashReady = dashEnabled && (dash?.ready ?? true);
  hudHidden('dash-indicator', !dashEnabled);
  const charge = dashReady ? 1 : bound(1 - (dash?.cooldown || 0) / (world.difficulty?.dashCooldown || .72), 0, 1);
  hudTransform('dash-ready-fill', `scaleX(${Number(charge.toFixed(3))})`);
  hudClass($('dash-indicator'), 'ready', dashReady);
  hudAttribute('dash-indicator', 'aria-label', dashReady ? '회피 준비됨' : '회피 충전 중');
  const dashButton = document.querySelector('[data-touch="dash"]');
  if (dashButton.hidden !== !dashEnabled) dashButton.hidden = !dashEnabled;
  if (dashButton.disabled !== !dashEnabled) dashButton.disabled = !dashEnabled;
  hudClass(dashButton, 'cooling', !dashReady);
  const guardian = (state.enemies || []).filter(enemy => enemy.miniboss && !enemy.defeated && Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) < 700)
    .sort((a, b) => Math.abs(a.x - state.player.x) - Math.abs(b.x - state.player.x))[0];
  const threat = state.boss || guardian;
  hudHidden('boss-hud', !threat);
  hudHidden('core-counter', !!state.boss || !!roomParent || !!state.escape);
  hudData(document.body, 'sideRoom', !!roomParent);
  hudData(document.body, 'encounter', !!threat);
  if (threat) {
    const hp = bound(threat.hp / Math.max(1, threat.maxHp), 0, 1);
    hudText('boss-name', threat.name || threat.label || '봉인기관');
    hudTransform('boss-health-fill', `scaleX(${Number(hp.toFixed(3))})`);
    hudAttribute('boss-health', 'aria-valuenow', threat.hp);
    hudAttribute('boss-health', 'aria-valuemax', threat.maxHp);
    hudAttribute('boss-health', 'aria-label', `${threat.name || threat.label || '기관'} 내구도`);
    hudText('boss-phase', threat.defeated ? '정지' : state.boss ? (threat.phaseLabel || `${threat.phase} / 3`) : (threat.phase === 2 ? '과부하' : ''));
    hudText('boss-hint', threat.defeated ? '' : threat.cue?.title || threat.hint || (threat.vulnerable || threat.vulnerability?.open ? '장갑 개방' : ''));
    hudData($('boss-hud'), 'cue', threat.cue?.tone || '');
    hudClass($('boss-hud'), 'core-open', !!(threat.vulnerable || threat.vulnerability?.open || threat.core?.open));
    hudData($('boss-hud'), 'form', threat.stage || 'guardian');
  }
  // Public readouts also let assistive/debugging tools inspect the live game
  // without exposing or mutating the simulation itself.
  const readout = {
    level: level.id, campaignChapter: LEVELS[chapterIndex].id, sideRoom: !!roomParent, practice: practiceMode,
    playerX: Math.round(state.player.x), playerY: Math.round(state.player.y),
    playerVx: Math.round(state.player.vx || 0), playerVy: Math.round(state.player.vy || 0),
    grounded: state.player.grounded, rope: !!state.rope,
    ropeTarget: state.rope?.targetId || '', ropeLength: state.rope ? Math.round(state.rope.length) : '',
    pushing: state.player.pushing?.bodyId || '',
    collected: state.collected.length, collectedIds: state.collected.join(','), checkpoint: state.checkpoint?.id || '',
    plateActive: state.plates.some(plate => plate.active),
    doorOpen: state.doors.some(door => door.open),
    section: String(sectionIndex + 1),
    leverActive: (state.levers || []).some(lever => lever.active),
    nearbyDevice: nearby?.id || '',
    sequenceSolved: (state.sequenceLocks || []).filter(lock => lock.complete).length,
    sequenceProgress: (state.sequenceLocks || []).map(lock => `${lock.id}:${lock.progress}/${lock.total}`).join(','),
    pressure: (state.pressureCircuits || []).map(circuit => `${circuit.id}:${Math.round(circuit.pressure)}:${circuit.complete ? 'open' : 'closed'}`).join(','),
    liftMoving: (state.lifts || []).some(lift => Math.abs(lift.velocity?.x || 0) + Math.abs(lift.velocity?.y || 0) > .01),
    fragileBroken: (state.fragiles || []).some(beam => beam.broken),
    steamActive: (state.steamJets || []).some(jet => jet.active),
    bossHp: state.boss?.hp ?? '', bossPhase: state.boss?.phase ?? '',
    playerHp, playerMaxHp, attackActive: combat?.attack?.active ?? false, dashActive: dash?.active ?? false, dashReady, dashEnabled,
    enemyAlive: (state.enemies || []).filter(enemy => !enemy.defeated).length,
    enemies: (state.enemies || []).map(enemy => `${enemy.id}:${enemy.hp}`).join(','),
    cargoDrops: (state.enemies || []).filter(enemy => enemy.cargoDrop).map(enemy => `${enemy.cargoDrop.id}:${enemy.cargoDrop.phase}`).join(','),
    guardianHp: guardian?.hp ?? '',
    bossForm: state.boss?.stage || '', bossPattern: state.boss?.pattern || '', bossAttackState: state.boss?.attackState || '',
    bossOpen: state.boss?.core?.open ?? false,
    bossDefeated: state.boss?.defeated ?? false,
    bossBeat: state.boss?.beatIndex ?? '',
    bossStaggered: state.boss?.staggered ?? false,
    musicTime: state.boss ? Number(state.boss.musicTime || 0).toFixed(3) : '',
    repairKits: inventory.repairKits, capacitors: inventory.capacitors, parts: inventory.parts || 0, difficulty: state.difficulty || entryDifficulty(),
    rewards: (state.rewardPickups || []).map(item => `${item.id}:${item.collected ? 'collected' : item.available ? 'ready' : 'locked'}`).join(','),
    inputLocked: !!state.inputLocked,
    bossArena: state.boss?.arena?.mode || '',
    bossLifts: (state.boss?.arena?.lifts || []).map(lift => `${lift.id}:${Math.round(lift.x)},${Math.round(lift.y)},${Math.round(lift.velocity?.y || 0)}`).join(';'),
    bossMechanisms: (state.boss?.mechanisms || []).map(item => `${item.id}:${item.latched || item.charged || item.active ? 'active' : 'idle'}`).join(','),
    bossFeedLocks: (state.boss?.mechanisms || []).filter(item => item.kind === 'feedLock' && item.charged).length,
    bossWeightLatched: (state.boss?.mechanisms || []).some(item => item.kind === 'counterweight' && item.latched),
    bossRelayCharged: (state.boss?.mechanisms || []).some(item => item.kind === 'relay' && item.charged),
    bossRequiredGround: (state.boss?.mechanisms || []).find(item => item.kind === 'conductor' && item.required)?.x ?? '',
    bossX: state.boss ? Math.round(state.boss.x) : '', bossY: state.boss ? Math.round(state.boss.y) : '',
    sfxLoaded: audio.sampleBuffers.size,
    attackCombo: combat?.attack?.combo || '',
    attackCount: world.combat?.attackSerial || 0,
    enemyTops: (state.enemies || []).map(enemy => `${enemy.id}:${enemy.topArmor || ''}`).join(','),
    attachedLevers: (state.levers || []).filter(lever => lever.parentLiftId).map(lever => `${lever.id}:${Math.round(lever.x)},${Math.round(lever.y)}`).join(','),
    pipeStage: pipeTransit?.stage || '', pipeProgress: pipeTransit ? Number(pipeTransit.progress.toFixed(3)) : '',
    doorStage: doorTransit?.stage || '', doorProgress: doorTransit ? Number(doorTransit.progress.toFixed(3)) : '',
    pipeReady: (state.portals || []).find(portal => portal.inRange)?.id || '',
    escapeStage: state.escape?.stage || '', escapeElapsed: state.escape ? Number(state.escape.elapsed.toFixed(3)) : '',
    escapePhase: state.escape?.routePhase || '', escapeRoom: state.escape?.roomId || '',
    escapeCaveIn: state.escape?.caveInId || '', escapeAirColumn: state.escape?.airColumnId || '',
    escapeCaveIns: (state.escape?.caveIns || []).map(cave => `${cave.id}:${cave.state}`).join(','),
    escapePumps: (state.escape?.airColumns || []).map(pump => `${pump.id}:${pump.phase}`).join(','),
    escapeIntensity: state.escape ? Number((state.escape.intensity || 0).toFixed(3)) : '',
    escapeSurge: state.escape ? Number((state.escape.surge || 0).toFixed(3)) : '',
    escapeFront: state.escape ? Math.round(state.escape.frontX) : '', escapeRemaining: state.escape ? Number(state.escape.remaining.toFixed(2)) : '',
    escapeWarnings: (state.escape?.warnings || []).map(piece => `${piece.id}:${Math.round(piece.x)}:${Number(piece.remaining.toFixed(2))}`).join(','),
    escapeDebris: (state.escape?.debris || []).map(piece => `${piece.id}:${Math.round(piece.x)},${Math.round(piece.y)}`).join(','),
    collapseElapsed: collapsePrelude ? Number(collapsePrelude.elapsed.toFixed(3)) : '',
  };
  for (const [key, value] of Object.entries(readout)) hudData(canvas, key, value);
}

function entryDifficulty() { return world?.entryRunState?.difficulty || save.difficulty; }

function processEvents(now) {
  const cargoLandings = new Set(state.events.filter(event => event.seq > lastEvent && event.type === 'enemyCargoLand').map(event => event.id));
  for (const event of state.events) {
    if (event.seq <= lastEvent) continue;
    lastEvent = event.seq;
    const close = !Number.isFinite(event.x) || Math.abs(event.x - state.player.x) < 750;
    audio.setEmitter(event);
    switch (event.type) {
      case 'jump': audio.jump(); renderer.burst(event.x, event.y, '#a29579', 6, .4); break;
      case 'land':
        audio.landing(event.strength);
        renderer.burst(event.x, event.y, '#a29579', 4 + Math.floor(event.strength * 8), .5);
        if (!reducedMotion && event.strength > .62) renderer.shake(2.2);
        break;
      case 'impact':
        if (event.cargoId && cargoLandings.has(event.cargoId)) break;
        if (close) audio.materialImpact(event);
        if (event.strength > .55) renderer.burst(event.x, event.y, '#b99a66', 5, .6);
        break;
      case 'grapple': audio.grapple(); renderer.burst(event.x, event.y, '#dfc486', 9, .75); break;
      case 'release': audio.release(); break;
      case 'ropeBlocked': audio.release(); grappleSource = null; break;
      case 'collect':
        audio.collect(state.collected.length); renderer.burst(event.x, event.y, '#a8e4cf', 14, .75); storeJourney();
        break;
      case 'checkpoint':
        audio.checkpoint(); renderer.burst(event.x, event.y, '#e8bc72', 12, .6);
        if (!practiceMode && !roomParent && save.journey) { save.journey.checkpoint = world.exportCheckpoint(); save.journey.elapsed = elapsed; persist(); }
        announce('진행 저장'); break;
      case 'portal':
        beginPipeTravel(event);
        break;
      case 'reward': audio.reward(event.kind); renderer.burst(event.x, event.y, '#a8d5c8', 18, .8); storeJourney(); break;
      case 'repair': audio.repair(); renderer.burst(event.x, event.y, '#a8d5c8', 15, .8); storeJourney(); break;
      case 'shieldBreak': audio.shieldBreak(); renderer.burst(event.x, event.y, '#b7e4ed', 18, .8); storeJourney(); break;
      case 'guardianIntro': audio.guardianIntro(event.kind || event.emblem); music.duck(.45); break;
      case 'cinematicStart': clearInputs(); music.duck(.3); break;
      case 'cinematicEnd': clearInputs(); storeJourney(); break;
      case 'guardianSlam': if (close) { audio.bossImpact(); renderer.burst(event.x, event.y, '#bd996d', 9, .6); } break;
      case 'guardianShield': if (close) { audio.shieldBreak(); renderer.burst(event.x, event.y, '#99ddd5', 14, .65); } break;
      case 'enemyGroupCleared': if (close) audio.gate(true); break;
      case 'liftBoarded': audio.lever(true); break;
      case 'door': if (close) audio.gate(event.open); break;
      case 'lever': audio.lever(event.active); break;
      case 'sequenceProgress': audio.puzzleStep(event.progress, event.complete); break;
      case 'sequenceReset': audio.puzzleReset(); break;
      case 'crack': audio.crack(); renderer.burst(event.x, event.y, '#b99a66', 5, .4); break;
      case 'break': audio.crack(true); renderer.burst(event.x, event.y, '#9e9276', 10, .65); break;
      case 'steam': if (event.active && close) audio.steam(); break;
      case 'playerAttack': audio.attackReady(event); break;
      case 'playerSwing': audio.attack(event); break;
      case 'playerDash': audio.dash(); grappleSource = null; break;
      case 'parry':
        audio.parry(); renderer.burst(event.x, event.y, '#e7f7d4', 15, .7);
        if (!reducedMotion) renderer.shake(2.2);
        break;
      case 'enemyWarning': if (close) audio.enemyWarning(event); break;
      case 'enemyAttack': if (close) audio.enemyAttack(event); break;
      case 'projectile': break; // the actual owner emits a single shot/volley cue
      case 'armorHit': if (close) { audio.armorHit(event); renderer.burst(event.x, event.y, '#9a927f', 4, .3); } break;
      case 'meleeHit': if (close && event.id === state.boss?.core?.id) audio.metalHit(event); break;
      case 'enemyHit':
        if (close) {
          audio.metalHit(event);
          renderer.burst(event.x, event.y, '#e5bc72', 7 + Math.round((event.strength || 1) * 5), .5 + (event.strength || 1) * .2);
          if (!reducedMotion && event.hitKind === 'melee') renderer.shake(event.combo === 3 ? 3 : 1.25);
        }
        break;
      case 'enemyStomp':
        if (close) {
          audio.enemyStomp(event);
          renderer.burst(event.x, event.y, '#e4c793', event.kind === 'kill' ? 15 : 9, .7);
          if (!reducedMotion) renderer.shake(event.kind === 'kill' ? 2.4 : 1.4);
        }
        break;
      case 'enemyDefeated':
        if (close) { audio.enemyBreak(!!event.miniboss); renderer.burst(event.x, event.y, '#c89b57', event.miniboss ? 20 : 10, .75); }
        break;
      case 'enemyCargoRelease':
        if (close) audio.release();
        break;
      case 'enemyCargoLand':
        if (close) {
          audio.materialImpact({ ...event, material: 'metal' });
          renderer.burst(event.x, event.y, '#a29579', 4 + Math.round(event.strength * 5), .45);
        }
        break;
      case 'bossWarning': audio.bossWarning(event); break;
      case 'bossMotion':
        audio.bossMotion(event);
        if (event.action === 'land') { renderer.burst(event.x, event.floorY ?? event.y, '#b9a783', 10, .65); if (!reducedMotion) renderer.shake(2.6); }
        break;
      case 'bossDebris':
        audio.bossDebris(event);
        if (event.action === 'impact') { renderer.burst(event.x, event.y, '#ba9f73', 16, event.strength || 1); if (!reducedMotion) renderer.shake(3.3); }
        break;
      case 'bossVolley': audio.bossVolley(event); break;
      case 'bossOverload':
        audio.bossOverload(event);
        if (event.action === 'collapse') { renderer.burst(event.x, event.y, '#d6c198', 28, 1.4); music.duck(.5); }
        break;
      case 'bossIntro': audio.guardianIntro('boss'); music.duck(.45); break;
      case 'bossMechanism':
        if (event.action === 'broken') { audio.enemyBreak(false); renderer.burst(event.x, event.y, '#d8a268', 18, .7); }
        else if (event.action === 'latched') audio.lever(true);
        else audio.puzzleStep(3, true);
        break;
      case 'bossArena': audio.gate(true); music.duck(.4); break;
      case 'bossFinish':
        if (event.action === 'triggered') { audio.hatch(); audio.bossImpact(); music.duck(.75); if (!reducedMotion) renderer.shake(6); }
        else audio.lever(true);
        break;
      case 'bossAttack': break; // motion/volley/impact events own the timed sound
      case 'bossImpact':
        audio.bossImpact(); music.duck(.26); renderer.burst(event.x, event.y, '#d3a474', 15, .85);
        if (!reducedMotion) renderer.shake(3.2);
        break;
      case 'bossHit': audio.bossHit(event); break;
      case 'bossHatch': audio.hatch(); music.duck(.65); if (!reducedMotion) renderer.shake(5); break;
      case 'bossPhase': audio.gate(true); storeJourney(); break;
      case 'bossStagger': audio.metalHit(); break;
      case 'heal': break;
      case 'playerHit':
        audio.playerHit();
        storeJourney();
        if (!reducedMotion) { $('hit-flash').classList.add('show'); hurtUntil = now + 150; }
        break;
      case 'bossDefeated': audio.win(true); beginCollapse(); break;
      case 'escapeWarning': if (close) audio.bossDebris({ ...event, action: 'warning' }); break;
      case 'escapeDrop': if (close) audio.bossDebris({ ...event, action: 'drop' }); break;
      case 'escapeCaveWarning':
        if (close) audio.bossOverload({ ...event, action: 'charged' });
        break;
      case 'escapeCaveBreak':
        audio.bossOverload({ ...event, action: 'collapse' }); music.duck(.3);
        if (!reducedMotion) renderer.shake(3.5);
        break;
      case 'escapeAirCharge':
        if (close) audio.steam();
        break;
      case 'escapeAirBurst':
        if (close) {
          audio.bossOverload({ ...event, action: 'discharge' }); audio.steam();
          if (!reducedMotion) renderer.shake(3);
        }
        break;
      case 'escapeAirLaunch':
        audio.steam();
        break;
      case 'escapeRumble':
        audio.bossOverload({ ...event, action: 'collapse' }); music.duck(.22);
        if (!reducedMotion) renderer.shake(2.2);
        break;
      case 'escapeImpact':
        if (close) {
          audio.bossDebris({ ...event, action: 'impact' });
          renderer.burst(event.x, event.y, '#aa9874', 7, .5);
          if (!reducedMotion) renderer.shake(1.3);
        }
        break;
      case 'escapeSection': storeJourney(); break;
      case 'death':
        pendingRoom = null; audio.death(event); music.duck(.8); clearInputs(); setMode('dying');
        if (!reducedMotion) renderer.shake(4);
        renderer.burst(event.x, event.y, '#c9ac78', 14, .8);
        $('death-flash').classList.add('show'); respawnAt = now + 1150;
        storeJourney({ afterDeath: true });
        clearNotice();
        break;
      case 'win': if (!state.boss) audio.checkpoint(); finishChapter(); break;
    }
  }
}

function frame(now) {
  const frameMilliseconds = Math.max(0, now - previousFrame);
  let simulationMilliseconds = 0;
  // Matter subdivides up to 0.25 s into fixed 120 Hz steps. Keep ordinary
  // slow frames intact instead of slowing movement below ten display fps.
  const dt = Math.min(.25, Math.max(0, (now - previousFrame) / 1000 || 0));
  previousFrame = now;
  if (document.hidden && ['playing', 'dying', 'travel', 'passage', 'collapse', 'ending'].includes(mode)) pause();
  if (mode === 'playing' && world) {
    if ((keys.has('KeyE') || touchDown('grapple')) && (!world.rope || world.level.escape) && !state.combat?.dash?.active && (!dashQueued || world.level.escape) && now > nextAutoAim) {
      tryAutoGrapple(); nextAutoAim = now + 120;
    }
    const input = {
      move: Number(keys.has('KeyD') || keys.has('ArrowRight') || touchDown('right')) - Number(keys.has('KeyA') || keys.has('ArrowLeft') || touchDown('left')),
      jump: keys.has('Space') || touchDown('jump'),
      jumpPressed: jumpQueued,
      interactPressed: interactQueued,
      pipePressed: pipeQueued,
      attack: attackPointer !== null || keys.has('KeyJ') || keys.has('KeyZ') || touchDown('attack'),
      attackPressed: attackQueued,
      attackFacing: attackPointer !== null && pointer ? Math.sign(pointer.x - state.player.x) || state.player.facing : queuedAttackFacing ?? undefined,
      dash: !world.level.escape && (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyK') || touchDown('dash')),
      dashPressed: !world.level.escape && dashQueued,
      repairPressed: repairQueued,
      reel: Number(keys.has('KeyW') || keys.has('ArrowUp') || touchDown('reel')) - Number(keys.has('KeyS') || keys.has('ArrowDown')),
    };
    if (world.level.boss && !state.boss?.defeated) {
      const clock = music.getClock('boss');
      if (clock && !clock.local) input.musicTime = clock.ready ? clock.time : 0;
    }
    const simulationStarted = performance.now();
    state = world.update(dt, input);
    simulationMilliseconds = performance.now() - simulationStarted;
    jumpQueued = false;
    interactQueued = false;
    pipeQueued = false;
    attackQueued = false;
    queuedAttackFacing = null;
    dashQueued = false;
    repairQueued = false;
    elapsed += dt;
    processEvents(now);
    audio.update(state, dt, { reel: input.reel, paused: mode === 'paused' || document.hidden, listenerX: state.player.x, listenerY: state.player.y, width: renderer.width || 1280 });
  } else if (mode === 'dying' && now >= respawnAt) checkpointReset();
  else if (mode === 'travel') advanceDoorTravel(dt);
  else if (mode === 'collapse') advanceCollapse(dt);
  else if (mode === 'passage') advancePipeTravel(dt);
  else if (mode === 'ending') advanceEnding(dt);
  if (endingFrame && (mode === 'ending' || (mode === 'paused' && pausedMode === 'ending'))) {
    renderer.draw(null, mode === 'paused' ? 0 : dt, { mode, reducedMotion, ending: endingFrame });
  } else if (world && state && ['playing', 'paused', 'dying', 'travel', 'passage', 'collapse'].includes(mode)) {
    if (pointerClient) pointer = renderer.toWorld(pointerClient.x, pointerClient.y);
    const candidate = pointer && world.findGrappleTarget(pointer.x, pointer.y);
    const aimTarget = candidate ? { id: candidate.id, kind: candidate.kind, point: { ...candidate.point }, reach: candidate.reach } : null;
    const renderStarted = performance.now();
    renderer.draw(state, mode === 'paused' ? 0 : dt, { pointer, aimTarget, grappleSource, mode, reducedMotion, pipeTransit, doorTransit, escapePrelude: collapsePrelude, ending: endingFrame, showHints: save.showHints !== false });
    if (mode === 'playing' && now - lastTimingSample >= 500) {
      // Read-only diagnostics for checking real input and rendering in browsers.
      hudData(canvas, 'frameMs', Math.round(frameMilliseconds));
      hudData(canvas, 'renderMs', Math.round((performance.now() - renderStarted) * 10) / 10);
      hudData(canvas, 'simulationMs', Math.round(simulationMilliseconds * 10) / 10);
      hudData(canvas, 'visibility', document.visibilityState);
      lastTimingSample = now;
    }
    updateHud();
  }
  if (now >= hurtUntil) $('hit-flash').classList.remove('show');
  if (now >= noticeUntil) $('field-notice').classList.remove('visible');
  music.update(dt);
  requestAnimationFrame(frame);
}

const gameKeys = new Set(['KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyE', 'KeyF', 'KeyR', 'KeyH', 'KeyJ', 'KeyZ', 'KeyK', 'ShiftLeft', 'ShiftRight', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
addEventListener('keydown', event => {
  const openDialog = [...document.querySelectorAll('dialog[open]')].at(-1);
  const menu = openDialog || (mode === 'paused' ? $('pause-screen') : mode === 'title' ? $('title-screen') : null);
  if (menu) {
    const editing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    const buttons = [...menu.querySelectorAll('button:not(:disabled)')].filter(button => !button.hidden && button.getClientRects().length);
    if (!editing && ['ArrowUp', 'ArrowDown'].includes(event.code) && buttons.length) {
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement);
      const nextIndex = index < 0 ? (event.code === 'ArrowDown' ? 0 : buttons.length - 1) : (index + (event.code === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length;
      buttons[nextIndex].focus({ preventScroll: false });
      return;
    }
    if (!openDialog && mode === 'paused' && event.code === 'Tab' && buttons.length) {
      const index = buttons.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); buttons.at(-1).focus(); }
      else if (!event.shiftKey && (index < 0 || index === buttons.length - 1)) { event.preventDefault(); buttons[0].focus(); }
    }
    if (openDialog) return;
  }
  if (mode === 'playing' && state?.cinematic) {
    if (['Escape', 'Enter', 'Space', 'KeyF'].includes(event.code)) {
      if (['Enter', 'Space'].includes(event.code) && document.activeElement?.tagName === 'BUTTON') return;
      event.preventDefault();
      if (!event.repeat) advanceScene(event.code === 'Escape');
    } else if (gameKeys.has(event.code)) event.preventDefault();
    return;
  }
  if (mode === 'ending') {
    if (event.code === 'Escape') { event.preventDefault(); if (!event.repeat) skipEnding(); }
    else if (event.code === 'Space' && document.activeElement?.tagName !== 'BUTTON') { event.preventDefault(); if (!event.repeat) pause(); }
    else if (gameKeys.has(event.code) && document.activeElement?.tagName !== 'BUTTON') event.preventDefault();
    return;
  }
  if (event.code === 'Escape') {
    if (event.repeat) { event.preventDefault(); return; }
    if (mode === 'playing' || mode === 'passage' || mode === 'travel' || mode === 'collapse') { event.preventDefault(); pause(); }
    else if (mode === 'paused') { event.preventDefault(); resume(); }
    return;
  }
  if (mode !== 'playing' || !gameKeys.has(event.code)) return;
  event.preventDefault();
  // A key held through a scene or pause must be released before it can act.
  if (event.repeat && !keys.has(event.code)) return;
  keys.add(event.code);
  if (event.code === 'Space' && !event.repeat) { jumpQueued = true; touchQueueOwners.delete('jump'); }
  if (event.code === 'KeyF' && !event.repeat) interactQueued = true;
  if (['KeyS', 'ArrowDown'].includes(event.code) && !event.repeat && !world?.rope) pipeQueued = true;
  if (['KeyJ', 'KeyZ'].includes(event.code) && !event.repeat) { attackQueued = true; queuedAttackFacing = null; touchQueueOwners.delete('attack'); }
  if (['ShiftLeft', 'ShiftRight', 'KeyK'].includes(event.code) && !event.repeat && !world.level.escape) { dashQueued = true; touchQueueOwners.delete('dash'); }
  if (event.code === 'KeyH' && !event.repeat) repairQueued = true;
  if (event.code === 'KeyR' && !event.repeat) checkpointReset();
  if (event.code === 'KeyE' && !event.repeat) tryAutoGrapple();
});
addEventListener('keyup', event => {
  keys.delete(event.code);
  if (mode === 'playing' && event.code === 'KeyE' && grappleSource === 'auto' && !touchDown('grapple')) {
    world?.releaseGrapple(); grappleSource = null;
  }
});

function queuePointerAttack() {
  attackQueued = true;
  touchQueueOwners.delete('attack');
  queuedAttackFacing = Math.sign(pointer.x - state.player.x) || state.player.facing;
}
canvas.addEventListener('pointermove', event => {
  pointerClient = { x: event.clientX, y: event.clientY };
  pointer = renderer?.toWorld(event.clientX, event.clientY) || null;
  if (event.pointerType !== 'mouse' || ![primaryPointer, attackPointer].includes(event.pointerId)) return;
  // Additional mouse-button presses and releases arrive as pointermove events.
  // Read their button bits directly: preventDefault on pointerdown suppresses
  // compatibility mouse events, so those cannot reliably track a chord.
  const canPress = mode === 'playing' && !state.inputLocked;
  if (event.buttons & 1) {
    if (canPress && attackPointer === null) { attackPointer = event.pointerId; queuePointerAttack(); }
  } else if (attackPointer === event.pointerId) attackPointer = null;
  if (event.buttons & 2) {
    if (canPress && primaryPointer === null) {
      primaryPointer = event.pointerId;
      if (world.setGrapple(pointer.x, pointer.y)) grappleSource = 'pointer';
    }
  } else if (primaryPointer === event.pointerId) {
    primaryPointer = null;
    if (grappleSource === 'pointer') { world?.releaseGrapple(); grappleSource = null; }
  }
  if (primaryPointer === null && attackPointer === null && canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
});
canvas.addEventListener('pointerleave', () => { if (primaryPointer === null && attackPointer === null) { pointer = null; pointerClient = null; } });
canvas.addEventListener('pointerdown', event => {
  if (mode !== 'playing' || state.inputLocked || ![0, 2].includes(event.button)) return;
  event.preventDefault();
  canvas.focus({ preventScroll: true });
  pointerClient = { x: event.clientX, y: event.clientY };
  pointer = renderer.toWorld(event.clientX, event.clientY);
  if (event.button === 0) {
    attackPointer = event.pointerId;
    queuePointerAttack();
    canvas.setPointerCapture(event.pointerId);
    return;
  }
  if (primaryPointer !== null) return;
  primaryPointer = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
  if (world.setGrapple(pointer.x, pointer.y)) grappleSource = 'pointer';
});
function releasePointer(event) {
  const wasAttack = event.pointerId === attackPointer, wasGrapple = event.pointerId === primaryPointer;
  if (!wasAttack && !wasGrapple) return;
  if (wasAttack && (event.type === 'pointercancel' || event.type === 'lostpointercapture')) {
    if (queuedAttackFacing !== null) { attackQueued = false; queuedAttackFacing = null; }
    world?.combat?.cancelQueuedPointerAttack?.();
  }
  if (wasAttack) attackPointer = null;
  if (wasGrapple) primaryPointer = null;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  if (wasGrapple && grappleSource === 'pointer') { world?.releaseGrapple(); grappleSource = null; }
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
    if (mode !== 'playing' || state.inputLocked) return;
    if (button.dataset.touch === 'dash' && world.level.escape) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    touchPointers.set(event.pointerId, button.dataset.touch);
    button.classList.add('held');
    const action = button.dataset.touch;
    if (['jump', 'attack', 'dash'].includes(action)) touchQueueOwners.set(action, event.pointerId);
    if (action === 'jump') jumpQueued = true;
    if (action === 'attack') { attackQueued = true; queuedAttackFacing = null; }
    if (action === 'dash') dashQueued = true;
    if (button.dataset.touch === 'grapple') tryAutoGrapple();
  });
  const release = event => {
    const action = touchPointers.get(event.pointerId);
    if (action !== button.dataset.touch) return;
    touchPointers.delete(event.pointerId);
    const remaining = [...touchPointers].find(([, held]) => held === action);
    if (!remaining) button.classList.remove('held');
    if (touchQueueOwners.get(action) === event.pointerId) {
      if (remaining) touchQueueOwners.set(action, remaining[0]);
      else if (event.type === 'pointercancel' || event.type === 'lostpointercapture') {
        // Cancel only this touch's pending action. A later keyboard or mouse
        // press owns its own queue and an already active move is left alone.
        touchQueueOwners.delete(action);
        if (action === 'jump') jumpQueued = false;
        if (action === 'attack') { attackQueued = false; queuedAttackFacing = null; }
        if (action === 'dash') dashQueued = false;
        world?.cancelQueuedAction?.(action);
      }
    }
    if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
    if (mode === 'playing' && action === 'grapple' && !touchDown('grapple') && !keys.has('KeyE') && grappleSource === 'auto') { world?.releaseGrapple(); grappleSource = null; }
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('contextmenu', event => event.preventDefault());
});

function openNewGame() {
  refreshDifficulty();
  $('new-game-warning').hidden = !save.journey;
  $('difficulty-dialog').showModal();
  document.querySelector(`[data-difficulty="${save.difficulty}"]`).focus();
}
$('start-button').addEventListener('click', openNewGame);
$('begin-button').addEventListener('click', () => { renderer?.resetPresentation?.(); startChapter(0); });
document.querySelectorAll('[data-difficulty]').forEach(button => button.addEventListener('click', () => {
  save.difficulty = normaliseDifficulty(button.dataset.difficulty); refreshDifficulty(); persist();
}));
$('workshop-button').addEventListener('click', openWorkshop);
$('pause-workshop-button').addEventListener('click', openWorkshop);
$('workshop-dialog').addEventListener('close', () => { if (mode === 'paused') $('pause-workshop-button').focus({ preventScroll: true }); });
$('scene-next').addEventListener('click', () => advanceScene());
$('scene-skip').addEventListener('click', () => advanceScene(true));
$('practice-difficulty').addEventListener('change', event => {
  save.difficulty = normaliseDifficulty(event.target.value); refreshDifficulty(); persist();
});
$('hints-toggle').checked = save.showHints !== false;
document.body.dataset.hints = String(save.showHints !== false);
$('hints-toggle').addEventListener('change', event => {
  save.showHints = event.target.checked; document.body.dataset.hints = String(save.showHints); persist();
});
$('motion-toggle').checked = reducedMotion;
$('motion-toggle').addEventListener('change', event => {
  reducedMotion = event.target.checked; save.reducedMotion = reducedMotion; persist();
});
$('continue-button').addEventListener('click', () => startChapter(Math.max(0, LEVELS.findIndex(level => level.id === save.journey?.levelId)), { resumeSave: true }));
$('chapters-button').addEventListener('click', openChapters);
$('howto-button').addEventListener('click', () => $('help-dialog').showModal());
$('credits-button').addEventListener('click', openCredits);
$('credits-epilogue').addEventListener('click', replaySavedEnding);
$('pause-button').addEventListener('click', pause);
$('resume-button').addEventListener('click', resume);
$('restart-button').addEventListener('click', checkpointReset);
$('interact-button').addEventListener('click', () => { if (mode === 'playing') { interactQueued = true; canvas.focus({ preventScroll: true }); } });
$('repair-button').addEventListener('click', () => { if (mode === 'playing') { repairQueued = true; canvas.focus({ preventScroll: true }); } });
$('home-button').addEventListener('click', title);
$('ending-replay').addEventListener('click', ending);
$('ending-home').addEventListener('click', title);
$('ending-skip').addEventListener('click', skipEnding);
$('ending-pause').addEventListener('click', pause);
$('reload-button').addEventListener('click', () => location.reload());
function toggleSound() {
  save.muted = !save.muted;
  audio.unlock(); audio.setMuted(save.muted); music.setMuted(save.muted); music.unlock(); updateSoundLabel(); persist();
  if ($('music-dialog').open) $('music-status').textContent = save.muted ? '소리 꺼짐' : '소리 켜짐';
}
$('mute-button').addEventListener('click', toggleSound);
$('music-toggle').addEventListener('click', toggleSound);
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); syncMusic(); });
let touchLandscape = innerWidth > innerHeight;
addEventListener('resize', () => {
  const landscape = innerWidth > innerHeight;
  if (landscape !== touchLandscape && (touchPointers.size || keys.size || primaryPointer !== null || attackPointer !== null)) pause();
  touchLandscape = landscape;
  renderer?.resize();
});
addEventListener('orientationchange', pause);
addEventListener('pagehide', () => { clearInputs(); audio.setPaused(true); music.setPaused(true); });

function openMusic() {
  $('music-volume').value = Math.round(save.musicVolume * 100);
  $('music-volume-value').textContent = `${Math.round(save.musicVolume * 100)}%`;
  $('sfx-volume').value = Math.round(save.sfxVolume * 100);
  $('sfx-volume-value').textContent = `${Math.round(save.sfxVolume * 100)}%`;
  $('music-dialog').showModal();
  music.unlock();
}
for (const id of ['music-button', 'pause-music-button']) $(id).addEventListener('click', openMusic);
$('sfx-volume').addEventListener('input', event => {
  save.sfxVolume = Number(event.target.value) / 100;
  $('sfx-volume-value').textContent = `${Math.round(save.sfxVolume * 100)}%`;
  audio.setVolume(save.sfxVolume); persist();
});
$('music-volume').addEventListener('input', event => {
  save.musicVolume = bound(Number(event.target.value) / 100, 0, 1);
  $('music-volume-value').textContent = `${event.target.value}%`;
  music.setVolume(save.musicVolume); music.unlock(); persist();
});

async function loadAssets() {
  const assets = {};
  const items = [
    ['repairer', './assets/repairer-atlas.png'],
    ['objects', './assets/objects-atlas.png'],
    ['mechanisms', './assets/mechanisms-atlas.png'],
    ['boss', './assets/boss-atlas.png'],
    ['heart', './assets/heart-atlas.png'],
    ['enemies', './assets/enemies-atlas.png'],
    ['interior', './assets/tower-interior.png'],
    ['roof', './assets/tower-roof.png'],
    ['cover', './assets/cover.png'],
    ['pipe', './assets/service-pipe.png'],
    ['warden', './assets/warden-rig.png'],
    ['groundDefenders', './assets/ground-defenders.png'],
    ['airDefenders', './assets/air-defenders.png'],
    ['repairerRig', './assets/repairer-rig.png'],
    ['endingClocks', './assets/ending-clocks.png'],
  ];
  let loaded = 0;
  const metadata = [['repairerMeta', './assets/repairer-atlas.json'], ['objectsMeta', './assets/objects-atlas.json'], ['mechanismsMeta', './assets/mechanisms-atlas.json'], ['bossMeta', './assets/boss-atlas.json'], ['heartMeta', './assets/heart-atlas.json'], ['enemiesMeta', './assets/enemies-atlas.json'], ['pipeMeta', './assets/service-pipe.json'], ['wardenMeta', './assets/warden-rig.json'], ['groundDefendersMeta', './assets/ground-defenders.json'], ['airDefendersMeta', './assets/air-defenders.json'], ['repairerRigMeta', './assets/repairer-rig.json'], ['endingClocksMeta', './assets/ending-clocks.json'], ['bossBeatMap', './music/boss-beats.json']];
  const progress = () => { $('loading-detail').textContent = `${++loaded} / ${items.length + metadata.length}`; };
  await Promise.all([
    ...items.map(async ([key, path]) => {
      const img = new Image();
      img.src = new URL(path, import.meta.url).href;
      await img.decode();
      assets[key] = img;
      progress();
    }),
    ...metadata.map(async ([key, path]) => {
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
  for (const level of LEVELS) for (const portal of level.portals || []) portal.rewardIds = (BONUS_ROOMS[portal.roomId]?.rewardPickups || []).map(reward => reward.id);
  const encounter = LEVELS.find(level => level.boss);
  if (encounter && assets.bossBeatMap) Object.assign(encounter.boss, {
    beatTimes: assets.bossBeatMap.beatTimes, bpm: assets.bossBeatMap.bpm,
    offset: assets.bossBeatMap.offset, musicDuration: assets.bossBeatMap.duration,
    beatAccents: assets.bossBeatMap.beatAccents, phraseEnergy: assets.bossBeatMap.phraseEnergy,
  });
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
