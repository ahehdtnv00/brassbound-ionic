import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Matter from 'matter-js';
import {PhysicsWorld} from '../game-physics.js';
import {LEVELS} from '../levels.js';

const track=JSON.parse(readFileSync(new URL('../music/boss-beats.json',import.meta.url),'utf8'));
const arena=(extra={})=>{const l=LEVELS.find(level=>level.id==='engine');return {...l,...extra,boss:{...l.boss,...track,musicDuration:track.duration,...extra.boss}};};
const close=(a,b,tolerance=.001)=>assert.ok(Math.abs(a-b)<tolerance,`${a} versus ${b}`);
function advance(world,seconds,input={},hz=120){const events=[];for(let n=0;n<Math.round(seconds*hz)&&!world.dead;n++)events.push(...world.update(1/hz,typeof input==='function'?input(n/hz):input).events);return events;}

// Public inputs only. The pilot reads committed warnings, jumps actual ground
// waves, times a fresh wrench press for incoming cogs and changes position when
// the inner machine moves. It never assigns HP, bodies, velocity or phase.
function controls(world,s,{observeUntil=0}={}){
 const b=s.boss,p=s.player;
 let goal=b.core.x-45,move=0,jump=false,dash=false,attack=world.time>=observeUntil;
 if(b.defeated)goal=1700;
 if(b.stage==='hatching')goal=900;
 if(b.pattern==='slam'&&b.attackState!=='recover'){
  const q=b.pistons.find(q=>['warning','dropping'].includes(q.state));
  if(q)goal=q.targetX+(q.targetX<900?185:-185);
 }
 const sweep=b.pistons.find(q=>q.state==='sweeping');
 if(sweep&&Math.abs(p.x-sweep.x)<260&&p.grounded)jump=true;
 const wave=s.combat.projectiles.find(q=>q.kind==='shockwave'&&q.team==='enemy'&&Math.abs(q.x-p.x)<145&&((q.vx>0&&q.x<p.x)||(q.vx<0&&q.x>p.x)));
 if(wave&&p.grounded)jump=true;
 if(b.pattern==='dive'&&b.attackState==='warning'){
  const line=b.telegraphs.find(q=>q.kind==='dive');if(line)goal=line.toX+(line.toX<900?200:-200);
 }
 if(b.stage==='heart'&&b.attackState==='active'&&['orbit','dive'].includes(b.pattern)&&Math.abs(p.x-b.x)<(b.pattern==='orbit'?130:190)&&s.combat.dash.ready){dash=true;goal=p.x+(b.pattern==='orbit'?(p.x<b.x?240:-240):(p.x<b.x?-240:240));}
 move=Math.abs(goal-p.x)>18?Math.sign(goal-p.x):0;
 if(b.pattern==='volley'&&world.time<observeUntil){goal=1400;move=Math.abs(goal-p.x)>12?Math.sign(goal-p.x):0;}
 if(b.pattern==='vent'&&b.attackState!=='recover'){
  const safe=[200,400,600,800,1000,1200,1400,1600].filter(x=>b.steamJets.every(j=>Math.abs(j.x-x)>j.w/2+55));
  goal=safe.sort((a,c)=>Math.abs(a-p.x)-Math.abs(c-p.x))[0]??900;move=Math.abs(goal-p.x)>12?Math.sign(goal-p.x):0;
 }
 if(b.core.open)move=Math.abs(b.core.x-p.x)>42?Math.sign(b.core.x-p.x):0;
 const incoming=s.combat.projectiles.some(q=>q.team==='enemy'&&q.reflectable&&Math.abs(q.x-p.x)<130&&Math.abs(q.y-p.y)<70&&(q.x-p.x)*q.vx<0);
 const parry=attack&&incoming&&s.combat.attackCooldown<.06&&Math.round(world.time*60)%2===0;
 return {move,jump,dashPressed:dash,attack,attackPressed:parry};
}
function runUntil(world,stop,{seconds=120,observeUntil=0}={}){
 let s=world.getState();const events=[];
 for(let n=0;n<seconds*60&&!s.dead&&!s.won&&!stop(s);n++){
  s=world.update(1/60,{...controls(world,s,{observeUntil}),musicTime:world.time+1/60});events.push(...s.events);
 }
 return {state:s,events};
}

test('music waits for metadata, interpolates sub-beats, and stays continuous across the non-16-beat loop',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  advance(world,1,{musicTime:0});assert.equal(world.getState().boss.waiting,true);
  assert.ok(world.boss.pistons.every(p=>p.state==='idle'));
  close(world.boss.timeAtBeat(5.5),(track.beatTimes[5]+track.beatTimes[6])/2);
  const a=world.boss.clockAt(track.duration-.1),b=world.boss.clockAt(track.duration+.1),c=world.boss.clockAt(track.duration+track.beatTimes[0]+.01);
  assert.ok(b.position>a.position);assert.equal(c.index,track.beatTimes.length);
  assert.ok(world.boss.timeAtBeat(world.boss.firstWarningBeat)>=3);
 }finally{world.destroy();}
});

test('first attack grants entry time, locks its lane for two beats, and uses a genuinely falling massive head',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  let s=world.getState();const events=[];
  for(let f=0;f<4*120&&!s.boss.pistons.some(p=>p.state==='warning');f++){s=world.update(1/120,{musicTime:(f+1)/120});events.push(...s.events);}
  assert.ok(world.time>=3);
  const head=world.boss.pistons.find(p=>p.state==='warning'),target=head.targetX;
  assert.ok(head);assert.equal(head.warningBeats,2);assert.equal(head.impactBeat-head.warningBeat,2);
  assert.equal(events.filter(e=>e.type==='bossWarning').length,1);
  while(world.boss.musicTime<head.dropAt+.06)world.update(1/120,{move:1,musicTime:world.time+1/120});
  close(head.targetX,target);assert.equal(head.state,'dropping');assert.equal(head.body.isStatic,false);
  assert.ok(head.body.mass>world.player.mass*20);assert.ok(world.player.position.x>target+130);
  assert.equal(world.combat.hp,5);
 }finally{world.destroy();}
});

test('floor impacts still match the actual score at 30/60/120Hz and across the audio loop',t=>{
 const errors=[];
 for(const [hz,start] of [[30,0],[60,0],[120,0],[120,178.5]]){
  const world=new PhysicsWorld(Matter,arena());try{
   let s=world.getState(),goal=150;const impacts=[];
   for(let frame=0;frame<8*hz&&!s.dead;frame++){
    const head=s.boss.pistons.find(p=>p.state==='warning');if(head)goal=head.targetX<700?1100:200;
    const move=Math.abs(goal-s.player.x)>20?Math.sign(goal-s.player.x):0;
    s=world.update(1/hz,{move,musicTime:start+(frame+1)/hz});
    for(const event of s.events.filter(e=>e.type==='bossImpact')){
     assert.ok(event.contactY>=619.5,'the impact records material contact before a low-FPS frame can include its rebound');
     const error=Math.abs(event.musicTime-event.targetTime);assert.ok(error<.05);errors.push(error);impacts.push(event);
    }
   }
   assert.ok(impacts.length);if(start)assert.ok(impacts[0].beatIndex>=track.beatTimes.length);
  }finally{world.destroy();}
 }
 t.diagnostic(`Maximum observed material-impact error: ${(Math.max(...errors)*1000).toFixed(2)} ms.`);
});

test('the old timed-core shortcut and a music seek cannot bypass the two forms',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  advance(world,.5);const s=world.update(1/60,{musicTime:9.2});
  assert.equal(s.boss.core.open,false);assert.equal(s.boss.stage,'shell');assert.equal(s.boss.hp,6);
  assert.equal(world.setGrapple(s.boss.core.x,s.boss.core.y),false);
  assert.equal(s.events.some(e=>e.type==='bossImpact'),false);
  assert.equal(s.boss.pistons.every(p=>p.state==='idle'),true);
 }finally{world.destroy();}
});

test('a genuine tensioned cable can counterattack an exposed shell without a melee hit',()=>{
 const world=new PhysicsWorld(Matter,arena({spawn:{x:600,y:564}}));try{
  let s=world.getState();const hits=[];let reachedTension=false;
  assert.equal(world.setGrapple(s.boss.core.x,s.boss.core.y),false);
  for(let frame=0;frame<12*60&&!s.dead&&s.boss.hp===6;frame++){
   const b=s.boss,p=s.player,head=b.pistons.find(p=>['warning','dropping'].includes(p.state));
   let goal=head?head.targetX+185:640;if(b.core.open)goal=640;
   let move=Math.abs(goal-p.x)>12?Math.sign(goal-p.x):0,reel=0;
   const jump=p.grounded&&s.combat.projectiles.some(q=>q.kind==='shockwave'&&Math.abs(q.x-p.x)<145);
   if(b.core.open&&!world.rope&&b.core.y>485&&Math.hypot(p.x-b.core.x,p.y-b.core.y)<390)world.setGrapple(b.core.x,b.core.y);
   if(world.rope){reel=1;move=-1;reachedTension ||= world.rope.tension>.02;}
   s=world.update(1/60,{move,jump,reel,musicTime:world.time+1/60});hits.push(...s.events.filter(e=>e.type==='bossHit'));
  }
  assert.equal(s.dead,false);assert.equal(s.boss.hp,5);assert.ok(reachedTension);
  assert.equal(hits.length,1);assert.equal(hits[0].method,'grapple');assert.ok(world.rope.targetBody,'a real core body is attached to the constraint');
 }finally{world.destroy();}
});

test('shell destruction releases a separate moving body after at least 2.4 protected seconds and restores some health',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  const oldBody=world.boss.coreBody;
  const reached=runUntil(world,s=>s.boss.stage==='hatching');assert.equal(reached.state.dead,false);assert.equal(reached.state.boss.shellHp,0);
  const start=world.time,startMusic=world.boss.musicTime;
  assert.equal(world.boss.core.open,false);assert.equal(world.combat.projectiles.filter(p=>p.ownerId===world.boss.core.id).length,0);
  for(let frame=0;frame<5*120&&world.boss.stage==='hatching';frame++){
   assert.equal(world.combat.damagePlayer({x:world.player.position.x,source:'transition-fixture'}),false);
   world.update(1/120,{musicTime:world.time+1/120});
  }
  const s=world.getState();assert.ok(world.time-start>=2.4);assert.ok(s.boss.musicTime>startMusic,'soundtrack continues rather than restarting');
  assert.equal(s.boss.stage,'heart');assert.equal(s.boss.phase,2);assert.equal(s.boss.hp,8);assert.equal(s.boss.maxHp,8);
  assert.equal(s.boss.pattern,'dive');assert.match(s.boss.hint,/초침/);assert.doesNotMatch(s.boss.hint,/배관/);
  assert.equal(s.boss.name,'초침');assert.equal(s.boss.w,112);assert.equal(s.boss.h,220);
  assert.notEqual(world.boss.coreBody,oldBody);assert.equal(world.boss.coreBody.isStatic,false);
  assert.ok(s.combat.hp>=reached.state.combat.hp);
 }finally{world.destroy();}
});

test('the moving heart remains a material cable target instead of leaving its anchor behind',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  runUntil(world,s=>s.boss.stage==='heart');
  let s=world.getState();
  for(let frame=0;frame<12*60&&!s.dead&&!s.boss.core.open;frame++)s=world.update(1/60,{...controls(world,s),attack:false,attackPressed:false,musicTime:world.time+1/60});
  assert.equal(s.boss.core.open,true);
  assert.equal(world.setGrapple(s.boss.core.x,s.boss.core.y),true);
  assert.equal(world.rope.targetBody,world.boss.heartBody);assert.equal(world.rope.targetBody.isStatic,false);
  const initial={...world.boss.heartBody.position};
  const away=Math.sign(world.player.position.x-world.boss.heartBody.position.x)||1;
  advance(world,.25,{move:away,reel:1});
  assert.ok(Math.hypot(world.boss.heartBody.position.x-initial.x,world.boss.heartBody.position.y-initial.y)>.5);
  if(world.rope){const rope=world.getState().rope;assert.ok(Math.hypot(rope.b.x-world.boss.heartBody.position.x,rope.b.y-world.boss.heartBody.position.y)<12);}
 }finally{world.destroy();}
});

test('the ground-level orbit hits a stationary player, while a timed dodge crosses the actual body safely',()=>{
 for(const evade of [false,true]){
  const world=new PhysicsWorld(Matter,arena());try{
   let {state:s}=runUntil(world,s=>s.boss.stage==='heart'&&s.boss.pattern==='orbit'&&s.boss.attackState==='warning');
   assert.equal(s.dead,false);assert.equal(s.boss.attackState,'warning');
   const warning=s.boss.telegraphs.find(item=>item.kind==='orbit');
   close(warning.y,world.boss.arena.floorY-120);
   const initialHp=s.combat.hp;let crossed=false,dodged=false;const hits=[];
   for(let frame=0;frame<350&&s.boss.pattern==='orbit'&&!s.dead;frame++){
    let move=s.boss.attackState==='warning'&&Math.abs(900-s.player.x)>10?Math.sign(900-s.player.x):0,dashPressed=false;
    if(s.boss.attackState==='active'){
     if(Math.abs(s.boss.x-s.player.x)<100)crossed=true;
     if(evade&&!dodged&&Math.abs(s.boss.x-s.player.x)<130&&s.combat.dash.ready){move=Math.sign(s.boss.x-s.player.x);dashPressed=true;dodged=true;}
    }
    s=world.update(1/120,{move,dashPressed,musicTime:world.time+1/120});hits.push(...s.events.filter(event=>event.type==='playerHit'));
   }
   assert.ok(crossed,'the body must actually cross the player lane');
   if(evade){assert.ok(dodged);assert.equal(s.combat.hp,initialHp);assert.equal(hits.length,0);}
   else{assert.equal(s.combat.hp,initialHp-1);assert.equal(hits.length,1);assert.equal(hits[0].source,world.boss.core.id);}
  }finally{world.destroy();}
 }
});

test('holding attack, or attack and dodge together, does not automatically beat either form',()=>{
 for(const goal of [150,750,850,900,1000,1650])for(const dash of [false,true]){
  const world=new PhysicsWorld(Matter,arena());try{
   let s=world.getState(),reached=false;
   for(let frame=0;frame<120*60&&!s.dead&&!s.boss.defeated;frame++){
    const move=!reached&&Math.abs(goal-s.player.x)>12?Math.sign(goal-s.player.x):0;if(!move)reached=true;
    s=world.update(1/60,{move,attack:reached,dash:reached&&dash,musicTime:(frame+1)/60});
   }
   assert.equal(s.boss.defeated,false,`camp ${goal}, held dodge ${dash}`);assert.equal(s.dead,true);
  }finally{world.destroy();}
 }
});

test('real movement, jumps, timed parries and dodges see all seven patterns and defeat both forms without forced state',t=>{
 const world=new PhysicsWorld(Matter,arena());try{
  let s=world.getState(),frames=0,heartMin=Infinity,heartMax=-Infinity;
  const patterns=new Set(),stages=new Set(),methods=new Set(),counts={jump:0,playerDash:0,parry:0,bossHit:0};let hatchAt=null,heartAt=null;
  for(;frames<150*60&&!s.dead&&!s.won;frames++){
   s=world.update(1/60,{...controls(world,s,{observeUntil:20}),musicTime:(frames+1)/60});stages.add(s.boss.stage);
   if(s.boss.stage==='heart'){heartMin=Math.min(heartMin,s.boss.x);heartMax=Math.max(heartMax,s.boss.x);}
   for(const e of s.events){
    if(e.type==='bossAttack')patterns.add(e.pattern);if(e.type in counts)counts[e.type]++;
    if(e.type==='bossHit')methods.add(e.method);if(e.type==='bossHatch')hatchAt=world.time;if(e.type==='bossPhase')heartAt=world.time;
   }
  }
  assert.equal(s.dead,false);assert.equal(s.boss.stage,'defeated');assert.equal(s.boss.hp,0);assert.equal(s.won,true);
  assert.deepEqual([...patterns].sort(),['barrage','dive','orbit','slam','sweep','vent','volley']);
  assert.deepEqual([...stages],['shell','hatching','heart','defeated']);
  assert.ok(heartAt-hatchAt>=2.4);assert.ok(heartMax-heartMin>500,'inner form genuinely changes location across the arena');
  assert.ok(methods.has('melee')&&methods.has('reflected'));
  assert.ok(counts.jump>0&&counts.playerDash>0&&counts.parry>0);assert.ok(s.combat.hp>0);assert.ok(s.player.x>1600);
  t.diagnostic(`All seven patterns, two bodies, timed counters and exit: ${(frames/60).toFixed(2)}s, ${s.combat.hp}/${s.combat.maxHp} HP, ${counts.playerDash} dodge(s), ${counts.parry} reflected cog(s).`);
 }finally{world.destroy();}
});

test('actual music intensity changes the volley density without locking normal counterattack windows',()=>{
 const counts=[];
 for(const energy of [0,1]){
  const world=new PhysicsWorld(Matter,arena({boss:{phraseEnergy:[{startBeat:0,endBeat:track.beatTimes.length,energy}],beatAccents:Array(track.beatTimes.length).fill(.8)}}));try{
   let s=world.getState(),shots=0,sawRecovery=false;
   for(let frame=0;frame<18*60&&!s.dead;frame++){
    s=world.update(1/60,{...controls(world,s,{observeUntil:100}),musicTime:(frame+1)/60});
    shots+=s.events.filter(e=>e.type==='projectile'&&e.kind==='cog').length;
    sawRecovery ||= s.boss.pattern==='volley'&&s.boss.core.open;
   }
   assert.equal(s.boss.musicEnergy,energy);close(s.boss.beatAccent,.8);assert.ok(sawRecovery);counts.push(shots);
  }finally{world.destroy();}
 }
 assert.ok(counts[1]>counts[0]);
});

test('death and checkpoint retry restore both full combat health and the unbroken shell',()=>{
 const world=new PhysicsWorld(Matter,arena());try{
  let s=world.getState();for(let frame=0;frame<100*60&&!s.dead;frame++)s=world.update(1/60,{musicTime:(frame+1)/60});
  assert.equal(s.dead,true);assert.equal(s.combat.hp,0);
  s=world.reset({checkpoint:true});assert.equal(s.dead,false);assert.equal(s.combat.hp,5);assert.equal(s.boss.stage,'shell');assert.equal(s.boss.hp,6);
  assert.equal(s.boss.heartHp,8);assert.equal(s.boss.core.open,false);assert.equal(s.combat.projectiles.length,0);assert.equal(s.boss.waiting,true);
 }finally{world.destroy();}
});
