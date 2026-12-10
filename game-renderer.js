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
    this.particles.length = 0;
    this.shakeAmount = 0;
    this.clock = 0;
    this.runDistance = 0;
    const spawn = level?.spawn || { x: 130, y: 564 };
    this.camera.x = spawn.x - this.width * .34;
    this.camera.y = spawn.y - 540;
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
    for (const joint of state.joints || []) this._chain(joint.a, joint.b, false);
    for (const anchor of state.anchors || []) {
      this._chain({ x: anchor.x + 8, y: Math.max(0, this.camera.y - 12) }, { x: anchor.x + 8, y: anchor.y - 30 }, true);
    }
    for (const body of state.bodies || []) {
      if (body.isStatic && body.kind !== 'door' && body.kind !== 'plate' && !body.id.startsWith('wall-')) this._body(body);
    }
    this._plateWiring(state);
    for (const door of state.doors || []) this._door(door);
    this._exit(state);
    for (const checkpoint of this.level.checkpoints || []) this._checkpoint(checkpoint, state);
    for (const plate of state.plates || []) this._plate(plate);
    for (const body of state.bodies || []) if (!body.isStatic) this._body(body);
    for (const anchor of state.anchors || []) this._anchor(anchor, state);
    for (const core of state.collectibles || []) if (!core.collected) this._core(core);
    this._rope(state.rope);
    this._player(state.player, state.rope, state.dead);
    this._particles(animationStep);
    if (playing && options.pointer) this._aim(options.pointer, state);
    ctx.restore();
    this._atmosphere();
  }

  _clampCamera() {
    this.camera.x = clamp(this.camera.x, 0, Math.max(0, (this.level?.width || 2400) - this.width));
    this.camera.y = clamp(this.camera.y, 0, Math.min(180, Math.max(0, (this.level?.height || 900) - this.height)));
  }

  _follow(player, dt) {
    const maxX = Math.max(0, this.level.width - this.width);
    const targetX = clamp(player.x - this.width * .34 + player.vx * .1, 0, maxX);
    const targetY = clamp(player.y - 540, 0, 180);
    const easeX = 1 - Math.exp(-5.6 * dt);
    const easeY = 1 - Math.exp(-3.8 * dt);
    this.camera.x += (targetX - this.camera.x) * easeX;
    this.camera.y += (targetY - this.camera.y) * easeY;
    this._clampCamera();
  }

  _visible(x, y, w = 80, h = 80) {
    return x + w / 2 >= this.camera.x - 80 && x - w / 2 <= this.camera.x + this.width + 80 &&
      y + h / 2 >= this.camera.y - 80 && y - h / 2 <= this.camera.y + this.height + 80;
  }

  _background() {
    const ctx = this.ctx;
    const image = this.level.id === 'heart' ? this.assets.roof : this.assets.interior;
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
    ctx.fillStyle = this.level.id === 'heart' ? 'rgba(7,20,28,.22)' : 'rgba(5,17,25,.24)';
    ctx.fillRect(0, 0, this.width, this.height);
    const depth = ctx.createLinearGradient(0, this.height * .42, 0, this.height);
    depth.addColorStop(0, 'rgba(7,18,25,0)');
    depth.addColorStop(1, 'rgba(4,12,18,.60)');
    ctx.fillStyle = depth;
    ctx.fillRect(0, 0, this.width, this.height);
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
    this._glow(exit.x, exit.y + 9, 104, 'rgba(140,222,201,.18)');
    const light = ctx.createLinearGradient(0, bottom - exit.h, 0, bottom);
    light.addColorStop(0, 'rgba(145,213,191,.23)');
    light.addColorStop(.65, 'rgba(93,157,146,.12)');
    light.addColorStop(1, 'rgba(176,226,201,.34)');
    ctx.fillStyle = light;
    ctx.fillRect(exit.x - 31, bottom - exit.h + 26, 62, exit.h - 26);
    ctx.fillStyle = '#aacdb3';
    ctx.fillRect(exit.x - 30, bottom - 3, 60, 3);
    this._object(5, exit.x, bottom - (exit.h + 6) / 2, exit.w + 22, exit.h + 6);
    ctx.fillStyle = '#d4efd4';
    ctx.fillRect(exit.x - 3, bottom - exit.h + 15, 6, 6);
    if (!this.reducedMotion) {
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
      ctx.globalAlpha = dead ? .64 : 1;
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
      p.vy += 180 * dt;
      p.vx *= Math.exp(-2.2 * dt);
      if (!this._visible(p.x, p.y, 4, 4)) continue;
      ctx.globalAlpha = Math.min(1, (1 - p.age / p.life) * 1.7);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  _aim(pointer, state) {
    const player = state.player;
    const candidates = [];
    for (const anchor of state.anchors || []) {
      const aim = Math.hypot(pointer.x - anchor.x, pointer.y - anchor.y);
      const reach = Math.hypot(player.x - anchor.x, player.y - anchor.y);
      if (aim <= (anchor.aimRadius || 76) && reach <= 540) candidates.push({ x: anchor.x, y: anchor.y, score: aim, reach, radius: 26 });
    }
    for (const body of state.bodies || []) {
      if (!body.magnetic) continue;
      const vertices = body.vertices || [];
      if (!vertices.length) continue;
      const xs = vertices.map(v => v.x), ys = vertices.map(v => v.y);
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      const x = clamp(pointer.x, left, right), y = clamp(pointer.y, top, bottom);
      const aim = Math.hypot(pointer.x - x, pointer.y - y);
      const reach = Math.hypot(player.x - x, player.y - y);
      if (aim <= 38 && reach <= 540) candidates.push({ x: body.x, y: body.y, score: aim + 12, reach, radius: clamp(Math.max(right - left, bottom - top) / 2 + 7, 24, 49) });
    }
    candidates.sort((a, b) => a.score - b.score || a.reach - b.reach);
    const target = candidates[0];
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
    this.lastState = null;
  }
}

export default GameRenderer;
