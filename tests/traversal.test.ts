import { describe, expect, it } from 'vitest';
import { AetherfallGame, STEP } from '../src/game';
import { contains, dist, layout, point, ventCycle } from '../src/levels';
import { rushLayout, towerLayout } from '../src/challenges';
import { loadSave } from '../src/save';
import type { Point } from '../src/types';

function game(index:number) {
  const save=loadSave();
  save.level=2;
  return new AetherfallGame(save,index,'story',new Date(),false,25);
}
function tick(g:AetherfallGame,frames=1) {
  for(let i=0;i<frames;i++)g.advance(STEP);
}
function tap(g:AetherfallGame,key:string) {
  g.press(key);
  g.release(key);
}
function place(g:AetherfallGame,p:Point) {
  Object.assign(g.player,point(p.x,p.y,p.z));
  g.ground=g.world.floors.find(f=>contains(f,p)&&f.y===p.y)??null;
}
function resume(g:AetherfallGame) {
  g.checkpoint();
  return new AetherfallGame(loadSave(JSON.stringify(g.save)),g.index,'story',new Date(),true);
}

describe('world extents and checkpoint safety',()=>{
  it('contains every island, its full travel and the portal within each configured map',()=>{
    for(const w of [layout(0),layout(1),layout(2),layout(0,true),rushLayout(),
      ...(['fight','event','shop','boss'] as const).map((room,i)=>towerLayout(124,i+1,room))]){
      const {minX,minZ,maxX,maxZ}=w.bounds;
      for(const f of w.floors) {
        const x=f.w/2+Math.abs(f.travel),z=f.d/2+Math.abs(f.ferry??0);
        expect(f.x-x).toBeGreaterThanOrEqual(minX);
        expect(f.x+x).toBeLessThanOrEqual(maxX);
        expect(f.z-z).toBeGreaterThanOrEqual(minZ);
        expect(f.z+z).toBeLessThanOrEqual(maxZ);
      }
      for(const p of [w.portal,...w.items,...w.nodes,...w.foes,...w.pads,...w.vents,...w.pillars,
        ...w.secrets.flatMap(s=>[s.chest,s.tablet])]) {
        expect(w.floors.some(f=>contains(f,p)&&p.y===f.y),JSON.stringify(p)).toBe(true);
      }
    }
  });
  it('uses the same asymmetric limits for player, enemy movement, knockback and lunges',()=>{
    const g=game(0);
    g.world.bounds={minX:-31,maxX:33,minZ:-69,maxZ:17};
    const foe=g.enemies[0];
    foe.stun=1;
    Object.assign(foe,point(-32,0,-71));
    foe.knockback.z=-10;
    Object.assign(g.player,point(34,0,18));
    tick(g);
    expect([foe.x,foe.z,g.player.x,g.player.z]).toEqual([-31,-69,33,17]);
    foe.stun=0;
    foe.action={kind:'lunge',time:STEP,duration:.56,radius:1.55,at:point(45,0,-75)};
    tick(g);
    expect([foe.x,foe.z]).toEqual([33,-69]);
  });
  it.each([0,1,2])('resumes on stable ground after falling in region %i',index=>{
    const g=game(index);
    const camp=g.world.floors.find(f=>f.camp)!.camp!;
    Object.assign(g.player,camp);
    g.ground=null;
    tick(g);
    expect(g.safe).toEqual(camp);
    g.player.y=-5;
    tick(g);
    const h=resume(g);
    expect(h.falls).toBe(1);
    expect(h.player).toEqual(camp);
    expect(h.ground?.camp).toEqual(camp);
  });
  it.each([-.055,-.008,0,.043,.07])('brakes after 25m of sustained thumb input with drift %f',dx=>{
    const g=game(0);
    g.enemies.forEach(e=>e.dead=true);
    for (const n of g.world.nodes) n.hp=0;
    place(g,g.world.altar!);
    g.stick.x=dx;
    g.stick.z=1;
    for(let i=0;i<32;i++)g.advance(.25);
    expect(g.falls).toBe(0);
    expect(g.prompt).toContain('穿过星门');
    expect(dist(g.player,g.world.portal)).toBeLessThan(1);
    g.releaseInputs();
    tick(g,30);
    expect(g.interactionKey).toBe('KeyE');
    tap(g,'KeyE');
    expect(g.finished).toBe(true);
  });
});

describe('terrain mechanisms',()=>{
  it('requires lift and glide to climb the broken sky bridge',()=>{
    const g=game(0);
    g.enemies.length=0;
    g.world.nodes.slice(0,2).forEach(n=>n.hp=0);
    place(g,g.world.floors[1]);
    g.press('KeyW');
    tap(g,'Space');
    tick(g,22);
    tap(g,'Space');
    tick(g,135);
    expect(g.falls).toBe(1);
    expect(g.current).toBe(2);
  });
  it('distinguishes a direct energy bolt from melee, hostile fire and a ricochet',()=>{
    const g=game(1),s=g.world.switches[0],deck=g.world.floors.find(f=>f.bridge)!;
    g.enemies.forEach(e=>e.dead=true);
    place(g,s);
    tap(g,'KeyF');
    tick(g);
    place(g,point(0,2,-14));
    g.shoot(point(0,4,-40),s,100,false,24);
    g.shoot(g.player,s,100,true,24,0,g.enemies[0]);
    tick(g,60);
    expect(s.hitAt).toBeUndefined();
    expect(deck.active).toBe(false);
    expect(g.interactionKey).toBe('KeyR');
    tap(g,'KeyR');
    tick(g,10);
    expect(s.hitAt).toBeUndefined();
    tick(g,34);
    expect(s.hitAt).toBeDefined();
    expect(deck.active).toBe(false);
    expect(deck.descent).toBeGreaterThan(0);
    tick(g,50);
    expect(deck.active).toBe(true);
    expect(g.current).toBe(0);
    expect(g.safe).toEqual(point(0,0,14));
    expect(resume(g).world.floors.find(f=>f.bridge)?.active).toBe(true);
  });
  it('cannot skip resonance even by reaching all five veins first',()=>{
    const g=game(1);
    g.world.nodes.forEach((n,i)=>{
      if(n.kind==='night') {n.hp=0;g.activated.push(i)}
    });
    g.enemies.forEach(e=>e.dead=true);
    expect(g.ready).toBe(false);
    const h=resume(g);
    expect(h.ready).toBe(false);
    expect(h.objective.label).toBe('深渊回声');
    expect(h.world.floors.find(f=>f.bridge)?.active).toBe(false);
  });
  it('launches on contact, never loops on landing and re-arms after walking off',()=>{
    const g=game(1),pad=g.world.pads[0];
    place(g,pad);
    tick(g);
    expect(g.velocity.y).toBe(pad.speed);
    expect(g.ground).toBeNull();
    tick(g,52);
    expect(g.player.y-pad.y).toBeGreaterThan(7.9);
    tick(g,90);
    expect(g.ground).toBeTruthy();
    g.press('KeyD');tick(g,20);g.release('KeyD');
    g.press('KeyA');tick(g,19);
    expect(g.velocity.y).toBeGreaterThan(10);
  });
  it.each([1,2])('warns, erupts once, cools down and re-arms in zone %i',index=>{
    const g=game(index),vent=g.world.vents[0];
    g.enemies.length=0;
    place(g,vent);
    g.elapsed=vent.period-vent.offset+.01;
    tick(g,80);
    expect(ventCycle(vent,g.elapsed).phase).toBe('warning');
    expect(g.health).toBe(g.maxHealth);
    g.paused=true;
    tick(g,100);
    expect(ventCycle(vent,g.elapsed).phase).toBe('warning');
    g.paused=false;
    tick(g,66);
    expect(ventCycle(vent,g.elapsed).phase).toBe('eruption');
    expect(g.hits).toBe(1);
    tick(g,45);
    expect(ventCycle(vent,g.elapsed).phase).toBe('cooldown');
    expect(g.hits).toBe(1);
    tick(g,300);
    expect(g.hits).toBe(2);
  });
  it('uses solid columns to block bodies and shots until the archon smashes them',()=>{
    const g=game(2),c=g.world.pillars[0];
    const boss=g.boss!;
    g.enemies.splice(0,2);
    place(g,point(c.x,0,c.z+2));
    g.press('KeyW');
    tick(g,10);
    g.releaseInputs();
    expect(dist(g.player,c)).toBeGreaterThan(c.radius);
    const shoot=()=>g.shoot(point(c.x,1,c.z-3),point(c.x,1,c.z+2),14);
    shoot();
    tick(g,40);
    expect(g.hits).toBe(0);
    expect(g.bolts).toHaveLength(0);
    expect(c.broken).toBe(false);
    boss.action={kind:'slam',time:STEP,duration:.88,radius:4.7,at:point(c.x,0,c.z-4)};
    tick(g);
    expect(c.broken).toBe(true);
    expect(g.world.pillars.filter(p=>p.broken)).toHaveLength(1);
    expect(resume(g).world.pillars[0].broken).toBe(true);
    shoot();
    tick(g,40);
    expect(g.hits).toBe(1);
  });
});
