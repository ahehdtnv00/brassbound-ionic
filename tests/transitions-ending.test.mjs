import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRenderer } from '../game-renderer.js';
import { sampleDoorTransit, DOOR_DURATIONS } from '../game-transitions.js';
import { getEndingFrame, getEndingRepairer, ENDING_CREDITS, ENDING_CREDITS_START, ENDING_DURATION, ENDING_REPAIR_CUES } from '../game-ending.js';
import { PLAYER_SOLE_OFFSET, PLAYER_BOOT } from '../game-player-motion.js';

const entrance = { stage: 'enter', fromX: 390, fromY: 620 - PLAYER_SOLE_OFFSET, facing: 1, door: { id: 'exit', x: 450, y: 545, w: 94, h: 150 } };
const arrival = { stage: 'exit', fromX: 130, fromY: 620 - PLAYER_SOLE_OFFSET, facing: 1, door: { id: 'entry', x: 88, y: 545, w: 74, h: 150 } };
const close = (a,b,message) => assert.ok(Math.abs(a-b)<1e-8,message||`${a} != ${b}`);

function stage() {
  const calls=[];
  const ctx=new Proxy({globalAlpha:1,measureText:text=>({width:String(text).length*8}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}})},
    {get:(target,key)=>key in target?target[key]:(...args)=>calls.push([key,...args])});
  const renderer=new GameRenderer({getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:1280,height:720})});
  return {renderer,calls};
}

test('door entry aligns with the threshold, walks into depth, then closes before the room swap',()=>{
  const before=structuredClone(entrance), start=sampleDoorTransit({...entrance,elapsed:0});
  close(start.actor.x,entrance.fromX);close(start.actor.y,entrance.fromY);close(start.actor.scale,1);
  const aligned=sampleDoorTransit({...entrance,elapsed:DOOR_DURATIONS.enter*.32});
  close(aligned.actor.x,entrance.door.x);close(aligned.actor.scale,1);assert.ok(aligned.actor.clipped);
  const inside=sampleDoorTransit({...entrance,elapsed:DOOR_DURATIONS.enter*.62});
  assert.ok(inside.actor.scale<.8&&inside.actor.walking&&inside.open>.95);
  assert.ok(inside.actor.distance>60,'the legs keep stepping after horizontal alignment');
  const end=sampleDoorTransit({...entrance,elapsed:100});
  assert.equal(end.complete,true);close(end.open,0);close(end.fade,1);close(end.actor.scale,.62);
  assert.deepEqual(entrance,before,'the physics/door input remains untouched');
});

test('door arrival emerges inside the frame before walking to the exact physical spawn',()=>{
  const start=sampleDoorTransit({...arrival,elapsed:0});
  close(start.actor.x,arrival.door.x);close(start.actor.scale,.62);close(start.fade,1);
  const threshold=sampleDoorTransit({...arrival,elapsed:DOOR_DURATIONS.exit*.58});
  close(threshold.actor.x,arrival.door.x);close(threshold.actor.scale,1);assert.equal(threshold.actor.clipped,false);
  const end=sampleDoorTransit({...arrival,elapsed:DOOR_DURATIONS.exit});
  close(end.actor.x,arrival.fromX);close(end.actor.y,arrival.fromY);close(end.actor.floorY,620);
  close(end.fade,0);close(end.open,1);assert.equal(end.actor.walking,false);
});

test('door poses are continuous and deterministic across pause, seek and depth boundaries',()=>{
  for(const input of [entrance,arrival]) {
    const duration=DOOR_DURATIONS[input.stage];let prior=sampleDoorTransit({...input,elapsed:0});
    for(let i=1;i<=480;i++){
      const frame=sampleDoorTransit({...input,elapsed:i/480*duration});
      assert.ok(Math.abs(frame.actor.x-prior.actor.x)<1,'no lateral teleport');
      assert.ok(Math.abs(frame.actor.y-prior.actor.y)<1,'no floor teleport');
      assert.ok(Math.abs(frame.actor.scale-prior.actor.scale)<.01,'depth is continuous');
      assert.deepEqual(sampleDoorTransit({...input,elapsed:frame.elapsed}),frame,'the same elapsed time is a paused frame');
      prior=frame;
    }
  }
  assert.equal(sampleDoorTransit(null),null);assert.equal(sampleDoorTransit({stage:'other'}),null);
});

test('the doorway clips the depth actor and redraws actual foreground leaves after the body',()=>{
  const {renderer,calls}=stage();
  renderer._player=(...args)=>calls.push(['player',...args]);
  renderer._presentationDoor=(door,open,front)=>calls.push(['door',front,open]);
  const frame=sampleDoorTransit({...entrance,elapsed:.7});
  renderer._doorTraveller(frame);
  const playerIndex=calls.findIndex(call=>call[0]==='player');
  assert.ok(calls.findIndex(call=>call[0]==='clip')<playerIndex);
  assert.ok(calls.findIndex(call=>call[0]==='door'&&call[1])>playerIndex);
  assert.ok(calls.some(call=>call[0]==='scale'&&call[1]<1&&call[2]<1),'the actor moves into the opening rather than fading in place');
});

test('the ending follows four visual beats, sixteen seconds of credits and a stable done frame',()=>{
  assert.equal(ENDING_CREDITS_START,26);assert.equal(ENDING_DURATION,42);
  for(const [time,scene] of [[0,'tower'],[4,'dawn'],[11,'repair'],[21,'city'],[26,'credits'],[42,'done']])assert.equal(getEndingFrame(time).scene,scene);
  assert.deepEqual(ENDING_CREDITS,['Ionic Studio에서 제작','강서준/Joy K 제작']);
  assert.equal(getEndingFrame(41.99).complete,false);assert.equal(getEndingFrame(42).complete,true);
  assert.deepEqual(getEndingFrame(100),getEndingFrame(42),'finishing holds the same composed frame');
  assert.equal(getEndingFrame(34).creditsProgress,.5);
});

test('the repairer emerges, works, checks the clock and walks on before credits',()=>{
  const emerge=getEndingFrame(4),outside=getEndingFrame(6),bench=getEndingFrame(13.2),city=getEndingFrame(24),end=getEndingFrame(26);
  assert.ok(emerge.actor.clipped&&emerge.actor.scale<1);
  assert.ok(!outside.actor.clipped&&outside.actor.scale===1&&outside.actor.walking);
  close(bench.actor.x,462);assert.equal(bench.actor.walking,false);
  assert.ok(city.actor.x>462&&city.actor.x<650&&city.actor.walking);
  close(end.actor.x,650);assert.equal(end.actor.walking,false);
  assert.ok(city.actor.distance>bench.actor.distance,'walking gait follows authored travel');
  assert.deepEqual(getEndingFrame(24),city,'a pause has no hidden animation clock');
});

test('wrench turns reach the same winding shaft while both grounded soles keep contact',()=>{
  for(const sceneTime of ENDING_REPAIR_CUES.turns){
    const frame=getEndingFrame(11+sceneTime),{player,pose}=getEndingRepairer(frame),tool=pose.presentationTool;
    close(player.x+tool.to.x,490);close(player.y+tool.to.y,377);
    close(tool.from.x,pose.arms[1].end.x);close(tool.from.y,pose.arms[1].end.y);
    for(const leg of pose.legs)close(player.y+leg.end.y+PLAYER_BOOT.sole,430,'the repair pose does not crouch or float');
  }
  close(getEndingFrame(17.79).clockTime,0);assert.ok(getEndingFrame(17.9).clockTime>0);
  close(getEndingFrame(3).pressure,0);close(getEndingFrame(3).gearAngle,getEndingFrame(3.9).gearAngle);
});

test('reduced motion uses stable shots without altering the authored sequence or credits',()=>{
  for(const t of [4,7,10,11,15,20])close(getEndingFrame(t,{reducedMotion:true}).focus,350);
  for(const t of [21,23,26,34,42])close(getEndingFrame(t,{reducedMotion:true}).focus,600);
  assert.deepEqual(getEndingFrame(24,{reducedMotion:true}).actor,getEndingFrame(24).actor,'essential character actions remain visible');
  assert.equal(getEndingFrame(42,{reducedMotion:true}).complete,true);
});

test('ending rendering uses the sampled pose, leaves the combat snapshot intact and adds no prose',()=>{
  const {renderer,calls}=stage();
  const state={player:{x:1000,y:597,vx:120,grounded:true},combat:{attack:{combo:3,progress:.5},invulnerableFor:2}};
  const before=structuredClone(state),poses=[];
  renderer._player=(player,rope,dead,opacity,pose)=>poses.push({player,pose});
  renderer.draw(state,1,{ending:getEndingFrame(15),mode:'ending'});
  assert.equal(poses.length,1);close(poses[0].player.x,462);assert.ok(poses[0].pose.presentationTool);
  assert.deepEqual(state,before);
  assert.equal(calls.some(call=>call[0]==='fillText'),false,'credits belong to the accessible DOM, and the scene is told through action');
});
