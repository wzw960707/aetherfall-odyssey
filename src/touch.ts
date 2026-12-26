import { clamp } from './levels';
import type { AetherfallGame } from './game';

type Finger = { x: number; y: number };

// Controls own individual pointers. A finger sliding off a button must never
// start a camera drag or release a different finger's hold.
export function bindTouch(
  canvas: HTMLCanvasElement,
  hud: HTMLElement,
  current: () => AetherfallGame | undefined,
  pressed: () => void,
) {
  const stick = hud.querySelector<HTMLElement>('#move-stick')!;
  const knob = stick.querySelector<HTMLElement>('i')!;
  const buttons = new Map<number, { el: HTMLElement; key: string }>();
  const camera = new Map<number, Finger>();
  let move: number | undefined;
  let centerX = 0, centerY = 0, radius = 1;

  function steer(e: PointerEvent, game: AetherfallGame) {
    let dx = (e.clientX - centerX) / radius;
    let dz = (centerY - e.clientY) / radius;
    // Fractional CSS centres and finger jitter accumulate over long bridges.
    if (Math.abs(dx)<.04*Math.abs(dz)) dx=0;
    if (Math.abs(dz)<.04*Math.abs(dx)) dz=0;
    const length = Math.hypot(dx, dz);
    const scale = clamp((length - 0.12) / 0.88, 0, 1) / (length || 1);
    game.stick.x = dx * scale;
    game.stick.z = dz * scale;
    knob.style.transform = `translate(${game.stick.x * radius}px, ${-game.stick.z * radius}px)`;
  }
  function center() {
    move = undefined;
    knob.style.transform = '';
    const game = current();
    if (game) game.stick.x = game.stick.z = 0;
  }
  function span() {
    const [a, b] = camera.values();
    return Math.hypot(b.x - a.x, b.y - a.y);
  }
  function down(e: PointerEvent) {
    const game = current();
    if (!game || e.button !== 0) return;
    const id = e.pointerId;
    const el = (e.target as Element).closest<HTMLElement>('[data-input], #move-stick, #game-canvas');
    if (!el) return;
    if (el === canvas && e.pointerType === 'mouse') return;
    e.preventDefault();
    if (el === canvas) {
      if (camera.size >= 2) return;
      camera.set(id, { x: e.clientX, y: e.clientY });
    } else if (el === stick) {
      if (move !== undefined) return;
      const b = stick.getBoundingClientRect();
      centerX = b.left + b.width / 2;
      centerY = b.top + b.height / 2;
      radius = b.width * 0.32;
      move = id;
      steer(e, game);
    } else {
      const key = el.dataset.input!;
      if (game.keys.has(key)) return;
      buttons.set(id, { el, key });
      el.classList.add('held');
      game.press(key);
      pressed();
      if (!current()) return;
    }
    el.setPointerCapture(id);
  }
  function drag(e: PointerEvent) {
    const game = current();
    if (!game || game.bossIntro) return;
    if (move === e.pointerId) return steer(e, game);
    const finger = camera.get(e.pointerId);
    if (!finger) return;
    const oldSpan = camera.size === 2 ? span() : 0;
    const dx = e.clientX - finger.x, dy = e.clientY - finger.y;
    finger.x = e.clientX;
    finger.y = e.clientY;
    if (camera.size === 2) {
      game.zoom = clamp(game.zoom + (oldSpan - span()) * 0.025, 3.4, 10);
    } else {
      const s = game.save.settings;
      const gain = s.sensitivity * Math.PI / clamp(innerWidth, 320, 650);
      if (!game.target) game.yaw += dx * gain;
      game.pitch = clamp(game.pitch + dy * gain * (s.invertY ? -1 : 1), 0.06, 1.1);
    }
  }
  function end(e: PointerEvent) {
    const id = e.pointerId;
    camera.delete(id);
    if (move === id) center();
    const button = buttons.get(id);
    if (!button) return;
    buttons.delete(id);
    button.el.classList.remove('held');
    current()?.release(button.key, e.type !== 'pointerup');
  }
  for (const area of [canvas, hud]) {
    area.addEventListener('pointerdown', down);
    area.addEventListener('pointermove', drag);
    area.addEventListener('pointerup', end);
    area.addEventListener('pointercancel', end);
    area.addEventListener('lostpointercapture', end);
    area.addEventListener('contextmenu', e => e.preventDefault());
  }
  return () => {
    center();
    camera.clear();
    for (const { el } of buttons.values()) el.classList.remove('held');
    buttons.clear();
  };
}
