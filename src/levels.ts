import type { Boss, EnemyKind, LevelId, Point } from './types';

export const LEVELS = [
  {
    id: 'sky',
    name: '浮空遗迹',
    title: 'SKY ARCHIPELAGO',
    objective: '依次唤醒三座风脉塔',
    accent: 0x50e9ef,
    sky: 0x336baa,
    horizon: 0xffe6be,
    floor: 0x849ca3,
    stone: 0x405674,
    treasure: '风之翎',
    lore: '遗迹的第一声钟响，唤醒了海面上沉睡的群岛。',
  },
  {
    id: 'crystal',
    name: '幽暗晶窟',
    title: 'NOCTILITH CAVERNS',
    objective: '击碎矿簇，采集五枚夜晶',
    accent: 0xc295ff,
    sky: 0x100d2d,
    horizon: 0x7969bb,
    floor: 0x574570,
    stone: 0x302851,
    treasure: '回声螺',
    lore: '最后的领航员将航线刻进了会歌唱的晶体。',
  },
  {
    id: 'ember',
    name: '熔岩圣殿',
    title: 'EMBER SANCTUM',
    objective: '击败熔心执政官',
    accent: 0xff9545,
    sky: 0x341633,
    horizon: 0xff8052,
    floor: 0x754949,
    stone: 0x422b38,
    treasure: '不熄火',
    lore: '熔心并非灾厄，它是维系群岛的最后一颗星。',
  },
] as const satisfies readonly {
  id: LevelId;
  name: string;
  title: string;
  objective: string;
  accent: number;
  sky: number;
  horizon: number;
  floor: number;
  stone: number;
  treasure: string;
  lore: string;
}[];

export const point = (x: number, y: number, z: number): Point => ({ x, y, z });
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
export const spawn = point(0, 0, 14);
export type Floor = Point & {
  w: number;
  d: number;
  base: Point;
  lift: number;
  travel: number;
  bridge: boolean;
  active: boolean;
  radius?: number;
  brittle?: boolean;
  steppedAt?: number;
};
export type Node = Point & { kind: 'plate' | 'ore' | 'night'; hp: number };
export type Item = Point & { kind: 'shard' | 'health' | 'relic'; taken: boolean };
export type Foe = Point & { kind: EnemyKind; guardian?: boolean; escort?: boolean; bossType?: Boss };
export type Updraft = Point & { radius: number; height: number };
export function wind(x: number, z: number, ceiling = 5): Updraft {
  return {x,y:-3,z,radius:1.9,height:ceiling+3};
}
export function floor(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  lift = 0,
  travel = 0,
  bridge = false,
): Floor {
  return { x, y, z, w, d, base: point(x, y, z), lift, travel, bridge, active: !bridge };
}
function node(kind: Node['kind'], x: number, y: number, z: number): Node {
  return { x, y, z, kind, hp: kind === 'plate' ? 1 : 2 };
}
function item(kind: Item['kind'], x: number, y: number, z: number): Item {
  return { x, y, z, kind, taken: false };
}
function foe(kind: EnemyKind, x: number, y: number, z: number): Foe {
  return { kind, x, y, z };
}
export function contains(tile: Floor, p: Point, margin = 0) {
  if(tile.radius) return tile.active && dist(tile,p)<=tile.radius+margin;
  return (
    tile.active &&
    Math.abs(tile.x - p.x) <= tile.w / 2 + margin &&
    Math.abs(tile.z - p.z) <= tile.d / 2 + margin
  );
}
// Find the surface seen from above, including lifts over the daily arena.
export function floorBelow(floors: Floor[], p: Point) {
  let top: Floor | undefined;
  for (const f of floors) {
    if (contains(f, p) && p.y >= f.y - 0.01 && (!top || f.y > top.y)) top = f;
  }
  return top;
}
export function layout(index: number, daily = false) {
  const floors: Floor[] = [];
  const nodes: Node[] = [];
  const foes: Foe[] = [];
  const winds: Updraft[] = [];
  const items: Item[] = [];
  let portal = point(0, 0, -16);
  if (daily) {
    floors.push(floor(0, 0, 0, 32, 38), floor(-12, 1.4, -9, 4, 4, 1), floor(12, 1.4, 9, 4, 4, 1));
    items.push(item('health', -11, 0, 4), item('health', 11, 0, -4), item('health', 0, 0, -14));
    return { floors, nodes, items, portal, foes, winds };
  }
  if (index === 0) {
    floors.push(
      floor(0, 0, 9, 25, 20),
      floor(0, 0.7, -13, 24, 14),
      floor(0, 0.35, -3.5, 4.4, 5.2, 0, 0, true),
      floor(-8, 1.05, -3.5, 4, 4, 0.9, 2),
      floor(14.6, 1.5, 5, 4, 4, 1.1),
      floor(19.4, 3.1, 5, 5, 6),
    );
    nodes.push(
      node('plate', -6, 0, 9),
      node('plate', 6, 0, 3),
      node('plate', 0, 0.7, -10),
      node('ore', 8, 0, 12),
      node('ore', -7, 0.7, -14),
    );
    foes.push(
      foe('stalker', -7, 0, 2),
      foe('sentinel', 9, 0, 0),
      foe('warden', -5, 0.7, -10),
      foe('sentinel', 6, 0.7, -14),
      foe('stalker', 2, 0.7, -17),
    );
    items.push(
      item('relic', 20, 3.1, 5),
      item('shard', -3, 0, 12),
      item('shard', 0, 0, 6),
      item('shard', 3, 0, 4.5),
      item('shard', 0, 0.7, -7),
      item('health', -10, 0, 12),
      item('health', 9, 0.7, -12),
    );
    winds.push(wind(5, -3.5),wind(13,5,6),wind(-12.4,-2.6));
    portal = point(0, 0.7, -17);
  } else if (index === 1) {
    floors.push(
      floor(0, 0, 12, 24, 14),
      floor(-7, 1, 0, 10, 10),
      floor(7, 1.6, 0, 10, 10),
      floor(0, 1.25, 0, 4, 4, 0.95),
      floor(0, 2, -12, 26, 14),
      floor(-15.2, 2.8, -13, 4, 4, 1),
      floor(-20, 4.1, -13, 5, 5),
    );
    nodes.push(
      node('night', -6, 0, 11),
      node('night', 7, 0, 8),
      node('night', -8, 1, -1),
      node('night', 8, 1.6, -2),
      node('night', 0, 2, -11),
    );
    foes.push(
      foe('sentinel', 6, 0, 5),
      foe('stalker', -7, 1, 1),
      foe('warden', 7, 1.6, 0),
      foe('sentinel', -10, 2, -8),
      foe('stalker', 4, 2, -12),
      foe('warden', -3, 2, -15),
    );
    items.push(
      item('relic', -20, 4.1, -13),
      item('health', 10, 0, 14),
      item('health', -10, 2, -7),
      item('shard', -6, 0, 6),
      item('shard', 7, 1.6, 2),
      item('shard', -11, 2, -13),
    );
    winds.push(wind(-13.4,-9,6),wind(0,3.6,5));
    floors.push({...floor(0,1.7,-3.55,3.8,2.6),brittle:true},
      {...floor(-15.4,2.45,-8,4,4),brittle:true});
    nodes.push(node('ore',-4,2,-9));
    portal = point(0, 2, -16);
  } else {
    floors.push(
      floor(0, 0, 12, 14, 14),
      floor(0, 0, -7, 30, 24),
      floor(9.2, 1.3, 11, 4, 4, 1.05),
      floor(14, 3, 11, 5, 6),
      floor(-11, 1.65, 9, 5, 5, 1.25, 1.5),
    );
    winds.push(wind(9.4,7,5.5),wind(-7.8,13));
    floors.push({...floor(-9.6,1,14.1,4.6,4.4),brittle:true},
      {...floor(9.6,0.7,6.9,4.5,3.6),brittle:true});
    nodes.push(node('ore', -12, 0, -13), node('ore', 12, 0, -13));
    foes.push(foe('stalker', -4, 0, 4), foe('warden', 4, 0, 1), foe('boss', 0, 0, -9));
    items.push(
      item('relic', 14, 3, 11),
      item('health', -11, 0, 1),
      item('health', 11, 0, -8),
      item('shard', 0, 0, 9),
      item('shard', -3, 0, 6),
      item('shard', 3, 0, 6),
    );
  }
  if (index < 2) {
    // Append, preserving every legacy checkpoint index.
    foes.push({...foe('warden',0,portal.y,portal.z+2), guardian:true});
    for(const side of [-1,1]) foes.push({...foe('sentinel',side*4,portal.y,portal.z+1),escort:true});
  }
  return { floors, nodes, items, portal, foes, winds };
}
export type Layout = ReturnType<typeof layout>;
export function randomSequence(seed: number) {
  let n = seed;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
export function waveFor(seed: number, wave: number): Foe[] {
  const rng = randomSequence(seed + 997 * wave);
  const roles: EnemyKind[] = ['stalker', 'sentinel', 'warden'];
  const offset = rng() * Math.PI;
  const count = Math.min(8, wave + 2);
  const group = Array.from({ length: count }, (_, i) => {
    const a = offset + (i * Math.PI * 2) / count;
    return foe(roles[(i + Math.floor(rng() * wave)) % 3], Math.cos(a) * 12, 0, Math.sin(a) * 11);
  });
  if (wave % 5 === 0) group.push({...foe('boss',0,0,-6),bossType:'ash'});
  return group;
}
