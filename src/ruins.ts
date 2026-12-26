import * as T from 'three';
import { batch, flat, group, lathe, part, tube } from './geometry';
import { gem, noise, radiance, softSpot, surface } from './materials';
import type { AetherfallGame } from './game';
import { randomSequence } from './levels';

const tau=Math.PI*2;
function outcrop(seed:number,detail=2){
  const geom=new T.IcosahedronGeometry(1,detail);
  const p=geom.getAttribute('position');
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const r=.8+Math.sin(4*x+seed)*Math.cos(6*z+y)*.188+Math.sin(14*y+z*5)*.127;
    p.setXYZ(i,x*r,Math.sign(y)*Math.pow(Math.abs(y),.71)+r*.23,z*r);
  }
  geom.computeVertexNormals();
  return geom;
}
function column(){
  const shaft=lathe([[1.09,0],[1.08,.081],[.965,.11],[.845,.74],[.89,.874],[.979,.9]],72);
  const p=shaft.getAttribute('position');
  for(let i=0;i<p.count;i++){
    const r=1-.089*(Math.floor(i/6)%3===1?1:0);
    p.setXYZ(i,p.getX(i)*r,p.getY(i),p.getZ(i)*r);
  }
  shaft.computeVertexNormals();
  return shaft;
}

// Hundreds of pointed leaves per clump, sharing a single instanced mesh.
function foliage(seed:number,canopy:boolean, count=canopy?190:38){
  const rng=randomSequence(seed);
  const geom=new T.BufferGeometry(),points:number[]=[],uv:number[]=[],indices:number[]=[],colors:number[]=[];
  for(let j=0;j<count;j++){
    const a=rng()*tau, r=Math.sqrt(rng()),x=r*Math.cos(a),z=r*Math.sin(a);
    const h=canopy?(rng()-.42)*Math.sqrt(1-r*r)*1.4:0;
    const dx=Math.sin(a),dz=-Math.cos(a),w=canopy?.143*Math.sqrt(190/count):.055;
    const l=canopy?.227:.14+rng()*.24, rise=canopy?.142:(.36+rng()*.61)*(1-.41*r);
    const k=points.length/3;
    points.push(x,h,z,x+dx*w+x*l*.36,h+rise*.61,z+dz*w+z*l*.36,x+x*l,h+rise,z+z*l,x-dx*w+x*l*.36,h+rise*.61,z-dz*w+z*l*.36);
    uv.push(0,0,1,0,1,1,0,1);
    indices.push(k,k+1,k+2,k,k+2,k+3);
    const v=.45+.55*rng();
    for(const f of [.44,.82,1.36,.92])colors.push(v*f,v*f,v*f);
  }
  geom.setIndex(indices);
  geom.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geom.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geom.computeVertexNormals();
  return geom;
}

// One continuous, uneven ellipsoid closes the ceiling, walls and abyss. The
// ridges and pendants grow inward from samples of the same parameterization.
function cavern(scene:T.Scene,g:AetherfallGame) {
  const rng=randomSequence(869);
  const {minX,maxX,minZ,maxZ}=g.world.bounds;
  const cx=(minX+maxX)/2,cz=(minZ+maxZ)/2;
  const rx=(maxX-minX)/2+16, rz=(maxZ-minZ)/2+21, ry=35;
  const basalt=surface('rock',0x423772), shale=surface('rock',0x302257);
  const fluorite=gem(0x4ad6f7,.67), amethyst=gem(0xa069ff,.97);
  const streak=radiance(0x98eaff,1.4);
  const root=group(scene,cx,-4,cz);
  root.name='cavern-vault';
  const shell=new T.SphereGeometry(1,94,48);
  const p=shell.getAttribute('position'),uv=shell.getAttribute('uv');
  function ridge(x:number,y:number,z:number) {
    return 1+.045*Math.cos(35*y+x*8)+.034*Math.sin(25*z+12*x)+.04*noise(x*15+6,z*15+3,32);
  }
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const r=ridge(x,y,z);
    p.setXYZ(i,x*rx*r,y*ry*r,z*rz*r);
    uv.setXY(i,uv.getX(i)*29,uv.getY(i)*14);
  }
  shell.computeVertexNormals();
  const lining=surface('rock',0x302956);
  lining.side=T.BackSide;
  part(root,shell,lining);
  const rock=outcrop(12,1);
  const fang=lathe([[0,0],[.16,.17],[.22,.45],[.46,.72],[.59,.85],[1,1]],8);
  const pendants=group(root);
  pendants.name='stalactites';
  for(let j=0;j<230;j++) {
    const a=j*2.4, r=Math.sqrt(rng())*.99;
    const x=r*Math.cos(a),z=r*Math.sin(a),y=Math.sqrt(1-r*r);
    const k=ridge(x,y,z);
    const h=3+rng()*10, size=1+rng()*2.4;
    const base=group(pendants,x*rx*k,y*ry*k,z*rz*k);
    part(base,rock,j%3?basalt:shale,0,.3,0,3*size,2.8,2*size);
    part(base,fang,j%3?shale:basalt,0,.5-h,0,size,h,size).rotation.z=(rng()-.5)*.17;
    if(j%3===0)part(base,'jewel',amethyst,0,2-h,0,.24,1.84,.22);
  }
  const spires=group(root);
  spires.name='crystal-columns';
  for(const sign of [-1,1]) {
    for(let z=minZ+2,i=0;z<maxZ;z+=10,i++) {
      // Keep an open pocket around the western spur, including the camera.
      const spur=sign<0 && g.world.secrets.length && Math.abs(z+13)<14;
      const edge=spur ? 36 : g.world.secrets.length ? 18 : 22;
      const x=sign*(edge+rng()*4.5);
      const col=group(spires,x-cx,0,z-cz);
      part(col,rock,basalt,sign*6,6,0,8,21,9);
      for(let j=-2;j<=2;j++){
        const h=j===0?22:6+rng()*10;
        const gemRoot=group(col,j,6,j*1.65);
        gemRoot.rotation.z=j*.16+sign*.105;
        const width=j===0?2.7:.79+rng()*1.38;
        part(gemRoot,'jewel',(i+j)%3?amethyst:fluorite,0,0,0,width,h,width);
        part(gemRoot,'jewel',streak,-sign*width*.82,1,.14,.087,h*.48,.136);
      }
    }
  }
  batch(pendants);
  batch(spires);
}

export function ruins(scene:T.Scene,g:AetherfallGame){
  const sky=g.index===0,ember=g.index===2;
  const rng=randomSequence(101+g.index);
  const {minZ,maxZ,minX,maxX}=g.world.bounds;
  const centerZ=(minZ+maxZ)/2;
  const spanZ=(maxZ-minZ)/2;
  const campaign=g.mode==='story'||g.mode==='veteran';
  const gears: T.Group[]=[];
  if(!sky&&!ember)cavern(scene,g);
  const chalk=surface('rock',sky?0xffedcb:ember?0xa67a74:0x817fba);
  const stone=surface('rock',sky?0x728699:ember?0x623c4b:0x43395e);
  const rock=surface('rock',sky?0x4a5670:ember?0x392537:0x382e5b);
  const floor=surface('ashlar',g.palette?.floor??(sky?0xc3cace:ember?0x574357:0x8988bf));
  floor.vertexColors=true;
  const gild=surface('gold',0xffdf9d),bronze=surface('metal',0x6b5151);
  const moss=surface('moss',0x84ac42),grass=surface('moss',0x8cb637);
  const leaves=surface('moss',0xff8926),leafShadow=surface('moss',0x4c892e);
  const cloth=surface('cloth',sky?0xb31724:ember?0x770e23:0x3b268b);
  for(const m of [leaves,grass,leafShadow]){m.side=T.DoubleSide;m.vertexColors=true;}
  cloth.side=T.DoubleSide;
  const accent=radiance(g.palette?.accent??g.level.accent,2.35);
  const yellow=radiance(0xffcd65,1.55);
  const mineral=gem(g.palette?.accent??g.level.accent,.84);
  const shade=softSpot(0x0c101f,.64);
  const world=group(scene),far=group(scene);
  const shaft=column(),rocks=[outcrop(1),outcrop(5),outcrop(7)];
  const clump=foliage(273,false),crown=foliage(816,true);
  const farCrown=foliage(816,true,56);
  const farStone=outcrop(3,1), pebble=outcrop(4,0), flower=new T.IcosahedronGeometry(.99,0);
  const farColumn=lathe([[1.25,0],[1,.12],[.83,.79],[1.4,.9],[1.4,1],[0,1]],12);
  const farBand=new T.CylinderGeometry(1,1,1,12,1,true);
  const cap=lathe([[1,0],[1.17,.044],[1.22,.18],[1.11,.27],[1.11,.41],[1.435,.72],[1.51,.81],[1.52,1],[0,1]],24);
  const twig=tube([[0,0,0],[.19,1.32,0],[-.13,2.69,.12],[.31,3.47,.215]],.169);
  const branch=tube([[0,0,0],[.41,.19,.08],[.91,.71,0],[1.51,.93,.26]],.092,9);
  const vine=tube([[0,0,0],[.141,-.48,.048],[-.138,-.91,.034],[-.059,-1.45,.091],[.108,-1.86,0]],.029);
  function ivy(parent:T.Object3D,x:number,y:number,z:number,s:number){
    part(parent,vine,leafShadowPlain,x,y,z,s);
    for(let j=0;j<7;j++){
      const v=j/7;
      part(parent,clump,leafShadow,x+Math.sin(v*6.28)*.13*s,y-1.7*v*s,z,.26*(1.1-v)*s,.34*s,.2*s).rotation.z=Math.PI;
    }
  }
  const leafShadowPlain=surface('moss',0x365728);
  function tree(parent:T.Object3D,x:number,y:number,z:number,s:number,autumn:boolean){
    const obj=group(parent,x,y,z);
    obj.rotation.y=rng()*tau;
    obj.scale.setScalar(s);
    part(obj,twig,bronze);
    for(let i=0;i<7;i++){
      const a=i*2.4;
      const arm=group(obj,0,1.61+i*.2,0);
      arm.rotation.y=a;
      const length=.8+rng()*.51-i*.06;
      part(arm,branch,bronze,0,0,0,length,1,1);
      const b=1.32*length;
      for(let j=0;j<3;j++){
        part(arm,parent===world?crown:farCrown,j===0?leafShadow:autumn?leaves:grass,b+j*.09,.76+j*.29,.25*j,1.16,.76,1.11).rotation.y=rng()*tau;
      }
    }
    flat(obj,'slab',shade,0,.024,0,2.9);
  }
  function pillar(parent:T.Object3D,x:number,y:number,z:number,h:number,r:number){
    const p=group(parent,x,y,z);
    part(p,shaft,chalk,0,0,0,r,h,r);
    part(p,cap,chalk,0,.883*h,0,r,h*.117,r);
    part(p,cap,stone,0,.112*h,0,1.12*r,.112*h,1.12*r).rotation.z=Math.PI;
    for(const [v,scale] of [[.106,1.21],[.148,1.08],[.858,1],[.924,1.23],[.99,1.61]]){
      part(p,'pillar',gild,0,v*h,0,r*scale,r*.136,r*scale);
    }
    part(p,'bevel',chalk,0,h+.04,0,3*r,.337*r,3*r);
    for(const side of [-1,1]){
      part(p,'jewel',bronze,0,h*.55,side*r*.901,r*.36,h*.255,r*.153);
      part(p,'jewel',accent,0,h*.552,side*r*1.02,r*.115,h*.167,r*.061);
    }
    flat(p,'slab',shade,0,.026,0,5.9*r);
  }
  const banner=new T.PlaneGeometry(1,1,8,16);
  const bp=banner.getAttribute('position');
  for(let i=0;i<bp.count;i++){
    const x=bp.getX(i),v=.5-bp.getY(i);
    bp.setXYZ(i,x+v*v*.26,-v+.21*v*v*Math.abs(x),Math.sin(x*8-v*4)*(.12+.31*v));
  }
  banner.computeVertexNormals();
  function arch(parent:T.Object3D,x:number,y:number,z:number,r:number,h:number){
    const center=group(parent,x,y,z);
    for(const side of [-1,1]){
      pillar(center,side*r,0,0,h,r*.181);
      pillar(center,side*r*1.52,0,-.8,h*.82,r*.118);
      part(center,banner,cloth,side*r*1.39,h*.76,.091,r*.329,h*.634,r*.265);
      part(center,'jewel',gild,side*r*1.39,h*.55,.31,.12,.84,.068);
      if(sky)for(let k=0;k<3;k++)ivy(center,side*r+(k-1)*.54,h+.1,1.23,1+rng()*1.08);
    }
    const arc=new T.TorusGeometry(r,r*.108,8,52,Math.PI);
    part(center,arc,chalk,0,h,0);
    for(let i=0;i<17;i++){
      const a=(i+.5)*Math.PI/17;
      const capstone=part(center,'bevel',i===8||i%4===0?gild:stone,Math.cos(a)*r,h+Math.sin(a)*r,0,r*.31,r*.173,r*.366);
      capstone.rotation.z=a;
    }
    const halo=group(center,0,h,-.34);
    part(halo,'ring',gild,0,0,0,r*.793);
    part(halo,'ring',accent,0,0,0,r*.754);
    for(let i=0;i<28;i++){
      const a=i*tau/28;
      part(halo,'jewel',i%7===0?accent:gild,Math.sin(a)*r*.777,Math.cos(a)*r*.777,.074,r*.032,r*(i%7===0?.158:.059),r*.034).rotation.z=-a;
    }
    part(halo,'jewel',mineral,0,h*.13,0,r*.177,r*.393,r*.177);
    part(halo,'ring',gild,0,h*.13,0,r*.311).rotation.y=.51;
  }
  function crystalGrove(parent:T.Object3D,x:number,y:number,z:number,h:number){
    for(let j=-2;j<=2;j++){
      const s=h*(j===0?1:rng()*.59+.31);
      const shard=part(parent,'jewel',mineral,x+j*h*.178,y+s*.37,z+rng()*.8,s*.17,s*.79,s*.154);
      shard.rotation.z=-j*.222;shard.rotation.x=rng()*.44;
    }
  }

  // The outer ring is beyond the playable coordinates and never casts shadows on the route.
  if(sky||ember)for(let i=0;i<36;i++){
    const a=i*2.399, offset=19+rng()*24, s=2.8+rng()*4.8;
    const island=group(far,Math.sin(a)*(Math.max(-minX,maxX)+offset),-6+rng()*20,centerZ+Math.cos(a)*(spanZ+offset));
    for(let j=0;j<8;j++){
      const r=.32+rng()*.45,b=j*tau/8;
      part(island,farStone,j%2?rock:stone,Math.cos(b)*s*.39,-s*r,Math.sin(b)*s*.39,s*r,s*1.27*r,s*r);
    }
    if(sky){
      part(island,farStone,moss,0,-s*.12,0,s,.25*s,s);
      // At this distance even the largest pillar is only a few pixels wide.
      const tower=(x:number,h:number,r:number)=>{
        part(island,farColumn,chalk,x,0,0,r,h,r);
        part(island,farBand,gild,x,.93*h,0,r*1.45,.07*h,r*1.45);
      };
      tower(-s*.35,3+rng()*9,.52);
      if(i%3) tower(s*.28,3+rng()*6,.42);
      else tree(island,s*.336,0,0,1.48,i%2===1);
    }else if(ember){
      for(let j=0;j<4;j++){
        const height=s*(.85+rng()*2.41);
        part(island,farStone,rock,(j-1)*s*.42,0,0,s*.52,height,s*.52);
        part(island,'jewel',accent,(j-1)*s*.42,0,s*.38,.25,height*.76,.134);
      }
    }
  }
  batch(far);
  far.traverse(o=>{if(o instanceof T.Mesh)o.castShadow=o.receiveShadow=false;});
  const gate=g.world.portal;
  arch(world,gate.x,gate.y-2.6,gate.z-8,5.34,10.34);
  if(sky||ember)for(const side of [-1,1]){
    const edge=side<0 ? Math.min(minX-2,-25) : Math.max(maxX+2,25);
    for(let z=minZ+6;z<maxZ;z+=12){
      const y=sky&&campaign?Math.max(0,Math.min(10,-z*.16)):0;
      if(sky){
        pillar(world,edge,y-12,z,17+rng()*7,1.29);
        part(world,new T.TorusGeometry(6,.779,10,24,Math.PI),chalk,edge,y+6,z+6).rotation.y=Math.PI/2;
      }else{
        pillar(world,edge,-9,z,17,1.27);
        crystalGrove(world,edge,8,z,3.77);
      }
    }
    for(let i=0;i<3;i++){
      pillar(world,side*(12+i*2.6),gate.y-10,gate.z-7+i*2,15.5+rng()*5,.74);
    }
  }

  if(campaign&&sky) {
    // Temple portico, missing voussoirs on the broken viaduct, and the
    // exposed sail drives that fed the two surviving columns of wind.
    for(const side of [-1,1]) {
      for(const z of [2.3,8,16])pillar(world,side*9.9,-.06,z,6.4,.54);
      part(world,'trim',chalk,side*9.9,6.6,9,1.9,.6,16);
      part(world,'trim',gild,side*9.9,6.91,9,1.96,.13,16.1);
      for(let i=0;i<2;i++) {
        const wind=g.world.winds[i];
        const z=wind.z-5, y=wind.y+wind.height-5, x=side*(i?12:10);
        pillar(world,x,y-17,z,17,.92);
        for(let j=0;j<7-i*2;j++){
          const a=.16*j;
          const block=part(world,'trim',j%4?chalk:gild,x-side*5*(1-Math.cos(a)),y+.6+5*Math.sin(a),z,1.13,.76,1.39);
          block.rotation.z=side*a;
        }
        ivy(world,x,y,z+.85,1.39);
      }
    }
    for(const [x,y,z,r] of [[-15,6,-27,5.8],[17,11,-45,7.4],[-15,15,-66,6.1]]) {
      pillar(world,x,y-25,z-1,25,1.18);
      const drive=group(scene,x,y,z);
      drive.rotation.y=-Math.sign(x)*.43;
      const wheel=group(drive);
      wheel.name='windmill-gear';
      gears.push(wheel);
      part(wheel,new T.TorusGeometry(r*.67,.23,8,48),bronze);
      part(wheel,'ring',gild,0,0,.11,r*.64);
      part(wheel,'ring',accent,0,0,.14,r*.23);
      part(wheel,'pillar',gild,0,0,0,.73,1.9,.73).rotation.x=Math.PI/2;
      for(let j=0;j<36;j++) {
        const spoke=group(wheel);
        spoke.rotation.z=j*tau/36;
        part(spoke,'trim',gild,0,r*.71,0,.38,.63,.48);
        if(j%6)continue;
        part(spoke,'box',bronze,0,r*.52,0,.19,r,.21);
        part(spoke,banner,cloth,-r*.121,r*.97,.13,r*.25,r*.62,.48);
        part(spoke,'jewel',yellow,.01,r*.92,.12,.072,.49,.075);
      }
      batch(wheel);
    }
  }
  if(campaign&&ember) {
    const arena=g.world.arena!;
    for(const side of [-1,1]){
      for(const z of [-44,-33,-13,-5,3]) {
        pillar(world,side*7.6,-9,z,15,.89);
        part(world,'jewel',accent,side*7.6,6.9,z,.42,1.29,.42);
        part(world,banner,cloth,side*7.4,5.5,z+1,.96,3.7,.45);
      }
    }
    for(let j=1;j<16;j++) {
      const a=j*tau/16;
      const x=Math.sin(a)*21,z=arena.z+Math.cos(a)*21;
      pillar(world,x,-10,z,j%2?17:22,1.46);
      part(world,'jewel',mineral,x,j%2?8:13,z,.64,2.5,.64);
    }
  }

  function platform(base:T.Group,w:number,d:number,lift:boolean){
    const geo=new T.PlaneGeometry(w,d,Math.ceil(w*2),Math.ceil(d*2));
    const uv=geo.getAttribute('uv'),colors=[];
    for(let i=0;i<uv.count;i++){
      const u=uv.getX(i),v=uv.getY(i),x=(u-.5)*w,z=(.5-v)*d;
      const edge=Math.min((.5-Math.abs(u-.5))*w,(.5-Math.abs(v-.5))*d);
      const patches=noise(x*.28,z*.28,128)*.54+noise(x*.75,z*.75,128)*.23;
      const tone=(.83+.23*patches)*Math.min(1,.65+edge*.42);
      const lichen=sky?Math.max(0,patches-.16)*.63:0;
      colors.push(tone-lichen*.48,tone+lichen*.12,tone-lichen*.68);
      uv.setXY(i,(x+base.position.x)/6.17,-(z+base.position.z)/6.17);
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    const top=flat(base,geo,floor,0,0,0,1);
    top.castShadow=false;
    part(base,'box',stone,0,-.335,0,w,.656,d);
    part(base,'box',lift?accent:gild,0,-.48,0,w+.012,.082,d+.012);
    part(base,'box',rock,0,-.983,0,w*.963,.712,d*.963);
    for(const s of [-1,1]){
      for(const axis of [0,1]){
        const edge=group(base);
        edge.rotation.y=(axis?Math.PI/2:0)+(s===1?0:Math.PI);
        const len=axis?d:w, z=(axis?w:d)*.5;
        for(let j=0;j<2;j++)part(edge,'box',gild,0,.006,z-.174-j*.128,len-.36,.014,j?.026:.064);
        const count=Math.ceil(len/1.39);
        for(let i=0;i<count;i++){
          const x=len*((i+.5)/count-.5);
          part(edge,'trim',chalk,x,-.196,z-.124,len/count-.043,.37,.292).castShadow=false;
          if(lift)continue;
          const depth=.65+rng()*1.5;
          part(edge,rocks[i%3],i%2?stone:rock,x,-1.15-depth*.48,z-.81,1.217,depth,1.03).rotation.z=rng()*.33-.165;
          if(sky&&i%3===1)ivy(edge,x,-.39,z+.047,.5+rng());
          if(!sky&&i%4===1)part(edge,'jewel',mineral,x,-.94,z-.064,.21,.57+rng(),.267);
          if(w>8&&axis===1){
            if(sky){
              part(edge,clump,grass,x,0,z-.43,.79,.69,.46);
              part(edge,rocks[1],moss,x,-.027,z-.42,1.03,.113,.58);
            }else if(i%3===0)crystalGrove(edge,x,.01,z-.35,.54+rng()*.53);
          }
        }
      }
    }
    if(lift)flat(base,'ring',accent,0,.031,0,1.32);
  }
  if(g.mode==='hub'){
    for(const side of [-1,1]) {
      tree(world,side*8.4,0,-4,1.1,side>0);
      pillar(world,side*5.8,-.05,-9,5.1,.64);
    }
  } else if(sky && g.mode!=='tower' && g.mode!=='rush'){
    for(const side of [-1,1]){
      tree(world,side*11.4,0,.28,1.42,side<0);
      if(campaign) tree(world,side*8.6,10.55,-82,1.12,side>0);
      else tree(world,side*10.75,0,-5,1.08,side>0);
      tree(world,side*11.53,0,15.28,1.15,side>0);
    }
    const petals=surface('cloth',0xffdb82);
    for(let i=0;i<62;i++){
      const z=rng()*17.7-.26,x=(i%2?-1:1)*(2+rng()*9.6);
      const s=.13+rng()*.42;
      flat(world,'slab',shade,x,.018,z,s*1.9);
      part(world,clump,i%2?grass:leafShadow,x,0,z,s,s*.69,s*.82);
      for(let j=0;j<3;j++){
        part(world,pebble,j===2?moss:stone,x+s*(rng()-.5)*2,.016,z+rng()*s,.143,.081,.101);
        if(i%3===1)part(world,flower,petals,x+s*(rng()-.5),s*.29,z+rng()*s*.53,.037,.027,.033);
      }
    }
  }
  const turn=(time:number)=>gears.forEach((wheel,i)=>wheel.rotation.z=time*(i%2?-.19:.23));
  return {world,turn,platform,stone,rock,chalk,gild,bronze,accent,yellow,mineral,shade,sky,ember,rocks};
}
