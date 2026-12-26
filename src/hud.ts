import { icon } from './icons';
import { rank, bossNames, affixes, masterTitle, duos } from './progression';
import { dist, ventCycle } from './levels';
import { DPS_WINDOW, type AetherfallGame, type Event } from './game';
import type { Point } from './types';
const touch = navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches;
document.body.classList.toggle('touch', touch);
const keys = ['q', 'f', 'r', 'shift'],
  labels = ['Q', 'F', 'R', '⇧'];
export const hudMarkup = `
<div id="damage-vignette"></div>
<div class="vitals">
  <div class="identity">${icon('feather')} <b id="hero-title">星守者</b> <small id="level-label"></small><span id="health-text"></span></div>
  <div class="bar"><i id="health-bar"></i></div>
  <div class="bar energy"><i id="stamina-bar"></i></div>
  <div class="bar ultimate"><i id="ultimate-bar"></i></div>
  <div class="combat-state"><span id="ultimate-text">以太爆发 0%</span><span id="parry-state"></span></div>
  <div class="tiny"><span id="stamina-text"></span><span id="wallet"></span></div>
</div>
<div id="compass-detail"></div>
<div id="supply-belt" hidden><button data-input="Digit1" aria-label="应急修复液"></button><button data-input="Digit2" aria-label="以太震荡弹"></button></div>
<div class="radar"><canvas width="300" height="300" id="mini-map"></canvas><div id="zone-name"></div></div>
<div id="boss-hud"><div id="boss-name"></div><div class="bar"><i id="boss-bar"></i></div><div class="bar stagger"><i id="boss-stagger-bar"></i></div><small id="boss-state"></small></div>
<div id="boss-intro" role="status" hidden><small>ARCHON</small><strong id="intro-name"></strong><span id="intro-subtitle"></span></div>
<div id="training" hidden><strong id="dps"></strong><small id="training-hit"></small></div>
<div id="inscription"  role="status" hidden></div>
<div id="marker" aria-hidden="true"></div><button id="interact" hidden></button><div id="combo"></div>
<div id="move-stick" aria-label="拖动摇杆移动"><i></i></div>
<div class="hotkeys">${(['sword', 'gem', 'sun', 'bolt', 'jump', 'target'] as const).map((symbol, i) => {
  const label = ['轻击', '重击', '能量弹', '冲刺', '跳跃', '锁定'][i];
  const key = ['KeyQ','KeyF','KeyR','ShiftLeft','Space','Tab'][i];
  const tag = touch ? 'button' : 'div';
  return `<${tag} class="skill" id="ability-${keys[i] ?? key}" ${touch ? `data-input="${key}" aria-label="${label}"` : ''}>${icon(symbol)}<span>${touch ? '' : labels[i] ?? ''}</span><small>${label}</small></${tag}>`;
}).join('')}<button class="skill combat-skill" id="ability-c" data-input="KeyC" aria-label="精准格挡">${icon('target')}<span>C</span><small>格挡</small></button><button class="skill combat-skill" id="ability-x" data-input="KeyX" aria-label="以太爆发">${icon('sun')}<span>X</span><small>爆发</small></button></div>
<div class="objective"><small id="objective-progress"></small><strong id="objective-title"></strong><div id="objective-hint"></div><div id="buffs" hidden></div></div>
<div id="tips">${touch ? '左侧摇杆移动 · 滑动画面转向 · 双指缩放' : 'WASD 移动　·　空格 跳跃　·　点击锁定视角　·　Esc 暂停'}</div>
<button id="pause-btn" aria-label="暂停">${icon('pause')}</button>`;
type Project = (p: Point, h: number) => { x: number; y: number; z: number };
const id = (s: string) => document.getElementById(s)!;
function set(name: string, value: string) {
  const el = id(name);
  if (el.textContent !== value) el.textContent = value;
}
function bar(name: string, ratio: number) {
  id(name + '-bar').style.transform = 'scaleX(' + Math.max(0, ratio) + ')';
}
// A projected target can pass behind a panel as the camera turns. Keep its
// compass and minimap indicators visible without drawing over the panel text.
let panels: NodeListOf<HTMLElement> | undefined;
function covered(x: number, y: number) {
  panels ??= document.querySelectorAll(
    '#hud > div:not(#marker, #damage-vignette), #pause-btn, #interact, #message, #storage-error',
  );
  for (const panel of panels) {
    if (panel.hidden) continue;
    const rect = panel.getBoundingClientRect();
    if (x + 12 > rect.left && x - 12 < rect.right && y + 12 > rect.top && y - 12 < rect.bottom)
      return true;
  }
  return false;
}
function map(g: AetherfallGame, target: Point) {
  const c = (id('mini-map') as HTMLCanvasElement).getContext('2d')!;
  const {minX,maxX,minZ,maxZ} = g.world.bounds;
  const size = c.canvas.width;
  // Fit even the corners inside the circular mask. Keep icons legible on
  // long maps by sizing those in canvas pixels instead of world metres.
  const scale = (size-20)/Math.hypot(maxX-minX,maxZ-minZ);
  const unit = 5/scale;
  c.resetTransform();
  c.clearRect(0,0,size,size);
  c.setTransform(scale,0,0,scale,(size-(minX+maxX)*scale)/2,(size-(minZ+maxZ)*scale)/2);
  for (const f of g.world.floors) {
    if (!f.active) continue;
    c.fillStyle = f.brittle?'#f29960c2':f.lift || f.ferry || f.bridge ? '#76dac8a9' : '#7fa3bd58';
    c.strokeStyle = '#b0d9eb8a';
    c.lineWidth = .23*unit;
    if(f.radius) {
      c.beginPath();
      if(f.sides) {
        for(let i=0;i<f.sides;i++){
          const a=i*Math.PI*2/f.sides;
          c.lineTo(f.x+f.radius*Math.cos(a),f.z+f.radius*Math.sin(a));
        }
        c.closePath();
      } else c.arc(f.x,f.z,f.radius,0,Math.PI*2);
      c.fill();c.stroke();
      continue;
    }
    c.fillRect(f.x - f.w / 2, f.z - f.d / 2, f.w, f.d);
    c.strokeRect(f.x - f.w / 2, f.z - f.d / 2, f.w, f.d);
  }
  function dot(p: Point, color: string, r: number) {
    c.beginPath();
    c.fillStyle = color;
    c.arc(p.x, p.z, r*unit, 0, Math.PI * 2);
    c.fill();
  }
  function height(p:Point) {
    if(Math.abs(p.y-g.player.y)<.55)return;
    c.fillStyle=p.y>g.player.y?'#fff3ae':'#a1eaff';
    c.font='bold '+(3*unit)+'px sans-serif';
    c.fillText(p.y>g.player.y?'▲':'▼',p.x+unit,p.z+unit);
  }
  for(const w of g.world.winds)dot(w,'#69ecff91',Math.max(1.1,w.radius/unit));
  for(const pad of g.world.pads)dot(pad,'#71fff4',.92);
  for(const s of g.world.switches)if(s.hitAt===undefined)dot(s,'#ee83ff',1.1);
  for(const c of g.world.pillars)if(!c.broken)dot(c,'#8093a7',.62);
  for(const vent of g.world.vents) {
    const {phase} = ventCycle(vent,g.elapsed);
    dot(vent,phase==='cooldown'?'#703f48':phase==='warning'?'#ff483d':'#ffac2c',vent.radius/unit);
  }
  for(const s of g.world.secrets)if(!s.opened && dist(s.chest,g.player)<14)dot(s.chest,'#ffd160',.94);
  for (const l of g.world.landmarks) if (!l.used && !(l.kind==='well'&&g.ready)) {
    dot(l,l.kind==='forge'?'#ff9754':l.kind==='offering'?'#ff5a9c':l.kind==='chest'?'#c394ff':'#8cfff3',1.04);
  }
  for (const e of g.livingTargets){dot(e, e.training?'#ffca72':'#ff7962', e.kind === 'boss' ? 1.5 : 0.84);height(e);}
  for (const item of g.world.items) if (!item.taken && item.kind === 'health') dot(item, '#67fcc2', 0.68);
  for (const node of g.world.nodes) if (node.hp) {
    dot(node, node.kind==='ore'?'#a7f8ef':'#f3ebdb', 0.75);
    if(node.kind!=='plate')height(node);
  }
  if (target !== g.player) {
    dot(target, '#f3c65466', 2.7);
    dot(target, '#ffdc64', 1.4);
  }
  c.translate(g.player.x, g.player.z);
  c.rotate(g.yaw);
  c.scale(unit,unit);
  c.fillStyle = '#fff';
  c.beginPath();
  c.moveTo(0, -2.2);
  c.lineTo(1.5, 1.7);
  c.lineTo(0, 0.95);
  c.lineTo(-1.5, 1.7);
  c.closePath();
  c.fill();
}
// Reuse UI nodes across waves. Anchor meters to world coordinates, but keep
// their dimensions in CSS pixels so distant enemy status remains legible.
const indicators: HTMLElement[] = [];
function threats(g:AetherfallGame,project:Project) {
  let i=0;
  const used: Array<[number,number]>=[];
  for (const foe of g.livingTargets) {
    if (foe.training) continue;
    const pos=project(foe,foe.kind==='boss'?2.2:1.25);
    const off=Math.abs(pos.z)>1||Math.abs(pos.x)>1||Math.abs(pos.y)>1;
    if(off?!foe.action:foe.kind==='boss'||(!foe.revealed && !foe.stun && !foe.broken && !foe.burn &&
      !g.protectedByOre(foe) && g.target!==foe))continue;
    if(!indicators[i]) {
      const el=document.createElement('span');
      el.setAttribute('aria-hidden','true');
      el.innerHTML='<i></i><em></em><b></b>';
      id('hud').append(el);
      indicators.push(el);
    }
    const el=indicators[i++];
    el.hidden=false;
    if(off) {
      const a=Math.atan2(foe.x-g.player.x,g.player.z-foe.z)-g.yaw;
      const dx=Math.sin(a),dy=-Math.cos(a);
      const scale=Math.min((innerWidth/2-18)/(Math.abs(dx)||1e-5),(innerHeight/2-18)/(Math.abs(dy)||1e-5));
      el.className='threat-arc';
      el.style.left=innerWidth/2+dx*scale+'px';
      el.style.top=innerHeight/2+dy*scale+'px';
      el.style.transform='translate(-50%,-50%) rotate('+a+'rad)';
    } else {
      const mark=project(foe,foe.guardian?3.5:foe.kind==='warden'?2.85:2.14);
      const x=Math.max(34,Math.min(innerWidth-34,(mark.x+1)*innerWidth/2));
      let y=Math.max(24,Math.min(innerHeight-14,(1-mark.y)*innerHeight/2));
      for(let j=0;j<4 && used.some(([a,b])=>Math.abs(x-a)<68&&Math.abs(y-b)<24);j++)y-=25;
      if(y<22||covered(x,y)) {el.hidden=true;continue;}
      used.push([x,y]);
      el.className='enemy-meter'+(foe===g.target?' targeted':'');
      el.style.left=x+'px';
      el.style.top=y+'px';
      el.style.transform='translate(-50%,-50%)';
      el.querySelector('i')!.style.transform='scaleX('+foe.hp/foe.maxHp+')';
      el.querySelector('em')!.style.transform='scaleX('+foe.stagger/foe.maxStagger+')';
      el.querySelector('b')!.textContent=[
        foe.stun?'✦ 晕':'',foe.broken?'◇ 破':'',foe.grounded?'▼ 坠':'',foe.burn?'♨':'',foe.shielded||g.protectedByOre(foe)?'◈ 盾':'',
      ].filter(Boolean).join(' ');
    }
  }
  for(;i<indicators.length;i++)indicators[i].hidden=true;
}
// Anchor labels to world positions, hiding them behind HUD panels or
// the close-up interaction prompt. A small reusable pool spans room changes.
const tags:HTMLElement[]=[];
function landmarks(g:AetherfallGame,project:Project) {
  let used=0;
  const rects:DOMRect[]=[];
  function label(p:Point,h:number,text:string) {
    const pos=project(p,h);
    if(Math.abs(pos.z)>1 || Math.abs(pos.x)>.91 || Math.abs(pos.y)>.91) return;
    const x=(pos.x+1)*innerWidth/2,y=(1-pos.y)*innerHeight/2;
    if (covered(x,y)) return;
    if(!tags[used]) {
      const el=document.createElement('span');
      el.className='world-tag';
      id('hud').append(el);
      tags.push(el);
    }
    const el=tags[used++];
    el.hidden=false;
    if(el.textContent!==text)el.textContent=text;
    el.style.left=x+'px';el.style.top=y+'px';
    const r=el.getBoundingClientRect();
    if(r.left<4 || r.right>innerWidth-4 || rects.some(b=>b.left<r.right && b.right>r.left &&
        b.top<r.bottom && b.bottom>r.top)) el.hidden=true;
    else rects.push(r);
  }
  if(g.dummy && dist(g.player,g.dummy)>3.2) label(g.dummy,2.75,'训练木偶');
  for(const l of g.world.landmarks) {
    if(l.used || l===g.nearbyLandmark || (l.kind==='well' && (g.ready||g.eventBranch)) ||
       (g.room==='event' && g.eventBranch)) continue;
    const height=l.kind==='offering'||l.kind==='chest'?5.55:l.kind==='well'?1:l.kind==='chart'?3.75:3.4;
    label(l,height,g.landmarkName(l));
  }
  for(;used<tags.length;used++)tags[used].hidden=true;
}

export function updateHud(g: AetherfallGame, project: Project) {
  const o = g.objective;
  set('hero-title',g.hasMasterTitle?masterTitle:'星守者');
  id('hero-title').classList.toggle('master',g.hasMasterTitle);
  const intro=g.bossIntro;
  id('boss-intro').hidden=!intro;
  id('hud').classList.toggle('cinematic',!!intro);
  if(intro) {
    set('intro-name',intro.name);
    set('intro-subtitle',intro.subtitle);
  }
  const training=id('training');
  training.hidden=!g.dummy || (dist(g.dummy,g.player)>4.2 && !g.lastTrainingHit);
  if(!training.hidden) {
    set('dps',g.trainingDps.toFixed(1)+' DPS');
    set('training-hit',DPS_WINDOW+' 秒均伤 · 单次 '+g.lastTrainingHit+' · 格挡 '+g.parries);
  }
  set('level-label', 'LV. ' + rank(g.save));
  set('health-text', Math.ceil(g.health) + ' / ' + g.maxHealth);
  bar('health', g.health / g.maxHealth);
  bar('stamina', g.stamina / 100);
  bar('ultimate', g.ultimatePercent / 100);
  set('ultimate-text', '以太爆发 ' + Math.floor(g.ultimatePercent) + '%' + (g.ultimateCooldown ? ' · 冷却' : ''));
  set('parry-state', g.parryActive ? '精准格挡窗口' : g.plunging ? '俯冲中 · 落地冲击波' : 'C / V 格挡　F 空中俯冲');
  set('stamina-text', g.glideWarning?'动能即将耗尽':g.updraft?'上升气流':'动能 ' + Math.floor(g.stamina));
  id('stamina-text').classList.toggle('warning',g.glideWarning);
  const belt=id('supply-belt');
  belt.hidden=g.mode==='hub'||!g.save.supplies.heal&&!g.save.supplies.shock;
  for (const button of belt.querySelectorAll("button")) button.hidden=belt.hidden;
  if(!belt.hidden) {
    (['heal','shock'] as const).forEach((key,i)=>{
      const button=belt.children[i] as HTMLButtonElement;
      const label=(touch?'':(i+1)+' ')+(i?'震荡':'修复')+' ×'+g.save.supplies[key];
      if(button.textContent!==label)button.textContent=label;
      button.disabled=!g.save.supplies[key]||(!i&&g.health===g.maxHealth);
    });
  }
  set('wallet', '✦ ' + g.save.shards);
  set('zone-name', g.zoneName);
  set('objective-title', o.label);
  const effects=[g.overload?'过载 '+Math.ceil(g.overload)+'s':'',g.haste?'迅捷 '+Math.ceil(g.haste)+'s':'',
    g.shield?'◈ 护盾':'', ...g.affixes.map(k=>affixes[k][0]), ...g.duos.map(k=>'✧ '+duos[k].name)].filter(Boolean);
  id('buffs').hidden=!effects.length;
  set('buffs',effects.join(' · '));
  set('objective-hint', touch && (g.mode==='story'||g.mode==='veteran') && g.ready && o.pos === g.world.portal
    ? '靠近星门，点按穿过星门'
    : touch && o.hint.includes('按 F')
      ? '连按两次跳跃登台，重击破矿' : touch ? o.hint.replace('按 R','发射能量弹') : o.hint);
  id('inscription').hidden=!g.inscription;
  set('inscription',g.inscription??'');
  set(
    'objective-progress',
    (g.mode === 'daily' ? g.score+'分 · ' : g.mode === 'story' ? '主线 · ' : g.mode==='veteran'?'精英 · ':'') + o.count,
  );
  const boss = g.boss ?? (g.squadActive?g.guardian:undefined);
  id('boss-hud').hidden = !boss;
  if (boss) {
    set(
      'boss-name',
      (boss.guardian?'星门守卫 · 精英重卫':bossNames[boss.bossType??'ash'])+'　' +
        ['Ⅰ', 'Ⅱ', 'Ⅲ'][boss.phase - 1] +
        '　' +
        boss.hp +
        '/' +
        boss.maxHp +
        (boss.transition ? '　转阶段' : ''),
    );
    bar('boss', boss.hp / boss.maxHp);
    bar('boss-stagger', boss.stagger / boss.maxStagger);
    set('boss-state', boss.stun ? '✦ 失衡' : boss.broken ? '◇ 破甲' : '韧性 ' + Math.ceil(boss.stagger) + '/' + boss.maxStagger);
  }
  const prompt = g.prompt;
  const interact = id('interact');
  interact.hidden = !prompt;
  const key = g.interactionKey;
  if (key) interact.dataset.input = key;
  else delete interact.dataset.input;
  if (touch) {
    id('ability-Tab').setAttribute('aria-pressed', String(!!g.target));
    set('interact', key ? prompt.includes('按 E') ? '共鸣踏板' : prompt.slice(2) : prompt);
  } else set('interact', prompt);
  id('combo').hidden = g.combo < 2;
  set('combo', g.combo + ' × 连击');
  const mapAngle = ((((g.yaw * 180) / Math.PI) % 360) + 360) % 360;
  const healing=g.healing;
  const bearing=healing??o.pos;
  id('compass-detail').classList.toggle('healing',!!healing);
  const a = Math.atan2(bearing.x - g.player.x, g.player.z - bearing.z) - g.yaw;
  const dir = Math.round((Math.atan2(Math.sin(a), Math.cos(a)) * 4) / Math.PI);
  const range = Math.round(dist(o.pos, g.player));
  set(
    'compass-detail',
    (healing?'✚ 治疗': ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(mapAngle / 45) % 8] +
      '　' +
      Math.floor(mapAngle) +
      '°')+' · ' +
      ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘', '↓'][dir + 4] +
      ' ' +
      Math.round(dist(bearing,g.player)) +
      ' m',
  );
  id('tips').hidden = g.elapsed > 10 || !!prompt;
  const mark = project(o.pos, o.pos===boss ? 4 : g.world.switches.some(s=>s===o.pos) ? 1.5 : 2.4);
  const marker = id('marker');
  const x = (mark.x + 1) * 0.5;
  const y = (1 - mark.y) * 0.5;
  marker.hidden =
    !!g.world.landmarks.length && !g.ready && !g.livingTargets.some(e=>e===o.pos) ||
    range < 2 || Math.abs(mark.z) > 1 || Math.abs(mark.x) > 0.95 || Math.abs(mark.y) > 0.9 ||
    covered(x * innerWidth, y * innerHeight);
  marker.style.left = x * 100 + '%';
  marker.style.top = y * 100 + '%';
  id('damage-vignette').style.opacity = String(
    Math.max(g.hurtFlash * 3, g.health < g.maxHealth * 0.3 ? 0.52 : 0),
  );
  keys.forEach((key, i) => {
    const el = id('ability-' + key);
    const t = [g.attackCooldown, g.heavyCooldown, g.projectileCooldown, g.dashCooldown][i];
    el.classList.toggle('cooling', t > 0 || (!g.overload && g.stamina < [0, 18, 12, 25][i]));
    el.querySelector('span')!.textContent =
      i === 1 && g.charge ? Math.round((g.charge / 0.9) * 100) + '%' : t > 0 ? t.toFixed(1) : touch ? '' : labels[i];
  });
  const guard = id('ability-c');
  guard.classList.toggle('cooling', g.guardCooldown > 0);
  guard.classList.toggle('held', g.parryActive);
  guard.querySelector('span')!.textContent = g.guardCooldown > 0 ? g.guardCooldown.toFixed(1) : touch ? '' : 'C';
  const burst = id('ability-x');
  burst.classList.toggle('cooling', !g.ultimateReady);
  burst.querySelector('span')!.textContent = g.ultimateCooldown ? g.ultimateCooldown.toFixed(1) : touch ? '' : 'X';
  map(g, o.pos);
  threats(g,project);
  landmarks(g,project);
}

// Bounded pool keeps multi-target hits from growing the HUD or stacking stale timers.
const numbers: Array<{ el: HTMLElement; timer: number }> = [];
let cursor = 0;
export function clearDamage() {
  for(const el of indicators)el.hidden=true;
  for(const el of tags)el.hidden=true;
  for (const number of numbers) {
    number.el.hidden = true;
    clearTimeout(number.timer);
  }
}
export function showDamage(event: Event, project: Project, motion: boolean) {
  const screen = project(event.at, 2.12);
  if (Math.abs(screen.x) > 0.95 || Math.abs(screen.y) > 0.9 || Math.abs(screen.z) > 1) return;
  const i = cursor++ % 10;
  if (!numbers[i]) {
    const el = document.createElement('span');
    el.setAttribute('aria-hidden', 'true');
    id('hud').append(el);
    numbers[i] = { el, timer: 0 };
  }
  const number = numbers[i],
    el = number.el;
  clearTimeout(number.timer);
  el.hidden = false;
  el.className = 'damage' + (event.effect === 'hurt' ? ' incoming' : '');
  el.textContent = (event.effect === 'hurt' ? '−' : '') + event.value;
  el.style.left = 50 + screen.x * 50 + ((i % 3) - 1) * 1.4 + '%';
  el.style.top = 50 - screen.y * 50 + '%';
  el.getAnimations().forEach((a) => a.cancel());
  if (motion && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.animate(
      [
        { transform: 'translateY(0) scale(1.35)' },
        { transform: 'translateY(-12px)' },
        { transform: 'translateY(-36px)', opacity: 0 },
      ],
      { duration: 650 },
    );
  }
  number.timer = window.setTimeout(() => (el.hidden = true), 650);
}
