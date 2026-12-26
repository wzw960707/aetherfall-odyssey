import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// A portable profile drives the actual menus in the production build. This
// also checks that new encounters use the same save as title and pause screens.
export async function expansion(open,url,output) {
  const p=await open({viewport:{width:960,height:650}});
  const click=selector=>p.click(selector);
  const wait=selector=>p.waitForSelector(selector);
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('aetherfall-save-v1')));
  const esc=()=>p.keyboard.press('Escape');
  const shot=name=>p.screenshot({path:join(output,name+'.png')});
  await p.goto(url);
  await wait('#title-combo kbd');
  await click('#help-btn');
  await wait('#help-screen .combo-guide');
  await esc();
  await click('#settings-btn');
  await p.selectOption('#quality-select','low');
  const ready=p.waitForEvent('download');
  await click('#export-save');
  const file=await ready;
  const profile=JSON.parse(await readFile(await file.path(),'utf-8'));
  assert.equal(profile.version,1);
  const upload=contents=>p.setInputFiles('#backup-file',{
    name:'save.json',mimeType:'application/json',buffer:Buffer.from(contents),
  });
  await upload('{');
  await p.waitForFunction(()=>document.querySelector('#message').textContent.includes('格式'));
  assert.equal((await saved()).shards,0);
  Object.assign(profile,{
    level:2, shards:600, xp:4600, discovered:['sky','crystal','ember'],
    cleared:['sky','crystal','ember'], achievements:['strike','explorer'],
    records:{wave:12,floor:8,score:5000,rush:[84.21,68.12]},
    checkpoint:{index:0,guards:true,activated:[0,1,2],defeated:[0,1,2,3,4],
      collected:[],missingHealth:118,enemyHealth:[0,0,0,0,0,75,44,44],hits:2,dodges:1,elapsed:70},
  });
  await upload(JSON.stringify(profile));
  await wait('#import-screen');
  assert.equal((await saved()).shards,0);
  await click('#confirm-import');
  await click('#archive-btn');
  const collection=await p.evaluate(()=>({
    archives:[...document.querySelectorAll('[data-enemy]')].map(n=>n.dataset.enemy),
    affixesSeen:[...document.querySelectorAll('[data-affix]')].map(n=>n.dataset.affix),
    blessingsTaken:[...document.querySelectorAll('[data-blessing]')].map(n=>n.dataset.blessing),
  }));
  assert.equal(collection.archives.length,11);
  assert.ok(collection.blessingsTaken.length>=15);
  assert.equal(collection.affixesSeen.length,3);
  await click('[data-badge="strike"]');
  await esc();
  assert.match(await p.textContent('#showcase'),/初斩/);
  await click('#upgrade-btn');
  await click('[data-equip="sky"]');
  await click('[data-equip="ember"]');
  assert.ok(await p.isDisabled('[data-equip="crystal"]'));
  await click('[data-equip="ember"]');
  await click('[data-equip="crystal"]');
  await click('[data-stock="heal"]');
  await click('[data-stock="shock"]');
  const data=await saved();
  assert.equal(data.shards,510);
  assert.deepEqual(data.equipped,['sky','crystal']);
  assert.deepEqual(data.supplies,{heal:1,shock:1});
  await esc();
  await p.reload();
  await click('#start-btn');
  await p.waitForFunction(()=>document.querySelector('#boss-name').textContent.includes('精英重卫'));
  await wait('#compass-detail.healing');
  assert.match(await p.textContent('#boss-name'),/Ⅱ/);
  assert.match(await p.textContent('#objective-hint'),/光桥/);
  await p.keyboard.press('1');
  await p.keyboard.press('2');
  await p.waitForFunction(()=>document.querySelector('#supply-belt').hidden);
  await p.waitForSelector('#compass-detail:not(.healing)');
  assert.deepEqual((await saved()).supplies,{heal:0,shock:0});
  await shot('guard');
  await p.keyboard.press('p');
  await click('#pause-title');
  const checkpoint=(await saved()).checkpoint;
  await click('#trials-btn');
  assert.equal(await p.locator('.records li').count(),2);
  assert.match(await p.locator('.records li').first().innerText(),/1:08/);
  await click('#launch-tower');
  await wait('#decision-screen');
  assert.equal(await p.locator('.blessings button').count(),3);
  await shot('blessing');
  await p.locator('.blessings button').first().click();
  await p.waitForFunction(()=>document.querySelector('#objective-title').textContent.includes('星环试炼'));
  await shot('tower');
  await p.keyboard.press('p');
  assert.match(await p.textContent('#pause-screen'),/本局祝福/);
  await click('#pause-title');
  await click('#trials-btn');
  await click('#launch-rush');
  await p.waitForFunction(()=>document.querySelector('#boss-name').textContent.includes('晶窟领航员幻影'));
  await wait('#boss-intro');
  assert.match(await p.textContent('#intro-name'),/晶窟领航员幻影/);
  assert.match(await p.textContent('#intro-subtitle'),/晶壁/);
  await shot('rush');
  await p.keyboard.press('p');
  await click('#pause-title');
  assert.deepEqual((await saved()).checkpoint,checkpoint);
  await click('#daily-btn');
  assert.match(await p.textContent('#daily-screen'),/历史最高波/);
  await esc();
  await click('#world-btn');
  assert.match(await p.textContent('#map-screen'),/狂风/);
  await click('[data-mode="veteran"][data-index="1"]');
  await p.waitForFunction(()=>document.querySelector('#buffs').textContent.includes('共鸣护盾'));
  await p.keyboard.press('p');
  assert.match(await p.textContent('#pause-screen'),/平台边缘/);
  await click('#pause-title');
  assert.deepEqual((await saved()).checkpoint,checkpoint);
  // Import a complete codex and enter the sanctuary through the chart menu,
  // retaining the existing campaign checkpoint. Exercise real movement and E.
  await click('#settings-btn');
  await upload(JSON.stringify({...await saved(),...collection}));
  await wait('#import-screen');
  await click('#confirm-import');
  assert.match(await p.textContent('#showcase'),/万象星主/);
  await click('#world-btn');
  await click('#map-screen [data-mode="hub"]');
  await p.waitForFunction(()=>document.querySelector('#zone-name').textContent==='星守圣所');
  assert.match(await p.textContent('#hero-title'),/万象星主/);
  const diagonal=async (key,condition)=>{
    await p.keyboard.down(key);
    await p.keyboard.down('w');
    await p.waitForFunction(condition);
    await p.keyboard.up('w');
    await p.keyboard.up(key);
  };
  await diagonal('a',()=>document.querySelector('#interact').textContent.includes('锻造台'));
  await p.keyboard.press('e');
  await wait('#upgrade-screen');
  assert.match(await p.textContent('#upgrade-screen'),/星冕光环/);
  await click('[data-buy="core"]');
  await esc();
  await wait('#hud:not([inert])');
  assert.equal((await saved()).upgrades.core,1);
  await p.keyboard.press('p');
  await click('#rescue');
  await wait('#hud:not([inert])');
  await diagonal('d',()=>!document.querySelector('#training').hidden);
  await p.keyboard.press('Tab');
  await p.keyboard.down('w');
  await p.keyboard.down('q');
  await p.waitForFunction(()=>parseFloat(document.querySelector('#dps').textContent)>0);
  await p.keyboard.up('w');
  await p.waitForFunction(()=>!document.querySelector('#combo').hidden);
  await p.keyboard.up('q');
  assert.match(await p.textContent('#training-hit'),/单次 [1-9]/);
  await shot('training');
  await p.keyboard.press('p');
  await click('#pause-title');
  assert.deepEqual((await saved()).checkpoint,checkpoint);
  console.log('Master profile, hub anvil, training DPS, hit readout and checkpoint verified');
  await p.close();
  console.log('Backup, badges, relic slots, consumables, guards, healing compass, trial rooms, rush and veteran verified');
}
