import { it, expect } from 'vitest';
import { AetherfallGame, STEP } from '../src/game';
import { dist } from '../src/levels';
import { loadSave } from '../src/save';
import type { SaveData } from '../src/types';

function tick(g: AetherfallGame, n = 1) {
  for (let i = 0; i < n; i++) g.advance(STEP);
}
function tap(g: AetherfallGame, key: string) {
  g.press(key);
  g.release(key);
}
function walk(g: AetherfallGame, x: number, z: number, jump = false) {
  const goal = { x, y: 0, z };
  g.press('KeyW');
  if (jump) tap(g, 'Space');
  for (let i = 0; i < 250 && dist(g.player, goal) > 0.48; i++) {
    g.yaw = Math.atan2(x - g.player.x, g.player.z - z);
    if (jump && i === 21) tap(g, 'Space');
    tick(g);
  }
  g.release('KeyW');
  tick(g, jump ? 65 : 14);
  expect(
    dist(g.player, goal),
    'destination ' + x + ', ' + z + ' from ' + JSON.stringify(g.player),
  ).toBeLessThan(1);
}
function exit(g: AetherfallGame) {
  if(g.squadActive && g.squad.length) {
    expect(g.ready).toBe(false);
    duel(g,undefined,true);
    expect(g.squad).toHaveLength(0);
    expect(g.save.achievements).toContain('guardian');
  }
  const gate = g.world.portal;
  expect(g.ready).toBe(true);
  walk(g, gate.x, gate.z);
  tap(g, 'KeyE');
  expect(g.finished).toBe(true);
  const shards = g.save.shards;
  tap(g, 'KeyE');
  expect(g.save.shards).toBe(shards);
}
function glide(g: AetherfallGame, z: number) {
  g.yaw=0;
  g.press('Space');
  g.press('KeyW');
  let lifted=false;
  for(let i=0;i<240 && g.player.z>z+.5;i++) {
    tick(g);
    lifted ||= g.updraft;
  }
  g.release('KeyW');
  g.release('Space');
  tick(g,45);
  expect(lifted).toBe(true);
  expect(g.ground,JSON.stringify(g.player)).toBeTruthy();
  expect(g.falls).toBe(0);
}
function sky(s: SaveData) {
  const g = new AetherfallGame(s, 0);
  walk(g, -6, 9);
  walk(g, 6, 3);
  expect(g.current).toBe(2);
  expect(g.world.floors[2].active).toBe(true);
  walk(g, 0, 0.5);
  walk(g, 0, -10);
  glide(g,-29);
  glide(g,-56);
  expect(g.current).toBe(3);
  expect(g.ground).toBe(g.world.altar);
  walk(g,0,-74);
  exit(g);
  expect(g.falls).toBe(0);
}
function crystal(s: SaveData) {
  const g = new AetherfallGame(s, 1);
  function mine() {
    tick(g, Math.ceil(g.heavyCooldown * 60) + 6);
    tap(g, 'KeyF');
    tick(g, 35);
  }
  walk(g, -6, 11);
  mine();
  walk(g, 7, 8);
  mine();
  walk(g, 7, 6);
  walk(g, 8, -2, true);
  mine();
  walk(g, 3, 0);
  walk(g, -6, 0, true);
  mine();
  walk(g, -8, -4);
  walk(g, -7, -9, true);
  walk(g, 0, -14);
  expect(g.current).toBe(4);
  expect(g.world.floors.find(f=>f.bridge)?.active).toBe(false);
  g.yaw=0;
  tap(g,'KeyR');
  tick(g,100);
  expect(g.world.floors.find(f=>f.bridge)?.active).toBe(true);
  walk(g,0,-41);
  walk(g,0,-57);
  expect(g.ground?.y).toBeCloseTo(8.3);
  mine();
  exit(g);
  expect(g.falls).toBe(0);
}
function gallery(g: AetherfallGame) {
  walk(g,0,-13);
  const raft=g.world.floors.find(f=>f.ferry)!;
  function dock(z:number) {
    for(let i=0;i<510 && Math.abs(raft.z-z)>.01;i++)tick(g);
    expect(raft.z).toBeCloseTo(z);
  }
  dock(-18);
  walk(g,0,-18);
  expect(g.ground).toBe(raft);
  dock(-28);
  walk(g,0,-33);
  walk(g,0,-51);
  expect(g.ground).toBe(g.world.arena);
  expect(g.falls).toBe(0);
}
function duel(g: AetherfallGame, date?: Date, guards=false) {
  const phases = new Set<number>();
  for (let i = 0; i < 60 * 135 && !g.finished && g.aliveEnemies + Number(g.mode === 'daily') > 0; i++) {
    if(guards && !g.squad.length)break;
    if(g.extraction){
      g.release('KeyW');
      walk(g,0,-16);
      tap(g,'KeyE');
      expect(g.decision).toBe('extract');
      g.choose('exit',date);
      break;
    }
    const target = g.livingTargets
      .sort((a, b) => dist(a, g.player) - dist(b, g.player))[0];
    if (g.boss) phases.add(g.boss.phase);
    if (target) {
      g.yaw = Math.atan2(target.x - g.player.x, g.player.z - target.z);
      if (dist(g.player, target) > 2) g.press('KeyW');
      else g.release('KeyW');
      if (!g.attackCooldown && dist(g.player, target) < 2.8)
        tap(g, g.heavyCooldown || g.stamina < 18 ? 'KeyQ' : 'KeyF');
      if (!g.projectileCooldown && dist(g.player, target) > 4) tap(g, 'KeyR');
    } else g.release('KeyW');
    g.advance(STEP, date);
  }
  g.release('KeyW');
  return phases;
}
it('clears all three story regions from a new save using movement, combat and interaction only', () => {
  const s = loadSave();
  sky(s);
  expect(s.level).toBe(1);
  crystal(s);
  expect(s.level).toBe(2);
  const g = new AetherfallGame(s, 2);
  gallery(g);
  expect([...duel(g)]).toEqual([1, 2, 3]);
  exit(g);
  expect(s.cleared).toEqual(['sky', 'crystal', 'ember']);
  expect(s.achievements).toContain('journey');
  expect(s.checkpoint).toBeUndefined();
});
it('leads a player following the gold marker across the light bridge without a fall', () => {
  const g = new AetherfallGame(loadSave(), 0);
  g.press('KeyW');
  for (let frame = 0; frame < 1800 && !g.finished && !g.falls; frame++) {
    if(g.squadActive && g.squad.length && g.player.z<-72) {
      g.release('KeyW');
      duel(g,undefined,true);
      g.press('KeyW');
    }
    const {hint,pos:goal} = g.objective;
    if(hint.includes('按住跳跃') && goal.z < g.player.z && g.player.z<-9)g.press('Space');
    if(!hint.includes('按住跳跃') && g.ground)g.release('Space');
    g.yaw = Math.atan2(goal.x - g.player.x, g.player.z - goal.z);
    if (g.ready && g.prompt) tap(g, 'KeyE');
    tick(g);
  }
  expect(g.falls).toBe(0);
  expect(g.finished).toBe(true);
});
it.each(['story','veteran'] as const)('rides both columns with one sustained jump and thumb input in %s',mode=>{
  for (const speed of [.5,.7,.88,1]) {
    const g=new AetherfallGame(loadSave(),0,mode,new Date(),false,15);
    walk(g,-6,9);
    walk(g,6,3);
    walk(g,0,.5);
    walk(g,0,-9);
    g.yaw=0;
    g.stick.z=speed;
    g.press('Space');
    const columns=new Set();
    for(let i=0;i<1000 && !g.falls && g.current<3;i++){
      tick(g);
      if(g.updraft)columns.add(g.player.z < -25 ? 'north' : 'south');
    }
    expect(columns.size).toBe(2);
    expect(g.falls).toBe(0);
    expect(g.current,'stick '+speed+' '+JSON.stringify(g.player)).toBe(3);
    expect(g.ground).toBe(g.world.altar);
  }
});
it('extracts after twelve seeded enemies, pays the daily bonus once, and handles UTC rollover', () => {
  const s = loadSave();
  const date = new Date('2026-12-25T23:58:00Z');
  const first = new AetherfallGame(s, 1, 'daily', date);
  duel(first, date);
  expect(first.finished).toBe(true);
  expect(first.current).toBe(12);
  expect(s.dailyWins).toBe(1);
  expect(s.daily.score).toBe(first.score);
  const second = new AetherfallGame(s, 1, 'daily', date);
  duel(second, date);
  expect(s.dailyWins).toBe(1);
  expect(s.daily.score).toBe(Math.max(first.score, second.score));
  const late = new AetherfallGame(s, 1, 'daily', date);
  duel(late, new Date('2026-12-26T00:01:00Z'));
  expect(late.finished).toBe(true);
  expect(s.daily.completed).toBe(false);
  expect(s.daily.score).toBe(0);
  expect(s.dailyWins).toBe(1);
});
it('permits elite replays without overriding the current story checkpoint', () => {
  const s = loadSave();
  const story = new AetherfallGame(s, 0);
  story.checkpoint();
  const cp = structuredClone(s.checkpoint);
  const g = new AetherfallGame(s, 2, 'veteran');
  expect(g.boss!.hp).toBe(609);
  gallery(g);
  duel(g);
  exit(g);
  expect(s.veteran).toContain('ember');
  expect(s.checkpoint).toEqual(cp);
});
function explore(g:AetherfallGame) {
  const {chest,tablet,inscription}=g.world.secrets[0];
  walk(g,chest.x,chest.z);
  expect(g.ground?.y).toBe(chest.y);
  expect(g.prompt).toContain('宝箱');
  const before=g.save.shards;
  tap(g,'KeyE');tap(g,'KeyE');
  expect(g.save.shards).toBe(before+75);
  walk(g,tablet.x,tablet.z);
  expect(g.prompt).toContain('石碑');
  tap(g,'KeyE');
  expect(g.inscription).toBe(inscription);
  tap(g,'KeyE');
  expect(g.inscription).toBeUndefined();
  g.checkpoint();
  const restore=new AetherfallGame(loadSave(JSON.stringify(g.save)),g.index,'story',new Date(),true);
  expect(restore.world.secrets[0].opened).toBe(true);
  expect(g.falls).toBe(0);
}
it('reaches the relics, launches to all three secret ledges and interacts without altering coordinates', () => {
  const s = loadSave();
  s.level=2;
  const a = new AetherfallGame(s, 0);
  walk(a, 11.6, 5);
  walk(a, 19.8, 5, true);
  explore(a);
  const b = new AetherfallGame(s, 1);
  walk(b, -7, 6);
  walk(b, -7, 0, true);
  walk(b, -8, -4);
  walk(b, -8, -10, true);
  walk(b, -12.4, -13);
  walk(b, -20, -13, true);
  explore(b);
  const c = new AetherfallGame(s, 2);
  walk(c, 6, 11);
  walk(c, 14, 11, true);
  explore(c);
  expect(s.discovered).toEqual(['sky', 'crystal', 'ember']);
  expect(s.achievements).toContain('explorer');
});

it('clears the three-boss sprint by combat, ranks its time and preserves the campaign',()=>{
  const s=loadSave();
  new AetherfallGame(s,0).checkpoint();
  const before=structuredClone(s.checkpoint);
  const rush=new AetherfallGame(s,2,'rush');
  const seen=new Set();
  for(let i=0;i<60*160 && !rush.finished;i++){
    const foe=rush.boss;
    if(foe){
      seen.add(foe.bossType);
      rush.yaw=Math.atan2(foe.x-rush.player.x,rush.player.z-foe.z);
      if(dist(foe,rush.player)>2)rush.press('KeyW');
      else rush.release('KeyW');
      if(!rush.attackCooldown){
        if(dist(foe,rush.player)<3)tap(rush,rush.heavyCooldown?'KeyQ':'KeyF');
        else if(!rush.projectileCooldown)tap(rush,'KeyR');
      }
      if(foe.action?.kind==='prism' && foe.action.time<.14)rush.press('KeyD');
      else if(!rush.bolts.length)rush.release('KeyD');
      if(rush.hazards.some(h=>h.shockwave&&dist(h,rush.player)-h.radius*(1-h.remaining/h.duration)<2.2)&&rush.ground)
        tap(rush,'Space');
    }else rush.releaseInputs();
    tick(rush);
  }
  expect([...seen]).toEqual(['phantom','colossus','ash']);
  expect(rush.finished).toBe(true);
  expect(rush.failed).toBe(false);
  expect(s.records.rush).toEqual([rush.elapsed]);
  expect(s.checkpoint).toEqual(before);
});

it('plays a full tower cycle by walking, trading, fighting and extracting through each gate',()=>{
  const s=loadSave();
  new AetherfallGame(s,0).checkpoint();
  const before=structuredClone(s.checkpoint);
  const g=new AetherfallGame(s,0,'tower',new Date(),false,146);
  for(let depth=1;depth<=4;depth++){
    expect(g.decision).toBe('blessing');
    expect(g.choose(g.offers.find(k=>k==='life'||k==='blade')??g.offers[0])).toBe(true);
    if(g.station) {
      walk(g,0,3);walk(g,0,-5);
    } else {
      const middle=g.world.floors[1];
      walk(g,middle.x,4,true);walk(g,0,-5,true);
    }
    if(g.station){
      walk(g,0,-9);
      tap(g,'KeyE');
      expect(g.decision).toBe(g.room);
      if(g.room==='shop'){
        const old=s.shards;
        expect(g.choose('heal')).toBe(true);
        expect(s.shards).toBe(old-21);
        expect(g.choose('leave')).toBe(true);
      }else expect(g.choose('rest')).toBe(true);
    }else duel(g);
    expect(g.ready).toBe(true);
    walk(g,0,-16);
    tap(g,'KeyE');
    expect(g.decision).toBe('ascend');
    expect(g.choose(depth===4?'exit':'next')).toBe(true);
  }
  expect(g.finished).toBe(true);
  expect(s.records.floor).toBe(4);
  expect(s.achievements).toContain('tower');
  expect(s.checkpoint).toEqual(before);
});
