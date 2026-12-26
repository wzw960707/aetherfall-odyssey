import {scenes} from './scenes.mjs';
import {expansion} from './expansion.mjs';
import { mobile } from './mobile.mjs';
import { observeRendering, verifyRendering } from './rendering.mjs';
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const output = process.env.QA_OUTPUT || 'qa-screenshots';
await mkdir(output, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ||
  ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
const url = server.resolvedUrls.local[0];
const errors = [];
let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  const open = async (options = {}) => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, ...options });
    page.setDefaultTimeout(30000);
    page.on('pageerror', (e) => errors.push(e.stack));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status());
    });
    return page;
  };
  const p = await open();
  await p.addInitScript(observeRendering);
  const press = (key) => p.keyboard.press(key);
  const click = (selector) => p.locator(selector).click();
  const visible = (selector) => p.locator(selector).waitFor({ state: 'visible' });
  const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('aetherfall-save-v1')));
  const text = (selector) => p.locator(selector).textContent();
  const capture = async (name) => {
    const png = await p.screenshot({ path: join(output, name + '.png') });
    assert(png.length > 35000, 'suspiciously empty screenshot: ' + name);
  };
  const titleLayout = async () => {
    const issues = await p.evaluate(() => {
      const nodes = [...document.querySelectorAll('#title-screen button,h1,.english')];
      const boxes = nodes.map((n) => n.getBoundingClientRect());
      return nodes
        .filter((n, i) => {
          const b = boxes[i];
          return (
            b.x < 0 ||
            b.right > innerWidth + 1 ||
            b.y < 0 ||
            b.bottom > innerHeight + 1 ||
            n.scrollWidth > n.clientWidth + 2 ||
            boxes.some(
              (a, j) =>
                i !== j && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
            )
          );
        })
        .map((n) => n.id || n.nodeName);
    });
    assert.deepEqual(issues, [], 'title clipped or overlapped ' + issues.join(','));
  };
  await p.goto(url);
  await p.evaluate(() => document.fonts.ready);
  await visible('#start-btn');
  await titleLayout();
  await capture('title');
  assert.equal(await p.evaluate(() => document.fonts.check('700 60px Title', '以太坠落')), true);
  assert.equal(
    await p.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => r.name.includes('/three-')),
    ),
    false,
  );
  console.log(
    'Title, local font and deferred 3D verified',
    await p.evaluate(() =>
      Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
    ),
    'ms to DOMContentLoaded',
  );
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [360, 640],
    [1280, 720],
  ]) {
    await p.setViewportSize({ width, height });
    await titleLayout();
  }
  await click('#sound-btn');
  assert.equal((await saved()).settings.muted, true);
  await click('#sound-btn');
  await click('#world-btn');
  await visible('#map-screen');
  assert.equal(await p.locator('.choice:disabled').count(), 2);
  await capture('map');
  await press('Escape');
  await visible('#title-screen:not([inert])');
  for (const id of ['upgrade', 'archive', 'help']) {
    await click('#' + id + '-btn');
    await visible('#' + id + '-screen');
    await click('[data-close]');
  }
  await click('#settings-btn');
  await p.selectOption('#quality-select', 'balanced');
  await p.locator('#sensitivity-range').fill('1.35');
  await click('#reset-save');
  await press('Escape');
  await visible('#settings-screen');
  await press('Escape');
  await p.reload();
  await visible('#start-btn');
  assert.equal((await saved()).settings.sensitivity, 1.35);
  await click('#start-btn');
  await visible('#hud');
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '星守圣所');
  assert.equal((await saved()).checkpoint,undefined);
  await capture('hub');
  await p.keyboard.down('w');
  await visible('#interact[data-input="KeyE"]');
  await p.keyboard.up('w');
  assert.match(await text('#interact'),/星图台/);
  await press('e');
  await visible('#map-screen');
  await click('#map-screen [data-menu="trials"]');
  await visible('#launch-tower');
  await press('Escape');
  await press('Escape');
  await visible('#hud:not([inert])');
  assert.equal((await saved()).checkpoint,undefined);
  await press('e');
  await click('#map-screen .choice[data-index="0"]');
  console.log('Sanctuary, star chart, trial selection and checkpoint isolation verified');
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '浮空遗迹');
  await capture('sky');
  await verifyRendering(p, 'balanced');
  assert.equal(await p.locator('#game-canvas').evaluate((c) => !!c.getContext('webgl2')), true);
  const before = await text('#compass-detail');
  await p.mouse.move(520, 420);
  await p.mouse.down({ button: 'right' });
  await p.mouse.move(690, 420);
  await p.mouse.up({ button: 'right' });
  await p.waitForFunction((s) => document.querySelector('#compass-detail').textContent !== s, before);
  await p.keyboard.down('w');
  await p.waitForTimeout(480);
  await p.keyboard.up('w');
  await press('Space');
  await press('Shift');
  await press('r');
  await p.keyboard.down('f');
  await p.waitForFunction(() => document.querySelector('#ability-f span').textContent.includes('%'));
  await p.keyboard.up('f');
  await press('q');
  await press('Tab');
  await press('p');
  await visible('#pause-screen');
  await capture('pause');
  const cp = (await saved()).checkpoint;
  assert(cp && cp.index === 0 && cp.elapsed > 0);
  await click('#pause-settings');
  await p.selectOption('#quality-select', 'low');
  await p.evaluate(() => window.drawn.clear());
  await press('Escape');
  await visible('#pause-screen');
  await click('#pause-resume');
  await visible('#hud:not([inert])');
  await p.waitForFunction(() => document.querySelector('#game-canvas').width < innerWidth);
  await p.waitForFunction(() => window.drawn.has('pbr'));
  await verifyRendering(p, 'low');
  await p.mouse.click(550, 350);
  await p.waitForFunction(() => document.pointerLockElement?.id === 'game-canvas');
  await p.mouse.move(640, 360);
  await p.mouse.click(620, 330);
  await p.evaluate(() => document.exitPointerLock());
  await visible('#pause-screen');
  await click('#pause-resume');
  await p.evaluate(() => window.dispatchEvent(new Event('blur')));
  await visible('#pause-screen');
  await click('#pause-title');
  await visible('#start-btn');
  assert.match(await text('#start-btn'), /继续远征/);
  await click('#daily-btn');
  await click('#launch-daily');
  await p.waitForFunction(() =>
    document.querySelector('#objective-title').textContent.includes('每日猎场'),
  );
  await capture('daily');
  await press('p');
  await click('#pause-title');
  assert.equal((await saved()).checkpoint.index, 0);
  console.log('Menus, movement, charge, pointer lock, pause, quality and daily verified');
  // Resume a completed puzzle from the v1 checkpoint, then actually walk through the portal.
  await p.evaluate(() => {
    const key = 'aetherfall-save-v1',
      profile = JSON.parse(localStorage.getItem(key));
    profile.checkpoint = {
      index: 0,
      activated: [0, 1, 2],
      defeated: [0, 1, 2, 3, 4],
      collected: [],
      missingHealth: 11,
      elapsed: 40,
    };
    localStorage.setItem(key, JSON.stringify(profile));
  });
  await p.reload();
  await visible('#start-btn');
  await click('#start-btn');
  await p.waitForFunction(() => document.querySelector('#objective-title').textContent === '穿过星门');
  assert.match(await text('#health-text'), /89 \/ 100/);
  assert.match(await text('#objective-hint'), /光桥/);
  await p.keyboard.down('w');
  await visible('#interact[data-input="KeyE"]');
  assert.match(await text('#interact'),/穿过星门/);
  assert.equal((await saved()).checkpoint.falls,0);
  await p.keyboard.up('w');
  await press('e');
  await visible('#result-screen');
  await capture('result');
  assert.match(await text('#message'),/星守日志.*新航线已开启.*幽暗晶窟/);
  for (const metric of ['评级','用时','受击次数','完美闪避','最高连击'])
    assert.ok((await text('#result-screen')).includes(metric));
  assert.match(await text('#result-screen .stats > div:first-child strong'),/^[SABC]$/);
  const complete = await saved();
  assert.equal(complete.level, 1);
  assert.equal(complete.checkpoint, undefined);
  assert(complete.cleared.includes('sky'));
  assert(complete.bestTimes.sky >= 40);
  await click('#result-screen [data-index="1"]');
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '幽暗晶窟');
  await press('p');
  await click('#pause-title');
  console.log('Checkpoint, portal, first clear reward and next region verified');
  // Seed a late-game profile rather than shipping debug controls in the client.
  await p.evaluate(() => {
    const key = 'aetherfall-save-v1',
      profile = JSON.parse(localStorage.getItem(key));
    profile.level = 2;
    profile.shards = 500;
    profile.cleared = ['sky', 'crystal'];
    delete profile.checkpoint;
    localStorage.setItem(key, JSON.stringify(profile));
  });
  await p.reload();
  await click('#upgrade-btn');
  await click('[data-buy=core]');
  assert.equal((await saved()).upgrades.core, 1);
  await press('Escape');
  await click('#world-btn');
  await click('.choice[data-index="1"]');
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '幽暗晶窟');
  assert.match(await text('#health-text'), /115/);
  await capture('crystal');
  await press('Escape');
  await click('#pause-map');
  await click('.choice[data-index="2"]');
  await visible('#boss-hud');
  await p.waitForFunction(() => document.querySelector('#boss-name').textContent.includes('420/420'));
  assert.match(await text('#objective-title'),/黑曜石长廊/);
  await capture('ember');
  await press('Escape');
  await click('#pause-settings');
  await click('#reset-save');
  await click('#confirm-reset');
  await visible('#start-btn');
  assert.equal((await saved()).shards, 0);
  assert.equal((await saved()).checkpoint, undefined);
  console.log('Save reload, upgrade, level switch, boss and reset verified');
  await p.reload();
  await visible('#start-btn');
  assert.match(await text('#start-btn'), /开始远征/);
  await click('#settings-btn');
  assert.equal(await p.locator('#quality-select').inputValue(), 'high');
  await press('Escape');
  await p.focus('#start-btn');
  await press('Enter');
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '星守圣所');
  await capture('hub-high');
  await press('p');
  await click('#pause-map');
  await click('.choice[data-index="0"]');
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '浮空遗迹');
  await capture('sky-high');
  await verifyRendering(p, 'high');
  await p.waitForFunction(() => document.querySelector('#game-canvas').width >= innerWidth);
  await press('p');
  await click('#pause-title');
  await p.close();
  await mobile(open, url, output);
  await expansion(open,url,output);
  await scenes(open,output);
  const fallback = await open({ viewport: { width: 960, height: 640 } });
  await fallback.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('storage denied');
      },
    });
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args);
    };
  });
  await fallback.goto(url);
  await fallback.click('#sound-btn');
  await fallback.waitForSelector('#storage-error');
  await fallback.click('#start-btn');
  await fallback.waitForSelector('#error-screen');
  await fallback.keyboard.press('Escape');
  await fallback.click('#settings-btn');
  await fallback.waitForSelector('#settings-screen');
  console.log('Unavailable storage and WebGL fallback verified');
  assert.deepEqual(errors, []);
  console.log('Chrome smoke PASS', browser.version(), 'screenshots:', output);
} finally {
  await browser?.close();
  server.httpServer.close();
  if (errors.length) console.error('Browser errors:', errors);
}
