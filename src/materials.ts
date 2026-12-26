import * as T from 'three';
import { randomSequence } from './levels';

export type Surface = 'ashlar' | 'rock' | 'metal' | 'gold' | 'crystal' | 'lava' | 'moss' | 'cloth';
const size = 512, mask = size - 1;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const fade = (x: number) => x * x * (3 - 2 * x);
const ramp = (a: number, b: number, x: number) => fade(clamp((x - a) / (b - a)));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const random = randomSequence(15017);
const field = Float32Array.from({length: size * size}, () => random() * 2 - 1);

// The lattice wraps at every octave, including at negative, warped coordinates.
export function noise(x: number, y: number, period: number, rows = period) {
  const ix = Math.floor(x), iy = Math.floor(y), m = period - 1;
  const a = ix & m, b = (ix + 1) & m, c = (iy & (rows - 1)) * size, d = ((iy + 1) & (rows - 1)) * size;
  const fx = fade(x - ix);
  return mix(mix(field[a+c], field[b+c], fx), mix(field[a+d], field[b+d], fx), fade(y-iy));
}

function texture(pixels: Uint8Array<ArrayBuffer>, name: string, color = false) {
  const tex = new T.DataTexture(pixels, size, size);
  tex.name = name;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = name.startsWith('ashlar') ? 8 : 2;
  if (color) tex.colorSpace = T.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function bake(kind: Surface) {
  const albedo = new Uint8Array(size * size * 4), normals = new Uint8Array(albedo.length);
  const response = new Uint8Array(albedo.length), heights = new Float32Array(size * size);
  const rows = [0, 89, 207, 283, 414, 512];
  const joints = [[0,138,349,512],[0,175,288,512],[0,106,249,392,512],[0,208,381,512],[0,171,277,411,512]];
  for (let i = 0; i < heights.length; i++) {
    const x = i & mask, y = i >> 9, u = x / size, v = y / size, k = i * 4;
    const grain = field[i], a = noise(u*4,v*4,4), b = noise(u*16,v*16,16);
    const c = noise(u*64,v*64,64), f = noise(u*128,v*128,128);
    const strata = a*0.56 + b*0.26 + c*0.12 + f*0.06;
    let h = 0, value = 200, rough = 0.7, emission = 0;
    let red = 1, green = 1, blue = 1;
    if (kind === 'ashlar') {
      const yy = (y + 1.55*c + 0.82*f + 0.54*grain + 2*b + size) % size;
      let row = 0;
      while (yy >= rows[row+1]) row++;
      const cuts = joints[row];
      const xx = (x + row*107 + 1.7*f + 1.3*c + 0.65*grain + 2.5*b + size) % size;
      let col = 0;
      while (xx >= cuts[col+1]) col++;
      const dx = Math.min(xx-cuts[col], cuts[col+1]-xx);
      const dy = Math.min(yy-rows[row], rows[row+1]-yy);
      const edge = Math.min(dx,dy,(dx+dy-5)*0.64) - 3.7*Math.max(0,f*c);
      const bevel = ramp(0.6,5.8,edge), seam = ramp(-0.8,2.3,edge);
      const tone = field[row*16+col];
      const vein = Math.abs(noise(u*8+0.3*c+f*0.085,v*8+b*0.53,8));
      const crack = (1-ramp(0.008,0.054,vein))*ramp(0.12,0.56,b);
      const moss = ramp(0.32,0.68,a*0.53-c*0.26+b*0.4+f*0.27+grain*0.14+0.42*Math.exp(-edge/13));
      const pit = ramp(0.68,1.1,grain*0.49-f*0.42+c*0.33);
      value = (199 + tone*29 + strata*42 + grain*10 + f*10 - pit*76 - crack*75)
        * (0.33+0.49*seam+0.18*bevel) + 18*(seam-bevel);
      red = 1 + tone*0.04 - moss*0.52;
      green = 0.993 - moss*0.43;
      blue = 0.975 - tone*0.065 - moss*0.71;
      h = 3.1*bevel+strata*1.7+f*0.135+grain*0.065-0.42*pit-0.74*crack+moss*1.12;
      rough = 0.72+0.14*tone+strata*0.21+0.13*f+moss*0.28;
    } else if (kind === 'rock' || kind === 'moss') {
      const lichen = kind === 'moss';
      const layer = Math.abs(noise(u*8+b*0.24,v*32+1.8*a+0.34*c,8,32));
      const cleft = ramp(0.02,0.23,layer);
      h = strata*3 + cleft*0.95+f*0.29+grain*(lichen ? 0.44:0.1);
      value = 161 + strata*68 + cleft*34 + c*12 + grain*14;
      if (lichen) { red=0.86+f*0.14; blue=0.48+c*0.24; }
      rough = 0.91 + c*0.08;
    } else if (kind === 'metal' || kind === 'gold') {
      const brush = noise(u*8,v*512,8,512);
      const score = noise(u*32+v*64,v*256,32,256);
      const scratch = ramp(0.86,0.97,Math.abs(score))*ramp(-0.5,0.1,b);
      const patina = ramp(0.29,0.72,strata+f*0.25);
      h = brush*0.039 + 0.023*grain - scratch*0.23 + patina*0.15;
      value = 231 + 9*brush + 7*grain + 14*strata - 57*patina + 17*scratch;
      rough = (kind === 'gold' ? 0.3:0.37) + 0.07*brush + 0.07*c + 0.29*patina;
      if (kind === 'gold') { green=0.805+0.12*patina; blue=0.48+0.19*patina; }
    } else if (kind === 'cloth') {
      const weave = Math.sin((x+y)*Math.PI/2)*Math.cos((x-y)*Math.PI/4);
      const thread = Math.sin(x*Math.PI/2);
      h = 0.108*weave + 0.065*thread + grain*0.041 + strata*0.21;
      value = 206+strata*24+grain*12+weave*25+thread*7;
      rough=0.81+weave*0.1;
    } else if (kind === 'crystal') {
      const vein = Math.abs(noise(u*8+v*8+a,v*8+c*0.13,8));
      const fracture = 1-ramp(0.001,0.065,vein);
      const lamina = Math.sin((u*4+v*9+strata*1.4)*Math.PI*2);
      h = strata*0.28+0.063*fracture;
      rough = 0.13+0.12*vein;
      value=161+lamina*26+45*fracture+34*strata;
      emission=0.15+fracture*0.68+0.37*vein+lamina*0.11;
      red=0.72+vein*0.28; green=0.88+fracture*0.1;
    } else {
      const cooled = ramp(0.045,0.3,Math.abs(a+b*0.5+c*0.21+f*0.086));
      emission = (1-cooled)*(0.69+c*0.28+grain*0.04)+0.04;
      value = 56+63*emission+28*c;
      h = 2.4*cooled + strata*2+f*0.2+grain*0.12;
      rough=0.42+cooled*0.41;
    }
    heights[i]=h;
    albedo[k]=255*clamp(value*red/255);
    albedo[k+1]=255*clamp(value*green/255);
    albedo[k+2]=255*clamp(value*blue/255);
    // Pack the linear emission mask and roughness into one GPU texture.
    response[k]=response[k+2]=255*clamp(emission);
    response[k+1]=255*clamp(rough);
    albedo[k+3]=normals[k+3]=response[k+3]=255;
  }
  for(let i=0;i<heights.length;i++){
    const row=i&~mask;
    const dx=heights[row|((i-1)&mask)]-heights[row|((i+1)&mask)];
    const dy=heights[(i-size)&(heights.length-1)]-heights[(i+size)&(heights.length-1)];
    const length=127/Math.sqrt(dx*dx+dy*dy+1);
    normals[i*4]=128+dx*length;
    normals[i*4+1]=128+dy*length;
    normals[i*4+2]=128+length;
  }
  const roughnessMap=texture(response,kind+'-response');
  return {map:texture(albedo,kind+'-albedo',true),normalMap:texture(normals,kind+'-normal'),roughnessMap,emissiveMap:roughnessMap};
}
const atlas = new Map<Surface,ReturnType<typeof bake>>();
export function maps(kind:Surface) {
  if (!atlas.has(kind)) atlas.set(kind,bake(kind));
  return atlas.get(kind)!;
}

// Reconstruct elevation from view space so displaced and instanced meshes share
// the same atmospheric falloff. FogExp2 still handles depth and colour.
function heightFog(shader: T.WebGLProgramParametersWithUniforms) {
  shader.vertexShader=shader.vertexShader.replace('#include <fog_vertex>',`
    #ifdef USE_FOG
      float elevation = cameraPosition.y + dot(viewMatrix[1].xyz, mvPosition.xyz);
      vFogDepth = -mvPosition.z * clamp(exp(-0.044 * (elevation-1.)), 0.55, 2.4);
    #endif`);
}
function mineral(shader:T.WebGLProgramParametersWithUniforms) {
  heightFog(shader);
  shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
    totalEmissiveRadiance *= texture2D(emissiveMap, vEmissiveMapUv).rrr;`);
}
function refraction(shader:T.WebGLProgramParametersWithUniforms) {
  mineral(shader);
  // Refract the incident ray through each facet into the prefiltered probe.
  // This avoids a second full scene draw for transmission on mobile GPUs.
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    #ifdef ENVMAP_TYPE_CUBE_UV
      vec3 eye = normalize(vViewPosition);
      vec3 ray = inverseTransformDirection(refract(-eye, normal, 1.0 / 1.54), viewMatrix);
      float rim = pow(1. - saturate(dot(eye, normal)), 3.);
      vec3 transmitted = textureCubeUV(envMap, envMapRotation * ray, 0.14).rgb;
      outgoingLight += transmitted * diffuseColor.rgb * 0.82 + rim * (0.3 + 1.9*diffuseColor.rgb);
    #endif
    #include <opaque_fragment>`);
}
export function surface(kind: Surface, color=0xffffff, glow=0, intensity=1) {
  const {map,normalMap,roughnessMap,emissiveMap}=maps(kind);
  const metalness = kind==='metal' ? 0.79 : kind==='gold'? 0.87 : kind==='crystal'? 0.31:0.035;
  const m=new T.MeshStandardMaterial({color,map,normalMap,roughnessMap,metalness,
    emissive: glow, emissiveIntensity:intensity, emissiveMap:glow?emissiveMap:null});
  m.name=kind;
  m.onBeforeCompile=kind==='crystal' && glow ? refraction : glow ? mineral : heightFog;
  return m;
}
export const gem = (color:number,intensity=1.5)=>surface('crystal',color,color,intensity);

// Linear intensities above display white feed UnrealBloomPass before ACES.
export function radiance(color:number, power=3, opacity=1) {
  const material = new T.MeshBasicMaterial({color,transparent:opacity<1,opacity,
    depthWrite:opacity>=1,side:T.DoubleSide});
  material.color.multiplyScalar(power);
  return material;
}

export function softSpot(color:number, opacity:number, light=false) {
  const canvas = document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d')!;
  const grad=ctx.createRadialGradient(64,64,0,64,64,64);
  grad.addColorStop(0,'#fff');grad.addColorStop(0.4,'#ffffff96');grad.addColorStop(1,'#ffffff00');
  ctx.fillStyle=grad;ctx.fillRect(0,0,128,128);
  return new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas), transparent:true,opacity,color,depthWrite:false,
    blending:light ? T.AdditiveBlending : T.NormalBlending});
}
