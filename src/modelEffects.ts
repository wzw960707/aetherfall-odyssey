import * as T from 'three';
import type { Point } from './types';
import type { AetherfallGame } from './game';

// Convert the incoming world impulse into the two axes of a yawed actor.
// The caller sets the resting pose first so repeated updates cannot accumulate tilt.
export function recoil(pose: T.Object3D, facing: number, impulse: Point, flash: number, duration: number) {
  const length = Math.hypot(impulse.x, impulse.z);
  if (length < .001 || flash <= 0) return;
  const c = Math.cos(facing), s = Math.sin(facing);
  const amount = Math.min(.27, .13 + length * .04) * Math.min(1, flash / duration) ** 2 / length;
  pose.rotation.x += (c * impulse.z - s * impulse.x) * amount;
  pose.rotation.z -= (c * impulse.x + s * impulse.z) * amount;
}

// Cache the actual artist-authored colors, including HDR emission, per instance.
export function hitFlash(root: T.Object3D) {
  const colors = new Map<T.Color, T.Color>();
  root.traverse(o => {
    if (!(o instanceof T.Mesh)) return;
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      const color = material instanceof T.MeshStandardMaterial && material.emissiveIntensity
        ? material.emissive : material.color;
      if (color instanceof T.Color && !colors.has(color)) colors.set(color, color.clone());
    }
  });
  const light = new T.Color();
  let active = false;
  return (remaining: number, duration: number) => {
    if (!active && remaining <= 0) return;
    active = remaining > 0;
    const age = 1 - Math.min(1, remaining / duration);
    const amount = (1 - age) ** 2 * (2.3 + .9 * Math.cos(age * Math.PI * 5));
    light.setHex(0xffd7b5).multiplyScalar(amount);
    for (const [color, base] of colors) color.copy(base).add(light);
  };
}

export type WeaponSockets = { grip: T.Object3D; tip: T.Object3D };

const styles = [
  { color: 0xff8736, width: 1, length: 1.29, breadth: 1.84 },
  { color: 0x67f7ff, width: .55, length: 1, breadth: 1 },
  { color: 0xa384ff, width: .71, length: 1.09, breadth: 1.25 },
  { color: 0xffc45a, width: .89, length: 1.18, breadth: 1.55 },
];

export function bladeStyle(game: AetherfallGame) {
  return styles[game.attackTime ? game.chain : game.charge ? 0 : 1];
}

// A bounded history in scene space. Each pair is an inner edge and the
// actual tip. Never scale world-space positions to change the ribbon width.
export function weaponTrail(scene: T.Object3D) {
  const count = 32, lifetime = .145;
  const positions = new T.BufferAttribute(new Float32Array(count * 6), 3).setUsage(T.DynamicDrawUsage);
  const uv = new T.BufferAttribute(new Float32Array(count * 4), 2).setUsage(T.DynamicDrawUsage);
  const indices: number[] = [];
  for (let i = 0; i < (count - 1) * 2; i += 2) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uv);
  geometry.setIndex(indices);
  const material = new T.ShaderMaterial({
    transparent: true, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { tint: { value: new T.Color() } },
    vertexShader: `varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec2 vUv;
      uniform vec3 tint;
      void main(){
        float edge = exp(-abs(vUv.y-.91)*32.);
        float streak = .86+.14*sin(vUv.y*39.+vUv.x*5.);
        float fade = smoothstep(0.,1.,vUv.x)*smoothstep(0.,.42,vUv.y);
        gl_FragColor=vec4(3.*tint+vec3(2.)*edge,fade*streak*(.42+.54*edge));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'weapon-trail-mesh';
  mesh.frustumCulled = mesh.visible = false;
  scene.add(mesh);
  const history = Array.from({ length: count }, () => ({
    inner: new T.Vector3(), tip: new T.Vector3(), time: 0,
  }));
  const inner = new T.Vector3(), tip = new T.Vector3();
  let size = 0, source: WeaponSockets | undefined, stroke = '';
  return (g: AetherfallGame, sockets?: WeaponSockets) => {
    const now = g.elapsed;
    const key = g.attackTime ? 'swing' + g.chain : g.dashTimer ? 'dash' : '';
    if (source !== sockets || (key && key !== stroke)) size = 0;
    stroke = key;
    source = sockets;
    while (size && now - history[size - 1].time >= lifetime) size--;
    if (key && sockets) {
      const style = bladeStyle(g);
      scene.worldToLocal(sockets.grip.getWorldPosition(inner));
      scene.worldToLocal(sockets.tip.getWorldPosition(tip));
      inner.lerp(tip, 1 - style.width);
      const last = history[0];
      if (size && (now < last.time || last.inner.distanceToSquared(inner) > 9)) size = 0;
      if (size && now - last.time < 1 / 240) {
        last.inner.copy(inner);
        last.tip.copy(tip);
      } else {
        // Subdivide long frames, including the inner edge, without generating
        // artificial motion during hit stop or bridging a teleport.
        const steps = size ? Math.min(8, Math.ceil((now - last.time) * 120)) : 1;
        for (let j = 1; j <= steps; j++) {
          const sample = history.pop()!;
          sample.inner.lerpVectors(last.inner, inner, j / steps);
          sample.tip.lerpVectors(last.tip, tip, j / steps);
          sample.time = T.MathUtils.lerp(last.time, now, j / steps);
          history.unshift(sample);
          size = Math.min(count, size + 1);
        }
      }
      material.uniforms.tint.value.setHex(style.color);
    }
    geometry.setDrawRange(0, Math.max(0, size - 1) * 6);
    mesh.visible = size > 1;
    if (!mesh.visible) return;
    for (let i = 0; i < size; i++) {
      const sample = history[i], age = 1 - (now - sample.time) / lifetime;
      positions.setXYZ(2 * i, sample.inner.x, sample.inner.y, sample.inner.z);
      positions.setXYZ(2 * i + 1, sample.tip.x, sample.tip.y, sample.tip.z);
      uv.setXY(2 * i, age, 0);
      uv.setXY(2 * i + 1, age, 1);
    }
    positions.needsUpdate = uv.needsUpdate = true;
  };
}
