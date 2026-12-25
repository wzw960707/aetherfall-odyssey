import type { EnemyKind, SaveData, Upgrade } from './types';
import { MAX_RANK } from './save';

export const upgrades: Record<Upgrade, { name: string; desc: string; price: number }> = {
  core: { name: '以太核心', desc: '最大生命 +15', price: 80 },
  edge: { name: '相位刃', desc: '轻击与重击伤害 +12%', price: 110 },
  flux: { name: '流光回路', desc: '动能恢复 +18%，冲刺冷却 −0.06 秒', price: 95 },
  echo: { name: '回响棱镜', desc: '能量弹伤害 +20%，拾取半径 +0.2 米', price: 130 },
};
export const bestiary: Record<EnemyKind, [string, string]> = {
  sentinel: ['巡弋者', '保持距离并瞄准射击。弹道锁定后横移或闪避。'],
  stalker: ['猎影', '红线标记突进路线。侧闪后用第三段轻击反攻。'],
  warden: ['重卫', '正面装甲会削减伤害。蓄力重击能破甲并打断蓄力。'],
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
    reach: 1.4 + 0.2 * echo,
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
  scholar: ['群敌录', '记录所有四种敌人'],
  explorer: ['旧日回声', '寻获三件隐藏遗物'],
  journey: ['归航', '通过三个区域'],
  clean: ['凌空', '无阵亡无坠落完成远征'],
  daily: ['逐日', '完成一次每日挑战'],
  veteran: ['无畏', '完成全部精英远征'],
} as const;
export type Medal = keyof typeof medals;
export function award(save: SaveData, key: Medal) {
  if (save.achievements.includes(key)) return false;
  save.achievements.push(key);
  save.shards += 20;
  return true;
}
