import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';

const level = (extra = {}) => ({ id:'combat-test', width:1600,height:1200,spawn:{x:200,y:550},solids:[{id:'floor',x:800,y:670,w:1600,h:100}], ...extra });
function advance(world,seconds,input={}) { const events=[];for(let n=0;n<Math.round(seconds*120);n++)events.push(...world.update(1/120,input).events);return events; }
function dummy(world,x=280,y=585,hp=8) {
 const body=Matter.Bodies.rectangle(x,y,40,70,{isStatic:true,isSensor:true});Matter.Composite.add(world.world,body);
 const target={body,hp,hits:[]};world.combat.addTarget({id:'dummy',body,onHit:(damage,hit)=>{target.hp-=damage;target.hits.push(hit);return true;}});return target;
}

test('a buffered wrench press makes one material strike; holding attack repeats only after its recovery',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  const target=dummy(world);advance(world,.5);
  world.update(0,{attackPressed:true});const first=advance(world,.3);
  assert.equal(target.hp,7);assert.equal(first.filter(e=>e.type==='playerAttack').length,1);
  advance(world,.5);assert.equal(target.hp,7,'the queued input is spent once');
  const repeated=advance(world,.9,{attack:true});
  assert.equal(repeated.filter(e=>e.type==='playerAttack').length,3);assert.equal(target.hp,4);
  assert.ok(target.hits.every(hit=>hit.kind==='melee'));
 }finally{world.destroy();}
});

test('a wrench has direction, finite physical reach, and cannot hit through a solid wall',()=>{
 for(const kind of ['behind','far','wall']){
  const extra=kind==='wall'?{solids:[...level().solids,{id:'wall',x:240,y:540,w:20,h:160}]}:{};
  const world=new PhysicsWorld(Matter,level(extra));try{
   const target=dummy(world,kind==='behind'?130:kind==='far'?400:280);advance(world,.5);advance(world,1,{attack:true});assert.equal(target.hp,8,kind);
  }finally{world.destroy();}
 }
});

test('the brief wrench parry reverses a real incoming cog into its owner and causes reflected damage',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  const target=dummy(world,420,585);advance(world,.5);
  world.combat.spawnProjectile({ownerId:'dummy',x:325,y:590,vx:-320,vy:0,r:9,kind:'cog',reflectable:true});
  const events=advance(world,.6,{attackPressed:true});
  assert.equal(events.filter(e=>e.type==='parry').length,1);assert.equal(world.combat.hp,5);
  assert.equal(target.hp,6);assert.equal(target.hits[0].kind,'reflected');assert.equal(world.combat.projectiles.length,0);
 }finally{world.destroy();}
});

test('holding a completed parry animation does not grant permanent projectile immunity',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  advance(world,.5);world.update(1/120,{attackPressed:true});
  world.combat.spawnProjectile({ownerId:'hostile',x:430,y:590,vx:-320,vy:0,r:9,kind:'cog'});
  const events=advance(world,1,{attackPressed:true});
  assert.equal(events.filter(e=>e.type==='parry').length,0);assert.equal(world.combat.hp,4);
  assert.equal(events.filter(e=>e.type==='playerHit').length,1);
 }finally{world.destroy();}
});

test('a dodge blocks every grapple entry until it ends, grants brief immunity, and respects a wall',()=>{
 const world=new PhysicsWorld(Matter,level({anchors:[{id:'ring',x:200,y:300}],solids:[...level().solids,{id:'wall',x:350,y:540,w:20,h:160}]}));try{
  advance(world,.5);const start=world.player.position.x;
  assert.equal(world.setGrapple(200,300),true,'the ring is physically reachable before dodging');
  world.update(1/120,{dashPressed:true,move:1});
  assert.equal(world.getState().combat.dash.active,true);assert.equal(world.combat.damagePlayer({x:250,source:'fixture'}),false);
  assert.equal(world.rope,null,'starting a dodge releases its previous cable');
  assert.equal(world.setGrapple(200,300),false,'manual mouse, keyboard and touch casts share the same dodge guard');
  assert.equal(world.rope,null);
  advance(world,.2,{move:1});
  assert.ok(world.player.position.x>start+90);assert.ok(world.player.position.x<324,'fixed contact steps stop the dash at the wall');
  assert.equal(world.getState().combat.dash.active,false);assert.ok(world.getState().combat.dash.cooldown>.4);
  assert.equal(world.setGrapple(200,300),true,'a new cast is allowed once the physical dodge ends, even during cooldown');
  world.releaseGrapple();
  advance(world,.1);assert.equal(world.combat.damagePlayer({x:350,source:'fixture'}),true);assert.equal(world.combat.hp,4);
 }finally{world.destroy();}
});

test('an air dodge cannot be chained into repeated flight before landing',()=>{
 const world=new PhysicsWorld(Matter,level({spawn:{x:200,y:0}}));try{
  const first=world.update(1/120,{dashPressed:true,move:1});assert.ok(first.events.some(e=>e.type==='playerDash'));
  advance(world,.75);assert.equal(world.grounded,false);
  const second=world.update(1/120,{dashPressed:true,move:-1});
  assert.equal(second.events.some(e=>e.type==='playerDash'),false);assert.equal(second.combat.dash.ready,false);
  advance(world,1);assert.equal(world.grounded,true);assert.equal(world.getState().combat.dash.ready,true);
 }finally{world.destroy();}
});

test('shared health has hit immunity; a lantern saves current HP without healing, and a retry restores that snapshot',()=>{
 const world=new PhysicsWorld(Matter,level({checkpoints:[{id:'lamp',x:500,y:565,w:70,h:110}]}));try{
  advance(world,.5);assert.equal(world.combat.damagePlayer({x:300,source:'fixture'}),true);
  assert.equal(world.combat.damagePlayer({x:300,source:'fixture'}),false);assert.equal(world.combat.hp,4);
  for(let frame=0;frame<5*120&&!world.checkpoint&&!world.dead;frame++)world.update(1/120,{move:1});
  assert.equal(world.checkpoint?.id,'lamp');assert.equal(world.combat.hp,4);
  advance(world,.9);world.combat.damagePlayer({x:800,source:'fixture'});assert.equal(world.combat.hp,3);
  const reset=world.reset({checkpoint:true});assert.equal(reset.combat.hp,4);assert.equal(reset.player.hp,4);assert.ok(Math.abs(reset.player.x-500)<.001);
 }finally{world.destroy();}
});

test('physical projectiles stop at stage solids and expire without leaving Matter bodies behind',()=>{
 const world=new PhysicsWorld(Matter,level({solids:[...level().solids,{id:'wall',x:450,y:540,w:25,h:160}]}));try{
  advance(world,.5);const baseline=Matter.Composite.allBodies(world.world).length;
  world.combat.spawnProjectile({x:600,y:580,vx:-600,vy:0,r:8,ttl:2});
  advance(world,1);assert.equal(world.combat.hp,5);assert.equal(world.combat.projectiles.length,0);
  world.combat.spawnProjectile({x:900,y:200,vx:50,vy:0,r:8,ttl:.3});advance(world,.5);
  assert.equal(Matter.Composite.allBodies(world.world).length,baseline);
 }finally{world.destroy();}
});

test('a held wrench cycles three swings, preserves one damage per hit, and resets after a pause',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  const target=dummy(world);advance(world,.5);
  const attacks=advance(world,.9,{attack:true}).filter(event=>event.type==='playerAttack');
  assert.deepEqual(attacks.map(event=>event.combo),[1,2,3]);
  assert.deepEqual(attacks.map(event=>event.style),['swing','backhand','overhead']);
  assert.ok(attacks[2].power>attacks[0].power);
  assert.equal(target.hp,5,'a stronger third shove does not multiply the HP damage or bypass boss hit budgets');
  assert.deepEqual(target.hits.map(hit=>hit.combo),[1,2,3]);
  advance(world,.8);
  const next=advance(world,.12,{attackPressed:true}).find(event=>event.type==='playerAttack');
  assert.equal(next.combo,1);
 }finally{world.destroy();}
});

test('mouse attack direction can face behind movement without altering keyboard attack direction',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  const target=dummy(world,130);advance(world,.5);
  const mouse=advance(world,.12,{move:1,attackPressed:true,attackFacing:-1});
  assert.equal(mouse.find(event=>event.type==='playerAttack').facing,-1);
  assert.equal(target.hp,7,'the physical wrench hits the side selected by the pointer');
  advance(world,.5);
  const keyboard=advance(world,.12,{move:1,attackPressed:true});
  assert.equal(keyboard.find(event=>event.type==='playerAttack').facing,1);
 }finally{world.destroy();}
});

test('holding through a three-swing combo does not renew the fresh-press reflection window',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  advance(world,.5);advance(world,.4,{attack:true});
  world.combat.spawnProjectile({ownerId:'hostile',x:310,y:590,vx:-320,vy:0,r:9,kind:'cog'});
  const events=advance(world,.55,{attack:true});
  assert.equal(events.some(event=>event.type==='parry'),false);
  assert.equal(world.combat.hp,4);
 }finally{world.destroy();}
});

test('a released click buffered during recovery retains its chosen direction until it starts',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  const target=dummy(world,130);advance(world,.5);
  advance(world,.1,{attackPressed:true,attackFacing:1});
  world.update(1/120);
  world.update(1/120,{attackPressed:true,attackFacing:-1});
  const released=advance(world,.4);
  assert.equal(released.find(event=>event.type==='playerAttack').facing,-1);
  assert.equal(target.hp,7,'release frames do not erase the buffered attack direction');
  const held=advance(world,.6,{attack:true,attackFacing:1});
  assert.ok(held.filter(event=>event.type==='playerAttack').every(event=>event.facing===1),'continued held attacks follow the current pointer direction');
 }finally{world.destroy();}
});

test('clearing a buffered click also clears its aim without changing an in-progress swing',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  advance(world,.5);
  world.update(1/120,{attackPressed:true,attackFacing:1});
  world.update(1/120);
  world.update(1/120,{attackPressed:true,attackFacing:-1});
  world.combat.clearInputState();
  assert.equal(world.combat.attack.facing,1);
  assert.equal(advance(world,.5).some(event=>event.type==='playerAttack'),false);
  const next=advance(world,.1,{attackPressed:true});
  assert.equal(next.find(event=>event.type==='playerAttack').facing,1,'a later keyboard attack does not inherit a cancelled pointer click');
 }finally{world.destroy();}
});

test('pointer cancellation removes a waiting mouse click while preserving the active swing',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  advance(world,.5);
  world.update(1/120,{attackPressed:true,attackFacing:1});
  world.update(1/120);
  world.update(1/120,{attackPressed:true,attackFacing:-1});
  const active=world.combat.attack, cooldown=world.combat.attackCooldown;
  assert.equal(world.combat.cancelQueuedPointerAttack(),true);
  assert.equal(world.combat.attack,active);
  assert.equal(world.combat.attackCooldown,cooldown);
  assert.equal(advance(world,.5).some(event=>event.type==='playerAttack'),false);
 }finally{world.destroy();}
});

test('pointer cancellation preserves a waiting keyboard attack',()=>{
 const world=new PhysicsWorld(Matter,level());try{
  advance(world,.5);
  world.update(1/120,{attackPressed:true,attackFacing:1});
  world.update(1/120);
  world.update(1/120,{attackPressed:true});
  assert.equal(world.combat.cancelQueuedPointerAttack(),false);
  const events=advance(world,.5).filter(event=>event.type==='playerAttack');
  assert.equal(events.length,1);
  assert.equal(events[0].facing,1);
 }finally{world.destroy();}
});
