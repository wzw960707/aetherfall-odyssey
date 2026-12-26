import assert from 'node:assert/strict';
import { join } from 'node:path';
import { observeRendering, verifyRendering } from './rendering.mjs';

async function layout(page) {
  const issues = await page.evaluate(() => {
    const panels = [...document.querySelectorAll(
      '#hud > :not(#damage-vignette, #marker, .world-tag, #world-tag), #message',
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
  await p.waitForFunction(() => document.querySelector('#zone-name').textContent === '星守圣所');
  await shot('phone-hub');
  await layout(p);
  const hubStick=await center('#move-stick',1);
  await touch('touchStart',hubStick);
  await touch('touchMove',{...hubStick,y:hubStick.y-40});
  await p.waitForSelector('#interact[data-input="KeyE"]');
  await touch('touchEnd');
  await p.tap('#interact');
  await p.tap('#map-screen .choice[data-index="0"]');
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
  // Resume at the first takeoff ledge. Both fingers stay down through the
  // two climbs, including the landing on the island between the columns.
  await p.evaluate(() => {
    const key = 'aetherfall-save-v1', data = JSON.parse(localStorage.getItem(key));
    data.checkpoint = {index:0,activated:[0,1],camp:1,guards:true,defeated:[0,1,2,3,4],elapsed:20};
    data.settings.quality = 'low';
    localStorage.setItem(key, JSON.stringify(data));
  });
  await p.reload();
  await p.tap('#start-btn');
  await p.waitForFunction(()=>document.querySelector('#objective-hint').textContent.includes('断桥'));
  const launchStick=await center('#move-stick',1);
  const jump=await center('#ability-Space',2);
  await touch('touchStart',launchStick,jump);
  await touch('touchMove',{...launchStick,y:launchStick.y-40},jump);
  await p.waitForFunction(()=>document.querySelector('#objective-hint').textContent.includes('环形祭坛') ||
    !document.querySelector('#boss-hud').hidden);
  await p.waitForSelector('#boss-hud');
  await touch('touchEnd');
  const flight=await p.evaluate(()=>JSON.parse(localStorage.getItem('aetherfall-save-v1')).checkpoint);
  assert.deepEqual(flight.activated,[0,1,2]);
  assert.equal(flight.falls,0);
  assert.match(await p.textContent('#boss-name'),/星门守卫/);
  await p.tap('#pause-btn');
  await p.tap('#pause-title');
  // A legacy clear resumes at the ring altar. Exercise the whole north
  // bridge and high terrace, including a small thumb offset at the gate.
  await p.evaluate(() => {
    const key = 'aetherfall-save-v1', data = JSON.parse(localStorage.getItem(key));
    data.checkpoint = { index:0, activated:[0,1,2], defeated:[0,1,2,3,4], elapsed:40 };
    data.settings.quality = 'low';
    localStorage.setItem(key, JSON.stringify(data));
  });
  await p.reload();
  await p.tap('#start-btn');
  await p.waitForFunction(() => document.querySelector('#objective-title').textContent === '穿过星门');
  assert.match(await p.textContent('#objective-hint'), /光桥/);
  const altarStick = await center('#move-stick', 1);
  await touch('touchStart', altarStick);
  await touch('touchMove', {...altarStick, x:altarStick.x+2, y:altarStick.y-40});
  await p.waitForFunction(() => document.querySelector('#objective-hint').textContent.includes('穿过星门'));
  const enter=p.locator('#interact[data-input="KeyE"]', {hasText:'穿过星门'});
  await enter.waitFor({state:'visible'});
  // Keep pushing for several frames after the prompt appears. A passing
  // prompt while running off the far edge would not be tappable.
  await p.evaluate(async()=>{
    for(let i=0;i<6;i++)await new Promise(requestAnimationFrame);
  });
  await touch('touchEnd');
  await p.waitForFunction(()=>!document.querySelector('#move-stick i').style.transform);
  assert.ok(await enter.isVisible(), 'portal interaction survived joystick release');
  const arrival=await p.evaluate(()=>JSON.parse(localStorage.getItem('aetherfall-save-v1')).checkpoint);
  assert.ok(arrival.camp>=0,'landed on the northern terrace');
  assert.equal(arrival.falls,0);
  await layout(p);
  await shot('phone-gate');
  await enter.tap();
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
  await p.tap('#world-btn');
  await p.tap('#map-screen .choice[data-index="2"]');
  await p.waitForSelector('#boss-hud');
  await p.waitForFunction(() => document.querySelector('#boss-name').textContent.includes('420/420'));
  await layout(p);
  await shot('phone-boss');
  for (const [width,height] of [[360,640],[430,932],[768,1024],[844,390],[390,844]]) {
    await p.setViewportSize({width,height});
    await layout(p);
  }
  await p.close();
  console.log('Touch camera, multi-touch, cancellation, lock, heavy attack, pause, both wind columns, portal and responsive HUD verified');
}
