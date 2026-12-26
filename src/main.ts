import './style.css';
import { bindTouch } from './touch';
import { AetherfallGame } from './game';
import { clamp, LEVELS } from './levels';
import { AudioDirector } from './audio';
import { dailySeed, ensureDaily, KEY, loadSave, resetSave, saveChangedElsewhere, saveGame } from './save';
import { buy } from './progression';
import { panorama } from './panorama';
import { icon } from './icons';
import { hudMarkup, updateHud, showDamage, clearDamage } from './hud';
import { panel, title, type Panel } from './menus';
import type { Mode, Upgrade, SaveData } from './types';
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
  drag = false;
let previousFocus: HTMLElement | null = null;
function notify(text: string) {
  message.textContent = text;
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
  const focus =
    overlay.querySelector<HTMLElement>('.primary, .choice:not(:disabled), input') ??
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
  const current = stack.pop();
  if (stack.length) {
    drawPanel();
    return;
  }
  overlay.replaceChildren();
  overlay.hidden = true;
  menu.inert = hud.inert = false;
  if (current === 'pause') resume();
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
    if (document.hidden) openPanel('pause');
    if (mode !== 'daily' && (restore || !document.body.classList.contains('touch')))
      notify((restore ? '已恢复 · ' : '') + game.level.name + '　·　' + game.level.objective);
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
  if (!game || !view || !active()) return;
  const dt = clamp((now - last) / 1000, 0, 0.25);
  last = now;
  game.advance(dt);
  for (const event of game.events) {
    if (event.effect === 'return') clearTouch();
    audio.play(event.effect);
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
  if (game.finished) {
    openPanel('result');
    return;
  }
  frame = requestAnimationFrame(tick);
}
function completedByInput() {
  if (!game?.finished) return;
  for (const event of game.events) audio.play(event.effect);
  game.events.length = 0;
  openPanel('result');
}

app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b || !loading.hidden || b.disabled || b.dataset.input) return;
  audio.start();
  audio.sound('menu');
  const { menu: next, index, mode, buy: key } = b.dataset;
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
      void launch(save.checkpoint?.index ?? save.level, 'story', !!save.checkpoint);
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
    drag = true;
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
  if (e.button === 2) drag = false;
  if (e.button === 0 && active()) game!.release('Mouse0');
});
document.addEventListener('pointerlockchange', syncPointerLock);
window.addEventListener('mousemove', (e) => {
  if (!(drag || document.pointerLockElement === canvas) || !active() || !game) return;
  const s = save.settings.sensitivity * 0.00235;
  if (!game.target) game.yaw += e.movementX * s;
  game.pitch = clamp(game.pitch + e.movementY * s * (save.settings.invertY ? -1 : 1), 0.06, 1.1);
});
canvas.addEventListener(
  'wheel',
  (e) => {
    if (active() && game) game.zoom = clamp(game.zoom + e.deltaY * 0.005, 3.4, 10);
  },
  { passive: true },
);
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
