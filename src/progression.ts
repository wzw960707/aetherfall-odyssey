import type { ArchiveId, SaveData, Upgrade, LevelId, Supply } from './types';
import { MAX_RANK } from './save';

export const upgrades: Record<Upgrade, { name: string; desc: string; price: number }> = {
  core: { name: '以太核心', desc: '最大生命 +15', price: 80 },
  edge: { name: '相位刃', desc: '轻击与重击伤害 +12%', price: 110 },
  flux: { name: '流光回路', desc: '动能恢复 +18%，冲刺冷却 −0.06 秒', price: 95 },
  echo: { name: '回响棱镜', desc: '能量弹伤害 +20%，拾取半径 +0.2 米', price: 130 },
};
export const bestiary: Record<ArchiveId, [string, string]> = {
  sentinel: ['巡弋者', '保持距离并瞄准射击。弹道锁定后横移或闪避。'],
  stalker: ['猎影', '红线标记突进路线。侧闪后用第三段轻击反攻。'],
  warden: ['重卫', '正面装甲会削减伤害。蓄力重击能破甲并打断蓄力。'],
  weaver: ['织界者', '浮空支援单位会为附近同伴织出护盾并缓慢修复生命。优先用能量弹或风柱接近。'],
  sniper: ['裂光狙击者', '锁定线会在 1.5 秒内收窄并变亮。利用石柱遮挡或在光束发射前冲刺。'],
  crawler: ['脉冲爬兽', '靠近后进入一秒倒计时。蓄力重击将它击飞，可让脉冲反伤周围敌人。'],
  tempest: ['风暴飞灵', '盘旋在空中投下风刃。能量弹命中后会坠地两秒并暴露弱点。'],
  phantom: ['晶窟领航员幻影', '幽蓝晶翼间的星环会召唤折射镜。紫色光路交叉前，向两条射线之间的空隙移动。'],
  colossus: ['苍穹巨像', '金赤核心蓄力时双锤高举。等扩散的金色震波靠近，再起跳越过亮环。'],
  boss: ['熔心执政官', '每损失三分之一核心切换形态。避开火雨，冲刺穿过扇形弹幕。'],
};
export function rank(save: SaveData) {
  return 1 + Math.min(29, Math.floor(save.xp / 150));
}
export function stats(save: SaveData) {
  const { core = 0, edge = 0, flux = 0, echo = 0 } = save.upgrades;
  return {
    maxHealth: 100 + core * 15 + (rank(save) - 1) * 2,
    melee: 1 + edge * 0.12,
    energy: 26 * (1 + flux * 0.18),
    dash: 0.8 - flux * 0.06,
    shot: 1 + echo * 0.2,
    reach: 1.4 + 0.2 * echo + (save.equipped.includes('crystal') ? 1.25 : 0),
  };
}
export function cost(save: SaveData, key: Upgrade) {
  return upgrades[key].price + 35 * (save.upgrades[key] ?? 0);
}
export function buy(save: SaveData, key: Upgrade) {
  const price = cost(save, key);
  const n = save.upgrades[key] ?? 0;
  if (n >= MAX_RANK || save.shards < price) return false;
  save.shards -= price;
  save.upgrades[key] = n + 1;
  return true;
}
export const medals = {
  strike: ['初斩', '击败任意敌人'],
  chain: ['流星', '达成 8 连击'],
  dodge: ['擦肩', '完美闪避一次'],
  scholar: ['群敌录', '记录全部六种敌人'],
  explorer: ['旧日回声', '寻获三件隐藏遗物'],
  journey: ['归航', '通过三个区域'],
  clean: ['凌空', '无阵亡无坠落完成远征'],
  daily: ['逐日', '完成一次每日挑战'],
  veteran: ['无畏', '完成全部精英远征'],
  tower: ['摘星', '通过星环试炼第 4 层'],
  rush: ['破晓', '完成执政官连战'],
  endless: ['逆流', '通过每日猎场第 6 波'],
  guardian: ['破阵', '击败星门精英守卫'],
} as const;
export type Medal = keyof typeof medals;
export function award(save: SaveData, key: Medal) {
  if (save.achievements.includes(key)) return false;
  save.achievements.push(key);
  save.shards += 20;
  return true;
}

export const relics: Record<LevelId, string> = {
  sky: '二段跳高度 +15%，滑翔消耗 −40%，空中轻击短暂滞空',
  crystal: '能量弹命中后弹射一名附近敌人，拾取半径 +1.25 米',
  ember: '完美闪避留下火焰脉冲，灼烧范围内敌人 3 秒',
};
export const supplies = {
  heal: {name:'应急修复液',price:35,description:'恢复 50% 最大生命',key:'1'},
  shock: {name:'以太震荡弹',price:55,description:'破除 9 米内护甲，眩晕普通敌人',key:'2'},
};

export function stock(save: SaveData, key: Supply, discount = false) {
  const price = Math.ceil(supplies[key].price * (discount ? 0.6 : 1));
  if (save.shards < price || save.supplies[key] >= 99) return false;
  save.shards -= price;
  save.supplies[key]++;
  return true;
}

export function equip(save: SaveData, id: LevelId) {
  if (!save.discovered.includes(id)) return false;
  if (save.equipped.includes(id)) save.equipped = save.equipped.filter(k=>k!==id);
  else if (save.equipped.length < 2) save.equipped.push(id);
  else return false;
  return true;
}

export const blessings = {
  blade: ['碎星刃','近战伤害 +25%'],
  prism: ['散射棱镜','能量弹伤害 +35%'],
  life: ['长生枝','最大生命 +25，立即恢复 25 点'],
  speed: ['流光印','攻击与蓄力速度 +15%'],
  vigor: ['回风','动能恢复速度 +35%'],
  drain: ['余烬','每次击杀恢复 8 点生命'],
} as const;
export type Blessing = keyof typeof blessings;
export const affixes = {
  wind:['狂风','平台边缘有侧向风力'],
  shell:['共鸣护盾','矿簇 7 米内敌人减伤 40%'],
  rapid:['疾速','前摇缩短，远程攻击二连发'],
} as const;
export type Affix = keyof typeof affixes;
export const bossNames = { ash:'阿什拉 · 熔心执政官', phantom:'晶窟领航员幻影', colossus:'苍穹巨像' };
