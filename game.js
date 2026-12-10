import { PhysicsWorld, PHYSICS } from './game-physics.js?v=3.0.1';
import { GameRenderer } from './game-renderer.js?v=3.0.1';
import { GameAudio } from './game-audio.js?v=3.0.1';
import { GameMusic, MUSIC_SCENES } from './game-music.js?v=3.0.1';
import { LEVELS } from './levels.js?v=3.0.1';

const $ = id => document.getElementById(id);
const canvas = $('game');
const storageKey = 'brassbound.records.v4';
const LAST_CHAPTER = LEVELS.length - 1;
const TOTAL_CORES = LEVELS.reduce((total, level) => total + level.collectibles.length, 0);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const bound = (value, low, high) => Math.max(low, Math.min(high, value));
const formatTime = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function readSave() {
  try {
    const currentSave = localStorage.getItem(storageKey);
    const stored = JSON.parse(currentSave || '{}') || {};
    // Combat changes route times. Keep earlier records untouched;
    // carry forward the selected chapter and sound preferences only.
    const previousV3 = currentSave ? null : JSON.parse(localStorage.getItem('brassbound.records.v3') || 'null');
    const previousV2 = currentSave || previousV3 ? null : JSON.parse(localStorage.getItem('brassbound.records.v2') || 'null');
    const previousV1 = currentSave || previousV3 || previousV2 ? null : JSON.parse(localStorage.getItem('brassbound.records.v1') || '{}');
    const previous = previousV3 || previousV2 || previousV1;
    const oldId = previousV3?.currentId || (previousV3 && LEVELS[previousV3.current]?.id) || previousV2?.currentId || (previousV2 && ['gatehouse', 'counterweight', 'pendulums', 'freight', 'boiler', 'heart', 'engine'][previousV2.current]) || ['gatehouse', 'counterweight', 'pendulums', 'heart'][previousV1?.current];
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
      muted: (currentSave ? stored.muted : previous?.muted) === true,
      musicVolume: Number.isFinite(preferences?.musicVolume) ? bound(preferences.musicVolume, 0, 1) : .32 };
  } catch { return { records: {}, current: null, currentId: null, muted: false, musicVolume: .32 }; }
}

const save = readSave();
function persist() { try { localStorage.setItem(storageKey, JSON.stringify(save)); } catch { /* Play remains available in private browsing. */ } }
const audio = new GameAudio({ muted: save.muted, volume: .36 });
const music = new GameMusic({ muted: save.muted, volume: save.musicVolume });
let renderer, world, state;
let mode = 'loading', chapterIndex = 0, elapsed = 0, lastEvent = 0;
let previousFrame = 0, lastHud = '', nextAutoAim = 0;
let respawnAt = 0, travelAt = 0;
let pointer = null, pointerClient = null, primaryPointer = null, grappleSource = null, jumpQueued = false, interactQueued = false;
let attackQueued = false, dashQueued = false;
let sectionIndex = -1, musicPreview = null;
let musicMenuPosition = null, hurtUntil = 0;
const keys = new Set();
const touchPointers = new Map();
const touchDown = name => [...touchPointers.values()].some(value => value === name);
const screens = ['loading', 'title', 'play', 'pause', 'ending'];

function setMode(next) {
  mode = next;
  document.body.dataset.mode = next;
  const playVisible = ['playing', 'paused', 'dying', 'travel', 'ending'].includes(next);
  for (const screen of screens) $(screen + '-screen').hidden = screen === 'play' ? !playVisible : !(
    (screen === 'pause' && next === 'paused') || screen === next
  );
  if (playVisible) requestAnimationFrame(() => renderer?.resize());
  syncMusic();
}

function syncMusic() {
  const scene = musicPreview || (mode === 'title' ? 'title' : mode === 'ending' || state?.boss?.defeated ? 'ending' : LEVELS[chapterIndex].music || 'explore');
  music.setScene(scene);
  music.setPaused(document.hidden || (!musicPreview && (mode === 'paused' || mode === 'loading' || $('music-dialog').open)));
}

function clearInputs() {
  keys.clear();
  jumpQueued = false;
  interactQueued = false;
  attackQueued = false;
  dashQueued = false;
  touchPointers.clear();
  document.querySelectorAll('[data-touch]').forEach(button => button.classList.remove('held'));
  if (primaryPointer !== null && canvas.hasPointerCapture(primaryPointer)) canvas.releasePointerCapture(primaryPointer);
  primaryPointer = null;
  grappleSource = null;
  world?.releaseGrapple(false);
}

function announce(message) {
  $('game-toast').textContent = message;
}

function updateSoundLabel() {
  $('mute-button').setAttribute('aria-pressed', String(save.muted));
  $('mute-button').setAttribute('aria-label', save.muted ? '소리 켜기' : '소리 끄기');
  $('mute-button').textContent = save.muted ? '소리 꺼짐' : '소리 켜짐';
  $('music-toggle').textContent = save.muted ? '전체 소리 켜기' : '전체 소리 끄기';
}

function title() {
  clearInputs();
  world?.destroy();
  world = null;
  state = null;
  document.body.dataset.encounter = 'false';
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
  sectionIndex = -1;
  pointer = null;
  pointerClient = null;
  renderer.setLevel(level);
  renderer.snapTo?.(state.player);
  save.current = index;
  save.currentId = level.id;
  persist();
  audio.setPaused(false);
  audio.unlock();
  if (level.boss) music.restart('boss');
  music.unlock();
  $('chapter-number').textContent = `${String(index + 1).padStart(2, '0')} / ${String(LEVELS.length).padStart(2, '0')}`;
  $('chapter-name').textContent = level.name;
  $('chapter-objective').textContent = level.objective;
  $('death-flash').classList.remove('show');
  $('game-toast').textContent = '';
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
  interactQueued = false;
  attackQueued = false;
  dashQueued = false;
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
  music.unlock();
  grappleSource = world?.rope ? 'auto' : null;
  previousFrame = performance.now();
  setMode('playing');
  canvas.focus({ preventScroll: true });
  if (world?.rope) announce('매달린 줄을 유지했습니다.');
}

function checkpointReset() {
  if (!world) return;
  clearInputs();
  state = world.reset({ checkpoint: true });
  if (LEVELS[chapterIndex].boss) music.restart('boss');
  renderer.snapTo?.(state.player);
  lastEvent = world.eventSequence;
  $('death-flash').classList.remove('show');
  audio.setPaused(false);
  audio.unlock();
  music.unlock();
  setMode('playing');
  canvas.focus({ preventScroll: true });
  announce(state.checkpoint ? '랜턴에서 다시 시작합니다.' : '구역 처음에서 다시 시작합니다.');
  updateHud();
}

function finishChapter() {
  const level = LEVELS[chapterIndex];
  const cores = state.collected.length;
  const prior = save.records[level.id];
  save.records[level.id] = { time: prior ? Math.min(prior.time, elapsed) : elapsed, cores: Math.max(prior?.cores || 0, cores) };
  save.current = Math.min(chapterIndex + 1, LEVELS.length - 1);
  save.currentId = LEVELS[save.current].id;
  persist();
  clearInputs();
  travelAt = performance.now() + 800;
  setMode('travel');
  announce(chapterIndex === LAST_CHAPTER ? '도시의 통제가 해제됐습니다.' : `${level.name}을 지나 다음 구역으로 이동합니다.`);
}

function ending() {
  const total = LEVELS.reduce((sum, level) => sum + (save.records[level.id]?.cores || 0), 0);
  $('ending-cores').textContent = `${total} / ${TOTAL_CORES}`;
  music.unlock();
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
    subtitle.textContent = level.difficulty ? `${level.difficulty} · ${level.subtitle}` : level.subtitle;
    copy.append(name, subtitle);
    const record = document.createElement('span');
    record.className = 'chapter-record';
    const best = save.records[level.id];
    record.textContent = best ? `${level.boss ? '격파' : `◆ ${best.cores}/${level.collectibles.length}`} · ${formatTime(best.time)}` : level.boss ? '보스 도전' : '들어가기';
    button.append(number, copy, record);
    button.addEventListener('click', () => startChapter(index));
    list.append(button);
  });
  $('chapters-dialog').showModal();
}

function tryAutoGrapple() {
  if (!world || mode !== 'playing' || state.rope) return;
  const player = state.player;
  if (state.boss?.core?.open && !state.boss.defeated) {
    const core = state.boss.core;
    if (Math.hypot(core.x - player.x, core.y - player.y) < PHYSICS.grappleRange - 4 && world.setGrapple(core.x, core.y)) {
      grappleSource = 'auto';
      return;
    }
  }
  const facing = (keys.has('KeyD') || keys.has('ArrowRight') || touchDown('right')) ? 1 :
    (keys.has('KeyA') || keys.has('ArrowLeft') || touchDown('left')) ? -1 : player.facing;
  const candidates = [
    ...state.anchors.map(anchor => ({ ...anchor, anchor: true })),
    ...state.bodies.filter(body => body.magnetic && !body.isStatic),
  ].map(target => {
    const distance = Math.hypot(target.x - player.x, target.y - player.y);
    const behind = (target.x - player.x) * facing < -70;
    return { target, distance, score: distance + (behind ? 330 : 0) + (target.anchor ? 0 : 150) };
  }).filter(item => item.distance < PHYSICS.grappleRange + 6 && world.findGrappleTarget(item.target.x, item.target.y))
    .sort((a, b) => a.score - b.score);
  const target = candidates[0]?.target;
  if (target) {
    world.setGrapple(target.x, target.y);
    grappleSource = 'auto';
  }
}

function nearbyDevice() {
  if (!state) return null;
  return (state.levers || []).filter(lever => lever.enabled !== false && Math.hypot(lever.x - state.player.x, lever.y - state.player.y) <= (lever.radius || 95))
    .sort((a, b) => Math.hypot(a.x - state.player.x, a.y - state.player.y) - Math.hypot(b.x - state.player.x, b.y - state.player.y))[0] || null;
}

function updateHud() {
  if (!state) return;
  const level = LEVELS[chapterIndex];
  const label = `${state.collected.length} / ${LEVELS[chapterIndex].collectibles.length}`;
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
  const progress = bound((state.player.x - level.spawn.x) / Math.max(1, level.exit.x - level.spawn.x), 0, 1);
  $('journey-progress').style.transform = `scaleX(${progress.toFixed(3)})`;
  const nearby = nearbyDevice();
  $('interact-button').hidden = !nearby || mode !== 'playing';
  if (nearby) {
    const isValve = (state.sequenceLocks || []).some(lock => lock.levers.includes(nearby.id));
    const action = isValve ? `밸브 ${nearby.label || nearby.glyph || ''} 돌리기` : nearby.label || (nearby.active ? '레버 되돌리기' : '레버 당기기');
    $('interact-button').textContent = `${matchMedia('(pointer: coarse)').matches ? '' : 'F · '}${action}`;
  }
  const combat = state.combat;
  const playerHp = Math.max(0, combat?.hp ?? state.player.hp ?? state.boss?.playerHp ?? 5);
  const playerMaxHp = combat?.maxHp ?? state.player.maxHp ?? 5;
  $('player-health').hidden = false;
  $('player-health').textContent = '▰'.repeat(playerHp) + '▱'.repeat(Math.max(0, playerMaxHp - playerHp));
  $('player-health').setAttribute('aria-label', `남은 체력 ${playerHp} / ${playerMaxHp}`);
  const dash = combat?.dash;
  const dashReady = dash?.ready ?? true;
  const charge = dashReady ? 1 : bound(1 - (dash?.cooldown || 0) / .72, 0, 1);
  $('dash-ready-fill').style.transform = `scaleX(${charge})`;
  $('dash-indicator').classList.toggle('ready', dashReady);
  $('dash-indicator').setAttribute('aria-label', dashReady ? '회피 준비됨' : '회피 충전 중');
  document.querySelector('[data-touch="dash"]').classList.toggle('cooling', !dashReady);
  const guardian = (state.enemies || []).filter(enemy => enemy.miniboss && !enemy.defeated && Math.hypot(enemy.x - state.player.x, enemy.y - state.player.y) < 700)
    .sort((a, b) => Math.abs(a.x - state.player.x) - Math.abs(b.x - state.player.x))[0];
  const threat = state.boss || guardian;
  $('boss-hud').hidden = !threat;
  $('core-counter').hidden = !!state.boss;
  document.body.dataset.encounter = String(!!threat);
  if (threat) {
    const hp = bound(threat.hp / Math.max(1, threat.maxHp), 0, 1);
    $('boss-name').textContent = threat.name || threat.label || '봉인기관';
    $('boss-health-fill').style.transform = `scaleX(${hp})`;
    $('boss-health').setAttribute('aria-valuenow', String(threat.hp));
    $('boss-health').setAttribute('aria-valuemax', String(threat.maxHp));
    $('boss-health').setAttribute('aria-label', `${threat.name || threat.label || '기관'} 내구도`);
    $('boss-phase').textContent = threat.defeated ? '통제 해제' : state.boss ? (threat.stage === 'hatching' ? '외피 파열' : threat.phase === 2 ? '통제핵' : '외피') : '통제 기계';
    $('boss-hint').textContent = threat.defeated ? '출구 개방' : threat.hint || (threat.vulnerable ? '노출된 장치를 타격하세요' : '예고를 읽고 공격 뒤에 파고드세요');
    $('boss-hud').classList.toggle('core-open', !!(threat.vulnerable || threat.vulnerability?.open || threat.core?.open));
    $('boss-hud').dataset.form = threat.stage || 'guardian';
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
    section: String(sectionIndex + 1),
    leverActive: (state.levers || []).some(lever => lever.active),
    nearbyDevice: nearby?.id || '',
    sequenceSolved: (state.sequenceLocks || []).filter(lock => lock.complete).length,
    sequenceProgress: (state.sequenceLocks || []).map(lock => `${lock.id}:${lock.progress}/${lock.total}`).join(','),
    liftMoving: (state.lifts || []).some(lift => Math.abs(lift.velocity?.x || 0) + Math.abs(lift.velocity?.y || 0) > .01),
    fragileBroken: (state.fragiles || []).some(beam => beam.broken),
    steamActive: (state.steamJets || []).some(jet => jet.active),
    bossHp: state.boss?.hp ?? '', bossPhase: state.boss?.phase ?? '',
    playerHp, playerMaxHp, attackActive: combat?.attack?.active ?? false, dashActive: dash?.active ?? false, dashReady,
    enemyAlive: (state.enemies || []).filter(enemy => !enemy.defeated).length,
    enemies: (state.enemies || []).map(enemy => `${enemy.id}:${enemy.hp}`).join(','),
    guardianHp: guardian?.hp ?? '',
    bossForm: state.boss?.stage || '', bossPattern: state.boss?.pattern || '', bossAttackState: state.boss?.attackState || '',
    bossOpen: state.boss?.core?.open ?? false,
    bossDefeated: state.boss?.defeated ?? false,
    bossBeat: state.boss?.beatIndex ?? '',
    bossStaggered: state.boss?.staggered ?? false,
    musicTime: state.boss ? Number(state.boss.musicTime || 0).toFixed(3) : '',
  });
}

function processEvents(now) {
  for (const event of state.events) {
    if (event.seq <= lastEvent) continue;
    lastEvent = event.seq;
    const close = !Number.isFinite(event.x) || Math.abs(event.x - state.player.x) < 750;
    switch (event.type) {
      case 'jump': audio.jump(); renderer.burst(event.x, event.y, '#a29579', 6, .4); break;
      case 'land':
        audio.landing(event.strength);
        renderer.burst(event.x, event.y, '#a29579', 4 + Math.floor(event.strength * 8), .5);
        if (!reducedMotion && event.strength > .62) renderer.shake(2.2);
        break;
      case 'impact': if (event.strength > .55) renderer.burst(event.x, event.y, '#b99a66', 5, .6); break;
      case 'grapple': audio.grapple(); renderer.burst(event.x, event.y, '#dfc486', 9, .75); break;
      case 'release': audio.release(); break;
      case 'ropeBlocked': audio.release(); grappleSource = null; break;
      case 'collect': audio.collect(state.collected.length); renderer.burst(event.x, event.y, '#a8e4cf', 14, .75); break;
      case 'checkpoint': audio.checkpoint(); renderer.burst(event.x, event.y, '#e8bc72', 12, .6); announce('체크포인트 저장. 체력을 회복했습니다.'); break;
      case 'door': if (close) audio.gate(event.open); break;
      case 'lever': audio.lever(event.active); break;
      case 'sequenceProgress': audio.puzzleStep(event.progress, event.complete); break;
      case 'sequenceReset': audio.puzzleReset(); break;
      case 'crack': audio.crack(); renderer.burst(event.x, event.y, '#b99a66', 5, .4); break;
      case 'break': audio.crack(true); renderer.burst(event.x, event.y, '#9e9276', 10, .65); break;
      case 'steam': if (event.active && close) audio.steam(); break;
      case 'playerAttack': audio.attack(); break;
      case 'playerDash': audio.dash(); grappleSource = null; break;
      case 'parry':
        audio.parry(); renderer.burst(event.x, event.y, '#e7f7d4', 15, .7);
        if (!reducedMotion) renderer.shake(2.2);
        break;
      case 'enemyWarning': if (close) audio.enemyWarning(); break;
      case 'enemyAttack': if (close) audio.shot(); break;
      case 'projectile': if (close && event.kind === 'cog') audio.shot(); break;
      case 'armorHit': if (close) { audio.crack(); renderer.burst(event.x, event.y, '#9a927f', 4, .3); } break;
      case 'enemyHit': if (close) { audio.metalHit(); renderer.burst(event.x, event.y, '#e5bc72', 8, .5); } break;
      case 'enemyDefeated':
        if (close) { audio.enemyBreak(!!event.miniboss); renderer.burst(event.x, event.y, '#c89b57', event.miniboss ? 20 : 10, .75); }
        break;
      case 'bossWarning': audio.bossWarning(); break;
      case 'bossAttack': audio.bossWarning(); break;
      case 'bossImpact':
        audio.bossImpact(); renderer.burst(event.x, event.y, '#d3a474', 15, .85);
        if (!reducedMotion) renderer.shake(3.2);
        break;
      case 'bossHit': audio.bossHit(); break;
      case 'bossHatch': audio.hatch(); if (!reducedMotion) renderer.shake(5); break;
      case 'bossPhase': audio.gate(true); break;
      case 'bossStagger': audio.metalHit(); break;
      case 'heal': audio.checkpoint(); break;
      case 'playerHit':
        audio.playerHit();
        if (!reducedMotion) { $('hit-flash').classList.add('show'); hurtUntil = now + 150; }
        break;
      case 'bossDefeated': audio.win(true); music.restart('title'); syncMusic(); announce('초침의 통제가 끊어졌습니다. 출구가 열립니다.'); break;
      case 'death':
        audio.death(); clearInputs(); setMode('dying');
        if (!reducedMotion) renderer.shake(4);
        $('death-flash').classList.add('show'); respawnAt = now + 650; break;
      case 'win': if (!state.boss) audio.checkpoint(); finishChapter(); break;
    }
  }
}

function frame(now) {
  const dt = Math.min(.1, Math.max(0, (now - previousFrame) / 1000 || 0));
  previousFrame = now;
  if (mode === 'playing' && world) {
    if ((keys.has('KeyE') || touchDown('grapple')) && !world.rope && !state.combat?.dash?.active && !dashQueued && now > nextAutoAim) {
      tryAutoGrapple(); nextAutoAim = now + 120;
    }
    const input = {
      move: Number(keys.has('KeyD') || keys.has('ArrowRight') || touchDown('right')) - Number(keys.has('KeyA') || keys.has('ArrowLeft') || touchDown('left')),
      jump: keys.has('Space') || touchDown('jump'),
      jumpPressed: jumpQueued,
      interactPressed: interactQueued,
      attack: keys.has('KeyJ') || keys.has('KeyZ') || touchDown('attack'),
      attackPressed: attackQueued,
      dash: keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyK') || touchDown('dash'),
      dashPressed: dashQueued,
      reel: Number(keys.has('KeyW') || keys.has('ArrowUp') || touchDown('reel')) - Number(keys.has('KeyS') || keys.has('ArrowDown')),
    };
    if (LEVELS[chapterIndex].boss && !state.boss?.defeated) {
      const clock = music.getClock('boss');
      if (clock && !clock.local) input.musicTime = clock.ready ? clock.time : 0;
    }
    state = world.update(dt, input);
    jumpQueued = false;
    interactQueued = false;
    attackQueued = false;
    dashQueued = false;
    elapsed += dt;
    processEvents(now);
    audio.update({ rope: !!state.rope, tension: state.rope?.tension || 0, reel: input.reel });
  } else if (mode === 'dying' && now >= respawnAt) checkpointReset();
  else if (mode === 'travel' && now >= travelAt) {
    if (chapterIndex === LAST_CHAPTER) ending();
    else startChapter(chapterIndex + 1);
  }
  if (world && state && ['playing', 'paused', 'dying', 'travel', 'ending'].includes(mode)) {
    if (pointerClient) pointer = renderer.toWorld(pointerClient.x, pointerClient.y);
    const candidate = pointer && world.findGrappleTarget(pointer.x, pointer.y);
    const aimTarget = candidate ? { id: candidate.id, kind: candidate.kind, point: { ...candidate.point }, reach: candidate.reach } : null;
    renderer.draw(state, mode === 'paused' ? 0 : dt, { pointer, aimTarget, mode, reducedMotion });
    updateHud();
  }
  if (now >= hurtUntil) $('hit-flash').classList.remove('show');
  music.update(dt);
  if ($('music-dialog').open) {
    const playback = musicPreview && music.getClock(musicPreview);
    $('music-playback').textContent = playback?.playing && playback.ready ? `${MUSIC_SCENES[musicPreview]} · ${formatTime(playback.position)}` : musicPreview ? '음악을 준비하고 있습니다…' : '';
  }
  requestAnimationFrame(frame);
}

const gameKeys = new Set(['KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyE', 'KeyF', 'KeyR', 'KeyJ', 'KeyZ', 'KeyK', 'ShiftLeft', 'ShiftRight', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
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
  if (event.code === 'KeyF' && !event.repeat) interactQueued = true;
  if (['KeyJ', 'KeyZ'].includes(event.code) && !event.repeat) attackQueued = true;
  if (['ShiftLeft', 'ShiftRight', 'KeyK'].includes(event.code) && !event.repeat) dashQueued = true;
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
  if (mode !== 'playing') return;
  if (event.button === 2) { event.preventDefault(); attackQueued = true; canvas.focus({ preventScroll: true }); return; }
  if (event.button !== 0 || primaryPointer !== null) return;
  event.preventDefault();
  canvas.focus({ preventScroll: true });
  const click = renderer.toWorld(event.clientX, event.clientY);
  const lever = (state.levers || []).find(item => item.enabled !== false && Math.hypot(item.x - click.x, item.y - click.y) < 45 && Math.hypot(item.x - state.player.x, item.y - state.player.y) <= (item.radius || 95));
  if (lever) { interactQueued = true; return; }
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
    if (button.dataset.touch === 'attack') attackQueued = true;
    if (button.dataset.touch === 'dash') dashQueued = true;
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
$('pause-chapters-button').addEventListener('click', openChapters);
$('interact-button').addEventListener('click', () => { if (mode === 'playing') { interactQueued = true; canvas.focus({ preventScroll: true }); } });
$('home-button').addEventListener('click', title);
$('ending-replay').addEventListener('click', () => startChapter(0));
$('ending-chapters').addEventListener('click', openChapters);
$('reload-button').addEventListener('click', () => location.reload());
function toggleSound() {
  save.muted = !save.muted;
  audio.unlock(); audio.setMuted(save.muted); music.setMuted(save.muted); music.unlock(); updateSoundLabel(); persist();
  if ($('music-dialog').open) $('music-status').textContent = save.muted ? '전체 소리를 껐습니다. 보스의 박자는 계속 유지됩니다.' : '소리를 켰습니다.';
}
$('mute-button').addEventListener('click', toggleSound);
$('music-toggle').addEventListener('click', toggleSound);
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); syncMusic(); });
addEventListener('resize', () => renderer?.resize());
addEventListener('pagehide', () => { clearInputs(); audio.setPaused(true); music.setPaused(true); });

function refreshMusicMenu() {
  for (const key of Object.keys(MUSIC_SCENES)) {
    const info = music.info(key);
    $(`track-name-${key}`).textContent = info ? `${info.failed ? '재생 불가 · ' : ''}${info.name}` : '아직 선택한 음악 없음';
    $(`track-preview-${key}`).disabled = !info || info.failed;
    $(`track-remove-${key}`).hidden = !info?.local;
    $(`track-preview-${key}`).textContent = musicPreview === key ? '듣기 중지' : '미리 듣기';
  }
}
function openMusic() {
  musicMenuPosition = music.capturePosition();
  refreshMusicMenu();
  $('music-volume').value = Math.round(save.musicVolume * 100);
  $('music-volume-value').textContent = `${Math.round(save.musicVolume * 100)}%`;
  $('music-status').textContent = save.muted ? '현재 전체 소리가 꺼져 있습니다. 아래의 전체 소리 켜기를 눌러 주세요.' : '네 곡이 준비되어 있습니다. 직접 만든 곡으로 바꾸는 경우 이 브라우저에만 적용됩니다.';
  $('music-dialog').showModal();
  syncMusic();
  music.unlock();
}
for (const id of ['music-button', 'pause-music-button']) $(id).addEventListener('click', openMusic);
music.onchange = refreshMusicMenu;
for (const key of Object.keys(MUSIC_SCENES)) {
  $(`track-file-${key}`).addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.disabled = true;
    $('music-status').textContent = '음악을 준비하고 있습니다…';
    try {
      const result = await music.importFile(key, file);
      $('music-status').textContent = result.saved ? '곡을 넣었습니다. 미리 듣거나 게임에서 만나 보세요.' : '곡을 넣었습니다. 현재 브라우저에서는 다음 방문까지 보관할 수 없어 이번 실행에서만 들을 수 있습니다.';
    } catch (error) { $('music-status').textContent = error.message; }
    finally { event.target.disabled = false; event.target.value = ''; refreshMusicMenu(); }
  });
  $(`track-preview-${key}`).addEventListener('click', () => {
    musicPreview = musicPreview === key ? null : key;
    syncMusic();
    music.unlock();
    refreshMusicMenu();
  });
  $(`track-remove-${key}`).addEventListener('click', async () => {
    try {
      await music.remove(key);
      if (musicPreview === key) musicPreview = null;
      syncMusic(); refreshMusicMenu();
      $('music-status').textContent = '이 장면을 원래 음악으로 되돌렸습니다.';
    } catch { $('music-status').textContent = '음악을 지우지 못했습니다. 잠시 후 다시 시도해 주세요.'; }
  });
}
$('music-volume').addEventListener('input', event => {
  save.musicVolume = bound(Number(event.target.value) / 100, 0, 1);
  $('music-volume-value').textContent = `${event.target.value}%`;
  music.setVolume(save.musicVolume); music.unlock(); persist();
});
$('music-dialog').addEventListener('close', () => {
  musicPreview = null;
  music.restorePosition(musicMenuPosition);
  musicMenuPosition = null;
  syncMusic(); refreshMusicMenu();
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
  ];
  let loaded = 0;
  const metadata = [['repairerMeta', './assets/repairer-atlas.json'], ['objectsMeta', './assets/objects-atlas.json'], ['mechanismsMeta', './assets/mechanisms-atlas.json'], ['bossMeta', './assets/boss-atlas.json'], ['heartMeta', './assets/heart-atlas.json'], ['enemiesMeta', './assets/enemies-atlas.json'], ['bossBeatMap', './music/boss-beats.json']];
  const progress = () => { $('loading-detail').textContent = `${++loaded} / ${items.length + metadata.length} · 그림과 기계를 준비하고 있습니다`; };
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
