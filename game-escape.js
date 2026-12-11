// The collapse follows the same fixed Matter step as the repairer. The route
// is a separate aftermath room, so earlier chapter IDs and records stay valid.
const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
export const ESCAPE_ID = 'tower-escape';
export const ESCAPE_WIDTH = 12880;
export const ESCAPE_SECTIONS = Object.freeze([0, 4300, 8500]);

const holes = [[1880, 2080], [3200, 3380], [4300, 4960], [5650, 5850], [6500, 7240], [8580, 8790], [9700, 9900], [10700, 11500]];
const spans = [[4300, 4960], [6500, 7240], [10700, 11500]];
const rubble = [[1050, 46], [2630, 38], [5270, 42], [7860, 40], [9250, 38], [11960, 44]];
const dropColumns = [840, 1530, 2470, 3030, 3830, 4140, 5140, 6200, 7520, 8110, 9050, 9490, 10270, 11670, 12330];

export function createEscapeLevel() {
  const solids = [
    { id: 'wall-left', x: -35, y: 450, w: 70, h: 900, kind: 'stone' },
    { id: 'wall-right', x: ESCAPE_WIDTH + 35, y: 450, w: 70, h: 900, kind: 'stone' },
  ];
  let left = 0, serial = 0;
  for (const [gapLeft, gapRight] of [...holes, [ESCAPE_WIDTH, ESCAPE_WIDTH]]) {
    const count = Math.ceil((gapLeft - left) / 205);
    for (let n = 0; n < count; n++) {
      const width = (gapLeft - left) / count;
      solids.push({ id: `escape-floor-${++serial}`, x: left + width * (n + .5), y: 720, w: width + .2, h: 200, kind: 'stone', collapseFloor: true });
    }
    left = gapRight;
  }
  for (const [index, [x, h]] of rubble.entries()) solids.push({ id: `escape-rubble-${index}`, x, y: 620 - h / 2, w: 68, h, kind: 'metal' });
  const fragiles = spans.flatMap(([a, b], group) => {
    const count = Math.ceil((b - a) / 94), width = (b - a) / count;
    return Array.from({ length: count }, (_, n) => ({ id: `escape-bridge-${group}-${n}`, x: a + width * (n + .5), y: 630, w: width + .2, h: 20, breakAfter: 1.15, magnetic: false }));
  });
  return {
    id: ESCAPE_ID, name: '무너지는 시계탑', subtitle: '', description: '', hint: '', objective: '',
    width: ESCAPE_WIDTH, height: 900, theme: 'escape', accent: '#dca570', music: 'tension', parTime: 50,
    spawn: { x: 130, y: 594 }, solids, fragiles, props: [], plates: [], doors: [], levers: [], lifts: [],
    anchors: [[1980, 315], [3290, 320], [4490, 330], [4810, 320], [5750, 310], [6740, 320], [7070, 325], [8685, 310], [9800, 315], [10900, 320], [11250, 325]].map(([x, y], n) => ({ id: `escape-ring-${n}`, x, y, r: 12 })),
    hazards: holes.map(([a, b], n) => ({ id: `escape-pit-${n}`, x: (a + b) / 2, y: 858, w: b - a, h: 88, kind: 'embers' })),
    collectibles: [], checkpoints: [], tutorials: [], puzzleClues: [], enemies: [],
    exit: { id: 'escape-street-door', x: 12740, y: 545, w: 110, h: 150 },
    sections: [{ from: 0, to: 4300, name: '' }, { from: 4300, to: 8500, name: '' }, { from: 8500, to: ESCAPE_WIDTH, name: '' }],
    scenery: Array.from({ length: 19 }, (_, n) => ({ kind: 'gear', x: 330 + n * 670, y: 200 + (n % 3) * 50, r: 82 + (n % 4) * 24 })),
    escape: { sections: [...ESCAPE_SECTIONS], duration: 64, holes: holes.map(pair => [...pair]),
      drops: dropColumns.map((x, n) => ({ id: `escape-drop-${n}`, x, y: 135 + (n % 3) * 18, groundY: 620, triggerX: x - (n < 3 ? 360 : 470), kind: n % 3 === 1 ? 'beam' : 'gear', w: n % 3 === 1 ? 116 : 66, h: n % 3 === 1 ? 25 : 66 })) },
  };
}

export class CollapseEscape {
  constructor(world, definition) {
    this.world = world;
    this.definition = definition;
    this.elapsed = 0;
    this.frontX = -320;
    this.stage = 1;
    this.warnings = [];
    this.debris = [];
    this.ruptures = [];
    this.collapsing = [];
    this.armed = new Set();
    this.shake = 0;
    this.nextRumble = 0;
    const easy = world.difficulty.id === 'easy', hard = world.difficulty.id === 'hard';
    this.duration = easy ? 72 : hard ? 58 : 64;
    this.warningTime = easy ? 1.55 : hard ? 1.15 : 1.3;
    this.frontSpeed = easy ? 225 : hard ? 280 : 260;
  }

  beforeStep(dt) {
    const world = this.world, M = world.M, p = world.player.position;
    this.elapsed += dt;
    this.shake = Math.max(0, this.shake - dt * 1.4);
    const stage = p.x >= 8500 ? 3 : p.x >= 4300 ? 2 : 1;
    if (stage > this.stage) {
      this.stage = stage;
      world._emit('escapeSection', { stage, x: p.x, y: p.y });
      this.shake = .8;
    }
    if (this.elapsed >= this.nextRumble) {
      this.nextRumble = this.elapsed + 4.4 - this.stage * .4;
      this.shake = Math.max(this.shake, .4 + this.stage * .1);
      world._emit('escapeRumble', { x: p.x - 270, y: 420, strength: .35 + this.stage * .12 });
    }
    // A fast runner may pull clear; the rear surge catches up continuously,
    // never by jumping its x coordinate ahead of the player.
    if (this.elapsed > 3.5) {
      const gap = p.x - this.frontX;
      const catchup = clamp((gap - 350) / 350, 0, 1) * 300;
      this.frontX += (this.frontSpeed + catchup) * dt;
    }
    for (const spec of this.definition.drops || []) {
      if (this.armed.has(spec.id) || p.x < spec.triggerX) continue;
      this.armed.add(spec.id);
      if (p.x > spec.x + 320) continue;
      const warning = { ...spec, started: this.elapsed, remaining: this.warningTime, progress: 0 };
      this.warnings.push(warning);
      world._emit('escapeWarning', { id: spec.id, x: spec.x, y: spec.y, groundY: spec.groundY, kind: spec.kind });
    }
    for (const warning of [...this.warnings]) {
      warning.remaining = Math.max(0, this.warningTime - (this.elapsed - warning.started));
      warning.progress = clamp(1 - warning.remaining / this.warningTime);
      if (warning.remaining > 1e-8) continue;
      this.warnings.splice(this.warnings.indexOf(warning), 1);
      this._drop(warning);
    }
    for (const item of this.debris) {
      item.age += dt;
      if (item.landed) item.landedAge += dt;
    }
    for (const body of world.bodies) {
      const meta = body.plugin.brassbound;
      if (!body.isStatic || !meta.collapseFloor || body.bounds.max.x > this.frontX - 35) continue;
      M.Body.setStatic(body, false);
      M.Body.setMass(body, 15);
      M.Body.setVelocity(body, { x: -1, y: 1.3 });
      M.Body.setAngularVelocity(body, .005 * (meta.id.length % 2 ? -1 : 1));
      this.collapsing.push(body);
      this.ruptures.push({ x: body.position.x, at: this.elapsed });
    }
    this.ruptures = this.ruptures.filter(item => this.elapsed - item.at < 2.2);
    for (const body of [...this.collapsing]) {
      if (body.position.y < 1120 && body.position.x > p.x - 2100) continue;
      M.Composite.remove(world.world, body);
      for (const list of [world.bodies, world.collidables, this.collapsing]) { const n = list.indexOf(body); if (n >= 0) list.splice(n, 1); }
      world.bodyById.delete(body.label);
    }
    for (const item of [...this.debris]) if (item.age > 4.5 || item.landedAge > .9 || item.body.position.y > 1040 || item.body.position.x < p.x - 1550) this._remove(item);
  }

  _drop(spec) {
    const M = this.world.M;
    // Falling parts collide with architecture; a fixed-step overlap with the
    // player gives one readable hit without physically pinning the capsule.
    const options = { friction: .5, restitution: .12, frictionAir: .001, collisionFilter: { category: 0x0004, mask: 0x0001 } };
    const body = spec.kind === 'gear' ? M.Bodies.circle(spec.x, spec.y, spec.w / 2, options) : M.Bodies.rectangle(spec.x, spec.y, spec.w, spec.h, options);
    body.label = spec.id;
    body.plugin.brassbound = { id: spec.id, kind: 'escape-debris' };
    M.Body.setMass(body, 3);
    M.Body.setVelocity(body, { x: 0, y: 1.5 });
    M.Body.setAngularVelocity(body, spec.kind === 'gear' ? .055 : .006);
    M.Composite.add(this.world.world, body);
    this.debris.push({ ...spec, body, age: 0, landed: false, landedAge: 0, spent: false });
    while (this.debris.length > 8) this._remove(this.debris[0]);
  }

  _remove(item) {
    this.world.M.Composite.remove(this.world.world, item.body);
    const i = this.debris.indexOf(item); if (i >= 0) this.debris.splice(i, 1);
  }

  afterStep() {
    const world = this.world, M = world.M;
    if (world.dead || world.won) return;
    if (world.player.position.x < this.frontX + 24) {
      world.killPlayer('collapse');
      return;
    }
    const player = world.player.parts.find(part => part !== world.player && !part.isSensor) || world.player;
    for (const item of this.debris) {
      const body = item.body;
      if (!item.landed && !item.spent && M.Query.collides(body, [player]).length) {
        item.spent = true;
        world.combat.damagePlayer({ damage: 1, x: body.position.x, y: body.position.y, source: 'debris', knockback: { x: -2.4, y: -3.4 } });
      }
      if (!item.landed && M.Query.collides(body, world.collidables.filter(solid => !solid.isSensor)).length) {
        item.landed = true;
        this.shake = Math.max(this.shake, .38);
        world._emit('escapeImpact', { id: item.id, kind: item.kind, x: body.position.x, y: body.position.y, strength: .55 });
      }
    }
  }

  getState() {
    return { active: true, elapsed: this.elapsed, stage: this.stage, progress: clamp(this.world.player.position.x / (this.world.level.exit.x || ESCAPE_WIDTH)),
      remaining: Math.max(0, this.duration - this.elapsed), frontX: this.frontX, shake: this.shake,
      hangings: (this.definition.drops || []).filter(item => !this.armed.has(item.id)).map(item => ({ ...item })),
      warnings: this.warnings.map(({ started, ...item }) => ({ ...item })),
      debris: this.debris.map(({ body, ...item }) => ({ id: item.id, kind: item.kind, w: item.w, h: item.h, x: body.position.x, y: body.position.y, angle: body.angle, landed: item.landed, life: item.landed ? clamp(1 - item.landedAge / .9) : 1 })),
      ruptures: this.ruptures.map(item => ({ ...item })) };
  }
}
