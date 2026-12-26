import {fracture, surroundings} from './environment';
import * as T from 'three';
import { atmosphere } from './atmosphere';
import { batch, flat, fuse, group, lathe, part, place, relief, tube } from './geometry';
import { gem, radiance, softSpot, surface } from './materials';
import { mechanisms } from './mechanisms';
import { landmarks } from './landmarks';
import { ruins } from './ruins';
import { randomSequence } from './levels';
import type { AetherfallGame } from './game';

const tau=Math.PI*2;
function current(color:number,bridge=false){
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{time:{value:0},tint:{value:new T.Color(color)}},
    defines:bridge?{BRIDGE:1}:{},
    vertexShader:`varying vec2 st;
      void main(){st=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec2 st;
      uniform vec3 tint;
      uniform float time;
      void main(){
        #ifdef BRIDGE
          float s=abs(st.x);
          float rib=pow(abs(cos((st.y-.19*s)*19.+time*1.9)),22.);
          float edge=pow(abs(sin(st.x*15.7)),44.)*s + pow(s,14.);
          float wave=.5+.5*sin(st.x*45.+sin(st.y*7.+time)*1.8+time);
          gl_FragColor=vec4(tint*(.41+rib*.76+edge*2.4+wave*.15),.78+rib*.16);
        #else
          float r=length(st);
          float a=atan(st.y,st.x)+time*.74+6.*r;
          float curl=sin(4.*a+1.41*sin(a*3.-time)+sin(19.*r+time));
          float filaments=pow(.5+.5*curl,4.)*.75;
          float corona=pow(r,6.)*2.4+.79*pow(1.-r,3.);
          float stars=pow(.5+.5*sin(a*25.+tan(r)*48.),15.)*filaments;
          vec3 col=mix(vec3(.018,.004,.065),tint,.12+r*.47)*(1.+filaments*1.51);
          col+=tint*corona+vec3(.74,1.,1.4)*stars;
          gl_FragColor=vec4(col,.93);
        #endif
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

// Recessed metal rings, radiating inlays and an engraved compass rose.
function seal(p:T.Group,r:number,metal:T.Material,light:T.Material){
  const rim=new T.RingGeometry(.964,1,96),line=new T.RingGeometry(.991,1,96);
  flat(p,rim,metal,0,.012,0,r);
  flat(p,line,metal,0,.014,0,r*.916);
  flat(p,line,metal,0,.014,0,r*.709);
  flat(p,rim,light,0,.016,0,r*.376);
  for(let i=0;i<24;i++){
    const pin=group(p);
    pin.rotation.y=i*tau/24;
    if(i%3===0){
      part(pin,'jewel',metal,0,.012,r*.553,r*.071,.011,r*(i%2?.224:.376));
      part(pin,'jewel',light,0,.023,r*.566,r*.022,.009,r*.128);
    }
    part(pin,'jewel',i%3===0?light:metal,0,.015,r*.856,r*.021,.012,r*.052);
  }
}

export function landscape(scene:T.Scene,g:AetherfallGame){
  const sky=atmosphere(scene,g);
  const background=surroundings(scene,g);
  const animateMechanisms=mechanisms(scene,g);
  const animateLandmarks=landmarks(scene,g);
  const tint=g.palette?.accent??g.level.accent;
  const cracks: Array<(time:number)=>void>=[];
  const heat=radiance(0xff3c12,2,.1);
  heat.name='phase-rim';
  const {world,turn,platform,stone,rock,gild,bronze,accent,yellow,mineral,shade,rocks}=ruins(scene,g);
  const rng=randomSequence(170+g.index);
  const bridge=current(tint,true);
  const tiles=g.world.floors.map(f=>{
    const moving=f.lift||f.travel||f.ferry||f.bridge||f.brittle;
    const base=group(moving?scene:world,f.x,f.y,f.z);
    if(f.bridge){
      base.name='light-bridge';
      const deck=flat(base,'slab',bridge,0,0,0,1);
      deck.scale.set(f.w,f.d,1);
      for(const side of [-1,1]){
        part(base,'bevel',gild,side*(f.w/2-.082),-.053,0,.19,.149,f.d);
        part(base,'box',accent,side*(f.w/2-.23),.012,0,.067,.041,f.d);
      }
    }else if(f.radius){
      const r=f.radius;
      const sides=f.sides??128;
      const floorGeo=new T.CircleGeometry(r,sides);
      const uv=floorGeo.getAttribute('uv');
      for(let j=0;j<uv.count;j++)uv.setXY(j,uv.getX(j)*6,uv.getY(j)*6);
      const color=g.palette?.floor??(g.world.arena?0x64505e:0xd0d8cf);
      const pavement=flat(base,floorGeo,surface('ashlar',color),0,0,0,1);
      base.name=f.sanctuary?'sanctuary-floor':g.world.arena?'core-arena':'wind-altar';
      part(base,new T.CylinderGeometry(r,r-.65,1.45,sides),stone,0,-.735,0);
      const glow=radiance(tint,1.8);
      if (!f.sanctuary || g.mode==='hub') seal(base,r*.71,gild,glow);
      if(f.sides) {
        // Alternating gold and luminous rays trace an eight-pointed star.
        for(let i=0;i<16;i++){
          const pin=group(base);
          pin.rotation.y=i*tau/16;
          const len=i%2?4.6:7.4;
          part(pin,'jewel',gild,0,.014,len,1.25,.012,len);
          part(pin,'jewel',glow,0,.028,len,.13,.009,len*.94);
          part(pin,'jewel',bronze,0,.016,len*2+.7,.44,.012,.55);
        }
      }
      pavement.receiveShadow=true;
      for(const radius of [r*.3,r*.78,r-.62,r-.25])
        flat(base,new T.RingGeometry(radius-.07,radius,sides),radius>r-1?glow:gild,0,.028,0,1);
      if(g.world.arena) flat(base,new T.RingGeometry(r-.98,r-.73,128),heat,0,.031,0,1);
      const posts=f.sides??24;
      for(let j=0;j<posts;j++){
        const a=j*tau/posts, x=Math.sin(a)*(r-.28),z=Math.cos(a)*(r-.28);
        if(!f.sanctuary && Math.abs(x)<3)continue;
        part(base,'pillar',bronze,x,.34,z,.28,.74,.28);
        part(base,'jewel',glow,x,.96,z,.16,.32,.16);
      }
    }else {
      platform(base,f.w,f.d,!!(f.lift||f.ferry));
      if(f.ferry)base.name='obsidian-raft';
    }
    if(f.brittle)cracks.push(fracture(base,f));
    if (!f.bridge && !f.radius) {
      for(const side of [-1,1]){
        part(base,'box',heat,0,.026,side*(f.d/2-.11),f.w,.025,.13);
        part(base,'box',heat,side*(f.w/2-.11),.026,0,.13,.025,f.d);
      }
    }
    if(moving)batch(base);
    return base;
  });
  if (g.mode!=='hub') {
    const compass=group(world,0,0,14);
    seal(compass,g.index===2&&g.mode!=='daily'?2.96:3.52,gild,bronze);
  }
  batch(world);

  const portal=group(scene);
  place(portal,g.world.portal,2.064);
  const frame=group(portal);
  part(frame,new T.TorusGeometry(2.064,.246,12,72),stone);
  for(const z of [-.188,.188]){
    part(frame,'ring',gild,0,0,z,2.23);
    part(frame,'ring',gild,0,0,z,1.91);
  }
  const door=part(portal,'disc',current(tint),0,0,0,1.844);
  const gate=group(portal);
  part(gate,'ring',accent,0,0,.18,1.84);
  part(gate,'ring',accent,0,0,-.18,1.84);
  for(let j=0;j<16;j++){
    const a=j*tau/16;
    const pin=group(frame,Math.sin(a)*2.064,Math.cos(a)*2.064,0);
    pin.rotation.z=-a;
    part(pin,'bevel',bronze,0,0,0,.266,.526,.463);
    part(pin,'jewel',j%4?gild:mineral,0,.065,.226,.124,j%4?.218:.46,.109);
    part(gate,'jewel',accent,Math.sin(a)*1.684,Math.cos(a)*1.684,.112,.068,.148,.058).rotation.z=-a;
  }
  fuse(frame);fuse(gate);
  portal.visible=g.mode!=='rush' && g.mode!=='hub';
  const mist=softSpot(tint,.53,true);
  const spill=flat(scene,'slab',mist,g.world.portal.x,g.world.portal.y+.04,g.world.portal.z,5.22);
  const baseRing=lathe([[1.23,0],[1.29,.043],[1.29,.097],[1.19,.16],[1.077,.182],[0,.182]],48);
  const nodes=g.world.nodes.map((n,i)=>{
    const obj=group(scene,n.x,n.y,n.z);
    flat(obj,'slab',shade,0,.032,0,3.9);
    if(n.kind==='plate'){
      const dial=group(obj);
      part(dial,baseRing,stone);
      flat(dial,'ring',gild,0,.139,0,1.212);
      const lines=radiance(0xffa024,2.8);
      const crest=group(dial,0,.18,0);
      seal(crest,1.121,gild,lines);
      flat(crest,'disc',bronze,0,.007,0,.384);
      for(let j=0;j<=i;j++)part(crest,'bevel',lines,(j-i/2)*.176,.028,0,.082,.025,.457);
      fuse(dial);
      const beam=part(obj,'pillar',radiance(tint,1.7,.14),0,2,0,.296,4,.296);
      const aura=flat(obj,'slab',softSpot(0xffaa36,.48,true),0,.218,0,2.89);
      return ()=>{
        lines.color.setHex(n.hp?0xffab25:tint).multiplyScalar(n.hp?2.35:3.15);
        beam.visible=!n.hp;
        dial.position.y=n.hp?0:-.077;
        aura.visible=!!n.hp;
      };
    }
    const ridge=group(obj);
    for(let j=0;j<9;j++){
      const a=j*tau/9;
      const x=Math.cos(a),z=Math.sin(a);
      part(ridge,rocks[j%3],j%2?stone:rock,x*.694,.064,z*.693,.353,.23,.363);
      const h=.43+rng()*.44;
      const spike=part(ridge,'jewel',mineral,.46*x,h*.59,.46*z,h*.271,h,h*.328);
      spike.rotation.set(z*.66,a,-x*.66,'ZXY');
    }
    part(ridge,'jewel',mineral,0,.922,0,.444,1.216,.42);
    part(ridge,'jewel',accent,.121,.804,.319,.096,.76,.096);
    flat(ridge,'ring',gild,0,.024,0,1.184);
    flat(obj,'slab',mist,0,.042,0,2.62);
    fuse(ridge);
    return ()=>{
      obj.visible=n.hp>0;
      ridge.scale.y=n.hp===1?.64:1;
    };
  });

  const healing=gem(0x21ff94,2.75),dust=gem(0x23ebff,2.54),amber=gem(0xffab24,2.84);
  const inlay=surface('cloth',0x7e2632);
  const cross=relief([[-.063,.216],[.063,.216],[.063,.063],[.216,.063],[.216,-.063],[.063,-.063],[.063,-.216],[-.063,-.216],[-.063,-.063],[-.216,-.063],[-.216,.063],[-.063,.063]],.094);
  const items=g.world.items.map((item,i)=>{
    const root=group(scene,item.x,item.y,item.z),obj=group(root);
    const relic=item.kind==='relic',health=item.kind==='health';
    const m=health?healing:relic?amber:dust;
    flat(root,'slab',mist,0,.036,0,1.46);
    if(health){
      part(obj,cross,m);
      part(obj,'ring',gild,0,0,0,.323);
    }else{
      part(obj,'jewel',m,0,0,0,.185,.391,.178);
      for(const side of [-1,1]){
        part(obj,'jewel',relic?yellow:accent,side*.088,.006,.127,.018,.184,.019);
        part(obj,tube([[0,-.38,0],[side*.174,-.16,.036],[side*.24,.068,.039],[side*.167,.19,.06]],.018),gild);
      }
    }
    if(relic){
      // The hidden relic remains a proximity pickup at its original coordinates.
      const chest=group(root);
      part(chest,'bevel',inlay,0,.283,0,1.15,.514,.713);
      const lid=group(chest,0,.52,-.311);lid.rotation.x=-1.17;
      part(lid,'bevel',bronze,0,.065,.34,1.14,.23,.704);
      for(const side of [-1,1]){
        part(chest,'bevel',gild,side*.415,.291,0,.107,.537,.746);
        part(lid,'bevel',gild,side*.415,.077,.34,.113,.239,.724);
      }
      part(chest,'bevel',yellow,0,.561,0,1.026,.05,.627);
      part(chest,'jewel',gild,0,.344,.382,.134,.157,.056);
      part(obj,'ring',gild,0,0,0,.438);
      fuse(chest);
    }
    fuse(obj);
    return (t:number)=>{
      root.visible=!item.taken;
      if(g.mode==='rush')place(root,item);
      obj.rotation.y=t*1.39+i*1.56;
      obj.position.y=(relic?1.19:.82)+.112*Math.sin(t*2.7+i*1.52);
    };
  });
  return {
    sun:sky.sun,
    probe:sky.probe,
    animate(camera:T.Camera){
      const t=g.elapsed;
      sky.update(camera);
      heat.opacity=sky.heat()*(.58+.18*Math.sin(4*t));
      heat.visible=heat.opacity>.01;
      background(t);
      turn(t);
      animateMechanisms(camera);
      animateLandmarks(t);
      door.material.uniforms.time.value=bridge.uniforms.time.value=t;
      gate.rotation.z=t*.32;
      gate.visible=door.visible=g.ready;
      spill.visible=g.ready&&portal.visible;
      tiles.forEach((o,i)=>{
        const f=g.world.floors[i];
        place(o,f);
        o.visible=f.active || !!f.descent;
        if(f.descent) o.position.y+=7*(1-f.descent)**2;
      });
      cracks.forEach(update=>update(t));
      nodes.forEach(update=>update());
      items.forEach(update=>update(t));
    }
  };
}
