import assert from 'node:assert/strict';

// Observe the production shaders that actually draw. No test-only hooks or
// alternate materials are needed inside the game.
export function observeRendering() {
  const gl = WebGL2RenderingContext.prototype;
  const shaders = new WeakMap(), programs = new WeakMap();
  let features = [];
  window.drawn = new Set();
  const source = gl.shaderSource, attach = gl.attachShader, use = gl.useProgram;
  gl.shaderSource = function (shader, text) {
    const flags = [];
    if (text.includes('#define USE_NORMALMAP') && text.includes('#define USE_ROUGHNESSMAP')) flags.push('pbr');
    if (text.includes('#define ENVMAP_TYPE_CUBE_UV') && text.includes('#define USE_ENVMAP')) flags.push('ibl');
    if (text.includes('#define USE_SHADOWMAP')) flags.push('shadow');
    if (text.includes('uniform float bloomStrength')) flags.push('bloom');
    if (text.includes('#define ACES_FILMIC_TONE_MAPPING')) flags.push('output');
    shaders.set(shader, flags);
    return source.call(this, shader, text);
  };
  gl.attachShader = function (program, shader) {
    programs.set(program, [...(programs.get(program) ?? []), ...(shaders.get(shader) ?? [])]);
    return attach.call(this, program, shader);
  };
  gl.useProgram = function (program) {
    features = programs.get(program) ?? [];
    return use.call(this, program);
  };
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = gl[name];
    gl[name] = function (...args) {
      for (const flag of features) window.drawn.add(flag);
      return draw.apply(this, args);
    };
  }
}

export async function verifyRendering(page, mode) {
  const { flags, error } = await page.evaluate(() => ({
    flags: [...window.drawn].sort(),
    error: document.querySelector('#game-canvas').getContext('webgl2').getError(),
  }));
  const expected = mode === 'high' ? ['bloom', 'ibl', 'output', 'pbr', 'shadow']
    : mode === 'balanced' ? ['ibl', 'pbr', 'shadow'] : ['pbr'];
  assert.deepEqual(flags, expected, mode + ' shader draws');
  assert.equal(error, 0, 'WebGL error');
  console.log(mode, 'draws verified', flags.join(', '));
}
