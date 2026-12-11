// Collapse and debris share the repairer's fixed Matter step. The aftermath
// remains a separate room, preserving the original chapter IDs and records.
const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
export const ESCAPE_ID = 'tower-escape';
export const ESCAPE_WIDTH = 23680;
export const ESCAPE_SECTIONS = Object.freeze([0, 7400, 15100]);
export const ESCAPE_DEBRIS_LIMIT = 18;

const gaps = [[1880, 2080], [3200, 3380], [5800, 6000], [13350, 13550], [16000, 16210], [17700, 17910]];
const spans = [
  { from: 3900, to: 4780, top: 620 },
  { from: 7600, to: 8500, top: 620 },
  { from: 9720, to: 10980, top: 500 },
  { from: 14300, to: 15050, top: 620 },
  { from: 19500, to: 22500, top: 620, chainId: 'escape-final-span' },
];
const holes = [...gaps, ...spans.filter(span => span.top === 620).map(span => [span.from, span.to]), [9090, 12000]].sort((a, b) => a[0] - b[0]);
const steps = [[9090, 9300, 580], [9300, 9510, 540], [9510, 9720, 500], [10980, 11340, 500], [11340, 11550, 540], [11550, 11760, 580], [11760, 12000, 620]];
const rubble = [[1050, 46], [2630, 38], [5260, 42], [6840, 36], [12480, 44], [16900, 38], [18800, 40], [22940, 30]];
const clusterCentres = [
  [925, 1540, 2470, 3030, 3650, 4200, 4800, 5490, 6240, 6950],
  [7750, 8500, 9300, 10030, 10800, 11640, 12450, 13220, 14000, 14700],
  Array.from({ length: 15 }, (_, i) => 15570 + i * 530),
];
const surfaceTop = x => steps.find(([a, b]) => x >= a && x <= b)?.[2]
  ?? spans.find(span => x >= span.from && x <= span.to)?.top ?? 620;
const cameraFloorY = x => {
  if (x < 8800 || x >= 12000) return 620;
  if (x >= 9720 && x < 11280) return 500;
  const t = clamp(x < 9720 ? (x - 8800) / 920 : (x - 11280) / 720);
  const ease = t * t * (3 - 2 * t);
  return x < 9720 ? 620 - 120 * ease : 500 + 120 * ease;
};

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
  for (const [index, [a, b, top]] of steps.entries()) solids.push({ id: `escape-stair-${index}`, x: (a + b) / 2, y: (top + 820) / 2, w: b - a + .2, h: 820 - top, kind: 'metal', collapseFloor: true });
  for (const [index, [x, h]] of rubble.entries()) solids.push({ id: `escape-rubble-${index}`, x, y: 620 - h / 2, w: 68, h, kind: 'metal' });
  const fragiles = spans.flatMap((span, group) => {
    const count = Math.ceil((span.to - span.from) / 94), width = (span.to - span.from) / count;
    return Array.from({ length: count }, (_, n) => ({ id: `escape-bridge-${group}-${n}`, x: span.from + width * (n + .5), y: span.top + 10, w: width + .2, h: 20,
      breakAfter: span.chainId ? .85 : span.top < 620 ? 1 : 1.1, magnetic: false, chainId: span.chainId }));
  });
  const rings = gaps.map(([a, b]) => [(a + b) / 2, 315]);
  for (const span of spans) for (let x = span.from + 180; x < span.to - 80; x += 320) rings.push([x, span.top - 295]);
  const clusters = clusterCentres.flatMap((centres, stageIndex) => centres.map((x, index) => ({ id: `escape-cluster-${stageIndex}-${index}`, x, stage: stageIndex + 1, triggerX: x - 400, count: 3 + stageIndex * 2 })));
  const drops = clusters.flatMap(cluster => Array.from({ length: cluster.count }, (_, partIndex) => {
    const offset = (partIndex - (cluster.count - 1) / 2) * 85, kind = partIndex % 3 === 1 ? 'beam' : 'gear';
    const x = cluster.x + offset, w = kind === 'beam' ? 112 + cluster.stage * 10 : 48 + ((partIndex + cluster.stage) % 4) * 9;
    return { id: `${cluster.id}-part-${partIndex}`, clusterId: cluster.id, partIndex, stage: cluster.stage, x, y: 80 + (partIndex % 3) * 35,
      groundY: surfaceTop(x), triggerX: cluster.triggerX, delay: partIndex * .12, kind, w, h: kind === 'beam' ? 24 : w };
  }));
  return {
    id: ESCAPE_ID, name: '무너지는 시계탑', subtitle: '', description: '', hint: '', objective: '',
    width: ESCAPE_WIDTH, height: 900, theme: 'escape', accent: '#dca570', music: 'tension', parTime: 70,
    spawn: { x: 130, y: 594 }, solids, fragiles, props: [], plates: [], doors: [], levers: [], lifts: [],
    anchors: rings.map(([x, y], n) => ({ id: `escape-ring-${n}`, x, y, r: 12 })),
    hazards: holes.map(([a, b], n) => ({ id: `escape-pit-${n}`, x: (a + b) / 2, y: 858, w: b - a, h: 88, kind: 'embers' })),
    collectibles: [], checkpoints: [], tutorials: [], puzzleClues: [], enemies: [],
    exit: { id: 'escape-street-door', x: ESCAPE_WIDTH - 140, y: 545, w: 110, h: 150 },
    sections: ESCAPE_SECTIONS.map((from, n) => ({ from, to: ESCAPE_SECTIONS[n + 1] || ESCAPE_WIDTH, name: '' })),
    scenery: Array.from({ length: 34 }, (_, n) => ({ kind: 'gear', x: 330 + n * 690, y: 200 + (n % 3) * 50, r: 82 + (n % 4) * 24 })),
    escape: { sections: [...ESCAPE_SECTIONS], duration: 100, holes: holes.map(pair => [...pair]), gaps: gaps.map(pair => [...pair]), clusters, drops,
      chains: [{ id: 'escape-final-span', from: 19500, to: 22500, triggerX: 19570, delay: 1.1, speed: 365 }] },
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
    this.impacts = [];
    this.collapsing = [];
    this.armed = new Set();
    this.activeClusters = new Set();
    this.chains = (definition.chains || []).map(chain => ({ ...chain, started: null, frontX: chain.from, progress: 0, active: false }));
    this.shake = 0;
    this.surge = 0;
    this.nextRumble = 0;
    const easy = world.difficulty.id === 'easy', hard = world.difficulty.id === 'hard';
    this.duration = 100;
    this.warningTime = easy ? 1.3 : hard ? 1.05 : 1.15;
    this.frontSpeed = easy ? 245 : hard ? 290 : 275;
  }

  get intensity() {
    const sections = this.definition.sections || ESCAPE_SECTIONS, from = sections[this.stage - 1] || 0, to = sections[this.stage] || this.world.level.width;
    return clamp(.32 + (this.stage - 1) * .24 + .18 * clamp((this.world.player.position.x - from) / Math.max(1, to - from)) + this.surge * .08);
  }

  beforeStep(dt) {
    const world = this.world, M = world.M, p = world.player.position;
    this.elapsed += dt;
    this.shake = Math.max(0, this.shake - dt * 1.4);
    this.surge = Math.max(0, this.surge - dt * .9);
    const sections = this.definition.sections || ESCAPE_SECTIONS;
    const stage = Math.max(1, sections.filter(x => p.x >= x).length);
    if (stage > this.stage) {
      this.stage = stage;
      world._emit('escapeSection', { stage, x: p.x, y: p.y });
      this.shake = .8; this.surge = 1;
    }
    if (this.elapsed >= this.nextRumble) {
      this.nextRumble = this.elapsed + 2.55 - this.stage * .45;
      this.shake = Math.max(this.shake, .42 + this.stage * .12);
      world._emit('escapeRumble', { x: p.x - 220, y: 420, strength: .35 + this.stage * .15 });
    }
    // A fast runner may pull clear; the rear surge catches up continuously,
    // never by jumping its x coordinate ahead of the player.
    if (this.elapsed > 3.5) {
      const gap = p.x - this.frontX;
      const targetGap = 225 - (this.stage - 1) * 18;
      const catchup = clamp((gap - targetGap) / 260, 0, 1) * 310;
      this.frontX += (this.frontSpeed + catchup) * dt;
    }
    for (const cluster of this.definition.clusters || []) {
      if (this.activeClusters.has(cluster.id) || p.x < cluster.triggerX) continue;
      this.activeClusters.add(cluster.id);
      this.surge = Math.max(this.surge, .4 + cluster.stage * .16);
      for (const spec of this.definition.drops.filter(item => item.clusterId === cluster.id)) {
        this.armed.add(spec.id);
        if (p.x > spec.x + 320) continue;
        const warning = { ...spec, started: this.elapsed + spec.delay, duration: this.warningTime, remaining: this.warningTime + spec.delay, progress: 0 };
        this.warnings.push(warning);
        world._emit('escapeWarning', { id: spec.id, clusterId: spec.clusterId, x: spec.x, y: spec.y, groundY: spec.groundY, kind: spec.kind });
      }
    }
    for (const warning of [...this.warnings]) {
      warning.remaining = Math.max(0, warning.duration - (this.elapsed - warning.started));
      warning.progress = clamp(1 - warning.remaining / warning.duration);
      if (warning.remaining > 1e-8) continue;
      this.warnings.splice(this.warnings.indexOf(warning), 1);
      this._drop(warning);
    }
    for (const chain of this.chains) {
      if (chain.started === null && p.x >= chain.triggerX) {
        chain.started = this.elapsed; chain.active = true; this.surge = 1; this.shake = .85;
        world._emit('escapeChain', { id: chain.id, x: chain.from, y: 620 });
      }
      if (chain.started === null) continue;
      chain.frontX = Math.min(chain.to, chain.from + Math.max(0, this.elapsed - chain.started - chain.delay) * chain.speed);
      chain.progress = clamp((chain.frontX - chain.from) / (chain.to - chain.from));
      for (const fragile of world.fragiles) {
        if (fragile.chainId !== chain.id || fragile.armed || fragile.broken || fragile.x > chain.frontX) continue;
        fragile.armed = true; fragile.armedAt = world.time;
        world._emit('crack', { id: fragile.id, x: fragile.x, y: fragile.y });
      }
    }
    for (const item of this.debris) {
      item.age += dt;
      if (item.landed) item.landedAge += dt;
    }
    for (const body of world.bodies) {
      const meta = body.plugin.brassbound;
      if (!body.isStatic || !meta.collapseFloor || body.bounds.max.x > this.frontX - 24) continue;
      const top = body.bounds.min.y;
      M.Body.setStatic(body, false);
      M.Body.setMass(body, 15);
      M.Body.setVelocity(body, { x: -1.2, y: 2 });
      M.Body.setAngularVelocity(body, .008 * (meta.id.length % 2 ? -1 : 1));
      this.collapsing.push(body);
      this.ruptures.push({ x: body.position.x, y: top, at: this.elapsed });
    }
    this.ruptures = this.ruptures.filter(item => this.elapsed - item.at < 1.7);
    this.impacts = this.impacts.filter(item => this.elapsed - item.at < 1.2);
    for (const body of [...this.collapsing]) {
      if (body.position.y < 1120 && body.position.x > p.x - 1600) continue;
      this._removeSupport(body);
    }
    for (const fragile of [...world.fragiles]) if (fragile.broken && (fragile.body.position.y > 1120 || fragile.body.position.x < p.x - 1600)) {
      this._removeSupport(fragile.body);
      const index = world.fragiles.indexOf(fragile); if (index >= 0) world.fragiles.splice(index, 1);
    }
    for (const item of [...this.debris]) if (item.age > 3.6 || item.landedAge > .85 || item.body.position.y > 1040 || item.body.position.x < p.x - 1250) this._remove(item);
  }

  _removeSupport(body) {
    const world = this.world;
    world.M.Composite.remove(world.world, body);
    for (const list of [world.bodies, world.collidables, world.props, this.collapsing]) { const n = list.indexOf(body); if (n >= 0) list.splice(n, 1); }
    world.bodyById.delete(body.label);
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
    M.Body.setVelocity(body, { x: 0, y: 7 + spec.stage * .8 });
    M.Body.setAngularVelocity(body, (spec.partIndex % 2 ? -1 : 1) * (spec.kind === 'gear' ? .07 + spec.stage * .01 : .012));
    M.Composite.add(this.world.world, body);
    this.debris.push({ ...spec, body, age: 0, landed: false, landedAge: 0, spent: false });
    this.world._emit('escapeDrop', { id: spec.id, clusterId: spec.clusterId, kind: spec.kind, x: spec.x, y: spec.y, stage: spec.stage });
    while (this.debris.length > ESCAPE_DEBRIS_LIMIT) this._remove(this.debris[0]);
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
    const supports = world.collidables.filter(solid => !solid.isSensor);
    for (const item of this.debris) {
      const body = item.body;
      if (!item.landed && !item.spent && M.Query.collides(body, [player]).length) {
        item.spent = true;
        world.combat.damagePlayer({ damage: 1, x: body.position.x, y: body.position.y, source: 'debris', knockback: { x: -2.4, y: -3.4 } });
      }
      if (!item.landed && M.Query.collides(body, supports).length) {
        item.landed = true;
        this.shake = Math.max(this.shake, .38 + item.stage * .04);
        const impact = { id: item.id, kind: item.kind, x: body.position.x, y: body.position.y, groundY: item.groundY, strength: .48 + item.stage * .1 };
        this.impacts.push({ ...impact, at: this.elapsed });
        world._emit('escapeImpact', impact);
      }
    }
  }

  getState() {
    return { active: true, elapsed: this.elapsed, stage: this.stage, progress: clamp(this.world.player.position.x / (this.world.level.exit.x || ESCAPE_WIDTH)),
      remaining: Math.max(0, this.duration - this.elapsed), frontX: this.frontX, shake: this.shake, intensity: this.intensity, surge: this.surge,
      floorY: cameraFloorY(this.world.player.position.x),
      hangings: (this.definition.drops || []).filter(item => !this.armed.has(item.id)).map(item => ({ ...item })),
      warnings: this.warnings.map(({ started, ...item }) => ({ ...item })),
      debris: this.debris.map(({ body, ...item }) => ({ id: item.id, clusterId: item.clusterId, partIndex: item.partIndex, stage: item.stage, kind: item.kind, w: item.w, h: item.h, groundY: item.groundY,
        x: body.position.x, y: body.position.y, angle: body.angle, landed: item.landed, life: item.landed ? clamp(1 - item.landedAge / .85) : 1 })),
      ruptures: this.ruptures.map(item => ({ ...item })), impacts: this.impacts.map(item => ({ ...item })), chains: this.chains.map(item => ({ ...item })) };
  }
}
