import * as T from 'three';
import { batch, bright, flat, group, lit, part, place } from './models';
import { randomSequence } from './levels';
import type { AetherfallGame } from './game';

function paving(seed: number, color: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d')!;
  const rng = randomSequence(seed);
  c.fillStyle = '#374358';
  c.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 128)
    for (let y = 0; y < 512; y += 128) {
      c.fillStyle = 'hsl(210 5% ' + (82 + rng() * 14) + '%)';
      c.fillRect(x + 1, y + 1, 126, 126);
      c.strokeStyle = '#ffffff9a';
      c.lineWidth = 2;
      c.strokeRect(x + 3, y + 3, 122, 122);
      c.strokeStyle = '#59647355';
      c.lineWidth = 1;
      c.strokeRect(x + 9, y + 9, 110, 110);
      for (let k = 0; k < 48; k++) {
        c.fillStyle = 'rgba(65,75,84,' + rng() * 0.12 + ')';
        c.fillRect(x + rng() * 125, y + rng() * 125, rng() * 10, rng() * 4);
      }
      if (rng() > 0.65) {
        c.strokeStyle = '#767f9275';
        c.beginPath();
        c.moveTo(x, y + 24);
        c.lineTo(x + 29, y + 33);
        c.lineTo(x + 49, y + 77);
        c.stroke();
      }
    }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = lit(color, 0.04);
  m.map = tex;
  return m;
}

export function landscape(scene: T.Scene, g: AetherfallGame) {
  const l = g.level,
    sky = g.index === 0,
    ember = g.index === 2;
  const rng = randomSequence(109 + g.index);
  const color = new T.Color(l.horizon);
  scene.background = color;
  scene.fog = new T.FogExp2(color, sky ? 0.019 : 0.026);
  const dome = new T.Mesh(
    new T.SphereGeometry(145, 32, 20),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        zenith: { value: new T.Color(l.sky) },
        edge: { value: color },
        sun: { value: new T.Color(ember ? 0xffdfac : 0xfff5cd) },
      },
      vertexShader:
        'varying vec3 ray; void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 ray;
    uniform vec3 zenith,edge,sun;
    void main(){
      vec3 d=normalize(ray);
      float a=distance(d,normalize(vec3(0.47,0.27,-1.0)));
      vec3 col=mix(edge,zenith,pow(clamp(abs(d.y)*1.4,0.,1.),.55));
      col+=sun*(.17*exp(-a*6.)+1.7*(1.-smoothstep(.064,.069,a)));
      gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
    }`,
    }),
  );
  scene.add(dome);
  const hemi = new T.HemisphereLight(
    sky ? 0xfff6ed : 0xddd4ff,
    ember ? 0xff5631 : 0x748baf,
    sky ? 1.85 : 1.44,
  );
  const sun = new T.DirectionalLight(ember ? 0xffb886 : sky ? 0xfff1ce : 0xe1b4ff, sky ? 2.24 : 1.95);
  sun.position.set(20, 34, -15);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -31;
  cam.right = cam.top = 31;
  cam.far = 90;
  cam.updateProjectionMatrix();
  sun.shadow.normalBias = 0.023;
  sun.shadow.bias = -0.00033;
  scene.add(hemi, sun);
  const rim = new T.DirectionalLight(l.accent, 0.95);
  rim.position.set(-4, 5, 9);
  scene.add(rim);

  const stone = lit(l.stone),
    pale = lit(sky ? 0xebe2c8 : ember ? 0x8a5349 : 0x7c70b6);
  const gold = lit(0xe1ac5f, 0.36),
    aqua = bright(l.accent),
    deep = lit(sky ? 0x364968 : 0x241b39);
  const green = lit(0x48897b),
    sage = lit(0x94b66e),
    leaf = lit(0xba5134);
  const crystal = lit(l.accent, 0.28);
  crystal.emissive.set(l.accent).multiplyScalar(0.32);
  const world = group(scene),
    far = group(world);
  function pillar(parent: T.Object3D, x: number, y: number, z: number, h: number, r: number) {
    part(parent, 'pillar', pale, x, y + h * 0.5, z, r, h, r);
    for (const f of [0.07, 0.89, 0.99]) {
      part(parent, 'pillar', f === 0.89 ? gold : stone, x, y + h * f, z, r * 1.34, h * 0.065, r * 1.34);
    }
    part(parent, 'box', aqua, x, y + h * 0.58, z + r, 0.095, h * 0.39, 0.085);
  }
  function cluster(parent: T.Object3D, x: number, y: number, z: number, s: number) {
    for (let i = -2; i <= 2; i++) {
      const h = (0.4 + rng() * 0.64) * s;
      const spire = part(
        parent,
        'jewel',
        i % 2 ? crystal : pale,
        x + i * s * 0.19,
        y + h * 0.46,
        z + rng() * 0.6,
        h * 0.16,
        h,
        h * 0.15,
      );
      spire.rotation.z = -i * 0.22;
      spire.rotation.x = rng() * 0.35;
    }
  }
  const cloud = bright(0xfff8e6, 0.47);
  for (let i = 0; i < 38; i++) {
    const a = i * 2.399,
      r = 31 + rng() * 41;
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r,
      y = -6 + rng() * 13;
    const island = group(far, x, y, z);
    const s = 2 + rng() * 5;
    part(island, 'cone', stone, 0, -s, 0, s, s * 2.6, s).rotation.x = Math.PI;
    if (sky) {
      part(island, 'pillar', green, 0, 0.18, 0, s * 0.93, 0.5, s * 0.93);
      pillar(island, -s * 0.45, 0, 0, 4 + rng() * 10, 0.55);
      pillar(island, s * 0.45, 0, 0, 3 + rng() * 8, 0.55);
      for (let j = 0; j < 5; j++)
        part(island, 'orb', cloud, rng() * 10, -8 + rng() * 4, 0, 9 + rng() * 6, 2 + rng() * 3, 7);
    } else if (ember) {
      part(island, 'cone', deep, 0, 1, 0, s, s * 5, s);
      part(island, 'pillar', aqua, 0, 0, 0, s * 1.01, 0.37, s * 1.01);
    } else {
      cluster(island, 0, 0, 0, s * 2);
      part(island, 'cone', deep, 0, 17, 0, s, 12 + rng() * 18, s).rotation.x = Math.PI;
    }
  }
  const below = part(world, 'disc', bright(ember ? 0xe34517 : sky ? 0xb2cce0 : 0x382865), 0, -11, 0, 122);
  below.rotation.x = -Math.PI / 2;
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const x = (24 + (k % 2) * 2) * side,
        z = -18 + k * 10;
      if (sky) {
        pillar(world, x, -10, z, 19 - k * 1.5, 0.98);
        if (k < 3) part(world, 'box', pale, x, 7.9 - k * 1.5, z + 5, 2, 0.9, 11).rotation.x = 0.14;
      } else if (ember) {
        pillar(world, x, -10, z, 18, 1.2);
        part(world, 'cone', aqua, x, 9, z, 0.93, 3.5, 0.93);
      } else cluster(world, x, -2, z, 12);
    }
    pillar(world, side * 5, -6, -22, 16, 1.2);
    pillar(world, side * 9, -6, -24, 13, 0.91);
  }
  part(world, 'box', pale, 0, 10, -22, 13, 1.3, 2.8);
  part(world, 'ring', gold, 0, 10.7, -23, 6);
  part(world, 'ring', aqua, 0, 10.7, -23, 5.45);
  part(world, 'jewel', crystal, 0, 13, -23, 1.2, 3.2, 1.15);
  const tiles = g.world.floors.map((f, i) => {
    const base = group(f.lift || f.travel || f.bridge ? scene : world, f.x, f.y, f.z);
    const floor = f.bridge ? aqua : paving(i, l.floor);
    floor.map?.repeat.set(f.w / 9, f.d / 9);
    part(base, 'box', floor, 0, -0.22, 0, f.w, 0.44, f.d);
    if (!f.bridge) {
      part(base, 'box', stone, 0, -0.89, 0, f.w * 0.97, 1.02, f.d * 0.97);
      part(base, 'box', f.lift ? aqua : gold, 0, -0.49, 0, f.w, 0.12, f.d);
      for (const side of [-1, 1]) {
        part(base, 'box', gold, side * (f.w / 2 - 0.24), 0.012, 0, 0.075, 0.025, f.d);
        part(base, 'box', gold, 0, 0.012, side * (f.d / 2 - 0.24), f.w, 0.025, 0.075);
        if (f.w > 8) {
          for (let j = 0; j < Math.floor(f.d * 2.2); j++) {
            const x = side * (f.w / 2 - rng() * 0.7),
              z = (rng() - 0.5) * f.d;
            if (sky) {
              part(
                base,
                'cone',
                j % 2 ? sage : green,
                x,
                0.16,
                z,
                0.16,
                0.28 + rng() * 0.65,
                0.16,
              ).rotation.z = rng() - 0.5;
              if (j % 4 === 0) part(base, 'orb', pale, x, 0.42, z, 0.09);
            } else if (j % 7 === 0) part(base, 'jewel', crystal, x, 0.12, z, 0.175, 0.42, 0.145);
          }
          if (sky && f.w > 20) {
            const x = side * (f.w / 2 - 0.74),
              z = -f.d * 0.5 + 1;
            part(base, 'pillar', stone, x, 1.5, z, 0.23, 3, 0.23);
            for (let j = 0; j < 9; j++)
              part(
                base,
                'orb',
                j % 3 ? sage : leaf,
                x + rng() * 2 - 1,
                2.6 + rng() * 1.75,
                z + rng() * 2 - 1,
                1.18,
                0.78,
                1.27,
              );
          }
        }
      }
      if (f.lift) flat(base, 'ring', aqua, 0, 0.04, 0, 1.3);
    }
    return base;
  });
  flat(world, 'ring', gold, 0, 0.036, 14, 3.6);
  flat(world, 'ring', gold, 0, 0.036, 14, 3.4);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    part(world, 'jewel', gold, Math.sin(a) * 3, 0.04, 14 + Math.cos(a) * 3, 0.12, 0.02, 0.25).rotation.y =
      a;
  }
  // Keep distant islands out of the shadow pass and leave the arena sunlit.
  batch(far);
  far.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  scene.attach(far);
  batch(world);
  const portal = group(scene);
  place(portal, g.world.portal, 1.94);
  part(portal, 'ring', gold, 0, 0, 0, 2.05);
  const door = part(portal, 'disc', bright(l.accent, 0.47), 0, 0, 0, 1.8);
  const gate = part(portal, 'ring', aqua, 0, 0, 0, 1.84);
  for (let j = 0; j < 8; j++) {
    const a = (j * Math.PI) / 4;
    part(portal, 'jewel', pale, Math.sin(a) * 2.07, Math.cos(a) * 2.07, 0, 0.2, 0.35, 0.2).rotation.z = -a;
  }
  portal.visible = g.mode !== 'daily';
  const nodes = g.world.nodes.map((n, i) => {
    const obj = group(scene, n.x, n.y, n.z);
    if (n.kind === 'plate') {
      part(obj, 'pillar', stone, 0, 0.063, 0, 1.3, 0.13, 1.3);
      const disc = flat(obj, 'disc', bright(0xffbe46), 0, 0.133, 0, 1.1);
      flat(obj, 'ring', pale, 0, 0.16, 0, 1.07);
      for (let j = 0; j <= i; j++)
        part(obj, 'box', stone, (j - i * 0.5) * 0.32, 0.145, 0, 0.14, 0.04, 0.81);
      const beam = part(obj, 'pillar', bright(l.accent, 0.23), 0, 2, 0, 0.39, 4, 0.39);
      return () => {
        disc.material.color.setHex(n.hp ? 0xffc75a : l.accent);
        beam.visible = !n.hp;
      };
    }
    cluster(obj, 0, 0.1, 0, 1.52);
    flat(obj, 'ring', gold, 0, 0.04, 0, 1.18);
    return () => {
      obj.visible = n.hp > 0;
      obj.scale.y = n.hp === 1 ? 0.64 : 1;
    };
  });
  const items = g.world.items.map((item) => {
    const obj = group(scene, item.x, item.y, item.z);
    const m = bright(item.kind === 'health' ? 0x52ffae : item.kind === 'relic' ? 0xffc756 : 0x70faff);
    if (item.kind === 'health') {
      part(obj, 'box', m, 0, 0, 0, 0.46, 0.155, 0.15);
      part(obj, 'box', m, 0, 0, 0, 0.15, 0.46, 0.15);
    } else part(obj, 'jewel', m, 0, 0, 0, 0.17, 0.4, 0.17);
    if (item.kind === 'relic') part(obj, 'ring', gold, 0, 0, 0, 0.53);
    return (t: number) => {
      obj.visible = !item.taken;
      obj.rotation.y = t * 1.7;
      obj.position.y = item.y + 0.81 + 0.145 * Math.sin(t * 3 + item.x);
    };
  });
  const specks = new T.BufferGeometry();
  const points = new Float32Array(1400 * 3);
  for (let i = 0; i < points.length; i++) points[i] = (rng() - 0.5) * (i % 3 === 1 ? 28 : 86);
  specks.setAttribute('position', new T.BufferAttribute(points, 3));
  const dust = new T.Points(
    specks,
    new T.PointsMaterial({
      color: ember ? 0xffc15d : 0xfffcd7,
      size: 0.075,
      transparent: true,
      opacity: 0.82,
    }),
  );
  scene.add(dust);
  return {
    sun,
    animate() {
      const t = g.elapsed;
      dust.rotation.y = t * 0.025;
      dust.position.y = 4 + 2 * Math.sin(t * 0.43);
      portal.rotation.z = t * 0.24;
      gate.visible = door.visible = g.ready;
      tiles.forEach((o, i) => {
        const f = g.world.floors[i];
        place(o, f);
        o.visible = f.active;
      });
      nodes.forEach((update) => update());
      items.forEach((update) => update(t));
    },
  };
}
