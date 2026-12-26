import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import assert from 'node:assert/strict';

// Drive the source modules in a separate page for deterministic snapshots of
// short-lived states. This server is never used by the production menu tests.
export async function scenes(open,output) {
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
      const named=name=>view.scene.getObjectByName(name);
      const tick=(game,n)=>{for(let j=0;j<n;j++)game.advance(STEP)};
      const tap=(game,key)=>{game.press(key);game.release(key)};
      const pose=(game,point)=>{
        Object.assign(game.player,{x:point.x,y:point.y,z:point.z});
        game.ground=game.world.floors.find(f=>f.y===point.y && f.active &&
          Math.abs(f.x-point.x)<=f.w/2 && Math.abs(f.z-point.z)<=f.d/2);
        view.effect({effect:'return',at:point});
      };
      const frames={};
      const capture=name=>{frames[name]=c.toDataURL('image/jpeg',.91).split(',')[1]};
      const wheel=named('windmill-gear');
      const angle=wheel.rotation.z;
      g.elapsed=1;
      pose(g,g.world.floors.find(f=>f.camp).camp);
      draw(g);
      capture('sky-columns');
      out.rotor=wheel.rotation.z!==angle && !!named('wind-altar');
      out.beaconAligned=named('gate-beacon').position.z<g.world.portal.z;
      const secret=g.world.secrets[0];
      pose(g,secret.chest);
      tap(g,'KeyE');
      pose(g,secret.tablet);
      tap(g,'KeyE');
      draw(g);
      out.secret=!!named('launch-cluster') && !!named('stardust-chest') && !!named('inscribed-tablet') &&
        secret.opened && document.querySelector('#inscription').textContent===secret.inscription;
      pose(g,g.world.portal);
      draw(g);
      // The final canvas transform maps the player's local origin to its
      // minimap cursor. The far gate must fit the circular mask.
      const {e,f}=map.getTransform();
      out.mapGate=Math.hypot(e-map.canvas.width/2,f-map.canvas.height/2)<map.canvas.width/2-7 && f<80;

      const cave=new AetherfallGame(save,1);
      cave.enemies.forEach(e=>e.dead=true);
      view.load(cave);
      pose(cave,{x:0,y:2,z:-14});
      draw(cave);
      capture('crystal-abyss');
      out.indoor=['cavern-vault','stalactites','crystal-columns','glow-spores','cave-light-shaft']
        .every(name=>named(name)?.visible) && !find(o=>o.isDirectionalLight || o.material?.uniforms?.weather);
      const prism=named('resonance-crystal'),deck=named('light-bridge');
      out.suspended=prism.visible&&!deck.visible&&document.querySelector('#interact').dataset.input==='KeyR';
      tap(cave,'KeyR');
      tick(cave,45);
      draw(cave);
      const height=deck.position.y;
      out.lowering=!prism.visible && deck.visible && !cave.world.floors.find(f=>f.bridge).active;
      tick(cave,50);
      draw(cave);
      capture('crystal-bridge');
      out.lowered=deck.visible && height>deck.position.y && cave.world.floors.find(f=>f.bridge).active;
      const boss=new AetherfallGame(save,2);
      view.load(boss);
      const fissure=named('fissure');
      const warning=fissure.getObjectByName('fissure-warning');
      const eruption=fissure.getObjectByName('fissure-eruption');
      pose(boss,{x:0,y:0,z:5});
      const vent=boss.world.vents[0];
      boss.elapsed=vent.period-vent.offset+.9;
      tick(boss,1);
      draw(boss);
      const ferry=named('obsidian-raft'),south=ferry.position.z;
      out.warning=warning.visible && !eruption.visible;
      tick(boss,55);
      draw(boss);
      capture('ember-geyser');
      out.erupting=!warning.visible && eruption.visible && ferry.position.z!==south;
      tick(boss,60);
      draw(boss);
      out.cool=!warning.visible && !eruption.visible;
      pose(boss,boss.world.arena.camp);
      draw(boss);
      capture('ember-ring');
      out.arena=!!named('core-arena') && named('cover-shaft').visible && !named('cover-rubble').visible;
      const pillar=boss.world.pillars[0];
      Object.assign(boss.boss,{x:pillar.x,z:pillar.z-3});
      boss.boss.action={kind:'slam',at:{...boss.boss.home,x:pillar.x,z:pillar.z-3},time:STEP,duration:.88,radius:4.7};
      tick(boss,1);
      draw(boss);
      out.demolished=!named('cover-shaft').visible && named('cover-rubble').visible;
      out.stages=[];
      for(let phase=1;phase<=3;phase++){
        boss.boss.phase=phase;
        boss.elapsed+=2;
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
      // Sample the actual eye and rendered banner at known fixed steps, even
      // on software WebGL where a single animation frame can exceed 250 ms.
      const movie=new AetherfallGame(save,2,'rush');
      view.load(movie);draw(movie);
      const far=view.camera.position.clone(), banner=document.querySelector('#boss-intro');
      tick(movie,69);draw(movie);
      const close=view.camera.position.clone();
      out.movie=banner.textContent.includes('晶窟领航员幻影') &&
        banner.textContent.includes('晶壁') && !banner.hidden && close.z<far.z-10 && Math.abs(close.x)>.05;
      capture('archon-intro');
      tick(movie,51);draw(movie);
      out.returned=banner.hidden && view.camera.position.distanceTo(far)<.01 && movie.elapsed===0;
      const story=new AetherfallGame(save,2);
      view.load(story);
      pose(story,story.world.arena.camp);tick(story,60);draw(story);
      out.storyIntro=!banner.hidden && banner.textContent.includes('熔心执政官');
      const sim=new AetherfallGame(save,0,'tower',new Date(),false,146);
      const {blessings,affixes,bestiary}=await import('/src/progression.ts');
      save.archives=Object.keys(bestiary).filter(k=>k!=='mimic');
      save.affixesSeen=Object.keys(affixes);
      save.blessingsTaken=Object.keys(blessings);
      save.shards=400;
      const hues=[],lights=[],rooms=[];
      for(let depth=1;depth<=5;depth++){
        // Seed one deterministic pair while retaining the ordinary blessing UI.
        if(depth===1)sim.offers=['blade','prism','drain'];
        if(depth===2)sim.offers=['prism','vigor','life'];
        sim.choose(sim.offers[0]);
        view.load(sim);draw(sim);
        rooms.push(sim.room);
        hues.push(view.scene.fog.color.getHex());
        lights.push(view.scenery.sun.color.getHex());
        if(depth===2)out.duo=document.querySelector('#buffs').textContent.includes('碎星折射');
        capture('room-'+sim.room);
        const near=kind=>{
          const l=sim.world.landmarks.find(l=>l.kind===kind);
          pose(sim,{...l,z:l.z+1.75});draw(sim);
          return document.querySelector('#interact').textContent;
        };
        if(sim.room==='shop'){
          const pedestal=named('landmark-heal');
          out.merchant=!!named('landmark-merchant') && !!named('landmark-shock') &&
            !!named('landmark-blessing') && pedestal.children.length>2 && sim.ground.sides===8;
          const price=near('heal');
          const old=save.shards;
          tap(sim,'KeyE');draw(sim);
          out.sale=!sim.decision && price.includes('21 星屑') && price.includes('50%') &&
            save.shards===old-21 && save.supplies.heal===1 && sim.prompt.includes('售罄');
          capture('pedestal-sold');
        } else if(sim.room==='event') {
          out.statues=named('landmark-offering').position.x<0 && named('landmark-chest').position.x>0;
          out.offering=near('offering').includes('25 生命');
          const left=new AetherfallGame(loadSave(),0,'tower',new Date(),false,146);
          left.wave=depth-1;left.decision='ascend';left.choose('next');left.choose(left.offers[0]);
          pose(left,left.world.landmarks.find(l=>l.kind==='offering'));tap(left,'KeyE');
          out.offering=out.offering && left.eventBranch==='offering' && left.ready &&
            left.health===left.maxHealth-25 && !left.decision;
          near('chest');
          tap(sim,'KeyE');draw(sim);
          out.mimic=!sim.ready && !!named('construct-mimic') && !sim.decision;
          capture('chest-mimic');
          sim.damageEnemy(sim.enemies[0],999);tick(sim,10);draw(sim);
          out.aura=sim.ready && named('master-aura').visible &&
            document.querySelector('#hero-title').textContent==='万象星主';
        } else {
          if(sim.room==='boss')out.throne=!!named('core-arena') && !!named('construct-phantom');
          if(sim.room==='elite')out.elite=!!named('cover-shaft') &&
            ['疾速','共鸣护盾'].every(s=>document.querySelector('#buffs').textContent.includes(s));
          sim.enemies.forEach(e=>e.dead=true);tick(sim,1);
        }
        pose(sim,sim.world.portal);tap(sim,'KeyE');
        if(depth<5)sim.choose('next');
      }
      out.palettes=[hues,lights,rooms].every(list=>new Set(list).size===5);
      out.gl=c.getContext('webgl2').getError();
      view.clear();
      return {...out,frames};
    });
    for(const [name,frame] of Object.entries(result.frames)) {
      assert.ok(frame.length>10000,name+' scene was empty');
      await writeFile(join(output,name+'.jpg'),Buffer.from(frame,'base64'));
    }
    for(const flag of ['rotor','beaconAligned','mapGate','secret','indoor','suspended','lowering','lowered',
      'warning','erupting','cool','arena','demolished']) assert.ok(result[flag],flag);
    console.log('Campaign scenes verified: windmills, minimap, secrets, cave, resonance, bridge, vents, raft and cover');
    assert.deepEqual(result.heights,['▲','▼']);
    assert.match(result.status,/晕.*破/);
    for(const flag of ['phantom','giant','band','heal','rest','archive','arc','guide','loot','wind','debris','flock','beacon','cleared','extracted'])assert.ok(result[flag],flag);
    for(const flag of ['movie','returned','storyIntro','duo','merchant','sale','statues','offering','mimic',
      'aura','throne','elite','palettes'])assert.ok(result[flag],flag);
    console.log('Five tower geometries and light palettes, live purchases, twin shrines, mimic, duo, aura and both camera intros verified');
    assert.equal(result.gl,0);
    assert.deepEqual(result.choices,['exit','next']);
    assert.match(result.dailyBoss,/阿什拉/);
    const [one,two,three]=result.stages;
    for(const key of ['density','particles','edges'])assert.ok(one[key]<two[key]&&two[key]<three[key],key);
    assert.equal(new Set(result.stages.map(s=>s.sky)).size,3);
    console.log('3D states verified: altitude, alerts, status, wind, loot, distant scenery, gate trail, daily extraction and boss phases',result.stages);
  } finally {await p.close();await server.close()}
}
