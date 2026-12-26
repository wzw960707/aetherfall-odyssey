import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { AetherfallGame, BOSS_INTRO_SECONDS, DPS_WINDOW, STEP } from '../src/game';
import { contains, dist, point, rimRadius, type LandmarkKind } from '../src/levels';
import { loadSave, readBackup } from '../src/save';
import { palettes, shopPrices, towerLayout, towerRoom, type Room } from '../src/challenges';
import { affixes, archiveIds, archonIds, bestiary, blessings, bossNames, bossSubtitles, duos,
  fullCollection, masterTitle, resonances, type Blessing } from '../src/progression';
import { masterAura } from '../src/models';
import { introShot } from '../src/view';
import { panel } from '../src/menus';

const tick=(g:AetherfallGame,n=1)=>{for(let i=0;i<n;i++)g.advance(STEP);};
function tap(g:AetherfallGame,key='KeyE') {
  g.press(key);
  g.release(key);
}
function approach(g:AetherfallGame,kind:LandmarkKind) {
  const l=g.world.landmarks.find(l=>l.kind===kind)!;
  Object.assign(g.player,point(l.x,0,l.z+1.6));
  return l;
}
function tower() {
  return new AetherfallGame(loadSave(),0,'tower',new Date(),false,146);
}
// Advance via the same blessing and gate inputs as a live run. Combat itself
// is exercised by the continuous campaign and tower walkthroughs in routes.
function reach(room:Room) {
  const g=tower();
  for(let depth=1;depth<=5;depth++){
    expect(g.choose(g.offers[0])).toBe(true);
    if(g.room===room) return g;
    if(g.station) {
      approach(g,'well');
      tap(g);tap(g);
    } else {
      g.enemies.forEach(e=>e.dead=true);
      tick(g);
    }
    Object.assign(g.player,g.world.portal);
    tap(g);
    expect(g.choose('next')).toBe(true);
  }
  throw Error('Room not reached: '+room);
}

describe('physical tower floors',()=>{
  it('keeps every layout, sky and light distinct and every exit supported',()=>{
    const rooms=new Set(Array.from({length:8},(_,i)=>towerRoom(146,i+1)));
    expect(rooms).toEqual(new Set(['fight','elite','shop','event','boss']));
    const worlds=[...rooms].map(room=>towerLayout(146,4,room));
    expect(new Set(worlds.map(w=>JSON.stringify(w.floors))).size).toBe(5);
    for(const key of ['sun','zenith','horizon','accent'] as const)
      expect(new Set([...rooms].map(room=>palettes[room][key])).size).toBe(5);
    for(const w of worlds) {
      for(const p of [point(0,0,14),w.portal,...w.landmarks,...w.pillars,...w.items,...w.foes,...w.nodes])
        expect(w.floors.some(f=>contains(f,p)&&f.y===p.y)).toBe(true);
    }
    const fight=towerLayout(9,1,'fight');
    expect(fight.floors.some(f=>f.brittle)).toBe(true);
    expect(fight.winds.length).toBeGreaterThan(0);
    const boss=reach('boss');
    expect(boss.world.arena!.radius).toBeGreaterThan(10);
    expect(boss.boss?.bossType).toBe('phantom');
    expect(boss.world.pillars.length).toBe(4);
  });
  it('confines shoppers to the actual eight edges, not the circumscribing circle',()=>{
    const g=reach('shop'), floor=g.ground!;
    expect(floor.sides).toBe(8);
    const a=Math.PI/8;
    const p=point(18.8*Math.sin(a),0,18.8*Math.cos(a));
    expect(contains(floor,p)).toBe(false);
    Object.assign(g.player,p);
    tick(g);
    expect(dist(g.player,floor)).toBeCloseTo(rimRadius(floor,p)-.65);
    expect(g.falls).toBe(0);
  });
  it('sells three distinct items directly, once each, at the displayed price',()=>{
    const g=reach('shop');
    const merchant=g.world.landmarks.find(l=>l.kind==='merchant')!;
    expect(dist(merchant,g.ground!)).toBe(0);
    g.save.shards=200;
    tap(g);
    expect(g.save.shards).toBe(200);
    expect(g.decision).toBeUndefined();
    for(const kind of ['heal','shock','blessing'] as const) {
      const l=approach(g,kind), old=g.save.shards;
      const n=g.blessings[g.bonusBlessing!]??0;
      expect(g.interactionKey).toBe('KeyE');
      expect(g.prompt).toContain(shopPrices[kind]+' 星屑');
      expect(g.prompt).toContain(g.landmarkName(l));
      tap(g);tap(g);
      expect(g.save.shards).toBe(old-shopPrices[kind]);
      if(kind==='blessing') expect(g.blessings[g.bonusBlessing!]).toBe(n+1);
      else expect(g.save.supplies[kind]).toBe(1);
      expect(l.used).toBe(true);
      expect(g.prompt).toContain('售罄');
      expect(g.decision).toBeUndefined();
      expect(g.ready).toBe(true);
    }
  });
  it('denies insufficient funds and full inventory and allows walking away or leaving for free',()=>{
    const g=reach('shop'),l=approach(g,'heal');
    g.save.shards=20;tap(g);
    expect(g.save.shards).toBe(20);
    g.save.shards=30;g.save.supplies.heal=99;tap(g);
    expect(g.save.shards).toBe(30);
    expect(l.used).toBeFalsy();
    approach(g,'well');tap(g);
    expect(g.modalDecision).toBe(false);
    approach(g,'shock');tick(g);
    expect(g.decision).toBeUndefined();
    approach(g,'well');tap(g);tap(g);
    expect(g.ready).toBe(true);
    expect(g.save.shards).toBe(30);
  });
  it('trades health for the named blessing on the left, rejects lethal offerings and locks the other statue',()=>{
    const g=reach('event');
    const l=approach(g,'offering');
    expect(l.x).toBeLessThan(0);
    expect(g.prompt).toContain(blessings[g.bonusBlessing!][0]);
    const n=g.blessings[g.bonusBlessing!]??0;
    g.health=25;tap(g);
    expect(g.eventBranch).toBeUndefined();
    g.health=g.maxHealth;tap(g);tap(g);
    expect(g.maxHealth-g.health).toBe(25);
    expect(g.blessings[g.bonusBlessing!]).toBe(n+1);
    expect(g.eventBranch).toBe('offering');
    approach(g,'chest');tap(g);
    expect(g.enemies).toHaveLength(0);
    expect(g.ready).toBe(true);
    expect(g.decision).toBeUndefined();
  });
  it('summons one chest mimic on the right and requires its defeat before climbing',()=>{
    const g=reach('event');
    expect(approach(g,'chest').x).toBeGreaterThan(0);
    tap(g);tap(g);
    approach(g,'well');tap(g);tap(g);
    approach(g,'offering');tap(g);
    expect(g.eventBranch).toBe('chest');
    expect(g.decision).toBeUndefined();
    expect(g.enemies.map(e=>e.kind)).toEqual(['mimic']);
    expect(g.ready).toBe(false);
    const old=g.save.shards;
    g.damageEnemy(g.enemies[0],999);
    tick(g,10);
    expect(g.save.archives).toContain('mimic');
    expect(g.save.shards-old).toBeGreaterThanOrEqual(80);
    expect(g.ready).toBe(true);
  });
  it('combines two live veteran affixes with destructible cover, ore shields and raised flanks',()=>{
    const g=reach('elite');
    expect(g.wave).toBe(5);
    expect(new Set(g.affixes)).toEqual(new Set(['shell','rapid']));
    expect(g.save.affixesSeen).toEqual(g.affixes);
    expect(g.world.floors.some(f=>f.lift)).toBe(true);
    expect(g.world.pillars).toHaveLength(6);
    const target=g.enemies.find(e=>e.kind==='sentinel')!;
    expect(g.protectedByOre(target)).toBe(true);
    g.world.nodes.forEach(n=>n.hp=0);
    expect(g.protectedByOre(target)).toBe(false);
    const c=g.world.pillars[0];
    g.smashCover(c,1);
    expect(c.broken).toBe(true);
    expect(new Set(g.world.foes.map(f=>f.kind))).toEqual(new Set(['warden','weaver','sniper','sentinel','crawler','tempest']));
  });
});

describe('sanctuary training',()=>{
  it('opens only the nearby chart or forge and preserves the campaign checkpoint',()=>{
    const save=loadSave();
    new AetherfallGame(save,0).checkpoint();
    const before=structuredClone(save.checkpoint);
    const g=new AetherfallGame(save,0,'hub');
    tap(g);
    expect(g.hubPanel).toBeUndefined();
    g.press('KeyW');tick(g,22);g.release('KeyW');
    expect(g.prompt).toContain('星图台');
    tap(g);
    expect(g.hubPanel).toBe('map');
    expect(panel('map',save,g,'')).toContain('data-menu="trials"');
    approach(g,'forge');tap(g);
    expect(g.hubPanel).toBe('upgrade');
    expect(g.ready).toBe(false);
    g.checkpoint();
    expect(save.checkpoint).toEqual(before);
  });
  it('keeps a bounded rolling hit sum, expires old hits and freezes it on pause',()=>{
    const g=new AetherfallGame(loadSave(),0,'hub');
    g.damageEnemy(g.dummy!,20);tick(g,120);
    g.damageEnemy(g.dummy!,30);
    expect(g.trainingDps).toBe(50/DPS_WINDOW);
    expect(g.lastTrainingHit).toBe(30);
    g.paused=true;tick(g,400);
    expect(g.trainingDps).toBe(50/DPS_WINDOW);
    g.paused=false;tick(g,210);
    expect(g.trainingDps).toBe(30/DPS_WINDOW);
    tick(g,120);
    expect(g.trainingDps).toBe(0);
    expect(g.lastTrainingHit).toBe(0);
  });
  it('trains real combos, precision parries and ranged hits without farming progress',()=>{
    const g=new AetherfallGame(loadSave(),0,'hub');
    const before=structuredClone(g.save),dummy=g.dummy!;
    Object.assign(g.player,point(dummy.x,0,dummy.z+2));
    tick(g,80);
    expect(dummy.action?.kind).toBe('slam');
    tap(g,'KeyC');tick(g,11);
    expect(g.parries).toBe(1);
    g.press('KeyQ');tick(g,215);g.release('KeyQ');
    expect(g.peak).toBeGreaterThanOrEqual(8);
    expect(g.trainingDps).toBeGreaterThan(0);
    tick(g,40);tap(g,'KeyR');tick(g,16);
    expect(g.lastTrainingHit).toBeGreaterThanOrEqual(34);
    expect(g.health).toBe(g.maxHealth);
    expect(dummy.hp).toBe(dummy.maxHp);
    expect(dummy.dead).toBe(false);
    expect(g.score).toBe(0);
    expect(g.save).toEqual(before);
  });
});

describe('archon presentation and narrative',()=>{
  it('pans and closes in, restores the follow view after 120 fixed steps and freezes threats',()=>{
    const g=new AetherfallGame(loadSave(),2,'rush');
    const intro=g.bossIntro!;
    expect(intro).toMatchObject({name:bossNames.phantom,subtitle:bossSubtitles.phantom,remaining:2});
    const start=introShot(intro,g.player);
    expect(start.blend).toBe(0);
    g.paused=true;tick(g,80);
    expect(intro.remaining).toBe(BOSS_INTRO_SECONDS);
    g.paused=false;tick(g,60);
    const mid=introShot(intro,g.player);
    expect(mid.blend).toBeCloseTo(1);
    expect(mid.eye.distanceTo(mid.target)).toBeLessThan(start.eye.distanceTo(start.target));
    expect(mid.eye.x).not.toBeCloseTo(start.eye.x);
    expect(mid.target.z).toBe(g.boss!.z);
    tick(g,59);
    expect(g.bossIntro).toBeDefined();
    expect(introShot(intro,g.player).blend).toBeLessThan(.01);
    tick(g);
    expect(g.bossIntro).toBeUndefined();
    expect(g.hostileTime).toBe(0);
    expect(g.elapsed).toBe(0);
    expect(g.boss!.action).toBeNull();
    tick(g,80);
    expect(g.boss!.action?.kind).toBe('prism');
  });
  it('introduces each new rush boss and never plays during an intermission',()=>{
    const g=new AetherfallGame(loadSave(),2,'rush');
    for(const type of ['phantom','colossus','ash'] as const){
      expect(g.bossIntro?.name).toBe(bossNames[type]);
      expect(g.bossIntro?.subtitle).toBe(bossSubtitles[type]);
      tick(g,120);
      expect(g.bossIntro).toBeUndefined();
      g.boss!.dead=true;tick(g);
      expect(g.bossIntro).toBeUndefined();
      for(let i=0;i<280 && g.intermission;i++)tick(g);
    }
    expect(g.finished).toBe(true);
  });
  it.each(['story','veteran'] as const)('waits for the %s arena and introduces its archon only once',mode=>{
    const g=new AetherfallGame(loadSave(),2,mode);
    tick(g,180);
    expect(g.bossIntro).toBeUndefined();
    Object.assign(g.player,point(0,0,-45));
    g.press('KeyW');
    for(let i=0;i<95 && !g.bossIntro;i++)tick(g);
    expect(g.bossIntro?.name).toBe(bossNames.ash);
    expect(g.bossIntro?.subtitle).toBe(bossSubtitles.ash);
    tick(g,120);
    expect(g.bossIntro).toBeUndefined();
    tick(g,50);
    expect(g.bossIntro).toBeUndefined();
  });
  it('logs both the cleared stage and the newly opened route only on unlock',()=>{
    const save=loadSave();
    for(const first of [true,false]) {
      const g=new AetherfallGame(save,0);
      g.world.nodes.slice(0,3).forEach(n=>n.hp=0);
      g.squad.forEach(e=>e.dead=true);
      Object.assign(g.player,g.world.portal);tap(g);
      expect(g.finished).toBe(true);
      expect(g.starLog).toContain('星守日志');
      expect(g.starLog).toContain(g.level.lore);
      expect(g.starLog.includes('幽暗晶窟')).toBe(first);
    }
  });
});

describe('tower builds and lifetime archive',()=>{
  it('offers all blessings across runs and tracks every acquired blessing independently',()=>{
    const ids=Object.keys(blessings) as Blessing[];
    expect(ids.length).toBeGreaterThanOrEqual(15);
    expect(new Set(Object.values(blessings).map(([,desc])=>desc)).size).toBe(ids.length);
    const save=loadSave();
    for(let i=0;i<150 && save.blessingsTaken.length<ids.length;i++) {
      const g=new AetherfallGame(save,0,'tower',new Date(),false,i*99173);
      expect(new Set(g.offers).size).toBe(3);
      const key=g.offers.find(k=>!save.blessingsTaken.includes(k))??g.offers[0];
      g.choose(key);
    }
    expect(save.blessingsSeen.sort()).toEqual([...ids].sort());
    expect(save.blessingsTaken.sort()).toEqual([...ids].sort());
  });
  it.each(Object.values(duos))('requires both distinct blessings for $name',duo=>{
    const [a,b]=duo.pair;
    expect(resonances({[a]:2})).toEqual([]);
    expect(resonances({[b]:1})).toEqual([]);
    const active=resonances({[a]:1,[b]:2});
    expect(active).toHaveLength(1);
    expect(duos[active[0]].name).toBe(duo.name);
  });
  it('activates Star-Cleaver + Prism Scatter automatically and fires the extra bolt on hit three',()=>{
    const g=tower();
    g.blessings.blade=1;
    g.offers=['prism','life','hammer'];
    expect(panel('decision',g.save,g,'')).toContain(duos.nova.name);
    g.choose('prism');
    expect(g.duos).toEqual(['nova']);
    expect(g.notices.join('')).toContain(duos.nova.name);
    const foe=g.enemies[0];
    Object.assign(foe,{z:g.player.z-2,x:0,hp:500,stun:10});
    g.press('KeyQ');
    for(let i=0;i<90 && g.chain<3;i++)tick(g);
    expect(g.chain).toBe(3);
    expect(g.bolts.some(b=>b.friendly && b.damage===30)).toBe(true);
  });
  it('applies new defense, tempo, pickup and kill effects to actual gameplay',()=>{
    const g=reach('fight');
    g.blessings={aegis:2,blink:1,harvest:1,drain:1,life:1,focus:1};
    g.refresh();
    expect(g.attributes.dash).toBeCloseTo(.7);
    expect(g.attributes.reach).toBeCloseTo(2.4);
    g.invulnerable=0;
    g.hurt(50);
    expect(g.maxHealth-g.health).toBe(38);
    const before=g.health;
    g.damageEnemy(g.enemies[0],999);
    expect(g.health-before).toBe(8+Math.ceil(.05*g.maxHealth));
    expect(g.ultimateCharge).toBeGreaterThanOrEqual(12);
    expect(g.save.shards).toBe(36);
  });
  it('filters backups, distinguishes seen from taken and requires all four codex sections',()=>{
    expect(archiveIds).toHaveLength(8);
    expect(archonIds).toHaveLength(3);
    const save=readBackup(JSON.stringify({...loadSave(),archives:[...Object.keys(bestiary),'bogus','mimic'],
      blessingsSeen:Object.keys(blessings),affixesSeen:['rapid','wind','rapid','invalid']}));
    expect(save.archives).toHaveLength(11);
    expect(save.affixesSeen.sort()).toEqual(['rapid','wind']);
    expect(fullCollection(save)).toBe(false);
    const veteran=new AetherfallGame(save,1,'veteran');
    expect(veteran.hasMasterTitle).toBe(false);
    expect(save.affixesSeen.sort()).toEqual(Object.keys(affixes).sort());
    save.blessingsTaken=[...save.blessingsSeen];
    expect(fullCollection(save)).toBe(true);
    for(const id of ['mimic','boss','phantom','colossus'] as const)
      expect(fullCollection({...save,archives:save.archives.filter(k=>k!==id)})).toBe(false);
    expect(fullCollection({...save,blessingsTaken:save.blessingsTaken.slice(1)})).toBe(false);
    expect(fullCollection(loadSave(JSON.stringify(save)))).toBe(true);
    expect(panel('archive',save,veteran,'')).toContain('敌人图鉴　8 / 8');
    expect(panel('upgrade',save,veteran,'')).toContain(masterTitle);
  });
  it('equips the aura and title on the final discovery, hides it during death and retains it on reload',()=>{
    const save=loadSave();
    save.archives=[...archiveIds,...archonIds];
    save.affixesSeen=Object.keys(affixes);
    const g=new AetherfallGame(save,0,'tower');
    const last=g.offers[0];
    save.blessingsTaken=Object.keys(blessings).filter(k=>k!==last);
    const root=new T.Group(),show=masterAura(root),aura=root.getObjectByName('master-aura')!;
    show(g);expect(aura.visible).toBe(false);
    g.choose(last);
    expect(g.hasMasterTitle).toBe(true);
    expect(g.notices.join('')).toContain(masterTitle);
    show(g);expect(aura.visible).toBe(true);
    show(g,true);expect(aura.visible).toBe(false);
    const next=new AetherfallGame(loadSave(JSON.stringify(save)),0,'hub');
    show(next);
    expect(next.hasMasterTitle && aura.visible).toBe(true);
  });
});
