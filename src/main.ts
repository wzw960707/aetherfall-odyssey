import './style.css';
import { bindTouch } from './touch';
import { AetherfallGame } from './game';
import { clamp, LEVELS } from './levels';
import { AudioDirector } from './audio';
import { applyBackup, readBackup, dailySeed, ensureDaily, KEY, loadSave, resetSave, saveChangedElsewhere, saveGame } from './save';
import { buy, equip, stock, medals, fullCollection, masterTitle, type Medal } from './progression';
import { panorama } from './panorama';
import { icon } from './icons';
import { hudMarkup, updateHud, showDamage, clearDamage } from './hud';
import { comboGuide, panel, title, type Panel } from './menus';
import type { LevelId, Supply, Mode, Upgrade, SaveData } from './types';
import type { View } from './view';

const byId = (id: string) => document.getElementById(id)!;
const app = byId('app');
app.innerHTML = title;
const hud = byId('hud'),
  cover = byId('cover') as HTMLCanvasElement,
  canvas = byId('game-canvas') as HTMLCanvasElement;
const menu = byId('title-screen'),
  overlay = byId('overlay'),
  loading = byId('loading'),
  message = byId('message');
hud.innerHTML = hudMarkup;
panorama(cover);
const save = ensureDaily(loadSave());
let pendingBackup: SaveData | undefined;
byId('title-combo').innerHTML=comboGuide();
const audio = new AudioDirector(save.settings);
const stack: Panel[] = [];
let game: AetherfallGame | undefined;
let view: View | undefined;
let last = 0,
  frame = 0,
  nextHud = 0,
  hideMessage = 0;
let error = '',
  locked = false,
  drag = false,
  rightDown = false,
  rightMoved = false,
  rightX = 0,
  rightY = 0;
let previousFocus: HTMLElement | null = null;
function notify(text: string) {
  message.textContent = document.body.classList.contains('touch')?text.replace('[F] ',''):text;
  message.hidden = false;
  clearTimeout(hideMessage);
  hideMessage = window.setTimeout(() => (message.hidden = true), 2400);
}
function storageStatus(ok: boolean) {
  const conflict = !ok && saveChangedElsewhere(save);
  byId('storage-error').hidden = ok;
  byId('storage').hidden = !ok;
  byId('reload-save').hidden = !conflict;
  byId('storage-note').textContent = conflict
    ? '其他标签页已更改存档。本页已停止保存，重新载入会放弃本页未保存的进度。'
    : '本地存档不可用，进度仅在本次会话保留';
}
function persist() {
  game?.checkpoint();
  const ok = saveGame(save);
  storageStatus(ok);
  if (game) game.dirty = false;
  return ok;
}
function titleInfo() {
  ensureDaily(save);
  byId('showcase').textContent=(fullCollection(save)?'✧ '+masterTitle+'　':'')+save.badges.filter(k=>Object.hasOwn(medals,k)).map(k=>'✦ '+medals[k as Medal][0]).join('　');
  byId('daily-dot').hidden = save.daily.completed;
  const sound = byId('sound-btn');
  sound.innerHTML = icon(save.settings.muted ? 'muted' : 'speaker');
  sound.title = save.settings.muted ? '开启声音' : '全部静音';
  sound.setAttribute('aria-label', sound.title);
  document.body.classList.toggle('still', !save.settings.motion);
  byId('start-btn').querySelector('span')!.textContent = save.checkpoint ? '继续远征' : '开始远征';
}
function active() {
  return !!game && !game.paused && !game.finished && loading.hidden;
}
const clearTouch = bindTouch(canvas, hud, () => active() ? game : undefined, completedByInput);
function stop() {
  clearTouch();
  if (game) {
    game.paused = true;
    game.releaseInputs();
    persist();
  }
  cancelAnimationFrame(frame);
  drag = locked = false;
  if (document.pointerLockElement) document.exitPointerLock();
  message.hidden = true;
  clearDamage();
}
function home() {
  stop();
  game = undefined;
  view?.clear();
  hud.hidden = canvas.hidden = overlay.hidden = true;
  hud.inert = menu.inert = false;
  stack.length = 0;
  overlay.replaceChildren();
  menu.hidden = cover.hidden = false;
  titleInfo();
}
function drawPanel() {
  const current = stack.at(-1)!;
  overlay.hidden = false;
  menu.inert = hud.inert = true;
  overlay.innerHTML = panel(current, save, game, error);
  if(current==='import' && pendingBackup) byId('backup-info').textContent=
    '通关 '+pendingBackup.cleared.length+' / 3　·　星屑 '+pendingBackup.shards+'　·　经验 '+pendingBackup.xp;
  const focus =
    overlay.querySelector<HTMLElement>('.primary, .choice:not(:disabled), [data-action]:not(:disabled), input:not([hidden])') ??
    overlay.querySelector<HTMLElement>('button')!;
  focus.focus({ preventScroll: true });
}
function openPanel(next: Panel) {
  if (!stack.length) previousFocus = document.activeElement as HTMLElement;
  if (next === 'daily') ensureDaily(save);
  stop();
  stack.push(next);
  drawPanel();
}
function close() {
  if(stack.at(-1)==='decision')return;
  if(stack.at(-1)==='import')pendingBackup=undefined;
  const current = stack.pop();
  if (stack.length) {
    drawPanel();
    return;
  }
  overlay.replaceChildren();
  overlay.hidden = true;
  menu.inert = hud.inert = false;
  if (current === 'pause' || (game?.mode==='hub' && (current==='map'||current==='upgrade'))) resume();
  else {
    home();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }
}
function resume() {
  if (!game || game.finished) return;
  menu.hidden = cover.hidden = overlay.hidden = true;
  stack.length = 0;
  overlay.replaceChildren();
  canvas.hidden = hud.hidden = hud.inert = false;
  game.paused = false;
  last = performance.now();
  nextHud = 0;
  (document.activeElement as HTMLElement | null)?.blur();
  audio.start();
  frame = requestAnimationFrame(tick);
}
async function launch(index: number, mode: Mode = 'story', restore = false) {
  if (
    !loading.hidden ||
    !LEVELS[index] ||
    (mode === 'story' && index > save.level) ||
    (mode === 'veteran' && !save.cleared.includes(LEVELS[index].id))
  )
    return;
  stop();
  loading.hidden = false;
  audio.start();
  try {
    if (!view) {
      const module = await import('./view');
      if (!canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' })) {
        throw new Error('webgl');
      }
      view = new module.View(canvas);
    }
    const next = new AetherfallGame(save, index, mode, new Date(), restore);
    view.load(next);
    game = next;
    persist();
    resume();
    if(game.modalDecision) {
      view.render(game,0);
      updateHud(game,view.project);
      openPanel('decision');
    }
    else if (document.hidden) openPanel('pause');
    if ((mode==='story'||mode==='veteran') && (restore || !document.body.classList.contains('touch')))
      notify((restore ? '已恢复 · ' : '') + game.level.name + '　·　' + game.objective.label);
  } catch (err) {
    error =
      err instanceof Error && err.message === 'webgl'
        ? '未能创建 WebGL 2 环境。请在浏览器开启硬件加速后重新载入。'
        : '三维场景加载失败，请检查网络与图形设备后重新载入。';
    if (!(err instanceof Error && err.message === 'webgl')) console.error(err);
    openPanel('error');
  } finally {
    loading.hidden = true;
  }
}
function tick(now: number) {
  if (!game || !view || (!active() && !(game.finished && view.deathPlaying && !game.paused))) return;
  const dt = clamp((now - last) / 1000, 0, 0.25);
  last = now;
  if (!view.heroDying) game.advance(dt);
  for (const event of game.events) {
    if (event.effect === 'return') clearTouch();
    audio.play(event.effect, event.value);
    view.effect(event);
  }
  if (game.notices.length) notify(game.notices.splice(0).join('　·　'));
  view.render(game, dt);
  for (const event of game.events) {
    if ((event.effect === 'hit' || event.effect === 'hurt') && event.value)
      showDamage(event, view.project, save.settings.motion);
  }
  game.events.length = 0;
  if (now >= nextHud) {
    updateHud(game, view.project);
    nextHud = now + 40;
  }
  if (game.dirty) persist();
  if (game.finished && !view.deathPlaying) {
    showResult();
    return;
  }
  frame = requestAnimationFrame(tick);
}
function showResult() {
  openPanel('result');
  if(game?.starLog) notify(game.starLog);
}
function completedByInput() {
  if (game?.hubPanel) {
    const destination=game.hubPanel;
    game.hubPanel=undefined;
    openPanel(destination);
    return;
  }
  if(game?.modalDecision){openPanel('decision');return;}
  if (!game?.finished) return;
  for (const event of game.events) audio.play(event.effect, event.value);
  game.events.length = 0;
  showResult();
}

app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b || !loading.hidden || b.disabled || b.dataset.input) return;
  audio.start();
  audio.sound('menu');
  const { menu: next, index, mode, buy: key } = b.dataset;
  const {action, equip:relic, stock:item, badge}=b.dataset;
  if(action && game?.modalDecision) {
    const revision=game.revision;
    if(!game.choose(action))return;
    persist();
    if(game.revision!==revision) {
      view!.load(game);
      view!.render(game,0);
      updateHud(game,view!.project);
    }
    if(game.finished) {
      stack.length=0;
      completedByInput();
    } else if(game.modalDecision) drawPanel();
    else resume();
    return;
  }
  if(relic||item||badge) {
    const y=overlay.querySelector('.modal')!.scrollTop;
    if(relic && !equip(save,relic as LevelId))return;
    if(item && !stock(save,item as Supply))return;
    if(badge && save.achievements.includes(badge)) {
      if(save.badges.includes(badge))save.badges=save.badges.filter(k=>k!==badge);
      else if(save.badges.length<3)save.badges.push(badge);
    }
    game?.refresh();
    persist();
    titleInfo();
    drawPanel();
    overlay.querySelector('.modal')!.scrollTop=y;
    overlay.querySelector<HTMLElement>(relic?'[data-equip="'+relic+'"]':item?'[data-stock="'+item+'"]':'[data-badge="'+badge+'"]')?.focus({preventScroll:true});
    return;
  }
  if ('close' in b.dataset) {
    close();
    return;
  }
  if (next) {
    openPanel(next as Panel);
    return;
  }
  if (index !== undefined) {
    void launch(+index, (mode ?? 'story') as Mode, !mode && save.checkpoint?.index === +index);
    return;
  }
  if (key) {
    if (buy(save, key as Upgrade)) {
      game?.refresh();
      persist();
      drawPanel();
      overlay.querySelector<HTMLElement>('[data-buy="' + key + '"]')?.focus();
      notify('遗物强化成功');
    }
    return;
  }
  switch (b.id) {
    case 'start-btn':
      if (save.checkpoint) void launch(save.checkpoint.index,'story',true);
      else void launch(0,'hub');
      break;
    case 'launch-daily':
      void launch(dailySeed() % 3, 'daily');
      break;
    case 'pause-btn':
      if (active()) openPanel('pause');
      break;
    case 'pause-title':
      home();
      break;
    case 'retry':
      if (game) void launch(game.mode === 'daily' ? dailySeed() % 3 : game.index, game.mode);
      break;
    case 'rescue':
      game?.recover();
      close();
      break;
    case 'sound-btn':
      save.settings.muted = !save.settings.muted;
      audio.configure();
      titleInfo();
      persist();
      break;
    case 'export-save': {
      game?.checkpoint();
      const url=URL.createObjectURL(new Blob([JSON.stringify(save,null,2)],{type:'application/json'}));
      const link=document.createElement('a');
      link.href=url;
      link.download='aetherfall-'+new Date().toISOString().slice(0,10)+'.json';
      link.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),30000);
      break;
    }
    case 'import-save':
      byId('backup-file').click();
      break;
    case 'confirm-import':
      if(!pendingBackup || !applyBackup(save,pendingBackup)) {
        storageStatus(false);
        return;
      }
      pendingBackup=undefined;
      game=undefined;
      audio.configure();
      home();
      notify('存档已导入');
      break;
    case 'confirm-reset': {
      if (saveChangedElsewhere(save)) {
        storageStatus(false);
        return;
      }
      game = undefined;
      resetSave(save);
      audio.configure();
      const saved = persist();
      home();
      notify(saved ? '本地存档已重置' : '仅已重置本页进度');
      break;
    }
    case 'reload-save':
    case 'reload':
      location.reload();
      break;
  }
});
overlay.addEventListener('change',async e=>{
  const input=e.target as HTMLInputElement;
  if(input.id!=='backup-file'||!input.files?.length)return;
  const file=input.files[0];
  input.value='';
  try {
    if(file.size>512000)throw new Error();
    const data=readBackup(await file.text());
    if(!input.isConnected)return;
    pendingBackup=data;
    openPanel('import');
  }catch{
    notify('存档格式不正确，原有进度未更改');
  }
});
overlay.addEventListener('input', (e) => {
  const input = e.target as HTMLInputElement;
  const key = input.dataset.setting;
  if (!key) return;
  if (key === 'quality') {
    save.settings.quality = input.value as SaveData['settings']['quality'];
    view?.quality(save.settings.quality);
  } else if (key === 'motion' || key === 'muted' || key === 'invertY') {
    save.settings[key] = input.checked;
  } else if (key === 'music' || key === 'sfx' || key === 'sensitivity') {
    save.settings[key] = Number(input.value);
    input.previousElementSibling!.textContent = Number(input.value).toFixed(2);
  }
  titleInfo();
  audio.configure();
  persist();
});
const inputs = [
  'Digit1',
  'Digit2',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowLeft',
  'ArrowDown',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'Space',
  'KeyE',
  'KeyF',
  'KeyQ',
  'KeyR',
  'KeyZ',
  'KeyC',
  'KeyV',
  'KeyX',
  'KeyG',
  'Mouse2',
  'Tab',
];
window.addEventListener('keydown', (e) => {
  if (!loading.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.code === 'Escape' || (e.code === 'KeyP' && (active() || stack.at(-1) === 'pause'))) {
    e.preventDefault();
    if (!e.repeat) {
      if (stack.length) close();
      else if (active()) openPanel('pause');
    }
    return;
  }
  if (active()) {
    if (inputs.includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) {
        audio.start();
        game!.press(e.code);
        completedByInput();
      }
    }
  } else if (!stack.length) {
    if (e.code === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (!e.repeat) byId('start-btn').click();
    }
    if (['ArrowUp', 'ArrowDown'].includes(e.code)) {
      e.preventDefault();
      const buttons = Array.from(menu.querySelectorAll('nav button')) as HTMLButtonElement[];
      const i = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
      buttons[(i + (e.code === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
    }
  }
});
window.addEventListener('keyup', (e) => {
  if (active()) game!.release(e.code);
});
function syncPointerLock() {
  const was = locked;
  locked = document.pointerLockElement === canvas;
  if (was && !locked && active()) openPanel('pause');
  if (locked && !active()) document.exitPointerLock();
}
canvas.addEventListener('mousedown', (e) => {
  if (!active()) return;
  if (e.button === 2) {
    e.preventDefault();
    drag = true;
    rightDown = true;
    rightMoved = false;
    rightX = e.clientX;
    rightY = e.clientY;
    return;
  }
  if (e.button !== 0) return;
  if (document.pointerLockElement === canvas) {
    locked = true;
    game!.press('Mouse0');
  } else {
    try {
      if (!canvas.requestPointerLock) {
        notify('按住右键拖动旋转视角');
        return;
      }
      const request = canvas.requestPointerLock();
      // Chrome may resolve the request before delivering pointerlockchange.
      request?.then(syncPointerLock, () => notify('可按住右键拖动，或按 Z / C 转向'));
    } catch {
      notify('按住右键拖动旋转视角');
    }
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 2) {
    if (rightDown && !rightMoved && active()) {
      game!.press('Mouse2');
      game!.release('Mouse2');
      completedByInput();
    }
    rightDown = false;
    drag = false;
  }
  if (e.button === 0 && active()) game!.release('Mouse0');
});
document.addEventListener('pointerlockchange', syncPointerLock);
window.addEventListener('mousemove', (e) => {
  if (rightDown && Math.hypot(e.clientX - rightX, e.clientY - rightY) > 5) rightMoved = true;
  if (!(drag || document.pointerLockElement === canvas) || !active() || !game || game.bossIntro) return;
  const s = save.settings.sensitivity * 0.00235;
  if (!game.target) game.yaw += e.movementX * s;
  game.pitch = clamp(game.pitch + e.movementY * s * (save.settings.invertY ? -1 : 1), 0.06, 1.1);
});
canvas.addEventListener(
  'wheel',
  (e) => {
    if (active() && game && !game.bossIntro) game.zoom = clamp(game.zoom + e.deltaY * 0.005, 3.4, 10);
  },
  { passive: true },
);
canvas.addEventListener('contextmenu', e => e.preventDefault());
function inactive() {
  if (active()) openPanel('pause');
  audio.suspend();
}
window.addEventListener('blur', inactive);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) inactive();
  else titleInfo();
});
window.addEventListener('pagehide', () => {
  if (game) persist();
});
window.addEventListener('storage', (event) => {
  if ((event.key === KEY || event.key === null) && saveChangedElsewhere(save)) {
    if (active()) openPanel('pause');
    else storageStatus(false);
  }
});
window.addEventListener('resize', () => view?.resize());
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  if (game) {
    home();
    error = '图形设备连接中断。请重新载入后从安全点继续。';
    openPanel('error');
  }
});
titleInfo();
