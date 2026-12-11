import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Matter from 'matter-js';
import {PhysicsWorld} from '../game-physics.js';
import {GameRenderer,getDefenderPose} from '../game-renderer.js';
import {getPlayerPose,getGrappleGrip,PLAYER_BOOT,PLAYER_SOLE_OFFSET} from '../game-player-motion.js';

const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const close=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} should equal ${b}`);
const rig=JSON.parse(readFileSync(new URL('../assets/repairer-rig.json',import.meta.url)));
const defender=JSON.parse(readFileSync(new URL('../assets/ground-defenders.json',import.meta.url)));
const base={x:300,y:597,w:36,h:50,grounded:true,facing:1,vx:100,vy:0};
const contact=(player=base,extra={})=>({bodyId:'load',direction:player.facing,
  contact:{x:player.x+18*player.facing,y:player.y-22.5},
  upperContact:{x:player.x+18*player.facing,y:player.y-28},
  lowerContact:{x:player.x+18*player.facing,y:player.y-17},
  normal:{x:-player.facing,y:0},tangent:{x:0,y:1},effort:.7,speed:player.vx,...extra});
const makeRenderer=()=>{
  const calls=[];
  const ctx=new Proxy({globalAlpha:1},{get:(object,key)=>key in object?object[key]:(...args)=>calls.push([key,...args])});
  const renderer=new GameRenderer({getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:1280,height:720})},
    {repairerRig:{width:1600,height:1000},repairerRigMeta:rig});
  return {renderer,calls};
};
const bones=pose=>{
  for(const limb of pose.arms){close(gap(limb.start,limb.joint),15);close(gap(limb.joint,limb.end),15);}
  for(const limb of pose.legs){close(gap(limb.start,limb.joint),16);close(gap(limb.joint,limb.end),15);}
};

test('ordinary physical pushing places both hands on the measured crate face in both directions',()=>{
  for(const angle of [0,.16,-.16,.38,-.38,.65,-.65])for(const direction of [-1,1]){
    const world=new PhysicsWorld(Matter,{width:1800,height:900,spawn:{x:700-direction*85,y:570},
      solids:[{id:'floor',x:900,y:720,w:1800,h:200}],
      props:[{id:'load',kind:'crate',x:700,y:580,w:64,h:68,mass:6,angle}]});
    try{
      let samples=0;
      for(let frame=0;frame<150;frame++){
        const state=world.update(1/60,{move:direction}),player=state.player;
        if(!player.pushing)continue;
        samples++;
        const before=structuredClone(player),pose=getPlayerPose(player,{pushBlend:1,pushDistance:frame/4});
        close(gap(pose.world(pose.arms[1].end),player.pushing.upperContact),0);
        close(gap(pose.world(pose.arms[0].end),player.pushing.lowerContact),0);
        bones(pose);assert.deepEqual(player,before,'posing must not move the collision snapshot');
      }
      assert.ok(samples>90,'normal movement must actually reach and push the prop');
    }finally{world.destroy();}
  }
});

test('the push uses a mirrored, short planted stride and braces instead of walking when blocked',()=>{
  for(const direction of [-1,1]){
    const player={...base,facing:direction,vx:100*direction};player.pushing=contact(player);
    const first=getPlayerPose(player,{pushDistance:2}),next=getPlayerPose({...player,x:player.x+.1*direction},{pushDistance:2.1});
    close(first.world(first.feet[1].point).x,next.world(next.feet[1].point).x);
    const blocked={...player,pushing:contact(player,{speed:0,effort:1})};
    const still=getPlayerPose(blocked,{time:0,pushDistance:8}),later=getPlayerPose(blocked,{time:4,pushDistance:8});
    assert.deepEqual(still.feet,later.feet,'stalled crates must not produce time-driven steps');
    for(const foot of still.feet)close(foot.point.y+PLAYER_BOOT.sole,PLAYER_SOLE_OFFSET);
    assert.ok(still.lean>getPlayerPose({...player,pushing:contact(player,{effort:.25})}).lean,'heavier resistance has a visibly stronger brace');
    for(let step=0;step<=1000;step++){
      const pose=getPlayerPose(player,{distance:step/16,pushDistance:step/16,pushBlend:step/1000});
      const soles=pose.feet.map(foot=>foot.point.y+PLAYER_BOOT.sole);
      close(Math.max(...soles),PLAYER_SOLE_OFFSET);
      assert.ok(soles.every(y=>y<=PLAYER_SOLE_OFFSET+1e-8));bones(pose);
    }
  }
  const right={...base,pushing:contact(base)},left={...base,facing:-1,vx:-base.vx};left.pushing=contact(left);
  const a=getPlayerPose(right,{pushDistance:8}),b=getPlayerPose(left,{pushDistance:8});
  for(let index=0;index<2;index++){
    const r=a.world(a.arms[index].end),l=b.world(b.arms[index].end);
    close(r.x-base.x,base.x-l.x);close(r.y,l.y);
  }
});

test('stale pushing cannot alter the grapple muzzle, strike, jump, dash or death pose',()=>{
  const player={...base,pushing:contact()},clean={...base,pushing:null};
  const attack={combo:2,facing:-1,progress:.44};
  assert.deepEqual(getGrappleGrip(player,{x:180,y:380},-1,attack),getGrappleGrip(clean,{x:180,y:380},-1,attack));
  const rope={a:{x:318,y:577},b:{x:460,y:400},facing:1};
  for(const options of [{attack},{rope},{dash:{active:true}},{deathProgress:.3}]){
    const a=getPlayerPose(player,options),b=getPlayerPose(clean,options);
    assert.equal(a.pushing,null);assert.deepEqual(a.arms,b.arms);assert.deepEqual(a.legs,b.legs);
    assert.deepEqual(a.strike,b.strike);assert.deepEqual(a.launcher,b.launcher);
  }
  assert.deepEqual(getPlayerPose({...player,grounded:false}).arms,getPlayerPose({...clean,grounded:false}).arms);
});

test('contact entry and release blend continuously without stretching hands to an abandoned crate',()=>{
  const {renderer:r}=makeRenderer();
  const state={player:{...base,pushing:contact()},combat:{}};
  const before=structuredClone(state);
  r.lastState=state;r._updatePushMotion(state,1/120);
  assert.ok(r.pushMotion.blend>0&&r.pushMotion.blend<1);
  let prior=r._playerJointPose(state.player,null);
  for(let frame=0;frame<70;frame++){
    r._updatePushMotion(state,1/120);const next=r._playerJointPose(state.player,null);
    for(let arm=0;arm<2;arm++)assert.ok(gap(prior.arms[arm].end,next.arms[arm].end)<4);
    prior=next;
  }
  assert.deepEqual(state,before,'display memory must not rewrite physical contacts');
  const stopped=structuredClone(r.pushMotion);r._updatePushMotion(state,0);assert.deepEqual(r.pushMotion,stopped);
  const released={...state,player:{...state.player,pushing:null,x:base.x-2}};
  r.lastState=released;r._updatePushMotion(released,1/120);
  close(r.pushMotion.contact.upperContact.x,base.x+16);
  assert.ok(r.pushMotion.blend>0&&r.pushMotion.blend<stopped.blend);
  for(let frame=0;frame<80;frame++)r._updatePushMotion(released,1/120);
  assert.equal(r.pushMotion.contact,null);
  assert.deepEqual(r._playerJointPose(released.player,null).arms,getPlayerPose(released.player).arms);
  r._updatePushMotion(state,1/60);r._updatePushMotion({...state,rope:{a:{x:0,y:0},b:{x:1,y:1}}},1/60);
  assert.equal(r.pushMotion.contact,null,'a fresh cable cast must immediately own its wrist');
});

test('native pushing draws open palms at the two solved contacts and puts the wrench on the belt',()=>{
  const {renderer:r}=makeRenderer(),player={...base,pushing:contact()};
  r.lastState={player,combat:{}};r.pushMotion={contact:player.pushing,blend:1,distance:0};
  const calls=[];r._repairerPart=(name,start,end,options={})=>calls.push({name,start,end,options});
  r._articulatedPlayer(player,null,false);
  const pose=r._playerJointPose(player,null),palms=calls.filter(call=>call.name==='openHand');
  assert.equal(palms.length,2);
  for(let index=0;index<2;index++)assert.deepEqual(palms[index].end,pose.arms[index].end);
  const sleeves=calls.filter(call=>call.name==='forearm'&&call.options.sourceRect);
  assert.equal(sleeves.length,2);
  assert.ok(sleeves.every(call=>call.options.sourceRect[2]<rig.parts.forearm.rect[2]),'the old integral fist must be cropped out beneath an open palm');
  const wrench=calls.find(call=>call.name==='wrench');
  assert.ok(wrench.start.x<pose.hip.x&&wrench.start.y>pose.hip.y);
  assert.ok(gap(wrench.start,pose.arms[1].end)>20,'both hands must be visibly available to push');
});

test('a loaded defender draws its original chassis instead of stretching it to the cargo hull',()=>{
  const enemy={id:'carrier',kind:'walker',x:570,y:567,w:64,h:106,facing:1,
    chassis:{x:570,y:599,w:48,h:42,angle:0},cargoDrop:{x:570,y:548,w:64,h:68}};
  const before=structuredClone(enemy),pose=getDefenderPose(enemy,{},defender);
  close(pose.floor,620);close(pose.w,48);close(pose.h,42);close(pose.topWorld.y,578);
  close(pose.scale,42/defender.units.walker.sourceHeight);assert.deepEqual(enemy,before);
});

test('a real defeated carrier renders one unchanged crate through separating and physical release',()=>{
  const {renderer:r}=makeRenderer(),draws=[];r._body=body=>draws.push(body);
  const world=new PhysicsWorld(Matter,{width:1800,height:900,spawn:{x:440,y:570},
    solids:[{id:'floor',x:900,y:720,w:1800,h:200}],
    enemies:[{id:'keeper',kind:'walker',x:570,y:599,floorY:620,left:550,right:620,hp:1,
      dropCargo:{id:'load',w:64,h:68,mass:6,label:'6'}}]});
  const phases=new Set();let state=world.getState(),previousCargo=null,releaseGap=null;
  try{
    for(let frame=0;frame<300;frame++){
      state=world.update(1/120,{move:state.enemies[0].defeated?0:1,attack:!state.enemies[0].defeated});
      const enemy=state.enemies[0],cargo=enemy.cargoDrop,before=structuredClone(enemy);
      phases.add(cargo.phase);draws.length=0;r.lastState=state;r._enemyCargo(enemy);
      if(cargo.phase==='carried'||cargo.phase==='separating'){
        assert.equal(draws.length,1);close(draws[0].x,cargo.x);close(draws[0].y,cargo.y);
        assert.equal(draws[0].w,64);assert.equal(draws[0].h,68);close(draws[0].angle,cargo.angle);
        assert.equal(state.bodies.some(body=>body.id==='load'),false);
      }else{
        assert.equal(draws.length,0,'the released prop is already drawn by the dynamic-body pass');
        const body=state.bodies.find(body=>body.id==='load');assert.ok(body);
        close(body.x,cargo.x);close(body.y,cargo.y);assert.equal(body.w,64);assert.equal(body.h,68);
        if(previousCargo?.phase==='separating')releaseGap=gap(previousCargo,cargo);
      }
      assert.deepEqual(enemy,before);previousCargo=cargo;
    }
    assert.deepEqual([...phases],['carried','separating','airborne','landed']);
    assert.ok(releaseGap<3,'one 120 Hz step must not teleport or resize the released crate');
  }finally{world.destroy();}
});
