import { describe, it, expect } from 'vitest';
import { AetherfallGame, STEP } from '../src/game';
import { loadSave } from '../src/save';
import { createEnemy } from '../src/opponents';
import { dist, point, waveFor } from '../src/levels';
import { equip, stock } from '../src/progression';
import { grade, towerLayout, towerRoom } from '../src/challenges';
import type { EnemyKind, Mode, Drop } from '../src/types';

const date=new Date('2026-12-25T12:00Z');
const make=(index=0,mode:Mode='story')=>new AetherfallGame(loadSave(),index,mode,date,false,123);
function tick(g:AetherfallGame,n=1){for(let i=0;i<n;i++)g.advance(STEP,date)}
function tap(g:AetherfallGame,key:string){g.press(key);g.release(key)}
function enemy(g:AetherfallGame,kind:EnemyKind='warden',z=12){
  const e=createEnemy({...point(0,0,z),kind},0,5);
  e.cooldown=20;
  g.enemies.splice(0,g.enemies.length,e);
  return e;
}

describe('dynamic surroundings',()=>{
  it('lifts a gliding player only inside a column and stops draining energy',()=>{
    const g=make(), w=g.world.winds[0];
    Object.assign(g.player,point(w.x,1,w.z));
    g.ground=null;g.jumps=2;tick(g,7);g.velocity.y=-3;g.stamina=42;
    g.press('Space');tick(g,18);
    expect(g.player.y).toBeGreaterThan(1.5);
    expect(g.updraft).toBe(true);expect(g.stamina).toBe(42);
    g.release('Space');tick(g,30);
    expect(g.updraft).toBe(false);expect(g.velocity.y).toBeLessThan(0);
  });
  it.each([1,2])('warns, drops after 2.5s and returns four seconds later in zone %i',i=>{
    const g=make(i);
    g.enemies.length=0;
    const f=g.world.floors.find(f=>f.brittle)!;
    Object.assign(g.player,point(f.x,f.y,f.z));g.ground=f;
    tick(g);expect(f.steppedAt).toBeDefined();
    tick(g,149);expect(g.ground).toBe(f);
    tick(g);expect(f.active).toBe(false);expect(g.ground).toBeNull();
    tick(g,30);expect(f.y).toBeLessThan(f.base.y);
    tick(g,209);expect(f.active).toBe(false);
    tick(g);expect(f.active).toBe(true);expect(f.y).toBe(f.base.y);
  });
  it('breaks nearby armor only when ore actually breaks',()=>{
    const g=make();const n=g.world.nodes.find(n=>n.kind==='ore')!;
    const e=enemy(g);Object.assign(g.player,point(n.x,0,n.z));e.x=n.x-5;
    const distant=createEnemy({...point(-7,0,12),kind:'warden'},1,1);
    g.enemies.push(distant);
    tap(g,'KeyQ');tick(g,17);expect(e.stun).toBe(0);
    tap(g,'KeyQ');tick(g);expect(e.broken).toBeGreaterThan(3);expect(e.stun).toBeGreaterThan(1);
    expect(distant.stun).toBe(0);expect(g.events.some(v=>v.effect==='pulse')).toBe(true);
  });
  it('brakes at the open gate under sustained thumb input without trapping a sidestep',()=>{
    const g=make();
    g.enemies.forEach(e=>e.dead=true);
    g.world.nodes.forEach(n=>n.hp=0);
    g.ground=g.world.floors.find(f=>f.camp && f.z<g.world.portal.z+5)!;
    Object.assign(g.player,g.ground.camp);
    g.stick.z=1;tick(g,240);
    expect(g.interactionKey).toBe('KeyE');expect(g.falls).toBe(0);
    g.stick.z=0;g.stick.x=1;tick(g,20);
    expect(g.player.x).toBeGreaterThan(1);
  });
  it('keeps the 3-second gate trail separate from the open gate',()=>{
    const g=make(2);g.boss!.dead=true;tick(g);
    expect(g.guide).toBe(3);tick(g,179);expect(g.guide).toBeGreaterThan(0);
    tick(g,2);expect(g.guide).toBe(0);expect(g.ready).toBe(true);
  });
});
describe('combat information and equipment',()=>{
  it('equips only two owned relics and updates reach after a swap',()=>{
    const g=make(),s=g.save;
    expect(equip(s,'sky')).toBe(false);s.discovered=['sky','ember','crystal'];
    expect(equip(s,'sky')).toBe(true);equip(s,'ember');
    expect(equip(s,'crystal')).toBe(false);
    equip(s,'sky');equip(s,'crystal');g.refresh();expect(g.attributes.reach).toBeGreaterThan(2.5);
  });
  it('measures feather height, glide cost, last-second warning and aerial hang',()=>{
    const heights=[false,true].map(worn=>{
      const g=make();if(worn)g.save.equipped=['sky'];
      tap(g,'Space');tick(g,25);const y=g.player.y;tap(g,'Space');tick(g,25);
      return g.player.y-y;
    });
    expect(heights[1]/heights[0]).toBeCloseTo(1.15,2);
    const g=make();g.save.equipped=['sky'];g.stamina=8;
    g.ground=null;g.player.y=4;g.jumps=2;tick(g,7);g.stamina=8;g.velocity.y=-3;g.press('Space');
    tick(g,10);expect(g.stamina).toBeCloseTo(6.8);expect(g.glideWarning).toBe(true);
    expect(g.events.filter(v=>v.effect==='warning')).toHaveLength(1);
    g.release('Space');tap(g,'KeyQ');const y=g.player.y;tick(g,4);expect(g.player.y).toBe(y);
  });
  it('bounces a real shot exactly once without hitting its source again',()=>{
    const g=make();g.save.equipped=['crystal'];
    const e=enemy(g,'sentinel',10);e.stun=5;
    const other=createEnemy({...point(4,0,10),kind:'stalker'},1,5);other.stun=5;
    g.enemies.push(other);tap(g,'KeyR');tick(g,85);
    expect(e.maxHp-e.hp).toBe(34);expect(other.maxHp-other.hp).toBe(24);
    expect(g.bolts).toHaveLength(0);
  });
  it('perfect dodge ignites and deals follow-up damage, stats survive a checkpoint',()=>{
    const g=make();const e=enemy(g,'sentinel');g.save.equipped=['ember'];
    tap(g,'ShiftLeft');g.hurt(12);expect(g.dodges).toBe(1);expect(e.burn).toBe(3);
    const hp=e.hp;tick(g,83);expect(e.hp).toBeLessThan(hp);
    g.hurt(10);g.checkpoint();const h=new AetherfallGame(g.save,0,'story',date,true);
    expect([h.hits,h.dodges]).toEqual([1,1]);
  });
  it.each(['overload','haste','shield'] as Drop[])('picks up and consumes %s',kind=>{
    const g=make();g.drops.push({...g.player,kind,life:18});tick(g);
    expect(g.drops).toHaveLength(0);
    if(kind==='overload'){
      g.stamina=0;tap(g,'KeyR');tick(g);expect(g.bolts).toHaveLength(1);
      g.stamina=0;tap(g,'ShiftLeft');expect(g.dashTimer).toBeGreaterThan(0);
      g.press('KeyF');expect(g.charge).toBeGreaterThan(0);g.release('KeyF');tick(g,500);expect(g.overload).toBe(0);
    }else if(kind==='haste'){
      tap(g,'KeyQ');tick(g);expect(g.attackDuration).toBeCloseTo(.255/1.3);
      g.press('KeyF');tick(g,30);expect(g.charge).toBeCloseTo(.651);tick(g,580);expect(g.haste).toBe(0);
    }else{
      g.combo=4;g.hurt(15);expect(g.health).toBe(100);expect(g.combo).toBe(4);expect(g.shield).toBe(false);
      tick(g,45);g.hurt(15);expect(g.health).toBe(85);
    }
  });
  it('rolls all three loot kinds from actual kills across seeded runs',()=>{
    const seen=new Set<string>();
    for(let seed=0;seed<60;seed++){
      const g=new AetherfallGame(loadSave(),0,'story',date,false,seed*9999);
      const e=enemy(g,'stalker');e.hp=1;tap(g,'KeyQ');tick(g);
      g.drops.forEach(d=>seen.add(d.kind));
    }
    expect([...seen].sort()).toEqual(['haste','overload','shield']);
  });
  it('charges for supplies at max rank, skips overheal and interrupts windups',()=>{
    const g=make();const e=enemy(g);g.save.shards=90;g.save.xp=5000;g.refresh();
    stock(g.save,'heal');stock(g.save,'shock');expect(g.save.shards).toBe(0);
    tap(g,'Digit1');expect(g.save.supplies.heal).toBe(1);
    g.health=1;tap(g,'Digit1');expect(g.health).toBe(1+g.maxHealth/2);
    e.cooldown=0;tick(g);expect(e.action).not.toBeNull();
    tap(g,'Digit2');expect(e.action).toBeNull();expect(e.broken).toBe(4);
    expect(g.save.supplies).toEqual({heal:0,shock:0});expect(stock(g.save,'heal')).toBe(false);
  });
  it('teaches armor and lunge once and finds nearest usable heal at critical health',()=>{
    const g=make(),e=enemy(g);e.facing=Math.PI;
    g.press('KeyQ');tick(g,36);g.release('KeyQ');
    expect(g.notices.filter(n=>n.includes('[F]'))).toHaveLength(1);
    const s=enemy(g,'stalker');s.cooldown=0;tick(g,6);
    expect(g.notices.filter(n=>n.includes('红线'))).toHaveLength(1);
    g.health=29;const first=g.healing!;
    expect(first.kind).toBe('health');first.taken=true;
    expect(dist(g.player,g.healing!)).toBeGreaterThan(dist(g.player,first));
    g.health=30;expect(g.healing).toBeUndefined();
  });
  it('scores all four result grades with mistakes and positive actions',()=>{
    expect([0,5,10,16].map(h=>grade(h,0,0,0,0,35,1))).toEqual(['S','A','B','C']);
    expect(grade(5,5,0,0,15,35,1)).toBe('S');
  });
});
describe('enemy variants and challenge rules',()=>{
  it('enables veteran edge drift, ore protection and fast double shots only with the modifier',()=>{
    const g=make(0,'veteran');g.player.x=12.45;g.elapsed=1;
    expect(g.crosswind).toBeGreaterThan(1);
    const h=make(1,'veteran'),e=enemy(h);
    Object.assign(e,point(-6,0,11));expect(h.protectedByOre(e)).toBe(true);h.world.nodes[0].hp=0;
    expect(h.protectedByOre(e)).toBe(false);
    const s=enemy(g,'sentinel',6);s.x=12;s.cooldown=0;tick(g);
    expect(s.action!.duration).toBeLessThan(.55);
    tick(g,31);expect(g.bolts).toHaveLength(2);expect(g.bolts[1].delay).toBeGreaterThan(0);
  });
  it('gates both campaign exits, restores guardian phase and honors legacy open portals',()=>{
    for(const i of [0,1]){
      const g=make(i);
      g.world.nodes.forEach((n,k)=>{if(n.kind!=='ore'){n.hp=0;g.activated.push(k)}});
      for (const crystal of g.world.switches) crystal.hitAt=-1;
      expect(g.squad).toHaveLength(3);expect(g.ready).toBe(false);
      g.guardian!.hp=75;g.checkpoint();
      const h=new AetherfallGame(g.save,i,'story',date,true);
      expect(h.guardian?.phase).toBe(2);expect(h.ready).toBe(false);
      delete g.save.checkpoint!.guards;
      delete g.save.checkpoint!.switches;
      expect(new AetherfallGame(g.save,i,'story',date,true).ready).toBe(true);
    }
  });
  it('supports repeated extraction choices, strengthened fifth-wave bosses and bounded live rosters',()=>{
    const g=make(1,'daily');
    for(let w=1;w<=15;w++){
      expect(g.wave).toBe(w);expect(g.enemies.length).toBeLessThanOrEqual(9);
      if(w%5===0)expect(g.boss!.maxHp).toBeGreaterThan(420);
      g.enemies.forEach(e=>e.dead=true);tick(g);
      if(w%3===0){
        expect(g.ready).toBe(true);Object.assign(g.player,g.world.portal);tap(g,'KeyE');
        const old=g.multiplier;
        expect(g.choose(w===15?'exit':'next',date)).toBe(true);
        if(w<15)expect(g.multiplier).toBeGreaterThan(old);
      }else tick(g,145);
    }
    expect(g.finished).toBe(true);
    expect(g.save.daily.wave).toBe(15);expect(g.save.records.wave).toBe(15);
    expect(g.save.records.score).toBe(g.score);
    expect(waveFor(11,10000)).toHaveLength(9);
  });
  it('shuffles islands and offers without losing a shop, event or boss',()=>{
    const rooms=new Set(Array.from({length:4},(_,i)=>towerRoom(123,i+1)));
    expect(rooms).toEqual(new Set(['fight','event','shop','boss']));
    expect(towerLayout(42,1,'fight').floors).not.toEqual(towerLayout(5555,1,'fight').floors);
    const g=make(0,'tower');expect(new Set(g.offers).size).toBe(3);
    tick(g,40);expect(g.elapsed).toBe(0);expect(g.choose('invalid')).toBe(false);
    expect(g.choose(g.offers[0])).toBe(true);expect(g.choose(g.offers[1])).toBe(false);
    g.hurt(9999);tick(g,130);g.hurt(9999);expect(g.failed).toBe(true);
  });
  it('casts mirror crossfire and an expanding, jumpable shockwave',()=>{
    for(const jump of [true,false]){
      const g=make(2,'rush');const e=g.boss!;
      e.z=8;e.cooldown=0;tick(g);expect(e.action!.kind).toBe('prism');tick(g,71);
      expect(g.bolts.length).toBe(4);g.bolts.length=0;
      e.bossType='colossus';e.sequence=0;e.cooldown=0;tick(g,66);expect(g.hazards[0].shockwave).toBe(true);
      tick(g,20);if(jump)tap(g,'Space');tick(g,36);
      expect(g.health===100).toBe(jump);
    }
  });
});

describe('rush recovery, sanctuaries and collections',()=>{
  it('spawns a single reachable orb at each break, never on final victory',()=>{
    const g=make(2,'rush');
    for(let i=1;i<=3;i++){
      const boss=g.boss!;
      Object.assign(boss,{hp:1,phase:3,z:g.player.z-1.8,x:g.player.x,stun:5});
      g.health=20;
      tap(g,'KeyQ');tick(g);
      const available=g.world.items.filter(orb=>!orb.taken);
      expect(available).toHaveLength(i===3?0:1);
      if(i===3)break;
      expect(Math.abs(available[0].x)).toBeLessThanOrEqual(13);
      expect(Math.abs(available[0].z)).toBeLessThanOrEqual(16);
      expect(g.intermission).toBeGreaterThan(4);
      Object.assign(g.player,point(available[0].x,0,available[0].z));tick(g,10);
      expect(available[0].taken).toBe(true);
      expect(g.health).toBeGreaterThanOrEqual(75);
      tick(g,265);
    }
    expect(g.finished).toBe(true);
    expect(g.save.archives).toEqual(['phantom','colossus','boss']);
  });
  it('distinguishes offered and learned blessings and protects circular sanctuaries',()=>{
    const g=make(0,'tower');
    expect(g.save.blessingsSeen).toEqual(g.offers);
    const first=g.offers[0];g.choose(first);
    expect(g.save.blessingsTaken).toEqual([first]);
    for(const room of ['event','shop'] as const){
      g.world=towerLayout(0,2,room);g.room=room;g.enemies.length=0;
      expect(g.world.floors).toHaveLength(1);
      g.ground=g.world.floors[0];g.press('KeyD');tick(g,240);
      expect(Math.hypot(g.player.x,g.player.z)).toBeLessThan(19);
      expect(g.falls).toBe(0);
    }
  });
});
