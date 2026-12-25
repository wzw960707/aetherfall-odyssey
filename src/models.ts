import * as T from 'three';
import type { AetherfallGame } from './game';
import type { Enemy } from './opponents';
import type { Point } from './types';

export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
export function place(o: T.Object3D, p: Point, y = 0) {
  o.position.set(p.x, p.y + y, p.z);
}
export function lit(color: number, metalness = 0.16) {
  return new T.MeshStandardMaterial({ color, metalness, roughness: 0.67, flatShading: true });
}
export function bright(color: number, opacity = 1) {
  return new T.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    side: T.DoubleSide,
    depthWrite: opacity >= 1,
    toneMapped: false,
  });
}
const shapes = {
  box: new T.BoxGeometry(),
  orb: new T.IcosahedronGeometry(1, 1),
  jewel: new T.OctahedronGeometry(1),
  pillar: new T.CylinderGeometry(1, 1, 1, 10),
  cone: new T.ConeGeometry(1, 1, 7),
  ring: new T.TorusGeometry(1, 0.036, 6, 48),
  disc: new T.CircleGeometry(1, 48),
  slash: new T.RingGeometry(0.84, 1, 42, 1, 0.12, Math.PI * 1.17),
};
type Shape = keyof typeof shapes;
export function part<M extends T.Material>(
  parent: T.Object3D,
  shape: Shape,
  material: M,
  x: number,
  y: number,
  z: number,
  w: number,
  h = w,
  d = w,
) {
  const mesh = new T.Mesh(shapes[shape], material);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = material instanceof T.MeshStandardMaterial;
  mesh.receiveShadow = mesh.castShadow;
  parent.add(mesh);
  return mesh;
}
export function flat<M extends T.Material>(
  parent: T.Object3D,
  shape: 'ring' | 'disc' | 'slash',
  m: M,
  x: number,
  y: number,
  z: number,
  r: number,
) {
  const o = part(parent, shape, m, x, y, z, r);
  o.rotation.x = -Math.PI / 2;
  return o;
}
// Static scenery is collected by geometry/material into instanced draw calls.
export function batch(parent: T.Object3D) {
  const clusters = new Map<string, T.Mesh[]>();
  parent.updateMatrixWorld(true);
  const inverse = parent.matrixWorld.clone().invert();
  parent.traverse((o) => {
    if (o instanceof T.Mesh) {
      const key = o.geometry.id + '-' + o.material.id;
      if (!clusters.has(key)) clusters.set(key, []);
      clusters.get(key)!.push(o);
    }
  });
  for (const list of clusters.values()) {
    if (list.length < 2) continue;
    const first = list[0],
      mesh = new T.InstancedMesh(first.geometry, first.material, list.length);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    list.forEach((o, i) => {
      mesh.setMatrixAt(i, new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
      o.removeFromParent();
    });
    parent.add(mesh);
  }
}
export function disposeScene(scene: T.Scene) {
  const mats = new Set<T.Material>(),
    geos = new Set<T.BufferGeometry>(),
    textures = new Set<T.Texture>();
  scene.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Points) {
      geos.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
    }
    if (o instanceof T.InstancedMesh) o.dispose();
    if (o instanceof T.DirectionalLight) o.shadow.dispose();
  });
  for (const m of mats) {
    if ('map' in m && m.map instanceof T.Texture) textures.add(m.map);
    m.dispose();
  }
  geos.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
  scene.clear();
}

export function warden(scene: T.Object3D) {
  const root = group(scene),
    body = group(root, 0, 0.93, 0);
  const steel = lit(0x244270, 0.4),
    navy = lit(0x101934),
    ivory = lit(0xf7e8ca),
    trim = lit(0xf9b947, 0.36);
  const red = lit(0xd62928),
    ruby = lit(0x921028),
    aqua = bright(0x79ffff),
    white = bright(0xebffff);
  part(body, 'orb', navy, 0, 0.25, 0, 0.3, 0.39, 0.2);
  part(body, 'jewel', steel, 0, 0.34, 0, 0.41, 0.44, 0.26);
  part(body, 'pillar', trim, 0, 0.04, 0, 0.26, 0.075, 0.19);
  part(body, 'box', trim, 0, 0.28, 0.206, 0.27, 0.27, 0.035).rotation.z = 0.785;
  part(body, 'box', navy, 0, 0.28, 0.233, 0.21, 0.21, 0.03).rotation.z = 0.785;
  part(body, 'jewel', aqua, 0, 0.28, 0.27, 0.068, 0.128, 0.04);
  const head = group(body, 0, 0.73, 0);
  part(head, 'orb', navy, 0, 0, -0.036, 0.212, 0.24, 0.214);
  part(head, 'box', aqua, 0, 0.01, -0.224, 0.278, 0.05, 0.043);
  part(head, 'orb', ivory, 0, 0.094, 0.019, 0.235, 0.217, 0.234);
  for (let i = 0; i < 11; i++) {
    const a = i * 0.52 - 2.6;
    const lock = part(
      head,
      'cone',
      ivory,
      Math.sin(a) * 0.177,
      0.025 + Math.abs(a) * 0.026,
      Math.cos(a) * 0.175,
      0.092,
      0.295,
      0.096,
    );
    lock.rotation.z = Math.PI + 0.16 * Math.sin(i);
    lock.rotation.x = -0.29;
  }
  part(body, 'pillar', red, 0, 0.555, 0, 0.255, 0.13, 0.24);
  const scarf = group(body, 0.1, 0.56, 0.16);
  const panels: T.Group[] = [];
  for (let i = 0; i < 5; i++) {
    const p = group(i ? panels[i - 1] : scarf, 0, 0, i ? 0.265 : 0);
    part(p, 'box', i === 3 ? ruby : red, 0, 0, 0.14, 0.21 + i * 0.018, 0.042, 0.291);
    part(p, 'box', trim, 0.086 + i * 0.009, 0.021, 0.14, 0.017, 0.005, 0.281);
    panels.push(p);
  }
  const limbs = [-1, 1].map((side) => {
    const hip = group(body, side * 0.143, -0.025, 0),
      knee = group(hip, 0, -0.412, 0);
    part(hip, 'pillar', navy, 0, -0.198, 0, 0.115, 0.397, 0.12);
    part(hip, 'box', steel, side * 0.056, -0.137, 0.032, 0.207, 0.287, 0.278).rotation.z = side * 0.18;
    part(knee, 'orb', trim, 0, 0, -0.021, 0.129, 0.103, 0.13);
    part(knee, 'pillar', steel, 0, -0.206, 0, 0.107, 0.362, 0.108);
    part(knee, 'pillar', trim, 0, -0.12, 0, 0.118, 0.039, 0.118);
    part(knee, 'box', navy, 0, -0.38, -0.041, 0.225, 0.178, 0.357);
    const shoulder = group(body, side * 0.321, 0.391, 0),
      elbow = group(shoulder, 0, -0.31, 0);
    part(shoulder, 'pillar', navy, 0, -0.16, 0, 0.094, 0.34, 0.095);
    part(shoulder, 'orb', trim, 0, 0, 0, 0.176, 0.138, 0.189);
    part(shoulder, 'orb', steel, 0, 0.046, 0, 0.183, 0.145, 0.195);
    part(elbow, 'pillar', steel, 0, -0.135, 0, 0.11, 0.243, 0.117);
    part(elbow, 'pillar', trim, 0, -0.225, 0, 0.111, 0.038, 0.119);
    part(elbow, 'orb', navy, 0, -0.31, 0, 0.104, 0.124, 0.105);
    return { side, hip, knee, shoulder, elbow };
  });
  const sword = group(limbs[1].elbow, 0, -0.312, 0);
  part(sword, 'pillar', navy, 0, 0, 0, 0.043, 0.46, 0.043);
  part(sword, 'box', trim, 0, -0.164, 0, 0.44, 0.06, 0.09);
  part(sword, 'jewel', aqua, 0, -0.8, 0, 0.092, 0.702, 0.045);
  part(sword, 'jewel', white, 0, -0.79, 0.02, 0.034, 0.68, 0.035);
  const shield = part(root, 'orb', bright(0x73eeff, 0.18), 0, 1, 0, 0.86, 1.18, 0.86);
  const slash = flat(root, 'slash', bright(0x99ffff, 0.72), 0, 1, 0, 2.65);
  const wings = [-1, 1].map((i) => {
    const wing = group(body, 0.23 * i, 0.44, 0.14);
    for (let j = 0; j < 4; j++) {
      const feather = part(
        wing,
        'jewel',
        j === 0 ? white : aqua,
        i * (0.87 - 0.12 * j),
        0,
        0.26 * j,
        0.1,
        1.16 - j * 0.13,
        0.16,
      );
      feather.rotation.z = i * -1.36;
      feather.rotation.y = 0.23 * i;
    }
    return wing;
  });
  return (g: AetherfallGame) => {
    place(root, g.player);
    root.rotation.y = -g.facing;
    const speed = Math.min(1, Math.hypot(g.velocity.x, g.velocity.z) / 6.8),
      t = g.elapsed;
    const wave = Math.sin(t * 13),
      attack = g.attackTime / (g.attackDuration || 1);
    const swing = Math.sin(attack * Math.PI);
    body.position.y = 0.945 + (g.ground ? Math.abs(wave) * speed * 0.042 : 0) + Math.sin(t * 3) * 0.012;
    body.rotation.x = g.dashTimer ? -0.7 : g.gliding ? -0.57 : -0.16 * speed;
    body.rotation.y = swing * (g.chain === 2 ? -1 : 1) * 1.5;
    head.rotation.y = -body.rotation.y * 0.48;
    for (const l of limbs) {
      const step = l.side * wave * speed;
      l.hip.rotation.x = g.ground ? step * 0.68 : l.side === 1 ? 0.67 : -0.18;
      l.knee.rotation.x = g.ground ? -Math.max(0, step) * 0.76 : -0.67;
      l.shoulder.rotation.x = -step * 0.62 + (l.side === 1 ? (g.charge ? 2.45 : swing * 1.93) : 0);
      l.shoulder.rotation.z = l.side * (g.gliding ? 1.46 : 0.16 + (l.side === 1 ? swing * 0.8 : 0));
      l.elbow.rotation.x = 0.25 + speed * 0.35;
    }
    sword.rotation.z = 0.79 + attack * 0.3;
    sword.rotation.x = -0.55 + swing * 1.45;
    panels.forEach((p, i) => {
      p.rotation.y = (i === 0 ? 0.86 : 0) + Math.sin(t * 5 - i * 0.61) * 0.14;
      p.rotation.x = (i === 0 ? 0.48 - speed * 0.36 : 0) + Math.sin(t * 6 + i * 0.91) * 0.16;
    });
    shield.visible = g.invulnerable > 0;
    wings.forEach((w) => (w.visible = g.gliding));
    slash.visible = attack > 0.1;
    slash.rotation.z = (g.chain === 2 ? -1 : 1) * (attack - 0.5) * 2.6;
    slash.scale.setScalar(g.chain === 0 ? 3.7 : 2.65);
    slash.material.opacity = attack * 0.8;
  };
}

export function construct(scene: T.Object3D, e: Enemy) {
  const root = group(scene),
    body = group(root, 0, 1, 0),
    boss = e.kind === 'boss',
    heavy = e.kind === 'warden';
  const hue = boss ? 0xff590d : heavy ? 0xffb430 : e.kind === 'sentinel' ? 0xf044a7 : 0xff6155;
  const armor = lit(boss ? 0x512637 : 0x322745, 0.34),
    edge = lit(heavy || boss ? 0xd49851 : 0x996b8d, 0.45),
    core = bright(hue);
  const iris = bright(0xffefbf),
    size = boss ? 1.85 : heavy ? 1.23 : e.kind === 'stalker' ? 0.81 : 0.92;
  body.scale.setScalar(size);
  part(body, 'jewel', armor, 0, 0.03, 0, 0.65, 0.88, 0.48);
  part(body, 'jewel', core, 0, 0.075, -0.3, 0.31, 0.47, 0.26);
  part(body, 'orb', iris, 0, 0.12, -0.535, 0.13, 0.076, 0.08);
  const orbit = flat(body, 'ring', core, 0, -0.42, 0, 0.53);
  const arms = [-1, 1].map((side) => {
    const pivot = group(body, side * 0.49, 0.16, 0);
    part(pivot, 'jewel', edge, side * 0.085, 0.12, 0, 0.265, 0.31, 0.29);
    part(pivot, 'jewel', armor, side * 0.17, -0.29, 0, 0.214, 0.47, 0.254);
    if (heavy) part(pivot, 'box', edge, -side * 0.25, -0.24, -0.46, 0.47, 0.85, 0.105);
    if (e.kind === 'sentinel')
      part(pivot, 'jewel', core, side * 0.34, 0.28, 0.06, 0.14, 0.62, 0.16).rotation.z = -side * 0.72;
    if (boss || e.kind === 'stalker') {
      part(pivot, 'jewel', core, side * 0.11, -0.56, -0.18, 0.096, 0.46, 0.149).rotation.x = 0.7;
      part(body, 'cone', edge, side * 0.37, 0.61, 0, 0.128, 0.72).rotation.z = -side * 0.42;
    }
    return pivot;
  });
  if (boss) {
    part(body, 'ring', core, 0, 0.31, 0.29, 1.03);
    for (let i = -3; i <= 3; i++) {
      const a = i * 0.47;
      part(
        body,
        'jewel',
        edge,
        Math.sin(a) * 1.16,
        0.31 + Math.cos(a) * 1.16,
        0.28,
        0.12,
        0.37,
        0.14,
      ).rotation.z = -a;
    }
  }
  const bar = group(root, 0, 2.35 * size, 0);
  part(bar, 'box', bright(0x241421), 0, 0, 0, 1.25, 0.095, 0.01);
  const hp = part(bar, 'box', bright(0xff735b), 0, 0, 0.018, 1.2, 0.056, 0.01);
  const aim = flat(root, 'ring', bright(0xffdb78), 0, 0.052, 0, size * 0.94);
  const warn = group(scene);
  flat(warn, 'ring', bright(0xff3832), 0, 0.055, 0, 1);
  const tele = flat(warn, 'disc', bright(0xff492d, 0.36), 0, 0.06, 0, 1);
  const line = part(scene, 'box', bright(0xff6254, 0.66), 0, 0, 0, 0.22, 0.05, 1);
  const fan = boss
    ? Array.from({ length: 6 }, () => part(scene, 'box', line.material, 0, 0, 0, 0.075, 0.045, 1))
    : [];
  return (g: AetherfallGame, camera: T.Camera) => {
    for (const ray of fan) ray.visible = false;
    root.visible = !e.dead;
    warn.visible = line.visible = false;
    if (e.dead) return;
    const t = g.elapsed * 3 + e.id;
    place(root, e);
    root.rotation.y = -e.facing;
    body.position.y = size * (1.01 + Math.sin(t) * 0.074);
    body.rotation.z = e.stun ? 0.7 : Math.sin(t) * 0.056;
    body.rotation.x = e.flash ? -0.23 : 0;
    armor.emissive.setHex(e.flash ? 0xffffff : e.transition ? 0xef4a0f : 0);
    core.color.setHex(e.action ? 0xff2717 : boss && e.phase === 3 ? 0xffde65 : hue);
    orbit.rotation.x = Math.PI * 0.5 + 0.41 * Math.sin(t);
    arms.forEach((arm, i) => {
      arm.rotation.x = e.action ? 1.7 : 0.4 * Math.sin(t + i * 3);
      arm.rotation.z = (i ? 1 : -1) * (0.23 + (e.phase - 1) * 0.21);
    });
    aim.visible = g.target === e;
    bar.visible = !boss && (e.alert || aim.visible);
    bar.quaternion.copy(root.quaternion).invert().multiply(camera.quaternion);
    hp.scale.x = (1.2 * e.hp) / e.maxHp;
    hp.position.x = (hp.scale.x - 1.2) / 2;
    if (e.action) {
      const { at, radius, kind } = e.action;
      warn.visible = true;
      place(warn, at);
      warn.scale.set(radius, 1, radius);
      tele.scale.setScalar(1 - e.action.time / e.action.duration);
      if (kind !== 'slam' && kind !== 'meteor') {
        line.visible = true;
        line.position.set((e.x + at.x) / 2, (e.y + at.y) / 2 + 0.13, (e.z + at.z) / 2);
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
              e.y + 0.13,
              e.z - (Math.cos(a) * length) / 2,
            );
            ray.scale.z = length;
          }
        }
      }
    }
  };
}
