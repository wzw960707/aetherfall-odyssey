import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AetherfallGame, STEP } from '../src/game';
import { gltfController, loadGLB, MODEL_ANIMATION_NAMES, modelPaths, ModelAssets, readModelManifest } from '../src/models';
import { loadSave } from '../src/save';
import { clipNames, skinnedAsset } from './rig';

const base = new URL('https://example.test/demo/models/');
const parse = () => new GLTFLoader().parseAsync(skinnedAsset().glb.buffer, base.href);
const game = () => new AetherfallGame(loadSave(), 2);
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('optional asset library', () => {
  it('discovers local GLB or GLTF, resolves overrides under the deployment base and excludes non-model paths', () => {
    expect(modelPaths({
      ash: '/models/boss/ash.glb?v=2', warden: 'hero.gltf', phantom: '../bad.glb', colossus: 'import.js',
      unknown: 'unknown.glb',
    }, base)).toEqual({ warden: base + 'hero.gltf', ash: base + 'boss/ash.glb?v=2' });
    expect(modelPaths({}, base, ['ash.gltf','ash.glb','warden.glb','colossus.gltf'])).toEqual({
      warden: base + 'warden.glb', ash: base + 'ash.glb', colossus: base + 'colossus.gltf',
    });
  });
  it.each([new Response('missing',{status:404}),new Response('not-json')])('ignores a missing or broken manifest',async response=>{
    vi.stubGlobal('document',{baseURI:new URL('../',base).href});
    vi.stubGlobal('fetch',async()=>response);
    expect(await readModelManifest()).toEqual(modelPaths({},base,import.meta.env.MODEL_FILES));
  });
  it.each([
    ['missing',404,'missing'], ['truncated',200,'glTF'], ['no scene',200,'{"asset":{"version":"2.0"}}'],
    ['empty',200,'{"asset":{"version":"2.0"},"scenes":[{}]}'],
  ] as const)('rejects %s models before replacing a visible rig',async(_label,status,body)=>{
    vi.stubGlobal('fetch',async()=>new Response(body,{status}));
    await expect(loadGLB(base+'bad.glb')).rejects.toThrow();
  });
  it('keeps failed requests bounded, deduplicates URLs and releases shared geometry once',async()=>{
    vi.stubGlobal('document',{baseURI:new URL('../',base).href});
    const fetcher=vi.fn(async (url: string | URL)=>{
      if(String(url).endsWith('json'))return Response.json({warden:'duo.glb',ash:'duo.glb',phantom:'bad.glb'});
      return String(url).endsWith('bad.glb') ? new Response('',{status:404}) : new Response(skinnedAsset().glb);
    });
    vi.stubGlobal('fetch',fetcher);
    const library = new ModelAssets();
    for(let i=0;i<30;i++){
      library.get('warden');library.get('ash');library.get('phantom');
    }
    await vi.waitFor(()=>expect(library.get('warden')).toBeTruthy());
    const asset=library.get('warden')!;
    expect(library.get('ash')).toBe(asset);
    expect(library.get('phantom')).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(3);
    const dispose=vi.spyOn((asset.scene.getObjectByName('Armor') as T.Mesh).geometry,'dispose');
    library.dispose();
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledOnce();
  });
  it('disposes a late decode after a level change and never publishes the stale result', async()=>{
    const asset=await parse();
    const dispose=vi.spyOn((asset.scene.getObjectByName('Armor') as T.Mesh).geometry,'dispose');
    vi.stubGlobal('document',{baseURI:new URL('../',base).href});
    vi.stubGlobal('fetch',async(url: string | URL)=>String(url).endsWith('json') ?
      Response.json({warden:'hero.glb'}) : new Response(skinnedAsset().glb));
    let finish!: (value:typeof asset)=>void;
    const decoding=vi.spyOn(GLTFLoader.prototype,'parseAsync').mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const library=new ModelAssets();
    library.get('warden');
    await vi.waitFor(()=>expect(decoding).toHaveBeenCalledOnce());
    library.dispose();
    finish(asset);
    await vi.waitFor(()=>expect(dispose).toHaveBeenCalledOnce());
    expect(library.get('warden')).toBeUndefined();
  });
});

describe('skinned GLB and AnimationMixer',()=>{
  it('deforms weighted vertices for every named action, including released heavy and air attacks', async()=>{
    const asset=await parse();
    expect(MODEL_ANIMATION_NAMES).toEqual(clipNames);
    const scene=new T.Scene();
    scene.environment=new T.Texture();
    const rig=gltfController(scene,asset,'warden',true);
    const g=game(), floor=g.ground;
    const mesh=rig.root.getObjectByName('Armor') as T.SkinnedMesh<T.BufferGeometry,T.MeshStandardMaterial>;
    const poses=[
      {}, {velocity:{x:3,y:0,z:0}}, {ground:null}, {ground:null,gliding:true},
      ...[1,2,3].map(chain=>({chain,attackTime:.4,attackDuration:.4,ground:null})),
      {chain:0,attackTime:.48,attackDuration:.48,charge:0}, {dashTimer:.16}, {hurtFlash:.3}, {health:0},
    ];
    poses.forEach((pose,i)=>{
      Object.assign(g,{ground:floor,gliding:false,attackTime:0,dashTimer:0,hurtFlash:0},pose);
      const clip=asset.animations[i];
      const duration = [0,0,0,0,.4,.4,.4,.48,.16,.3,0][i] || clip.duration;
      rig(g,.12,duration/2);
      rig.root.updateMatrixWorld(true);
      const action=rig.mixer!.existingAction(clip)!;
      expect(action.getEffectiveWeight(),clipNames[i]).toBeCloseTo(1);
      expect(action.loop).toBe(['Idle','Run','Glide'].includes(clip.name)?T.LoopRepeat:T.LoopOnce);
      expect(mesh.getVertexPosition(2,new T.Vector3()).x,clipNames[i]).toBeCloseTo(.27+.04*(i+1),4);
      expect(mesh.getVertexPosition(0,new T.Vector3()).x).toBeCloseTo(-.4);
    });
    expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
    expect(mesh.material.envMap).toBe(scene.environment);
    expect(mesh.material.envMapIntensity).toBeGreaterThanOrEqual(1.15);
    expect(rig.weapon?.grip.isObject3D).toBe(true);
    expect(rig.dying).toBe(true);
    rig(g,0,.4);
    expect(rig.dying).toBe(false);
    rig.dispose();
    expect(scene.children).toHaveLength(0);
    expect(rig.mixer!.existingAction(asset.animations[0])).toBeNull();
  });
  it('isolates cloned bones and hit flashes, restores the authored material, hides a finished death and reuses the slot',async()=>{
    const scene=new T.Scene(), asset=await parse(), g=game();
    const a=gltfController(scene,asset,'ash',true), b=gltfController(scene,asset,'ash',true);
    const mesh=(root:T.Object3D)=>root.getObjectByName('Armor') as T.SkinnedMesh<T.BufferGeometry,T.MeshStandardMaterial>;
    const ma=mesh(a.root),mb=mesh(b.root);
    expect(ma.skeleton.bones[0]).not.toBe(mb.skeleton.bones[0]);
    expect(ma.material).not.toBe(mb.material);
    expect(ma.geometry).toBe(mb.geometry);
    const e=g.boss!;
    e.flash=.13;e.knockback.x=3;e.facing=Math.PI/2;
    a(g,e,.06);
    expect(ma.material.emissive.r).toBeGreaterThan(mb.material.emissive.r+1);
    expect(a.root.rotation.x).toBeLessThan(0);
    expect(a.root.rotation.z).toBeCloseTo(0);
    e.flash=0;
    a(g,e,.1);
    expect(ma.material.emissive).toEqual(mb.material.emissive);
    e.dead=true;
    a(g,e,.2);
    expect(a.root.visible && a.dying).toBe(true);
    a(g,e,.46);a(g,e,STEP);
    expect(a.root.visible).toBe(false);
    a(g,game().boss!,STEP);
    expect(a.root.visible).toBe(true);
    const release=vi.spyOn(ma.skeleton,'dispose'), free=vi.spyOn(ma.material,'dispose');
    a.dispose();b.dispose();
    expect(release).toHaveBeenCalledOnce();
    expect(free).toHaveBeenCalledOnce();
  });
  it('falls back to Idle for partial clip sets and omits unsupported death poses',async()=>{
    const asset=await parse();
    asset.animations.length=1;
    const rig=gltfController(new T.Scene(),asset,'warden');
    const g=game();
    g.dashTimer=.16;rig(g,0,STEP);
    expect(rig.mixer!.existingAction(asset.animations[0])?.isRunning()).toBe(true);
    g.health=0;rig(g,0,STEP);
    expect(rig.root.visible).toBe(false);
    rig.dispose();
  });
  it('plays death where the hero fell before returning to the safe point',async()=>{
    const g=game(), rig=gltfController(new T.Scene(),await parse(),'warden');
    g.player.x=5;g.hurt(999);
    expect(g.health).toBe(g.maxHealth);
    rig(g,0,.1);
    expect(rig.root.position.x).toBe(5);
    expect(rig.dying).toBe(true);
    rig(g,0,.6);rig(g,0,STEP);
    expect(rig.root.position.x).toBe(g.safe.x);
    expect(rig.dying).toBe(false);
  });
});
