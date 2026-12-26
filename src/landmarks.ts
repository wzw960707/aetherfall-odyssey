import * as T from 'three';
import { flat, fuse, group, lathe, part, plume, relief, tube } from './geometry';
import { gem, radiance, softSpot, surface } from './materials';
import type { AetherfallGame } from './game';
import type { Landmark } from './levels';

const turn=Math.PI*2;

// The swinging lantern and inner hood have their own pivots. The rest of
// the travelling merchant is rigid so the cloth and brass can share draws.
function merchant(root:T.Group, gold:T.Material, light:T.Material) {
  const coat=surface('cloth',0x853544), lining=surface('cloth',0x15444b);
  const silhouette=group(root), head=group(root,0,1.97,0);
  part(silhouette,lathe([[.7,0],[.75,.15],[.45,1],[.61,1.36],[.24,1.7]]),coat);
  for(const y of [.1,.19,.99,1.37]) flat(silhouette,'ring',gold,0,y,0,y<.3?.74:y<1?.47:.62);
  part(silhouette,'bevel',lining,0,.84,.471,.42,1.31,.15).rotation.x=-.21;
  for(const s of [-1,1]) {
    part(silhouette,'orb',lining,.5*s,1.32,0,.32,.36,.38);
    part(silhouette,'bevel',coat,.64*s,1.16,.21,.4,.57,.52).rotation.x=-.45;
    part(silhouette,'orb',gold,.63*s,1.09,.55,.16);
    part(silhouette,'jewel',gold,.21*s,.57,.58,.07,.37,.045);
    part(head,'orb',light,s*.127,.01,.451,.044,.084,.034);
    part(head,'jewel',gold,s*.465,-.23,.045,.068,.162,.068);
  }
  part(head,'orb',lining,0,0,0,.506,.528,.47);
  part(head,'orb',surface('metal',0x120d1c),0,0,.23,.346,.34,.24);
  part(head,new T.CylinderGeometry(.72,.84,.1,16),gold,0,.29,0);
  part(head,new T.ConeGeometry(.79,.62,16),coat,0,.62,0);
  part(head,'jewel',light,0,.87,0,.092,.17,.092);
  part(silhouette,'pillar',gold,.83,1.32,.52,.035,2.63,.035);
  part(silhouette,'ring',gold,.83,2.55,.52,.24);
  const lamp=group(root,.83,2.5,.52);
  part(lamp,'jewel',light,0,-.18,0,.116,.23,.116);
  part(lamp,'ring',gold,0,-.2,0,.19);
  part(silhouette,'jewel',light,0,1.38,.604,.126,.146,.052);
  fuse(silhouette);fuse(head);
  return (t:number)=>{
    head.rotation.y=Math.sin(t*.84)*.38;
    head.position.y=1.97+.022*Math.sin(t*2.3);
    lamp.rotation.z=.28*Math.sin(t*2.7);
  };
}

function statue(root:T.Group, left:boolean, gold:T.Material, glow:T.Material) {
  const figure=group(root), stone=surface('rock',left?0xede4ff:0x39314d);
  const mask=surface('metal',0x261d46);
  const side=left?-1:1;
  figure.rotation.y=-side*.24;
  part(figure,lathe([[1,0],[1.12,.24],[.62,1.93],[.78,2.58],[.25,2.96]],12),stone);
  part(figure,'orb',stone,0,3.19,0,.46,.58,.48);
  part(figure,'bevel',mask,0,3.16,.38,.57,.52,.22);
  part(figure,'jewel',gold,0,3.3,.53,.105,.4,.054);
  part(figure,'ring',gold,0,3.28,-.45,1.13);
  for(let i=-4;i<=4;i++){
    const a=i*.41;
    part(figure,'jewel',i%2?gold:glow,Math.sin(a)*1.17,3.28+Math.cos(a)*1.17,-.45,
      .09,i%2?.19:.36,.075).rotation.z=-a;
  }
  for(const s of [-1,1]) {
    part(figure,'bevel',glow,.15*s,3.18,.51,.16,.045,.036);
    part(figure,'orb',gold,s*.78,2.47,0,.39,.32,.49);
    part(figure,tube([[s*.68,2.6,0],[s*.83,1.98,.48],[s*.36,2.11,1.05]],.224),stone);
    part(figure,'orb',gold,.3*s,2.13,1.05,.23,.114,.22);
    for(let i=0;i<4;i++) {
      const x=(1.43+i*.36)*s;
      if(left) {
        part(figure,plume([[.48*s,2.12,-.52],[x*.9,2.38-.22*i,-.54],[x,4.4-i*.66,-.91]],.28,.14),stone);
      } else {
        part(figure,'jewel',stone,x*.84,2.53-i*.26,-.39,.36,1.56-i*.18,.23).rotation.z=-s*(.38+i*.16);
      }
      part(figure,'jewel',gold,s*(.19+i*.202),.97-i*.09,.77-.067*i,.042,.7,.05).rotation.z=s*.17;
    }
  }
  if(left) {
    part(figure,'jewel',glow,0,2.62,1.09,.25,.45,.25);
    part(figure,'ring',gold,0,2.62,1.09,.39);
  } else {
    part(figure,'trim',mask,0,2.48,1.04,.97,.53,.62);
    part(figure,'box',glow,0,2.54,1.04,1,.064,.67);
    for(const s of [-1,1])part(figure,'trim',gold,s*.33,2.49,1.04,.09,.61,.69);
  }
  fuse(figure);
}

function forge(root:T.Group, metal:T.Material, gold:T.Material, fire:T.Material) {
  part(root,lathe([[.81,0],[.78,.2],[.61,.26],[.49,.72],[.66,.87]]),metal);
  part(root,'pillar',fire,0,.83,0,.62,.12,.62);
  part(root,relief([[-1.28,1.43],[1,1.43],[1,1.17],[.61,1.17],[.4,.98],[.62,.9],
    [-.64,.9],[-.4,1],[-.64,1.17]],.56,.046),metal);
  for(const s of [-1,1]){
    part(root,'box',gold,.13,1.13,.325*s,.59,.18,.058);
    part(root,'jewel',fire,.13,1.14,.367*s,.083,.17,.038);
  }
  const hammer=group(root,.05,1.67,0);
  hammer.rotation.z=.38;
  part(hammer,'pillar',gold,.53,0,0,.054,1.25,.054).rotation.z=Math.PI/2;
  part(hammer,'bevel',metal,0,0,0,.39,.66,.43);
  for(const s of [-1,1])part(hammer,'bevel',fire,0,s*.265,0,.42,.066,.45);
  fuse(root);
}

export function landmarks(scene:T.Scene,g:AetherfallGame) {
  const updates:Array<(t:number)=>void>=[];
  if (!g.world.landmarks.length) return ()=>{};
  const gold=surface('gold',0xffc568), metal=surface('metal',0x495576);
  const glow=radiance(g.palette!.accent,2.35),shade=softSpot(0x181125,.66);
  const foot=lathe([[1.22,0],[1.24,.12],[1.12,.19],[1,.22],[0,.22]],16);
  const base=lathe([[.79,0],[.78,.18],[.54,.26],[.45,.78],[.72,.89],[.73,1],[0,1]],12);
  const ring=new T.RingGeometry(.964,1,64);
  function build(l:Landmark) {
    const root=group(scene,l.x,l.y,l.z);
    root.name='landmark-'+l.kind;
    const statueSite=l.kind==='chest'||l.kind==='offering';
    const color=l.kind==='forge'?0xff6e28:l.kind==='heal'?0x35ff98:l.kind==='shock'?0x5aeaff:
      l.kind==='chest'?0xb568ff:l.kind==='offering'?0xff5596:g.palette!.accent;
    const light=radiance(color,2.5);
    flat(root,'slab',shade,0,.043,0,4.2);
    const halo=flat(root,ring,light,0,.052,0,1.39);
    const lift=group(root);
    if(l.kind!=='well') {
      part(root,foot,metal);
      flat(root,'ring',gold,0,.2,0,1.1);
      lift.position.y=.22;
    }
    if(l.kind==='merchant') {
      updates.push(merchant(lift,gold,light));
    } else if(statueSite) {
      statue(lift,l.kind==='offering',gold,light);
    } else if(l.kind==='forge') {
      forge(lift,metal,gold,light);
      const sparks=Array.from({length:12},()=>part(root,'jewel',light,0,0,0,.024,.056,.024));
      updates.push(t=>sparks.forEach((spark,i)=>{
        const a=(t*.94+i*.38)%1;
        spark.position.set(Math.sin(17*i+a)*.63,1.1+a*(2-.07*(i%6)),Math.cos(17*i+a)*.54);
      }));
    } else if (l.kind==='well') {
      flat(root,'slab',softSpot(color,.85,true),0,.051,0,3.1);
      const rune=group(root);
      for(let i=0;i<8;i++) {
        const a=i*turn/8;
        part(rune,'jewel',light,.61*Math.sin(a),.061,.61*Math.cos(a),.11,.025,.46).rotation.y=a;
      }
      fuse(rune);
      updates.push(t=>{rune.rotation.y=t*.26;root.visible=!g.ready&&!g.eventBranch;});
    } else {
      const pedestal=group(lift);
      part(pedestal,base,metal);
      for(const y of [.17,.91,.99])flat(pedestal,'ring',gold,0,y,0,.756);
      for(let i=0;i<6;i++){
        const a=turn*i/6;
        part(pedestal,'jewel',gold,.53*Math.cos(a),.49,.53*Math.sin(a),.078,.27,.078);
      }
      fuse(pedestal);
      const display=group(lift);
      if(l.kind==='chart') {
        // An armillary sphere with an inclined ecliptic and three orbiting worlds.
        part(display,'orb',gem(color),0,0,0,.303);
        for(let i=0;i<3;i++){
          const orbit=group(display);
          orbit.rotation.set(.5+i*.53,i*.94,.39*i);
          part(orbit,'ring',i===1?light:gold,0,0,0,.72+.14*i);
          part(orbit,'orb',i===1?gold:light,.72+.14*i,0,0,.096);
        }
      } else if(l.kind==='heal') {
        part(display,'bevel',light,0,0,0,.22,.8,.22);
        part(display,'bevel',light,0,0,0,.79,.22,.22);
        part(display,'ring',gold,0,0,0,.5);
      } else if(l.kind==='shock') {
        part(display,'orb',gem(color),0,0,0,.31);
        for(const s of [-1,1])part(display,'ring',light,0,0,0,.52).rotation.y=s*.79;
      } else {
        part(display,'jewel',gem(0xffb63a),0,0,0,.26,.58,.26);
        for(let i=0;i<4;i++)part(display,'jewel',light,Math.cos(i*turn/4)*.42,0,Math.sin(i*turn/4)*.42,.053,.2,.053);
      }
      fuse(display);
      updates.push(t=>{
        display.position.y=(l.kind==='chart'?2.03:1.78)+Math.sin(t*2+l.x)*.094;
        display.rotation.y=t*(l.kind==='heal'?.54:.91);
        display.visible=!l.used;
      });
    }
    updates.push(t=>{
      const near=g.nearbyLandmark===l;
      halo.scale.setScalar(near?1.75+.055*Math.sin(4*t):1.39);
      const spent=l.used || (statueSite && g.eventBranch && g.eventBranch!==l.kind);
      light.color.setHex(color).multiplyScalar(spent?.11:near?3.6:1.86);
    });
  }
  g.world.landmarks.forEach(build);
  if(g.mode==='hub') {
    const ring=group(scene,0,4.1,-9.8);
    for(const r of [2.9,3.32,3.5])part(ring,'ring',r===3.32?glow:gold,0,0,0,r);
    for(let i=0;i<12;i++){
      const a=turn*i/12;
      part(ring,'jewel',i%3?gold:glow,Math.sin(a)*3.13,Math.cos(a)*3.13,0,.15,i%3?.3:.69,.19).rotation.z=-a;
    }
    fuse(ring);
    updates.push(t=>{ring.rotation.z=t*.09;});
  }
  if(g.room==='event'){
    const pylons=group(scene);
    for(const side of [-1,1])for(let i=0;i<7;i++){
      const a=.32+i*.36,x=side*15*Math.sin(a),z=-15*Math.cos(a);
      const h=4+3*Math.cos(a)+i%2;
      part(pylons,'jewel',metal,x,h/2,z,1,h*.7,1);
      part(pylons,'jewel',glow,x,h*1.23,z,.21,.87,.22);
    }
    fuse(pylons);
  }
  return (t:number)=>updates.forEach(update=>update(t));
}
