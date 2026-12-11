// Three collapsing routes through the tower. Every fall, air lift and rope
// crossing uses the ordinary Matter body; the aftermath has no dash or warp.
const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
export const ESCAPE_ID = 'tower-escape';
export const ESCAPE_WIDTH = 32680;
export const ESCAPE_SECTIONS = Object.freeze([0, 9650, 20400]);
export const ESCAPE_DEBRIS_LIMIT = 20;
const artKinds = ['gear', 'beam', 'slab', 'pipe', 'piston', 'clockHand', 'counterweight'];
const caveIns = [
  { id: 'upper-gallery', from: 2300, to: 3500, top: 620, landingY: 1220, triggerX: 2280, warning: 1.05 },
  { id: 'lower-gallery', from: 4500, to: 5400, top: 1220, landingY: 1820, triggerX: 4380, warning: .95 },
  { id: 'relay-hall', from: 12800, to: 14000, top: 620, landingY: 1380, triggerX: 12680, warning: 1.05 },
  { id: 'crown-gallery', from: 22700, to: 23900, top: 500, landingY: 1480, triggerX: 22580, warning: 1.05 },
];
const surfaces = [
  { id: 'upper-approach', from: 0, to: 2300, top: 620, role: 'run' },
  { id: 'first-catch', from: 2150, to: 4500, top: 1220, role: 'catch' },
  { id: 'deep-catch', from: 4400, to: 9700, top: 1820, role: 'catch' },
  { id: 'first-return', from: 9650, to: 12800, top: 620, role: 'run', oneWay: true },
  { id: 'relay-catch', from: 12600, to: 19100, top: 1380, role: 'catch' },
  { id: 'relay-balcony', from: 19100, to: 20300, top: 940, role: 'balcony', oneWay: true },
  { id: 'crown-return', from: 20400, to: 22700, top: 500, role: 'run', oneWay: true },
  { id: 'last-catch', from: 22500, to: 28150, top: 1480, role: 'catch' },
  { id: 'ring-approach', from: 28180, to: 28800, top: 620, role: 'run', oneWay: true },
  { id: 'outside', from: 31500, to: ESCAPE_WIDTH, top: 620, role: 'exit' },
];
const airColumns = [
  { id: 'deep-pump', x: 9400, w: 520, bottom: 1820, top: 510, landingX: 9680, landingY: 620 },
  { id: 'relay-pump', x: 18800, w: 520, bottom: 1380, top: 830, landingX: 19130, landingY: 940 },
  { id: 'balcony-pump', x: 20100, w: 520, bottom: 940, top: 390, landingX: 20430, landingY: 500 },
  { id: 'last-pump', x: 27850, w: 600, bottom: 1480, top: 510, landingX: 28210, landingY: 620 },
];
const gaps = [
  [1480,1660,620], [6820,7010,1820], [8230,8420,1820], [11020,11200,620],
  [14350,14520,1380], [15100,15270,1380], [17650,17830,1380],
  [21300,21480,500], [24220,24400,1480],
];
const rubble = [
  [1020,620,40], [3740,1220,46], [5610,1820,42], [6250,1820,48], [7580,1820,54], [8880,1820,40],
  [10310,620,38], [11950,620,44], [13840,1380,38], [14750,1380,44], [15720,1380,46], [18300,1380,42],
  [19540,940,36], [22000,500,40], [23660,1480,42], [24860,1480,46], [31880,620,34],
];
const crossings = [
  { id: 'relay-cable', from: 16060, to: 16960, top: 1380, rings: [16210,16510,16810,17060] },
  { id: 'final-cable', from: 28800, to: 31500, top: 620, rings: [28950,29250,29550,29850,30150,30450,30750,31050,31350,31600] },
];
const chains = [{ id: 'last-catwalk', from: 25150, to: 27050, top: 1480, triggerX: 24850, delay: 1.2, speed: 350 }];
function expectedFloor(x) {
  // The room's actual authored surface determines its ceiling and impact floor.
  // In the overlapping cave approach, use the old floor until the middle of
  // the break, then the catch floor visible below it.
  const cave = caveIns.find(item => x >= item.from && x < item.to);
  if (cave) return x < (cave.from + cave.to) / 2 ? cave.top : cave.landingY;
  const pump = airColumns.find(item => x > item.x && x < item.landingX);
  if (pump) return pump.bottom;
  const surface = surfaces.filter(item => x >= item.from && x <= item.to).sort((a,b) => a.top - b.top)[0];
  return surface?.top ?? crossings.find(item => x >= item.from && x <= item.to)?.top ?? 620;
}
export function createEscapeLevel() {
  const solids = [
    { id: 'wall-left', x: -35, y: 1250, w: 70, h: 2500, kind: 'stone' },
    { id: 'wall-right', x: ESCAPE_WIDTH + 35, y: 1250, w: 70, h: 2500, kind: 'stone' },
  ];
  const interruptions = [...gaps, ...crossings.map(item => [item.from,item.to,item.top]), ...chains.map(item => [item.from,item.to,item.top])];
  for (const surface of surfaces) {
    const cuts = interruptions.filter(([a,b,top]) => top === surface.top && a >= surface.from && b <= surface.to).sort((a,b)=>a[0]-b[0]);
    let left = surface.from;
    for (const [end,next] of [...cuts, [surface.to,surface.to]]) {
      const count = Math.ceil((end-left)/205);
      for (let i=0;i<count;i++) {
        const w=(end-left)/count;
        solids.push({id:`escape-floor-${surface.id}-${i}-${left}`,x:left+w*(i+.5),y:surface.top+60,w:w+.2,h:120,kind:'stone',collapseFloor:true,oneWay:!!surface.oneWay,routeSurface:surface.id});
      }
      left=next;
    }
  }
  for (const cave of caveIns) {
    const count=Math.ceil((cave.to-cave.from)/140),w=(cave.to-cave.from)/count;
    for (let i=0;i<count;i++) solids.push({id:`escape-cave-${cave.id}-${i}`,x:cave.from+w*(i+.5),y:cave.top+16,w:w+.3,h:32,kind:'metal',caveInId:cave.id,caveIndex:i});
  }
  for (const [i,[x,top,h]] of rubble.entries()) solids.push({id:`escape-rubble-${i}`,x,y:top-h/2,w:66,h,kind:'metal'});
  const fragiles = chains.flatMap(chain => {
    const count=Math.ceil((chain.to-chain.from)/135),w=(chain.to-chain.from)/count;
    return Array.from({length:count},(_,i)=>({id:`escape-chain-${chain.id}-${i}`,chainId:chain.id,x:chain.from+w*(i+.5),y:chain.top+12,w:w+.2,h:24,breakAfter:.7,mass:9,magnetic:false}));
  });
  const anchors = gaps.map(([a,b,top],i)=>({id:`escape-gap-ring-${i}`,x:(a+b)/2,y:top-300,r:12}));
  const grappleCrossings = crossings.map(crossing => ({...crossing,anchorIds:crossing.rings.map((_,i)=>crossing.id==='final-cable'?`escape-final-ring-${i}`:`escape-relay-ring-${i}`)}));
  for (const crossing of grappleCrossings) anchors.push(...crossing.rings.map((x,i)=>({id:crossing.anchorIds[i],x,y:crossing.top-305,r:12,aimRadius:64})));
  const clusters=[];
  for (let x=920,n=0;x<28400;x+=610,n++) {
    if (airColumns.some(p=>Math.abs(x-p.x)<650)||caveIns.some(c=>Math.abs(x-c.from)<400)) continue;
    const stage=x<ESCAPE_SECTIONS[1]?1:x<ESCAPE_SECTIONS[2]?2:3;
    const crossing=grappleCrossings.find(item=>x>item.from-200&&x<item.to+200);
    const nearGap=gaps.some(([a,b,top])=>x>a-420&&x<b+320&&Math.abs(top-expectedFloor(x))<30);
    clusters.push({id:`escape-cluster-${n}`,x,stage,triggerX:x-(crossing||nearGap?150:400),count:3+stage,groundY:expectedFloor(x),high:!!(crossing||nearGap)});
  }
  for (const [i,x] of [29280,30380,31480,31900,32230].entries()) clusters.push({id:`escape-final-rain-${i}`,x,stage:3,triggerX:x-150,count:5+i%3,groundY:620,high:true});
  const drops=clusters.flatMap((cluster,n)=>Array.from({length:cluster.count},(_,i)=>{
    const kind=artKinds[(n+i)%artKinds.length],x=cluster.x+(i-(cluster.count-1)/2)*80;
    const size=kind==='beam'?[132,24]:kind==='slab'?[102,42]:kind==='pipe'?[44,94]:kind==='piston'?[112,62]:kind==='clockHand'?[26,126]:kind==='counterweight'?[58,72]:[66,66];
    return {id:`${cluster.id}-part-${i}`,clusterId:cluster.id,partIndex:i,stage:cluster.stage,x,y:cluster.groundY-(cluster.high?820:550)+(i%3)*28,groundY:cluster.groundY,triggerX:cluster.triggerX,delay:i*.14,kind,w:size[0],h:size[1]};
  }));
  return {
    id:ESCAPE_ID,name:'무너지는 시계탑',subtitle:'',description:'',hint:'',objective:'',width:ESCAPE_WIDTH,height:2500,theme:'escape',accent:'#dca570',music:'tension',parTime:110,
    spawn:{x:130,y:594},solids,fragiles,props:[],plates:[],doors:[],levers:[],lifts:[],anchors,
    hazards:[...gaps.map(([a,b,top],i)=>({id:`escape-pit-${i}`,x:(a+b)/2,y:top+460,w:b-a,h:90,kind:'embers'})),
      ...crossings.map(item=>({id:`escape-void-${item.id}`,x:(item.from+item.to)/2,y:item.id==='final-cable'?2250:item.top+460,w:item.to-item.from,h:100,kind:'embers'})),
      ...chains.map(item=>({id:`escape-pit-${item.id}`,x:(item.from+item.to)/2,y:item.top+460,w:item.to-item.from,h:90,kind:'embers'}))],
    collectibles:[],checkpoints:[],tutorials:[],puzzleClues:[],enemies:[],exit:{id:'escape-street-door',x:32540,y:545,w:110,h:150},
    sections:ESCAPE_SECTIONS.map((from,i)=>({from,to:ESCAPE_SECTIONS[i+1]||ESCAPE_WIDTH,name:''})),
    scenery:surfaces.flatMap((surface,i)=>[{kind:'gear',x:(surface.from+surface.to)/2,y:surface.top-350,r:110+(i%3)*25}]),
    escape:{sections:[...ESCAPE_SECTIONS],duration:160,surfaces:surfaces.map(item=>({...item})),caveIns:caveIns.map(item=>({...item})),airColumns:airColumns.map(item=>({...item})),
      gaps:gaps.map(item=>[...item]),holes:interruptions.map(item=>item.slice(0,2)),clusters,drops,chains:chains.map(item=>({...item})),grappleCrossings,
      finalCrossing:{...grappleCrossings.at(-1)}}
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
    this.caveIns = (definition.caveIns || []).map(cave => ({ ...cave, state: 'intact', started: null, elapsed: 0, progress: 0, landed: false }));
    this.airColumns = (definition.airColumns || []).map(pump => ({ ...pump, started: null, phase: 'idle', active: false, charge: 0, pressure: 0, cycle: -1, launchedCycle: -1 }));
    this.shake = 0;
    this.surge = 0;
    this.nextRumble = 0;
    const easy = world.difficulty.id === 'easy', hard = world.difficulty.id === 'hard';
    this.duration = 160;
    this.warningTime = easy ? 1.3 : hard ? 1.05 : 1.15;
    this.frontSpeed = easy ? 245 : hard ? 290 : 275;
  }

  get intensity() {
    const sections = this.definition.sections || ESCAPE_SECTIONS, from = sections[this.stage - 1] || 0, to = sections[this.stage] || this.world.level.width;
    return clamp(.32 + (this.stage - 1) * .24 + .18 * clamp((this.world.player.position.x - from) / Math.max(1, to - from)) + this.surge * .08);
  }

  beforeStep(dt, move = 0) {
    const world = this.world, M = world.M, p = world.player.position;
    this.elapsed += dt;
    this._updateVertical(dt, move);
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
      const verticalStation = this.definition.surfaces.some(surface => surface.role === 'catch' && p.x > surface.from - 100 && p.x < surface.to + 200) || this.definition.airColumns.some(pump => Math.abs(p.x - pump.x) < pump.w / 2 + 180) || p.x > this.definition.finalCrossing.from - 500;
      const speed = verticalStation ? Math.min(this.frontSpeed + catchup, Math.max(55, (gap - 480) * 1.2)) : this.frontSpeed + catchup;
      this.frontX += speed * dt;
    }
    for (const cluster of this.definition.clusters || []) {
      if (this.activeClusters.has(cluster.id) || p.x < cluster.triggerX || Math.abs(p.y + 23 - cluster.groundY) > 350) continue;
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
        world._emit('escapeChain', { id: chain.id, x: chain.from, y: chain.top });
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
      meta.fellAt = this.elapsed;
      this.ruptures.push({ x: body.position.x, y: top, at: this.elapsed });
    }
    this.ruptures = this.ruptures.filter(item => this.elapsed - item.at < 1.7);
    this.impacts = this.impacts.filter(item => this.elapsed - item.at < 1.2);
    for (const body of [...this.collapsing]) {
      if (body.position.y < 2650 && body.position.x > p.x - 1600 && this.elapsed - (body.plugin.brassbound.fellAt ?? this.elapsed) < 2.5) continue;
      this._removeSupport(body);
    }
    for (const fragile of [...world.fragiles]) if (fragile.broken && (fragile.body.position.y > 2650 || fragile.body.position.x < p.x - 1600)) {
      this._removeSupport(fragile.body);
      const index = world.fragiles.indexOf(fragile); if (index >= 0) world.fragiles.splice(index, 1);
    }
    for (const item of [...this.debris]) if (item.age > 3.6 || item.landedAge > .85 || item.body.position.y > 2650 || item.body.position.x < p.x - 1250) this._remove(item);
  }

  _updateVertical(dt, move) {
    const world = this.world, M = world.M, p = world.player.position;
    for (const cave of this.caveIns) {
      if (cave.started === null && p.x >= cave.triggerX && p.x < cave.to + 200 && p.y < cave.top + 180) {
        cave.started = this.elapsed; cave.state = 'warning'; this.surge = 1;
        world._emit('escapeCaveWarning', { id: cave.id, x: (cave.from + cave.to) / 2, y: cave.top, landingY: cave.landingY });
      }
      if (cave.started === null) continue;
      if (world.grounded && p.y >= cave.landingY - 140 && p.x > cave.from - 200 && p.x < cave.to + 500) cave.landed = true;
      cave.elapsed = this.elapsed - cave.started;
      cave.progress = clamp(cave.elapsed / cave.warning);
      if (cave.elapsed < cave.warning) continue;
      if (cave.state === 'warning') { cave.state = 'collapsing'; this.surge = 1; this.shake = 1; world._emit('escapeCaveBreak', { id: cave.id, x: p.x, y: cave.top, landingY: cave.landingY }); }
      let pending = false;
      for (const body of world.bodies) {
        const meta = body.plugin.brassbound;
        if (meta.caveInId !== cave.id || !body.isStatic) continue;
        if (cave.elapsed < cave.warning + meta.caveIndex * .035) { pending = true; continue; }
        M.Body.setStatic(body, false); M.Body.setMass(body, 8);
        body.collisionFilter.mask &= ~0x0002;
        M.Body.setVelocity(body, { x: (meta.caveIndex % 2 ? 1 : -1) * .8, y: 1 });
        M.Body.setAngularVelocity(body, (meta.caveIndex % 2 ? 1 : -1) * .015);
        meta.fellAt = this.elapsed; this.collapsing.push(body);
        this.ruptures.push({ x: body.position.x, y: cave.top, at: this.elapsed });
      }
      if (!pending) cave.state = 'open';
    }
    for (const pump of this.airColumns) {
      if (pump.started === null && Math.abs(p.x - pump.x) < pump.w / 2 + 90 && p.y > pump.bottom - 250 && p.y < pump.bottom + 50) pump.started = this.elapsed;
      if (pump.started === null) continue;
      const age = this.elapsed - pump.started, cycle = Math.floor(age / 4), phase = age % 4;
      const inColumn = Math.abs(p.x - pump.x) <= pump.w / 2 && p.y >= pump.top && p.y <= pump.bottom + 28;
      // Once the current is carrying a body, stored pressure lasts until the
      // body leaves the plume. Arriving late in a burst is not a timing trap.
      const carrying = pump.active && inColumn;
      if (cycle !== pump.cycle) { pump.cycle = cycle; if (!carrying) world._emit('escapeAirCharge', { id: pump.id, x: pump.x, y: pump.bottom }); }
      const wasActive = pump.active;
      pump.phase = carrying ? 'burst' : phase < .65 ? 'charging' : phase < 3.45 ? 'burst' : 'recover';
      pump.active = pump.phase === 'burst'; pump.charge = pump.phase === 'charging' ? phase / .65 : pump.active ? 1 : 0;
      pump.pressure = pump.active ? 1 : pump.charge * .35;
      if (pump.active && !wasActive) { this.surge = Math.max(this.surge, .65); world._emit('escapeAirBurst', { id: pump.id, x: pump.x, y: pump.bottom, top: pump.top }); }
      if (!pump.active || !inColumn) continue;
      const edge = clamp((pump.w / 2 - Math.abs(p.x - pump.x)) / 45);
      const target = -clamp((p.y - pump.landingY + 150) * .035, 7, 20);
      const force = (-.0015 + clamp((target - world.player.velocity.y) * .0016, -.008, .008)) * edge;
      // The upward current carries a runner around the upper lip. Below it,
      // strong cross-flow drag keeps a held direction inside the rising plume;
      // above it, an outward gust carries the body onto the real landing.
      // This force only exists inside a live column; position is never set.
      const belowLip = p.y > pump.landingY - 65;
      const flowSpeed = belowLip ? clamp((pump.x + pump.w / 2 - 100 - p.x) * .025, -3, 5.5) : 6.5;
      const drag = (move > 0 ? clamp((flowSpeed - world.player.velocity.x) * .0016 - .00064 * move, -.008, .008)
        : move === 0 ? clamp(-world.player.velocity.x * .00055, -.006, .006) : 0) * edge;
      M.Body.applyForce(world.player, p, { x: drag * world.player.mass, y: force * world.player.mass });
      if (pump.launchedCycle !== cycle && world.player.velocity.y < -5) { pump.launchedCycle = cycle; world._emit('escapeAirLaunch', { id: pump.id, x: p.x, y: p.y, landingX: pump.landingX, landingY: pump.landingY }); }
    }
  }

  _removeSupport(body) {
    const world = this.world;
    world._unregisterOneWayDeck(body);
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
    const supports = world.collidables.filter(solid => !solid.isSensor && solid.isStatic);
    for (const item of this.debris) {
      const body = item.body;
      if (!item.landed && !item.spent && M.Query.collides(body, [player]).length) {
        item.spent = true;
        world.combat.damagePlayer({ damage: 1, x: body.position.x, y: body.position.y, source: 'debris', knockback: { x: -2.4, y: -3.4 } });
      }
      const contact = !item.landed && M.Query.collides(body, supports)[0];
      if (contact) {
        item.landed = true;
        const support = contact.bodyA.parent === body ? contact.bodyB.parent : contact.bodyA.parent;
        item.groundY = Math.min(...support.vertices.map(vertex => vertex.y));
        this.shake = Math.max(this.shake, .38 + item.stage * .04);
        const impact = { id: item.id, kind: item.kind, x: body.position.x, y: body.position.y, groundY: item.groundY, strength: .48 + item.stage * .1 };
        this.impacts.push({ ...impact, at: this.elapsed });
        world._emit('escapeImpact', impact);
      }
    }
  }

  getState() {
    const p = this.world.player.position;
    const air = this.airColumns.find(item => Math.abs(p.x - item.x) < item.w / 2 + 45 && p.y > item.top - 100 && p.y < item.bottom + 50);
    const cave = this.caveIns.find(item => !item.landed && p.x > item.from - 600 && p.x < item.to + 500 && p.y < item.landingY - 35 && (item.state !== 'intact' || p.y < item.top + 100));
    const supporting = this.definition.surfaces.filter(s => p.x >= s.from && p.x <= s.to).sort((a,b)=>Math.abs(a.top-p.y-23)-Math.abs(b.top-p.y-23))[0];
    const floorY = air && p.y < air.bottom - 160 ? air.landingY : supporting?.top ?? expectedFloor(p.x);
    const routePhase = this.definition.grappleCrossings.some(crossing => p.x >= crossing.from && p.x < crossing.to) ? 'grapple' : air ? 'air' : cave && cave.state !== 'intact' && !this.world.grounded ? 'fall' : 'run';
    return { active: true, elapsed: this.elapsed, stage: this.stage, progress: clamp(this.world.player.position.x / (this.world.level.exit.x || ESCAPE_WIDTH)),
      remaining: Math.max(0, this.duration - this.elapsed), frontX: this.frontX, shake: this.shake, intensity: this.intensity, surge: this.surge,
      floorY, routePhase, roomId: air?.id || cave?.id || supporting?.id || 'ring-shaft', caveInId: cave?.id || null, airColumnId: air?.id || null,
      cameraTarget: { x: p.x, y: p.y }, cameraBounds: { top: p.y - 160, bottom: p.y + 160 },
      caveIns: this.caveIns.map(item => ({ ...item })), airColumns: this.airColumns.map(item => ({ ...item })),
      hangings: (this.definition.drops || []).filter(item => !this.armed.has(item.id)).map(item => ({ ...item })),
      warnings: this.warnings.map(({ started, ...item }) => ({ ...item })),
      debris: this.debris.map(({ body, ...item }) => ({ id: item.id, clusterId: item.clusterId, partIndex: item.partIndex, stage: item.stage, kind: item.kind, w: item.w, h: item.h, groundY: item.groundY,
        x: body.position.x, y: body.position.y, angle: body.angle, landed: item.landed, life: item.landed ? clamp(1 - item.landedAge / .85) : 1 })),
      ruptures: this.ruptures.map(item => ({ ...item })), impacts: this.impacts.map(item => ({ ...item })), chains: this.chains.map(item => ({ ...item })) };
  }
}
