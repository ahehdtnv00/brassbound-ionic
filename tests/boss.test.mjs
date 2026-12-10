import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Matter from 'matter-js';
import {PhysicsWorld} from '../game-physics.js';
import {LEVELS} from '../levels.js';

const track=JSON.parse(readFileSync(new URL('../music/boss-beats.json',import.meta.url),'utf8'));
const arena=(extra={})=>{const level=LEVELS.find(level=>level.id==='engine');return {...level,...extra,boss:{...level.boss,...track,musicDuration:track.duration,crownMaxHp:6,...extra.boss}};};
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
  if(b.core.open){goal=b.core.x+(p.x<b.core.x?-65:65);attack=true;}
  if(b.pattern==='sweep'&&b.pistons.some(q=>q.state==='sweeping'&&Math.abs(p.x-q.x)<230)&&p.grounded)jump=true;
  if(b.pattern==='vent'&&b.attackState!=='recover'){
   const safe=[250,450,650,850,1050,1250,1450].filter(x=>b.steamJets.every(j=>Math.abs(j.x-x)>j.w/2+60));goal=safe.sort((a,c)=>Math.abs(a-p.x)-Math.abs(c-p.x))[0]??900;
  }
 }
 if(b.stage==='heart'){
  const weight=b.mechanisms.find(m=>m.kind==='counterweight'),relay=b.mechanisms.find(m=>m.kind==='relay');
  goal=weight?.latched?835:900;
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
 }
 if(['heart','crown'].includes(b.stage)&&b.attackState==='active'&&['orbit','dive'].includes(b.pattern)&&Math.abs(p.x-b.x)<140&&Math.abs(p.y-b.y)<160&&s.combat.dash.ready){dash=true;goal=p.x+(p.x<b.x?220:-220);}
 const wave=s.combat.projectiles.find(q=>q.kind==='shockwave'&&q.team==='enemy'&&Math.abs(q.x-p.x)<145&&(q.x-p.x)*q.vx<0);
 if(wave&&p.grounded)jump=true;
 if(b.stage==='finisher'){goal=b.interaction.x;if(b.interaction.inRange)interactPressed=true;}
 if(b.defeated)goal=1700;
 const incoming=s.combat.projectiles.some(q=>q.team==='enemy'&&q.reflectable&&Math.abs(q.x-p.x)<125&&Math.abs(q.y-p.y)<80&&(q.x-p.x)*q.vx<0);
 const shot=s.combat.projectiles.find(q=>q.team==='enemy'&&q.reflectable&&Math.abs(q.x-p.x)<190&&Math.abs(q.y-p.y)<110&&(q.x-p.x)*q.vx<0);
 move=Math.abs(goal-p.x)>12?Math.sign(goal-p.x):.001*Math.sign((shot?.x??b.core.x)-p.x);
 const parry=incoming&&s.combat.attackCooldown<.03;
 if(shot&&Math.abs(goal-p.x)<15)move=.001*Math.sign(shot.x-p.x);
 return {move,jump,dashPressed:dash,attack,attackPressed:parry,reel,interactPressed};
}

function play(world,stop,{seconds=120,input=controls,memory={}}={}){
 let state=world.getState();const events=[];const frames=[];
 for(let n=0;n<seconds*60&&!state.dead&&!state.won&&!stop(state);n++){
  state=world.update(1/60,{...input(world,state,memory),musicTime:world.time+1/60});
  events.push(...state.events);
  if(state.events.some(e=>['bossPhase','bossHatch','bossArena','bossMechanism','bossFinish','bossDefeated'].includes(e.type)))frames.push(state);
 }
 return {state,events,frames,memory};
}
function reach(world,stage){const result=play(world,state=>state.boss.stage===stage);assert.equal(result.state.boss.stage,stage,`did not reach ${stage}: ${result.state.boss.stage}, hp ${result.state.combat.hp}`);return result;}

test('the authored score still interpolates real onsets and the 286-beat audio loop',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  advance(world,1,{musicTime:0});assert.equal(world.getState().boss.waiting,true);assert.equal(world.getState().boss.stage,'intro');
  close(world.boss.timeAtBeat(5.5),(track.beatTimes[5]+track.beatTimes[6])/2);
  const a=world.boss.clockAt(track.duration-.1),b=world.boss.clockAt(track.duration+.1),c=world.boss.clockAt(track.duration+track.beatTimes[0]+.01);
  assert.ok(b.position>a.position);assert.equal(c.index,286);assert.equal(track.beatTimes.length,286);
  assert.ok(world.boss.pistons.every(p=>p.state==='idle'));
 }finally{world.destroy();}
});

test('the introduction protects and locks inputs, offers a real skip, and leaves two warning beats',()=>{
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
  assert.deepEqual(world.boss.feedLocks.map(lock=>lock.charged),[true,false]);assert.equal(world.boss.core.open,false);assert.equal(world.boss.hp,6);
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

test('melee, reflected cogs and E/W cannot bypass the two intact hydraulic feed locks',()=>{
 for(const spawnX of [150,620,900,1180,1650]){
  const world=new PhysicsWorld(Matter,arena({spawn:{x:spawnX,y:564}}));try{
   world.interactNear();
   for(let frame=0;frame<35*60&&!world.dead;frame++){
    const s=world.getState();world.setGrapple(s.boss.core.x,s.boss.core.y);
    world.update(1/60,{attack:true,attackPressed:frame%24===0,reel:1,dashPressed:frame===0,musicTime:world.time+1/60});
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

test('the new central deck carries a real passenger upward instead of teleporting the player',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  reach(world,'heart');const start=world.player.position.y,hp=world.combat.hp;
  advance(world,2.05,{move:0,musicTime:undefined});
  const state=world.getState(),deck=world.boss.centralDeck;
  close(deck.body.bounds.min.y,520,.1);assert.ok(start-state.player.y>90&&start-state.player.y<112);
  assert.equal(state.player.grounded,true);assert.equal(world.combat.hp,hp);
  assert.equal(world.boss.arenaBlocks.find(b=>b.role==='lower-floor').body.bounds.min.y,720);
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
  // The rising held attack can parry briefly, but the isolated relay shot has
  // not launched yet. Subsequent held swings do not renew the reflection window.
  const blows=advance(world,.65,{attack:true,move:-.001,musicTime:undefined});
  assert.equal(world.boss.relay.charged,false);assert.equal(world.boss.hp,8);
  const result=play(world,s=>s.boss.mechanisms.some(m=>m.kind==='relay'&&m.charged));
  assert.equal(result.state.boss.mechanisms.find(m=>m.kind==='relay').charged,true);
  assert.ok(result.events.some(e=>e.type==='parry'));assert.ok(result.events.some(e=>e.type==='bossMechanism'&&e.kind==='relay'));
  assert.equal(world.boss.hp,8);assert.equal(world.boss.core.open,true);
 }finally{world.destroy();}
});

test('ascending carries the survivor onto a physically higher arena without phase healing',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  const before=reach(world,'ascending'),hp=before.state.combat.hp,y=before.state.player.y;
  assert.equal(world.boss.arenaMode,'rooftop');assert.equal(world.inputLocked,true);
  const after=play(world,s=>s.boss.stage==='crown');
  assert.equal(after.state.combat.hp,hp);assert.equal(after.events.some(e=>e.type==='heal'),false);
  close(world.boss.centralDeck.body.bounds.min.y,390,.1);assert.ok(y-after.state.player.y>120&&y-after.state.player.y<140);
  assert.equal(after.state.player.grounded,true);assert.equal(after.state.boss.hp,6);assert.equal(after.state.boss.mechanisms.filter(m=>m.kind==='conductor').length,2);
 }finally{world.destroy();}
});

test('upper conductors need actual standing contact and alternate, rather than a repeated F input',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  reach(world,'crown');assert.equal(world.boss.core.open,false);assert.equal(world.interactNear(),false);
  const result=play(world,s=>s.boss.mechanisms.some(m=>m.kind==='conductor'&&m.charged));
  const left=world.boss.conductors[0];assert.equal(left.charged,true);assert.equal(world.boss.conductors[1].charged,false);
  assert.equal(world._standsOn(world.player,left.body),true);assert.equal(world.boss.nextConductor,1);assert.equal(result.state.boss.core.open,true);
  assert.equal(world.interactNear(),false);
 }finally{world.destroy();}
});

test('HP zero still requires the reachable breaker, its full destruction sequence, and an exit',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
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

test('normal inputs finish all three arenas from the unhealed main-route HP4 without supplies',t=>{
 const world=new PhysicsWorld(Matter,arena(),{runState:{hp:4,inventory:{repairKits:0,capacitors:0}}});try{
  const result=play(world,s=>s.won),events=result.events;
  assert.equal(result.state.won,true);assert.equal(result.state.dead,false);assert.ok(result.state.combat.hp>0);
  assert.deepEqual([...new Set(events.filter(e=>e.type==='bossPhase').map(e=>e.phase))],[1,2,3]);
  const locks=events.filter(e=>e.type==='bossMechanism'&&e.kind==='feedLock');assert.equal(locks.length,2);
  assert.ok(events.some(e=>e.type==='bossMechanism'&&e.kind==='counterweight'));
  assert.ok(events.some(e=>e.type==='bossMechanism'&&e.kind==='relay'));
  const grounds=events.filter(e=>e.type==='bossMechanism'&&e.kind==='conductor');assert.deepEqual(grounds.map(e=>e.mechanismId.at(-1)),['1','2','1']);
  assert.ok(events.some(e=>e.type==='bossHit'&&e.method==='reflected'));assert.ok(events.some(e=>e.type==='bossHit'&&e.method==='melee'));
  assert.equal(events.some(e=>e.type==='bossHit'&&e.method==='grapple'),false);assert.equal(events.some(e=>e.type==='heal'),false);assert.equal(events.some(e=>e.type==='repair'),false);
  assert.ok(events.some(e=>e.type==='bossAttack'&&e.phase===3&&e.pattern==='storm'));
  const hitTime=events.filter(e=>e.type==='bossHit').at(-1).time,finishTime=events.find(e=>e.type==='bossFinish'&&e.action==='triggered').time,defeatTime=events.find(e=>e.type==='bossDefeated').time;
  assert.ok(finishTime>hitTime);assert.ok(defeatTime-finishTime>=3.2);
  assert.ok(result.frames.some(s=>s.boss.arena.mode==='fractured'));assert.ok(result.frames.some(s=>s.boss.arena.mode==='rooftop'));
  const sequences=events.map(e=>e.seq);assert.ok(sequences.every((v,i)=>!i||v>sequences[i-1]));
  t.diagnostic(`Input-only three-arena victory from HP4, no supplies: ${world.time.toFixed(2)}s; HP ${result.state.combat.hp}/5; ${new Set(events.filter(e=>e.type==='bossAttack').map(e=>e.pattern)).size} distinct attacks.`);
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
