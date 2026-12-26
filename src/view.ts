import * as T from 'three';
import { combatEffects } from './environment';
import { waveWidth } from './opponents';
import { Bloom } from './lighting';
import { construct, gltfController, ModelAssets, warden, type ModelController, type ModelRole } from './models';
import { bright, disposeScene, flat, group, part, place } from './geometry';
import { landscape } from './scenery';
import { clamp, contains, dist, floorBelow } from './levels';
import { softSpot } from './materials';
import { BOSS_INTRO_SECONDS, type BossIntro, type AetherfallGame, type Event } from './game';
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
// Absolute time keeps the pan and the return independent of the render rate.
// Blend both the eye and the look target, leaving the follow camera untouched.
export function introShot(intro:BossIntro, player:Point) {
  const t=clamp(1-intro.remaining/BOSS_INTRO_SECONDS,0,1);
  const smooth=T.MathUtils.smoothstep;
  const blend=smooth(t,0,.5)*(1-smooth(t,.69,1));
  const boss=intro.boss;
  const angle=Math.atan2(player.x-boss.x,player.z-boss.z)+.55-.86*smooth(t,0,.87);
  const radius=8.2-2.75*smooth(t,.08,.75);
  return {
    blend,
    eye:new T.Vector3(boss.x+Math.sin(angle)*radius,boss.y+3.2-1.9*smooth(t,0,.8),
      boss.z+Math.cos(angle)*radius),
    target:new T.Vector3(boss.x,boss.y+1.87,boss.z),
  };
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
  private models?: ModelAssets;
  private lastTime = 0;
  private lastHostileTime = 0;
  private readonly glbControllers = new Map<string, ModelController>();
  get heroDying() { return !!this.glbControllers.get('warden')?.dying; }
  get deathPlaying() { return [...this.glbControllers.values()].some(c => c.dying); }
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
    for (const controller of this.glbControllers.values()) controller.dispose();
    this.glbControllers.clear();
    this.models?.dispose();
    this.models = undefined;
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
  private model(role: ModelRole, key: string) {
    const current = this.glbControllers.get(key);
    if (current) return current;
    const asset = this.models?.get(role);
    if (!asset) return;
    const controller = gltfController(this.scene, asset, role, true);
    this.glbControllers.set(key, controller);
    return controller;
  }
  load(g: AetherfallGame) {
    this.clear();
    this.scenery = landscape(this.scene, g);
    this.effects=combatEffects(this.scene);
    this.hero = warden(this.scene);
    this.light = new T.PointLight(g.palette?.accent??g.level.accent, 0, 6);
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
    this.lastTime = g.elapsed;
    this.lastHostileTime = g.hostileTime;
    this.models = new ModelAssets();
    this.models.get('warden');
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
    if (!this.sparks || effect==='warning' || effect==='roar') return;
    if (effect === 'return') {
      this.snap = true;
      return;
    }
    if (effect === 'hurt' || effect === 'smash' || effect === 'phase') this.shake = 0.19;
    if (effect === 'hit') this.shake = Math.max(this.shake, .083);
    const blast = effect === 'armorBreak' || effect === 'kill' || effect === 'break' || effect === 'phase';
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
    const p = this.heroDying && g.lastDeath ? g.lastDeath : g.player;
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
    if (g.bossIntro && g.save.settings.motion && !this.reducedMotion.matches) {
      const {blend,eye,target}=introShot(g.bossIntro,p);
      pos.lerp(eye,blend);
      this.camera.lookAt(target.lerp(this.focus,1-blend));
      this.shake=0;
      return;
    }
    if (g.save.settings.motion && !this.reducedMotion.matches && this.shake > 0) {
      pos.x += this.shake * (Math.random() - 0.5);
      pos.y += this.shake * (Math.random() - 0.5);
    }
    this.shake = Math.max(0, this.shake - dt * 1.3);
    this.camera.lookAt(this.focus);
  }
  render(g: AetherfallGame, dt: number) {
    const heroDt = Math.max(0, g.elapsed - this.lastTime);
    const foeDt = Math.max(0, g.hostileTime - this.lastHostileTime);
    this.lastTime = g.elapsed;
    this.lastHostileTime = g.hostileTime;
    const p = g.player;
    const ground = g.ground ?? floorBelow(g.world.floors, p);
    const plate = g.world.nodes.find(n => n.kind === 'plate' && n.y === ground?.y && dist(n,p) < 1.45);
    const support = plate ? (plate.hp ? 0.22 : 0.143) * clamp((1.45-dist(plate,p))/0.32, 0, 1) : 0;
    const heroSupport = ground ? Math.max(0, ground.y + support - p.y) : 0;
    const glbHero = this.model('warden', 'warden');
    const wasDying = this.heroDying;
    glbHero?.(g, heroSupport, wasDying || g.failed ? dt : heroDt);
    if (wasDying && !this.heroDying) this.snap = true;
    this.hero!(g, heroSupport, heroDt, glbHero);
    this.cameraRig(g, dt);
    this.scenery!.animate(this.camera);
    if (this.light) this.light.intensity *= Math.exp(-dt * 10);
    this.groundShadow!.visible = !!ground && !this.heroDying;
    if (ground) this.groundShadow!.position.set(p.x, ground.y + support + 0.033, p.z);
    this.ghosts.forEach((obj, i) => {
      obj.visible = g.dashTimer > 0;
      if (obj.visible)
        obj.position.set(p.x - g.velocity.x * 0.022 * (i + 1), p.y, p.z - g.velocity.z * 0.022 * (i + 1));
    });
    this.effects!.update(g,dt);
    // Stable roster slots keep a death clip on its own actor. Reuse slots
    // on later waves, never resurrect a dead checkpoint entry on first load.
    const counts = new Map<string, number>();
    const used = new Set<string>();
    for (const e of g.enemies) {
      const role = e.kind === 'boss' ? e.bossType ?? 'ash' :
        (e.kind === 'weaver' || e.kind === 'sniper' || e.kind === 'crawler' || e.kind === 'tempest' ? e.kind : undefined);
      const slot = e.guardian ? 'guard' : role ?? e.kind;
      const n = counts.get(slot) ?? 0, key = slot + n;
      counts.set(slot, n + 1);
      if (g.dormant(e) || (e.dead && !this.glbControllers.has(key))) continue;
      used.add(key);
      if (!this.foes.has(key)) this.foes.set(key, construct(this.scene, e));
      const model = role ? this.model(role, key) : undefined;
      model?.(g, e, e.dead ? dt : foeDt);
      this.foes.get(key)!(g, e, foeDt, model);
    }
    for (const [key, fallback] of this.foes) {
      if (used.has(key)) continue;
      fallback(g);
      const model = this.glbControllers.get(key);
      if (model) {
        model.root.visible = false;
        model.dying = false;
      }
    }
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
