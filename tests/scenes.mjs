import { createServer } from 'vite';
import assert from 'node:assert/strict';

// Drive the source modules in a separate page for deterministic snapshots of
// short-lived states. This server is never used by the production menu tests.
export async function scenes(open) {
  const server=await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false}});
  await server.listen();
  const p=await open({viewport:{width:900,height:600}});
  try {
    await p.goto(server.resolvedUrls.local[0]);
    await p.waitForSelector('#title-screen');
    const result=await p.evaluate(async()=>{
      const [{AetherfallGame,STEP},{View},{loadSave},{updateHud},{panel}]=await Promise.all([
        import('/src/game.ts'),import('/src/view.ts'),import('/src/save.ts'),import('/src/hud.ts'),import('/src/menus.ts')
      ]);
      const save=loadSave();save.settings.quality='low';
      const c=document.querySelector('#game-canvas');
      document.querySelector('#cover').hidden=true;
      document.querySelector('#title-screen').hidden=true;
      const hud=document.querySelector('#hud');
      hud.hidden=c.hidden=false;
      const view=new View(c);
      const find=(filter)=>{
        let found;
        view.scene.traverse(obj=>{if(filter(obj))found=obj});
        return found;
      };
      const draw=g=>{view.render(g,1/60);updateHud(g,view.project)};
      const g=new AetherfallGame(save,0);
      view.load(g);
      const map=document.querySelector('#mini-map').getContext('2d');
      const heights=new Set(),fill=map.fillText;
      map.fillText=function(t,...rest){heights.add(t);return fill.call(this,t,...rest)};
      Object.assign(g.enemies[0],{x:1,y:1,z:10,stun:2,broken:2});
      Object.assign(g.enemies[1],{x:-1,y:-1,z:30,action:{kind:'bolt',time:.4,duration:.5,at:g.player,radius:.65}});
      g.guide=3;
      g.drops.push({x:1,y:0,z:13,kind:'haste',life:10});
      draw(g);
      const meter=document.querySelector('.enemy-meter:not([hidden])');
      const out={
        heights:[...heights].sort(),
        status:meter?.textContent,
        arc:!!document.querySelector('.threat-arc:not([hidden])'),
        guide:find(o=>o.name==='gate-guide')?.visible,
        loot:find(o=>o.name==='loot-0')?.visible,
        wind:find(o=>o.name==='updraft')?.count,
        flock:find(o=>o.name==='distant-lights')?.count,
        debris:find(o=>o.name==='ruin-fragments')?.count,
        beacon:!!find(o=>o.name==='gate-beacon'),
      };
      g.guide=0;
      g.drops.length=0;g.enemies[1].action=null;
      draw(g);
      out.cleared=!find(o=>o.name==='gate-guide').visible&&!find(o=>o.name==='loot-0').visible&&
        !document.querySelector('.threat-arc:not([hidden])');
      const boss=new AetherfallGame(save,2);
      view.load(boss);
      out.stages=[];
      for(let phase=1;phase<=3;phase++){
        boss.boss.phase=phase;
        boss.elapsed=phase*2;
        draw(boss);
        out.stages.push({
          density:view.scene.fog.density,
          sky:find(o=>o.material?.uniforms?.zenith).material.uniforms.edge.value.getHex(),
          particles:find(o=>o.isPoints).geometry.drawRange.count,
          edges:find(o=>o.material?.name==='phase-rim').material.opacity,
        });
      }
      const d=new AetherfallGame(save,1,'daily');
      view.load(d);
      for(let wave=1;wave<=6;wave++){
        d.enemies.forEach(e=>e.dead=true);
        d.advance(STEP);
        if(wave%3===0) {
          draw(d);
          Object.assign(d.player,d.world.portal);
          d.press('KeyE');d.release('KeyE');
          const div=document.createElement('div');
          div.innerHTML=panel('decision',save,d,'');
          out.choices=[...div.querySelectorAll('[data-action]')].map(b=>b.dataset.action);
          d.choose(wave===3?'next':'exit');
        } else for(let i=0;i<145;i++)d.advance(STEP);
        if(wave===4) {
          draw(d);
          out.dailyBoss=document.querySelector('#boss-name').textContent;
        }
      }
      out.extracted=d.finished&&save.records.wave===6;
      const rush=new AetherfallGame(save,2,'rush');
      view.load(rush);
      rush.boss.cooldown=0;
      rush.advance(STEP);draw(rush);
      const phantom=find(o=>o.name==='construct-phantom');
      out.phantom=phantom.scale.x<phantom.scale.y&&!!find(o=>o.name==='refraction-path'&&o.visible);
      rush.boss.dead=true;rush.advance(STEP);draw(rush);
      out.heal=rush.world.items.filter(i=>!i.taken).length;
      while(rush.intermission)rush.advance(STEP);
      rush.boss.cooldown=0;
      rush.advance(STEP);draw(rush);
      const giant=find(o=>o.name==='construct-colossus');
      out.giant=giant.scale.x>giant.scale.y&&!!find(o=>o.name==='quake-warning'&&o.visible);
      for(let i=0;i<68;i++)rush.advance(STEP);
      draw(rush);out.band=!!find(o=>o.name==='shockwave-contact'&&o.visible);
      const tower=new AetherfallGame(save,0,'tower');
      tower.choose(tower.offers[0]);
      tower.decision='ascend';tower.choose('next');
      tower.choose(tower.offers[0]);
      view.load(tower);draw(tower);
      out.rest=!!find(o=>o.name==='sanctuary-floor')&&view.scene.fog.density<.018;
      save.archives=['phantom','colossus'];
      const archive=panel('archive',save,tower,'');
      out.archive=['晶窟领航员幻影','苍穹巨像','试炼祝福图鉴','已获取','已遇见'].every(t=>archive.includes(t));
      out.gl=c.getContext('webgl2').getError();
      view.clear();
      return out;
    });
    assert.deepEqual(result.heights,['▲','▼']);
    assert.match(result.status,/晕.*破/);
    for(const flag of ['phantom','giant','band','heal','rest','archive','arc','guide','loot','wind','debris','flock','beacon','cleared','extracted'])assert.ok(result[flag],flag);
    assert.equal(result.gl,0);
    assert.deepEqual(result.choices,['exit','next']);
    assert.match(result.dailyBoss,/阿什拉/);
    const [one,two,three]=result.stages;
    for(const key of ['density','particles','edges'])assert.ok(one[key]<two[key]&&two[key]<three[key],key);
    assert.equal(new Set(result.stages.map(s=>s.sky)).size,3);
    console.log('3D states verified: altitude, alerts, status, wind, loot, distant scenery, gate trail, daily extraction and boss phases',result.stages);
  } finally {await p.close();await server.close()}
}
