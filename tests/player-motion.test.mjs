import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { GameRenderer } from '../game-renderer.js';
import { getPlayerPose, getPlayerStrike, getGrappleGrip, solveLimb, PLAYER_BOOT, PLAYER_SOLE_OFFSET } from '../game-player-motion.js';

const base = { x: 300, y: 350, w: 36, h: 50, facing: 1, grounded: true, vx: 240, vy: 0 };
const gap = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const stage = { width: 1200, height: 900, spawn:{x:300,y:350}, solids:[], anchors:[{id:'ring',x:460,y:120}] };

test('the launcher and the real rope constraint share the wrist muzzle through a moving swing',()=>{
  const w=new PhysicsWorld(Matter,stage);
  const context=new Proxy({}, {get:(o,k)=>o[k]??(()=>{})});
  const renderer=new GameRenderer({getContext:()=>context,getBoundingClientRect:()=>({left:0,top:0,width:1280,height:720})});
  try {
    assert.equal(w.setGrapple(460,120),true);
    Matter.Body.setVelocity(w.player,{x:4,y:0});
    for(let i=0;i<180;i++) {
      const s=w.update(1/120,{attack:i>15});
      renderer.lastState=s; renderer.clock=s.time; renderer.runDistance+=Math.abs(s.player.vx)/120;
      renderer.playerMotion={land:(i%37)/36,recoil:(i%29)/28};
      const pose=renderer._playerJointPose(s.player,s.rope);
      assert.ok(pose.launcher);
      assert.ok(gap(pose.world(pose.launcher.muzzle),s.rope.a)<1e-8);
      assert.ok(gap(s.rope.a,s.player)>18,'the attachment is at an extended hand, not the torso');
      assert.ok(gap(pose.world(pose.arms[0].end),pose.world(pose.launcher.wrist))<1e-8,'the rear arm keeps its actual grip while the other arm strikes');
    }
  } finally {w.destroy();renderer.destroy();}
});

test('1,001 samples of each attack keep joints finite and move continuously in both directions',()=>{
  for(const facing of [-1,1])for(const combo of [1,2,3])for(const airborne of [false,true])for(const recoil of [0,1])for(const land of [0,1]) {
    let previous=null;
    for(let i=0;i<=1000;i++) {
      const attack={combo,facing,airborne,progress:i/1000},p=getPlayerPose({...base,facing,grounded:!airborne},{attack,recoil,land});
      const all=[p.hip,p.chest,p.head,...p.arms.flatMap(l=>[l.start,l.joint,l.end]),...p.legs.flatMap(l=>[l.start,l.joint,l.end])];
      assert.ok(all.every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)));
      if(previous)assert.ok(all.every((v,n)=>gap(v,previous[n])<1.6),'a key pose must not pop at its boundary');
      previous=all;
      for(const limb of [...p.arms,...p.legs])assert.ok(gap(limb.start,limb.joint)<16.01 && gap(limb.joint,limb.end)<15.01);
      if(p.weapon)assert.ok(gap(p.arms[1].end,p.weapon.grip)<1e-8,'the painted glove must hold the same grip used by the strike');
    }
  }
});

test('the finishing strike follows the articulated boot toe rather than an invisible wrench',()=>{
  for(const facing of [-1,1])for(const recoil of [0,1])for(const land of [0,1])for(let i=0;i<=1000;i++) {
    const attack={combo:3,facing,progress:i/1000},p=getPlayerPose({...base,facing},{attack,recoil,land}),foot=p.feet[1];
    const toe={x:foot.point.x+PLAYER_BOOT.toeX*Math.cos(foot.angle)-PLAYER_BOOT.toeY*Math.sin(foot.angle),y:foot.point.y+PLAYER_BOOT.toeX*Math.sin(foot.angle)+PLAYER_BOOT.toeY*Math.cos(foot.angle)};
    assert.equal(p.weapon,null);
    assert.ok(gap(p.world(toe),getPlayerStrike(base,attack).contact)<1e-8);
  }
});

test('planted running feet stay fixed against the floor during the stance half-cycle',()=>{
  const positions=[];
  for(let distance=2;distance<=22;distance+=2) {
    const p=getPlayerPose({...base,x:base.x+distance},{distance});
    positions.push(p.world(p.feet[1].point));
  }
  assert.ok(Math.max(...positions.map(p=>p.x))-Math.min(...positions.map(p=>p.x))<.1);
  assert.ok(Math.max(...positions.map(p=>p.y))-Math.min(...positions.map(p=>p.y))<.1);
});

test('idle legs stand near full length and a whole stride keeps the material sole on the ground',()=>{
  const idle=getPlayerPose({...base,vx:0});
  for(const limb of idle.legs) assert.ok(gap(limb.start,limb.end)>31*.98,'the resting character must not sit in a permanent crouch');
  for(const facing of [-1,1])for(const speed of [0,60,120,180,240])for(let distance=0;distance<=56;distance+=.5) {
    const pose=getPlayerPose({...base,facing,vx:speed*facing},{distance});
    assert.ok(pose.hip.y<-7,'the walking pelvis remains above the old crouched stance');
    for(const foot of pose.feet) {
      assert.ok(foot.point.y+PLAYER_BOOT.sole<=PLAYER_SOLE_OFFSET+1e-8,'a raised pelvis cannot stretch a boot through the floor');
    }
    assert.ok(pose.feet.some(foot=>Math.abs(foot.point.y+PLAYER_BOOT.sole-PLAYER_SOLE_OFFSET)<1e-6),'one foot remains planted throughout the walk cycle');
  }
});

test('aerial striking uses a downward arc and collapse changes the whole skeleton',()=>{
  const attack={combo:1,facing:1,progress:.44,airborne:true};
  const strike=getPlayerStrike(base,attack);
  assert.ok(strike.contact.y>base.y+35);
  const standing=getPlayerPose(base),fallen=getPlayerPose(base,{deathProgress:1});
  assert.ok(fallen.head.y-standing.head.y>30);
  assert.ok(fallen.head.x-standing.head.x>20);
});

test('1,001 samples of each grapple angle and attack keep the same rear hand on the launcher under display reactions',()=>{
  for(const ropeFacing of [-1,1])for(const facing of [-1,1])for(const combo of [0,1,2,3])for(const angle of [0,Math.PI/2,2.8797932657906435,Math.PI,Math.PI*1.5])for(let i=0;i<=1000;i++) {
    const progress=i/1000,attack=combo?{combo,facing,progress,airborne:true}:null;
    const target={x:base.x+Math.cos(angle)*180,y:base.y+Math.sin(angle)*180};
    const grip=getGrappleGrip({x:base.x,y:base.y},target,ropeFacing,attack);
    const rope={a:{x:base.x+grip.muzzle.x,y:base.y+grip.muzzle.y},b:target,facing:ropeFacing};
    const p=getPlayerPose({...base,facing,grounded:i%2===0,vx:Math.cos(progress*Math.PI*2)*400,vy:-200},{rope,attack,distance:progress*56,land:1,recoil:1});
    assert.ok(gap(p.arms[0].end,p.launcher.wrist)<1e-8);
    assert.ok(gap(p.world(p.launcher.muzzle),rope.a)<1e-8);
    if(p.weapon)assert.ok(gap(p.arms[1].end,p.weapon.grip)<1e-8);
    for(const limb of [...p.arms,...p.legs])assert.ok([limb.start,limb.joint,limb.end].every(v=>Number.isFinite(v.x)&&Number.isFinite(v.y)));
  }
});

test('actual moving and halted Matter soles match the painted planted boots instead of the compound sensor bound',()=>{
  const w=new PhysicsWorld(Matter,{width:1600,height:900,spawn:{x:300,y:564},solids:[{id:'floor',x:800,y:720,w:1600,h:200}]});
  let distance=0,previousX=w.player.position.x,checked=0;
  try {
    for(let i=0;i<240;i++) {
      const s=w.update(1/60,{move:i<120?1:0}); distance+=Math.abs(s.player.x-previousX);previousX=s.player.x;
      if(!s.player.grounded)continue;
      const material=w.player.parts.filter(part=>part!==w.player&&!part.isSensor),sole=Math.max(...material.flatMap(part=>part.vertices.map(v=>v.y)));
      const p=getPlayerPose(s.player,{distance,land:i<60?.7:0,recoil:i%39===0?.8:0});
      assert.ok(Math.abs(sole-s.player.y-PLAYER_SOLE_OFFSET)<1e-7);
      for(const foot of p.feet)if(Math.abs(foot.angle)<1e-8) {
        assert.ok(Math.abs(p.world(foot.point).y+PLAYER_BOOT.sole-sole)<1e-5);checked++;
      }
    }
    assert.ok(checked>180);
  } finally {w.destroy();}
});

test('folded and overextended IK inputs remain finite while preserving both authored bone lengths',()=>{
  for(const [upper,lower] of [[15,15],[16,15]])for(const end of [{x:0,y:0},{x:.001,y:0},{x:0,y:.5},{x:100,y:-100}]) {
    const limb=solveLimb({x:0,y:0},end,upper,lower);
    assert.ok([limb.start,limb.joint,limb.end].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
    assert.ok(Math.abs(gap(limb.start,limb.joint)-upper)<1e-7);assert.ok(Math.abs(gap(limb.joint,limb.end)-lower)<1e-7);
  }
});

test('grounded death aligns the entire opaque rig while living and falling graphics keep their physical origin',()=>{
  const rig=JSON.parse(readFileSync(new URL('../assets/repairer-rig.json',import.meta.url)));
  const calls=[],ctx=new Proxy({globalAlpha:1},{get:(o,k)=>k in o?o[k]:(...args)=>calls.push([k,...args])});
  const r=new GameRenderer({getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:1280,height:720})},{repairerRig:{width:1448,height:1086},repairerRigMeta:rig});
  const player={...base,vx:0};r.lastState={player,dead:true,death:{source:'contact'},combat:{attack:null}};
  try {
    for(const progress of [0,.15/.48,.3/.48,1]) {
      r.deathClock=progress*.48;calls.length=0;
      const pose=r._playerJointPose(player,null),bottom=r._repairerMeshBottom(pose);
      r._articulatedPlayer(player,null,true);
      const origin=calls.find(call=>call[0]==='translate');
      assert.ok(origin[2]+bottom<=player.y+PLAYER_SOLE_OFFSET+1e-8);
      if(progress===1)assert.ok(origin[2]<player.y-8,'the long coat and folded shin must clear the floor, not just the boots');
    }
    for(const [dead,source,grounded]of[[false,'contact',true],[true,'pit',true],[true,'fall',false],[true,'contact',false]]) {
      calls.length=0;r.lastState={player,dead,death:{source},combat:{attack:null}};
      r._articulatedPlayer({...player,grounded},null,dead);
      assert.deepEqual(calls.find(call=>call[0]==='translate'),['translate',player.x,player.y]);
    }
  } finally {r.destroy();}
});
