import assert from 'node:assert/strict';
import { join } from 'node:path';
import { observeRendering, verifyRendering } from './rendering.mjs';

async function layout(page) {
  const issues = await page.evaluate(() => {
    const panels = [...document.querySelectorAll(
      '#hud > :not(#damage-vignette, #marker), #message',
    )].filter(n => n.offsetWidth);
    const errors = [];
    for (const [i,n] of panels.entries()) {
      const rect = n.getBoundingClientRect();
      const name = n.id || n.className;
      if (rect.top < 0 || rect.left < 0 || rect.right > innerWidth + 1 ||
          rect.bottom > innerHeight + 1 || n.scrollWidth > n.clientWidth + 2) errors.push(name);
      for (const m of panels.slice(i + 1)) {
        const b = m.getBoundingClientRect();
        if (Math.min(rect.right,b.right) > Math.max(rect.left,b.left) + 1 &&
            Math.min(rect.bottom,b.bottom) > Math.max(rect.top,b.top) + 1)
          errors.push(name + ' overlaps ' + (m.id || m.className));
      }
    }
    for (const n of document.querySelectorAll('#hud button:not([hidden]), #move-stick')) {
      const b = n.getBoundingClientRect();
      if (Math.min(b.width,b.height) < 44 || !n.contains(document.elementFromPoint(
        b.left + b.width / 2, b.top + b.height / 2))) errors.push('unreachable ' + n.id);
    }
    return errors;
  });
  assert.deepEqual(issues, [], JSON.stringify(page.viewportSize()) + ' touch HUD');
}

export async function mobile(open, url, output) {
  const p = await open({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  });
  await p.addInitScript(observeRendering);
  const client = await p.context().newCDPSession(p);
  const touch = (type, ...touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  const center = async (selector, id) => {
    const {x, y, width, height} = await p.locator(selector).boundingBox();
    return {id, x: Math.round(x + width / 2), y: Math.round(y + height / 2)};
  };
  const shot = name => p.screenshot({ path: join(output, name + '.png'), scale: 'css' });
  await p.goto(url);
  await p.tap('#help-btn');
  assert.match(await p.textContent('#help-screen'), /摇杆/);
  await p.tap('[data-close]');
  await p.tap('#settings-btn');
  assert.equal(await p.inputValue('#quality-select'), 'balanced');
  await p.tap('[data-close]');
  await p.tap('#start-btn');
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '浮空遗迹');
  await layout(p);
  await verifyRendering(p, 'balanced');
  await shot('phone-sky');
  assert.equal(await p.locator('#game-canvas').evaluate(c => c.width), 390);

  const before = await p.textContent('#compass-detail');
  const finger = { id: 1, x: 118, y: 360 };
  await touch('touchStart', finger);
  await touch('touchMove', { ...finger, x: 199 });
  await touch('touchEnd');
  await p.waitForFunction(s => document.querySelector('#compass-detail').textContent !== s, before);
  assert.equal(await p.evaluate(() => document.pointerLockElement), null);

  const stick = await center('#move-stick', 1);
  const heavy = await center('#ability-f', 2);
  const north = {...stick, y: stick.y - 40};
  await touch('touchStart', stick);
  await touch('touchMove', north);
  await touch('touchStart', north, heavy);
  await p.waitForFunction(() => document.querySelector('#ability-f span').textContent.includes('%'));
  assert.ok(await p.locator('#move-stick i').evaluate(el => el.style.transform.includes('-')));
  await touch('touchCancel');
  await p.waitForFunction(() => !document.querySelector('.held') &&
    !document.querySelector('#ability-f span').textContent && !document.querySelector('#move-stick i').style.transform);
  await p.tap('#ability-Tab');
  await p.waitForSelector('#ability-Tab[aria-pressed="true"]');
  await p.tap('#ability-Tab');
  await p.waitForSelector('#ability-Tab[aria-pressed="false"]');
  await p.tap('#ability-f');
  await p.waitForFunction(() => document.querySelector('#ability-f').classList.contains('cooling'));
  await p.tap('#pause-btn');
  await p.waitForSelector('#pause-screen');
  await p.tap('#pause-resume');
  await p.waitForSelector('#hud:not([inert])');
  await p.tap('#pause-btn');
  await p.tap('#pause-title');
  // Walk the same final stretch as the keyboard test using touch alone.
  await p.evaluate(() => {
    const key = 'aetherfall-save-v1', data = JSON.parse(localStorage.getItem(key));
    data.checkpoint = { index:0, activated:[0,1,2], defeated:[0,1,2,3,4], elapsed:40 };
    data.settings.quality = 'low';
    localStorage.setItem(key, JSON.stringify(data));
  });
  await p.reload();
  await p.tap('#start-btn');
  await p.waitForFunction(() => document.querySelector('#objective-title').textContent === '穿过星门');
  await touch('touchStart', stick);
  await touch('touchMove', north);
  await p.waitForSelector('#interact[data-input="KeyE"]');
  await touch('touchEnd');
  await layout(p);
  await p.tap('#interact');
  await p.waitForSelector('#result-screen');
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('aetherfall-save-v1')).level), 1);
  await p.tap('#pause-title');
  await p.evaluate(() => {
    const key = 'aetherfall-save-v1', data = JSON.parse(localStorage.getItem(key));
    data.level = 2;
    localStorage.setItem(key, JSON.stringify(data));
  });
  await p.reload();
  await p.setViewportSize({width:320,height:568});
  await p.tap('#start-btn');
  await p.waitForSelector('#boss-hud');
  await p.waitForFunction(() => document.querySelector('#boss-name').textContent.includes('420/420'));
  await layout(p);
  await shot('phone-boss');
  for (const [width,height] of [[360,640],[430,932],[768,1024],[844,390],[390,844]]) {
    await p.setViewportSize({width,height});
    await layout(p);
  }
  await p.close();
  console.log('Touch camera, multi-touch, cancellation, lock, heavy attack, pause, portal and responsive HUD verified');
}
