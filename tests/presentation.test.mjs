import test from 'node:test';
import assert from 'node:assert/strict';
import {GameRenderer, getCinematicActor, getCinematicFraming} from '../game-renderer.js';

function stage() {
  const calls=[];
  const ctx=new Proxy({globalAlpha:1,measureText:text=>({width:String(text).length*8})},{get:(target,key)=>key in target?target[key]:(...args)=>calls.push([key,...args])});
  const r=new GameRenderer({getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:1280,height:720})});
  return {r,calls};
}

test('a concealed sequence shows its two diagrammatic constraints without floating prose',()=>{
  const {r,calls}=stage(), glyphs=[];
  const clue={kind:'sequence',x:300,y:450,sequenceId:'lock',order:['III','I','II'],concealOrder:true,orderingHints:{before:['III','I'],last:'II'},prompt:'I보다 III가 먼저 · II는 마지막'};
  r.setLevel({id:'rule',width:1600,height:900,spawn:{x:300,y:570},puzzleClues:[clue]});
  r._glyph=(...args)=>glyphs.push(args);
  r._puzzleClues({player:{x:300,y:570},sequenceLocks:[{id:'lock',progress:1,complete:false}],levers:[]});
  assert.deepEqual(glyphs.map(call=>call[0]),['III','right','I','II'],'the board shows a relative-order clue and the final slot, not a complete answer row');
  assert.notEqual(glyphs[0][2],glyphs[3][2],'the last slot belongs to a separate row');
  assert.ok(calls.filter(call=>call[0]==='strokeRect').length>=3,'empty slots make the last-item rule visible');
  assert.equal(calls.some(call=>call[0]==='fillText'&&call[1]===clue.prompt),false,'the explanation no longer floats over the stage');
});

test('arrival cards appear once per area and revisiting a side room does not replay them',()=>{
  const {r}=stage(),a={id:'a',name:'운송로',width:1600,height:900},b={id:'b',name:'옆 정비실',width:1000,height:900};
  r.setLevel(a);assert.equal(r.arrival.name,'운송로');
  r.setLevel(b);assert.equal(r.arrival.name,'옆 정비실');
  r.setLevel(a);assert.equal(r.arrival,null);
  r.resetPresentation();r.setLevel(a);assert.equal(r.arrival.name,'운송로');
});

test('an encounter reveal includes its usable mechanic and the heart name waits for its actual emergence',()=>{
  const {r,calls}=stage();
  r._encounterName({enemies:[{intro:{active:true,headline:'운송감독관',mechanic:'화물로 돌진을 막으세요.',progress:.4}}]});
  assert.ok(calls.some(call=>call[0]==='fillText'&&call[1]==='화물로 돌진을 막으세요.'));
  calls.length=0;r._encounterName({boss:{stage:'hatching',transitionProgress:.3}});
  assert.equal(calls.filter(call=>call[0]==='fillText').length,0);
  r._encounterName({boss:{stage:'hatching',transitionProgress:.8}});
  assert.ok(calls.some(call=>call[0]==='fillText'&&call[1]==='초침'));
});

test('weak point rings count down with the authoritative exposure window',()=>{
  const {r,calls}=stage();r.level={width:1600,height:900};r._keyCue=()=>{};r._glyph=()=>{};
  const target={miniboss:true,active:true,vulnerable:true,kind:'observer',x:300,y:400,cue:{progress:.75,weakPoint:{x:300,y:400,r:24}}};
  r._enemyWeakPoints([target]);
  const arcs=calls.filter(call=>call[0]==='arc');
  assert.equal(arcs.at(-1)[5],Math.PI,'three quarters of the ring remain at 75% exposure');
  calls.length=0;r._enemyWeakPoints([{...target,vulnerable:false}]);
  assert.equal(calls.filter(call=>call[0]==='arc').length,0,'armoured targets must not advertise a damage window');
});

test('the pressure panel uses the measured value and distinguishes low pressure from an open exhaust',()=>{
  const {r,calls}=stage();
  const clue={kind:'pressure',x:300,y:400,pressureId:'tank',prompt:'유입은 채우고, 배기는 뺍니다.'};
  r.setLevel({id:'pressure',width:1600,height:900,spawn:{x:300,y:570},puzzleClues:[clue]});
  const circuit={id:'tank',pressure:28,safeMin:40,safeMax:70,status:'low',progress:0};
  const state={player:{x:300,y:570},pressureCircuits:[circuit],levers:[],doors:[]};
  r._puzzleClues(state);
  assert.ok(calls.some(call=>call[0]==='fillText'&&call[1].includes('압력 28 / 100')));
  assert.ok(calls.some(call=>call[0]==='fillText'&&call[1].includes('유입을 열어 채우세요')));
  calls.length=0;
  r._puzzleClues({...state,pressureCircuits:[{...circuit,pressure:54,status:'venting',exhaustOpen:true,powerOpen:true}]});
  assert.ok(calls.some(call=>call[0]==='fillText'&&call[1].includes('배기로 새고 있어요')));
  assert.equal(calls.some(call=>call[0]==='fillText'&&call[1].includes('동력 연결')),false,'safe pressure with an open bypass must not advertise success');
  calls.length=0;r.canvasRect={width:568,height:320};r.touchControls=true;
  r._puzzleClues(state);
  assert.ok(calls.some(call=>call[0]==='fillText'&&call[1].includes('압력 28 / 100')));
  assert.equal(calls.some(call=>call[0]==='fillText'&&call[1]===clue.prompt),false,'the duplicate paragraph must not cover the meter on a short mobile display');
});

test('cinematic arrivals finish at the authoritative actor and preserve its footprint',()=>{
  const player={x:250,y:597}, scene={id:'arrival',actorId:'guardian',stage:'arrival',progress:0};
  for(const kind of ['warden','observer']) {
    const actor={id:'guardian',kind,x:640,y:570,w:156,h:100,facing:-1};
    const before=structuredClone(actor);
    const first=getCinematicActor(actor,scene,player);
    assert.equal(first.w,actor.w);assert.equal(first.h,actor.h);
    assert.ok(first.x>actor.x,'the actor approaches from its own side');
    if(kind==='warden')assert.equal(first.y,actor.y,'boots stay on the physical floor');
    else assert.ok(first.y<actor.y,'the flying guardian descends into its real position');
    for(const stage of ['arrival','dialogue','release']) {
      const end=getCinematicActor(actor,{...scene,stage,progress:1},player);
      assert.equal(end.x,actor.x);assert.equal(end.y,actor.y);
    }
    const reduced=getCinematicActor(actor,scene,player,true);
    assert.equal(reduced.x,actor.x);assert.equal(reduced.y,actor.y);
    assert.deepEqual(actor,before,'presentation must not move the simulation');
  }
});

test('wide and portrait dialogue shots contain both actors above the subtitle area',()=>{
  const player={x:250,y:597}, guardian={id:'g',x:640,y:570,w:156,h:100};
  for(const width of [1280,333]) {
    for(const boss of [false,true]) {
      const actor=boss?{id:'g',stage:'intro',x:900,y:350,w:560,h:540}:guardian;
      const state={player,cinematic:{actorId:'g',focus:actor},enemies:boss?[]:[actor],boss:boss?actor:null};
      const shot=getCinematicFraming(state,width,720,{width:1800});
      const sx=x=>(x-shot.x)*shot.zoom,sy=y=>(y-shot.y)*shot.zoom;
      assert.ok(sx(player.x-18)>=0&&sx(player.x+18)<=width);
      assert.ok(sx(actor.x-actor.w/2)>=0&&sx(actor.x+actor.w/2)<=width);
      assert.ok(sy(player.y+23)<720*.69);
      assert.ok(sy(actor.y+actor.h/2)<=720*.69);
      assert.ok(sy(actor.y-actor.h/2)>720*.04,'the top bar does not cover the actor');
    }
  }
});

test('cinematic camera advances continuously, converts pointer space, and returns after a skip',()=>{
  const {r}=stage();
  r.setLevel({id:'shot',width:2200,height:900,spawn:{x:300,y:597}});
  const player={x:300,y:597,grounded:true},enemy={id:'g',x:760,y:570,w:156,h:100};
  r.snapTo(player);const entry={...r.camera};
  const scene={id:'g-intro',actorId:'g',stage:'arrival',progress:0,focus:enemy,lineIndex:0};
  const state={player,enemies:[enemy],cinematic:scene};r.lastState=state;
  r._follow(player,1/60);assert.deepEqual(r.camera,entry);
  scene.progress=.5;r._follow(player,1/60);
  const halfway={...r.camera};assert.notEqual(halfway.y,entry.y);
  scene.progress=1;r._follow(player,1/60);
  const shot=getCinematicFraming(state,r.width,r.height,r.level);
  assert.ok(Math.abs(r.camera.x-shot.x)<1e-8);assert.ok(Math.abs(r.camera.zoom-shot.zoom)<1e-8);
  const point=r.toWorld(400,220);
  assert.ok(Math.abs((point.x-r.camera.x)*r.camera.zoom-400)<1e-8);
  assert.ok(Math.abs((point.y-r.camera.y)*r.camera.zoom-220)<1e-8);
  state.cinematic=null;r._follow(player,1/60);
  assert.ok(Math.abs(r.camera.zoom-1)>1e-4,'skipping must not cut the zoom on one frame');
  r._follow(player,.5);assert.equal(r.camera.zoom,1);assert.equal(r.cinematicShot,null);
});

test('dialogue replaces old encounter cards and free hand gestures keep the feet planted',()=>{
  const {r,calls}=stage();
  const player={x:300,y:597,w:36,h:50,vx:0,vy:0,grounded:true,facing:1};
  r.lastState={player,combat:{}};
  const idle=r._playerJointPose(player,null);
  const cinematic={id:'talk',stage:'dialogue',progress:1,speaker:'수리공',focus:{x:700,y:430},actorId:'g'};
  r.lastState={player,cinematic,combat:{}};r.cinematicShot={weight:1,lineAge:.5};
  const reply=r._playerJointPose(player,null);
  assert.deepEqual(reply.hip,idle.hip);assert.deepEqual(reply.feet,idle.feet);
  assert.notDeepEqual(reply.arms,idle.arms);assert.ok(Number.isFinite(reply.headAngle));
  r._encounterName({cinematic,enemies:[{intro:{active:true,headline:'old card',progress:.5}}]});
  r._worldCaption('duplicate',400,400,{force:true});
  assert.equal(calls.filter(call=>call[0]==='fillText').length,0);
  r.reducedMotion=true;
  assert.deepEqual(r._playerJointPose(player,null).arms,idle.arms);
});

test('skipping halfway through an arrival continues its actor pose without a cut or darker flash',()=>{
  const {r}=stage(),player={x:300,y:597,grounded:true};
  const actor={id:'g',kind:'warden',x:760,y:578,w:104,h:84};
  r.setLevel({id:'skip',width:2200,height:900,spawn:player});r.snapTo(player);
  const scene={id:'g-intro',kind:'warden',actorId:'g',stage:'arrival',progress:.3,focus:actor,lineIndex:0};
  r.lastState={player,enemies:[actor],cinematic:scene};r._follow(player,1/60);
  const before=getCinematicActor(actor,r._stagedCinematic(),player),weight=r.cinematicShot.weight;
  scene.stage='release';scene.progress=0;r._follow(player,1/60);
  const after=getCinematicActor(actor,r._stagedCinematic(),player);
  assert.equal(after.x,before.x);assert.equal(after.y,before.y);
  assert.equal(r.cinematicShot.weight,weight);
  scene.progress=1;r._follow(player,1/60);
  assert.equal(getCinematicActor(actor,r._stagedCinematic(),player).x,actor.x);
  assert.equal(r.camera.zoom,1);
});

test('reduced motion holds a single composed shot throughout arrival',()=>{
  const {r}=stage(),player={x:300,y:597,grounded:true};
  const actor={id:'g',x:760,y:500,w:156,h:100};
  r.setLevel({id:'quiet',width:2200,height:900,spawn:player});r.reducedMotion=true;
  const scene={id:'g-intro',actorId:'g',stage:'arrival',progress:0,focus:actor,lineIndex:0};
  r.lastState={player,enemies:[actor],cinematic:scene};r._follow(player,1/60);
  const first={...r.camera};scene.progress=.5;r._follow(player,1/60);
  assert.deepEqual(r.camera,first);scene.progress=1;r._follow(player,1/60);assert.deepEqual(r.camera,first);
});
