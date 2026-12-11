import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Matter from 'matter-js';
import {PhysicsWorld} from '../game-physics.js';
import {LEVELS} from '../levels.js';

const track=JSON.parse(readFileSync(new URL('../music/boss-beats.json',import.meta.url),'utf8'));
// Isolated mechanism fixtures keep a timed intro; the full journey below also
// enables every authored dialogue and dismisses it through the public API.
const arena=(extra={})=>{const level=LEVELS.find(level=>level.id==='engine');return {...level,cinematics:undefined,...extra,boss:{...level.boss,...track,musicDuration:track.duration,crownMaxHp:6,...extra.boss}};};
const close=(a,b,tolerance=.001)=>assert.ok(Math.abs(a-b)<tolerance,`${a} versus ${b}`);
function advance(world,seconds,input={},hz=120){const events=[];for(let n=0;n<Math.round(seconds*hz)&&!world.dead&&!world.won;n++)events.push(...world.update(1/hz,typeof input==='function'?input(world.getState(),n/hz):input).events);return events;}

// Only public move/jump/dash/attack/interact/cable inputs. This pilot observes
// committed physical warnings and travels to machinery. No HP, phase, body,
// velocity or music seek is assigned to produce the complete victory below.
function controls(w,s,memory={}){
 const b=s.boss,p=s.player;let goal=900,move=0,jump=false,dash=false,attack=false,reel=0,interactPressed=false;
 if(b.stage==='intro')interactPressed=true;
 if(b.stage==='shell'){
  const lock=b.mechanisms.find(m=>m.kind==='feedLock'&&!m.charged),head=b.pistons.find(m=>['warning','dropping'].includes(m.state));
  goal=lock?.x??835;
  if(head)goal=head.targetX+(head.targetX<900?180:-180);
  // This pilot deliberately takes the machinery route. The separate combat
  // pilot below proves the new recovery route without operating machinery.
  if(b.core.open&&(b.vulnerability.reason==='mechanism'||b.mechanisms.filter(m=>m.kind==='feedLock').every(m=>m.charged))){goal=b.core.x+(p.x<b.core.x?-65:65);attack=true;}
  if(b.pattern==='sweep'&&b.pistons.some(q=>q.state==='sweeping'&&Math.abs(p.x-q.x)<230)&&p.grounded)jump=true;
  if(b.pattern==='vent'&&b.attackState!=='recover'){
   const safe=[250,450,650,850,1050,1250,1450].filter(x=>b.steamJets.every(j=>Math.abs(j.x-x)>j.w/2+60));goal=safe.sort((a,c)=>Math.abs(a-p.x)-Math.abs(c-p.x))[0]??900;
  }
 }
 if(b.stage==='heart'){
  const weight=b.mechanisms.find(m=>m.kind==='counterweight'),relay=b.mechanisms.find(m=>m.kind==='relay');
  goal=weight?.latched?835:1000;
  if(p.y>560&&p.x>740&&p.x<1060){goal=625;memory.climbing=true;}
  if(memory.climbing){
   const lift=b.arena.lifts[0];goal=lift.x;
   if(p.grounded&&p.y>600&&Math.abs(p.x-lift.x)<75&&lift.y>580)jump=true;
   if(p.y<535){goal=800;jump=p.grounded;}
   if(p.x>760&&p.y<510)memory.climbing=false;
  }
  if(!weight.latched&&!memory.climbing&&p.y<550){
   if(!s.rope&&Math.hypot(p.x-weight.x,p.y-weight.y)<395)w.setGrapple(weight.x,weight.y);
   reel=1;
  }
  if(relay.charged&&b.core.open){goal=b.core.x+(p.x<b.core.x?-62:62);attack=true;}
  if(b.pattern==='dive'&&b.attackState==='warning'){
   const line=b.telegraphs.find(q=>q.kind==='dive');if(line&&Math.abs(p.x-line.toX)<130)goal=line.toX+(p.x<900?-165:165);
  }
 }
 if(b.stage==='crown'){
  const plate=b.mechanisms.find(m=>m.kind==='conductor'&&m.required);goal=plate?.x??720;
  if(p.y>450){const lift=b.arena.lifts[p.x<900?0:1];goal=lift.x;if(p.grounded&&p.y<460)goal=900;}
  if(b.core.open){goal=b.core.x+(p.x<b.core.x?-62:62);attack=true;}
  if(b.pattern==='debris'&&b.safeLanes?.length){
   const lane=[...b.safeLanes].sort((a,c)=>Math.abs(a.x-p.x)-Math.abs(c.x-p.x))[0];goal=lane.x;
  }
 }
 if(['heart','crown'].includes(b.stage)&&b.attackState==='active'&&['orbit','dive'].includes(b.pattern)&&Math.abs(p.x-b.x)<140&&Math.abs(p.y-b.y)<160&&s.combat.dash.ready){dash=true;goal=p.x+(p.x<b.x?220:-220);}
 const wave=s.combat.projectiles.find(q=>q.kind==='shockwave'&&q.team==='enemy'&&Math.abs(q.x-p.x)<145&&(q.x-p.x)*q.vx<0);
 if(wave&&p.grounded)jump=true;
 if(b.stage==='finisher'){goal=b.interaction.x;if(b.interaction.inRange)interactPressed=true;}
 if(b.defeated)goal=1700;
 const incoming=s.combat.projectiles.some(q=>q.team==='enemy'&&q.reflectable&&Math.abs(q.x-p.x)<125&&Math.abs(q.y-p.y)<80&&(q.x-p.x)*q.vx<0);
 const shot=s.combat.projectiles.find(q=>q.team==='enemy'&&q.reflectable&&Math.abs(q.x-p.x)<190&&Math.abs(q.y-p.y)<110&&(q.x-p.x)*q.vx<0);
 move=Math.abs(goal-p.x)>12?Math.sign(goal-p.x):.001*Math.sign((shot?.x??b.core.x)-p.x);
 const machineryReady=b.stage==='shell'?b.mechanisms.filter(m=>m.kind==='feedLock').every(m=>m.charged):b.stage==='heart'?b.mechanisms.some(m=>m.kind==='counterweight'&&m.latched):true;
 const parry=incoming&&s.combat.attackCooldown<.03&&machineryReady;
 if(shot&&Math.abs(goal-p.x)<15)move=.001*Math.sign(shot.x-p.x);
 return {move,jump,dashPressed:dash,attack,attackPressed:parry,reel,interactPressed};
}

function play(world,stop,{seconds=120,input=controls,memory={}}={}){
 let state=world.getState(),wasCinematic=false;const events=[];const frames=[];
 for(let n=0;n<seconds*60&&!state.dead&&!state.won&&!stop(state);n++){
  const cinematic=!!state.cinematic;
  if(cinematic)world.skipCinematic();
  state=world.update(1/60,{...(cinematic||wasCinematic?{}:input(world,state,memory)),musicTime:world.time+1/60});
  wasCinematic=cinematic;
  events.push(...state.events);
  if(state.events.some(e=>['bossPhase','bossHatch','bossArena','bossMechanism','bossFinish','bossDefeated'].includes(e.type)))frames.push(state);
 }
 return {state,events,frames,memory};
}
function reach(world,stage){const result=play(world,state=>state.boss.stage===stage);assert.equal(result.state.boss.stage,stage,`did not reach ${stage}: ${result.state.boss.stage}, hp ${result.state.combat.hp}`);return result;}

// Isolated attack fixtures skip earlier puzzle solving; the full route below
// still enters every phase using only normal controls and real mechanisms.
function attackArena(phase=3){
 const world=new PhysicsWorld(Matter,arena());world.interactNear();world.boss._releaseHeart(0);
 if(phase===3){world.boss._raiseArena();world.boss._releaseCrown(0);}
 advance(world,phase===2?2.05:.1);
 world.boss._clearAttacks();world.boss.nextPatternBeat=Infinity;
 return world;
}
function stand(world,x,floor=world.boss.combatFloorY){
 const shape=world.player.parts.find(part=>part!==world.player&&!part.isSensor);
 Matter.Body.translate(world.player,{x:x-world.player.position.x,y:floor-shape.bounds.max.y-.1});
 Matter.Body.setVelocity(world.player,{x:0,y:0});
}
function startPattern(world,pattern){
 const choices=world.boss.phase===2?['barrage','orbit','barrage','dive']:['debris','orbit','storm','dive'];
 world.boss.patternIndex=choices.indexOf(pattern)-1;world.boss._startPattern(Math.max(0,world.boss.beatIndex)+1);
}

test('the authored score still interpolates real onsets and the 286-beat audio loop',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  advance(world,1,{musicTime:0});assert.equal(world.getState().boss.waiting,true);assert.equal(world.getState().boss.stage,'intro');
  close(world.boss.timeAtBeat(5.5),(track.beatTimes[5]+track.beatTimes[6])/2);
  const a=world.boss.clockAt(track.duration-.1),b=world.boss.clockAt(track.duration+.1),c=world.boss.clockAt(track.duration+track.beatTimes[0]+.01);
  assert.ok(b.position>a.position);assert.equal(c.index,286);assert.equal(track.beatTimes.length,286);
  assert.ok(world.boss.pistons.every(p=>p.state==='idle'));
 }finally{world.destroy();}
});

test('a fixture without authored dialogue retains its timed introduction and two warning beats',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  const start=world.player.position.x;
  advance(world,1,{move:1,jump:true,attack:true,dashPressed:true});
  close(world.player.position.x,start,.1);assert.equal(world.inputLocked,true);assert.equal(world.combat.hp,5);
  assert.equal(world.getState().boss.interaction.inRange,true);assert.equal(world.interactNear(),true);
  assert.equal(world.inputLocked,false);assert.equal(world.boss.stage,'shell');assert.ok(world.boss.nextPatternBeat-world.boss.beatIndex>=2);
  assert.equal(world.boss.hp,6);
 }finally{world.destroy();}
});

test('a massive falling piston commits its warning lane and only materially struck feed locks open',()=>{
 const world=new PhysicsWorld(Matter,arena({spawn:{x:620,y:564}}));try{
  world.interactNear();let s=world.getState();
  while(!s.boss.pistons.some(p=>p.state==='warning')&&world.time<5)s=world.update(1/120,{musicTime:world.time+1/120});
  const head=world.boss.pistons.find(p=>p.state==='warning'),target=head.targetX;
  assert.ok(head);assert.equal(head.impactBeat-head.warningBeat,2);
  let moving=false,impact=null;
  while(world.time<6&&!impact&&!world.dead){
   s=world.update(1/120,{move:world.player.position.x<820?1:0,jump:world.boss.musicTime>head.impactTime-.02,musicTime:world.time+1/120});
   if(head.state==='dropping'){moving=true;assert.equal(head.body.isStatic,false);assert.equal(head.body.isSensor,false);assert.ok(head.body.mass>world.player.mass*20);}
   impact=s.events.find(e=>e.type==='bossImpact');
  }
  close(head.targetX,target);assert.ok(moving);assert.ok(impact);assert.ok(impact.contactY>=619.5);
  assert.deepEqual(world.boss.feedLocks.map(lock=>lock.charged),[true,false]);assert.equal(world.boss.core.open,true);assert.equal(world.boss.hp,6);
  assert.equal(s.boss.vulnerability.reason,'mechanism');assert.equal(s.boss.vulnerability.budget,3);
  assert.equal(s.boss.attackState,'recover');assert.equal(s.combat.projectiles.length,0,'breaking a real lock interrupts its shockwaves');
  assert.equal(head.state,'retracting');assert.equal(head.body.isSensor,true);
  close(head.body.bounds.max.y,impact.contactY,.1);
  const contactCenter=head.body.position.y;advance(world,.08);
  assert.ok(head.body.position.y<contactCenter&&head.body.position.y>head.homeY+200,'the interrupted head visibly retracts instead of teleporting to its parked position');
 }finally{world.destroy();}
});

test('material floor impacts remain within 50ms of the score at 30/60/120Hz and across its loop',t=>{
 const errors=[];
 for(const [hz,start] of [[30,0],[60,0],[120,0],[120,178.5]]){
  const world=new PhysicsWorld(Matter,arena({spawn:{x:620,y:564}}));try{
   world.interactNear();let s=world.getState(),goal=620;const impacts=[];
   for(let frame=0;frame<8*hz&&!s.dead;frame++){
    const head=s.boss.pistons.find(p=>p.state==='warning');if(head)goal=head.targetX<900?1050:400;
    const move=Math.abs(goal-s.player.x)>20?Math.sign(goal-s.player.x):0;
    s=world.update(1/hz,{move,musicTime:start+(frame+1)/hz});
    for(const event of s.events.filter(e=>e.type==='bossImpact')){assert.ok(event.contactY>=619.5);const error=Math.abs(event.musicTime-event.targetTime);assert.ok(error<.05);errors.push(error);impacts.push(event);}
   }
   assert.ok(impacts.length);if(start)assert.ok(impacts[0].beatIndex>=284);
  }finally{world.destroy();}
 }
 t.diagnostic(`Maximum physical impact error: ${(Math.max(...errors)*1000).toFixed(2)} ms.`);
});

test('holding melee and E/W cannot damage closed armour before an attack recovery',()=>{
 for(const spawnX of [150,620,900,1180,1650]){
  const world=new PhysicsWorld(Matter,arena({spawn:{x:spawnX,y:564}}));try{
   world.interactNear();
   for(let frame=0;frame<60&&!world.dead;frame++){
    const s=world.getState();world.setGrapple(s.boss.core.x,s.boss.core.y);
    const after=world.update(1/60,{attack:true,attackPressed:frame%24===0,reel:1,dashPressed:frame===0,musicTime:world.time+1/60});
    assert.equal(after.boss.core.open,false);assert.equal(after.rope,null);
   }
   assert.equal(world.boss.shellHp,6);assert.equal(world.boss.phase,1);assert.equal(world.boss.defeated,false);
  }finally{world.destroy();}
 }
});

test('an exposed core is never a damage grapple target, even after both locks were really broken',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  const result=play(world,s=>s.boss.mechanisms.filter(m=>m.kind==='feedLock'&&m.charged).length===2,{input:(w,s,m)=>({...controls(w,s,m),attack:false,attackPressed:false})});
  assert.equal(result.state.boss.hp,6);assert.equal(result.state.boss.core.open,true);
  let sawOpen=false;const events=[];
  for(let frame=0;frame<2*60&&!world.dead;frame++){
   const s=world.getState();sawOpen ||= s.boss.core.open;
   assert.equal(world.setGrapple(s.boss.core.x,s.boss.core.y),false);
   events.push(...world.update(1/60,{move:0,reel:1,musicTime:world.time+1/60}).events);
  }
  assert.ok(sawOpen);assert.equal(world.boss.hp,6);assert.equal(events.some(e=>e.type==='bossHit'),false);
 }finally{world.destroy();}
});

test('shell destruction is protected for at least 2.4s, does not heal, and replaces the real floor',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  const result=reach(world,'hatching'),hp=result.state.combat.hp,start=world.time;
  assert.equal(world.inputLocked,true);assert.equal(world.boss.defeated,false);
  advance(world,2,{move:1,attack:true,dashPressed:true});assert.equal(world.boss.stage,'hatching');assert.equal(world.combat.hp,hp);
  const release=play(world,s=>s.boss.stage==='heart');assert.ok(world.time-start>=2.4);assert.equal(world.combat.hp,hp);
  assert.equal(release.events.some(e=>e.type==='heal'),false);assert.equal(world.bodyById.has('engine-floor'),false);
  assert.equal(release.state.boss.arena.mode,'fractured');assert.equal(release.state.boss.arena.lifts.length,2);
  const material=Matter.Composite.allBodies(world.world);for(const part of world.boss.arenaBlocks)assert.ok(material.includes(part.body));
  assert.ok(world.boss.heartBody);assert.equal(world.boss.heartBody.isStatic,false);assert.equal(world.boss.hp,8);
 }finally{world.destroy();}
});

test('the central deck carries its passenger smoothly during the visible hatching sequence',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  reach(world,'hatching');const hp=world.combat.hp;
  let start=null,previous=world.player.position.y,maxStep=0;
  while(world.boss.stage==='hatching'){
   const frame=world.update(1/120,{move:0,musicTime:world.time+1/120});
   // A killing blow can be airborne. First let the surviving player land on
   // the still-intact floor, then measure the actual passenger transport.
   if(start===null&&frame.player.grounded&&frame.boss.transitionProgress<.38)start=frame.player.y;
   else if(start!==null)maxStep=Math.max(maxStep,Math.abs(world.player.position.y-previous));
   previous=world.player.position.y;
  }
  const state=world.getState(),deck=world.boss.centralDeck;
  assert.notEqual(start,null,'the pilot lands before the floor begins moving');
  close(deck.body.bounds.min.y,520,.1);assert.ok(start-state.player.y>90&&start-state.player.y<112);
  assert.ok(maxStep<3,`passenger movement must stay continuous, largest step ${maxStep}`);
  assert.equal(state.player.grounded,true);assert.equal(world.combat.hp,hp);
  assert.equal(world.boss.arenaBlocks.find(b=>b.role==='lower-floor').body.bounds.min.y,720);
 }finally{world.destroy();}
});

test('the conductor stays suspended through the actual hatch and dialogue without a resume teleport',()=>{
 const world=new PhysicsWorld(Matter,arena({cinematics:LEVELS.find(level=>level.id==='engine').cinematics}));try{
  reach(world,'hatching');let previous=null,maxStep=0,minY=Infinity,maxY=-Infinity;
  for(let frame=0;frame<8*120&&!world.cinematic;frame++){
   world.update(1/120,{musicTime:world.time+1/120});
   const weight=world.boss.counterweight;
   if(!weight)continue;
   const y=weight.body.position.y;
   minY=Math.min(minY,y);maxY=Math.max(maxY,y);
   if(previous!==null)maxStep=Math.max(maxStep,Math.abs(y-previous));
   previous=y;
   assert.equal(weight.latched,false,'the transformation itself cannot complete the player mechanism');
  }
  assert.equal(world.getState().cinematic?.id,'engine-phase-2');
  assert.ok(minY>=315&&maxY<=325,`the visible conductor remains at its suspension: ${minY}..${maxY}`);
  assert.ok(maxStep<1,`no freefall or clamp jump during the hatch: ${maxStep}`);
  const heldY=world.boss.counterweight.body.position.y;
  advance(world,5);
  close(world.boss.counterweight.body.position.y,heldY,.001);
  assert.equal(world.skipCinematic(),true);
  advance(world,.6);
  assert.equal(world.getState().cinematic,null);
  close(world.boss.counterweight.body.position.y,heldY,1);
  assert.equal(world.boss.counterweight.latched,false);
 }finally{world.destroy();}
});

for(const difficulty of ['easy','normal'])test(`${difficulty}: a half-health phase-two retry can pull sideways and latch without extra HP`,()=>{
 // This is the legitimate persisted retry state. No body, HP, timer or
 // mechanism is edited after creation; all travel and pulling use real inputs.
 const world=new PhysicsWorld(Matter,arena({cinematics:LEVELS.find(level=>level.id==='engine').cinematics}),{
  runState:{hp:2.5,maxHp:5,difficulty,bossProgress:{engine:2},seenCinematics:['engine-intro','engine-phase-2']},
 });try{
  let state=world.getState(),memory={},centerAt=null;const hp=state.combat.hp;
  for(let frame=0;frame<10*60&&!state.dead;frame++){
   const input=controls(world,state,memory);
   if(state.player.y<550&&!memory.climbing){
    input.move=Math.abs(state.player.x-900)>8?Math.sign(900-state.player.x):0;
    input.dashPressed=false;input.attack=false;input.attackPressed=false;input.reel=1;
   }
   state=world.update(1/60,{...input,musicTime:world.time+1/60});
   if(state.player.grounded&&Math.abs(state.player.x-900)<15&&state.rope?.length<=90.01){
    centerAt??=world.time;
    if(world.time-centerAt>=.8)break;
   }
  }
  assert.notEqual(centerAt,null,'ordinary movement reaches the deck from the real phase-two retry spawn');
  assert.equal(world.boss.counterweight.latched,false,'the short vertical rope cannot complete this sideways pull');
  assert.ok(world.boss.counterweight.progress<.6);
  assert.equal(state.combat.hp,hp,'the reading position is reachable before taking a hit');
  assert.ok(state.anchors.some(anchor=>anchor.id===world.boss.counterweight.id),'the real movable conductor stays targetable without a tutorial sentence');
  for(let frame=0;frame<2*60&&!state.dead&&!world.boss.counterweight.latched;frame++){
   const weight=state.boss.mechanisms.find(item=>item.kind==='counterweight');
   if(!state.rope)world.setGrapple(weight.x,weight.y);
   state=world.update(1/60,{move:Math.abs(state.player.x-1000)>7?Math.sign(1000-state.player.x):0,reel:1,musicTime:world.time+1/60});
  }
  assert.equal(state.dead,false);
  assert.equal(world.boss.counterweight.latched,true,'moving sideways makes real tension reach the latch');
  close(world.boss.counterweight.body.position.y,400,.1);
  assert.equal(world.boss.hp,8,'the pull operates the circuit, not boss HP');
  assert.equal(world.boss.relay.charged,false);
  assert.equal(state.combat.hp,hp);
  assert.equal(state.cinematic,null,'a seen phase introduction does not repeat on the retry');
 }finally{world.destroy();}
});

test('a tensioned cable moves and latches the conductor but deals no boss HP damage',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  reach(world,'heart');let pulled=false,moving=false,s=world.getState(),memory={};
  for(let frame=0;frame<12*60&&!world.dead&&!world.boss.counterweight.latched;frame++){
   const input=controls(world,s,memory);s=world.update(1/60,{...input,attack:false,attackPressed:false,musicTime:world.time+1/60});
   pulled ||= !!s.rope&&s.rope.tension>.005;moving ||= world.boss.counterweight.body.velocity.y>1;
  }
  assert.ok(pulled);assert.ok(moving);assert.equal(world.boss.counterweight.latched,true);
  close(world.boss.counterweight.body.position.y,400,.1);assert.equal(world.boss.counterweight.body.isStatic,true);
  assert.equal(world.boss.hp,8);assert.equal(world.boss.relay.charged,false);assert.equal(s.rope,null);
 }finally{world.destroy();}
});

test('the relay rejects wrench blows and only a physically reflected cog completes its circuit',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  play(world,s=>s.boss.mechanisms.some(m=>m.kind==='counterweight'&&m.latched));
  assert.equal(world.boss.relay.charged,false);
  // A one-way lift also permits latching during an airborne pull outside the
  // relay deck. Put this isolated target-contact check within actual wrench
  // reach; the complete journey still travels and charges it with normal input.
  stand(world,835);
  // The rising held attack can parry briefly, but the isolated relay shot has
  // not launched yet. Subsequent held swings do not renew the reflection window.
  const blows=advance(world,.65,{attack:true,move:.001,musicTime:undefined});
  assert.equal(world.boss.relay.charged,false);
  assert.ok(blows.some(event=>event.type==='armorHit'&&event.id===world.boss.relay.id),'real wrench contact is rejected by the relay itself');
  const hpBeforeRelay=world.boss.hp;
  const result=play(world,s=>s.boss.mechanisms.some(m=>m.kind==='relay'&&m.charged));
  assert.equal(result.state.boss.mechanisms.find(m=>m.kind==='relay').charged,true);
  assert.ok(result.events.some(e=>e.type==='parry'));assert.ok(result.events.some(e=>e.type==='bossMechanism'&&e.kind==='relay'));
  assert.equal(world.boss.hp,hpBeforeRelay,'charging the relay itself does not remove boss HP');assert.equal(world.boss.core.open,true);
 }finally{world.destroy();}
});

test('ascending brings the survivor onto the physically higher deck without phase healing',()=>{
 const world=new PhysicsWorld(Matter,arena({cinematics:LEVELS.find(level=>level.id==='engine').cinematics}));try{
  const before=reach(world,'ascending'),hp=before.state.combat.hp,x=before.state.player.x,deckTop=world.boss.centralDeck.body.bounds.min.y;
  assert.equal(world.boss.arenaMode,'rooftop');assert.equal(world.inputLocked,true);
  const after=play(world,s=>s.boss.stage==='crown');
  assert.equal(after.state.combat.hp,hp);assert.equal(after.events.some(e=>e.type==='heal'),false);
  close(world.boss.centralDeck.body.bounds.min.y,390,.1);close(deckTop-world.boss.centralDeck.body.bounds.min.y,130,.1);
  // A legal last hit may now be a jumping counterattack. Check the final
  // material sole and unchanged horizontal location, rather than assuming
  // the player started this ascent standing exactly on the old deck.
  const shape=world.player.parts.find(part=>part!==world.player&&!part.isSensor);
  close(shape.bounds.max.y,world.boss.centralDeck.body.bounds.min.y,.2);close(after.state.player.x,x,.1);
  assert.equal(world._standsOn(world.player,world.boss.centralDeck.body),true);
  assert.equal(after.state.player.grounded,true);assert.equal(after.state.boss.hp,6);assert.equal(after.state.boss.mechanisms.filter(m=>m.kind==='conductor').length,2);
 }finally{world.destroy();}
});

test('upper conductors need actual standing contact and alternate, rather than a repeated F input',()=>{
 const world=new PhysicsWorld(Matter,arena({cinematics:LEVELS.find(level=>level.id==='engine').cinematics}));try{
  reach(world,'crown');assert.equal(world.boss.core.open,false);assert.equal(world.interactNear(),false);
  const result=play(world,s=>s.boss.mechanisms.some(m=>m.kind==='conductor'&&m.charged));
  const left=world.boss.conductors[0];assert.equal(left.charged,true);assert.equal(world.boss.conductors[1].charged,false);
  assert.equal(world._standsOn(world.player,left.body),true);assert.equal(world.boss.nextConductor,1);assert.equal(result.state.boss.core.open,true);
  assert.equal(world.interactNear(),false);
 }finally{world.destroy();}
});

test('two prompt crown hits let the player walk to and charge the opposite plate before the old timer ends',()=>{
 const world=new PhysicsWorld(Matter,arena(),{difficulty:'easy',runState:{hp:4,bossProgress:{engine:3}}});try{
  const input=(w,s,m)=>{
   const next=controls(w,s,m);
   if(next.move&&Math.abs(next.move)<1)next.move=s.player.facing===Math.sign(next.move)?0:Math.sign(next.move);
   return next;
  };
  const first=play(world,s=>s.boss.core.open,{input});
  assert.equal(first.state.boss.stage,'crown');assert.equal(world.boss.nextConductor,1);
  const sequence=first.events.filter(e=>e.type==='bossMechanism'&&e.kind==='conductor').map(e=>e.mechanismId.at(-1));
  for(const hpAfterHits of [4,2]){
   const deadline=world.boss.exposureUntil;
   const hits=play(world,s=>s.boss.hp===hpAfterHits,{input});
   assert.equal(hits.events.filter(e=>e.type==='bossHit').length,2);
   assert.equal(world.boss.core.open,false);assert.equal(world.boss.damageThisPattern,2);
   assert.ok(world.boss.musicTime<deadline-2,'both hits must be taken promptly, leaving a real unused timer');
   const required=world.boss.nextConductor,serial=world.boss.exposureSerial;
   let contactAt=null;
   const crossed=play(world,()=>world.boss.exposureSerial>serial,{input:(w,s,m)=>{
    const plate=s.boss.mechanisms.find(item=>item.kind==='conductor'&&item.required);
    if(plate?.progress>0&&contactAt===null)contactAt=w.time;
    return input(w,s,m);
   }});
   const charges=crossed.events.filter(e=>e.type==='bossMechanism'&&e.kind==='conductor');
   assert.equal(charges.length,1);sequence.push(charges[0].mechanismId.at(-1));
   assert.equal(charges[0].mechanismId,world.boss.conductors[required].id);
   assert.equal(world._standsOn(world.player,world.boss.conductors[required].body),true);
   assert.ok(contactAt!==null&&world.time-contactAt>=.27,'the next plate still needs approximately 0.3 seconds of real contact');
   assert.ok(world.boss.musicTime<deadline,'charging must not wait for the spent opening to time out');
   assert.equal(world.boss.hp,hpAfterHits,'operating a plate must not deal automatic damage');
   assert.equal(world.boss.core.open,true);assert.equal(world.boss.damageThisPattern,0);
   assert.equal(crossed.events.some(e=>['heal','repair'].includes(e.type)),false);
  }
  assert.deepEqual(sequence,['1','2','1']);assert.equal(world.boss.hp,2);assert.equal(world.won,false);
 }finally{world.destroy();}
});

test('shell and heart keep their three-damage exposure cap and original deadlines',()=>{
 for(const phase of [1,2]){
  const world=phase===1?new PhysicsWorld(Matter,arena()):attackArena(2);try{
   const boss=world.boss;
   if(phase===1){world.interactNear();for(const lock of boss.feedLocks)lock.charged=true;}
   else {boss.counterweight.latched=true;boss.counterweight.active=false;boss.relay.charged=true;}
   boss._clearAttacks();boss.nextPatternBeat=Infinity;boss._expose(6);
   const deadline=boss.exposureUntil,hp=boss.hp;
   for(let hit=0;hit<3;hit++){
    if(hit)advance(world,.45);
    assert.equal(boss._receiveHit(1,{kind:'melee'}),true);
   }
   assert.equal(boss.hp,hp-3);assert.equal(boss.damageThisPattern,3);assert.equal(boss.core.open,false);
   assert.equal(boss.exposureUntil,deadline);
   advance(world,.5);
   assert.ok(boss.musicTime<deadline);assert.equal(boss._receiveHit(1,{kind:'melee'}),false);
   assert.equal(boss.hp,hp-3);assert.equal(boss.exposureUntil,deadline);
  }finally{world.destroy();}
 }
});

test('HP zero still requires the reachable breaker, its full destruction sequence, and an exit',()=>{
 const world=new PhysicsWorld(Matter,arena({cinematics:LEVELS.find(level=>level.id==='engine').cinematics}));try{
  const result=reach(world,'finisher'),hp=result.state.combat.hp;
  assert.equal(world.boss.hp,0);assert.equal(world.boss.defeated,false);assert.equal(world.won,false);assert.equal(world.boss.inputLocked,false);
  if(!result.state.boss.interaction.inRange)assert.equal(world.interactNear(),false);
  play(world,s=>s.boss.stage==='destroying'||s.boss.interaction?.inRange,{input:(w,s)=>({move:Math.sign(900-s.player.x)})});
  if(world.boss.stage==='finisher')assert.equal(world.interactNear(),true);assert.equal(world.boss.stage,'destroying');assert.equal(world.boss.inputLocked,true);
  advance(world,2,{move:1,attack:true});assert.equal(world.boss.defeated,false);assert.equal(world.combat.hp,hp);
  const finished=play(world,s=>s.boss.defeated);assert.equal(finished.state.boss.stage,'defeated');assert.equal(world.bodyById.has('engine-floor'),true);
  assert.equal(world.combat.hp,hp);const exit=play(world,s=>s.won);assert.equal(exit.state.won,true);
 }finally{world.destroy();}
});

test('normal inputs and public scene skips finish all three arenas from main-route HP4 without supplies',t=>{
 const world=new PhysicsWorld(Matter,arena({cinematics:LEVELS.find(level=>level.id==='engine').cinematics}),{runState:{hp:4,inventory:{repairKits:0,capacitors:0}}});try{
  const result=play(world,s=>s.won),events=result.events;
  assert.equal(result.state.won,true);assert.equal(result.state.dead,false);assert.ok(result.state.combat.hp>0);
  assert.deepEqual([...new Set(events.filter(e=>e.type==='bossPhase').map(e=>e.phase))],[1,2,3]);
  assert.deepEqual(events.filter(e=>e.type==='cinematicEnd').map(e=>e.id),['engine-intro','engine-phase-2','engine-phase-3']);
  const locks=events.filter(e=>e.type==='bossMechanism'&&e.kind==='feedLock');assert.equal(locks.length,2);
  assert.ok(events.some(e=>e.type==='bossMechanism'&&e.kind==='counterweight'));
  assert.ok(events.some(e=>e.type==='bossMechanism'&&e.kind==='relay'));
  const grounds=events.filter(e=>e.type==='bossMechanism'&&e.kind==='conductor');assert.deepEqual(grounds.map(e=>e.mechanismId.at(-1)),['1','2','1']);
  assert.ok(events.some(e=>e.type==='parry'));assert.ok(events.some(e=>e.type==='bossHit'&&e.method==='melee'));
  assert.equal(events.some(e=>e.type==='bossHit'&&e.method==='grapple'),false);assert.equal(events.some(e=>e.type==='heal'),false);assert.equal(events.some(e=>e.type==='repair'),false);
  assert.ok(events.some(e=>e.type==='bossAttack'&&e.phase===3&&e.pattern==='debris'));
  // Promptly reaching the next conductor may cancel this committed warning
  // before impact. The dedicated debris cases below still exercise live falls.
  assert.ok(events.some(e=>e.type==='bossDebris'&&e.action==='warning'));
  const hitTime=events.filter(e=>e.type==='bossHit').at(-1).time,finishTime=events.find(e=>e.type==='bossFinish'&&e.action==='triggered').time,defeatTime=events.find(e=>e.type==='bossDefeated').time;
  assert.ok(finishTime>hitTime);assert.ok(defeatTime-finishTime>=3.2);
  assert.ok(result.frames.some(s=>s.boss.arena.mode==='fractured'));assert.ok(result.frames.some(s=>s.boss.arena.mode==='rooftop'));
  const sequences=events.map(e=>e.seq);assert.ok(sequences.every((v,i)=>!i||v>sequences[i-1]));
  t.diagnostic(`Input-only three-arena victory from HP4, no supplies: ${world.time.toFixed(2)}s; HP ${result.state.combat.hp}/5; ${new Set(events.filter(e=>e.type==='bossAttack').map(e=>e.pattern)).size} distinct attacks.`);
 }finally{world.destroy();}
});

test('grounding cancels live storm shots and queued attacks for the whole real punish window',()=>{
 const world=attackArena();try{
  stand(world,900);startPattern(world,'storm');
  let state=world.getState();
  while(!state.combat.projectiles.length&&world.time<5)state=world.update(1/120,{musicTime:world.time+1/120});
  assert.ok(state.combat.projectiles.length>0);assert.ok(world.boss.burstBeats.some(beat=>beat>world.boss.beatIndex));
  stand(world,720);let grounded=false;
  for(let n=0;n<80&&!grounded;n++)grounded=world.update(1/120,{musicTime:world.time+1/120}).events.some(e=>e.type==='bossMechanism'&&e.action==='grounded');
  assert.ok(grounded);assert.equal(world.boss.core.open,true);assert.equal(world.boss.attackState,'recover');
  assert.equal(world.combat.projectiles.length,0);assert.equal(world.boss.burstBeats.length,0);
  assert.equal(world.boss.heartMotion,null);assert.equal(world.boss.getState().contactDanger,false);
  const hp=world.combat.hp,deadline=world.boss.exposureUntil;const events=[];
  while(world.time+1/120<deadline){
   const s=world.update(1/120,{musicTime:world.time+1/120});events.push(...s.events);
   assert.equal(s.boss.attackState,'recover');assert.equal(s.boss.contactDanger,false);assert.equal(s.combat.projectiles.length,0);
  }
  assert.equal(world.combat.hp,hp);assert.equal(events.some(e=>['bossVolley','bossAttack'].includes(e.type)),false);
  assert.ok(Math.abs(world.boss.heartBody.bounds.max.y-world.boss.combatFloorY)<2);
  assert.ok(Math.abs(world.boss.x-810)<2);
 }finally{world.destroy();}
});

test('two committed passes return to a real low landing with a harmless melee opening',()=>{
 const world=attackArena(2);try{
  world.boss.counterweight.latched=true;world.boss.counterweight.active=false;world.boss.relay.charged=true;
  stand(world,900);startPattern(world,'orbit');const committed=world.boss.pendingOrbit.return.x;
  const events=[],phases=new Set();let state=world.getState(),warningReturn=null;
  for(let n=0;n<8*120&&!state.boss.landing?.active;n++){
   phases.add(state.boss.attackSequence?.phase);
   const phase=state.boss.attackSequence?.phase;
   const move=phase==='windup'?-1:phase==='turn'?1:0;
   state=world.update(1/120,{move,musicTime:world.time+1/120});events.push(...state.events);
   if(state.boss.attackSequence?.phase==='turn')warningReturn=state.boss.telegraphs.find(line=>line.kind==='orbit');
   assert.equal(world.boss.pendingOrbit.return.x,committed);
  }
  assert.ok(phases.has('windup')&&phases.has('rush')&&phases.has('turn')&&phases.has('return'));
  assert.ok(warningReturn);assert.equal(warningReturn.endBeat-warningReturn.startBeat,1);assert.equal(warningReturn.toX,committed);
  assert.equal(state.boss.attackSequence.phase,'landed');assert.equal(state.boss.attackState,'recover');assert.equal(state.boss.contactDanger,false);
  assert.equal(state.boss.core.open,true);assert.equal(state.boss.landing.floorY,520);
  advance(world,.25);assert.ok(Math.abs(world.boss.heartBody.bounds.max.y-520)<12);
  stand(world,committed-62);const before=world.boss.hp;
  const strikes=advance(world,.65,{attack:true,move:.001});
  assert.ok(strikes.some(e=>e.type==='bossHit'&&e.method==='melee'));assert.ok(world.boss.hp<before);
  assert.deepEqual(events.filter(e=>e.type==='bossMotion'&&['rush','turn','return'].includes(e.action)).map(e=>e.action),['rush','turn','return']);
 }finally{world.destroy();}
});

test('falling debris commits fixed safe lanes and physical impacts stay on beat at 30/60/120Hz',t=>{
 const errors=[];
 for(const hz of [30,60,120])for(const massive of [false,true]){
  const world=attackArena();try{
   if(massive)world.boss.hp=world.boss.crownHp=2;
   stand(world,massive?1140:1044);startPattern(world,'debris');
   const initial=world.getState().boss,targets=initial.debris.map(item=>item.targetX),hp=world.combat.hp;
   assert.equal(initial.debris.length,massive?1:3);assert.ok(initial.safeLanes.every(lane=>lane.w>=160));
   const events=[];let sawFalling=false;
   for(let n=0;n<3*hz;n++){
    const s=world.update(1/hz,{musicTime:world.time+1/hz});events.push(...s.events);
    for(const item of world.boss.debris){
     assert.ok(targets.includes(item.targetX));assert.equal(item.body.position.x,item.targetX);
     if(item.state==='falling'){
      sawFalling=true;assert.equal(item.body.isStatic,false);assert.equal(item.body.isSensor,false);
      assert.ok(Matter.Composite.allBodies(world.world).includes(item.body));
     }
    }
   }
   assert.ok(sawFalling);assert.equal(world.combat.hp,hp);
   const impacts=events.filter(e=>e.type==='bossDebris'&&e.action==='impact');assert.equal(impacts.length,targets.length);
   assert.equal(events.filter(e=>e.type==='bossDebris'&&e.action==='drop').length,targets.length);
   for(const event of impacts){assert.equal(event.playerContact,false);assert.ok(event.y>=389.5);const error=Math.abs(event.musicTime-event.targetTime);errors.push(error);assert.ok(error<.05);}
   assert.equal(Matter.Composite.allBodies(world.world).filter(body=>body.plugin.brassbound?.kind==='bossDebris').length,0);
  }finally{world.destroy();}
 }
 t.diagnostic(`Maximum physical debris impact error: ${(Math.max(...errors)*1000).toFixed(2)} ms.`);
});

test('debris hurts on actual falling contact and is cancelled by grounding, seek, and phase cleanup',()=>{
 const world=attackArena();try{
  stand(world,900);startPattern(world,'debris');const hp=world.combat.hp;
  const events=advance(world,2.4,{musicTime:undefined});
  assert.equal(world.combat.hp,hp-1);assert.ok(events.some(e=>e.type==='bossDebris'&&e.action==='impact'&&e.playerContact));
  startPattern(world,'debris');stand(world,720);const ground=advance(world,.4);
  assert.ok(ground.some(e=>e.type==='bossMechanism'&&e.action==='grounded'));assert.equal(world.boss.debris.length,0);assert.equal(world.boss.safeLanes.length,0);
  startPattern(world,'debris');world.update(1/120,{musicTime:world.boss.musicTime+4});
  assert.equal(world.boss.debris.length,0);assert.equal(world.boss.safeLanes.length,0);
  startPattern(world,'debris');world.boss._finishReady();
  assert.equal(world.boss.debris.length,0);assert.equal(world.boss.getState().attackSequence,null);
  assert.equal(Matter.Composite.allBodies(world.world).filter(body=>body.plugin.brassbound?.kind==='bossDebris').length,0);
 }finally{world.destroy();}
});

test('a physically parried cog can still damage an exposed heart but a cable cannot',()=>{
 const world=attackArena(2);try{
  const boss=world.boss;boss.counterweight.latched=true;boss.relay.charged=true;
  Matter.Body.setPosition(boss.heartBody,{x:1000,y:410});Matter.Body.setVelocity(boss.heartBody,{x:0,y:0});
  boss.heartTarget={x:1000,y:410};boss._expose(6);boss._interruptForPunish();stand(world,825);
  assert.equal(world.setGrapple(1000,410),false);
  world.combat.spawnProjectile({ownerId:boss.core.id,x:940,y:483,vx:-320,vy:0,reflectable:true,reflectedDamage:2,ttl:3});
  const hp=boss.hp,events=advance(world,1,{move:.001,attackPressed:true});
  assert.ok(events.some(e=>e.type==='parry'));assert.ok(events.some(e=>e.type==='bossHit'&&e.method==='reflected'));assert.ok(boss.hp<hp);
 }finally{world.destroy();}
});

test('overload tells one charged state then distinct discharge pulses and one final collapse',()=>{
 const world=attackArena();try{
  const boss=world.boss;boss.hp=boss.crownHp=3;boss.exposureUntil=100;boss.core.open=true;
  assert.equal(boss._receiveHit(1,{kind:'melee'}),true);assert.equal(boss.getState().overload.active,true);
  assert.equal(world.getState().events.filter(e=>e.type==='bossOverload'&&e.action==='charged').length,1);
  boss._finishReady();stand(world,900);assert.equal(boss.getState().overload.stage,'ready');assert.equal(world.interactNear(),true);
  assert.equal(boss.getState().overload.stage,'discharge');
  const events=advance(world,4);
  assert.deepEqual(events.filter(e=>e.type==='bossOverload'&&e.action==='pulse').map(e=>e.index),[1,2,3]);
  assert.equal(events.filter(e=>e.type==='bossOverload'&&e.action==='collapse').length,1);assert.equal(boss.getState().overload.stage,'collapse');
  assert.equal(world.boss.defeated,true);
 }finally{world.destroy();}
});

test('reset clears charged mechanisms and restores the authored opening geometry',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  reach(world,'heart');assert.equal(world.bodyById.has('engine-floor'),false);
  world.reset();const s=world.getState();assert.equal(s.boss.stage,'intro');assert.equal(s.boss.phase,1);assert.equal(s.boss.hp,6);
  assert.equal(s.boss.mechanisms.filter(m=>m.kind==='feedLock'&&m.charged).length,0);assert.equal(s.boss.arena.mode,'hall');assert.equal(s.boss.arena.blocks.length,0);
  assert.equal(world.bodyById.has('engine-floor'),true);assert.equal(s.rope,null);
  assert.equal(Matter.Composite.allBodies(world.world).filter(body=>body.plugin.brassbound?.kind==='bossArena').length,0);
 }finally{world.destroy();}
});
