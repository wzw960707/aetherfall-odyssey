import { emptyLayout, floor, layout, point, randomSequence, wind, type Layout } from './levels';
import { blessings, type Affix, type Blessing } from './progression';
import type { Boss } from './types';

export type Room = 'fight' | 'event' | 'shop' | 'boss';
export type Decision = 'blessing' | 'event' | 'shop' | 'extract' | 'ascend';
export const rooms = { fight:'浮岛遭遇', event:'回声祭坛', shop:'星屑商人', boss:'守层首领' };
export const rushOrder: Boss[] = ['phantom','colossus','ash'];
export const veteranMods: Affix[][] = [['wind','rapid'],['shell','wind'],['shell','rapid']];

export function chooseBlessings(rng: () => number): Blessing[] {
  const pool = Object.keys(blessings) as Blessing[];
  return Array.from({length:3},()=>pool.splice(Math.floor(rng()*pool.length),1)[0]);
}

export function towerRoom(seed: number, depth: number): Room {
  if (depth % 4 === 0) return 'boss';
  if (depth % 4 === 1) return 'fight';
  // One trader and one event per four floors, with a shuffled order.
  const swap = randomSequence(seed + Math.floor(depth/4)*1877)() < 0.5;
  return (depth % 4 === 2) !== swap ? 'shop' : 'event';
}

export function towerLayout(seed: number, depth: number, room: Room): Layout {
  if(room==='shop'||room==='event') {
    // The same radial boundary is used for movement, the minimap and the mesh.
    return { ...emptyLayout({minX:-19,maxX:19,minZ:-19,maxZ:19}),
      floors:[{...floor(0,0,0,38,38),radius:19,sanctuary:true}] };
  }
  const rng = randomSequence(seed + depth*727);
  const side = rng() < 0.5 ? -1 : 1;
  const offset = side * (2 + Math.floor(rng()*3));
  const y = room==='boss' ? 0 : Math.floor(rng()*3)*0.35;
  const world: Layout = {
    ...emptyLayout({minX:-18,maxX:18,minZ:-23,maxZ:23}),
    floors: [floor(0,0,14,12,10),floor(offset,y,3,12+Math.floor(rng()*4),10),
      floor(0,0,-10,room==='boss'?26:18,16)],
    winds:[wind(-side*5,8.6)],
  };
  // A stable stepping stone and an optional risky route to a bonus.
  world.floors.push(floor(side*2,y/2,8.5,4,1.1),
    {...floor(-side*9,1,4,4,4),brittle:true});
  world.items.push({kind:'shard',taken:false,...point(-side*9,1,4)});
  if (room === 'boss') {
    world.foes.push({kind:'boss',bossType:rushOrder[(depth/4-1)%3],...point(0,0,-9)});
    world.items.push({kind:'health',taken:false,...point(-9,0,-6)});
  } else if (room === 'fight') {
    const count = Math.min(8, 3+Math.floor(depth/4));
    for(let i=0;i<count;i++) {
      const a = 2*Math.PI*i/count;
      world.foes.push({kind: (['stalker','sentinel','warden'] as const)[Math.floor(rng()*3)],
        ...point(6*Math.sin(a),0,-10+4*Math.cos(a))});
    }
    world.nodes.push({kind:'ore',hp:2,...point(0,0,-8)});
  }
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
