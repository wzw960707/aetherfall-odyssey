import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { bright, flat, fuse, group, lathe, part, place, plume, relief, tube } from './geometry';
import { gem, radiance, softSpot, surface } from './materials';
import type { AetherfallGame } from './game';
import { contains } from './levels';
import {mirrors, waveRange, type Enemy} from './opponents';

/** Animation names shared by shipped GLBs and the procedural fallback. */
export const MODEL_ANIMATION_NAMES = [
  'Idle', 'Run', 'Jump', 'Glide', 'Attack1', 'Attack2', 'Attack3', 'Heavy', 'Dash', 'Hit', 'Death',
] as const;
export type ModelAnimationName = typeof MODEL_ANIMATION_NAMES[number];
export type ModelRole = 'warden' | 'ash' | 'phantom' | 'colossus';
export type ModelManifest = Partial<Record<ModelRole, string>>;

/** A model controller has the same call shape as the procedural generators. */
export interface ModelController {
  (game: AetherfallGame, target?: Enemy | number, dt?: number): void;
  root: T.Object3D;
  mixer?: T.AnimationMixer;
  dispose(): void;
}

/** Read an optional manifest. An empty manifest is a valid installation. */
export async function readModelManifest(): Promise<ModelManifest> {
  try {
    const response = await fetch('/models/manifest.json', { cache: 'no-store' });
    if (!response.ok) return {};
    const value: unknown = await response.json();
    if (!value || typeof value !== 'object') return {};
    const manifest: ModelManifest = {};
    for (const role of ['warden', 'ash', 'phantom', 'colossus'] as const) {
      const path = (value as Record<string, unknown>)[role];
      if (typeof path === 'string' && /\.glb(?:\?|$)/i.test(path)) manifest[role] = path;
    }
    return manifest;
  } catch {
    // A packaged game may omit the optional directory entirely.
    return {};
  }
}

export function loadGLB(url: string): Promise<import('three/addons/loaders/GLTFLoader.js').GLTF> {
  const loader = new GLTFLoader();
  return new Promise((resolve, reject) => loader.load(url, resolve, undefined, () => reject(new Error('glb-load-failed'))));
}

function prepareGLTF(root: T.Object3D) {
  root.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    object.castShadow = object.receiveShadow = true;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material instanceof T.MeshStandardMaterial || material instanceof T.MeshPhysicalMaterial) {
        material.envMapIntensity = Math.max(material.envMapIntensity || 0, 1.15);
      }
    }
  });
}

function animationName(game: AetherfallGame, enemy?: Enemy): ModelAnimationName {
  if (enemy?.dead) return 'Death';
  if (enemy) {
    if (enemy.flash > 0) return 'Hit';
    if (enemy.action?.kind === 'lunge') return 'Dash';
    if (enemy.action) return enemy.action.kind === 'slam' || enemy.action.kind === 'quake' ? 'Heavy' : 'Attack1';
    return 'Idle';
  }
  if (game.hurtFlash > 0) return 'Hit';
  if (game.dashTimer > 0) return 'Dash';
  if (game.gliding) return 'Glide';
  if (!game.ground) return 'Jump';
  if (game.attackTime > 0) return game.charge ? 'Heavy' : `Attack${Math.max(1, Math.min(3, game.chain))}` as ModelAnimationName;
  return Math.hypot(game.velocity.x, game.velocity.z) > 1.1 ? 'Run' : 'Idle';
}

/** Build a controller around a GLB and cross-fade its named clips safely. */
export function gltfController(
  scene: T.Object3D,
  gltf: import('three/addons/loaders/GLTFLoader.js').GLTF,
  role: ModelRole,
  clone = false,
): ModelController {
  const root = clone ? cloneSkeleton(gltf.scene) : gltf.scene;
  root.name = `gltf-${role}`;
  prepareGLTF(root);
  const mixer = new T.AnimationMixer(root);
  const actions = new Map<string, T.AnimationAction>();
  for (const clip of gltf.animations) {
    const action = mixer.clipAction(clip);
    action.enabled = true;
    actions.set(clip.name, action);
  }
  let current = '';
  const update = ((game: AetherfallGame, target?: Enemy | number, dt = 0) => {
    const enemy = typeof target === 'object' ? target : undefined;
    if (enemy) {
      root.visible = !enemy.dead && !game.dormant(enemy);
      if (!root.visible) return;
      place(root, enemy);
      root.rotation.y = -enemy.facing;
    } else {
      root.visible = true;
      place(root, game.player, typeof target === 'number' ? target : 0);
      root.rotation.y = -game.facing;
    }
    const name = animationName(game, enemy);
    if (name !== current) {
      actions.get(current)?.fadeOut(.11);
      const next = actions.get(name);
      if (next) next.reset().fadeIn(.11).play();
      current = name;
    }
    mixer.update(Math.max(0, dt));
  }) as ModelController;
  update.root = root;
  update.mixer = mixer;
  update.dispose = () => {
    mixer.stopAllAction();
    root.removeFromParent();
  };
  scene.add(root);
  return update;
}

function controller(update: (game: AetherfallGame, target?: Enemy | number, dt?: number) => void, root: T.Object3D): ModelController {
  const result = update as ModelController;
  result.root = root;
  result.dispose = () => {};
  return result;
}

function mantle(body:T.Group,streamer:boolean){
  const fabric=surface('cloth');
  fabric.side=T.DoubleSide;
  // Dye the weave and embroider the same four-pointed star as the title crest.
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const c=canvas.getContext('2d')!;
  const base=c.createLinearGradient(0,0,0,512);
  base.addColorStop(0,'#710f29');base.addColorStop(.26,'#fd322d');base.addColorStop(.69,'#c50d25');base.addColorStop(1,'#5f0921');
  c.fillStyle=base;c.fillRect(0,0,512,512);
  c.strokeStyle='#ffcb72';c.fillStyle='#ffde8f';
  function stroke(path:string,width:number){c.lineWidth=width;c.stroke(new Path2D(path));}
  for(let i=0;i<2;i++){
    c.save();
    if(i){c.translate(512,0);c.scale(-1,1);}
    stroke('M10 0V449L64 501H257',9);
    stroke('M25 0V385L86 479H256 M25 325L65 416L102 447',3);
    for(let j=0;j<6;j++){
      const y=462-j*15;
      c.beginPath();c.moveTo(252,y);c.lineTo(228-j*13,y-23);c.lineTo(249,y-9);c.fill();
    }
    c.restore();
  }
  if(!streamer) {
    stroke('M256 94L315 225L403 249L315 270L256 396L199 270L109 249L199 225Z',5);
    c.fill(new Path2D('M256 148L276 232L367 249L276 265L256 344L237 265L143 249L237 232Z'));
    c.beginPath();c.arc(256,247,95,0,Math.PI*2);c.stroke();
    c.beginPath();c.arc(256,247,109,0,Math.PI*2);c.lineWidth=2;c.stroke();
  }
  const img=c.getImageData(0,0,512,512), weave=fabric.map!.image.data;
  for(let k=0;k<img.data.length;k+=4){
    const value=weave[k]/218;
    for(let j=0;j<3;j++)img.data[k+j]*=value;
  }
  c.putImageData(img,0,0);
  fabric.map=new T.CanvasTexture(canvas);
  fabric.map.colorSpace=T.SRGBColorSpace;
  fabric.emissive.setHex(0x230007);
  const cloth=new T.PlaneGeometry(1,1,streamer?6:20,28);
  const pos=cloth.getAttribute('position'),uv=cloth.getAttribute('uv');
  if(pos instanceof T.BufferAttribute)pos.setUsage(T.DynamicDrawUsage);
  const panel=part(body,cloth,fabric,0,.595,.167);
  panel.frustumCulled=false;
  return (t:number,speed:number)=>{
    for(let i=0;i<pos.count;i++){
      const v=1-uv.getY(i),u=uv.getX(i)*2-1;
      const flutter=Math.sin(t*4.7-v*7.2+u*.48);
      const fold=Math.sin(10*u+v*3.3+t*2)*(.03+.02*v);
      const wind=v*(.125*flutter+speed*.41);
      if(streamer) {
        pos.setXYZ(i,-.08-v*(1.18-.54*speed)+u*.024,
          -.04-v*.27+u*(.069+v*.034)+wind+v*v*.08*Math.cos(t*4-v*4),
          .08+v*(.58+speed*.74)+v*.14*flutter+u*.034);
      }else{
        pos.setXYZ(i,u*(.23+v*.236)-v*(.235+.125*Math.sin(t*2.3-v*4.4)),
          -v*(1.14-.16*Math.abs(u)-.38*speed)+wind*.54+fold*.38,
          .084+.172*v+.24*Math.sin(v*2.5)+fold+wind+.17*(1-u*u)*v);
      }
    }
    pos.needsUpdate=true;
    cloth.computeVertexNormals();
  };
}

function trailMaterial(){
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
    uniforms:{progress:{value:0}},
    vertexShader:`varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vUv;uniform float progress;
      void main(){
        float ribbon = pow(vUv.x,1.7) * sin(progress * 3.14159);
        float edge = exp(-abs(vUv.y-.88)*28.);
        float streak = .8+.2*sin(39.*vUv.y+vUv.x*5.);
        gl_FragColor=vec4(vec3(.15,2.1,3.8)+vec3(2.)*edge,ribbon*(edge+.47*vUv.y)*streak);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

export function warden(scene:T.Object3D){
  const root=group(scene),body=group(root,0,1,0);
  const steel=surface('metal',0x547ba1),dark=surface('metal',0x26354f),gold=surface('gold',0xffe7bd);
  const lining=surface('cloth',0x1b263f),leather=surface('cloth',0x4d2930);
  const hair=surface('cloth',0xfff8e5),shadowHair=surface('cloth',0xc1c8d3);
  hair.roughness=.62;
  const red=surface('cloth',0xdb1424), ruby=surface('cloth',0x8a1025);
  const cyan=radiance(0x28ecff,3.6),white=radiance(0xc9ffff,4.5);
  const suit=group(body);
  part(suit,lathe([[.13,-.1],[.218,-.082],[.234,.02],[.196,.12],[.224,.28],[.318,.43],[.295,.514],[.128,.589]]),lining,0,0,0,1,1,.76);
  part(suit,lathe([[.185,.15],[.243,.208],[.301,.367],[.338,.48],[.31,.516],[.163,.585]]),steel,0,0,0,1,1,.72);
  for(let i=0;i<3;i++){
    part(suit,lathe([[.211,.0],[.234,.016],[.238,.043],[.214,.09]]),i===0?gold:dark,0,.05+i*.063,0,1+i*.038,1,.77);
  }
  part(suit,lathe([[.216,-.02],[.252,-.009],[.25,.054],[.227,.07]]),leather,0,0,0,1,1,.83);
  part(suit,'bevel',gold,0,.02,-.214,.146,.111,.032);
  part(suit,'jewel',cyan,0,.02,-.233,.028,.043,.02);
  for(const s of [-1,1]){
    part(suit,tube([[s*.27,.516,-.09],[s*.194,.467,-.188],[s*.09,.37,-.222],[0,.287,-.213]],.021),gold);
    part(suit,tube([[s*.25,.35,-.105],[s*.16,.281,-.15],[0,.221,-.189]],.012),gold);
    part(suit,'jewel',gold,s*.127,.41,-.203,.039,.131,.024).rotation.z=-s*.65;
    for(let j=0;j<3;j++){
      const plate=group(suit,s*(.239+j*.019),-.033-j*.077,.012);
      plate.rotation.z=s*.26;
      part(plate,'bevel',steel,0,0,0,.096,.142,.293);
      part(plate,'bevel',gold,0,-.053,0,.099,.018,.296);
    }
  }
  part(suit,'jewel',cyan,0,.424,-.241,.053,.113,.048);
  for(let i=0;i<4;i++){
    const wrap=part(suit,new T.TorusGeometry(.205+i*.009,.061,10,36),i===0?ruby:red,0,.57+.034*i,-.012,1,1,.83);
    wrap.rotation.set(Math.PI/2-.13+i*.069,Math.sin(i)*.21,0);
  }
  fuse(suit);
  const cape=mantle(body,false), scarf=mantle(body,true);
  const head=group(body,0,.82,-.018);
  part(head,'orb',dark,0,.004,-.029,.188,.22,.193);
  part(head,'orb',steel,0,.072,.024,.198,.193,.198);
  part(head,'orb',shadowHair,0,.126,.044,.211,.172,.205);
  const visor=relief([[-.149,.045],[0,.019],[.149,.045],[.112,.004],[0,-.016],[-.112,.004]],.009,.004);
  part(head,visor,cyan,0,0,-.222);
  part(head,'jewel',gold,0,.039,-.236,.025,.101,.022);
  for(const s of [-1,1]){
    part(head,tube([[0,.009,-.225],[s*.141,.037,-.171],[s*.184,.058,-.068],[s*.2,.08,.093]],.017),gold);
    part(head,'orb',gold,s*.18,-.004,-.025,.035,.099,.081);
    part(head,'orb',cyan,s*.207,-.004,-.035,.016,.046,.044);
    part(head,plume([[s*.181,.003,-.01],[s*.246,.158,.04],[s*.291,.265,.171]],.05,.032,[0,0,1]),gold);
    part(head,tube([[s*.173,-.021,-.07],[s*.13,-.093,-.152],[s*.018,-.147,-.184]],.015),steel);
  }
  // Two rows of overlapping, swept locks with a narrow silver highlight.
  for(let row=0;row<2;row++)for(let i=-6;i<=6;i++){
    const a=i*.4+row*.16,x=Math.sin(a),z=Math.cos(a),len=.095+.055*Math.cos(i*3.3)+row*.115;
    const ends:[number,number,number][]=[
      [.042*x,.244,.026*z-.064],[.15*x,.249,.155*z+.035],
      [.218*x,.156,.205*z+.079],[.197*x-.064,.13-len,.224*z+.148]];
    part(head,plume(ends,.081,.055,[z,0,-x]),row===0||i%3?hair:shadowHair);
  }
  fuse(head);
  const boot=lathe([[.056,-.388],[.088,-.34],[.1,-.26],[.119,-.155],[.125,-.098],[.089,-.031]]);
  const shoulderCap=lathe([[.162,-.086],[.205,-.046],[.203,-.022],[.186,.07],[.152,.117],[.065,.159],[0,.164]]);
  const limbs=[-1,1].map(s=>{
    const hip=group(body,s*.142,-.036,s*.046);
    part(hip,'orb',lining,0,-.209,0,.117,.284,.126);
    part(hip,'pillar',leather,0,-.286,0,.12,.061,.135);
    part(hip,'pillar',gold,0,-.303,0,.122,.014,.136);
    const knee=group(hip,0,-.445,0);
    part(knee,'orb',dark,0,-.011,0,.116,.121,.131);
    part(knee,'jewel',gold,0,-.031,-.106,.119,.149,.061);
    part(knee,boot,steel,0,0,0,1,1,1.12);
    for(const y of [-.097,-.154,-.344]){
      part(knee,'pillar',gold,0,y,0,y===-.344?.094:.13,.026,y===-.344?.103:.144);
    }
    part(knee,'orb',leather,0,-.407,-.045,.116,.107,.192);
    part(knee,'bevel',dark,0,-.48,-.067,.237,.069,.389);
    part(knee,'orb',steel,0,-.419,-.167,.122,.073,.119);
    fuse(knee);
    const shoulder=group(body,s*.344,.435,0);
    part(shoulder,'orb',lining,0,-.181,0,.092,.226,.106);
    const plates=group(shoulder);
    part(plates,shoulderCap,steel,0,0,0,1,1,1.04);
    for(let i=0;i<2;i++){
      part(plates,lathe([[.165,-.067],[.203,-.05],[.211,-.024],[.198,-.018]]),gold,0,-i*.074,0,1-i*.16,1,1.05-i*.16);
    }
    part(plates,tube([[s*.19,-.026,.067],[s*.126,.096,.084],[0,.158,.05],[-s*.11,.103,.054]],.015),gold);
    part(plates,'jewel',cyan,0,.028,.194,.036,.068,.029);
    fuse(plates);
    const elbow=group(shoulder,0,-.33,0);
    part(elbow,'orb',dark,0,-.02,0,.108,.109,.105);
    part(elbow,lathe([[.065,-.28],[.088,-.24],[.121,-.1],[.122,-.064],[.091,-.039]]),steel);
    for(const y of [-.24,-.083])part(elbow,'pillar',gold,0,y,0,y===-.24?.092:.125,.026,y===-.24?.101:.13);
    part(elbow,'orb',lining,0,-.323,0,.098,.12,.106);
    for(let j=0;j<3;j++)part(elbow,'orb',dark,s*.034,-.28-j*.039,-.044,.066,.031,.089);
    fuse(elbow);
    return {s,hip,knee,shoulder,elbow};
  });

  const sword=group(limbs[1].elbow,0,-.324,0);
  part(sword,'pillar',leather,0,0,0,.039,.429,.038);
  for(let i=0;i<7;i++)part(sword,'pillar',gold,0,-.14+i*.055,0,.041,.013,.041);
  part(sword,'jewel',gold,0,.215,0,.067,.095,.067);
  const guard=relief([[-.246,-.102],[-.161,-.169],[0,-.141],[.161,-.169],[.246,-.102],[.189,-.231],[.056,-.215],[0,-.286],[-.056,-.215],[-.189,-.231]],.056);
  part(sword,guard,gold);
  part(sword,'jewel',cyan,0,-.187,.034,.044,.083,.047);
  const blade=relief([[-.059,-.232],[.059,-.232],[.067,-.439],[.044,-1.14],[0,-1.38],[-.044,-1.14],[-.067,-.439]],.02,.009);
  part(sword,blade,cyan);
  for(const side of [-1,1]){
    part(sword,tube([[side*.053,-.252,.026],[side*.046,-.67,.025],[side*.03,-1.13,.024],[0,-1.37,.01]],.009),white);
    part(sword,'jewel',steel,side*.055,-.331,.007,.033,.171,.036);
  }
  part(sword,'jewel',white,0,-.734,.023,.017,.46,.012);
  fuse(sword);
  // The trail is a real ribbon mesh fed by historical grip/tip world frames.
  // It remains independent of the sword hierarchy so old frames are not
  // transformed a second time when the arm pivots.
  const trailSegments = 14;
  const trailPositions = new Float32Array((trailSegments + 1) * 2 * 3);
  const trailUvs = new Float32Array((trailSegments + 1) * 2 * 2);
  for (let i = 0; i <= trailSegments; i++) {
    const u = i / trailSegments;
    trailUvs[(i * 2) * 2] = u;
    trailUvs[(i * 2) * 2 + 1] = 0;
    trailUvs[(i * 2 + 1) * 2] = u;
    trailUvs[(i * 2 + 1) * 2 + 1] = 1;
  }
  const trailGeometry = new T.BufferGeometry();
  trailGeometry.setAttribute('position', new T.BufferAttribute(trailPositions, 3));
  trailGeometry.setAttribute('uv', new T.BufferAttribute(trailUvs, 2));
  const weaponMaterial = new T.MeshBasicMaterial({
    color: 0x67f7ff, transparent: true, opacity: 0, depthWrite: false,
    side: T.DoubleSide, blending: T.AdditiveBlending,
  });
  const trail = new T.Mesh(trailGeometry, weaponMaterial);
  trail.name = 'weapon-trail-mesh';
  trail.frustumCulled = false;
  scene.add(trail);
  const trailHistory = Array.from({ length: trailSegments + 1 }, () => ({
    grip: new T.Vector3(), tip: new T.Vector3(),
  }));
  const trailGrip = new T.Vector3(), trailTip = new T.Vector3(), trailLocal = new T.Vector3();
  const shield=part(root,'orb',bright(0x73eeff,.16),0,1,0,.86,1.14,.86);
  const arc=new T.RingGeometry(.67,1,60,2,-1.5,Math.PI*1.23);
  const uv=arc.getAttribute('uv');
  for(let i=0;i<uv.count;i++)uv.setXY(i,(i%61)/60,Math.floor(i/61)/2);
  const slash=flat(root,arc,trailMaterial(),0,1,0,2.65);
  const wings=[-1,1].map(s=>{
    const wing=group(body,.23*s,.44,.14);
    for(let j=0;j<6;j++)part(wing,plume([[0,0,0],[s*.68,.18,.18*j],[s*(2.21-j*.216),.39-.081*j,.36+j*.23]],.112,.076,[0,0,1]),j===0?white:cyan);
    fuse(wing);return wing;
  });
  const update = (g:AetherfallGame,target?:Enemy|number,dt=0)=>{
    const support = typeof target === 'number' ? target : 0;
    place(root,g.player,support);root.rotation.y=-g.facing;
    const speed=Math.min(1,Math.hypot(g.velocity.x,g.velocity.z)/6.8),t=g.elapsed;
    const wave=Math.sin(t*13),attack=g.attackTime/(g.attackDuration||1),swing=Math.sin(attack*Math.PI);
    body.position.y=1+(g.ground?Math.abs(wave)*speed*.039:0)+Math.sin(t*3)*.009;
    body.rotation.x=g.dashTimer?-.65:g.gliding?-.55:-.169*speed;
    body.rotation.y=swing*(g.chain===2?-1:1)*1.53+.095*(1-speed);
    head.rotation.y=-body.rotation.y*.54;
    head.rotation.x=Math.sin(t*2.6)*.025;
    for(const l of limbs){
      const step=l.s*wave*speed;
      l.hip.rotation.x=g.ground?step*.68+.08:l.s===1?.67:-.18;
      l.hip.rotation.z=l.s*.082;
      l.knee.rotation.x=g.ground?-.12-Math.max(0,step)*.76:-.67;
      l.shoulder.rotation.x=-step*.62-.13+(l.s===1?(g.charge?2.45:swing*1.93):0);
      l.shoulder.rotation.z=l.s*(g.gliding?1.46:.19+(l.s===1?swing*.8:0));
      l.elbow.rotation.x=.31+speed*.35;
    }
    if(g.ground) {
      // Project the sole and curved toe onto the ground normal after posing
      // the hips and knees. Only lift a penetrating foot, leaving flight intact.
      let lift=0;
      for(const {knee} of limbs) {
        knee.updateWorldMatrix(true,false);
        const m=knee.matrixWorld.elements,x=m[1],y=m[5],z=m[9];
        const sole=-.48*y-.067*z-.1185*Math.abs(x)-.0345*Math.abs(y)-.1945*Math.abs(z);
        const leather=-.407*y-.045*z-Math.hypot(x*.116,y*.107,z*.192);
        const toe=-.419*y-.167*z-Math.hypot(x*.122,y*.073,z*.119);
        lift=Math.max(lift,root.position.y-m[13]-Math.min(sole,leather,toe));
      }
      body.position.y+=lift;
    }
    sword.rotation.set(-.82+swing*1.87,-.12,.76+attack*.39);
    root.updateWorldMatrix(true, true);
    sword.getWorldPosition(trailGrip);
    trailLocal.set(0, -1.38, 0);
    trailTip.copy(trailLocal);
    sword.localToWorld(trailTip);
    const activeTrail = attack > 0 || g.charge > 0 || g.dashTimer > 0;
    if (activeTrail) {
      trailHistory.unshift({ grip: trailGrip.clone(), tip: trailTip.clone() });
      trailHistory.pop();
    } else {
      for (const frame of trailHistory) {
        frame.grip.lerp(trailGrip, Math.min(1, dt * 18 + .12));
        frame.tip.lerp(trailTip, Math.min(1, dt * 18 + .12));
      }
    }
    const trailPos = trailGeometry.getAttribute('position') as T.BufferAttribute;
    for (let i = 0; i <= trailSegments; i++) {
      const frame = trailHistory[i];
      trailPos.setXYZ(i * 2, frame.grip.x, frame.grip.y, frame.grip.z);
      trailPos.setXYZ(i * 2 + 1, frame.tip.x, frame.tip.y, frame.tip.z);
    }
    trailPos.needsUpdate = true;
    weaponMaterial.opacity = activeTrail ? Math.min(.86, .2 + attack * .82 + (g.charge ? .35 : 0)) : 0;
    weaponMaterial.color.setHex(g.charge || g.chain === 3 ? 0xffbc58 : g.chain === 2 ? 0x9b7bff : 0x67f7ff);
    trail.scale.setScalar(g.charge ? 1.16 : g.chain === 3 ? 1.08 : 1);
    white.color.setHex(0xc9ffff).multiplyScalar(4.5+g.charge*5);
    cape(t,speed);scarf(t,speed);
    shield.visible=g.invulnerable>0||g.shield;
    shield.material.color.setHex(g.shield?0xffcb44:0x73eeff);
    wings.forEach(w=>w.visible=g.gliding);
    slash.visible=attack>0;
    slash.rotation.z=(g.chain===2?-1:1)*(attack-.5)*2.6;
    slash.scale.setScalar(g.chain===0?3.7:2.65);
    slash.material.uniforms.progress.value=attack;
  };
  return controller(update, root);
}

function constructGeneric(scene:T.Object3D,e:Enemy){
  const root=group(scene),body=group(root,0,1,0),shell=group(body);
  const boss=e.kind==='boss',heavy=e.kind==='warden',ranged=e.kind==='sentinel';
  const phantom=e.bossType==='phantom',giant=e.bossType==='colossus';
  const hue=phantom?0x797aff:giant?0xff5914:e.guardian?0xffdb4a:boss?0xff590d:heavy?0xffb430:ranged?0xff308e:0xff482f;
  const armor=surface('metal',phantom?0x384ca7:giant?0x57271b:boss?0x622736:0x493358),edge=surface(phantom?'metal':'gold',phantom?0x99ddff:giant?0xffb344:heavy||boss?0xffde99:0xe2b4cd);
  const core=radiance(hue,4),iris=radiance(0xffefbf,4);
  const mineral=boss&&!phantom?surface('lava',0x703328,hue,2.4):gem(hue,1.25);
  const size=e.guardian?1.48:boss?1.85:heavy?1.23:ranged?.92:.81;
  body.scale.set(size*(phantom?.78:giant?1.23:1),size*(phantom?1.08:giant?.93:1),size*(phantom?.75:giant?1.12:1));
  body.name='construct-'+(e.bossType??e.kind);
  part(shell,lathe([[.01,-.77],[.245,-.45],[.414,-.31],[.471,.14],[.443,.37],[.219,.6],[0,.637]],12),armor);
  for(const y of [-.53,-.422,-.32]){
    const r=.28+(y+.53)*.56;
    part(shell,'pillar',edge,0,y,0,r,.059,r);
    part(shell,'pillar',core,0,y+.034,0,r,.019,r);
  }
  part(shell,'orb',armor,0,.503,-.12,.327,.29,.29);
  part(shell,'ring',edge,0,.023,-.428,.326);
  part(shell,'ring',core,0,.023,-.445,.293);
  part(shell,'orb',mineral,0,.026,-.441,.262,.262,.169);
  part(shell,'jewel',iris,0,.039,-.62,.064,.142,.061);
  const rotor=group(body,0,.023,-.56);
  for(let j=0;j<6;j++){
    const a=j*Math.PI/3;
    part(rotor,new T.TorusGeometry(.239,.038,6,10,.79),edge).rotation.z=a;
    part(rotor,'jewel',core,.239*Math.cos(a),.239*Math.sin(a),-.01,.035,.075,.033).rotation.z=a-Math.PI/2;
  }
  fuse(rotor);
  const plate=relief([[-.224,.23],[0,.35],[.224,.23],[.202,-.122],[0,-.38],[-.202,-.122]],.137,.028);
  const fins=group(body);
  for(let j=0;j<(boss?8:4);j++){
    const a=j*Math.PI/(boss?4:2);
    const fin=group(fins,.57*Math.sin(a),-.225,.57*Math.cos(a));
    fin.rotation.set(-.21,a,0,'YXZ');
    part(fin,plate,armor,0,0,0,.68);
    part(fin,'jewel',edge,0,-.033,.077,.097,.169,.035);
    part(fin,'jewel',core,0,-.033,.104,.046,.116,.026);
  }
  fuse(fins);
  const arms=[-1,1].map(s=>{
    part(shell,tube([[s*.203,.21,-.454],[s*.398,.32,-.34],[s*.504,.373,-.18],[s*.546,.252,0]],.037),core);
    part(shell,tube([[s*.206,-.236,-.446],[s*.325,-.147,-.41],[s*.478,.035,-.218]],.022),edge);
    part(shell,'jewel',core,s*.113,.51,-.383,.102,.035,.031).rotation.z=s*.24;
    if(!ranged) {
      part(shell,plume([[s*.217,.46,-.132],[s*.427,.77,-.133],[s*.495,boss?1.29:.99,.064]],.147,.12),boss?mineral:edge);
    }
    const arm=group(body,s*.58,.194,0);
    part(arm,'orb',edge,0,.123,0,.256,.267,.295);
    part(arm,'orb',mineral,0,.111,-.187,.153,.146,.139);
    part(arm,plate,armor,s*.063,.136,-.089,.97);
    part(arm,'jewel',core,s*.064,.176,-.226,.056,.197,.053);
    part(arm,'pillar',edge,s*.067,-.215,0,.125,.49,.125);
    part(arm,'bevel',armor,s*.079,-.438,0,.394,.416,.41);
    part(arm,'pillar',edge,s*.079,-.526,0,.231,.064,.239);
    for(let j=-1;j<=1;j++){
      part(arm,plume([[s*.09+j*.12,-.53,-.068],[s*.09+j*.126,-.727,-.164],[s*.07+j*.106,-.822,-.35]],.079,.061),heavy?edge:mineral);
    }
    if(heavy||boss) {
      part(arm,plate,edge,-s*.079,-.238,-.38,1.27,1.56,1);
      part(arm,plate,armor,-s*.079,-.238,-.438,1.05,1.34,1);
      part(arm,'jewel',mineral,-s*.079,-.222,-.546,.17,.333,.077);
    } else if(ranged) {
      for(let j=0;j<3;j++)part(arm,'jewel',mineral,s*(.276+.093*j),.44-j*.22,.085,.106,.627-j*.066,.154).rotation.z=-s*(.46+j*.31);
    }
    if(giant) {
      arm.scale.set(1.12,1.16,1.14);
      const hammer=group(arm,s*.19,-.76,-.29);
      part(hammer,'bevel',armor,0,0,0,.78,.55,.68);
      for(const side of [-1,1]) {
        part(hammer,'bevel',edge,side*.35,0,0,.13,.62,.76);
        part(hammer,'bevel',core,side*.22,0,0,.038,.56,.69);
      }
      part(hammer,'jewel',mineral,0,0,-.36,.17,.24,.075);
    }
    if(phantom)arm.scale.set(.7,.83,.8);
    fuse(arm);
    return arm;
  });
  let halo:T.Group|undefined;
  if(boss&&!giant){
    halo=group(body,0,.33,.47);
    part(halo,'ring',core,0,0,0,1.053);
    part(halo,'ring',edge,0,0,0,1.123);
    for(let j=0;j<16;j++){
      const a=j*Math.PI/8;
      const pin=group(halo,Math.sin(a)*1.12,Math.cos(a)*1.12,0);
      pin.rotation.z=-a;
      part(pin,'jewel',mineral,0,0,0,.123,j%2?.245:.462,.12);
      part(pin,'jewel',edge,0,.014,-.096,.055,.182,.044);
    }
    fuse(halo);
  }
  const orbits=group(body,0,.23,.19);
  if(phantom) {
    const ice=radiance(0x53ebff,3.1),violet=gem(0x935aff,2.45);
    for(const tilt of [-1,1]) {
      part(orbits,'ring',tilt>0?ice:violet,0,0,0,1.36).rotation.x=tilt*1.08;
      for(let j=0;j<4;j++){
        const shard=part(shell,'jewel',j%2?ice:violet,tilt*(1.1+j*.25),.49-j*.24,.35,.13,.7,.108);
        shard.rotation.z=-tilt*(1.1+j*.21);
      }
    }
    part(shell,'jewel',ice,0,.03,-.66,.075,.17,.07);
    for(const side of [-1,1]) for(let i=0;i<5;i++) {
      const fin=part(shell,'jewel',mineral,side*(.85+i*.14),.42+i*.096,.41,.16,1-i*.08,.12);
      fin.rotation.z=-side*(.56+i*.17);
    }
  }
  if(giant||e.guardian){
    for(const side of [-1,1]) {
      part(shell,'bevel',edge,side*.66,.49,0,.75,.39,.77).rotation.z=side*.32;
      part(shell,'jewel',core,side*.65,.7,0,.12,.53,.16);
    }
  }
  fuse(shell);
  const contact=flat(root,'slab',softSpot(0x10071f,.74),0,.038,0,2*size);
  const paths=phantom?Array.from({length:8},()=>{
    const path=group(scene);path.name='refraction-path';
    part(path,'box',radiance(0xc079ff,3,.69),0,.055,0,.16,.035,14);
    part(path,'box',radiance(0x72dfff,3,.51),0,.95,0,.045,.045,14);
    return path;
  }):[];
  const quake=giant?group(scene):undefined;
  if(quake) {
    quake.name='quake-warning';
    for(const r of [2.5,5,9,waveRange])flat(quake,new T.RingGeometry(r-.084,r,96),radiance(0xffaf30,2,.72),0,.07,0,1);
  }
  const mirrorsFX=phantom?Array.from({length:8},()=>{
    const prism=group(scene);
    part(prism,'jewel',mineral,0,0,0,.34,.88,.34);
    part(prism,'ring',core,0,0,0,.53);
    return prism;
  }):[];
  const protection=part(root,'orb',bright(0x81caff,.15),0,size,0,1.13*size);
  const aim = flat(root, 'ring', bright(0xffdb78), 0, 0.052, 0, size * 0.94);
  const warn = group(scene);
  flat(warn, 'ring', radiance(0xff2517, 3.6), 0, 0.055, 0, 1);
  const tele = flat(warn, 'disc', bright(0xff492d, 0.36), 0, 0.06, 0, 1);
  const line = part(scene, 'box', radiance(0xff2916, 4, 0.72), 0, 0, 0, 0.22, 0.05, 1);
  const fan = boss
    ? Array.from({ length: 6 }, () => part(scene, 'box', line.material, 0, 0, 0, 0.075, 0.045, 1))
    : [];
  const update = (g:AetherfallGame, target?:Enemy|number) => {
    const e = typeof target === 'object' ? target : undefined;
    for(const prism of mirrorsFX)prism.visible=false;
    for(const path of paths)path.visible=false;
    if(quake)quake.visible=false;
    for (const ray of fan) ray.visible = false;
    root.visible = !!e && !e.dead && !g.dormant(e);
    warn.visible = line.visible = false;
    if (!e || !root.visible) return;
    protection.visible=g.protectedByOre(e);
    const t = g.elapsed * 3 + e.id;
    place(root, e);
    root.rotation.y = -e.facing;
    body.position.y = size * (1.01 + Math.sin(t) * 0.074);
    body.rotation.z = e.stun ? 0.7 : Math.sin(t) * 0.056;
    body.rotation.x = e.flash ? -0.23 : 0;
    contact.visible=g.world.floors.some(f=>contains(f,e)&&Math.abs(e.y-f.y)<.12);
    const impact=Math.min(1,e.flash/.13);
    armor.emissive.setHex(e.transition?0xff3504:0xffd3b4).multiplyScalar(e.transition?1.28:impact*2.8);
    if(e.burn>0)armor.emissive.setHex(0xff3c08).multiplyScalar(.86+.38*Math.sin(6*t));
    armor.roughness=1-impact*.51;
    core.color.setHex(e.action?0xff2717:boss&&e.phase===3?0xffde65:hue).multiplyScalar(3.44+impact*2+Math.sin(t)*.58);
    rotor.rotation.z=g.elapsed*(e.action?5:1.43);
    fins.rotation.y=g.elapsed*.78;
    fins.position.y=.081*Math.sin(t*1.51);
    fins.scale.setScalar((e.action?.kind==='slam'?1.39:1)+impact*.23);
    orbits.rotation.y=g.elapsed*.83;
    if(phantom)body.position.y+=.29+.13*Math.sin(t);
    if(giant)body.position.y+=.22;
    if(halo)halo.rotation.z=g.elapsed*e.phase*.21;
    mineral.emissiveIntensity=(boss?2.6:1.27)+.42*Math.sin(t)+impact*2;
    arms.forEach((arm, i) => {
      arm.rotation.x = e.action ? 1.7 : 0.4 * Math.sin(t + i * 3);
      arm.rotation.z = (i ? 1 : -1) * (0.23 + (e.phase - 1) * 0.21);
    });
    aim.visible = g.target === e;
    if (e.action) {
      const { at, radius, kind } = e.action;
      warn.visible = true;
      place(warn, at);
      warn.scale.set(radius, 1, radius);
      tele.scale.setScalar(1 - e.action.time / e.action.duration);
      if(kind==='quake'&&quake){
        place(quake,at);quake.visible=true;
        quake.scale.setScalar(.14+.86*(1-e.action.time/e.action.duration));
      }
      if(kind==='prism'){
        mirrors(e,at).forEach((pos,i)=>{
          const path=paths[i];
          path.visible=i<mirrorsFX.length && i<e.phase+1;
          place(path,at);
          path.rotation.y=Math.atan2(pos.x-at.x,pos.z-at.z);
          path.scale.x=.85+1.6*(1-e.action!.time/e.action!.duration);
          const prism=mirrorsFX[i];
          prism.visible=true;
          place(prism,pos);
          prism.rotation.y=g.elapsed*3;
        });
      }
      if (kind === 'bolt' || kind==='fan'||kind==='lunge') {
        line.visible = true;
        line.position.set((e.x + at.x) / 2, (e.y + at.y) / 2 + 0.19, (e.z + at.z) / 2);
        line.rotation.y = -e.facing;
        line.scale.z = Math.hypot(e.x - at.x, e.z - at.z);
        if (kind === 'fan') {
          const length = Math.max(5, line.scale.z);
          const count = e.phase === 2 ? 4 : 6;
          for (let i = 0; i < count; i++) {
            const ray = fan[i];
            const a = e.facing + (i % 2 ? 1 : -1) * (1 + Math.floor(i / 2)) * 0.24;
            ray.visible = true;
            ray.rotation.y = -a;
            ray.position.set(
              e.x + (Math.sin(a) * length) / 2,
              e.y + 0.19,
              e.z - (Math.cos(a) * length) / 2,
            );
            ray.scale.z = length;
          }
        }
      }
    }
  };
  return controller(update, root);
}

type BossKind = 'ash' | 'phantom' | 'colossus';

/** Shared presentation plumbing for the three deliberately separate boss rigs. */
function bossPresentation(
  scene: T.Object3D,
  root: T.Group,
  body: T.Group,
  kind: BossKind,
  size: number,
  core: T.MeshBasicMaterial,
  armor: T.MeshStandardMaterial,
  moving: T.Object3D[],
): ModelController {
  const phantom = kind === 'phantom', giant = kind === 'colossus';
  const contact = flat(root, 'slab', softSpot(0x10071f, .74), 0, .038, 0, 2 * size);
  const aim = flat(root, 'ring', bright(0xffdb78), 0, .052, 0, size * .94);
  const warn = group(scene);
  flat(warn, 'ring', radiance(0xff2517, 3.6), 0, .055, 0, 1);
  const tele = flat(warn, 'disc', bright(0xff492d, .36), 0, .06, 0, 1);
  const line = part(scene, 'box', radiance(0xff2916, 4, .72), 0, 0, 0, .22, .05, 1);
  const fan = Array.from({ length: 6 }, () => part(scene, 'box', line.material, 0, 0, 0, .075, .045, 1));
  const paths = phantom ? Array.from({ length: 8 }, () => {
    const path = group(scene);
    path.name = 'refraction-path';
    part(path, 'box', radiance(0xc079ff, 3, .69), 0, .055, 0, .16, .035, 14);
    part(path, 'box', radiance(0x72dfff, 3, .51), 0, .95, 0, .045, .045, 14);
    return path;
  }) : [];
  const quake = giant ? group(scene) : undefined;
  if (quake) {
    quake.name = 'quake-warning';
    for (const r of [2.5, 5, 9, waveRange]) flat(quake, new T.RingGeometry(r - .084, r, 96), radiance(0xffaf30, 2, .72), 0, .07, 0, 1);
  }
  const mirrorFX = phantom ? Array.from({ length: 8 }, () => {
    const prism = group(scene);
    part(prism, 'jewel', gem(0x935aff, 2.45), 0, 0, 0, .34, .88, .34);
    part(prism, 'ring', radiance(0x53ebff, 3.1), 0, 0, 0, .53);
    return prism;
  }) : [];
  return controller((g: AetherfallGame, target?: Enemy | number) => {
    const foe = typeof target === 'object' ? target : undefined;
    for (const object of paths) object.visible = false;
    for (const object of mirrorFX) object.visible = false;
    if (quake) quake.visible = false;
    for (const ray of fan) ray.visible = false;
    root.visible = !!foe && !foe.dead && !g.dormant(foe);
    warn.visible = line.visible = false;
    if (!foe || !root.visible) return;
    const t = g.elapsed * 3 + foe.id;
    place(root, foe);
    root.rotation.y = -foe.facing;
    body.position.y = size * (1.01 + Math.sin(t) * .064) + (phantom ? .28 : giant ? .2 : 0);
    body.rotation.x = foe.flash ? -.24 : (foe.knockback?.z ?? 0) * .018;
    body.rotation.z = foe.stun ? .7 : (foe.knockback?.x ?? 0) * .018 + Math.sin(t) * .035;
    contact.visible = g.world.floors.some(f => contains(f, foe) && Math.abs(foe.y - f.y) < .12);
    const impact = Math.min(1, foe.flash / .13);
    armor.emissive.setHex(foe.transition ? 0xff3504 : 0xffd3b4).multiplyScalar(foe.transition ? 1.28 : impact * 2.8);
    armor.roughness = 1 - impact * .51;
    core.color.setHex(foe.action ? 0xff2717 : kind === 'phantom' ? 0x797aff : kind === 'colossus' ? 0xff5914 : 0xff590d)
      .multiplyScalar(3.44 + impact * 2 + Math.sin(t) * .58);
    moving.forEach((object, i) => {
      object.rotation.y = g.elapsed * (i % 2 ? -.83 : .57);
      object.rotation.x = foe.action ? 1.1 : Math.sin(t + i) * .08;
    });
    aim.visible = g.target === foe;
    if (!foe.action) return;
    const { at, radius, kind: pattern } = foe.action;
    warn.visible = true;
    place(warn, at);
    warn.scale.set(radius, 1, radius);
    tele.scale.setScalar(1 - foe.action.time / foe.action.duration);
    if (pattern === 'quake' && quake) {
      place(quake, at);
      quake.visible = true;
      quake.scale.setScalar(.14 + .86 * (1 - foe.action.time / foe.action.duration));
    }
    if (pattern === 'prism') {
      mirrors(foe, at).forEach((position, i) => {
        const path = paths[i];
        const prism = mirrorFX[i];
        if (!path || !prism) return;
        path.visible = i < foe.phase + 1;
        place(path, at);
        path.rotation.y = Math.atan2(position.x - at.x, position.z - at.z);
        path.scale.x = .85 + 1.6 * (1 - foe.action!.time / foe.action!.duration);
        prism.visible = true;
        place(prism, position);
        prism.rotation.y = g.elapsed * 3;
      });
    }
    if (pattern === 'bolt' || pattern === 'fan' || pattern === 'lunge') {
      line.visible = true;
      line.position.set((foe.x + at.x) / 2, (foe.y + at.y) / 2 + .19, (foe.z + at.z) / 2);
      line.rotation.y = -foe.facing;
      line.scale.z = Math.hypot(foe.x - at.x, foe.z - at.z);
      if (pattern === 'fan') {
        const length = Math.max(5, line.scale.z);
        const count = foe.phase === 2 ? 4 : 6;
        for (let i = 0; i < count; i++) {
          const ray = fan[i];
          const angle = foe.facing + (i % 2 ? 1 : -1) * (1 + Math.floor(i / 2)) * .24;
          ray.visible = true;
          ray.rotation.y = -angle;
          ray.position.set(foe.x + Math.sin(angle) * length / 2, foe.y + .19, foe.z - Math.cos(angle) * length / 2);
          ray.scale.z = length;
        }
      }
    }
  }, root);
}

/** Ash is a floating magma heart with obsidian pauldrons and twin ring blades. */
export function ash(scene: T.Object3D, _e: Enemy): ModelController {
  const root = group(scene), body = group(root, 0, 1, 0);
  body.name = 'construct-ash';
  body.scale.set(1.16, 1.27, 1.12);
  const obsidian = surface('metal', 0x21151d), edge = surface('gold', 0xffb344);
  const armor = surface('metal', 0x41232b), lava = surface('lava', 0x792517, 0xff4b13, 2.7);
  const core = radiance(0xff5b13, 4.4);
  part(body, 'orb', obsidian, 0, .26, 0, .79, .74, .72);
  part(body, 'orb', lava, 0, .25, -.38, .6, .62, .31).name = 'ash-lava-core';
  part(body, 'jewel', core, 0, .25, -.63, .17, .34, .08);
  const moving: T.Object3D[] = [];
  for (const side of [-1, 1]) {
    const shoulder = group(body, side * .73, .68, .08);
    shoulder.rotation.z = side * .18;
    moving.push(shoulder);
    for (let i = 0; i < 3; i++) {
      const plate = part(shoulder, 'bevel', i ? armor : obsidian, -side * i * .11, i * .08, 0, .7 - i * .11, .3, .78 - i * .08);
      plate.rotation.z = side * (.2 + i * .12);
      part(shoulder, 'jewel', core, -side * i * .13, .04 + i * .1, -.42, .06, .14, .04);
    }
    const sword = group(body, side * 1.02, -.02, -.27);
    sword.rotation.z = side * .2;
    part(sword, 'pillar', edge, 0, 0, 0, .075, .78, .075);
    part(sword, 'bevel', obsidian, 0, -.85, 0, .19, 1.35, .12);
    part(sword, 'jewel', lava, 0, -.86, -.08, .07, 1.12, .035);
    const ring = part(sword, new T.TorusGeometry(.31, .055, 10, 32), core, 0, -.39, -.14, 1, 1, 1);
    ring.rotation.x = Math.PI / 2;
    const ring2 = part(sword, new T.TorusGeometry(.24, .035, 10, 32), edge, 0, -.77, -.14, 1, 1, 1);
    ring2.rotation.x = Math.PI / 2;
  }
  const rune = part(body, 'ring', core, 0, .27, .06, .72);
  rune.rotation.x = Math.PI / 2;
  return bossPresentation(scene, root, body, 'ash', 1.85, core, armor, moving);
}

/** Phantom is a refractive cloak surrounded by four astronomical prism mirrors. */
export function phantom(scene: T.Object3D, _e: Enemy): ModelController {
  const root = group(scene), body = group(root, 0, 1, 0);
  body.name = 'construct-phantom';
  body.scale.set(.69, 1.12, .72);
  const cloak = surface('crystal', 0x5364d4, 0x6c7dff, 1.8), armor = surface('metal', 0x384ca7);
  const core = radiance(0x8d8bff, 4);
  part(body, 'orb', cloak, 0, .38, 0, .5, .72, .4);
  part(body, 'jewel', core, 0, .51, -.39, .1, .32, .08);
  for (let i = 0; i < 9; i++) {
    const angle = i * Math.PI / 8 - Math.PI / 2;
    const panel = part(body, plume([[0, .28, 0], [Math.sin(angle) * .38, -.05, .12], [Math.sin(angle) * (1.04 + i % 2 * .16), -.82, .24]], .18, .08), cloak);
    panel.rotation.y = angle;
  }
  const moving: T.Object3D[] = [];
  const constellation = group(body, 0, .4, .08);
  moving.push(constellation);
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const mirror = group(constellation, Math.cos(angle) * 1.08, .12 + Math.sin(angle) * .14, Math.sin(angle) * 1.08);
    mirror.name = 'astral-mirror-' + i;
    mirror.rotation.y = -angle;
    part(mirror, 'jewel', gem(i % 2 ? 0x935aff : 0x53ebff, 2.8), 0, 0, 0, .22, .74, .1);
    part(mirror, 'ring', core, 0, 0, -.08, .36);
    part(mirror, 'ring', armor, 0, 0, -.1, .46);
  }
  part(body, 'jewel', core, 0, .07, -.48, .08, .2, .06);
  return bossPresentation(scene, root, body, 'phantom', 1.85, core, armor, moving);
}

/** Colossus is a broad gargoyle with chained mauls and a rune-lit back pillar. */
export function colossus(scene: T.Object3D, _e: Enemy): ModelController {
  const root = group(scene), body = group(root, 0, 1, 0);
  body.name = 'construct-colossus';
  body.scale.set(1.48, .94, 1.25);
  const stone = surface('rock', 0x4d3034), armor = surface('metal', 0x57271b);
  const edge = surface('gold', 0xffb344), lava = surface('lava', 0x7c2118, 0xff4b13, 2.4);
  const core = radiance(0xff6a1e, 4.3);
  part(body, 'orb', stone, 0, .22, 0, .88, 1.06, .68);
  part(body, 'orb', lava, 0, .3, -.58, .46, .57, .16).name = 'colossus-lava-core';
  part(body, 'jewel', core, 0, .3, -.72, .12, .3, .05);
  const moving: T.Object3D[] = [];
  for (const side of [-1, 1]) {
    const pauldron = group(body, side * .84, .58, .02);
    moving.push(pauldron);
    pauldron.rotation.z = side * .22;
    for (let i = 0; i < 3; i++) {
      const plate = part(pauldron, 'bevel', i ? armor : stone, side * i * .1, i * .08, 0, .76 - i * .1, .32, .82 - i * .07);
      plate.rotation.z = side * (.24 + i * .1);
    }
    const arm = group(body, side * .91, -.1, 0);
    part(arm, 'pillar', edge, 0, -.37, 0, .2, .7, .2);
    const chain = tube([[0, -.66, 0], [side * .1, -1.07, -.04], [side * .08, -1.38, -.09]], .065, 12);
    part(arm, chain, edge);
    const hammer = part(arm, 'bevel', stone, 0, -1.48, -.09, .48, .42, .42);
    hammer.rotation.z = side * .22;
    part(arm, 'jewel', lava, 0, -1.48, -.33, .17, .24, .06);
  }
  const pillar = group(body, 0, .64, .45);
  pillar.name = 'rune-pillar';
  part(pillar, 'pillar', stone, 0, .72, 0, .23, 1.74, .2);
  for (let i = 0; i < 5; i++) {
    part(pillar, 'jewel', core, 0, .13 + i * .3, -.22, .07, .13, .025);
    part(pillar, 'ring', edge, 0, i * .3, 0, .28 + i * .025);
  }
  return bossPresentation(scene, root, body, 'colossus', 1.85, core, armor, moving);
}

export function construct(scene: T.Object3D, e: Enemy): ModelController {
  if (e.kind === 'boss' && e.bossType === 'ash') return ash(scene, e);
  if (e.kind === 'boss' && e.bossType === 'phantom') return phantom(scene, e);
  if (e.kind === 'boss' && e.bossType === 'colossus') return colossus(scene, e);
  return constructGeneric(scene, e);
}
