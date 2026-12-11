import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameRenderer } from '../game-renderer.js';
import { sampleDoorTransit, DOOR_DURATIONS } from '../game-transitions.js';
import { getEndingFrame, getEndingRepairer, getEndingExteriorFraming, getEndingTowerPieces, ENDING_SCENES, ENDING_EXTERIOR_CUES, ENDING_REPAIR_START, ENDING_CREDITS, ENDING_CREDITS_START, ENDING_DURATION, ENDING_REPAIR_CUES } from '../game-ending.js';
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

test('the exterior escape leads to the street, repair, sixteen seconds of credits and a stable done frame',()=>{
  assert.equal(ENDING_CREDITS_START,31);assert.equal(ENDING_DURATION,47);assert.equal(ENDING_REPAIR_START,16);
  for(const [time,scene] of [[0,'exterior'],[10,'dawn'],[16,'repair'],[26,'city'],[31,'credits'],[47,'done']])assert.equal(getEndingFrame(time).scene,scene);
  assert.deepEqual(ENDING_CREDITS,['Ionic Studio에서 제작','강서준/Joy K 제작']);
  assert.equal(getEndingFrame(46.99).complete,false);assert.equal(getEndingFrame(47).complete,true);
  assert.deepEqual(getEndingFrame(100),getEndingFrame(47),'finishing holds the same composed frame');
  assert.equal(getEndingFrame(39).creditsProgress,.5);
});

test('the repairer reaches the street without another door traversal, works and walks on before credits',()=>{
  const street=getEndingFrame(10),outside=getEndingFrame(12),bench=getEndingFrame(18.2),city=getEndingFrame(29),end=getEndingFrame(31);
  assert.equal(street.actor.clipped,false);close(street.actor.scale,1);close(street.actor.x,260);
  assert.ok(!outside.actor.clipped&&outside.actor.scale===1&&outside.actor.walking);
  close(bench.actor.x,462);assert.equal(bench.actor.walking,false);
  assert.ok(city.actor.x>462&&city.actor.x<650&&city.actor.walking);
  close(end.actor.x,650);assert.equal(end.actor.walking,false);
  assert.ok(city.actor.distance>bench.actor.distance,'walking gait follows authored travel');
  assert.deepEqual(getEndingFrame(29),city,'a pause has no hidden animation clock');
});

test('wrench turns reach the same winding shaft while both grounded soles keep contact',()=>{
  for(const sceneTime of ENDING_REPAIR_CUES.turns){
    const frame=getEndingFrame(ENDING_REPAIR_START+sceneTime),{player,pose}=getEndingRepairer(frame),tool=pose.presentationTool;
    close(player.x+tool.to.x,490);close(player.y+tool.to.y,377);
    close(tool.from.x,pose.arms[1].end.x);close(tool.from.y,pose.arms[1].end.y);
    for(const leg of pose.legs)close(player.y+leg.end.y+PLAYER_BOOT.sole,430,'the repair pose does not crouch or float');
  }
  close(getEndingFrame(ENDING_REPAIR_START+6.79).clockTime,0);assert.ok(getEndingFrame(ENDING_REPAIR_START+6.9).clockTime>0);
});

test('reduced motion uses stable shots without altering the authored sequence or credits',()=>{
  for(const t of [10,12,15,16,20,25])close(getEndingFrame(t,{reducedMotion:true}).focus,350);
  for(const t of [26,28,31,39,47])close(getEndingFrame(t,{reducedMotion:true}).focus,600);
  assert.deepEqual(getEndingFrame(29,{reducedMotion:true}).actor,getEndingFrame(29).actor,'essential character actions remain visible');
  assert.equal(getEndingFrame(47,{reducedMotion:true}).complete,true);
});

test('ending rendering uses the sampled pose, leaves the combat snapshot intact and adds no prose',()=>{
  const {renderer,calls}=stage();
  const state={player:{x:1000,y:597,vx:120,grounded:true},combat:{attack:{combo:3,progress:.5},invulnerableFor:2}};
  const before=structuredClone(state),poses=[];
  renderer._player=(player,rope,dead,opacity,pose)=>poses.push({player,pose});
  renderer.draw(state,1,{ending:getEndingFrame(20),mode:'ending'});
  assert.equal(poses.length,1);close(poses[0].player.x,462);assert.ok(poses[0].pose.presentationTool);
  assert.deepEqual(state,before);
  assert.equal(calls.some(call=>call[0]==='fillText'),false,'credits belong to the accessible DOM, and the scene is told through action');
});

const rig = JSON.parse(readFileSync(new URL('../assets/repairer-rig.json', import.meta.url), 'utf8'));
function endingRig() {
  const {renderer}=stage();renderer.assets.repairerRigMeta=rig;
  return {renderer,measureBottom:pose=>renderer._repairerMeshBottom(pose)};
}

function paintedVertices(pose) {
  const vertices=[];
  const include=(name,start,end=null,{height,angle=0}={})=>{
    const part=rig.parts[name],[,,w,h]=part.rect,[px,py]=part.pivot,[tx,ty]=part.tip;
    const scale=end?Math.hypot(end.x-start.x,end.y-start.y)/Math.hypot(tx-px,ty-py):(height||h)/h;
    if(end)angle=Math.atan2(end.y-start.y,end.x-start.x)-Math.atan2(ty-py,tx-px);
    for(const [x,y]of part.opaqueHull||[[0,0],[w,0],[w,h],[0,h]])vertices.push({
      x:start.x+((x-px)*Math.cos(angle)-(y-py)*Math.sin(angle))*scale,
      y:start.y+((x-px)*Math.sin(angle)+(y-py)*Math.cos(angle))*scale});
  };
  for(let i=0;i<2;i++){
    const leg=pose.legs[i],arm=pose.arms[i];
    include('thigh',leg.start,leg.joint);include('shin',leg.joint,leg.end);
    include('boot',leg.end,null,{height:PLAYER_BOOT.height,angle:pose.feet[i].angle});
    include('upperArm',arm.start,arm.joint);include('forearm',arm.joint,arm.end);
  }
  include('torso',pose.hip,pose.neck);include('helmet',{x:pose.head.x,y:pose.head.y+9},null,{height:23,angle:pose.headAngle||0});
  include('scarf',pose.neck,{x:pose.neck.x-23*Math.cos(pose.scarfAngle),y:pose.neck.y+23*Math.sin(pose.scarfAngle)});
  const tool=pose.presentationTool||{from:pose.arms[1].end,to:{x:pose.arms[1].end.x+7,y:pose.arms[1].end.y+19}};
  include('wrench',tool.from,tool.to);
  return vertices;
}

test('outward flight, planted landing, shoulder roll and recovery have continuous material contacts',()=>{
  const {measureBottom}=endingRig(),{launch,landing,rollEnd,stand}=ENDING_EXTERIOR_CUES;
  assert.equal(getEndingFrame(launch-.001).actor.grounded,true);
  assert.equal(getEndingFrame(launch+.001).actor.grounded,false);
  assert.ok(getEndingFrame(1.1).actor.x>getEndingFrame(launch).actor.x);
  assert.ok(getEndingFrame(2.3).actor.vy>250,'the fall accelerates toward the lower landing');
  const contact=getEndingRepairer(getEndingFrame(landing),{measureBottom});
  for(const leg of contact.pose.legs)close(contact.player.y+leg.end.y+PLAYER_BOOT.sole,430,'the boots meet the actual landing before rolling');
  let previous=getEndingRepairer(getEndingFrame(0),{measureBottom}),maxStep=0;
  for(let i=1;i<1200;i++){
    const t=i/120,frame=getEndingFrame(t),current=getEndingRepairer(frame,{measureBottom});
    maxStep=Math.max(maxStep,Math.hypot(current.player.x-previous.player.x,current.player.y-previous.player.y));
    if(t>=landing+.18&&t<stand)assert.ok(Math.abs(current.player.y+measureBottom(current.pose)-430)<.2,`painted shoulder/boots stay on the floor at ${t}`);
    for(const name of ['legs','arms'])for(const limb of current.pose[name]){
      close(Math.hypot(limb.joint.x-limb.start.x,limb.joint.y-limb.start.y),name==='legs'?16:15);
      close(Math.hypot(limb.end.x-limb.joint.x,limb.end.y-limb.joint.y),15);
    }
    if(t<9.99)previous=current;
  }
  // The exterior-to-street cut is faded; all in-shot positions are continuous.
  assert.ok(maxStep<9,`no in-shot snap: maximum 120Hz step ${maxStep}`);
  for(const time of [launch,landing,rollEnd,stand]){
    const a=getEndingRepairer(getEndingFrame(time-1e-6),{measureBottom}),b=getEndingRepairer(getEndingFrame(time+1e-6),{measureBottom});
    assert.ok(Math.hypot(a.player.x-b.player.x,a.player.y-b.player.y)<.001,`continuous handoff at ${time}`);
  }
  assert.equal(getEndingFrame(6).actor.facing,-1,'the recovered repairer turns toward the tower');
  assert.equal(getEndingFrame(9).actor.facing,1,'the repairer then leaves toward the street');
});

test('the same exterior action and painted silhouette fit wide, short and portrait screens',()=>{
  const {measureBottom}=endingRig();
  for(const [width,height]of[[1920,720],[1280,720],[568,320],[360,780],[320,720]])for(const reducedMotion of[false,true]){
    for(let i=0;i<200;i++){
      const frame=getEndingFrame(i*.05,{reducedMotion}),shot=getEndingExteriorFraming(frame,width,height);
      const {player,pose}=getEndingRepairer(frame,{measureBottom});
      for(const point of paintedVertices(pose)){
        const x=shot.x+(player.x+point.x*pose.facing*frame.actor.widthScale)*shot.scale;
        const y=shot.y+(player.y+point.y)*shot.scale;
        assert.ok(x>=4&&x<=width-4&&y>=4&&y<=height-4,`${width}×${height}, t=${frame.elapsed}, ${x},${y}`);
      }
    }
  }
});

test('the looked-at tower loses actual painted sections and replay restores their original structure',()=>{
  const before=getEndingFrame(0),look=getEndingFrame(6.8),after=getEndingFrame(9);
  const initial=getEndingTowerPieces(before),falling=getEndingTowerPieces(look),settled=getEndingTowerPieces(after);
  assert.ok(initial.every(piece=>piece.angle===0&&piece.age===0));
  assert.ok(falling.some(piece=>piece.y>piece.origin.y+60&&Math.abs(piece.angle)>.1),'the facade really falls while the repairer looks back');
  assert.ok(settled.every(piece=>piece.grounded),'the old intact tower does not reappear at the end of the shot');
  assert.deepEqual(getEndingTowerPieces(getEndingFrame(0)),initial,'replay resets the same sampled structure');
  assert.deepEqual(getEndingTowerPieces(look),falling,'pause does not advance falling rubble');
  assert.deepEqual(getEndingTowerPieces(getEndingFrame(6.8,{reducedMotion:true})),falling,'reduced motion preserves the story event');
});

test('ending seeks have no private clocks and reduced motion fixes only the exterior camera',()=>{
  const initial=structuredClone(getEndingFrame(0));
  for(const time of[8.7,2.8,47,16,0,5.5,2.5]){
    const frame=getEndingFrame(time);
    assert.deepEqual(getEndingFrame(time),frame);
    const sample=value=>{const result=getEndingRepairer(value);return {...result,pose:{...result.pose,world:result.pose.world({x:6,y:9})}};};
    assert.deepEqual(sample(frame),sample(getEndingFrame(time)));
  }
  assert.deepEqual(getEndingFrame(0),initial);
  for(const time of[0,1.3,2.7,3.8,6.2,9.4]){
    const reduced=getEndingFrame(time,{reducedMotion:true});
    close(getEndingExteriorFraming(reduced,1280,720).focus,450);
    assert.deepEqual(reduced.actor,getEndingFrame(time).actor,'jump, impact, roll and look remain visible');
  }
  assert.ok(ENDING_SCENES.every((scene,index)=>index===0||scene.start===ENDING_SCENES[index-1].start+ENDING_SCENES[index-1].duration));
  close(ENDING_SCENES.at(-1).start+ENDING_SCENES.at(-1).duration,ENDING_DURATION);
});
