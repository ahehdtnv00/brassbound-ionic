import test from 'node:test';
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import { PhysicsWorld } from '../game-physics.js';
import { LEVELS } from '../levels.js';

test('every authored fatal pit produces one death, zero health and a disabled cable even during hit immunity',()=>{
  for(const level of LEVELS)for(const pit of level.hazards||[]) {
    const w=new PhysicsWorld(Matter,level,{runState:{hp:4,maxHp:5}});
    try {
      Matter.Body.setPosition(w.player,{x:pit.x,y:pit.y-pit.h/2-52});
      Matter.Body.setVelocity(w.player,{x:0,y:8});
      w.combat.grantInvulnerability(10);
      const events=[];let s=w.getState();
      for(let i=0;i<300&&!s.dead;i++){s=w.update(1/120);events.push(...s.events);}
      assert.equal(s.dead,true,`${level.id}/${pit.id} must be fatal`);
      assert.equal(s.combat.hp,0);assert.equal(s.death.source,'pit');
      assert.equal(events.filter(e=>e.type==='death').length,1);
      assert.equal(w.setGrapple(pit.x,pit.y-300),false);
      assert.equal(s.combat.attack,null);assert.equal(s.rope,null);
      const reset=w.reset({checkpoint:true});
      assert.equal(reset.dead,false);assert.equal(reset.death,null);
      assert.equal(reset.combat.hp,2.5,'lethal retry restores exactly half of max HP, including half hearts');
      assert.equal(reset.player.x,level.spawn.x,'death ignores every lantern and returns to this map entry');
    } finally {w.destroy();}
  }
});

test('falling outside the room and lethal contact use the same final state',()=>{
  for(const source of ['fall','contact']) {
    const w=new PhysicsWorld(Matter,{width:1000,height:900,spawn:{x:300,y:300},solids:[]},{runState:{hp:1,maxHp:5}});
    try {
      if(source==='fall') {Matter.Body.setPosition(w.player,{x:300,y:1000});w.update(1/120);}
      else w.combat.damagePlayer({damage:1,x:350,source:'defender'});
      const s=w.getState();assert.equal(s.dead,true);assert.equal(s.combat.hp,0);
      assert.ok(s.death);assert.equal(w.killPlayer('duplicate'),false);
    } finally {w.destroy();}
  }
});
