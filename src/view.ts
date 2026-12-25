import * as T from 'three';
import { bright, construct, disposeScene, flat, group, part, place, warden } from './models';
import { landscape } from './scenery';
import { contains } from './levels';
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
  flat(obj, 'ring', bright(0xff3322), 0, 0.06, 0, 1);
  const telegraph = flat(obj, 'disc', bright(0xff4125, 0.49), 0, 0.05, 0, 1);
  const meteor = part(obj, 'jewel', bright(0xff9922), 0, 8, 0, 0.27, 1.1, 0.27);
  return { obj, telegraph, meteor };
}
export class View {
  private readonly renderer: T.WebGLRenderer;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(58, 1, 0.08, 200);
  private readonly focus = new T.Vector3();
  private readonly proxy = new T.Object3D();
  private readonly up = new T.Vector3(0, 1, 0);
  private readonly direction = new T.Vector3();
  private readonly projected = new T.Vector3();
  private scenery?: ReturnType<typeof landscape>;
  private hero?: ReturnType<typeof warden>;
  private readonly foes: ReturnType<typeof construct>[] = [];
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
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.03;
    this.resize();
  }
  clear() {
    disposeScene(this.scene);
    this.renderer.renderLists.dispose();
    this.scenery = this.hero = this.sparks = this.groundShadow = this.light = undefined;
    this.foes.length =
      this.bolts.length =
      this.hazards.length =
      this.particles.length =
      this.ghosts.length =
        0;
    this.snap = true;
    this.cursor = this.shake = 0;
  }
  load(g: AetherfallGame) {
    this.clear();
    this.scenery = landscape(this.scene, g);
    this.hero = warden(this.scene);
    this.light = new T.PointLight(g.level.accent, 0, 6);
    this.scene.add(this.light);
    this.groundShadow = flat(this.scene, 'disc', bright(0x172240, 0.38), 0, 0.05, 0, 0.46);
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
  }
  quality(mode: Quality) {
    this.mode = mode;
    const sun = this.scenery?.sun;
    this.renderer.shadowMap.enabled = mode !== 'low';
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
    this.camera.aspect = innerWidth / Math.max(1, innerHeight);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, this.mode === 'high' ? 1.75 : this.mode === 'balanced' ? 1 : 0.76),
    );
    this.renderer.setSize(innerWidth, innerHeight, false);
  }
  project = (p: Point, height: number) => this.projected.set(p.x, p.y + height, p.z).project(this.camera);
  effect({ effect, at, value }: Event) {
    if (!this.sparks) return;
    if (effect === 'return') {
      this.snap = true;
      return;
    }
    if (effect === 'hurt' || effect === 'smash' || effect === 'phase') this.shake = 0.19;
    if (effect === 'hit') this.shake = 0.083;
    const blast = effect === 'kill' || effect === 'break' || effect === 'phase';
    const color = new T.Color(
      effect === 'hurt' || value === -1 ? 0xff512c : blast || effect === 'pickup' ? 0xffce64 : 0x7ffaff,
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
    this.scenery!.animate();
    this.hero!(g);
    if (this.light) this.light.intensity *= Math.exp(-dt * 10);
    const p = g.player;
    const ground = g.world.floors.find((f) => contains(f, p) && p.y >= f.y - 0.01);
    this.groundShadow!.visible = !!ground;
    if (ground) this.groundShadow!.position.set(p.x, ground.y + 0.033, p.z);
    this.ghosts.forEach((obj, i) => {
      obj.visible = g.dashTimer > 0;
      if (obj.visible)
        obj.position.set(p.x - g.velocity.x * 0.022 * (i + 1), p.y, p.z - g.velocity.z * 0.022 * (i + 1));
    });
    while (this.foes.length < g.enemies.length)
      this.foes.push(construct(this.scene, g.enemies[this.foes.length]));
    for (const update of this.foes) update(g, this.camera);
    while (this.bolts.length < g.bolts.length) this.bolts.push(boltModel(this.scene));
    this.bolts.forEach(({ obj, light, tail }, i) => {
      const b = g.bolts[i];
      obj.visible = !!b;
      if (!b) return;
      place(obj, b);
      light.color.setHex(b.friendly ? 0x71ffff : 0xff5438);
      tail.color.copy(light.color);
      obj.quaternion.setFromUnitVectors(this.up, this.direction.set(b.v.x, b.v.y, b.v.z).normalize());
    });
    while (this.hazards.length < g.hazards.length) this.hazards.push(hazardModel(this.scene));
    this.hazards.forEach(({ obj, meteor, telegraph }, i) => {
      const h = g.hazards[i];
      obj.visible = !!h;
      if (!h) return;
      const ratio = h.remaining / h.duration;
      place(obj, h);
      obj.scale.set(h.radius, 1, h.radius);
      meteor.position.y = ratio * 10;
      telegraph.scale.setScalar(1 - ratio);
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
    this.renderer.render(this.scene, this.camera);
  }
}
