import type { EnemyKind, SaveData, Upgrade } from './types';
import { LEVELS } from './levels';
import { rank, upgrades, stats, cost, medals, bestiary } from './progression';
import { MAX_RANK, dailySeed } from './save';
import { icon, crest } from './icons';
import type { AetherfallGame } from './game';

export const title = `<canvas id="cover" aria-hidden="true"></canvas>
  <canvas id="game-canvas" aria-label="三维远征场景" hidden></canvas>
  <section id="title-screen">
    <div class="motes" aria-hidden="true">${Array.from({ length: 28 }, (_, i) => `<i style="left:${(i * 41) % 100}%;bottom:${(i * 17) % 73}%;animation-delay:-${i * 0.7}s"></i>`).join('')}</div>
    <div class="title-card">
      <div class="brand">${crest}<h1>以太坠落</h1><div class="english">AETHERFALL</div></div>
      <nav aria-label="主菜单">
        <button id="start-btn" class="primary">${icon('sword')}<span>开始远征</span><kbd>ENTER ↵</kbd></button>
        <button id="world-btn" data-menu="map">${icon('map')}世界地图</button>
        <button id="daily-btn" data-menu="daily">${icon('sun')}每日挑战<i id="daily-dot"></i></button>
        <button id="upgrade-btn" data-menu="upgrade">${icon('gem')}角色与遗物</button>
        <button id="archive-btn" data-menu="archive">${icon('book')}成就与图鉴</button>
        <button id="settings-btn" data-menu="settings">${icon('settings')}系统设置</button>
      </nav>
    </div>
    <div class="tools"><button id="sound-btn" class="round"></button><button id="help-btn" data-menu="help" class="round" aria-label="操作指南" title="操作指南">${icon('help')}</button></div>
    <footer><span id="storage">${icon('save')} 本地自动存档</span><span class="keys"><kbd>↑</kbd><kbd>↓</kbd> 选择 <kbd>Enter</kbd> 确认</span></footer>
  </section>
  <div id="hud" hidden></div>
  <div id="overlay" hidden></div>
  <aside id="loading" hidden>正在进入云海…</aside>
  <aside id="message" role="status" hidden></aside>
  <aside id="storage-error" role="alert" hidden><span id="storage-note"></span>
    <button id="reload-save" hidden>重新载入</button>
  </aside>`;

export type Panel =
  | 'pause'
  | 'map'
  | 'daily'
  | 'upgrade'
  | 'archive'
  | 'settings'
  | 'help'
  | 'result'
  | 'error'
  | 'reset';
const names: Record<Panel, [string, string]> = {
  pause: ['远征暂停', 'PAUSED'],
  map: ['世界地图', 'STAR CHART'],
  daily: ['每日挑战', 'DAILY HUNT'],
  upgrade: ['角色与遗物', 'RELICS'],
  archive: ['成就与图鉴', 'CHRONICLE'],
  settings: ['系统设置', 'SETTINGS'],
  help: ['操作指南', 'CONTROLS'],
  result: ['远征完成', 'EXPEDITION COMPLETE'],
  error: ['无法进入远征', 'GRAPHICS'],
  reset: ['重置本地存档', 'RESET'],
};
export const time = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s) % 60).padStart(2, '0');
const stat = (a: string, b: string | number) => `<div><small>${a}</small><strong>${b}</strong></div>`;
const touch = () => document.body.classList.contains('touch');
const controls = () => `<div class="controls">${(touch() ? [
  ['移动', '拖动左侧摇杆'],
  ['旋转视角', '滑动画面'],
  ['调整距离', '双指缩放'],
  ['二段跳', '跳跃 × 2'],
  ['滑翔', '下落时按住跳跃'],
  ['无敌冲刺', '冲刺'],
  ['轻击三连', '按住轻击'],
  ['蓄力重击', '按住重击后松开'],
  ['远程攻击', '能量弹'],
  ['锁定 / 取消', '锁定'],
  ['共鸣 · 进入星门', '点按交互提示'],
  ['暂停', '点按右上角 Ⅱ'],
] : [
  ['移动', 'W A S D / 方向键'],
  ['跳跃 · 二段跳', '空格 × 2'],
  ['滑翔', '下落时按住空格'],
  ['无敌冲刺', 'Shift'],
  ['轻击三连', '按住 Q / 左键'],
  ['蓄力重击', '按住 F 后松开'],
  ['能量弹', 'R'],
  ['锁定 / 取消', 'Tab'],
  ['共鸣 · 进入星门', 'E'],
  ['旋转视角', '鼠标 / Z、C'],
  ['调整距离', '滚轮'],
  ['暂停 · 释放指针', 'Esc / P'],
])
  .map(([a, b]) => `<span>${a}<kbd>${b}</kbd></span>`)
  .join('')}</div>`;
export function panel(menu: Panel, save: SaveData, game: AetherfallGame | undefined, error: string) {
  const [name, tag] = names[menu];
  let body = '';
  const s = save.settings,
    cp = save.checkpoint;
  switch (menu) {
    case 'pause':
      body = `<p>${game!.level.name}　·　${game!.objective.label}　${game!.objective.count}</p>
      <div class="buttons">
        <button id="pause-resume" class="primary" data-close>继续远征</button>
        <button id="pause-map" data-menu="map">世界地图</button>
        <button id="pause-upgrade" data-menu="upgrade">角色与遗物</button>
        <button id="pause-settings" data-menu="settings">系统设置</button>
        <button data-menu="help">操作指南</button>
        <button data-menu="archive">成就与图鉴</button>
        <button id="rescue">返回安全点（−10 生命）</button>
        <button id="pause-title">返回标题</button>
      </div><p>${game!.mode === 'story' ? '主线目标与收集进度会保留，重进时从安全点出发。' : '离开本局将结束挑战，主线进度不受影响。'}</p>`;
      break;
    case 'help':
      body = `${controls()}<p>${touch() ? '移动时可同时按住技能键，锁定敌人后镜头会自动跟随。' : '点击画面锁定鼠标，也可按住右键拖动。'}金色标记指向主线目标，小地图上方为北。红色区域预告攻击，冲刺前段躲过伤害可刷新冲刺。</p><p>矿簇需要两次轻击或一次重击。失足会返回安全点，遇到卡位也可从暂停菜单返回。</p>`;
      break;
    case 'map':
      body = `<p>完成区域主线后穿过星门，即可免费解锁下一站。${cp ? '选择其他主线会替换当前检查点。' : ''}</p>
      <div id="level-cards">${LEVELS.map((l, i) => {
        const locked = i > save.level,
          done = save.cleared.includes(l.id);
        return `<article class="region r${i} ${locked ? 'locked' : ''}">
          <small>0${i + 1}　${l.title}</small><h3>${l.name}</h3><p>${l.objective}</p>
          <small>${done ? '最佳 ' + time(save.bestTimes[l.id] ?? 0) : locked ? '通过上一区域解锁' : '主线未完成'}　·　遗物 ${save.discovered.includes(l.id) ? 1 : 0}/1</small>
          <button class="choice" data-index="${i}" ${locked ? 'disabled' : ''}>${locked ? icon('lock') + ' 未解锁' : cp?.index === i ? '继续远征' : done ? '再次探索' : '进入区域'}</button>
          ${done ? `<button data-index="${i}" data-mode="veteran">精英远征 ${save.veteran.includes(l.id) ? '✓' : ''}</button>` : ''}
        </article>`;
      }).join('')}</div>
      <div class="stats">${stat('星屑', save.shards)}${stat('最佳连击', save.bestCombo)}${stat('角色等级', rank(save))}${stat('区域', save.cleared.length + ' / 3')}</div>`;
      break;
    case 'daily':
      body = `<p>${save.daily.stamp}　·　UTC 零点轮换　·　${LEVELS[dailySeed() % 3].name}</p>
      <h3>三波猎场</h3><p>击退 12 名敌人，利用连击和速通提高分数。每日首次完成额外获得 120 星屑。跨日完赛只结算普通奖励。</p>
      <div class="stats">${stat('今日最佳', save.daily.score)}${stat('完成天数', save.dailyWins)}${stat('首胜奖励', save.daily.completed ? '已领' : '可领')}</div>
      <button id="launch-daily" class="primary">${save.daily.completed ? '再次挑战' : '进入挑战'} ${icon('arrow')}</button>`;
      break;
    case 'upgrade':
      body = `<div class="stats">${stat('可用星屑', save.shards)}${stat('角色等级', rank(save))}${stat('累计经验', save.xp)}${stat('最大生命', stats(save).maxHealth)}</div>
      <p>每 150 经验提升一级，最大生命 +2，角色等级上限 30。遗物提升立即生效。</p>
      <div class="grid" id="upgrade-list">${(Object.keys(upgrades) as Upgrade[])
        .map((k) => {
          const n = save.upgrades[k] ?? 0,
            full = n >= MAX_RANK,
            price = cost(save, k);
          return `<article><h3>${upgrades[k].name} <small>LV. ${n} / ${MAX_RANK}</small></h3><p>${upgrades[k].desc}</p><button data-buy="${k}" ${full || save.shards < price ? 'disabled' : ''}>${full ? '已满级' : '注入 ' + price + ' 星屑'}</button></article>`;
        })
        .join('')}</div>`;
      break;
    case 'archive':
      body = `<p>成就　${Object.keys(medals).filter((k) => save.achievements.includes(k)).length} / 9　·　达成时自动获得 20 星屑</p>
      <div class="grid medals">${Object.entries(medals)
        .map(
          ([key, [label, desc]]) =>
            `<article class="${save.achievements.includes(key) ? 'earned' : ''}"><strong>${save.achievements.includes(key) ? '✦' : '◇'}　${label}</strong><p>${desc}</p></article>`,
        )
        .join('')}</div>
      <h3>敌人图鉴　${save.archives.length} / 4</h3>
      <div class="grid">${Object.entries(bestiary)
        .map(
          ([kind, [n, d]]) =>
            `<article>${save.archives.includes(kind as EnemyKind) ? n + '<p>' + d + '</p>' : '未记录 · 击败后解锁'}</article>`,
        )
        .join('')}</div>
      <h3>秘藏　${save.discovered.length} / 3</h3>
      ${LEVELS.map((l) => `<p>${l.name}　·　${save.discovered.includes(l.id) ? l.treasure + '　' + l.lore : '前往升降台外侧的浮岛'}</p>`).join('')}`;
      break;
    case 'settings':
      body = `${(['music', 'sfx', 'sensitivity'] as const).map((k, i) => `<label>${['环境音量', '音效音量', '视角灵敏度'][i]} <output>${s[k].toFixed(2)}</output><input id="${k}-range" data-setting="${k}" type="range" min="${i === 2 ? 0.4 : 0}" max="${i === 2 ? 2 : 1}" step=".01" value="${s[k]}"></label>`).join('')}
      <label>画面质量<select id="quality-select" data-setting="quality">${['high', 'balanced', 'low'].map((q, i) => `<option value="${q}" ${s.quality === q ? 'selected' : ''}>${['高 · 2048 阴影', '平衡 · 1024 阴影', '性能 · 关闭阴影'][i]}</option>`).join('')}</select></label>
      <p>高画质开启环境反射与辉光，平衡模式保留反射。设备不支持浮点渲染时自动关闭这两项。卡顿时可选择性能模式。</p>
      ${(['motion', 'invertY', 'muted'] as const).map((key, i) => `<label>${['镜头震动与菜单动效', '反转垂直视角', '全部静音'][i]}<input type="checkbox" data-setting="${key}" ${s[key] ? 'checked' : ''}></label>`).join('')}
      <button class="danger" id="reset-save" data-menu="reset">重置本地存档</button>`;
      break;
    case 'reset':
      body = `<p>这会永久清除本机的所有远征记录、遗物、成就和设置。</p><div class="buttons"><button data-close>取消</button><button id="confirm-reset" class="danger">确认清除</button></div>`;
      break;
    case 'result': {
      const g = game!;
      body = `<h3>${g.level.name}　·　${g.mode === 'daily' ? '三波猎场已清除' : g.mode === 'veteran' ? '精英远征' : g.index === 2 ? '熔心重燃，群岛重归星轨。' : '下一站 · ' + LEVELS[g.index + 1].name}</h3>
        <div class="stats">${stat('用时', time(g.elapsed))}${stat('最高连击', g.peak)}${stat('重启', g.deaths)}${stat('得分', g.score)}</div>
        <p>${g.mode === 'daily' ? (save.daily.stamp === g.stamp ? '今日最佳　' + save.daily.score : '已跨日 · 本次不计入今日成绩') : g.level.lore}</p><p>星屑余额　${save.shards}　·　累计经验　${save.xp}</p>
        <div class="buttons">${g.mode === 'story' && g.index < 2 ? `<button class="primary" data-index="${g.index + 1}">前往下一站</button>` : '<button data-menu="map">世界地图</button>'}<button id="retry">再次挑战</button><button data-menu="upgrade">角色与遗物</button><button id="pause-title">返回标题</button></div>`;
      break;
    }
    case 'error':
      body = `<p>${error}</p><button id="reload">重新载入</button>`;
  }
  return `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="heading" id="${menu}-screen"><header><div><small>${tag}</small><h2 id="heading">${name}</h2></div><button class="round" data-close aria-label="关闭">${icon('close')}</button></header>${body}</section>`;
}
