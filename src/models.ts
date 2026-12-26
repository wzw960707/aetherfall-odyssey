import * as T from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { bright, disposeScene, flat, fuse, group, lathe, part, place, plume, relief, tube } from './geometry';
import { gem, radiance, softSpot, surface } from './materials';
import type { AetherfallGame } from './game';
import { contains } from './levels';
import { mirrors, waveRange, type Enemy } from './opponents';
import { bladeStyle, hitFlash, recoil, weaponTrail, type WeaponSockets } from './modelEffects';

export const MODEL_ANIMATION_NAMES = [
  'Idle', 'Run', 'Jump', 'Glide', 'Attack1', 'Attack2', 'Attack3', 'Heavy', 'Dash', 'Hit', 'Death',
] as const;
export type ModelAnimationName = typeof MODEL_ANIMATION_NAMES[number];
const roles = ['warden', 'ash', 'phantom', 'colossus', 'weaver', 'sniper', 'crawler', 'tempest'] as const;
export type ModelRole = typeof roles[number];
export type ModelManifest = Partial<Record<ModelRole, string>>;

export interface ModelController {
  (game: AetherfallGame, target?: Enemy | number, dt?: number, replacement?: ModelController): void;
  root: T.Object3D;
  mixer?: T.AnimationMixer;
  weapon?: WeaponSockets;
  dying?: boolean;
  dispose(): void;
}

export function modelPaths(value: unknown, base: URL, files: string[] = []): ModelManifest {
  const manifest: ModelManifest = {};
  for (const role of roles) {
    const entry = value && typeof value === 'object' ? (value as Record<string, unknown>)[role] : undefined;
    const conventional = [role + '.glb', role + '.gltf'].find(name => files.includes(name));
    const path = typeof entry === 'string' ? entry : conventional;
    if (!path) continue;
    try {
      const url = new URL(path.replace(/^\/?models\//, ''), base);
      if (url.href.startsWith(base.href) && /\.gl(b|tf)$/i.test(url.pathname)) manifest[role] = url.href;
    } catch { /* ignore a malformed optional path */ }
  }
  return manifest;
}

export async function readModelManifest(signal?: AbortSignal): Promise<ModelManifest> {
  const base = new URL('models/', document.baseURI);
  let value: unknown;
  try {
    const response = await fetch(new URL('manifest.json', base), { cache: 'no-store', signal });
    if (response.ok) value = await response.json();
  } catch { /* An absent manifest still permits conventional filenames. */ }
  return modelPaths(value, base, import.meta.env.MODEL_FILES);
}

export async function loadGLB(url: string, signal?: AbortSignal): Promise<GLTF> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Model HTTP ' + response.status);
  const path = T.LoaderUtils.extractUrlBase(response.url || url);
  const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), path);
  let usable = false;
  gltf.scene?.traverseVisible(o => {
    if (o instanceof T.Mesh && o.geometry.getAttribute('position')?.count >= 3) usable = true;
  });
  if (!usable || signal?.aborted) {
    disposeGLTF(gltf);
    throw new Error('Empty or cancelled model');
  }
  return gltf;
}

function disposeGLTF(gltf: GLTF) {
  const scenes = new T.Group();
  for (const scene of gltf.scenes) scenes.add(scene);
  disposeScene(scenes);
}

// The library owns source geometry, maps and the original skeletons. A
// controller owns only its mixer, cloned skeletons and mutable materials.
export class ModelAssets {
  private readonly abort = new AbortController();
  private readonly manifest = readModelManifest(this.abort.signal);
  private readonly requests = new Map<string, Promise<GLTF | undefined>>();
  private readonly requested = new Set<ModelRole>();
  private readonly loaded = new Map<ModelRole, GLTF>();

  get(role: ModelRole) {
    if (!this.requested.has(role)) {
      this.requested.add(role);
      void this.request(role);
    }
    return this.loaded.get(role);
  }

  private async request(role: ModelRole) {
    const url = (await this.manifest)[role];
    const { signal } = this.abort;
    if (!url || signal.aborted) return;
    if (!this.requests.has(url)) {
      this.requests.set(url, loadGLB(url, signal).catch(() => undefined));
    }
    const asset = await this.requests.get(url);
    if (asset && !signal.aborted) this.loaded.set(role, asset);
  }

  dispose() {
    this.abort.abort();
    for (const request of this.requests.values()) void request.then(asset => {
      if (asset) disposeGLTF(asset);
    });
    this.requests.clear();
    this.loaded.clear();
  }
}

function animationName(g: AetherfallGame, enemy?: Enemy): ModelAnimationName {
  if (enemy) {
    if (enemy.dead) return 'Death';
    if (enemy.flash > 0) return 'Hit';
    const kind = enemy.action?.kind;
    if (kind === 'lunge') return 'Dash';
    if (kind === 'slam' || kind === 'quake') return 'Heavy';
    if (kind === 'fan' || kind === 'prism') return 'Attack2';
    if (kind === 'meteor') return 'Attack3';
    if (kind === 'weave') return 'Attack1';
    if (kind === 'sniper') return 'Attack3';
    if (kind === 'crawlerPulse') return 'Heavy';
    if (kind === 'windBlade') return 'Attack2';
    if (kind) return 'Attack1';
    return enemy.alert && !enemy.stun && !enemy.transition ? 'Run' : 'Idle';
  }
  if (g.failed || g.health <= 0) return 'Death';
  if (g.hurtFlash > 0) return 'Hit';
  if (g.dashTimer > 0) return 'Dash';
  if (g.attackTime > 0) return g.heavyAttack ? 'Heavy' : g.chain === 3 ? 'Attack3' : g.chain === 2 ? 'Attack2' : 'Attack1';
  if (g.gliding) return 'Glide';
  if (!g.ground) return 'Jump';
  return Math.hypot(g.velocity.x, g.velocity.z) > 1.1 ? 'Run' : 'Idle';
}

export function gltfController(scene: T.Object3D, gltf: GLTF, role: ModelRole, clone = false): ModelController {
  const model = clone ? cloneSkeleton(gltf.scene) : gltf.scene;
  const materials = new Map<T.Material, T.Material>();
  const reflective: T.MeshStandardMaterial[] = [];
  const skeletons = new Set<T.Skeleton>();
  const prepare = (source: T.Material) => {
    if (materials.has(source)) return materials.get(source)!;
    const material = clone ? source.clone() : source;
    materials.set(source, material);
    if (material instanceof T.MeshStandardMaterial) {
      material.envMapIntensity = Math.max(material.envMapIntensity, 1.15);
      if (!material.envMap) reflective.push(material);
    }
    return material;
  };
  model.traverse(o => {
    if (!(o instanceof T.Mesh)) return;
    o.castShadow = o.receiveShadow = true;
    o.material = Array.isArray(o.material) ? o.material.map(prepare) : prepare(o.material);
    if (o instanceof T.SkinnedMesh) skeletons.add(o.skeleton);
  });
  const root = group(scene);
  root.name = 'gltf-' + role;
  root.rotation.order = 'YXZ';
  root.add(model);
  const flash = hitFlash(model);
  const mixer = new T.AnimationMixer(model);
  const actions = new Map<string, T.AnimationAction>();
  for (const clip of gltf.animations) {
    if (clip.duration <= 0 || !clip.tracks.length) continue;
    const action = mixer.clipAction(clip);
    if (!['Idle', 'Run', 'Glide'].includes(clip.name)) {
      action.setLoop(T.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions.set(clip.name, action);
  }
  let current: T.AnimationAction | undefined;
  let previousEnemy: Enemy | undefined;
  let lastDeath: AetherfallGame['lastDeath'];
  let dyingFor = 0;
  const update = ((g: AetherfallGame, target?: Enemy | number, dt = 0) => {
    const enemy = typeof target === 'object' ? target : undefined;
    if (enemy !== previousEnemy) {
      mixer.stopAllAction();
      current = undefined;
      previousEnemy = enemy;
      dyingFor = 0;
    }
    if (!enemy && lastDeath !== g.lastDeath) {
      lastDeath = g.lastDeath;
      if (actions.has('Death')) update.dying = true;
    }
    const name = !enemy && update.dying ? 'Death' : animationName(g, enemy);
    const death = name === 'Death';
    const next = actions.get(name) ?? (name.startsWith('Attack') ? actions.get('Attack1') : undefined) ?? actions.get('Idle');
    root.visible = !(enemy && g.dormant(enemy)) && !(death && (!actions.has('Death') || dyingFor >= 1));
    if (!root.visible) {
      update.dying = false;
      return;
    }
    const pose = enemy ?? (death && lastDeath ? lastDeath : g.player);
    const facing = enemy?.facing ?? (death ? lastDeath?.facing : undefined) ?? g.facing;
    place(root, pose, !death && typeof target === 'number' ? target : 0);
    root.rotation.set(0, -facing, 0);
    const remaining = death ? 0 : enemy?.flash ?? g.hurtFlash, duration = enemy ? .13 : .3;
    recoil(root, facing, enemy?.knockback ?? g.knockback, remaining, duration);
    flash(remaining, duration);
    // In r170, scene.environment alone overrides per-material intensity.
    const environment = scene instanceof T.Scene ? scene.environment : null;
    for (const material of reflective) {
      if (material.envMap === environment) continue;
      material.envMap = environment;
      material.needsUpdate = true;
    }
    if (current !== next) {
      const fade = name === 'Hit' || name === 'Dash' ? .035 : .075;
      current?.fadeOut(fade);
      if (next) {
        next.reset();
        if (current) next.fadeIn(fade);
        const span = death ? Math.min(1.1, next.getClip().duration)
          : name === 'Hit' ? duration : enemy?.action?.duration
          ?? (name === 'Dash' ? .16 : name === 'Heavy' || name.startsWith('Attack') ? g.attackDuration : 0);
        if (span && next.loop === T.LoopOnce) next.setDuration(span);
        next.play();
      }
      current = next;
    }
    const delta = Math.max(0, dt);
    mixer.update(delta);
    dyingFor = death ? dyingFor + delta * next!.timeScale / next!.getClip().duration : 0;
    update.dying = death && dyingFor < 1;
  }) as ModelController;
  const grip = model.getObjectByName('WeaponGrip'), tip = model.getObjectByName('WeaponTip');
  if (grip && tip) update.weapon = { grip, tip };
  update.root = root;
  update.mixer = mixer;
  update.dispose = () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    root.removeFromParent();
    reflective.forEach(material => material.envMap = null);
    if (clone) {
      skeletons.forEach(s => s.dispose());
      materials.forEach(m => m.dispose());
    } else disposeGLTF(gltf);
  };
  return update;
}

function controller(update: (game: AetherfallGame, target?: Enemy | number, dt?: number, replacement?: ModelController) => void, root: T.Object3D): ModelController {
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

// This lives on the presentation root, outside the replaceable armour, so
// the same star crown follows procedural and optional skinned heroes.
export function masterAura(root:T.Object3D) {
  const aura=group(root);
  aura.name='master-aura';
  aura.visible=false;
  const gold=radiance(0xffc252,2.3), star=radiance(0xfff6dc,3.3);
  const crown=group(aura,0,2.17,0);
  flat(crown,'ring',gold,0,0,0,.36);
  for(let i=0;i<8;i++){
    const a=Math.PI*i/4;
    part(crown,'jewel',i%2?gold:star,.358*Math.cos(a),.035,.358*Math.sin(a),.027,i%2?.051:.099,.027);
  }
  fuse(crown);
  const orbit=group(aura,0,.62,0);
  for(let i=0;i<3;i++){
    const arc=group(orbit);
    arc.rotation.y=i*2*Math.PI/3;
    part(arc,tube([[0,.4,.75],[.39,.1,.64],[.69,-.16,.28],[.7,-.33,-.13]],.012),gold);
    part(arc,'jewel',star,0,.4,.75,.043,.11,.043);
  }
  fuse(orbit);
  return (g:AetherfallGame,dying=false)=>{
    aura.visible=g.hasMasterTitle && !dying;
    if(!aura.visible)return;
    crown.position.y=2.17+Math.sin(g.elapsed*2.1)*.041;
    crown.rotation.y=g.elapsed*.46;
    orbit.rotation.y=-g.elapsed*1.46;
  };
}

export function warden(scene:T.Object3D){
  const root=group(scene),body=group(root,0,1,0);
  root.name='warden';
  const showAura=masterAura(root);
  body.name='warden-armor';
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
  const head=group(body,0,.792,-.018);
  head.name='helm';
  head.scale.set(.81,.78,.81);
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
    hip.name='hip';
    knee.name='knee';
    shoulder.name='pauldron';
    elbow.name='gauntlet';
    return {s,hip,knee,shoulder,elbow};
  });

  const sword=group(limbs[1].elbow,0,-.324,0);
  part(sword,'pillar',leather,0,0,0,.039,.429,.038);
  for(let i=0;i<7;i++)part(sword,'pillar',gold,0,-.14+i*.055,0,.041,.013,.041);
  part(sword,'jewel',gold,0,.215,0,.067,.095,.067);
  const guard=relief([[-.246,-.102],[-.161,-.169],[0,-.141],[.161,-.169],[.246,-.102],[.189,-.231],[.056,-.215],[0,-.286],[-.056,-.215],[-.189,-.231]],.056);
  part(sword,guard,gold);
  part(sword,'jewel',cyan,0,-.187,.034,.044,.083,.047);
  fuse(sword);
  const energy = radiance(0x67f7ff, 3.4);
  const blade = group(sword, 0, -.232, 0);
  blade.name = 'light-blade';
  part(blade, relief([[-.059,0],[.059,0],[.067,-.207],[.044,-.908],[0,-1.148],[-.044,-.908],[-.067,-.207]],.02,.009), energy);
  for (const side of [-1, 1]) {
    part(blade, tube([[side*.053,-.02,.026],[side*.046,-.438,.025],[side*.03,-.898,.024],[0,-1.138,.01]],.009), white);
    part(blade,'jewel',steel,side*.055,-.099,.007,.033,.171,.036);
  }
  part(blade,'jewel',white,0,-.502,.023,.017,.46,.012);
  fuse(blade);
  const fins = [-1,1].map(side => {
    const fin = part(blade,relief([[0,0],[side*.092,-.15],[side*.042,-.51],[0,-.69]],.016,.004),energy,side*.04,-.12,0);
    fin.name='blade-fin';
    return fin;
  });
  const tip = group(blade,0,-1.148,0);
  tip.name='WeaponTip';
  sword.name='WeaponGrip';
  const sockets = { grip: sword, tip };
  const trail = weaponTrail(scene);
  const aim = new T.Vector3(), resting = new T.Vector3(), wrist = new T.Vector3();
  const down = new T.Vector3(0,-1,0), orientation = new T.Quaternion(), actor = new T.Quaternion();
  const flash = hitFlash(suit);
  const shield=part(root,'orb',bright(0x73eeff,.16),0,1,0,.86,1.14,.86);
  const arc=new T.RingGeometry(.67,1,60,2,-1.5,Math.PI*1.23);
  const uv=arc.getAttribute('uv');
  for(let i=0;i<uv.count;i++)uv.setXY(i,(i%61)/60,Math.floor(i/61)/2);
  const slash=flat(root,arc,trailMaterial(),0,1,0,2.65);
  const feather = radiance(0x45dcff, 2.7, .52), spine = radiance(0xcfffff, 3.6, .87);
  const wings=[-1,1].map(s=>{
    const wing=group(body,.23*s,.44,.14);
    wing.name='ether-wing';
    for(let j=0;j<6;j++){
      const x=s*(2.21-j*.216), y=.39-.081*j, z=.36+j*.23;
      const vane = part(wing,plume([[0,0,0],[s*.68,.18,.18*j],[x,y,z]],.15,.055,[0,0,1]),feather);
      vane.name='ether-feather';
      part(wing,tube([[0,0,0],[s*.68,.2,.18*j],[x,y,z]],j===0?.022:.01),spine);
    }
    return wing;
  });
  let spread=0;
  const update = (g:AetherfallGame,target?:Enemy|number,dt=0,replacement?:ModelController)=>{
    const support = typeof target === 'number' ? target : 0;
    place(root,g.player,support);root.rotation.y=-g.facing;
    body.visible = !replacement;
    showAura(g,replacement?.dying);
    shield.visible=(g.invulnerable>0||g.shield)&&!replacement?.dying;
    shield.material.color.setHex(g.shield?0xffcb44:0x73eeff);
    const attack=g.attackTime/(g.attackDuration||1), progress=1-attack;
    const swing=Math.sin(progress*Math.PI), side=g.chain===2?-1:1;
    const style=bladeStyle(g);
    slash.visible=attack>0 && !!replacement && !replacement.weapon && !replacement.dying;
    slash.rotation.z=side*(attack-.5)*2.6;
    slash.scale.setScalar(g.heavyAttack?3.7:2.65);
    slash.material.uniforms.progress.value=attack;
    if(replacement){
      trail(g,replacement.dying?undefined:replacement.weapon);
      return;
    }
    const speed=Math.min(1,Math.hypot(g.velocity.x,g.velocity.z)/6.8),t=g.elapsed;
    const wave=Math.sin(t*13);
    const charge=g.charge/.9, heavy=g.heavyAttack;
    const cut=T.MathUtils.smoothstep(progress,.04,.72);
    const windup=heavy?(1-cut)*g.attackPower:charge;
    const strength=attack?swing:0;
    const leaning=heavy?.46:side*(cut-.31)*1.84;
    body.position.y=1+(g.ground?Math.abs(wave)*speed*.039:0)+Math.sin(t*3)*.009;
    body.rotation.x=g.dashTimer?-.65:g.gliding?-.55:-.169*speed;
    body.rotation.y=leaning*strength+.095*(1-speed)-windup*.32;
    body.rotation.z=0;
    recoil(body,g.facing,g.knockback,g.hurtFlash,.3);
    flash(g.hurtFlash,.3);
    head.rotation.y=-body.rotation.y*.54;
    head.rotation.x=Math.sin(t*2.6)*.025;
    for(const l of limbs){
      const step=l.s*wave*speed;
      l.hip.rotation.x=g.ground?step*.68+.08:l.s===1?.67:-.18;
      l.hip.rotation.z=l.s*.082;
      l.knee.rotation.x=g.ground?-.12-Math.max(0,step)*.76:-.67;
      l.shoulder.rotation.x=-step*.57*(1-strength)-.13+(l.s===1?windup*2.14+strength*1.51:-strength*.52);
      l.shoulder.rotation.z=l.s*(g.gliding&&!attack?1.46:.19+(l.s===1?strength*.34:strength*.48));
      l.elbow.rotation.x=.31+speed*.35+windup*.48;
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
    blade.scale.set(style.breadth,style.length,1);
    energy.color.setHex(style.color).multiplyScalar(3.4+windup*2);
    white.color.setHex(0xc9ffff).multiplyScalar(4.5+windup*4);
    fins.forEach((fin,i)=>{
      fin.visible=!!windup || !!attack && (g.chain!==1 && (g.chain!==2 || i===0));
      fin.rotation.z=(i?1:-1)*(.12+windup*.21);
    });
    // Aim in actor space so the arc is independent of gait and arm roll.
    // The resting tip points behind the right boot, clear of the floor.
    resting.set(.65,-.32,.72).normalize();
    const arc=side*(1.42-2.94*cut);
    aim.set(Math.sin(arc),side*(.32-.49*cut),-Math.cos(arc));
    if(heavy || charge)aim.set(.18,.96-1.23*cut,-.26-.73*cut);
    if(charge)aim.set(.35,.92,.22);
    aim.normalize().lerp(resting,1-Math.min(1,windup+strength*1.55)).normalize();
    sword.getWorldPosition(wrist);
    if(g.ground){
      const minY=T.MathUtils.clamp((root.position.y+.07-wrist.y)/(.232+1.148*style.length),-1,0);
      if(aim.y<minY){
        aim.y=0;
        aim.setLength(Math.sqrt(1-minY*minY));
        aim.y=minY;
      }
    }
    actor.setFromUnitVectors(down,aim);
    root.getWorldQuaternion(orientation);
    actor.premultiply(orientation);
    sword.parent!.getWorldQuaternion(orientation);
    sword.quaternion.copy(orientation.invert().multiply(actor));
    trail(g,sockets);
    cape(t,speed);scarf(t,speed);
    spread=T.MathUtils.damp(spread,g.gliding?1:0,17,dt);
    wings.forEach((w,i)=>{
      w.visible=spread>.025;
      w.scale.set(spread,spread,Math.sqrt(spread));
      w.rotation.z=(i?1:-1)*((1-spread)*.94+.067*Math.sin(t*4.3));
    });
  };
  const rig = controller(update, root);
  rig.weapon = sockets;
  return rig;
}

function constructGeneric(scene:T.Object3D,e:Enemy){
  const root=group(scene),body=group(root,0,1,0),shell=group(body);
  const heavy=e.kind==='warden',ranged=e.kind==='sentinel'||e.kind==='sniper', support=e.kind==='weaver', aerial=e.kind==='tempest';
  const hue=e.guardian?0xffdb4a:support?0x61efff:aerial?0x9b8cff:e.kind==='crawler'?0xffa43b:heavy?0xffb430:ranged?0xff308e:0xff482f;
  const armor=surface('metal',0x493358),edge=surface('gold',heavy?0xffde99:0xe2b4cd);
  const core=radiance(hue,4),iris=radiance(0xffefbf,4);
  const mineral=gem(hue,1.25);
  const size=e.guardian?1.48:heavy?1.23:support?1.05:aerial?1.02:e.kind==='crawler'?.72:ranged?.92:.81;
  body.scale.setScalar(size);
  body.name='construct-'+e.kind;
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
  for(let j=0;j<4;j++){
    const a=j*Math.PI/2;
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
      part(shell,plume([[s*.217,.46,-.132],[s*.427,.77,-.133],[s*.495,.99,.064]],.147,.12),edge);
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
    if(heavy) {
      part(arm,plate,edge,-s*.079,-.238,-.38,1.27,1.56,1);
      part(arm,plate,armor,-s*.079,-.238,-.438,1.05,1.34,1);
      part(arm,'jewel',mineral,-s*.079,-.222,-.546,.17,.333,.077);
    } else if(ranged) {
      for(let j=0;j<3;j++)part(arm,'jewel',mineral,s*(.276+.093*j),.44-j*.22,.085,.106,.627-j*.066,.154).rotation.z=-s*(.46+j*.31);
    }
    fuse(arm);
    return arm;
  });
  if(e.guardian){
    for(const side of [-1,1]) {
      part(shell,'bevel',edge,side*.66,.49,0,.75,.39,.77).rotation.z=side*.32;
      part(shell,'jewel',core,side*.65,.7,0,.12,.53,.16);
    }
  }
  fuse(shell);
  return enemyPresentation(scene,root,body,e.kind,size,core,armor,hue,(g,foe,t)=>{
    rotor.rotation.z=g.elapsed*(foe.action?5:1.43);
    fins.rotation.y=g.elapsed*.78;
    fins.position.y=.081*Math.sin(t*1.51)+(aerial?.22:0);
    fins.scale.setScalar((foe.action?.kind==='slam'?1.39:1)+foe.flash*1.76);
    mineral.emissiveIntensity=1.27+.42*Math.sin(t)+foe.flash*15;
    arms.forEach((arm, i) => {
      arm.rotation.x = foe.action ? 1.7 : .4 * Math.sin(t + i * 3);
      arm.rotation.z = (i ? 1 : -1) * (.23 + (foe.phase - 1) * .21);
    });
  });
}

// Both tracks use the same world-space warnings, shield, contact and lock ring.
// Only the articulated body is replaced when a model becomes available.
function enemyPresentation(
  scene: T.Object3D, root: T.Group, body: T.Group,
  kind: Enemy['kind'] | NonNullable<Enemy['bossType']>, size: number,
  core: T.MeshBasicMaterial, armor: T.MeshStandardMaterial, hue: number,
  animate: (g: AetherfallGame, foe: Enemy, t: number, progress: number) => void,
): ModelController {
  const phantom = kind === 'phantom', giant = kind === 'colossus';
  const protection = part(root,'orb',bright(0x81caff,.15),0,size,0,1.13*size);
  const contact = flat(root, 'slab', softSpot(0x10071f, .74), 0, .038, 0, 2 * size);
  const aim = flat(root, 'ring', bright(0xffdb78), 0, .052, 0, size * .94);
  aim.name = 'target-ring';
  const warn = group(scene);
  flat(warn, 'ring', radiance(0xff2517, 3.6), 0, .055, 0, 1);
  const tele = flat(warn, 'disc', bright(0xff492d, .36), 0, .06, 0, 1);
  const line = part(scene, 'box', radiance(0xff2916, 4, .72), 0, 0, 0, .22, .05, 1);
  const fan = Array.from({ length: phantom || giant || kind === 'ash' ? 6 : 0 }, () => part(scene, 'box', line.material, 0, 0, 0, .075, .045, 1));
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
  const aura = kind === 'weaver' ? flat(root, 'ring', radiance(0x68eaff, 2.8, .52), 0, .08, 0, size * 1.25) : undefined;
  const laser = kind === 'sniper' ? part(root, 'box', radiance(0xff3b4d, 4.2, .85), 0, .72, -1, .045, .045, 1) : undefined;
  const pulse = kind === 'crawler' ? flat(root, 'ring', radiance(0xff9d42, 2.6, .58), 0, .07, 0, 1) : undefined;
  const air = kind === 'tempest' ? flat(root, 'ring', radiance(0x91ddff, 2.2, .52), 0, .02, 0, size * 1.15) : undefined;
  return controller((g, target, _dt, replacement) => {
    const foe = typeof target === 'object' ? target : undefined;
    for (const object of paths) object.visible = false;
    for (const object of mirrorFX) object.visible = false;
    if (quake) quake.visible = false;
    for (const ray of fan) ray.visible = false;
    if (aura) aura.visible = false;
    if (laser) laser.visible = false;
    if (pulse) pulse.visible = false;
    if (air) air.visible = false;
    root.visible = !!foe && !foe.dead && !g.dormant(foe);
    warn.visible = line.visible = false;
    if (!foe || !root.visible) return;
    const t = g.hostileTime * 3 + foe.id;
    place(root, foe);
    root.rotation.y = -foe.facing;
    contact.visible = g.world.floors.some(f => contains(f, foe) && Math.abs(foe.y - f.y) < .12);
    protection.visible = g.protectedByOre(foe);
    if (aura) {
      aura.visible = !!foe.shielded || foe.action?.kind === 'weave';
      aura.scale.setScalar(1 + .08 * Math.sin(t * 2));
    }
    if (air) {
      air.visible = foe.kind === 'tempest';
      air.rotation.y = t;
    }
    body.visible = !replacement;
    const progress = foe.action ? 1 - foe.action.time / foe.action.duration : 0;
    if (pulse && foe.action?.kind === 'crawlerPulse') {
      pulse.visible = true;
      pulse.scale.setScalar(.4 + .6 * progress);
    }
    if (!replacement) {
      body.position.y = size * (1.01 + Math.sin(t) * (giant ? .024 : .064)) + (phantom ? .25 : giant ? .2 : 0);
      body.rotation.set(0, 0, foe.stun ? .7 : Math.sin(t) * (giant ? .012 : .035));
      recoil(body, foe.facing, foe.knockback, foe.flash, .13);
      const impact = Math.min(1, foe.flash / .13) ** 2;
      armor.emissive.setHex(foe.transition || foe.burn ? 0xff3504 : 0xffd3b4)
        .multiplyScalar(impact * 3 + (foe.transition ? 1.28 : foe.burn ? .86 + .38 * Math.sin(6*t) : 0));
      armor.roughness = 1 - impact * .51;
      core.color.setHex(foe.action ? 0xff2717 : hue).multiplyScalar(3.44 + impact * 2 + Math.sin(t) * .58);
      animate(g, foe, t, progress);
    }
    aim.visible = g.target === foe;
    if (!foe.action) return;
    const { at, radius, kind: pattern } = foe.action;
    warn.visible = true;
    place(warn, at);
    warn.scale.set(radius, 1, radius);
    tele.scale.setScalar(progress);
    if (pattern === 'quake' && quake) {
      place(quake, at);
      quake.visible = true;
      quake.scale.setScalar(.14 + .86 * progress);
    }
    if (pattern === 'prism') {
      mirrors(foe, at).forEach((position, i) => {
        const path = paths[i];
        const prism = mirrorFX[i];
        if (!path || !prism) return;
        path.visible = i < foe.phase + 1;
        place(path, at);
        path.rotation.y = Math.atan2(position.x - at.x, position.z - at.z);
        path.scale.x = .85 + 1.6 * progress;
        prism.visible = true;
        place(prism, position);
        prism.rotation.y = g.elapsed * 3;
      });
    }
    if (pattern === 'bolt' || pattern === 'fan' || pattern === 'lunge') {
      line.visible = true;
      line.position.set((foe.x + at.x) / 2, (foe.y + at.y) / 2 + .19, (foe.z + at.z) / 2);
      const yaw = Math.atan2(at.x - foe.x, foe.z - at.z);
      line.rotation.y = -yaw;
      line.scale.z = Math.hypot(foe.x - at.x, foe.z - at.z);
      if (pattern === 'fan') {
        const length = Math.max(5, line.scale.z);
        const count = foe.phase === 2 ? 4 : 6;
        for (let i = 0; i < count; i++) {
          const ray = fan[i];
          const angle = yaw + (i % 2 ? 1 : -1) * (1 + Math.floor(i / 2)) * .24;
          ray.visible = true;
          ray.rotation.y = -angle;
          ray.position.set(foe.x + Math.sin(angle) * length / 2, foe.y + .19, foe.z - Math.cos(angle) * length / 2);
          ray.scale.z = length;
        }
      }
    }
    if (pattern === 'sniper' && laser) {
      laser.visible = true;
      laser.scale.z = Math.max(.5, foe.action.radius) * (.25 + .75 * progress);
      laser.position.set(0, .72, -laser.scale.z / 2);
    }
    if (pattern === 'weave' && aura) aura.visible = true;
  }, root);
}

/** A suspended heart, six independently floating pauldrons and paired fire blades. */
export function ash(scene: T.Object3D, _e: Enemy): ModelController {
  const root = group(scene), body = group(root);
  body.name = 'construct-ash';
  body.scale.set(1.16, 1.22, 1.12);
  const obsidian = surface('metal', 0x21151d), edge = surface('gold', 0xffb344);
  const armor = surface('metal', 0x503246), lava = surface('lava', 0x792517, 0xff4b13, 2.7);
  const core = radiance(0xff5b13, 4.4);
  const heart = group(body, 0, .16, -.12);
  part(heart, new T.IcosahedronGeometry(.5, 2), lava).name = 'ash-lava-core';
  part(heart, 'orb', radiance(0xff5b13, 2.2, .19), 0, 0, 0, .57);
  const cage = group(body, 0, .16, -.08);
  for (let i = 0; i < 10; i++) {
    const segment = group(cage);
    segment.rotation.y = i * Math.PI / 5;
    part(segment, 'jewel', i % 2 ? obsidian : armor, 0, -.48, .55, .16, .38, .13).rotation.x = .57;
    part(segment, 'jewel', core, 0, -.45, .66, .04, .24, .055).rotation.x = .57;
  }
  fuse(cage);
  const crown = group(body, 0, .99, .02);
  part(crown, 'jewel', obsidian, 0, 0, 0, .34, .51, .29);
  part(crown, 'jewel', core, 0, -.03, -.275, .055, .21, .052);
  const plateShape = relief([[-.35,-.09],[-.25,.14],[.24,.18],[.4,-.04],[.13,-.16]], .49, .027);
  const blade = relief([[-.14,-.31],[.14,-.31],[.19,-.61],[.13,-1.44],[0,-1.78],[-.13,-1.44],[-.19,-.61]], .105, .02);
  const sides = [-1,1].map(side => {
    part(crown, plume([[side*.15,0,.02],[side*.4,.23,.06],[side*.52,.62,.16]],.115,.09),edge);
    const plates = Array.from({length:3},(_,i)=>{
      const pivot = group(body,side*(.88+.15*i),0,.06);
      pivot.name = 'obsidian-pauldron';
      pivot.rotation.z = side * (.26 + i*.11);
      part(pivot,plateShape,obsidian,0,0,0,side*(1-i*.08),.82,1-i*.06);
      part(pivot,'jewel',core,0,-.06,-.26,.22,.038,.034).rotation.z=side*.17;
      return pivot;
    });
    const sword = group(body, side * 1.12, .24, -.34);
    sword.name = 'fire-greatsword';
    part(sword,'pillar',edge,0,-.04,0,.07,.74,.07);
    part(sword,'jewel',armor,0,.03,0,.21,.25,.21);
    part(sword,blade,obsidian);
    part(sword,'jewel',lava,0,-.96,-.075,.105,.65,.04);
    for (const s of [-1,1]) {
      part(sword,plume([[0,-.33,0],[s*.28,-.29,0],[s*.39,-.11,0]],.069,.067,[0,0,1]),edge);
      part(sword,tube([[s*.14,-.38,-.064],[s*.16,-.65,-.064],[s*.11,-1.4,-.064],[0,-1.76,-.05]],.014),core);
    }
    fuse(sword);
    const ring = part(sword,new T.TorusGeometry(.34,.046,10,40),core,0,-.52,0);
    ring.name = 'fire-ring';
    part(sword,new T.TorusGeometry(.257,.024,8,32),edge,0,-.88,0).rotation.x = Math.PI*.42;
    return {side, plates, sword, ring};
  });
  fuse(crown);
  return enemyPresentation(scene,root,body,'ash',1.85,core,armor,0xff590d,(_g,foe,t,progress)=>{
    heart.position.y = .22 + Math.sin(1.6*t)*.098;
    heart.rotation.set(t*.23,t*.35,0);
    cage.rotation.y = -t*.27;
    lava.emissiveIntensity = 2.8 + .51*Math.cos(t*2.6) + progress*2;
    for(const {side,plates,sword,ring} of sides) {
      plates.forEach((p,i)=>{
        p.position.y = .55+i*.35+.082*Math.sin(t*1.18+i*1.4+side);
        p.rotation.y = side*(.2+.17*Math.sin(t+i));
      });
      const raise = Math.sin(Math.PI*progress);
      sword.rotation.set(.55+raise*1.73+.09*Math.sin(t+side),-side*raise*.68,side*(.41+.12*Math.cos(t)+.27*raise));
      ring.rotation.x = 1.1 + .37*Math.sin(2*t+side);
      ring.rotation.y = .39*Math.cos(2*t+side);
    }
    crown.rotation.y = .21*Math.sin(t*.68);
    crown.position.y = 1.05 + .04*Math.sin(t+1) + .14*foe.transition;
  });
}

/** Faceted, probe-refracting cloak, surrounded by four articulated astrolabes. */
export function phantom(scene: T.Object3D, _e: Enemy): ModelController {
  const root = group(scene), body = group(root);
  body.name = 'construct-phantom';
  body.scale.set(.88, 1.24, .89);
  const cloak = surface('crystal', 0x5364d4, 0x6c7dff, 1.3), armor = surface('metal', 0x384ca7);
  cloak.transparent = true;
  cloak.opacity = .56;
  cloak.depthWrite = false;
  cloak.side = T.DoubleSide;
  const core = radiance(0x8d8bff, 4), ice = gem(0x53ebff,2.2), violet = gem(0x935aff,2.45);
  const mask = group(body);
  part(mask,'jewel',armor,0,.68,0,.34,.5,.29);
  part(mask,'jewel',ice,0,.62,-.29,.09,.23,.06);
  part(mask,'jewel',violet,0,.14,0,.22,.42,.21);
  for(const side of [-1,1]){
    part(mask,plume([[0,.48,0],[side*.4,.62,.09],[side*.69,1.25,.19]],.16,.077),armor);
    part(mask,tube([[0,.43,-.22],[side*.27,.64,-.21],[side*.31,.91,-.08]],.022),core);
    for(let j=0;j<3;j++)part(mask,'jewel',j===1?ice:violet,side*(.29+j*.135),.37-j*.08,.04,.077,.34,.07).rotation.z=-side*(.81+j*.19);
  }
  fuse(mask);
  const panels = Array.from({length:11},(_,i)=>{
    const angle = (i-5)*.484;
    const panel = group(body,0,.44,0);
    panel.rotation.y = angle;
    const hem = 1.48 + .21*Math.cos(2*angle) + (i%2)*.12;
    const facet = part(panel,relief([[-.13,0],[.13,0],[.264,-hem*.79],[0,-hem],[-.264,-hem*.79]],.063,.014),cloak,0,0,.32);
    facet.name='prism-cloak';
    part(panel,tube([[0,-hem, .28],[.264,-hem*.79,.28],[.13,0,.28]],.011),core);
    return panel;
  });
  const constellation=group(body,0,.21,0);
  const mirrors = Array.from({length:4},(_,i)=>{
    const a = i*Math.PI/2;
    const mirror=group(constellation, Math.cos(a)*1.68,0,Math.sin(a)*1.68);
    mirror.name='astral-mirror-'+i;
    mirror.rotation.y=-a;
    part(mirror,'jewel',i%2?violet:ice,0,0,0,.22,.54,.093);
    part(mirror,'ring',core,0,0,0,.39);
    part(mirror,'ring',armor,0,0,0,.48);
    for(let j=0;j<8;j++){
      const angle=j*Math.PI/4;
      part(mirror,'jewel',core,Math.sin(angle)*.48,Math.cos(angle)*.48,0,.028,j%2?.054:.12,.028).rotation.z=-angle;
    }
    fuse(mirror);
    const meridian=part(mirror,'ring',ice,0,0,0,.42);
    return {mirror,meridian};
  });
  return enemyPresentation(scene,root,body,'phantom',1.85,core,armor,0x797aff,(g,_foe,t,progress)=>{
    panels.forEach((panel,i)=>panel.rotation.x=-.44-.055*Math.sin(t+i)-.19*progress);
    constellation.rotation.y=g.hostileTime*.93;
    constellation.scale.setScalar(1+.2*Math.sin(progress*Math.PI));
    mirrors.forEach(({mirror,meridian},i)=>{
      mirror.position.y=.32*Math.sin(t+i*Math.PI/2);
      meridian.rotation.y=t*(i%2?1:-1);
      mirror.rotation.z=.26*Math.cos(t*.72+i);
    });
  });
}

/** Stone gargoyle with a hunched spine, folded wings and two pendulum flails. */
export function colossus(scene: T.Object3D, _e: Enemy): ModelController {
  const root=group(scene),body=group(root);
  body.name='construct-colossus';
  body.scale.set(1.33,1.03,1.1);
  const stone=surface('rock',0x675057),armor=surface('metal',0x57271b);
  const edge=surface('gold',0xffb344),lava=surface('lava',0x7c2118,0xff4b13,2.4);
  const core=radiance(0xff6a1e,4.3);
  const torso=group(body);
  part(torso,lathe([[.21,-.91],[.52,-.72],[.63,-.36],[.92,.38],[.74,.81],[.34,.98]],9),stone,0,0,0,1,1,.8);
  part(torso,'bevel',armor,0,.18,-.47,1.08,.91,.45);
  part(torso,'orb',lava,0,.12,-.67,.34,.38,.16).name='colossus-lava-core';
  part(torso,'jewel',core,0,.12,-.83,.1,.23,.049);
  const head=group(body,0,.83,-.53);
  part(head,'bevel',stone,0,0,0,.68,.59,.58);
  part(head,'bevel',armor,0,-.22,-.29,.49,.23,.34);
  const wing=relief([[0,0],[.76,.97],[1.16,1.09],[.97,.68],[1.23,-.08],[.72,.31],[.59,-.29],[.39,.03],[0,-.58]],.126,.026);
  const arms=[-1,1].map(side=>{
    part(head,plume([[side*.19,.14,0],[side*.47,.32,0],[side*.38,.7,.21]],.154,.13),stone);
    part(head,'jewel',core,side*.147,.005,-.304,.111,.04,.044).rotation.z=side*.35;
    part(head,'cone',edge,side*.14,-.28,-.44,.057,.24,.052).rotation.x=Math.PI;
    const folded=part(torso,wing,stone,side*.52,.56,.32,side,1,1);
    folded.rotation.y=-side*.58;
    part(torso,'bevel',stone,side*.43,-.93,.02,.55,.93,.66).rotation.z=side*.17;
    part(torso,'bevel',armor,side*.52,-1.35,-.23,.6,.43,.74);
    for(let i=-1;i<=1;i++)part(torso,'jewel',stone,side*.52+i*.175,-1.57,-.54,.103,.24,.14).rotation.x=.68;
    const arm=group(body,side*.97,.5,0);
    arm.name='flail-arm';
    part(arm,'bevel',stone,0,-.36,0,.49,1.31,.61);
    part(arm,'bevel',armor,0,-.72,-.09,.64,.62,.77);
    for(let i=0;i<3;i++){
      part(arm,'bevel',i===1?armor:stone,side*i*.082,i*.163,0,.95-i*.16,.32,.95-i*.087).rotation.z=side*.32;
      part(arm,'jewel',core,side*i*.085,i*.163,-.486+i*.045,.22,.04,.05).rotation.z=side*.32;
    }
    fuse(arm);
    const chain=group(arm,0,-.96,-.21);
    const linkShape=new T.TorusGeometry(.089,.027,6,14);
    for(let j=0;j<5;j++){
      const link=part(chain,linkShape,edge,0,-.135*j,0,.94,1.29,1);
      link.name='chain-link';
      link.rotation.y=Math.PI/4+j*Math.PI/2;
    }
    const hammer=group(chain,0,-.84,0);
    hammer.name='chain-maul';
    part(hammer,new T.DodecahedronGeometry(.39),stone);
    for(const x of [-.16,.16])part(hammer,'pillar',armor,x,0,0,.364,.102,.364).rotation.z=Math.PI/2;
    part(hammer,'jewel',lava,0,0,-.355,.14,.21,.06);
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      part(hammer,'cone',edge,0,.39*Math.cos(a),.39*Math.sin(a),.075,.23,.075).rotation.x=a;
    }
    fuse(hammer);
    return {side,arm,chain,hammer};
  });
  fuse(head);
  fuse(torso);
  const pillar=group(body,0,.64,.45);
  pillar.name='rune-pillar';
  part(pillar,'bevel',stone,0,.67,0,.53,1.93,.51);
  for(const y of [.08,1.47])part(pillar,'bevel',edge,0,y,0,.64,.13,.62);
  for(let i=0;i<5;i++){
    const rune=part(pillar,tube([[-.107,.09,0],[0,-.037,0],[.107,.09,0]],.024,6),core,0,.23+i*.25,-.27);
    rune.name='rune';
    rune.rotation.z=i%2?Math.PI:0;
  }
  return enemyPresentation(scene,root,body,'colossus',1.85,core,armor,0xff5914,(_g,_foe,t,progress)=>{
    const raise=Math.sin(Math.PI*progress);
    head.rotation.x=-.16+.13*Math.sin(t*.61)+raise*.31;
    for(const {side,arm,chain,hammer} of arms) {
      arm.rotation.x=.43+.1*Math.sin(t+side)+raise*1.92;
      arm.rotation.z=side*(.25+.21*raise);
      chain.rotation.x=-arm.rotation.x*.76+.19*Math.cos(t+side)+raise*1.44;
      hammer.rotation.y=side*.45*Math.sin(t*1.13);
    }
  });
}

function practiceDummy(scene:T.Object3D) {
  const root=group(scene), body=group(root), spar=group(body,0,1.38,0);
  body.name='training-dummy';
  const iron=surface('metal',0x344359), wood=surface('rock',0xcb753b);
  const rope=surface('cloth',0xfad895), target=surface('cloth',0xb93232);
  const core=radiance(0xffaa44);
  part(root,'pillar',iron,0,.12,0,.64,.24,.64);
  part(body,'pillar',wood,0,.84,0,.146,1.49,.146);
  part(body,'pillar',wood,0,1.14,0,.41,.83,.41);
  part(body,'orb',wood,0,1.84,0,.314,.34,.314);
  part(body,'pillar',iron,0,2.03,0,.395,.092,.395);
  part(body,'orb',iron,0,2.02,0,.31,.195,.31);
  for (const y of [.36,.45,.76,1.52,1.61])
    part(body,'pillar',rope,0,y,0,y<.5?.172:.42,.073,y<.5?.172:.42);
  for (let i=0;i<4;i++)part(body,'disc',i===3?core:i%2?target:rope,0,1.13,-.412-.012*i,.387-.092*i);
  for(const side of [-1,1]) {
    part(body,'bevel',iron,.145*side,1.865,-.273,.185,.063,.048).rotation.z=side*.14;
    part(spar,'pillar',wood,.79*side,0,0,.098,1.14,.098).rotation.z=Math.PI/2;
    part(spar,'pillar',target,1.2*side,0,0,.175,.39,.175).rotation.z=Math.PI/2;
    for(let i=0;i<3;i++)part(spar,'pillar',rope,side*(.73+i*.075),0,0,.118,.043,.118).rotation.z=Math.PI/2;
  }
  fuse(spar);
  return enemyPresentation(scene,root,body,'warden',1,core,wood,0xffac36,(_g,e,_t,progress)=>{
    body.position.y=0;
    body.rotation.set(-e.flash*1.6,0,e.stun?.12:0);
    spar.rotation.y=-.7*progress+T.MathUtils.smoothstep(progress,.68,1)*2.18;
  });
}

function mimic(scene:T.Object3D) {
  const root=group(scene),body=group(root),box=group(body),lid=group(body,0,.04,.46);
  body.name='construct-mimic';
  const iron=surface('metal',0x4c354e),gold=surface('gold',0xe99545), fang=surface('rock',0xffe3ae);
  const core=radiance(0xfc4383);
  part(box,'bevel',iron,0,-.32,0,1.64,.52,1);
  part(box,'bevel',core,0,-.057,0,1.36,.06,.81);
  part(lid,'bevel',iron,0,.26,-.46,1.66,.5,1.03);
  for(const s of [-1,1]) {
    part(box,'trim',gold,s*.54,-.32,0,.14,.56,1.04);
    part(lid,'trim',gold,s*.54,.26,-.46,.14,.53,1.07);
    part(lid,'jewel',core,s*.27,.29,-.985,.146,.073,.07).rotation.z=s*.39;
    for(const z of [-.32,.32]) part(box,'jewel',gold,s*.64,-.63,z,.125,.29,.125).rotation.z=.51*s;
  }
  for(let i=0;i<7;i++) {
    part(box,'cone',fang,(i-3)*.206,.03,-.414,.087,.29,.084);
    part(lid,'cone',fang,(i-3)*.214,-.16,-.89,.11,.38,.1).rotation.z=Math.PI;
  }
  fuse(box);fuse(lid);
  return enemyPresentation(scene,root,body,'mimic',.9,core,iron,0xff50ab,(_g,e,t,progress)=>{
    lid.rotation.x=-(.51+.13*Math.sin(2*t)+progress*.96);
    body.position.y=.9+.084*Math.abs(Math.sin(3*t));
    if(e.action?.kind==='lunge')body.rotation.x=.3*progress;
  });
}

export function construct(scene: T.Object3D, e: Enemy): ModelController {
  if (e.training) return practiceDummy(scene);
  if (e.kind==='mimic') return mimic(scene);
  if (e.kind !== 'boss') return constructGeneric(scene, e);
  return ({ ash, phantom, colossus })[e.bossType ?? 'ash'](scene, e);
}
