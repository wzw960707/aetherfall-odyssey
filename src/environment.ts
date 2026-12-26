import * as T from 'three';
import { flat, group, part, place, tube } from './geometry';
import { gem, radiance, surface } from './materials';
import { randomSequence, type Floor } from './levels';
import type { AetherfallGame, Event } from './game';

const tau = Math.PI * 2;
const dropColors = {overload:0xbf4bff, haste:0x23ffe2, shield:0xffbb29};

export function combatEffects(scene:T.Scene) {
  // Ring pools have a fixed upper bound, independent of the number of waves.
  const pulses = Array.from({length:6},()=>({
    ring:flat(scene,'ring',radiance(0xffffff,1,0.7),0,0,0,1),
    age:1,radius:0,fire:false,
  }));
  const loot = Array.from({length:16},(_,i)=>{
    const root=group(scene), tint=radiance(0xffffff);
    root.name='loot-'+i;
    part(root,'orb',tint,0,0,0,.2);
    part(root,'ring',tint,0,0,0,.33).rotation.y=.7;
    part(root,'ring',tint,0,0,0,.33).rotation.x=.7;
    part(root,'orb',radiance(0xffffff,1,.14),0,0,0,.36);
    return {root,tint};
  });
  let cursor=0;
  return {
    event(event:Event) {
      if(event.effect!=='pulse' && event.effect!=='fire')return;
      const burst=pulses[cursor++ % pulses.length];
      burst.fire=event.effect==='fire';
      burst.age=0;
      burst.radius=event.value!;
      place(burst.ring,event.at,.16);
      burst.ring.material.color.setHex(burst.fire?0xff520b:0x69faff).multiplyScalar(3);
    },
    update(g:AetherfallGame,dt:number) {
      for(const p of pulses) {
        p.ring.visible=p.age<1;
        if(!p.ring.visible)continue;
        p.ring.scale.setScalar(p.radius*(1-(1-p.age)**3));
        p.ring.material.opacity=1-p.age;
        p.age+=dt*(p.fire?1.5:2.4);
      }
      loot.forEach(({root,tint},i)=>{
        const item=g.drops[i];
        root.visible=!!item;
        if(!item)return;
        place(root,item,.72+Math.sin(g.elapsed*4+i)*.12);
        root.rotation.y=g.elapsed*2;
        root.scale.setScalar(Math.min(1,item.life));
        tint.color.setHex(dropColors[item.kind]).multiplyScalar(2.4);
      });
    }
  };
}

export function fracture(base:T.Group,f:Floor) {
  const light=radiance(0xffbf58,1.7);
  for(let i=0;i<5;i++){
    const branch=group(base);
    branch.rotation.y=i*tau/5;
    const crack=tube([[0,.025,0],[.24,.026,.43],[-.12,.025,.83],[.18,.03,1.16]],.032,8);
    part(branch,crack,light);
  }
  flat(base,'ring',light,0,.034,0,Math.min(f.w,f.d)*.43);
  return (time:number)=>{
    const age=f.steppedAt===undefined?0:time-f.steppedAt;
    if(!f.active)base.visible=age<3.3;
    const pulse=Math.sin(age*(5+age*5));
    light.color.setHex(age>0?0xff3413:0xffbf58).multiplyScalar(age>0?2.4+pulse:1.6);
    base.rotation.z=age>0&&f.active?.015*pulse:0;
  };
}

export function surroundings(scene:T.Scene,g:AetherfallGame) {
  const rng=randomSequence(1437+g.index);
  const {minX,maxX,minZ,maxZ}=g.world.bounds;
  const width=Math.max(-minX,maxX), depth=(maxZ-minZ)/2, centerZ=(maxZ+minZ)/2;
  const winds=g.world.winds.map(w=>{
    const root=group(scene,w.x,w.y,w.z);
    const flow=new T.InstancedMesh(new T.OctahedronGeometry(1),radiance(0xb4ffff,2,.73),80);
    flow.name='updraft';
    flow.frustumCulled=false;
    flow.instanceMatrix.setUsage(T.DynamicDrawUsage);
    root.add(flow);
    const flux=radiance(0x82edff,2,.19);
    for(let i=0;i<3;i++){
      const spiral=Array.from({length:28},(_,j):[number,number,number]=>{
        const t=j/27,a=t*tau*1.5+i*tau/3;
        return [Math.sin(a)*w.radius*.83,t*w.height,Math.cos(a)*w.radius*.83];
      });
      part(root,tube(spiral,.028,48),flux);
    }
    const o=new T.Object3D();
    return (t:number)=>{
      root.rotation.y=-t*1.75;
      for(let i=0;i<flow.count;i++){
        const v=(i*.61+t*(.33+.04*(i%5)))%1, r=w.radius*(.24+.075*(i%10));
        o.position.set(Math.sin(i*2.4)*r,v*w.height,Math.cos(i*2.4)*r);
        o.scale.set(.036,.18,.036).multiplyScalar(Math.sin(v*Math.PI));
        o.updateMatrix();flow.setMatrixAt(i,o.matrix);
      }
      flow.instanceMatrix.needsUpdate=true;
    };
  });
  const rubble=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),surface('rock',g.level.stone),36);
  const flock=new T.InstancedMesh(new T.OctahedronGeometry(1),radiance(g.level.accent,3),48);
  rubble.name='ruin-fragments';flock.name='distant-lights';
  if(g.index!==1)scene.add(rubble,flock);
  const debris=Array.from({length:rubble.count},()=>({
    a:rng()*tau,r:9+rng()*20,h:2+rng()*14,s:.25+rng()*1.3
  }));
  const gate=g.world.portal;
  const beacon=group(scene,gate.x,gate.y,gate.z-8);
  beacon.visible=g.index!==1 && g.mode!=='rush';
  beacon.name='gate-beacon';
  const glow=radiance(g.level.accent,2,.22);
  part(beacon,'pillar',glow,0,16,0,.53,34,.53);
  part(beacon,'pillar',radiance(0xffefc1,3,.5),0,16,0,.093,36,.093);
  const guide=new T.InstancedMesh(new T.OctahedronGeometry(1),radiance(0xffd24f,3),28);
  for(const m of [rubble,flock,guide]){
    m.frustumCulled=false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }
  guide.name='gate-guide';
  scene.add(guide);
  const station=group(scene);
  if(g.station){
    place(station,g.station);
    const coin=radiance(g.room==='shop'?0xffc44b:0xb979ff,2.3);
    flat(station,'ring',coin,0,.06,0,1.85);
    part(station,'pillar',surface('metal',0x6a608f),0,.37,0,.66,.74,.66);
    part(station,'ring',coin,0,1.8,0,.93);
    part(station,'jewel',gem(g.room==='shop'?0xffbe59:0x9872ff),0,1.8,0,.42,.79,.42);
  }
  const o=new T.Object3D();
  return (t:number)=>{
    winds.forEach(update=>update(t));
    station.visible=!!g.station&&!g.floorCleared;
    station.rotation.y=t*.57;
    glow.opacity=.22+.07*Math.sin(t*1.68);
    debris.forEach(({a,r,h,s},i)=>{
      const yaw=a+.008*t;
      o.position.set(Math.cos(yaw)*(width+r),h+Math.sin(t*.45+i),centerZ+Math.sin(yaw)*(depth+r));
      o.rotation.set(a,t*.11+a,a+t*.06);
      o.scale.set(s,s*1.52,s*.68);
      o.updateMatrix();rubble.setMatrixAt(i,o.matrix);
    });
    rubble.instanceMatrix.needsUpdate=true;
    for(let i=0;i<flock.count;i++){
      const n=i%12,a=t*.072+Math.floor(i/12)*tau/4-n*.033;
      const r=8+Math.sin(i*5)*2.5;
      o.position.set(Math.sin(a)*(width+r),9+Math.sin(a*4+i)*1.25,centerZ+Math.cos(a)*(depth+r));
      o.rotation.set(0,a,Math.sin(t*6+i)*.65);
      o.scale.set(.2,.059,.085);
      o.updateMatrix();flock.setMatrixAt(i,o.matrix);
    }
    flock.instanceMatrix.needsUpdate=true;
    guide.visible=g.guide>0;
    if(!guide.visible)return;
    const p=g.player,end=g.world.portal;
    o.rotation.set(0,Math.atan2(end.x-p.x,end.z-p.z),0);
    for(let i=0;i<guide.count;i++){
      const u=(i/guide.count+t*.36)%1;
      o.position.set(p.x+(end.x-p.x)*u,p.y+(end.y-p.y)*u+.12+Math.sin(u*Math.PI)*.45,
        p.z+(end.z-p.z)*u);
      o.scale.set(.058,.046,.18).multiplyScalar(Math.min(g.guide*2,1)*(.85+.31*Math.sin(i*2)));
      o.updateMatrix();guide.setMatrixAt(i,o.matrix);
    }
    guide.instanceMatrix.needsUpdate=true;
  };
}
