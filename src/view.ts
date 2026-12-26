import * as T from 'three';
import { combatEffects } from './environment';
import { waveWidth } from './opponents';
import { Bloom } from './lighting';
import { construct, gltfController, loadGLB, readModelManifest, warden, type ModelController, type ModelRole } from './models';
import { bright, disposeScene, flat, group, part, place } from './geometry';
import { landscape } from './scenery';
import { clamp, contains, dist, floorBelow } from './levels';
import { softSpot } from './materials';
import type { AetherfallGame, Event } from './game';
import type { Point, SaveData } from './types';

type Quality = SaveData['settings']['quality'];
type Spark = { life: number; position: T.Vector3; speed: T.Vector3; size: number };
function boltModel(parent: T.Object3D) {
  const obj = group(parent),
    light = bright(0x77ffff),
    tail = bright(0x77ffff, 0.44);
  part(obj, 'orb', light, 0, 0, 0, 0.24);
  part(obj, 'cone', tail, 0, -0.67, 0, 0.19, 1.44, 0.19).rotation.z = Math.PI;
  return { obj, light, tail };
}
function hazardModel(parent: T.Object3D) {
  const obj = group(parent);
  const rim=flat(obj, 'ring', bright(0xff3322), 0, 0.06, 0, 1);
  const telegraph = flat(obj, 'disc', bright(0xff4125, 0.49), 0, 0.05, 0, 1);
  const meteor = part(obj, 'jewel', bright(0xff9922), 0, 8, 0, 0.27, 1.1, 0.27);
  const band=flat(obj,new T.RingGeometry(.5,1,96),bright(0xffb329,.64),0,.08,0,1);
  band.name='shockwave-contact';
  band.frustumCulled=false;
  const pos=band.geometry.getAttribute('position');
  function wave(radius:number) {
    for(let i=0;i<pos.count;i++) {
      const a=i%97*Math.PI/48;
      const r=i<97?Math.max(0,radius-waveWidth):radius+waveWidth;
      pos.setXY(i,Math.cos(a)*r,Math.sin(a)*r);
    }
    pos.needsUpdate=true;
  }
  return { obj, telegraph, meteor, rim, band, wave };
}
export class View {
  private readonly renderer: T.WebGLRenderer;
  private readonly hdr: boolean;
  private environment?: T.WebGLRenderTarget;
  private bloom?: Bloom;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(58, 1, 0.08, 200);
  private readonly focus = new T.Vector3();
  private readonly proxy = new T.Object3D();
  private readonly up = new T.Vector3(0, 1, 0);
  private readonly direction = new T.Vector3();
  private readonly projected = new T.Vector3();
  private scenery?: ReturnType<typeof landscape>;
  private hero?: ModelController;
  private readonly foes = new Map<string, ModelController>();
  private readonly glbAssets = new Map<ModelRole, import('three/addons/loaders/GLTFLoader.js').GLTF>();
  private readonly glbControllers = new Map<string, ModelController>();
  private modelGeneration = 0;
  private effects?: ReturnType<typeof combatEffects>;
  private readonly bolts: ReturnType<typeof boltModel>[] = [];
  private readonly hazards: ReturnType<typeof hazardModel>[] = [];
  private readonly particles: Spark[] = [];
  private sparks?: T.InstancedMesh;
  private groundShadow?: T.Mesh;
  private ghosts: T.Group[] = [];
  private shake = 0;
  private cursor = 0;
  private snap = true;
  private light?: T.PointLight;
  private mode: Quality = 'high';
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.hdr = this.renderer.extensions.has('EXT_color_buffer_float') ||
      this.renderer.extensions.has('EXT_color_buffer_half_float');
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.03;
    this.resize();
  }
  clear() {
    this.modelGeneration++;
    for (const controller of this.glbControllers.values()) controller.dispose();
    this.glbControllers.clear();
    this.glbAssets.clear();
    this.scene.environment = null;
    this.environment?.dispose();
    this.environment = undefined;
    this.bloom?.dispose();
    this.bloom = undefined;
    disposeScene(this.scene);
    this.renderer.renderLists.dispose();
    this.scenery = this.hero = this.sparks = this.groundShadow = this.light = undefined;
    this.foes.clear();
    this.effects=undefined;
      this.bolts.length =
      this.hazards.length =
      this.particles.length =
      this.ghosts.length =
        0;
    this.snap = true;
    this.cursor = this.shake = 0;
  }
  private async loadOptionalModels(generation: number) {
    const manifest = await readModelManifest();
    await Promise.all((Object.entries(manifest) as [ModelRole, string][]).map(async ([role, url]) => {
      try {
        const gltf = await loadGLB(url);
        if (generation !== this.modelGeneration) return;
        this.glbAssets.set(role, gltf);
        if (role === 'warden' && this.hero) {
          this.hero.root.visible = false;
          this.glbControllers.set('warden', gltfController(this.scene, gltf, role));
          this.scene.getObjectByName('weapon-trail-mesh')?.traverse(object => { object.visible = false; });
        }
      } catch {
        // Missing, malformed or partially downloaded GLBs simply keep the
        // procedural rig. The optional directory is never a boot dependency.
      }
    }));
  }
  load(g: AetherfallGame) {
    this.clear();
    this.scenery = landscape(this.scene, g);
    this.effects=combatEffects(this.scene);
    this.hero = warden(this.scene);
    this.light = new T.PointLight(g.level.accent, 0, 6);
    this.scene.add(this.light);
    this.groundShadow = flat(this.scene, 'slab', softSpot(0x0c1024, 0.63), 0, 0.05, 0, 1.55);
    this.sparks = new T.InstancedMesh(new T.OctahedronGeometry(1), bright(0xffffff), 160);
    this.sparks.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.sparks.frustumCulled = false;
    for (let i = 0; i < 160; i++) {
      this.particles.push({ life: 0, position: new T.Vector3(), speed: new T.Vector3(), size: 0 });
      this.sparks.setColorAt(i, new T.Color(0xffffff));
    }
    this.scene.add(this.sparks);
    for (let i = 0; i < 5; i++) {
      const ghost = group(this.scene),
        m = bright(0x69faff, 0.32 - i * 0.054);
      part(ghost, 'jewel', m, 0, 0.88, 0, 0.37, 0.87, 0.29);
      part(ghost, 'orb', m, 0, 1.57, 0, 0.22);
      this.ghosts.push(ghost);
    }
    this.quality(g.save.settings.quality);
    void this.loadOptionalModels(this.modelGeneration);
  }
  quality(mode: Quality) {
    const changeShadows=this.renderer.shadowMap.enabled !== (mode !== 'low');
    this.mode = mode;
    if (this.scenery && this.hdr && mode !== 'low') {
      this.environment ??= this.scenery.probe(this.renderer);
      this.scene.environment = this.environment.texture;
    } else {
      this.scene.environment = null;
      this.environment?.dispose();
      this.environment = undefined;
    }
    if (this.scene.environment && mode === 'high') {
      this.bloom ??= new Bloom(this.renderer);
    } else {
      this.bloom?.dispose();
      this.bloom = undefined;
    }
    const sun = this.scenery?.sun;
    this.renderer.shadowMap.enabled = mode !== 'low';
    // Three caches program variants even for unlit materials. Switching the
    // shadow layout must invalidate those variants as well as the PBR ones.
    if(changeShadows)this.scene.traverse(o=>{
      if(o instanceof T.Mesh || o instanceof T.Points) {
        for(const material of Array.isArray(o.material)?o.material:[o.material])material.needsUpdate=true;
      }
    });
    if (sun) {
      sun.castShadow = mode !== 'low';
      const size = mode === 'high' ? 2048 : 1024;
      if (sun.shadow.mapSize.width !== size || !sun.castShadow) {
        sun.shadow.dispose();
        sun.shadow.map = null;
        sun.shadow.mapSize.set(size, size);
      }
    }
    this.resize();
  }
  resize() {
    const width = Math.max(1, innerWidth), height = Math.max(1, innerHeight);
    this.camera.aspect = width / height;
    this.camera.fov = 58 + 13 * clamp((1 - this.camera.aspect) * 2, 0, 1);
    this.camera.updateProjectionMatrix();
    const [limit, pixels] = this.mode === 'high' ? [1.75, 2_600_000] :
      this.mode === 'balanced' ? [1, 1_500_000] : [0.76, 900_000];
    const ratio = Math.min(devicePixelRatio, limit, Math.sqrt(pixels / (width * height)));
    this.renderer.setDrawingBufferSize(width, height, ratio);
    const canvas = this.renderer.domElement;
    this.bloom?.resize(canvas.width, canvas.height);
  }
  project = (p: Point, height: number) => this.projected.set(p.x, p.y + height, p.z).project(this.camera);
  effect({ effect, at, value }: Event) {
    this.effects?.event({effect,at,value});
    if (!this.sparks || effect==='warning') return;
    if (effect === 'return') {
      this.snap = true;
      return;
    }
    if (effect === 'hurt' || effect === 'smash' || effect === 'phase') this.shake = 0.19;
    if (effect === 'hit') this.shake = 0.083;
    const blast = effect === 'kill' || effect === 'break' || effect === 'phase';
    const color = new T.Color(
      effect === 'fire'||effect === 'hurt' || value === -1 ? 0xff512c : blast || effect === 'pickup' ? 0xffce64 : 0x7ffaff,
    );
    const amount = blast ? 32 : effect === 'hit' || effect === 'smash' || effect === 'perfect' ? 15 : 6;
    for (let i = 0; i < amount; i++) {
      const j = this.cursor++ % this.particles.length,
        p = this.particles[j];
      p.life = 0.22 + Math.random() * 0.39;
      p.size = 0.027 + Math.random() * 0.063;
      p.position.set(at.x, at.y + (effect === 'jump' || effect === 'land' ? 0.08 : 0.9), at.z);
      p.speed.set((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6);
      this.sparks.setColorAt(j, color);
    }
    this.sparks.instanceColor!.needsUpdate = true;
    if (
      this.light &&
      this.mode !== 'low' &&
      (blast || effect === 'hit' || effect === 'perfect' || effect === 'smash')
    ) {
      place(this.light, at, 1.2);
      this.light.color.copy(color);
      this.light.intensity = blast ? 15 : 8;
    }
  }
  private cameraRig(g: AetherfallGame, dt: number) {
    const p = g.player;
    const factor = this.snap ? 1 : 1 - Math.exp(-dt * 19);
    this.focus.lerp(this.direction.set(p.x, p.y + 1.19, p.z), factor);
    this.snap = false;
    const range = g.zoom * Math.cos(g.pitch);
    const pos = this.camera.position;
    pos.set(
      this.focus.x - Math.sin(g.yaw) * range,
      this.focus.y + g.zoom * Math.sin(g.pitch),
      this.focus.z + Math.cos(g.yaw) * range,
    );
    // Raise the eye enough to see over any intervening ledge, not just the one under the eye.
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      this.direction.lerpVectors(this.focus, pos, t);
      for (const tile of g.world.floors) {
        if (contains(tile, this.direction, 0.16) && this.direction.y < tile.y + 0.25) {
          pos.y = Math.min(
            this.focus.y + g.zoom * 1.25,
            Math.max(pos.y, this.focus.y + (tile.y + 0.25 - this.focus.y) / t),
          );
        }
      }
    }
    if (g.save.settings.motion && !this.reducedMotion.matches && this.shake > 0) {
      pos.x += this.shake * (Math.random() - 0.5);
      pos.y += this.shake * (Math.random() - 0.5);
    }
    this.shake = Math.max(0, this.shake - dt * 1.3);
    this.camera.lookAt(this.focus);
  }
  render(g: AetherfallGame, dt: number) {
    this.cameraRig(g, dt);
    this.scenery!.animate(this.camera);
    const p = g.player;
    const ground = g.ground ?? floorBelow(g.world.floors, p);
    const plate = g.world.nodes.find(n => n.kind === 'plate' && n.y === ground?.y && dist(n,p) < 1.45);
    const support = plate ? (plate.hp ? 0.22 : 0.143) * clamp((1.45-dist(plate,p))/0.32, 0, 1) : 0;
    const heroSupport = ground ? Math.max(0, ground.y + support - p.y) : 0;
    this.hero!(g, heroSupport, dt);
    const glbHero = this.glbControllers.get('warden');
    if (glbHero) glbHero(g, heroSupport, dt);
    if (this.light) this.light.intensity *= Math.exp(-dt * 10);
    this.groundShadow!.visible = !!ground;
    if (ground) this.groundShadow!.position.set(p.x, ground.y + support + 0.033, p.z);
    this.ghosts.forEach((obj, i) => {
      obj.visible = g.dashTimer > 0;
      if (obj.visible)
        obj.position.set(p.x - g.velocity.x * 0.022 * (i + 1), p.y, p.z - g.velocity.z * 0.022 * (i + 1));
    });
    this.effects!.update(g,dt);
    // Reuse models by role across unbounded waves, including hidden/dead slots.
    const counts=new Map<string,number>();
    const used=new Set<string>();
    for(const e of g.enemies) {
      if(e.dead||g.dormant(e))continue;
      const roleKey=e.guardian?'guard':e.bossType??e.kind;
      const n=counts.get(roleKey)??0, key=roleKey+n;
      counts.set(roleKey,n+1);
      used.add(key);
      if(!this.foes.has(key))this.foes.set(key,construct(this.scene,e));
      const fallback = this.foes.get(key)!;
      fallback(g,e,dt);
      const enemyRole = (e.bossType ?? (e.kind === 'boss' ? 'ash' : undefined)) as ModelRole | undefined;
      const asset = enemyRole ? this.glbAssets.get(enemyRole) : undefined;
      if (asset) {
        let glb = this.glbControllers.get(key);
        if (!glb) {
          glb = gltfController(this.scene, asset, enemyRole!, true);
          this.glbControllers.set(key, glb);
        }
        fallback.root.visible = false;
        glb(g,e,dt);
      }
    }
    for(const [key,update] of this.foes)if(!used.has(key))update(g);
    while (this.bolts.length < g.bolts.length) this.bolts.push(boltModel(this.scene));
    this.bolts.forEach(({ obj, light, tail }, i) => {
      const b = g.bolts[i];
      obj.visible = !!b && !b.delay;
      if (!b) return;
      place(obj, b);
      light.color.setHex(b.friendly ? 0x71ffff : 0xff5438);
      tail.color.copy(light.color);
      obj.quaternion.setFromUnitVectors(this.up, this.direction.set(b.v.x, b.v.y, b.v.z).normalize());
    });
    while (this.hazards.length < g.hazards.length) this.hazards.push(hazardModel(this.scene));
    this.hazards.forEach(({ obj, meteor, telegraph,rim,band,wave }, i) => {
      const h = g.hazards[i];
      obj.visible = !!h;
      if (!h) return;
      const ratio = h.remaining / h.duration;
      place(obj, h);
      const radius=h.shockwave?h.radius*(1-ratio):h.radius;
      obj.scale.set(1,1,1);
      rim.scale.setScalar(radius);
      band.visible=!!h.shockwave;
      if(h.shockwave)wave(radius);
      else telegraph.scale.setScalar(h.radius*(1-ratio));
      meteor.visible=telegraph.visible=!h.shockwave;
      meteor.position.y = ratio * 10;

    });
    this.particles.forEach((s, i) => {
      if (s.life > 0) {
        s.life -= dt;
        s.speed.y -= 9 * dt;
        s.position.addScaledVector(s.speed, dt);
        this.proxy.position.copy(s.position);
      }
      this.proxy.scale.setScalar(Math.max(0, s.life) * s.size * 2);
      this.proxy.updateMatrix();
      this.sparks!.setMatrixAt(i, this.proxy.matrix);
    });
    this.sparks!.instanceMatrix.needsUpdate = true;
    if (this.bloom) this.bloom.render(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
  }
}
