import type { ArchiveId, SaveData, Upgrade } from './types';
import { LEVELS } from './levels';
import { rank, upgrades, stats, archiveIds, archonIds, duos, fullCollection, masterTitle, cost, medals, bestiary, affixes, blessings, relics, supplies, type Blessing } from './progression';
import { MAX_RANK, dailySeed } from './save';
import { rooms, veteranMods } from './challenges';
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
        <button id="trials-btn" data-menu="trials">${icon('target')}终局试炼</button>
        <button id="upgrade-btn" data-menu="upgrade">${icon('gem')}角色与遗物</button>
        <button id="archive-btn" data-menu="archive">${icon('book')}成就与图鉴</button>
        <button id="settings-btn" data-menu="settings">${icon('settings')}系统设置</button>
      </nav>
      <div id="title-combo"></div>
    </div>
    <div class="tools"><button id="sound-btn" class="round"></button><button id="help-btn" data-menu="help" class="round" aria-label="操作指南" title="操作指南">${icon('help')}</button></div>
    <footer><span id="storage">${icon('save')} 本地自动存档</span><span id="showcase"></span><span class="keys"><kbd>↑</kbd><kbd>↓</kbd> 选择 <kbd>Enter</kbd> 确认</span></footer>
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
  | 'trials'
  | 'decision'
  | 'import'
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
  trials:['终局试炼','BEYOND THE GATE'],
  decision:['星环抉择','CHOOSE YOUR PATH'],
  import:['导入存档','RESTORE BACKUP'],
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
  ['远程攻击 · 吊晶开关', '能量弹'],
  ['锁定 / 取消', '锁定'],
  ['互动 · 进入星门', '点按交互提示'],
  ['暂停', '点按右上角 Ⅱ'],
] : [
  ['移动', 'W A S D / 方向键'],
  ['跳跃 · 二段跳', '空格 × 2'],
  ['滑翔', '下落时按住空格'],
  ['无敌冲刺', 'Shift'],
  ['轻击三连', '按住 Q / 左键'],
  ['蓄力重击', '按住 F 后松开'],
  ['能量弹 · 吊晶开关', 'R'],
  ['锁定 / 取消', 'Tab'],
  ['互动 · 进入星门', 'E'],
  ['精准格挡 / 爆发', 'C、V 或右键 / X'],
  ['旋转视角', '鼠标 / Z'],
  ['调整距离', '滚轮'],
  ['暂停 · 释放指针', 'Esc / P'],
])
  .map(([a, b]) => `<span>${a}<kbd>${b}</kbd></span>`)
  .join('')}</div>`;
export const comboGuide = () => `<div class="combo-guide">${icon('sword')}<kbd>${touch()?'轻击':'Q'} ×3</kbd> › <kbd>${touch()?'重击':'F'} 破甲</kbd> › <kbd>${touch()?'冲刺':'⇧'} 闪避</kbd> › <kbd>${touch()?'能量弹':'R'}</kbd></div>`;
const recordTime=(s:number)=>time(s)+'.'+String(Math.floor(s*100)%100).padStart(2,'0');
function inventory(save:SaveData) {
  return `<div class="grid inventory">${(['heal','shock'] as const).map(k=>{
    const item=supplies[k],price=item.price;
    return `<article><h3><kbd>${item.key}</kbd> ${item.name}</h3><p>${item.description} · 持有 ${save.supplies[k]}/99</p>
    <button data-stock="${k}" ${save.shards<price||save.supplies[k]>=99?'disabled':''}>补充 · ${price} 星屑</button></article>`;
  }).join('')}</div>`;
}

function decision(g:AetherfallGame) {
  const option=(key:string,label:string,disabled=false)=>`<button data-action="${key}" ${disabled?'disabled':''}>${label}</button>`;
  switch(g.decision) {
    case 'blessing':return `<p>第 ${g.wave} 层 · ${rooms[g.room]}　选择一项祝福，效果可叠加，本次试炼内有效。</p>
      <div class="blessings">${g.offers.map(k=>{
        const synergy=Object.values(duos).find(d=>d.pair.some(key=>key===k) &&
          d.pair.every(key=>key===k||g.blessings[key]));
        return option(k,`${icon('gem')}<strong>${blessings[k][0]}</strong><small>${blessings[k][1]}</small>`+
          (synergy?`<small class="duo">✧ ${synergy.name} · ${synergy.effect}</small>`:''));
      }).join('')}</div>`;
    case 'ascend':return `<p>已征服第 ${g.wave} 层 · 可撤离并额外获得 ${20*g.wave+30} 星屑，或带着祝福继续。</p>
      <div class="buttons">${option('exit','撤离结算')}${option('next','进入下一层')}</div>`;
    case 'extract':return `<p>第 ${g.wave} 波完成 · 得分 ${g.score}。撤离可获得 ${Math.round(30*g.multiplier)} 星屑及可用首胜奖励。继续挑战将提高敌人强度，星屑倍率提升至 ×${g.multiplier+.25}。</p>
      <div class="buttons">${option('exit','撤离结算')}${option('next','继续三波')}</div>`;
    default: return '';
  }
}

const hubButton='<button data-index="0" data-mode="hub">星守圣所</button>';
function enemyArchive(save:SaveData, title:string, ids:readonly ArchiveId[]) {
  return `<h3>${title}　${ids.filter(k=>save.archives.includes(k)).length} / ${ids.length}</h3>
    <div class="grid">${ids.map(id=>{
      const [name,desc]=bestiary[id];
      return `<article data-enemy="${id}">${save.archives.includes(id)?name+'<p>'+desc+'</p>':'未记录 · 击败后解锁'}</article>`;
    }).join('')}</div>`;
}

export function panel(menu: Panel, save: SaveData, game: AetherfallGame | undefined, error: string) {
  const [heading, tag] = names[menu];
  const name=menu==='result'&&game?.failed?'挑战结束':menu==='decision'&&game?.decision==='extract'?'猎场星门':heading;
  let body = '';
  const s = save.settings,
    cp = save.checkpoint;
  switch (menu) {
    case 'pause':
      body = `<p>${game!.zoneName}　·　${game!.objective.label}　${game!.objective.count}</p>
      ${game!.affixes.map(k=>`<small>${affixes[k].join(' · ')}</small> `).join('')}
      ${game!.mode==='tower'?`<p>本局祝福　${Object.entries(game!.blessings).map(([k,n])=>blessings[k as Blessing][0]+' ×'+n).join(' · ')}</p>`:''}
      ${game!.duos.map(id=>`<p class="duo">✧ ${duos[id].name} · ${duos[id].effect}</p>`).join('')}
      <div class="buttons">
        <button id="pause-resume"  class="primary" data-close>继续远征</button>
        <button id="pause-map" data-menu="map">世界地图</button>
        <button id="pause-upgrade" data-menu="upgrade">角色与遗物</button>
        <button id="pause-settings" data-menu="settings">系统设置</button>
        <button data-menu="help">操作指南</button>
        <button data-menu="archive">成就与图鉴</button>
        ${game!.mode==='hub'?'':hubButton}
        <button id="rescue">${game!.mode==='hub'?'返回圣所入口':'返回安全点（−10 生命）'}</button>
        <button id="pause-title">返回标题</button>
      </div><p>${game!.mode==='hub'?'训练不会消耗补给或改写远征进度。':game!.mode === 'story' ? '主线目标与收集进度会保留，重进时从安全点出发。' : '离开本局将结束挑战，主线进度不受影响。'}</p>`;
      break;
    case 'help':
      body = `${comboGuide()}${controls()}<p>${touch() ? '移动时可同时按住技能键，锁定敌人后镜头会自动跟随。' : '点击画面锁定鼠标，也可按住右键拖动。'}金色标记指向主线目标，小地图上方为北。红色区域预告攻击，冲刺前段躲过伤害可刷新冲刺。</p><p>矿簇需要两次轻击或一次重击。失足会返回安全点，遇到卡位也可从暂停菜单返回。</p><p>滑翔进入青色风柱可以无消耗爬升。带裂纹的浮石踩踏 2.5 秒后下沉，4 秒后恢复。击碎共振矿簇可眩晕并破甲。前两关完成目标后还需击退星门卫队。</p>
      <p>▲ / ▼ 表示高处或低处。红弧警告视野外的攻击。伤害状态中，✦ 表示眩晕，◇ 表示破甲，♨ 表示点燃。低血量时绿色罗盘指向治疗球。</p>
      <p>在角色与遗物中装配至多两件遗物。按 1 修复，按 2 震荡，触屏点按补给栏。紫球免耗 8 秒，青球提速 10 秒，金球抵挡一次伤害。</p>
      <p>精英词缀 · ${Object.values(affixes).map(a=>a.join(' ')).join('。')}。</p>`;
      break;
    case 'map':
      body = `<p>完成区域主线后穿过星门，即可免费解锁下一站。${cp ? '选择其他主线会替换当前检查点。' : ''}</p>
      <div class="buttons"><button data-menu="trials">终局试炼</button><button data-menu="daily">每日挑战</button>${game?.mode==='hub'?'':hubButton}</div>
      <div id="level-cards">${LEVELS.map((l, i) => {
        const locked = i > save.level,
          done = save.cleared.includes(l.id);
        return `<article class="region r${i} ${locked ? 'locked' : ''}">
          <small>0${i + 1}　${l.title}</small><h3>${l.name}</h3><p>${l.objective}</p>
          <small>${done ? (save.bestTimes[l.id]?'最佳 ' + time(save.bestTimes[l.id]!):'已通关') : locked ? '通过上一区域解锁' : '主线未完成'}　·　遗物 ${save.discovered.includes(l.id) ? 1 : 0}/1</small>
          <button class="choice" data-index="${i}" ${locked ? 'disabled' : ''}>${locked ? icon('lock') + ' 未解锁' : cp?.index === i ? '继续远征' : done ? '再次探索' : '进入区域'}</button>
          ${done ? `<button data-index="${i}" data-mode="veteran">精英远征 ${save.veteran.includes(l.id) ? '✓' : ''}</button><small>${veteranMods[i].map(k=>affixes[k][0]).join('　·　')}</small>` : ''}
        </article>`;
      }).join('')}</div>
      <div class="stats">${stat('星屑', save.shards)}${stat('最佳连击', save.bestCombo)}${stat('角色等级', rank(save))}${stat('区域', save.cleared.length + ' / 3')}</div>`;
      break;
    case 'daily':
      body = `<p>${save.daily.stamp}　·　UTC 零点轮换　·　${LEVELS[dailySeed() % 3].name}</p>
      <h3>无尽猎场</h3><p>每 3 波到星门选择撤离或继续。继续后敌人增强，星屑倍率 +0.25。每 5 波有强化首领。每日首次完成额外获得 120 星屑。跨日完赛只结算普通奖励。</p>
      <div class="stats">${stat('今日最佳', save.daily.score)}${stat('今日波次',save.daily.wave)}${stat('历史最高波',save.records.wave)}${stat('历史最高分',save.records.score)}${stat('完成天数', save.dailyWins)}${stat('首胜奖励', save.daily.completed ? '已领' : '可领')}</div>
      <button id="launch-daily" class="primary">${save.daily.completed ? '再次挑战' : '进入挑战'} ${icon('arrow')}</button>`;
      break;
    case 'trials':
      body = `<p>独立挑战 · 不替换主线检查点。阵亡结束本局，已获得的物品和星屑保留。</p>
      <div class="grid">
        <article><h3>星环试炼 · 无尽塔</h3><p>每层三选一祝福，在展台购买补给或向双像献祭。每四层迎战首领，第五层起遭遇双词缀精英。通过星门可撤离。</p><small>最高 ${save.records.floor} 层</small>
        <button class="primary" id="launch-tower" data-mode="tower" data-index="0">进入试炼</button></article>
        <article><h3>执政官连战</h3><p>连续挑战晶窟领航员幻影、苍穹巨像与阿什拉。闪避交叉弹幕，跳过震波。</p>
        <button id="launch-rush" data-mode="rush" data-index="2">开始连战</button></article>
      </div><h3>连战速通榜　·　本机前十</h3>
      ${save.records.rush.length?`<ol class="records">${save.records.rush.map(t=>`<li>${recordTime(t)}</li>`).join('')}</ol>`:'<p>完成三场连战后记录用时。</p>'}`;
      break;
    case 'decision':
      body = decision(game!);
      break;
    case 'upgrade':
      body = `${fullCollection(save)?'<h3 class="duo">✧ '+masterTitle+' · 星冕光环已装备</h3>':''}
      <div class="stats">${stat('可用星屑', save.shards)}${stat('角色等级', rank(save))}${stat('累计经验', save.xp)}${stat('最大生命', stats(save).maxHealth)}</div>
      <p>每 150 经验提升一级，最大生命 +2，角色等级上限 30。遗物提升立即生效。</p>
      <div class="grid" id="upgrade-list">${(Object.keys(upgrades) as Upgrade[])
        .map((k) => {
          const n = save.upgrades[k] ?? 0,
            full = n >= MAX_RANK,
            price = cost(save, k);
          return `<article><h3>${upgrades[k].name} <small>LV. ${n} / ${MAX_RANK}</small></h3><p>${upgrades[k].desc}</p><button data-buy="${k}" ${full || save.shards < price ? 'disabled' : ''}>${full ? '已满级' : '注入 ' + price + ' 星屑'}</button></article>`;
        })
        .join('')}</div>
      <h3>核心遗物 · ${save.equipped.length} / 2</h3><div class="grid relics">${LEVELS.map(l=>{
        const owned=save.discovered.includes(l.id),worn=save.equipped.includes(l.id);
        return `<article class="${worn?'earned':''}"><h3>${l.treasure}</h3><p>${relics[l.id]}</p><button data-equip="${l.id}" aria-pressed="${worn}"
          ${!owned||(!worn&&save.equipped.length>=2)?'disabled':''}>${!owned?l.name+' · 未发现':worn?'卸下':save.equipped.length===2?'槽位已满':'装配'}</button></article>`;
      }).join('')}</div><h3>战斗补给</h3>${inventory(save)}`;
      break;
    case 'archive':
      body = `<p class="duo">${fullCollection(save)?'✧ 图鉴圆满 · '+masterTitle+' · 星冕光环已装备':
        '击败所有敌人与执政官、获取每种祝福并遇见所有精英词缀，解锁「'+masterTitle+'」与星冕光环。'}</p>
      <p>成就　${Object.keys(medals).filter((k) => save.achievements.includes(k)).length} / ${Object.keys(medals).length}　·　达成时自动获得 20 星屑，可在标题展示 3 枚徽章</p>
      <div class="grid medals">${Object.entries(medals)
        .map(
          ([key, [label, desc]]) =>
            `<article class="${save.achievements.includes(key) ? 'earned' : ''}"><strong>${save.achievements.includes(key) ? '✦' : '◇'}　${label}</strong><p>${desc}</p>${save.achievements.includes(key)?`<button data-badge="${key}" aria-pressed="${save.badges.includes(key)}" ${!save.badges.includes(key)&&save.badges.length>=3?'disabled':''}>${save.badges.includes(key)?'取消展示':'展示徽章'}</button>`:''}</article>`,
        )
        .join('')}</div>
      ${enemyArchive(save,'敌人图鉴',archiveIds)}
      ${enemyArchive(save,'执政官',archonIds)}
      <h3>精英词缀　${save.affixesSeen.length} / ${Object.keys(affixes).length}</h3>
      <div class="grid">${Object.entries(affixes).map(([key,[label,desc]])=>{
        const known=save.affixesSeen.includes(key);
        return `<article data-affix="${key}" class="${known?'earned':''}">${known?label+'<p>'+desc+'</p>':'未记录 · 进入精英远征或双印角斗场'}</article>`;
      }).join('')}</div>
      <h3 id="blessing-archive">试炼祝福图鉴</h3>
      <p>已遇见 ${save.blessingsSeen.length} / ${Object.keys(blessings).length}　·　已获取 ${save.blessingsTaken.length} / ${Object.keys(blessings).length}</p>
      <div class="grid">${Object.entries(blessings).map(([key,[label,desc]])=>{
        const acquired=save.blessingsTaken.includes(key),seen=save.blessingsSeen.includes(key);
        return `<article data-blessing="${key}" class="${acquired?'earned':''}"><strong>${seen?label:'未知祝福'}</strong><small>${acquired?'✦ 已获取':seen?'◇ 已遇见':'尚未遇见'}</small><p>${seen?desc:'在星环试炼的三选一中发现'}</p></article>`;
      }).join('')}</div>
      <h3>双重共鸣 · 同时持有自动触发</h3>
      <div class="grid">${Object.values(duos).map(d=>`<article><strong>${d.name}</strong>
        <p>${d.pair.map(id=>blessings[id][0]).join(' ＋ ')}<br>${d.effect}</p></article>`).join('')}</div>
      <h3>秘藏　${save.discovered.length} / 3</h3>
      ${LEVELS.map((l) => `<p>${l.name}　·　${save.discovered.includes(l.id) ? l.treasure + '　' + l.lore : '前往升降台外侧的浮岛'}</p>`).join('')}`;
      break;
    case 'settings':
      body = `${(['music', 'sfx', 'sensitivity'] as const).map((k, i) => `<label>${['环境音量', '音效音量', '视角灵敏度'][i]} <output>${s[k].toFixed(2)}</output><input id="${k}-range" data-setting="${k}" type="range" min="${i === 2 ? 0.4 : 0}" max="${i === 2 ? 2 : 1}" step=".01" value="${s[k]}"></label>`).join('')}
      <label>画面质量<select id="quality-select" data-setting="quality">${['high', 'balanced', 'low'].map((q, i) => `<option value="${q}" ${s.quality === q ? 'selected' : ''}>${['高 · 2048 阴影', '平衡 · 1024 阴影', '性能 · 关闭阴影'][i]}</option>`).join('')}</select></label>
      <p>高画质开启环境反射与辉光，平衡模式保留反射。设备不支持浮点渲染时自动关闭这两项。卡顿时可选择性能模式。</p>
      ${(['motion', 'invertY', 'muted'] as const).map((key, i) => `<label>${['镜头震动与菜单动效', '反转垂直视角', '全部静音'][i]}<input type="checkbox" data-setting="${key}" ${s[key] ? 'checked' : ''}></label>`).join('')}
      <div class="buttons"><button id="export-save">导出 JSON 存档</button><button id="import-save">导入 JSON 存档</button></div>
      <input id="backup-file" type="file" accept=".json,application/json" hidden>
      <button class="danger" id="reset-save" data-menu="reset">重置本地存档</button>`;
      break;
    case 'import':
      body=`<p>导入会替换本机存档并结束当前远征。可先导出本机备份。</p><p id="backup-info"></p>
        <div class="buttons"><button data-close>取消</button><button class="danger" id="confirm-import">确认替换</button></div>`;
      break;
    case 'reset':
      body = `<p>这会永久清除本机的所有远征记录、遗物、成就和设置。</p><div class="buttons"><button data-close>取消</button><button id="confirm-reset" class="danger">确认清除</button></div>`;
      break;
    case 'result': {
      const g = game!;
      body = `<h3>${g.level.name}　·　${g.mode === 'daily' ? '猎场撤离 · 第 '+g.wave+' 波' : g.mode==='tower'?'星环试炼 · 第 '+g.wave+' 层':g.mode==='rush'?'执政官连战 · '+recordTime(g.elapsed):g.mode === 'veteran' ? '精英远征' : g.index === 2 ? '熔心重燃，群岛重归星轨。' : '下一站 · ' + LEVELS[g.index + 1].name}</h3>
        <div class="stats">${stat('评级',g.rating)}${stat('用时', time(g.elapsed))}${stat('受击次数',g.hits)}${stat('完美闪避',g.dodges)}${stat('最高连击', g.peak)}${stat('重启', g.deaths)}${stat('得分', g.score)}</div>
        <p>${g.mode === 'daily' ? (save.daily.stamp === g.stamp ? '今日最佳　' + save.daily.score : '已跨日 · 本次不计入今日成绩') : g.failed?'星轨断开 · 重新挑战可再度出发': g.mode==='rush'?'连战速通榜 · 最快 '+recordTime(save.records.rush[0]):g.level.lore}</p><p>星屑余额　${save.shards}　·　累计经验　${save.xp}</p>
        <div class="buttons">${g.mode === 'story' && g.index < 2 ? `<button class="primary" data-index="${g.index + 1}">前往下一站</button>` : '<button data-menu="map">世界地图</button>'}<button id="retry">再次挑战</button>${hubButton}<button data-menu="upgrade">角色与遗物</button><button id="pause-title">返回标题</button></div>`;
      break;
    }
    case 'error':
      body = `<p>${error}</p><button id="reload">重新载入</button>`;
  }
  return `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="heading" id="${menu}-screen"><header><div><small>${tag}</small><h2 id="heading">${name}</h2></div><button class="round" ${menu==='decision'?'id="pause-title" title="离开本局" aria-label="离开本局"':'data-close aria-label="关闭"'}>${icon('close')}</button></header>${body}</section>`;
}
