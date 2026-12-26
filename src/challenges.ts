import { emptyLayout, floor, layout, point, randomSequence, wind, type Layout } from './levels';
import { supplies, blessings, type Affix, type Blessing } from './progression';
import type { Boss } from './types';

export type Room = 'fight' | 'elite' | 'event' | 'shop' | 'boss';
export type Decision = 'blessing' | 'event' | 'shop' | 'extract' | 'ascend';
export const rooms = { fight:'浮岛遭遇', elite:'双印角斗场', event:'回声祭坛', shop:'星屑商人', boss:'守层首领' };
// The sky, direct lighting and floor inlays share one palette per destination.
export const palettes = {
  hub:   {zenith:0x185a95, horizon:0xffdaa6, sun:0xffdfbb, rim:0x72eaff, fog:0x95d5ef, floor:0xc5ddd9, accent:0x5af7ea},
  fight: {zenith:0x05395a, horizon:0x94e2df, sun:0xd9fff0, rim:0x89d4ff, fog:0x68b9bf, floor:0x97c4c2, accent:0x4effc4},
  elite: {zenith:0x170f35, horizon:0xb94d75, sun:0xff9a77, rim:0x86b6ff, fog:0x743557, floor:0x747495, accent:0xff5973},
  shop:  {zenith:0x993f36, horizon:0xffcf74, sun:0xffc475, rim:0xffe7a3, fog:0xe8a062, floor:0xeac085, accent:0xffb831},
  event: {zenith:0x0e042b, horizon:0x6228a2, sun:0xbe95ff, rim:0x738dff, fog:0x512577, floor:0x685692, accent:0xd58aff},
  boss:  {zenith:0x120919, horizon:0xf35529, sun:0xff8133, rim:0xffb265, fog:0x893032, floor:0x583341, accent:0xff632a},
};
export const shopPrices = {heal:Math.ceil(supplies.heal.price*.6), shock:Math.ceil(supplies.shock.price*.6), blessing:60};
export const rushOrder: Boss[] = ['phantom','colossus','ash'];
export const veteranMods: Affix[][] = [['wind','rapid'],['shell','wind'],['shell','rapid']];

export function chooseBlessings(rng: () => number): Blessing[] {
  const pool = Object.keys(blessings) as Blessing[];
  return Array.from({length:3},()=>pool.splice(Math.floor(rng()*pool.length),1)[0]);
}

export function towerRoom(seed: number, depth: number): Room {
  if (depth % 4 === 0) return 'boss';
  if (depth % 4 === 1) return depth % 8 === 5 ? 'elite' : 'fight';
  // One trader and one event per four floors, with a shuffled order.
  const swap = randomSequence(seed + Math.floor(depth/4)*1877)() < 0.5;
  return (depth % 4 === 2) !== swap ? 'shop' : 'event';
}

export function towerLayout(seed: number, depth: number, room: Room): Layout {
  if (room==='shop' || room==='event') {
    const shop = room==='shop';
    const radius = shop ? 19 : 17.8;
    const world = emptyLayout({minX:-radius,maxX:radius,minZ:-radius,maxZ:radius});
    world.floors.push({...floor(0,0,0,2*radius,2*radius), radius, sides:shop?8:undefined, sanctuary:true});
    if (shop) {
      world.landmarks.push(
        {kind:'merchant',...point(0,0,0)},
        {kind:'heal',...point(-5,0,2)},
        {kind:'shock',...point(5,0,2)},
        {kind:'blessing',...point(0,0,5.5)},
      );
    } else {
      world.landmarks.push({kind:'offering',...point(-4.5,0,1)}, {kind:'chest',...point(4.5,0,1)});
    }
    // The exit well lets a penniless or wounded traveller decline the room.
    world.landmarks.push({kind:'well',...point(0,0,-9)});
    return world;
  }
  if (room==='boss') {
    const world=emptyLayout({minX:-18,maxX:18,minZ:-19,maxZ:19});
    const arena={...floor(0,0,-5,26,26),radius:13};
    world.arena=arena;
    world.floors.push(floor(0,0,14,10,10),floor(0,0,8,6,4),arena);
    world.foes.push({kind:'boss',bossType:rushOrder[Math.floor((depth-1)/4)%3],...point(0,0,-8)});
    for(const side of [-1,1]) {
      world.items.push({kind:'health',taken:false,...point(side*10,0,-5)});
      for(const z of [-11,1])world.pillars.push({...point(side*6,0,z),radius:.92,height:5.5,broken:false});
    }
    return world;
  }
  if (room==='elite') {
    const world=emptyLayout({minX:-17,maxX:17,minZ:-20,maxZ:20});
    world.floors.push(floor(0,0,13,12,10),floor(0,0,-3,24,22),floor(0,0,-16,10,4));
    for(const side of [-1,1]) {
      world.floors.push(floor(side*8,1.7,8,4,5,1.35),floor(side*9,3,-4,5,12));
      world.items.push({kind:'shard',taken:false,...point(side*9,3,-5)});
      world.nodes.push({kind:'ore',hp:2,...point(side*4,0,-5)});
      for(const [i,z] of [4,-2,-9].entries())
        world.pillars.push({...point(side*(i===1?5.3:3.2),0,z),radius:1.05,height:4.4+i,broken:false});
      world.foes.push({kind:side<0?'sniper':'weaver',...point(side*9,3,-6)},
        {kind:side<0?'crawler':'sentinel',...point(side*3,0,-6.5)});
    }
    world.foes.push({kind:'warden',...point(0,0,-10)}, {kind:'tempest',...point(0,0,-4)});
    return world;
  }
  const rng = randomSequence(seed + depth*727);
  const side = rng() < 0.5 ? -1 : 1;
  const offset = side * (2 + Math.floor(rng()*3));
  const y = Math.floor(rng()*3)*0.35;
  const world: Layout = {
    ...emptyLayout({minX:-18,maxX:18,minZ:-23,maxZ:23}),
    floors: [floor(0,0,14,12,10),floor(offset,y,3,12+Math.floor(rng()*4),10),
      floor(0,0,-10,18,16)],
    winds:[wind(-side*5,8.6)],
  };
  // A stable stepping stone and an optional risky route to a bonus.
  world.floors.push(floor(side*2,y/2,8.5,4,1.1),
    {...floor(-side*9,1,4,4,4),brittle:true});
  world.items.push({kind:'shard',taken:false,...point(-side*9,1,4)});
  const count = Math.min(8, 3+Math.floor(depth/4));
  for(let i=0;i<count;i++) {
    const a = 2*Math.PI*i/count;
    world.foes.push({kind: (['stalker','sentinel','warden'] as const)[Math.floor(rng()*3)],
      ...point(6*Math.sin(a),0,-10+4*Math.cos(a))});
  }
  world.nodes.push({kind:'ore',hp:2,...point(0,0,-8)});
  return world;
}

export function rushLayout(): Layout {
  const arena = layout(2,true);
  arena.floors.length=1;
  // One reusable pickup slot per break. Static item meshes are built on load.
  arena.items=rushOrder.slice(1).map((_,i)=>({
    ...point(i? -12:12,0,0),kind:'health' as const,taken:true
  }));
  return arena;
}

export function grade(hits:number, dodges:number, falls:number, deaths:number, combo:number,
  elapsed:number, stages:number) {
  const penalty = hits * 3 + falls * 10 + deaths * 24 + Math.max(0, elapsed - 105*stages)*0.15;
  const score = 100 + Math.min(18, dodges*3 + combo*0.6) - penalty / stages;
  return score >= 95 ? 'S' : score >= 80 ? 'A' : score >= 60 ? 'B' : 'C';
}
