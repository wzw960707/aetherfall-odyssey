import * as T from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Capture just the static surroundings. Including the actors here would bake
// their initial positions into the metal and crystal reflections.
export function skyProbe(renderer: T.WebGLRenderer, sky: T.Mesh, peaks?: T.Mesh) {
  const scene = new T.Scene();
  const dome = sky.clone(false);
  dome.position.set(0, 0, 0);
  dome.visible = true;
  scene.add(dome);
  if(peaks) {
    const ridges=peaks.clone(false);
    ridges.position.set(0,0,0);
    scene.add(ridges);
  }
  const cube = new T.WebGLCubeRenderTarget(128, { type: T.HalfFloatType });
  const generator = new T.PMREMGenerator(renderer);
  const camera = new T.CubeCamera(0.1, 200, cube);
  try {
    camera.update(renderer, scene);
    return generator.fromCubemap(cube.texture);
  } finally {
    cube.dispose();
    generator.dispose();
  }
}

// Both passes can use one HDR scene buffer. Bloom adds its filtered highlights
// in place, then OutputPass applies ACES and sRGB exactly once on the way out.
export class Bloom {
  private readonly sceneColor: T.WebGLRenderTarget;
  private readonly glow = new UnrealBloomPass(new T.Vector2(64, 64), 0.32, 0.36, 1.14);
  private readonly output = new OutputPass();

  constructor(private renderer: T.WebGLRenderer) {
    this.sceneColor = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType });
    this.output.renderToScreen = true;
    for (const target of [
      this.glow.renderTargetBright,
      ...this.glow.renderTargetsHorizontal,
      ...this.glow.renderTargetsVertical,
    ]) target.depthBuffer = false;
  }
  resize(width: number, height: number) {
    const scale = Math.min(0.75, 1024 / Math.max(width, height));
    this.glow.setSize(Math.max(32, width * scale), Math.max(32, height * scale));
    this.sceneColor.setSize(width, height);
  }
  render(scene: T.Scene, camera: T.Camera) {
    const { renderer, sceneColor } = this;
    renderer.setRenderTarget(sceneColor);
    renderer.render(scene, camera);
    this.glow.render(renderer, sceneColor, sceneColor, 0, false);
    this.output.render(renderer, sceneColor, sceneColor, 0, false);
  }
  dispose() {
    this.sceneColor.dispose();
    // Three r170 omits the bright-pass material from UnrealBloomPass.dispose().
    this.glow.materialHighPassFilter.dispose();
    this.glow.dispose();
    this.output.dispose();
  }
}
