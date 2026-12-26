import * as T from 'three';
import { flat, fuse, group, part, tube } from './geometry';
import { gem, radiance, softSpot, surface } from './materials';
import { ventCycle, type Cover } from './levels';
import type { AetherfallGame } from './game';
import type { Point } from './types';

const tau = 2*Math.PI;

// A column can be between the eye and the hero even if neither is touching
// its collision cylinder. Leave its footprint visible while looking through it.
function obscures(c: Cover, camera: Point, p: Point) {
  const dx=camera.x-p.x, dz=camera.z-p.z;
  const t=((c.x-p.x)*dx+(c.z-p.z)*dz)/(dx*dx+dz*dz || 1);
  if(t<=0 || t>1 || p.y+(camera.y-p.y)*t>c.y+c.height+.4)return false;
  return Math.hypot(c.x-p.x-t*dx,c.z-p.z-t*dz)<c.radius+.64;
}

export function mechanisms(scene:T.Scene,g:AetherfallGame) {
  const metal=surface('metal',0x503e52), gold=surface('gold',0xffcf71);
  const stone=surface('rock',g.level.stone), cyan=gem(0x43fff1,2);
  const bright=radiance(0x89ffff,2.6), amber=radiance(0xffbc34,2.1);
  const glow=softSpot(0x49ffe5,.8,true), shade=softSpot(0x080926,.7);
  const updates: Array<(t:number,camera:T.Camera)=>void> = [];

  for (const pad of g.world.pads) {
    const root=group(scene,pad.x,pad.y,pad.z);
    root.name='launch-cluster';
    flat(root,'disc',metal,0,.035,0,pad.radius);
    flat(root,'ring',gold,0,.055,0,pad.radius);
    flat(root,'ring',bright,0,.06,0,pad.radius*.85);
    for(let i=0;i<8;i++){
      const spike=group(root);
      spike.rotation.y=tau*i/8;
      part(spike,'jewel',cyan,0,.29,-.88,.17,.42,.18).rotation.x=-.52;
      part(spike,'jewel',bright,0,.11,-.72,.046,.265,.054).rotation.x=-.52;
    }
    fuse(root);
    flat(root,'slab',glow,0,.08,0,3.8);
    const arrows=group(root);
    // Double chevrons read as "up" from either side.
    for(let i=0;i<2;i++)for(const side of [-1,1]){
      const bar=part(arrows,'box',bright,side*.17,i*.31,0,.44,.084,.09);
      bar.rotation.z=-side*.65;
    }
    fuse(arrows);
    updates.push((t,camera)=>{
      arrows.position.y=.47+.36*(1+Math.sin(4*t));
      arrows.quaternion.copy(camera.quaternion);
    });
  }
  for(const crystal of g.world.switches) {
    const root=group(scene,crystal.x,crystal.y,crystal.z);
    root.name='resonance-crystal';
    const chain=group(root);
    part(chain,'pillar',metal,0,11,0,.069,20,.069);
    for(let j=0;j<18;j++) {
      const link=part(chain,'ring',gold,0,1.36+j*.53,0,.159,.35,.25);
      link.rotation.y=j%2 ? Math.PI/2 : 0;
    }
    part(chain,'cone',gold,0,1.33,0,.57,.72,.57);
    fuse(chain);
    const lens=group(root);
    const core=gem(0xff57c0,3.4);
    part(lens,'jewel',core,0,0,0,.68,1.17,.68);
    part(lens,'jewel',amber,0,0,.56,.21,.82,.19);
    part(lens,'ring',gold,0,0,0,1.28);
    for(let j=0;j<4;j++){
      const a=j*tau/4;
      part(lens,'jewel',amber,Math.sin(a)*1.3,Math.cos(a)*1.3,0,.12,.26,.12).rotation.z=-a;
    }
    fuse(lens);
    const light=part(lens,'slab',softSpot(0xff4a99,.85,true),0,0,-.15,5);
    const lock=part(lens,'ring',amber,0,0,.08,1.46);
    updates.push(t=>{
      root.visible=crystal.hitAt===undefined;
      lens.rotation.z=.13*Math.sin(t*2);
      light.scale.setScalar(5+Math.sin(t*3));
      lock.visible=g.interactionKey==='KeyR';
    });
  }
  for(const vent of g.world.vents) {
    const root=group(scene,vent.x,vent.y,vent.z);
    root.name='fissure';
    const hot=vent.kind==='lava';
    const vein=radiance(0x601d17), warning=radiance(0xff1709,2,.4);
    const spray=radiance(hot?0xff6310:0x8dfaff,2,.58);
    const heart=radiance(hot?0xffc339:0xe9ffff,3,.82);
    flat(root,'disc',metal,0,.032,0,vent.radius*.44);
    flat(root,'ring',metal,0,.045,0,vent.radius);
    for(let i=0;i<7;i++){
      const r=group(root);
      r.rotation.y=i*tau/7;
      part(r,tube([[0,.054,0],[.21,.054,.71],[-.18,.054,1.29],[0,.054,1.96]],.052,9),vein);
    }
    fuse(root);
    const ring=flat(root,'ring',warning,0,.075,0,vent.radius);
    const disc=flat(root,'disc',warning,0,.07,0,vent.radius);
    ring.name='fissure-warning';
    const plume=group(root);
    plume.name='fissure-eruption';
    for(let j=0;j<13;j++){
      const a=j*2.4, r=j/14;
      const nozzle=group(plume,Math.cos(a)*r,0,Math.sin(a)*r);
      nozzle.rotation.set(Math.sin(a)*.24,0,-Math.cos(a)*.24);
      part(nozzle,'cone',j%3?spray:heart,0,1.32-r*.4,0,.29,2.64-r*.8,.29);
      part(nozzle,'jewel',j%3?spray:heart,0,2.9-r*.6,0,.085,.22,.085);
    }
    updates.push(t=>{
      const {phase,age}=ventCycle(vent,t);
      ring.visible=disc.visible=phase==='warning';
      warning.opacity=.26+age*.2+.15*Math.sin(age*17);
      plume.visible=phase==='eruption';
      plume.scale.y=.87+.14*Math.sin(t*24);
      plume.rotation.y=t*.9;
      vein.color.setHex(phase==='warning'?0xff2314:phase==='eruption'?0xffdc69:0x77294a);
      vein.color.multiplyScalar(phase==='cooldown'?.75:2.3);
    });
  }
  for (const secret of g.world.secrets) {
    const {chest,tablet}=secret;
    const treasure=group(scene,chest.x,chest.y,chest.z);
    treasure.name='stardust-chest';
    flat(treasure,'slab',shade,0,.05,0,3.6);
    part(treasure,'bevel',metal,0,.38,0,1.54,.7,.92);
    const lid=group(treasure,0,.72,-.44);
    part(lid,'bevel',metal,0,.14,.44,1.54,.36,.94);
    for(const side of [-1,1]) {
      part(treasure,'bevel',gold,side*.53,.38,0,.13,.73,.99);
      part(lid,'bevel',gold,side*.53,.14,.44,.14,.4,1);
    }
    part(treasure,'bevel',amber,0,.73,0,1.5,.06,.93);
    part(treasure,'jewel',gold,0,.62,.49,.18,.25,.07);
    fuse(lid);
    const sparkle=part(treasure,'jewel',amber,0,1.52,0,.13,.26,.13);
    const monument=group(scene,tablet.x,tablet.y,tablet.z);
    monument.name='inscribed-tablet';
    part(monument,'bevel',stone,0,.18,0,1.95,.36,1);
    part(monument,'bevel',stone,0,1.25,0,1.37,2.4,.45);
    part(monument,'bevel',gold,0,2.31,0,1.43,.12,.52);
    for(const side of [-1,1]){
      part(monument,'jewel',bright,0,1.91,side*.24,.145,.28,.087);
      for(let j=0;j<5;j++) {
        const length=.66+.23*Math.sin(j*4.5);
        part(monument,'box',j%2?gold:bright,0,1.39-j*.174,side*.24,length,.041,.02);
      }
    }
    fuse(monument);
    flat(monument,'slab',glow,0,.038,0,2.6);
    updates.push(t=>{
      sparkle.visible=!secret.opened;
      sparkle.position.y=1.52+.13*Math.sin(3*t);
      sparkle.rotation.y=t*2;
      lid.rotation.x=secret.opened?-1.47:0;
    });
  }
  for (const c of g.world.pillars) {
    const root=group(scene,c.x,c.y,c.z);
    root.name='arena-cover';
    const shaft=group(root), rubble=group(root);
    shaft.name='cover-shaft';
    rubble.name='cover-rubble';
    part(shaft,new T.CylinderGeometry(.78*c.radius,c.radius,c.height,10),stone,0,c.height/2,0);
    for(const y of [.28,.64,c.height-.61,c.height-.22]){
      part(shaft,'pillar',y===.64?amber:gold,0,y,0,c.radius*1.06,.135,c.radius*1.06);
    }
    for(let j=0;j<6;j++){
      const rib=group(shaft);
      rib.rotation.y=j*tau/6;
      part(rib,'jewel',metal,0,c.height*.52,c.radius*.84,.38,c.height*.35,.12);
      part(rib,'jewel',amber,0,c.height*.55,c.radius*.94,.083,c.height*.21,.04);
      if(g.room==='elite') {
        part(rib,'jewel',gold,0,c.height-.25,.82,.2,.66,.22).rotation.x=.38;
        part(rib,'bevel',metal,0,.4,1,.5,.8,.5);
      }
      part(rubble,'trim',stone,Math.cos(j)*.73,.14,Math.sin(j)*.73,.62,.4,.54).rotation.set(j*.24,j,.4);
    }
    if(g.room==='elite') {
      part(shaft,'jewel',gem(0xff285a,2.3),0,c.height+.42,0,.45,.9,.45);
      flat(shaft,'ring',gold,0,c.height+.45,0,.66);
    }
    fuse(shaft);
    fuse(rubble);
    flat(root,'slab',shade,0,.034,0,4.5);
    const rim=flat(root,'ring',gold,0,.053,0,c.radius);
    updates.push((_,camera)=>{
      shaft.visible=!c.broken && !obscures(c,camera.position,g.player);
      rim.visible=!c.broken;
      rubble.visible=c.broken;
    });
  }
  return (camera:T.Camera)=>{for (const update of updates)update(g.elapsed,camera);};
}
