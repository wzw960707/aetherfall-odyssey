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
  mimic: ['噬星宝箱', '藏在右侧雕像的封印中。箱盖张开时准备格挡扑咬，或侧闪避开吞噬。'],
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
  scholar: ['群敌录', '记录六种敌人'],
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
  aegis: ['陨铁甲','受击伤害 −12%，最多减免 60%'],
  blink: ['跃迁靴','冲刺冷却 −0.1 秒，最低 0.25 秒'],
  comet: ['彗星坠','俯冲冲击波半径 +1 米，伤害 +16'],
  focus: ['聚能环','每次命中额外积攒 4 点爆发能量'],
  hammer: ['裂甲锤','重击削韧 +50%'],
  ember: ['炽星火','能量弹命中点燃敌人 2 秒，叠加延长燃烧'],
  harvest: ['拾光匣','拾取半径 +1 米，击杀额外获得 4 星屑'],
  riposte: ['返照镜','精准格挡时恢复 12 生命'],
  finisher: ['弦月斩','轻击第三段额外造成 20 点伤害'],
  tide: ['潮汐石','完美闪避后获得 3 秒过载，技能免耗'],

} as const;
export type Blessing = keyof typeof blessings;
export const duos = {
  nova: { pair: ['blade','prism'], name: '碎星折射', effect: '轻击第三段追加一枚棱镜弹' },
  renewal: { pair: ['life','drain'], name: '不灭枝', effect: '击杀额外恢复最大生命的 5%' },
  impact: { pair: ['comet','hammer'], name: '天崩', effect: '蓄力重击命中时额外造成 32 点伤害' },
  mirror: { pair: ['aegis','riposte'], name: '金刚镜', effect: '精准格挡获得一次护盾' },
  vortex: { pair: ['blink','tide'], name: '潮汐回旋', effect: '完美闪避同时冲击周围敌人并破甲' },
} as const satisfies Record<string, {pair: readonly [Blessing,Blessing]; name:string; effect:string}>;
export type Duo = keyof typeof duos;
export function resonances(build: Partial<Record<Blessing,number>>) {
  return (Object.keys(duos) as Duo[]).filter(id=>duos[id].pair.every(key=>!!build[key]));
}

export const affixes = {
  wind:['狂风','平台边缘有侧向风力'],
  shell:['共鸣护盾','矿簇 7 米内敌人减伤 40%'],
  rapid:['疾速','前摇缩短，远程攻击二连发'],
} as const;
export type Affix = keyof typeof affixes;
export const bossNames = { ash:'阿什拉 · 熔心执政官', phantom:'晶窟领航员幻影', colossus:'苍穹巨像' };

export const bossSubtitles = {
  ash:'守望最后一颗恒星的铸火者',
  phantom:'折射于千面晶壁的失落航标',
  colossus:'托起群岛的初代守门人',
};
export const masterTitle = '万象星主';
export const archiveIds = (Object.keys(bestiary) as ArchiveId[]).filter(id=>!['boss','phantom','colossus'].includes(id));
export const archonIds = ['boss','phantom','colossus'] as const;
export function fullCollection(save: SaveData) {
  return [...archiveIds,...archonIds].every(id=>save.archives.includes(id)) &&
    Object.keys(blessings).every(id=>save.blessingsTaken.includes(id)) &&
    Object.keys(affixes).every(id=>save.affixesSeen.includes(id));
}
