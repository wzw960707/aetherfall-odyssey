import { contains, dist, point, type Floor } from './levels';
import type { AetherfallGame } from './game';
import type { Point } from './types';

export type Objective = { label: string; hint: string; pos: Point; count: string };

// Direct the compass to the near end first. Diagonals to the far bank can
// otherwise take a player off the corner of a narrow bridge.
function crossing(p: Point, deck: Floor, north = true) {
  const dir = north ? 1 : -1;
  const edge = dir * (p.z - deck.z);
  if (edge < -deck.d / 2 - .3) return;
  if (edge > deck.d / 2 && Math.abs(p.x - deck.x) > deck.w / 2 - 1)
    return point(deck.x,deck.y,deck.z + dir * (deck.d / 2 + 1.4));
  return point(deck.x,deck.y,deck.z - dir * (deck.d / 2 + 1.5));
}

export function campaignGoal(g: AetherfallGame): Objective {
  const {world, player:p, current, level, ready} = g;
  const count = ready ? '已开启' : current + ' / ' + g.required;
  const goal = (pos:Point, hint:string, label=ready?'穿过星门':level.objective): Objective =>
    ({pos,hint,label,count});
  const bridges = world.floors.filter(f=>f.bridge);
  if (world.altar) {
    const [first,last] = bridges;
    if (current < 2) {
      return goal(world.nodes[current], '站上 ' + ['Ⅰ','Ⅱ'][current] + ' 号踏板');
    }
    const entry = crossing(p, first);
    if (entry) return goal(entry,'沿光桥到断桥前端');
    for (const wind of world.winds) {
      if (!wind.takeoff) continue;
      const edge = wind.z + wind.radius;
      if (p.z > edge + 1.1)
        return goal(wind.takeoff, g.gliding ? '保持滑翔，向北穿过下一道风柱' : '到断桥尽头，按住跳跃向前滑翔');
      if (p.z > wind.z - wind.radius)
        return goal(point(wind.x,wind.y + wind.height,wind.z - wind.radius),'对准风柱，按住跳跃向北升空');
    }
    if (current === 2) return goal(world.altar,'在环形祭坛落地，踏上 Ⅲ 号踏板');
    const exit = crossing(p,last);
    if (exit) return goal(exit,'沿北侧光桥登上星门高台');
  } else if (world.switches.length) {
    const deck = bridges[0], pad = world.pads[0];
    const nearBank = world.nodes.filter(n=>n.kind==='night' && n.hp && n.z > deck.z);
    const target = nearBank.sort((a,b)=>dist(p,a)-dist(p,b))[0];
    const crystal = world.switches.find(s=>s.hitAt===undefined);
    if (crystal && (!target || p.z < deck.z)) {
      if (dist(p,crystal)>19)
        return goal(point(deck.x,deck.y,deck.z+Math.sign(p.z-deck.z)*(deck.d/2+2)),'沿石台靠近深渊上方的吊晶','深渊回声');
      return goal(crystal, g.target?'解除锁定，瞄准吊晶按 R':'面向吊晶按 R，放下光桥','击碎共鸣晶石');
    }
    if (!crystal && !deck.active) return goal(deck,'稍候，光桥正在降下','深渊回声');
    if (!crystal) {
      const waypoint = crossing(p,deck,!target);
      if (waypoint) return goal(waypoint,target?'沿光桥返回南岸采集夜晶':'沿光桥向北前往晶簇');
    }
    if (target) return goal(target,'二段跳登台，按 F 破矿');
    if (p.z > pad.z && p.y < pad.y+3)
      return goal(pad,'踩上以太跳板，保持向前');
    if (current < g.required) return goal(world.nodes.find(n=>n.hp && n.kind==='night')!,'登上高台，按 F 破矿');
  } else if (world.arena && g.boss) {
    const raft = world.floors.find(f=>f.ferry)!;
    const north = raft.base.z-raft.ferry!-raft.d/2;
    const south = raft.base.z+raft.ferry!+raft.d/2;
    if (g.ground===raft || (p.z < south && p.z > north)) {
      const docked = raft.z-raft.d/2 < north+.65;
      return goal(point(raft.x,raft.y,north-2),docked?'向北下筏，留意地裂':'站稳，靠近北岸时下筏','横渡熔河');
    }
    if (p.z >= south) {
      const docked = raft.z+raft.d/2 > south-.2;
      return goal(docked ? raft : point(raft.x,raft.y,south+1.3),
        p.z > south+4 ? '红光预警，绕开熔岩喷口' : docked ? '石筏靠岸，向前登筏' : '在岸边等石筏靠近','黑曜石长廊');
    }
    if (!contains(world.arena,p)) return goal(world.arena,'绕开喷口，进入熔心斗技场','黑曜石长廊');
    return { label: level.objective, hint:'用石柱挡弹，远离重砸和陨石', pos:g.boss,
      count: Math.ceil(100*g.boss.hp/g.boss.maxHp)+'%' };
  }
  if (g.squadActive && g.squad.length) {
    const squad = g.squad.sort((a,b)=>dist(p,a)-dist(p,b));
    return {label:'清除星门守卫',hint:'重击破甲，优先击落巡弋者',pos:squad[0],count:'剩余 '+squad.length};
  }
  return goal(world.portal,'靠近星门按 E 完成远征');
}
