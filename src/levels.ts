import type { Boss, EnemyKind, LevelId, Point } from './types';

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const LEVELS = [
  {
    id: 'sky',
    bounds: { minX: -26, maxX: 37, minZ: -89, maxZ: 23 },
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
    bounds: { minX: -36, maxX: 24, minZ: -77, maxZ: 23 },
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
    bounds: { minX: -25, maxX: 31, minZ: -87, maxZ: 23 },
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
  bounds: Bounds;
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
  requires?: number;
  descent?: number;
  ferry?: number;
  camp?: Point;
  active: boolean;
  radius?: number;
  sanctuary?: boolean;
  sides?: 8;
  brittle?: boolean;
  steppedAt?: number;
};
export type Node = Point & { kind: 'plate' | 'ore' | 'night'; hp: number };
export type Item = Point & { kind: 'shard' | 'health' | 'relic'; taken: boolean };
export type Foe = Point & { kind: EnemyKind; training?: boolean; guardian?: boolean; escort?: boolean; bossType?: Boss };
export type Updraft = Point & { radius: number; height: number; takeoff?: Point };
export function wind(x: number, z: number, ceiling = 5, radius = 1.9, y = -3): Updraft {
  return {x,y,z,radius,height:ceiling-y};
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
// Radius along a bearing on the rim. The octagon has vertices on the cardinal axes.
export function rimRadius(tile: Floor, p: Point) {
  if (!tile.sides) return tile.radius!;
  const half = Math.PI / tile.sides;
  const angle = Math.atan2(Math.abs(p.z-tile.z), Math.abs(p.x-tile.x));
  return tile.radius! * Math.cos(half) / Math.cos(angle % (2*half) - half);
}
export function contains(tile: Floor, p: Point, margin = 0) {
  if(tile.radius) return tile.active && dist(tile,p)<=rimRadius(tile,p)+margin;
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
export type Pad = Point & { speed: number; radius: number };
export type Switch = Point & { hitAt?: number };
export type Vent = Point & {
  radius: number;
  kind: 'lava' | 'steam';
  period: number;
  offset: number;
  lastHit?: number;
};
export type Cover = Point & { radius: number; height: number; broken: boolean };
export type Secret = { chest: Point; tablet: Point; inscription: string; opened: boolean };

export type LandmarkKind = 'chart' | 'forge' | 'merchant' | 'heal' | 'shock' | 'blessing' | 'offering' | 'chest' | 'well';
export type Landmark = Point & { kind: LandmarkKind; used?: boolean };
export interface Layout {
  landmarks: Landmark[];
  start?: Point;
  bounds: Bounds;
  floors: Floor[];
  portal: Point;
  nodes: Node[];
  items: Item[];
  foes: Foe[];
  winds: Updraft[];
  switches: Switch[];
  pads: Pad[];
  vents: Vent[];
  pillars: Cover[];
  secrets: Secret[];
  arena?: Floor;
  altar?: Floor;
}

export function emptyLayout(bounds: Bounds): Layout {
  return {
    landmarks: [], bounds: {...bounds}, portal: point(0,0,-16), floors: [], nodes: [], items: [], foes: [],
    winds: [], switches: [], pads: [], vents: [], pillars: [], secrets: [],
  };
}

export function confine(p: Point, bounds: Bounds, velocity?: Point) {
  const x = clamp(p.x, bounds.minX, bounds.maxX);
  const z = clamp(p.z, bounds.minZ, bounds.maxZ);
  if (velocity && p.x !== x) velocity.x = 0;
  if (velocity && p.z !== z) velocity.z = 0;
  p.x = x;
  p.z = z;
}

export function ventCycle(vent: Vent, time: number) {
  const clock = time + vent.offset;
  const cycle = Math.floor(clock / vent.period);
  const age = clock - cycle * vent.period;
  const phase = age < 1.5 ? 'warning' : age < 2.55 ? 'eruption' : 'cooldown';
  return { phase, cycle, age };
}

function disc(x: number, y: number, z: number, radius: number): Floor {
  return { ...floor(x,y,z,radius*2,radius*2), radius };
}
export function sanctuaryLayout(): Layout {
  const world = emptyLayout({minX:-12,maxX:12,minZ:-12,maxZ:12});
  world.start = point(0,0,7.5);
  world.floors.push({...disc(0,0,0,12),sanctuary:true});
  world.landmarks.push(
    {kind:'chart', ...point(0,0,3.5)},
    {kind:'forge', ...point(-5.5,0,1)},
  );
  world.foes.push({...foe('warden',5.5,0,1), training:true});
  return world;
}

function bridge(y: number, z: number, d: number, requires?: number): Floor {
  return { ...floor(0,y,z,5.6,d,0,0,true), requires };
}
function vent(kind: Vent['kind'], x: number, y: number, z: number, offset: number): Vent {
  return { ...point(x,y,z), kind, radius: 2.15, period: 5.6, offset };
}
function pad(x: number, y: number, z: number): Pad {
  return { ...point(x,y,z), speed: 19, radius: 1.32 };
}
// The spur continues past the old relic island. Its high ledge is optional and
// reachable from the launch cluster even without upgrades or a double jump.
function spur(world: Layout, x: number, y: number, z: number, inscription: string) {
  const sign = Math.sign(x), end = x + sign * 8, top = y + 6;
  world.pads.push(pad(x,y,z));
  world.floors.push(floor(end,top,z,7,8));
  world.secrets.push({
    chest: point(end,top,z+1.7), tablet: point(end+sign,top,z-2),
    inscription, opened: false,
  });
}

function skyRoute(w: Layout) {
  const { floors, nodes, foes, items, winds } = w;
  w.altar = disc(0,10.2,-56,10);
  floors.push(
    floor(0,0,9,25,20),
    {...floor(0,.7,-9,11,6), camp: point(0,.7,-9)},
    bridge(.35,-3.5,5.2,2),
    floor(-8,1.05,-3.5,4,4,.9,2),
    floor(14.6,1.5,5,4,4,1.1),
    floor(20,3.1,5,6,7),
    {...floor(0,5.4,-29,11,8), camp: point(0,5.4,-29)},
    w.altar, bridge(10.375,-68.5,5.6,3),
    {...floor(0,10.55,-78,22,14), camp: point(0,10.55,-74)},
  );
  nodes.push(
    node('plate',-6,0,9), node('plate',6,0,3), node('plate',0,10.2,-56),
    node('ore',8,0,12), node('ore',-7,10.2,-56),
  );
  foes.push(
    foe('stalker',-7,0,2), foe('sentinel',9,0,0),
    foe('warden',-5,10.2,-55), foe('sentinel',6,10.55,-77), foe('stalker',2,10.2,-60),
  );
  items.push(
    item('relic',19.4,3.1,5), item('shard',-3,0,12), item('shard',0,0,6),
    item('shard',3,0,4.5), item('shard',0,.7,-9),
    item('health',-10,0,12), item('health',8,10.55,-75),
    item('health',0,5.4,-29), item('shard',0,10.2,-49),
  );
  winds.push(
    {...wind(0,-16,6.95,4),takeoff:point(0,.7,-11)},
    {...wind(0,-37,11.65,4,1.8),takeoff:point(0,5.4,-32)},
    wind(13,5,6), wind(-12.4,-2.6),
  );
  w.portal = point(0,10.55,-81);
  spur(w,21.5,3.1,5,'守风人手记 · 断桥那天，我们卸下钟楼的齿轮，让第一座岛乘风升起。');
}

function crystalRoute(w: Layout) {
  const { floors, nodes, foes, items, winds } = w;
  floors.push(
    floor(0,0,12,24,14), floor(-7,1,0,10,10), floor(7,1.6,0,10,10),
    floor(0,1.25,0,4,4,.95), floor(0,2,-11,26,12),
    floor(-15.2,2.8,-13,4,4,1), floor(-20,4.1,-13,6,6),
    {...floor(0,1.7,-3.55,3.8,2.6),brittle:true},
    {...floor(-15.4,2.45,-8,4,4),brittle:true},
    bridge(2.15,-27,20.4),
    {...floor(0,2.3,-43,16,12), camp: point(0,2.3,-41)},
    {...floor(0,8.3,-61.5,25,21), camp: point(0,8.3,-54)},
  );
  nodes.push(
    node('night',-6,0,11), node('night',7,0,8), node('night',-8,1,-1),
    node('night',8,1.6,-2), node('night',0,8.3,-57), node('ore',-4,2,-9),
  );
  foes.push(
    foe('sentinel',6,0,5), foe('stalker',-7,1,1), foe('warden',7,1.6,0),
    foe('sentinel',-10,2,-8), foe('stalker',5,8.3,-58), foe('warden',-5,8.3,-62),
  );
  items.push(
    item('relic',-19.5,4.1,-13), item('health',10,0,14), item('health',-10,2,-7),
    item('shard',-6,0,6), item('shard',7,1.6,2), item('shard',-11,2,-13),
    item('health',0,2.3,-41), item('shard',0,8.3,-54),
  );
  winds.push(wind(-13.4,-9,6),wind(0,3.6,5));
  w.switches.push(point(0,6,-27));
  w.pads.push(pad(0,2.3,-46));
  w.vents.push(vent('steam',5,2,-12,3.4),vent('steam',-4,2.3,-43,1.2));
  w.portal = point(0,8.3,-68);
  spur(w,-21.5,4.1,-13,'领航员遗刻 · 夜晶记得每一次呼喊。若无人应答，就让光替你叩响深渊。');
}

function emberRoute(w: Layout) {
  const { floors, nodes, foes, items, winds } = w;
  w.arena = disc(0,0,-65,17);
  w.arena.camp = point(0,0,-51.5);
  floors.push(
    floor(0,0,12,14,14), floor(0,0,-5,12,20),
    floor(9.2,1.3,11,4,4,1.05), floor(14,3,11,6,7), floor(-11,1.65,9,5,5,1.25,1.5),
    {...floor(-9.6,1,14.1,4.6,4.4),brittle:true},
    {...floor(9.6,.7,6.9,4.5,3.6),brittle:true},
    {...floor(0,0,-23,6.8,6.4),ferry: 5},
    {...floor(0,0,-40,12,19),camp: point(0,0,-33)},
    w.arena,
  );
  winds.push(wind(9.4,7,5.5),wind(-7.8,13));
  nodes.push(node('ore',-13,0,-65),node('ore',13,0,-65));
  foes.push(foe('stalker',-4,0,3),foe('warden',4,0,-40),foe('boss',0,0,-65));
  items.push(
    item('relic',13.5,3,11), item('health',-8,0,-59), item('health',8,0,-71),
    item('shard',0,0,9), item('shard',-3,0,6), item('shard',3,0,6),
    item('health',0,0,-33), item('shard',0,0,-12),
  );
  w.vents.push(vent('lava',-1,0,0,2.8),vent('lava',1,0,-8,.3),
    vent('lava',1.5,0,-37,4.1),vent('lava',-1.5,0,-44,2));
  for(let i=0;i<8;i++) {
    const a=(i+.5)*Math.PI/4;
    w.pillars.push({ ...point(Math.sin(a)*11,0,w.arena.z+Math.cos(a)*11),
      radius:1.08, height:5.6, broken:false });
  }
  w.portal = point(0,0,-77);
  spur(w,15.5,3,11,'铸星者誓词 · 我们把最后的星藏进熔炉，执政官从此守着这团火。');
}

export function layout(index: number, daily = false): Layout {
  if (daily) {
    const arena = emptyLayout({minX:-20, maxX:20, minZ:-23, maxZ:23});
    arena.floors.push(floor(0,0,0,32,38),floor(-12,1.4,-9,4,4,1),floor(12,1.4,9,4,4,1));
    arena.items.push(item('health',-11,0,4),item('health',11,0,-4),item('health',0,0,-14));
    return arena;
  }
  const world = emptyLayout(LEVELS[index].bounds);
  [skyRoute, crystalRoute, emberRoute][index](world);
  if (index < 2) {
    // These roster slots, node indices and original item indices are v1 save IDs.
    const {portal, foes} = world;
    foes.push({...foe('warden',0,portal.y,portal.z+2),guardian:true});
    for(const side of [-1,1]) foes.push({...foe('sentinel',side*4,portal.y,portal.z+1),escort:true});
  }
  return world;
}
export function randomSequence(seed: number) {
  let n = seed;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
export function waveFor(seed: number, wave: number): Foe[] {
  const rng = randomSequence(seed + 997 * wave);
  const roles: EnemyKind[] = ['stalker', 'sentinel', 'warden', 'weaver', 'sniper', 'crawler', 'tempest'];
  const offset = rng() * Math.PI;
  const count = Math.min(8, wave + 2);
  const group = Array.from({ length: count }, (_, i) => {
    const a = offset + (i * Math.PI * 2) / count;
    return foe(roles[(i + Math.floor(rng() * wave)) % 3], Math.cos(a) * 12, 0, Math.sin(a) * 11);
  });
  if (wave % 5 === 0) group.push({...foe('boss',0,0,-6),bossType:'ash'});
  return group;
}
