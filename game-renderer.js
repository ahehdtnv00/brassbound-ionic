// BRASSBOUND — a canvas stage built from the project's generated pixel atlases.
// The renderer never modifies physics state. All object centres, angles and
// cable endpoints come directly from PhysicsWorld.getState().
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const TAU = Math.PI * 2;
const GOLD = '#d7b778';
const TEAL = '#a8dfcf';
const hash = (a, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};
const ready = image => !!image && (image.naturalWidth || image.width) > 0;

export class GameRenderer {
  constructor(canvas, assets = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw new Error('This browser does not provide a 2D canvas.');
    this.assets = assets;
    this.camera = { x: 0, y: 0 };
    this.width = 1280;
    this.height = 720;
    this.level = null;
    this.particles = [];
    this.shakeAmount = 0;
    this.clock = 0;
    this.runDistance = 0;
    this.lastState = null;
    this.reducedMotion = false;
    this.steamEmission = new Map();
    this.previousBoss = null;
    this.bossOpen = 0;
    this.bossHitFlash = 0;
    this.bossStagger = 0;
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 16 / 9;
    this.height = 720;
    this.width = Math.max(320, Math.round(this.height * ratio));
    if (this.canvas.width !== this.width) this.canvas.width = this.width;
    if (this.canvas.height !== this.height) this.canvas.height = this.height;
    this.ctx.imageSmoothingEnabled = false;
    this._clampCamera();
  }

  setLevel(level) {
    this.level = level;
    this.lastState = null;
    this.particles.length = 0;
    this.shakeAmount = 0;
    this.clock = 0;
    this.runDistance = 0;
    this.steamEmission.clear();
    this.previousBoss = null;
    this.bossOpen = 0;
    this.bossHitFlash = 0;
    this.bossStagger = 0;
    const spawn = level?.spawn || { x: 130, y: 564 };
    this.camera.x = spawn.x - this.width * .34;
    this.camera.y = level?.boss ? 0 : spawn.y - 540;
    this._clampCamera();
  }

  snapTo(player) {
    if (!player || !this.level) return;
    const target = this._cameraTarget(player);
    this.camera.x = target.x;
    this.camera.y = target.y;
    this._clampCamera();
  }

  toWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) * this.width / Math.max(1, rect.width) + this.camera.x,
      y: (clientY - rect.top) * this.height / Math.max(1, rect.height) + this.camera.y,
    };
  }

  burst(x, y, color = GOLD, count = 10, strength = 1) {
    const amount = Math.min(this.reducedMotion ? 4 : 32, Math.max(0, Math.round(count)));
    const power = clamp(strength, .1, 4);
    for (let i = 0; i < amount; i++) {
      const angle = Math.random() * TAU;
      const speed = (28 + Math.random() * 108) * power;
      this.particles.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 25,
        age: 0, life: .25 + Math.random() * .48, color,
        size: Math.random() > .82 ? 3 : 2,
      });
    }
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
  }

  shake(amount = 3) {
    if (!this.reducedMotion) this.shakeAmount = Math.max(this.shakeAmount, Math.min(9, amount));
  }

  draw(state, dt = 0, options = {}) {
    if (!state?.player || !this.level) return;
    this.lastState = state;
    this.reducedMotion = !!options.reducedMotion;
    const playing = (options.mode || 'playing') === 'playing';
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, .08);
    const animationStep = playing ? step : 0;
    this.clock += animationStep;
    this.runDistance += Math.abs(state.player.vx) * animationStep;
    this._bossEffects(state.boss, animationStep);
    this._follow(state.player, step);
    this.shakeAmount *= Math.exp(-18 * step);
    const shaken = this.reducedMotion ? 0 : this.shakeAmount;
    const shakeX = Math.sin(this.clock * 93) * shaken;
    const shakeY = Math.cos(this.clock * 71) * shaken * .55;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0b1720';
    ctx.fillRect(0, 0, this.width, this.height);
    this._background();

    ctx.save();
    ctx.translate(-Math.round(this.camera.x) + shakeX, -Math.round(this.camera.y) + shakeY);
    this._scenery(state);
    this._pitDepth();
    this._bossBody(state.boss);
    for (const lift of state.lifts || []) this._liftRails(lift);
    const steamJets = [...(state.steamJets || []), ...(state.boss?.steamJets || [])];
    for (const jet of steamJets) this._steamSupply(jet);
    for (const joint of state.joints || []) this._chain(joint.a, joint.b, false);
    for (const anchor of state.anchors || []) {
      if (anchor.kind === 'bossCore') continue;
      this._chain({ x: anchor.x + 8, y: Math.max(0, this.camera.y - 12) }, { x: anchor.x + 8, y: anchor.y - 30 }, true);
    }
    for (const body of state.bodies || []) {
      if (body.isStatic && body.kind !== 'door' && body.kind !== 'plate' && !body.id.startsWith('wall-')) this._body(body);
    }
    for (const conveyor of state.conveyors || []) this._conveyor(conveyor);
    for (const lift of state.lifts || []) this._lift(lift);
    for (const fragile of state.fragiles || []) this._fragile(fragile);
    this._plateWiring(state);
    this._conveyorWiring(state);
    for (const door of state.doors || []) this._door(door);
    this._exit(state);
    for (const checkpoint of this.level.checkpoints || []) this._checkpoint(checkpoint, state);
    for (const plate of state.plates || []) this._plate(plate);
    for (const body of state.bodies || []) if (!body.isStatic) this._body(body);
    this._bossPistons(state.boss);
    this._puzzleClues(state);
    for (const lever of state.levers || []) if (lever.kind !== 'bossValve') this._lever(lever, state.player, playing, state);
    this._bossNodes(state.boss);
    for (const jet of steamJets) this._steamJet(jet, animationStep);
    for (const anchor of state.anchors || []) if (anchor.kind !== 'bossCore') this._anchor(anchor, state);
    for (const core of state.collectibles || []) if (!core.collected) this._core(core);
    this._rope(state.rope);
    this._player(state.player, state.rope, state.dead);
    this._bossWarnings(state.boss);
    this._particles(animationStep);
    if (playing && options.pointer) this._aim(options.pointer, state, options.aimTarget);
    ctx.restore();
    this._atmosphere();
  }

  _clampCamera() {
    this.camera.x = clamp(this.camera.x, 0, Math.max(0, (this.level?.width || 2400) - this.width));
    this.camera.y = clamp(this.camera.y, 0, Math.min(180, Math.max(0, (this.level?.height || 900) - this.height)));
  }

  _cameraTarget(player) {
    const maxX = Math.max(0, this.level.width - this.width);
    if (this.level.boss) {
      const boss = this.lastState?.boss || this.level.boss;
      const next = (boss.nodes || []).find(node => node.next);
      const focus = boss.core?.open || boss.staggered ? boss.core.x : next?.x ?? boss.x;
      const offset = Math.abs(focus - player.x) < this.width - 120 ? (focus - player.x) * .45 : clamp(focus - player.x, -this.width * .35, this.width * .35) * .3;
      const composed = player.x + offset - this.width / 2;
      return { x: clamp(clamp(composed, player.x - this.width * .82, player.x - this.width * .18), 0, maxX), y: 0 };
    }
    return { x: clamp(player.x - this.width * .34 + (player.vx || 0) * .1, 0, maxX), y: clamp(player.y - 540, 0, 180) };
  }

  _follow(player, dt) {
    const target = this._cameraTarget(player);
    const easeX = 1 - Math.exp(-5.6 * dt);
    const easeY = 1 - Math.exp(-3.8 * dt);
    this.camera.x += (target.x - this.camera.x) * easeX;
    this.camera.y += (target.y - this.camera.y) * easeY;
    this._clampCamera();
  }

  _visible(x, y, w = 80, h = 80) {
    return x + w / 2 >= this.camera.x - 80 && x - w / 2 <= this.camera.x + this.width + 80 &&
      y + h / 2 >= this.camera.y - 80 && y - h / 2 <= this.camera.y + this.height + 80;
  }

  _background() {
    const ctx = this.ctx;
    const theme = this.level.theme;
    const openSky = this.level.id === 'heart' || theme === 'observatory';
    const image = openSky ? this.assets.roof : this.assets.interior;
    if (ready(image)) {
      const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
      const scale = Math.max(this.width / iw, this.height / ih) * 1.2;
      const w = iw * scale, h = ih * scale;
      const maxTravel = Math.max(0, this.level.width - this.width) * .1;
      const parallaxX = this.camera.x * .1 - maxTravel * .5;
      const x = clamp((this.width - w) / 2 - parallaxX, this.width - w, 0);
      const y = clamp((this.height - h) * .4 - this.camera.y * .06, this.height - h, 0);
      ctx.drawImage(image, Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h));
    }
    // A quiet painted background allows the solid stage to remain legible.
    ctx.fillStyle = openSky ? 'rgba(7,20,28,.22)' : 'rgba(5,17,25,.24)';
    ctx.fillRect(0, 0, this.width, this.height);
    const depth = ctx.createLinearGradient(0, this.height * .42, 0, this.height);
    depth.addColorStop(0, 'rgba(7,18,25,0)');
    depth.addColorStop(1, 'rgba(4,12,18,.60)');
    ctx.fillStyle = depth;
    ctx.fillRect(0, 0, this.width, this.height);
    if (this.level.theme === 'freight' || this.level.theme === 'boiler') {
      ctx.fillStyle = this.level.theme === 'freight' ? 'rgba(121,76,38,.055)' : 'rgba(53,119,111,.065)';
      ctx.fillRect(0, 0, this.width, this.height);
    }
    if (theme === 'foundry') {
      const furnace = ctx.createLinearGradient(0, this.height * .45, 0, this.height);
      furnace.addColorStop(0, 'rgba(158,74,32,0)');
      furnace.addColorStop(1, 'rgba(163,79,37,.17)');
      ctx.fillStyle = furnace; ctx.fillRect(0, 0, this.width, this.height);
      // Distant furnace sparks stay behind every collidable surface.
      for (let i = 0; i < 19; i++) {
        const drift = this.reducedMotion ? i * 19 : (this.clock * (9 + i % 6) + i * 43) % 370;
        const x = ((i * 173 + hash(i) * 91 - this.camera.x * .16) % (this.width + 70) + this.width + 70) % (this.width + 70) - 35;
        ctx.fillStyle = `rgba(205,134,74,${Math.max(0, .32 - drift / 1300)})`;
        ctx.fillRect(Math.round(x), Math.round(this.height - drift), 2, i % 4 ? 2 : 3);
      }
    } else if (theme === 'observatory') {
      // Keep the painted open arches, with a cooler hour over the distant city.
      ctx.fillStyle = 'rgba(13,36,61,.30)'; ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  _object(index, x, y, w, h, angle = 0) {
    const image = this.assets.objects;
    const frame = this.assets.objectsMeta?.cellFrames?.[index];
    if (!ready(image) || !frame) return;
    const source = frame.sourceRect, bounds = frame.opaqueBounds;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (angle) ctx.rotate(angle);
    ctx.drawImage(image, source[0] + bounds[0], source[1] + bounds[1], bounds[2], bounds[3], -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  _mechanism(index, x, y, w, h, angle = 0, mirror = false) {
    const image = this.assets.mechanisms;
    const frame = this.assets.mechanismsMeta?.cellFrames?.[index];
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (angle) ctx.rotate(angle);
    if (mirror) ctx.scale(-1, 1);
    if (ready(image) && frame) {
      const source = frame.sourceRect, bounds = frame.opaqueBounds;
      ctx.drawImage(image, source[0] + bounds[0], source[1] + bounds[1], bounds[2], bounds[3], -w / 2, -h / 2, w, h);
    } else {
      // Loading fallback only; the full atlas is preloaded by the game.
      ctx.fillStyle = '#2b393c';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = '#aa9465';
      ctx.fillRect(-w / 2, -h / 2, w, 2);
    }
    ctx.restore();
  }

  _bossSprite(index, x, y, w, h, angle = 0, mirror = false) {
    const image = this.assets.boss, frame = this.assets.bossMeta?.cellFrames?.[index];
    const ctx = this.ctx;
    ctx.save(); ctx.translate(Math.round(x), Math.round(y));
    if (angle) ctx.rotate(angle);
    if (mirror) ctx.scale(-1, 1);
    if (ready(image) && frame) {
      const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
      ctx.drawImage(image, sx + bx, sy + by, bw, bh, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = '#233238'; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = '#a18b5d'; ctx.lineWidth = 2; ctx.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
    }
    ctx.restore();
  }

  _cluePanel(x, y, w, h, status = '') {
    const ctx = this.ctx;
    x = Math.round(x - w / 2); y = Math.round(y - h / 2);
    ctx.fillStyle = '#0b151b'; ctx.fillRect(x + 3, y + 4, w, h);
    ctx.fillStyle = status === 'error' ? '#91624b' : '#86734e'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#c2a673'; ctx.fillRect(x + 2, y, w - 4, 2);
    ctx.fillStyle = '#2b3635'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    ctx.fillStyle = '#18262b'; ctx.fillRect(x + 6, y + 6, w - 12, h - 12);
    for (const dx of [5, w - 8]) for (const dy of [5, h - 8]) {
      ctx.fillStyle = '#c5ac79'; ctx.fillRect(x + dx, y + dy, 3, 3);
      ctx.fillStyle = '#5a5740'; ctx.fillRect(x + dx + 1, y + dy + 2, 2, 1);
    }
    ctx.fillStyle = status === 'error' ? '#d49372' : status === 'ready' ? '#abd9b8' : '#877d59';
    ctx.fillRect(x + w / 2 - 4, y + h - 5, 8, 2);
  }

  _glyph(value, x, y, size = 14, color = '#ddcca3') {
    const ctx = this.ctx;
    const raw = String(value ?? '').trim();
    const glyph = ({ 'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III' })[raw] || raw;
    ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 2;
    if (/^(I|II|III|IV|V)$/.test(glyph)) {
      const gap = Math.max(4, Math.round(size * .32)), line = Math.max(2, Math.round(size * .13));
      const width = glyph.length * gap - gap + line;
      for (let i = 0; i < glyph.length; i++) {
        const px = Math.round(x - width / 2 + i * gap), top = Math.round(y - size / 2);
        if (glyph[i] === 'I') {
          ctx.fillRect(px, top, line, size); ctx.fillRect(px - 1, top, line + 2, 2); ctx.fillRect(px - 1, top + size - 2, line + 2, 2);
        } else {
          ctx.beginPath(); ctx.moveTo(px - 2, top); ctx.lineTo(px + 2, top + size); ctx.lineTo(px + 6, top); ctx.stroke();
        }
      }
    } else if (['left', 'right', 'down', '←', '→'].includes(glyph)) {
      ctx.translate(Math.round(x), Math.round(y));
      if (glyph === 'left' || glyph === '←') ctx.rotate(Math.PI);
      if (glyph === 'down') ctx.rotate(Math.PI / 2);
      ctx.fillRect(-size / 2, -1, size - 3, 3);
      ctx.beginPath(); ctx.moveTo(size / 2, 0); ctx.lineTo(size / 2 - 6, -5); ctx.lineTo(size / 2 - 6, 6); ctx.closePath(); ctx.fill();
    } else {
      ctx.font = `600 ${size}px ui-monospace, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(glyph.slice(0, 5), x, y + .5);
    }
    ctx.restore();
  }

  _pressureGauge(x, y, width, pressure, readyState = false) {
    const ctx = this.ctx, h = width * 358 / 273;
    const value = clamp(pressure, 0, 1);
    this._mechanism(5, x, y, width, h);
    const dialY = y - h * .095, angle = Math.PI * (.75 + value * 1.5);
    ctx.strokeStyle = value > .65 ? '#a35238' : '#2b403b'; ctx.lineWidth = width > 40 ? 2 : 1.5;
    ctx.beginPath(); ctx.moveTo(x, dialY); ctx.lineTo(x + Math.cos(angle) * width * .28, dialY + Math.sin(angle) * width * .28); ctx.stroke();
    ctx.fillStyle = '#34413a'; ctx.fillRect(Math.round(x - 1), Math.round(dialY - 1), 3, 3);
    if (readyState) {
      ctx.fillStyle = '#a9dbbc'; ctx.fillRect(Math.round(x - 2), Math.round(y + h * .39), 4, 3);
    }
  }

  _puzzleClues(state) {
    const locks = Array.isArray(state.sequenceLocks) ? state.sequenceLocks : [];
    for (const clue of this.level.puzzleClues || []) {
      if (!this._visible(clue.x, clue.y, 230, 100)) continue;
      if (clue.kind === 'sequence') {
        const lock = locks.find(item => item.id === clue.sequenceId);
        const order = clue.order || (lock?.levers || []).map(id => {
          const lever = (state.levers || []).find(item => item.id === id);
          return lever?.glyph || lever?.label || '?';
        });
        if (!order.length) continue;
        const width = Math.max(90, order.length * 34 + 22);
        this._cluePanel(clue.x, clue.y, width, 48, lock?.failed ? 'error' : lock?.complete ? 'ready' : '');
        const start = clue.x - (order.length - 1) * 17;
        for (let i = 0; i < order.length; i++) {
          this._glyph(order[i], start + i * 34, clue.y - 2, 15, lock?.failed ? '#dba080' : '#ddcca3');
          if (i < order.length - 1) this._glyph('right', start + i * 34 + 17, clue.y - 2, 9, '#877d59');
          this.ctx.fillStyle = i < (lock?.progress || 0) || lock?.complete ? '#abd9b8' : '#49564b';
          this.ctx.fillRect(start + i * 34 - 3, clue.y + 12, 6, 3);
        }
      } else if (clue.kind === 'direction') {
        const belt = (state.conveyors || []).find(item => item.leverId === clue.leverId || item.id === clue.conveyorId);
        this._cluePanel(clue.x, clue.y, 94, 39);
        this._glyph('left', clue.x - 23, clue.y, 23, belt?.speed < 0 ? '#e3d1a2' : '#556150');
        this._glyph('right', clue.x + 23, clue.y, 23, belt?.speed > 0 ? '#e3d1a2' : '#556150');
        this.ctx.fillStyle = '#8c805c'; this.ctx.fillRect(clue.x - 1, clue.y - 8, 2, 16);
      } else if (clue.kind === 'weight') {
        const count = Math.max(1, clue.requiredCount || 2);
        const linked = clue.plateId ? (state.plates || []).filter(item => item.id === clue.plateId) : clue.plateIds ? (state.plates || []).filter(item => clue.plateIds.includes(item.id)) : (state.plates || []);
        if (linked.some(item => item.balanceBeamId)) {
          this._balanceSign(clue.x, clue.y, linked.some(item => item.active));
          continue;
        }
        const filled = linked.length === 1 ? Math.floor(clamp(linked[0].weight / linked[0].minMass, 0, 1) * count + .001) : linked.filter(item => item.active).length;
        this._weightSign(clue.x, clue.y, count, filled, true);
      }
    }
  }

  _weightSign(x, y, count, filled, mounted = false, footY = null) {
    const ctx = this.ctx, width = Math.max(48, count * 26 + 16);
    if (!mounted) {
      const bottom = footY ?? y + 42;
      ctx.fillStyle = '#26363a'; ctx.fillRect(x - 3, y + 18, 6, bottom - y - 18);
      ctx.fillStyle = '#81724f'; ctx.fillRect(x - 3, y + 18, 1, bottom - y - 19); ctx.fillRect(x - 9, bottom - 3, 18, 3);
    }
    this._cluePanel(x, y, width, 41, filled >= count ? 'ready' : '');
    for (let i = 0; i < count; i++) {
      const px = x + (i - (count - 1) / 2) * 26;
      this._object(0, px, y - 3, 19, 19);
      ctx.fillStyle = i < filled ? '#b2dcb8' : '#515e50';
      ctx.fillRect(px - 4, y + 10, 8, 3);
      if (i < count - 1) {
        ctx.fillStyle = '#c8b988'; ctx.fillRect(px + 11, y - 4, 4, 1); ctx.fillRect(px + 12, y - 5, 1, 3);
      }
    }
  }

  _balanceSign(x, y, active) {
    this._cluePanel(x, y, 106, 56, active ? 'ready' : '');
    const ctx = this.ctx;
    ctx.strokeStyle = '#c7b185'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 30, y + 13); ctx.lineTo(x + 31, y + 1); ctx.stroke();
    ctx.fillStyle = '#9a8a60'; ctx.beginPath(); ctx.moveTo(x, y + 7); ctx.lineTo(x - 7, y + 18); ctx.lineTo(x + 7, y + 18); ctx.closePath(); ctx.fill();
    this._object(0, x - 24, y + 2, 15, 15);
    this._glyph('left', x + 13, y - 12, 21, active ? '#b6ddbe' : '#e2c48e');
  }

  _conveyorWiring(state) {
    const ctx = this.ctx;
    for (const belt of state.conveyors || []) {
      if (!belt.leverId) continue;
      const lever = (state.levers || []).find(item => item.id === belt.leverId);
      if (!lever) continue;
      const y = belt.y + belt.h / 2 + 12;
      ctx.strokeStyle = '#122026'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(lever.x, lever.y + 34); ctx.lineTo(lever.x, y); ctx.lineTo(belt.x, y); ctx.lineTo(belt.x, belt.y + 4); ctx.stroke();
      ctx.strokeStyle = belt.powered ? '#9d9b6d' : '#736343'; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  _valve(valve, player, playing, { next = false, completed = false, failed = false, enabled = true, boss = false } = {}) {
    if (!this._visible(valve.x, valve.y, 110, 160)) return;
    const ctx = this.ctx, color = failed ? '#de9c7d' : completed || next ? '#acd9ba' : enabled ? '#c5ad79' : '#657368';
    const centerY = valve.y - 4;
    ctx.fillStyle = '#25343a'; ctx.fillRect(valve.x - 6, centerY + 13, 12, 29);
    ctx.fillStyle = '#7c6c4c'; ctx.fillRect(valve.x - 4, centerY + 13, 2, 28); ctx.fillRect(valve.x - 19, valve.y + 34, 38, 6);
    if (next && enabled) this._glow(valve.x, centerY, 35, 'rgba(156,220,188,.16)');
    const angle = completed || valve.active ? Math.PI / 4 : 0;
    if (boss) this._bossSprite(6, valve.x, centerY, 47, 47, angle);
    else this._object(9, valve.x, centerY, 47, 47, angle);
    ctx.fillStyle = '#203039'; ctx.beginPath(); ctx.arc(valve.x, centerY, 6, 0, TAU); ctx.fill();
    ctx.fillStyle = color; ctx.fillRect(valve.x - 2, centerY - 2, 4, 4);
    this._cluePanel(valve.x, valve.y - 42, 31, 23, failed ? 'error' : completed ? 'ready' : '');
    this._glyph(valve.glyph || valve.label || '?', valve.x, valve.y - 42, 12, color);
    if (next && enabled) this._glyph('down', valve.x, valve.y - 61, 9, '#c5e5c9');
    if (completed) {
      ctx.fillStyle = '#b8e0bd'; ctx.fillRect(valve.x - 8, valve.y + 27, 16, 3);
    }
    if (playing && enabled && Math.hypot(player.x - valve.x, player.y - valve.y) <= (valve.radius || 95)) {
      const y = valve.y - 84;
      ctx.fillStyle = '#132229'; ctx.fillRect(valve.x - 10, y - 10, 20, 20);
      ctx.strokeStyle = '#b6a476'; ctx.lineWidth = 1; ctx.strokeRect(valve.x - 9.5, y - 9.5, 19, 19);
      ctx.fillStyle = '#f0dbad'; ctx.font = '600 13px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('F', valve.x, y + .5);
    }
  }

  _bossNodes(boss) {
    if (!boss?.nodes?.length) return;
    const ctx = this.ctx, floor = boss.y + boss.h / 2;
    for (const node of boss.nodes) {
      const socketX = boss.x + (node.x < boss.x ? -1 : 1) * boss.w * .28;
      const top = node.y - node.h / 2;
      const compressed = typeof node.compressed === 'number' ? clamp(node.compressed, 0, 1) : node.compressed ? 1 : 0;
      const flash = typeof node.hitFlash === 'number' ? clamp(node.hitFlash, 0, 1) : node.hitFlash ? 1 : 0;
      ctx.strokeStyle = '#111e25'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(node.x, top + 18); ctx.lineTo(node.x, floor + 35); ctx.lineTo(socketX, floor + 35); ctx.lineTo(socketX, floor - 24); ctx.stroke();
      ctx.strokeStyle = '#806046'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = node.charged ? '#9dcaac' : '#b18d5a'; ctx.lineWidth = 1; ctx.stroke();
      this._object(7, node.x, top + 38, node.w + 22, 15);
      const height = 32 - compressed * 9;
      this._object(4, node.x, top + height / 2, node.w, height);
      const color = node.charged ? '#acdaba' : node.next ? '#e6bd7d' : node.required ? '#baa170' : '#6c7158';
      ctx.fillStyle = color; ctx.fillRect(node.x - node.w / 2 + 13, top, node.w - 26, 2);
      this._glyph(node.label || '?', node.x, top + 13, 12, color);
      for (const side of [-1, 1]) {
        ctx.fillStyle = node.charged ? '#b3e0bf' : node.next ? '#cfa56d' : '#526354';
        ctx.fillRect(node.x + side * (node.w / 2 - 22) - 3, top + 8, 6, 4);
      }
      if (node.next && !boss.defeated) {
        const beingTargeted = (boss.pistons || []).some(piston => ['warning', 'dropping'].includes(piston.state) && Math.abs(piston.targetX - node.x) < node.w * .65);
        if (!beingTargeted) this._glyph('down', node.x, top - 20, 12, '#e9c58c');
        this._glow(node.x, top + 4, node.w * .53, 'rgba(209,168,98,.07)');
      }
      if (flash > 0) this._glow(node.x, top, node.w * .62, `rgba(223,211,160,${flash * .18})`);
    }
  }

  _bossEffects(boss, dt) {
    this.bossHitFlash = Math.max(0, this.bossHitFlash - dt * 4);
    if (!boss) { this.previousBoss = null; return; }
    const previous = this.previousBoss;
    this.bossStagger += ((boss.staggered ? 1 : 0) - this.bossStagger) * (this.reducedMotion ? 1 : 1 - Math.exp(-10 * dt));
    const opening = boss.core?.open || boss.defeated ? 1 : 0;
    this.bossOpen += (opening - this.bossOpen) * (this.reducedMotion ? 1 : 1 - Math.exp(-15 * dt));
    for (const node of boss.nodes || []) {
      if (!node.charged || !previous || previous.charged?.includes(node.id)) continue;
      this.burst(node.x, node.y - 12, '#d8bd88', this.reducedMotion ? 3 : 9, .65);
      for (let i = 0; i < (this.reducedMotion ? 2 : 8); i++) this.particles.push({
        kind: 'steam', x: node.x + (i % 2 ? 1 : -1) * node.w * .3, y: node.y,
        vx: (i % 2 ? 1 : -1) * (25 + Math.random() * 35), vy: -45 - Math.random() * 45,
        age: 0, life: .45 + Math.random() * .3, color: '#d4e3d6', size: 4 + Math.floor(Math.random() * 4), gravity: 0, drag: .1, opacity: .35,
      });
      this.shake(2.5);
    }
    if (previous?.id === boss.id && (boss.hp < previous.hp || boss.defeated && !previous.defeated)) {
      this.bossHitFlash = 1;
      const count = this.reducedMotion ? 5 : boss.defeated ? 28 : 12;
      const core = boss.core || boss;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * TAU, speed = 60 + Math.random() * (boss.defeated ? 200 : 140);
        this.particles.push({
          kind: 'boss-scrap', x: core.x, y: core.y, vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 50, age: 0, life: .7 + Math.random() * .65,
          color: GOLD, size: 8 + Math.random() * 13, gravity: 260, drag: 1.2,
          angle, spin: (Math.random() - .5) * 10,
        });
      }
      if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
      this.shake(boss.defeated ? 6 : 3.5);
    }
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
    this.previousBoss = { id: boss.id, hp: boss.hp, defeated: boss.defeated, charged: (boss.nodes || []).filter(node => node.charged).map(node => node.id) };
  }

  _bossArm(boss, piston, index) {
    const side = index ? 1 : -1;
    const bob = this.reducedMotion ? 0 : this.bossStagger * 4;
    const shoulder = { x: boss.x + side * boss.w * .38, y: boss.y - 14 + bob };
    const wrist = { x: piston.x, y: piston.y - piston.h / 2 + 5 };
    const extension = clamp(Math.abs(wrist.x - shoulder.x) * .18 + 70, 70, 150);
    const elbow = { x: side < 0 ? Math.min(shoulder.x, wrist.x) - extension : Math.max(shoulder.x, wrist.x) + extension, y: shoulder.y * .55 + wrist.y * .45 - 65 };
    return { shoulder, elbow, wrist };
  }

  _hydraulicLink(a, b, width) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2;
    this._bossSprite(4, (a.x + b.x) / 2, (a.y + b.y) / 2, width, length + 10, angle);
    const ctx = this.ctx;
    const nx = -(b.y - a.y) / Math.max(1, length), ny = (b.x - a.x) / Math.max(1, length);
    ctx.strokeStyle = '#10212a'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(a.x + nx * width * .55, a.y + ny * width * .55);
    ctx.quadraticCurveTo((a.x + b.x) / 2 + nx * (width + 7), (a.y + b.y) / 2 + ny * (width + 7), b.x + nx * width * .55, b.y + ny * width * .55); ctx.stroke();
    ctx.strokeStyle = '#8a674b'; ctx.lineWidth = 2; ctx.stroke();
  }

  _bossBody(boss) {
    if (!boss || !this._visible(boss.x, boss.y, boss.w + 620, boss.h + 100)) return;
    const ctx = this.ctx, core = boss.core || { x: boss.x, y: boss.y, r: 44 };
    const pulse = this.reducedMotion || boss.defeated || boss.staggered ? 0 : Math.pow(1 - clamp(boss.beatPhase || 0, 0, 1), 4);
    const color = boss.phase >= 3 ? '#d9946c' : boss.phase === 2 ? '#d2ac75' : '#c7bb88';
    const bob = this.reducedMotion ? 0 : this.bossStagger * 4 + this.bossHitFlash * 3;
    // Each hammer is the end of the engine's hydraulic arm. The wrist follows
    // the actual Matter body, including the wind-up, impact and retraction.
    for (let i = 0; i < (boss.pistons || []).length; i++) {
      const piston = boss.pistons[i], arm = this._bossArm(boss, piston, i);
      this._hydraulicLink(arm.shoulder, arm.elbow, 42);
      this._hydraulicLink(arm.elbow, arm.wrist, 34);
      const angle = this.reducedMotion ? 0 : Math.atan2(arm.wrist.y - arm.elbow.y, arm.wrist.x - arm.elbow.x);
      this._bossSprite(6, arm.elbow.x, arm.elbow.y, 53, 53, angle);
      ctx.fillStyle = '#253039'; ctx.beginPath(); ctx.arc(arm.elbow.x, arm.elbow.y, 9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#bba274'; ctx.fillRect(arm.elbow.x - 3, arm.elbow.y - 3, 6, 6);
    }
    this._glow(core.x, core.y, boss.w * .52, boss.defeated ? 'rgba(156,214,179,.12)' : 'rgba(124,105,66,.065)');
    ctx.save();
    ctx.globalAlpha = boss.defeated ? .78 : 1;
    this._bossSprite(0, boss.x, boss.y + bob, boss.w, boss.h);
    const rotation = this.reducedMotion || boss.defeated ? 0 : ((boss.beatIndex || 0) + (boss.beatPhase || 0)) * Math.PI / 8;
    // Stagger slows the transmission instead of adding a flashing overlay.
    const gearing = boss.staggered ? Math.floor(rotation * 4) / 4 : rotation;
    this._bossSprite(6, boss.x - boss.w * .215, boss.y - boss.h * .335 + bob, boss.w * .225, boss.w * .225, gearing);
    this._bossSprite(6, boss.x + boss.w * .215, boss.y - boss.h * .335 + bob, boss.w * .225, boss.w * .225, -gearing);
    for (let i = 0; i < (boss.pistons || []).length; i++) {
      const arm = this._bossArm(boss, boss.pistons[i], i), x = arm.shoulder.x, y = arm.shoulder.y;
      const angle = this.reducedMotion ? 0 : Math.atan2(arm.elbow.y - y, arm.elbow.x - x);
      this._bossSprite(6, x, y, 83, 83, angle);
      ctx.fillStyle = '#24313a'; ctx.beginPath(); ctx.arc(x, y, 13, 0, TAU); ctx.fill();
      ctx.fillStyle = boss.staggered || boss.defeated ? '#abd6b9' : color;
      ctx.fillRect(Math.round(x - 4), Math.round(y - 4), 8, 8);
    }
    for (const side of [-1, 1]) {
      this._object(7, boss.x + side * boss.w * .31, boss.y + boss.h * .493, boss.w * .28, 18);
      this._pressureGauge(boss.x + side * boss.w * .29, boss.y + boss.h * .275, 39, boss.pressure || 0, boss.nodeReady || boss.defeated);
    }
    // Chipped armour accumulates across phases without hiding the core target.
    if (boss.phase > 1 || boss.defeated) {
      ctx.strokeStyle = '#17262a'; ctx.lineWidth = 3;
      for (let i = 0; i < boss.phase - 1; i++) {
        const side = i ? 1 : -1, x = boss.x + side * boss.w * .23;
        ctx.beginPath(); ctx.moveTo(x, boss.y + 111); ctx.lineTo(x + side * 10, boss.y + 127);
        ctx.lineTo(x + side * 4, boss.y + 138); ctx.lineTo(x + side * 15, boss.y + 153); ctx.stroke();
        ctx.strokeStyle = '#9b8054'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    ctx.restore();
    const diameter = core.r * 4.05;
    const exposed = core.open || boss.defeated;
    if (exposed) this._glow(core.x, core.y, diameter * .72, `rgba(161,233,206,${.13 + pulse * .12})`);
    this._bossSprite(exposed ? 2 : 1, core.x, core.y, diameter, diameter);
    const slide = this.bossOpen * core.r * 1.7;
    const shutterW = diameter * .53, shutterH = diameter * 1.08;
    this._bossSprite(5, core.x - shutterW / 2 - slide, core.y, shutterW, shutterH);
    this._bossSprite(5, core.x + shutterW / 2 + slide, core.y, shutterW, shutterH, 0, true);
    const order = (boss.nodeOrder || []).map(id => (boss.nodes || []).find(node => node.id === id)).filter(Boolean);
    if (order.length) {
      const py = boss.y + boss.h * .35, panelWidth = 90 + order.length * 33;
      this._cluePanel(boss.x, py, panelWidth, 51, boss.nodeFailed ? 'error' : boss.nodeReady || boss.defeated ? 'ready' : '');
      const start = boss.x - panelWidth / 2 + 28;
      this._bossSprite(3, start, py - 4, 31, 20);
      this._glyph('right', start + 26, py - 4, 10, '#b7a071');
      for (let i = 0; i < order.length; i++) {
        const x = start + 51 + i * 33, node = order[i];
        this._glyph(node.label || '?', x, py - 4, 15, node.next ? '#ead39f' : node.charged ? '#b5debf' : '#a69a73');
        ctx.fillStyle = node.charged || boss.defeated ? '#b8e0bd' : node.next ? '#c1a16a' : '#45584e';
        ctx.fillRect(x - 4, py + 11, 8, 3);
        if (i < order.length - 1) this._glyph('right', x + 17, py - 4, 8, '#897c57');
      }
    }
    if (exposed && !boss.defeated) {
      ctx.strokeStyle = 'rgba(174,224,199,.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(core.x, core.y, core.r + 8, 0, TAU); ctx.stroke();
      if (core.pullProgress > 0) {
        ctx.strokeStyle = '#f0d5a1'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(core.x, core.y, core.r + 10, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(core.pullProgress, 0, 1)); ctx.stroke();
      }
    }
    if (this.bossHitFlash > 0) this._glow(core.x, core.y, diameter * .62, `rgba(237,236,187,${this.bossHitFlash * .3})`);
  }

  _bossPistons(boss) {
    if (!boss) return;
    const ctx = this.ctx;
    for (const piston of boss.pistons || []) {
      if (!this._visible(piston.x, piston.y, piston.w + 60, 800)) continue;
      const top = piston.y - piston.h / 2;
      // The short wrist collar joins the articulated arm, never a floating rail.
      this._bossSprite(6, piston.x, top + 4, 31, 31);
      const image = this.assets.boss, frame = this.assets.bossMeta?.cellFrames?.[3];
      if (ready(image) && frame) {
        const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
        // The raised collar belongs to the shaft. Only the flat hammer body
        // maps onto the physical rectangle, so its striking edge stays exact.
        const collar = Math.round(bh * .3);
        ctx.drawImage(image, sx + bx, sy + by + collar, bw, bh - collar, piston.x - piston.w / 2, top, piston.w, piston.h);
      } else this._bossSprite(3, piston.x, piston.y, piston.w, piston.h);
      const live = ['dropping', 'holding'].includes(piston.state) && !boss.defeated;
      ctx.fillStyle = live ? '#df9d67' : '#b9a77a';
      ctx.fillRect(piston.x - piston.w / 2 + 7, piston.y + piston.h / 2 - 3, piston.w - 14, 2);
    }
  }

  _bossWarnings(boss) {
    if (!boss || boss.defeated) return;
    const ctx = this.ctx;
    for (const piston of boss.pistons || []) {
      const approachingImpact = piston.state === 'dropping' && !piston.impactEmitted;
      if (piston.state !== 'warning' && !approachingImpact) continue;
      const x = piston.targetX ?? piston.x, floor = piston.impactY ?? 620;
      const left = x - piston.w / 2;
      const progress = clamp(piston.warningProgress || 0, 0, 1);
      const beats = Math.max(1, Math.ceil((1 - progress) * 4));
      // A committed landing footprint makes the four-beat attack readable
      // without painting an opaque warning rectangle over the machine.
      this._glow(x, floor - 3, piston.w * .64, `rgba(213,147,93,${.06 + progress * .09})`);
      ctx.fillStyle = '#d8a174'; ctx.fillRect(left, floor - 3, piston.w, 3);
      ctx.fillRect(left - 2, floor - 12, 3, 12); ctx.fillRect(left + piston.w - 1, floor - 12, 3, 12);
      ctx.fillStyle = 'rgba(215,156,103,.46)';
      for (let px = left + 9; px < left + piston.w - 8; px += 15) {
        ctx.beginPath(); ctx.moveTo(px, floor - 4); ctx.lineTo(px + 6, floor - 10); ctx.lineTo(px + 9, floor - 10); ctx.lineTo(px + 3, floor - 4); ctx.closePath(); ctx.fill();
      }
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i < beats ? '#e7c18a' : '#514e3c';
        ctx.fillRect(x - 20 + i * 12, floor - 20, 5, 5);
      }
      ctx.font = '700 14px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f1d7a4'; ctx.fillText(String(beats), x, floor - 30);
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(x + side * 29, floor - 34); ctx.lineTo(x + side * 29, floor - 25); ctx.lineTo(x + side * 24, floor - 29.5); ctx.closePath(); ctx.fill();
      }
    }
  }

  _conveyor(belt) {
    if (!this._visible(belt.x, belt.y, belt.w, belt.h + 30)) return;
    const ctx = this.ctx, top = belt.y - belt.h / 2;
    const count = Math.max(1, Math.ceil(belt.w / Math.max(110, belt.h * 4.5)));
    const segment = belt.w / count;
    for (let i = 0; i < count; i++) {
      const x = belt.x - belt.w / 2 + segment * (i + .5), bottom = belt.y + belt.h / 2;
      const support = (this.level.solids || []).filter(s => x >= s.x - s.w / 2 && x <= s.x + s.w / 2 && s.y - s.h / 2 >= bottom).sort((a, b) => a.y - a.h / 2 - b.y + b.h / 2)[0];
      const foot = support ? Math.min(bottom + 42, support.y - support.h / 2) : bottom;
      ctx.fillStyle = '#3b4844'; ctx.fillRect(x - 4, bottom, 8, foot - bottom);
      ctx.fillStyle = '#9d875c'; ctx.fillRect(x - 3, bottom, 2, foot - bottom);
      ctx.fillStyle = '#706448'; ctx.fillRect(x - 8, foot - 3, 16, 3);
    }
    for (let i = 0; i < count; i++) this._mechanism(0, belt.x - belt.w / 2 + segment * (i + .5), belt.y, segment + .5, belt.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(belt.x - belt.w / 2 + 3, top, belt.w - 6, 7); ctx.clip();
    ctx.fillStyle = '#45504c';
    ctx.fillRect(belt.x - belt.w / 2, top, belt.w, 5);
    const offset = this.reducedMotion ? 0 : ((this.clock * belt.speed) % 19 + 19) % 19;
    for (let x = belt.x - belt.w / 2 - 19 + offset; x < belt.x + belt.w / 2; x += 19) {
      ctx.fillStyle = '#b0a37b';
      ctx.fillRect(Math.floor(x), top, 13, 2);
      ctx.fillStyle = '#15242a';
      ctx.fillRect(Math.floor(x) + 14, top, 3, 5);
    }
    ctx.restore();
    // Mechanical direction tabs on the front casing, distinct from the tread.
    const direction = Math.sign(belt.speed || 0);
    ctx.fillStyle = '#c0a875';
    if (!direction) {
      ctx.fillRect(belt.x - 5, belt.y, 3, 8); ctx.fillRect(belt.x + 2, belt.y, 3, 8);
      return;
    }
    for (let i = -1; i <= 1; i++) {
      const x = belt.x + i * 13;
      ctx.beginPath(); ctx.moveTo(x + direction * 3, belt.y + 4);
      ctx.lineTo(x - direction * 3, belt.y); ctx.lineTo(x - direction * 3, belt.y + 8); ctx.closePath(); ctx.fill();
    }
  }

  _liftRails(lift) {
    const ctx = this.ctx;
    const vertical = lift.axis !== 'x';
    const baseX = lift.baseX ?? lift.x, baseY = lift.baseY ?? lift.y;
    const endX = baseX + (vertical ? 0 : lift.travel || 0);
    const endY = baseY + (vertical ? lift.travel || 0 : 0);
    const left = Math.min(baseX, endX) - lift.w / 2 - 11;
    const right = Math.max(baseX, endX) + lift.w / 2 + 11;
    const top = Math.min(baseY, endY) - 50;
    const bottom = Math.max(baseY, endY) + lift.h / 2 + 18;
    if (!this._visible((left + right) / 2, (top + bottom) / 2, right - left, bottom - top)) return;
    ctx.save();
    ctx.globalAlpha = .7;
    if (vertical) {
      for (const x of [left + 8, right - 8]) {
        ctx.fillStyle = '#111e25'; ctx.fillRect(x - 5, top, 10, bottom - top);
        ctx.fillStyle = '#6b6b54'; ctx.fillRect(x - 2, top, 2, bottom - top);
        for (let y = top + 13; y < bottom - 5; y += 43) {
          ctx.fillStyle = '#444e47'; ctx.fillRect(x - 7, y, 14, 5);
          ctx.fillStyle = '#ac9161'; ctx.fillRect(x - 1, y + 1, 2, 2);
        }
      }
      this._chain({ x: lift.x - lift.w * .36, y: top + 7 }, { x: lift.x - lift.w * .36, y: lift.y - lift.h / 2 }, true);
      this._chain({ x: lift.x + lift.w * .36, y: top + 7 }, { x: lift.x + lift.w * .36, y: lift.y - lift.h / 2 }, true);
      this._mechanism(7, left + 17, top + 12, 32, 27);
      this._mechanism(7, right - 17, top + 12, 32, 27, 0, true);
    } else {
      const y = baseY + lift.h / 2 + 13;
      ctx.fillStyle = '#1b2b30'; ctx.fillRect(left, y, right - left, 7);
      ctx.fillStyle = '#726e51'; ctx.fillRect(left, y, right - left, 2);
      for (let x = left; x < right; x += 38) { ctx.fillStyle = '#303b3a'; ctx.fillRect(x, y + 3, 5, 14); }
    }
    ctx.restore();
  }

  _lift(lift) {
    if (!this._visible(lift.x, lift.y, lift.w + 40, lift.h + 45)) return;
    const ctx = this.ctx, top = lift.y - lift.h / 2;
    // Exclude the source eyelets from the physical platform's height. They
    // attach to the cables above the exact collision top, rather than shifting it.
    const image = this.assets.mechanisms, frame = this.assets.mechanismsMeta?.cellFrames?.[1];
    if (ready(image) && frame) {
      const [sx, sy] = frame.sourceRect, [bx, by, bw, bh] = frame.opaqueBounds;
      const eyeletHeight = Math.round(bh * .27);
      ctx.drawImage(image, sx + bx, sy + by + eyeletHeight, bw, bh - eyeletHeight, lift.x - lift.w / 2, top, lift.w, lift.h);
    } else this._mechanism(1, lift.x, lift.y, lift.w, lift.h);
    ctx.fillStyle = '#d0b77e'; ctx.fillRect(lift.x - lift.w / 2 + 2, top, lift.w - 4, 2);
    for (const x of [lift.x - lift.w * .36, lift.x + lift.w * .36]) {
      ctx.strokeStyle = '#ac9161'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, top - 3, 3, 0, TAU); ctx.stroke();
    }
    ctx.fillStyle = lift.active ? '#a4d9bd' : '#8b7651';
    ctx.fillRect(lift.x - 3, lift.y + 1, 6, 3);
  }

  _fragile(beam) {
    if (!this._visible(beam.x, beam.y, beam.w + 40, Math.max(beam.h, beam.w) + 20)) return;
    const ctx = this.ctx;
    ctx.save(); ctx.translate(beam.x, beam.y); ctx.rotate(beam.angle || 0);
    this._mechanism(4, 0, 0, beam.w, beam.h);
    ctx.fillStyle = '#a89569'; ctx.fillRect(-beam.w / 2 + 2, -beam.h / 2, beam.w - 4, 2);
    if (beam.armed || beam.broken) {
      const progress = clamp(beam.progress || 0, 0, 1);
      ctx.strokeStyle = beam.broken ? '#594738' : progress > .65 ? '#d99461' : '#c3ad78';
      ctx.lineWidth = progress > .6 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(4, -beam.h / 2); ctx.lineTo(-4, -beam.h * .1);
      ctx.lineTo(3, beam.h * .12); ctx.lineTo(-6, beam.h / 2); ctx.stroke();
      if (!beam.broken) {
        ctx.fillStyle = progress > .65 ? '#cd8550' : '#c3ad78';
        const warningWidth = Math.min(beam.w - 8, 16 + progress * (beam.w - 24));
        ctx.fillRect(-warningWidth / 2, -beam.h / 2, warningWidth, 2);
      }
    }
    ctx.restore();
  }

  _lever(lever, player, playing, state) {
    if (!this._visible(lever.x, lever.y, 100, 140)) return;
    const lock = (state?.sequenceLocks || []).find(item => item.levers?.includes(lever.id));
    if (lever.kind === 'valve' || lock) {
      this._valve(lever, player, playing, {
        completed: !!lock?.complete || (lock?.levers || []).slice(0, lock?.progress || 0).includes(lever.id),
        failed: !!lock?.failed, enabled: lever.enabled !== false,
      });
      return;
    }
    const ctx = this.ctx, h = 72, w = 44;
    this._mechanism(2, lever.x, lever.y + 4, w, h, 0, !!lever.active);
    const indicatorX = lever.x + (lever.active ? -8 : 8);
    ctx.fillStyle = lever.active ? '#b0e2c8' : '#c99c60';
    ctx.fillRect(indicatorX - 1, lever.y - 5, 3, 8);
    const conveyor = (state?.conveyors || []).find(item => item.leverId === lever.id);
    if (conveyor) {
      this._cluePanel(lever.x + 33, lever.y + 7, 27, 21);
      this._glyph(conveyor.speed < 0 ? 'left' : 'right', lever.x + 33, lever.y + 7, 15, '#d4bd89');
    }
    if (playing && Math.hypot(player.x - lever.x, player.y - lever.y) <= (lever.radius || 92)) {
      const x = Math.round(lever.x), y = Math.round(lever.y - h / 2 - 21);
      ctx.fillStyle = '#132229'; ctx.fillRect(x - 10, y - 10, 20, 20);
      ctx.strokeStyle = '#b6a476'; ctx.lineWidth = 1; ctx.strokeRect(x - 9.5, y - 9.5, 19, 19);
      ctx.fillStyle = '#f0dbad'; ctx.font = '600 13px ui-monospace, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('F', x, y + .5);
    }
  }

  _steamSupply(jet) {
    if (!['left', 'right'].includes(jet.direction) || !this._visible(jet.x, jet.y, jet.w + 150, jet.h + 150)) return;
    const direction = jet.direction === 'right' ? 1 : -1;
    const x = jet.x - direction * (jet.w / 2 + 48);
    const support = (this.level.solids || []).filter(s => x >= s.x - s.w / 2 && x <= s.x + s.w / 2 && s.y - s.h / 2 >= jet.y).sort((a, b) => a.y - a.h / 2 - b.y + b.h / 2)[0];
    const bottom = support ? support.y - support.h / 2 : jet.y + jet.h / 2;
    const ctx = this.ctx;
    ctx.fillStyle = '#263638'; ctx.fillRect(x - 6, jet.y - 4, 12, bottom - jet.y + 9);
    ctx.fillStyle = '#8b805d'; ctx.fillRect(x - 3, jet.y, 2, bottom - jet.y);
    ctx.fillStyle = '#6c6249'; ctx.fillRect(x - 9, bottom - 10, 18, 6);
    ctx.fillRect(x - 9, jet.y + 8, 18, 6);
  }

  _steamJet(jet, dt) {
    if (!this._visible(jet.x, jet.y, jet.w + 130, jet.h + 130)) return;
    const pressure = clamp(jet.pressure || 0, 0, 1);
    const direction = jet.direction || 'up';
    const vector = direction === 'right' ? { x: 1, y: 0 } : direction === 'left' ? { x: -1, y: 0 } : { x: 0, y: -1 };
    const mouth = {
      x: jet.x - vector.x * jet.w / 2,
      y: jet.y - vector.y * jet.h / 2,
    };
    const angle = direction === 'right' ? Math.PI / 2 : direction === 'left' ? -Math.PI / 2 : 0;
    const ctx = this.ctx;
    ctx.save(); ctx.translate(mouth.x, mouth.y); ctx.rotate(angle);
    // The generated valve wheel extends to the right; align the vent opening,
    // rather than the bounding box centre, with the force-column origin.
    this._mechanism(3, 8, 24, 48, 50);
    ctx.fillStyle = jet.active ? '#cbdfcd' : '#776950';
    ctx.fillRect(-10, -1, 20, 2);
    ctx.restore();
    const gauge = { x: mouth.x + (direction === 'left' ? 30 : direction === 'right' ? -30 : 42), y: mouth.y + (direction === 'up' ? 20 : 39) };
    this._mechanism(5, gauge.x, gauge.y, 28, 37);
    const dialY = gauge.y - 3.5, needleAngle = Math.PI * (.75 + pressure * 1.5);
    ctx.strokeStyle = pressure > .65 ? '#9e5235' : '#263536'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(gauge.x, dialY); ctx.lineTo(gauge.x + Math.cos(needleAngle) * 8, dialY + Math.sin(needleAngle) * 8); ctx.stroke();
    ctx.fillStyle = '#38403a'; ctx.fillRect(gauge.x - 1, dialY - 1, 2, 2);

    if (!dt || pressure <= .03) return;
    let emission = (this.steamEmission.get(jet.id) || 0) + dt * (jet.active ? 30 : 7) * (this.reducedMotion ? .4 : 1);
    const length = direction === 'up' ? jet.h : jet.w;
    const span = direction === 'up' ? jet.w : jet.h;
    while (emission >= 1) {
      emission--;
      const spread = (Math.random() - .5) * Math.min(span * .65, 62);
      const speed = jet.active ? 190 + Math.random() * 100 : 30 + pressure * 70;
      this.particles.push({
        kind: 'steam', x: mouth.x + (vector.x ? 0 : spread), y: mouth.y + (vector.y ? 0 : spread),
        vx: vector.x * speed + (vector.x ? 0 : (Math.random() - .5) * 11),
        vy: vector.y * speed + (vector.y ? 0 : (Math.random() - .5) * 11),
        age: 0, life: jet.active ? clamp(length / speed, .35, 1.7) : .35,
        color: '#d4e3d6', size: 4 + Math.floor(Math.random() * 5), gravity: 0, drag: .1,
        opacity: jet.active ? .44 : .18,
      });
    }
    this.steamEmission.set(jet.id, emission);
    if (this.particles.length > 120) this.particles.splice(0, this.particles.length - 120);
  }

  _scenery(state) {
    const ctx = this.ctx;
    for (let i = 0; i < (this.level.scenery || []).length; i++) {
      const piece = this.level.scenery[i];
      if (!this._visible(piece.x, piece.y, (piece.r || 80) * 2, piece.h || (piece.r || 80) * 2)) continue;
      if (piece.kind === 'gear') {
        ctx.save();
        ctx.globalAlpha = .13;
        const angle = this.reducedMotion ? i * .4 : this.clock * .024 * (i % 2 ? -1 : 1) + i * .4;
        this._object(9, piece.x, piece.y, piece.r * 2, piece.r * 2, angle);
        ctx.restore();
      } else if (piece.kind === 'pipe') {
        ctx.save();
        ctx.globalAlpha = .3;
        ctx.fillStyle = '#101a22';
        ctx.fillRect(piece.x - 11, piece.y - piece.h / 2, 22, piece.h);
        ctx.fillStyle = '#63716d';
        ctx.fillRect(piece.x - 7, piece.y - piece.h / 2, 3, piece.h);
        ctx.fillStyle = '#4d4f43';
        for (let y = piece.y - piece.h / 2 + 12; y < piece.y + piece.h / 2; y += 58) ctx.fillRect(piece.x - 14, y, 28, 7);
        ctx.restore();
      } else if (piece.kind === 'heart') {
        this._glow(piece.x, piece.y, piece.r * 1.55, state.won ? 'rgba(164,233,199,.24)' : 'rgba(143,201,182,.12)');
        ctx.save();
        ctx.globalAlpha = .8;
        this._object(9, piece.x, piece.y, piece.r * 2, piece.r * 2, this.reducedMotion ? 0 : this.clock * .08);
        this._object(3, piece.x, piece.y, piece.r * .68, piece.r * .68);
        ctx.restore();
      }
    }
  }

  _pitDepth() {
    const ctx = this.ctx;
    for (const hazard of this.level.hazards || []) {
      if (!this._visible(hazard.x, hazard.y - 70, hazard.w, 230)) continue;
      const top = hazard.y - hazard.h / 2;
      const gradient = ctx.createLinearGradient(0, top - 160, 0, top + hazard.h);
      gradient.addColorStop(0, 'rgba(101,53,23,0)');
      gradient.addColorStop(.65, 'rgba(112,52,20,.13)');
      gradient.addColorStop(1, 'rgba(171,77,28,.30)');
      ctx.fillStyle = gradient;
      ctx.fillRect(hazard.x - hazard.w / 2, top - 160, hazard.w, hazard.h + 160);
      for (let i = 0; i < 8; i++) {
        const drift = this.reducedMotion ? 0 : (this.clock * (14 + i * 1.7) + i * 37) % 160;
        const y = top + 30 - drift;
        const x = hazard.x - hazard.w / 2 + hash(i, hazard.x) * hazard.w;
        ctx.fillStyle = `rgba(218,141,67,${Math.max(0, .4 - drift / 480)})`;
        ctx.fillRect(Math.round(x), Math.round(y), i % 3 ? 2 : 3, 2);
      }
    }
  }

  _body(body) {
    const w = body.w || body.r * 2, h = body.h || body.r * 2;
    if (!this._visible(body.x, body.y, Math.max(w, h), Math.max(w, h))) return;
    const ctx = this.ctx;
    if (body.kind === 'stone') {
      this._stone(body);
    } else if (body.kind === 'metal') {
      ctx.save();
      ctx.translate(body.x, body.y);
      ctx.rotate(body.angle || 0);
      ctx.fillStyle = '#19232a';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      if (w > h * 2) {
        const panels = Math.ceil(w / 225), pieceW = w / panels;
        for (let i = 0; i < panels; i++) this._object(7, -w / 2 + pieceW * (i + .5), 0, pieceW, h);
      } else {
        // Fixed steps have bolted panels, without a magnetic-crate emblem.
        // Only genuinely movable magnetic objects carry that affordance.
        ctx.fillStyle = '#38423f';
        ctx.fillRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);
        ctx.fillStyle = '#222e33';
        ctx.fillRect(-w / 2 + 9, -h / 2 + 9, w - 18, h - 18);
        this._object(7, 0, -h / 2 + 12, w, 24);
        this._object(7, 0, h / 2 - 11, w, 22);
        ctx.fillStyle = '#645e47';
        ctx.fillRect(-w / 2 + 5, -h / 2 + 21, 8, h - 42);
        ctx.fillRect(w / 2 - 13, -h / 2 + 21, 8, h - 42);
        ctx.fillStyle = '#b6a277';
        ctx.fillRect(-w / 2 + 7, -h / 2 + 27, 3, 3);
        ctx.fillRect(w / 2 - 11, -h / 2 + 27, 3, 3);
        if (h > w * 1.7) {
          // Tall collision headers are riveted tower columns, not blank bars.
          for (let y = -h / 2 + 44; y < h / 2 - 24; y += 79) {
            const panelH = Math.min(69, h / 2 - 24 - y);
            ctx.fillStyle = '#2c3b3e'; ctx.fillRect(-w / 2 + 18, y, w - 36, panelH);
            ctx.fillStyle = '#485048'; ctx.fillRect(-w / 2 + 18, y, w - 36, 2);
            ctx.fillStyle = '#19292f'; ctx.fillRect(-w / 2 + 21, y + 5, w - 42, Math.max(1, panelH - 10));
            this._object(7, 0, y + panelH - 2, w - 24, 18);
            for (const side of [-1, 1]) {
              const x = side * (w / 2 - 12);
              ctx.fillStyle = '#a28c60'; ctx.fillRect(x - 2, y + 20, 4, 4);
              ctx.fillStyle = '#101c22'; ctx.fillRect(x, y + 21, 1, 2);
            }
          }
        }
      }
      ctx.fillStyle = '#c6b789';
      ctx.fillRect(-w / 2, -h / 2, w, 2);
      ctx.restore();
    } else if (body.kind === 'crate' || body.kind === 'wood') {
      this._object(body.kind === 'wood' ? 1 : 0, body.x, body.y, w, h, body.angle);
    } else if (body.kind === 'plank') {
      this._object(7, body.x, body.y, w, h, body.angle);
      ctx.save();
      ctx.translate(body.x, body.y);
      ctx.rotate(body.angle);
      ctx.fillStyle = '#c4af78';
      ctx.fillRect(-w / 2 + 2, -h / 2, w - 4, 2);
      ctx.restore();
      if (body.angularSpring > 0 && body.pivot) {
        const pivot = body.pivot;
        ctx.fillStyle = '#233238'; ctx.fillRect(pivot.x - 5, pivot.y + 6, 10, 19);
        ctx.fillStyle = '#9b8257'; ctx.fillRect(pivot.x - 14, pivot.y + 23, 28, 4);
        this._object(9, pivot.x, pivot.y, 32, 32, body.angle || 0);
        ctx.strokeStyle = '#24343a'; ctx.lineWidth = 3; ctx.beginPath();
        for (let i = 0; i <= 56; i++) {
          const angle = i / 56 * Math.PI * 5 + (body.angle || 0), radius = 2 + i / 56 * 8;
          const x = pivot.x + Math.cos(angle) * radius, y = pivot.y + Math.sin(angle) * radius;
          if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke(); ctx.strokeStyle = '#d0b477'; ctx.lineWidth = 1; ctx.stroke();
      }
    } else if (body.kind === 'pendulum' || body.kind === 'ball') {
      this._object(9, body.x, body.y, w, h, body.angle);
      ctx.fillStyle = '#1a252b';
      ctx.beginPath();
      ctx.arc(body.x, body.y, Math.max(4, w * .115), 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#bca16c';
      ctx.fillRect(Math.round(body.x - 2), Math.round(body.y - 2), 4, 4);
    }
  }

  _stone(body) {
    const ctx = this.ctx, w = body.w, h = body.h;
    ctx.save();
    ctx.translate(Math.round(body.x - w / 2), Math.round(body.y - h / 2));
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.fillStyle = '#0e1921';
    ctx.fillRect(0, 0, w, h);
    const rows = Math.ceil(h / 30);
    const seed = body.x * .1 + body.y;
    const shades = ['#1b2b33', '#203038', '#22323a', '#1b2a32', '#26343a', '#192932'];
    for (let row = 0; row < rows; row++) {
      let x = row % 2 ? -31 : -2;
      let col = 0;
      while (x < w) {
        const blockW = 47 + Math.floor(hash(row + seed, col) * 29);
        const y = row * 30 + 9;
        ctx.fillStyle = shades[Math.floor(hash(col + seed, row + 7) * shades.length)];
        ctx.fillRect(x + 2, y, blockW - 3, 27);
        ctx.fillStyle = 'rgba(110,116,99,.16)';
        ctx.fillRect(x + 4, y, blockW - 7, 2);
        ctx.fillStyle = 'rgba(3,10,15,.48)';
        ctx.fillRect(x + 3, y + 24, blockW - 5, 3);
        if (hash(row + 16, col + seed) > .58) {
          const fleck = 6 + hash(row, col * 3) * (blockW - 18);
          ctx.fillStyle = '#34413f';
          ctx.fillRect(Math.round(x + fleck), y + 6, 5 + col % 7, 2);
        }
        x += blockW;
        col++;
      }
    }
    // Every highlighted ledge is exactly the top of its Matter body.
    ctx.fillStyle = '#77745b';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillStyle = '#3c4948';
    ctx.fillRect(0, 3, w, 5);
    ctx.fillStyle = '#111d25';
    ctx.fillRect(0, 8, w, 3);
    for (let x = 0; x < w; x += 62) {
      ctx.fillStyle = '#a49468';
      ctx.fillRect(x + 4, 0, 20 + Math.floor(hash(x, seed) * 28), 2);
      ctx.fillStyle = '#18262e';
      ctx.fillRect(x, 0, 3, 8);
    }
    ctx.fillStyle = 'rgba(8,16,22,.28)';
    ctx.fillRect(0, Math.min(h - 5, 104), w, h);
    // Small inset brass ties connect the masonry to the tower's machinery.
    for (let x = 40; x < w - 20; x += 134) {
      ctx.fillStyle = '#4b4d3d';
      ctx.fillRect(x, 9, 13, Math.min(33, h - 9));
      ctx.fillStyle = '#7e7150';
      ctx.fillRect(x + 2, 10, 2, Math.min(30, h - 12));
      ctx.fillStyle = '#c1a575';
      ctx.fillRect(x + 5, 15, 3, 3);
      ctx.fillStyle = '#20282a';
      ctx.fillRect(x + 5, 31, 3, 3);
    }
    ctx.restore();
  }

  _chain(a, b, background = false) {
    if (!a || !b) return;
    const ctx = this.ctx, dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 3) return;
    const angle = Math.atan2(dy, dx) - Math.PI / 2;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(angle);
    ctx.globalAlpha = background ? .58 : .96;
    ctx.strokeStyle = '#091319';
    ctx.lineWidth = background ? 5 : 6;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, length); ctx.stroke();
    const start = 3;
    for (let y = start, i = 0; y < length - 2; y += 10, i++) {
      if (i % 2) {
        ctx.fillStyle = background ? '#596052' : '#8c8464';
        ctx.fillRect(-1, y, 2, 8);
      } else {
        ctx.strokeStyle = background ? '#4b534d' : '#746d52';
        ctx.lineWidth = 2;
        ctx.strokeRect(-2, y, 4, 7);
        ctx.fillStyle = background ? '#858269' : '#c3ac78';
        ctx.fillRect(-2, y, 2, 3);
      }
    }
    ctx.restore();
  }

  _anchor(anchor, state) {
    if (!this._visible(anchor.x, anchor.y)) return;
    const attached = state.rope?.targetId === anchor.id;
    this._glow(anchor.x, anchor.y, attached ? 37 : 27, attached ? 'rgba(179,221,191,.18)' : 'rgba(137,211,195,.10)');
    // The ring is below the mounting bracket within the source sprite.
    this._object(2, anchor.x + 1, anchor.y - 10, 48, 56);
    const ctx = this.ctx;
    ctx.fillStyle = attached ? '#e2f3d3' : '#c1e4d4';
    ctx.fillRect(Math.round(anchor.x - 2), Math.round(anchor.y - 2), 4, 4);
  }

  _core(core) {
    if (!this._visible(core.x, core.y)) return;
    const bob = this.reducedMotion ? 0 : Math.sin(this.clock * 2.4 + core.x * .015) * 3;
    const y = core.y + bob;
    this._glow(core.x, y, 31, 'rgba(154,226,205,.16)');
    this._object(3, core.x, y, 29, 29);
    const ctx = this.ctx;
    ctx.fillStyle = '#c9e6d1';
    ctx.globalAlpha = .6;
    ctx.fillRect(core.x - 22, y - 1, 2, 2);
    ctx.fillRect(core.x + 21, y + 2, 2, 2);
    ctx.globalAlpha = 1;
  }

  _checkpoint(check, state) {
    if (!this._visible(check.x, check.y, 130, 150)) return;
    const foot = check.y + (check.h || 105) / 2;
    const activated = state.checkpoint?.id === check.id;
    const ctx = this.ctx;
    ctx.fillStyle = '#18242b';
    ctx.fillRect(check.x - 23, foot - 86, 7, 86);
    ctx.fillStyle = '#827357';
    ctx.fillRect(check.x - 23, foot - 86, 2, 84);
    ctx.fillRect(check.x - 28, foot - 4, 18, 4);
    this._glow(check.x + 8, foot - 32, activated ? 57 : 39, activated ? 'rgba(155,225,193,.17)' : 'rgba(239,183,91,.11)');
    this._object(8, check.x, foot - 43, 61, 85);
    if (this.level.theme === 'freight' || this.level.theme === 'boiler') this._mechanism(6, check.x - 46, foot - 20, 24, 40);
    if (activated) {
      ctx.fillStyle = '#b6e7ce';
      ctx.fillRect(check.x + 4, foot - 36, 6, 9);
      ctx.fillStyle = '#8ab4a0';
      ctx.fillRect(check.x - 25, foot - 77, 5, 3);
    }
  }

  _plateWiring(state) {
    const ctx = this.ctx;
    for (const plate of state.plates || []) {
      const door = (state.doors || []).find(d => d.id === plate.doorId || d.plateId === plate.id);
      if (!door) continue;
      const y = plate.y + 18;
      ctx.beginPath();
      ctx.moveTo(plate.x, plate.y + 4);
      ctx.lineTo(plate.x, y);
      ctx.lineTo(door.x - door.w / 2 - 8, y);
      ctx.lineTo(door.x - door.w / 2 - 8, door.y + door.h / 2 - 12);
      ctx.strokeStyle = '#0a1217';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = plate.active ? '#9daa78' : '#6c6043';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let x = plate.x + 14; x < door.x - 24; x += 33) {
        ctx.fillStyle = '#4d5448';
        ctx.fillRect(x, y - 3, 5, 6);
      }
    }
  }

  _plate(plate) {
    const top = plate.y - plate.h / 2;
    this._object(4, plate.x, top + 10, plate.w, 25);
    const ctx = this.ctx;
    ctx.fillStyle = '#111b20';
    ctx.fillRect(plate.x - plate.w / 2 + 14, top - 1, plate.w - 28, 4);
    ctx.fillStyle = plate.active ? '#a8d7ac' : '#b6a070';
    ctx.fillRect(plate.x - plate.w / 2 + 15, top - (plate.active ? 0 : 2), plate.w - 30, 3);
    const fraction = clamp(plate.weight / plate.minMass, 0, 1);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = fraction >= (i + 1) / 4 ? TEAL : '#42493f';
      ctx.fillRect(plate.x - 23 + i * 14, top + 9, 7, 3);
    }
    if (!plate.balanceBeamId) {
      const count = Math.max(1, plate.requiredCount || (plate.minMass >= 10 ? 2 : 1));
      this._weightSign(plate.x - plate.w / 2 - 40, top - 99, count, Math.floor(fraction * count + .001), false, top);
    }
  }

  _door(door) {
    if (!this._visible(door.x, door.y, 130, door.h + 100)) return;
    const ctx = this.ctx;
    const left = door.x - door.w / 2, top = door.y - door.h / 2;
    ctx.fillStyle = 'rgba(4,11,15,.8)';
    ctx.fillRect(left - 5, top, door.w + 10, door.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(left - 1, top, door.w + 2, door.h); ctx.clip();
    const panelTop = door.bodyY - door.h / 2;
    ctx.fillStyle = '#282e2c';
    ctx.fillRect(left, panelTop, door.w, door.h);
    for (let x = left + 3; x < left + door.w; x += 10) {
      ctx.fillStyle = '#586050';
      ctx.fillRect(x, panelTop, 2, door.h);
      ctx.fillStyle = '#111c22';
      ctx.fillRect(x + 5, panelTop, 3, door.h);
    }
    ctx.fillStyle = '#bca16a';
    ctx.fillRect(left, panelTop + door.h - 10, door.w, 7);
    ctx.fillStyle = '#c6b67e';
    ctx.fillRect(left, panelTop + door.h - 10, door.w, 2);
    ctx.restore();
    this._object(5, door.x, door.y - 2, door.w + 64, door.h + 8);
    ctx.fillStyle = door.targetOpen ? TEAL : '#d5ab64';
    ctx.fillRect(door.x - 3, top + 13, 6, 7);
    if (door.open) this._glow(door.x, top + 20, 36, 'rgba(168,223,207,.12)');
  }

  _exit(state) {
    const exit = this.level.exit;
    if (!exit || !this._visible(exit.x, exit.y, 200, 230)) return;
    const ctx = this.ctx;
    const bottom = exit.y + exit.h / 2;
    const locked = state.boss && !state.boss.defeated;
    this._glow(exit.x, exit.y + 9, 104, locked ? 'rgba(144,110,58,.06)' : 'rgba(140,222,201,.18)');
    const light = ctx.createLinearGradient(0, bottom - exit.h, 0, bottom);
    light.addColorStop(0, locked ? 'rgba(24,33,34,.92)' : 'rgba(145,213,191,.23)');
    light.addColorStop(.65, locked ? 'rgba(24,33,34,.92)' : 'rgba(93,157,146,.12)');
    light.addColorStop(1, locked ? 'rgba(45,47,36,.92)' : 'rgba(176,226,201,.34)');
    ctx.fillStyle = light;
    ctx.fillRect(exit.x - 31, bottom - exit.h + 26, 62, exit.h - 26);
    ctx.fillStyle = locked ? '#8b7552' : '#aacdb3';
    ctx.fillRect(exit.x - 30, bottom - 3, 60, 3);
    if (locked) {
      for (let x = exit.x - 26; x < exit.x + 30; x += 11) {
        ctx.fillStyle = '#5e5c46'; ctx.fillRect(x, bottom - exit.h + 28, 3, exit.h - 31);
      }
      ctx.fillStyle = '#ad8e5d'; ctx.fillRect(exit.x - 30, bottom - exit.h * .46, 60, 6);
    }
    this._object(5, exit.x, bottom - (exit.h + 6) / 2, exit.w + 22, exit.h + 6);
    ctx.fillStyle = locked ? '#b99d65' : '#d4efd4';
    ctx.fillRect(exit.x - 3, bottom - exit.h + 15, 6, 6);
    if (!this.reducedMotion && !locked) {
      for (let i = 0; i < 5; i++) {
        const y = bottom - ((this.clock * 15 + i * 29) % (exit.h - 26));
        ctx.globalAlpha = .2 + .16 * Math.sin(i + this.clock);
        ctx.fillStyle = '#d2edcd';
        ctx.fillRect(exit.x - 18 + i * 9, y, 2, 3);
      }
      ctx.globalAlpha = 1;
    }
  }

  _rope(rope) {
    if (!rope?.a || !rope?.b) return;
    const ctx = this.ctx;
    const distance = Math.hypot(rope.b.x - rope.a.x, rope.b.y - rope.a.y);
    const slack = clamp(rope.length - distance, 0, 160);
    const sag = Math.min(80, slack * .6);
    const midX = (rope.a.x + rope.b.x) / 2;
    const midY = (rope.a.y + rope.b.y) / 2 + sag;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(rope.a.x, rope.a.y);
    ctx.quadraticCurveTo(midX, midY, rope.b.x, rope.b.y);
    ctx.strokeStyle = '#0b1318';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#88734c';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = rope.tension > .45 ? '#f0d8a0' : '#dbc38c';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#f3dcaa';
    ctx.fillRect(Math.round(rope.b.x - 2), Math.round(rope.b.y - 2), 4, 4);
  }

  _player(player, rope, dead) {
    if (!this._visible(player.x, player.y, 100, 120)) return;
    const ctx = this.ctx;
    const image = this.assets.repairer;
    let frameIndex = 0;
    if (rope) frameIndex = 7;
    else if (!player.grounded) frameIndex = player.vy < -25 ? 5 : 6;
    else if (Math.abs(player.vx) > 24) frameIndex = [1, 2, 3, 4][Math.floor(this.runDistance / 29) % 4];
    const frame = this.assets.repairerMeta?.cellFrames?.[frameIndex];
    const foot = player.y + player.h / 2;
    if (player.grounded) {
      ctx.fillStyle = 'rgba(3,9,13,.42)';
      ctx.beginPath(); ctx.ellipse(player.x, foot + 1, 18, 3, 0, 0, TAU); ctx.fill();
    }
    if (ready(image) && frame) {
      const [sx, sy, sw, sh] = frame.sourceRect;
      const baseline = [403, 403, 403, 403, 413, 403, 403, 415][frameIndex];
      const scale = 65 / 386;
      ctx.save();
      ctx.translate(Math.round(player.x), Math.round(foot));
      ctx.scale(player.facing < 0 ? -1 : 1, 1);
      const protectedPlayer = this.lastState?.boss?.invulnerable && !this.reducedMotion;
      ctx.globalAlpha = dead ? .64 : protectedPlayer && Math.floor(this.clock * 8) % 2 ? .5 : 1;
      ctx.drawImage(image, sx, sy, sw, sh, -222 * scale, -baseline * scale, sw * scale, sh * scale);
      ctx.restore();
    } else {
      ctx.fillStyle = '#a04b35';
      ctx.fillRect(player.x - 13, player.y - 13, 26, 32);
      ctx.fillStyle = '#b2975b';
      ctx.fillRect(player.x - 14, player.y - 29, 28, 25);
      ctx.fillStyle = '#afdbcf';
      ctx.fillRect(player.x + (player.facing < 0 ? -11 : 3), player.y - 23, 8, 10);
    }
  }

  _particles(dt) {
    const ctx = this.ctx;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.gravity ?? 180) * dt;
      p.vx *= Math.exp(-(p.drag ?? 2.2) * dt);
      if (p.kind === 'boss-scrap') p.angle += p.spin * dt;
      if (!this._visible(p.x, p.y, 4, 4)) continue;
      ctx.globalAlpha = p.kind === 'steam' ? Math.sin(p.age / p.life * Math.PI) * p.opacity : Math.min(1, (1 - p.age / p.life) * 1.7);
      ctx.fillStyle = p.color;
      if (p.kind === 'boss-scrap') {
        this._bossSprite(7, p.x, p.y, p.size, p.size * .94, p.angle);
        continue;
      }
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.kind === 'steam' ? Math.max(2, Math.round(p.size * .6)) : p.size);
      if (p.kind === 'steam') ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) + 2, Math.max(2, p.size - 2), 2);
    }
    ctx.globalAlpha = 1;
  }

  _aim(pointer, state, aimTarget = null) {
    // The controller supplies PhysicsWorld.findGrappleTarget's authoritative
    // result, including reach and line-of-sight rules. Do not advertise a
    // different set of targets in the artwork.
    let target = null;
    if (aimTarget?.point && Number.isFinite(aimTarget.point.x) && Number.isFinite(aimTarget.point.y)) {
      const anchor = (state.anchors || []).find(item => item.id === aimTarget.id);
      const body = (state.bodies || []).find(item => item.id === aimTarget.id);
      const span = body ? Math.max(body.w || body.r * 2 || 0, body.h || body.r * 2 || 0) : 0;
      target = {
        x: body?.x ?? aimTarget.point.x, y: body?.y ?? aimTarget.point.y,
        radius: anchor?.kind === 'bossCore' ? (anchor.r || 44) + 10 : body ? clamp(span / 2 + 7, 24, 49) : 26,
      };
    }
    const ctx = this.ctx;
    if (target) {
      const radius = target.radius;
      ctx.strokeStyle = '#eed29a';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const angle = Math.PI / 4 + i * Math.PI / 2;
        ctx.beginPath(); ctx.arc(target.x, target.y, radius, angle - .17, angle + .17); ctx.stroke();
      }
      ctx.fillStyle = '#f4dfb1';
      for (const sign of [-1, 1]) {
        ctx.fillRect(target.x + sign * (radius + 3) - 2, target.y - 1, 4, 2);
        ctx.fillRect(target.x - 1, target.y + sign * (radius + 3) - 2, 2, 4);
      }
    }
    ctx.strokeStyle = target ? 'rgba(242,222,176,.9)' : 'rgba(207,212,196,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pointer.x - 5, pointer.y); ctx.lineTo(pointer.x - 2, pointer.y);
    ctx.moveTo(pointer.x + 2, pointer.y); ctx.lineTo(pointer.x + 5, pointer.y);
    ctx.moveTo(pointer.x, pointer.y - 5); ctx.lineTo(pointer.x, pointer.y - 2);
    ctx.moveTo(pointer.x, pointer.y + 2); ctx.lineTo(pointer.x, pointer.y + 5);
    ctx.stroke();
  }

  _glow(x, y, radius, color) {
    const ctx = this.ctx;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  _atmosphere() {
    const ctx = this.ctx;
    // Gentle edge shadow, kept clear of the centre and collision silhouettes.
    const edge = Math.min(140, this.width * .15);
    const left = ctx.createLinearGradient(0, 0, edge, 0);
    left.addColorStop(0, 'rgba(4,11,17,.22)'); left.addColorStop(1, 'rgba(4,11,17,0)');
    ctx.fillStyle = left; ctx.fillRect(0, 0, edge, this.height);
    const right = ctx.createLinearGradient(this.width - edge, 0, this.width, 0);
    right.addColorStop(0, 'rgba(4,11,17,0)'); right.addColorStop(1, 'rgba(4,11,17,.22)');
    ctx.fillStyle = right; ctx.fillRect(this.width - edge, 0, edge, this.height);
  }

  destroy() {
    this.particles.length = 0;
    this.steamEmission.clear();
    this.previousBoss = null;
    this.lastState = null;
  }
}

export default GameRenderer;
