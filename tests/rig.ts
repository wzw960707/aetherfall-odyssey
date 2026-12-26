// Tiny original two-joint glTF 2.0. The upper vertices follow the named grip,
// so a clip can be verified against deformed geometry as well as mixer state.
export const clipNames = [
  'Idle', 'Run', 'Jump', 'Glide', 'Attack1', 'Attack2', 'Attack3', 'Heavy', 'Dash', 'Hit', 'Death',
];

export function skinnedAsset() {
  const views: object[] = [], accessors: object[] = [];
  const binary: number[] = [];
  function accessor(values: number[], components: number, bounds?: number[][], integer = false) {
    const data = integer ? new Uint16Array(values) : new Float32Array(values);
    views.push({ buffer: 0, byteOffset: binary.length, byteLength: data.byteLength });
    binary.push(...new Uint8Array(data.buffer));
    while (binary.length % 4) binary.push(0);
    accessors.push({
      bufferView: views.length - 1,
      componentType: integer ? 5123 : 5126,
      count: values.length / components,
      type: components === 16 ? 'MAT4' : components === 1 ? 'SCALAR' : 'VEC' + components,
      min: bounds?.[0], max: bounds?.[1],
    });
    return accessors.length - 1;
  }
  const attributes = {
    POSITION: accessor([-.4,0,0, .4,0,0, .27,1.8,0, -.27,1.8,0],3,[[-.4,0,0],[.4,1.8,0]]),
    NORMAL: accessor([0,0,1, 0,0,1, 0,0,1, 0,0,1],3),
    JOINTS_0: accessor([0,0,0,0, 0,0,0,0, 1,0,0,0, 1,0,0,0],4,undefined,true),
    WEIGHTS_0: accessor([1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],4),
  };
  const indices = accessor([0,1,2, 0,2,3],1,undefined,true);
  const inverseBindMatrices = accessor([
    1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1,
    1,0,0,0, 0,1,0,0, 0,0,1,0, 0,-1,0,1,
  ],16);
  const input = accessor([0,.3,.6],1,[[0],[.6]]);
  const animations = clipNames.map((name,i)=>{
    const x = (i+1)*.04;
    const output = accessor([0,1,0, x,1,0, 0,name==='Death'?.1:1,0],3);
    return {name, samplers:[{input,output}], channels:[{sampler:0,target:{node:1,path:'translation'}}]};
  });
  const json = {
    asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0,3]}],
    nodes:[
      {name:'Hips',children:[1]},
      {name:'WeaponGrip',translation:[0,1,0],children:[2]},
      {name:'WeaponTip',translation:[.2,0,-1.2]},
      {name:'Armor',mesh:0,skin:0},
    ],
    skins:[{joints:[0,1],inverseBindMatrices,skeleton:0}],
    materials:[{doubleSided:true,emissiveFactor:[.06,.09,.12],pbrMetallicRoughness:{metallicFactor:.54}}],
    meshes:[{primitives:[{attributes,indices,material:0}]}],
    animations, accessors, bufferViews:views, buffers:[{byteLength:binary.length}],
  };
  const data = new TextEncoder().encode(JSON.stringify(json));
  const headerLength = Math.ceil(data.length/4)*4;
  const glb = new Uint8Array(28+headerLength+binary.length);
  new Uint32Array(glb.buffer,0,5).set([0x46546c67,2,glb.length,headerLength,0x4e4f534a]);
  glb.fill(32,20,20+headerLength);
  glb.set(data,20);
  new Uint32Array(glb.buffer,20+headerLength,2).set([binary.length,0x004e4942]);
  glb.set(binary,28+headerLength);
  const gltf = JSON.stringify({...json,buffers:[{uri:'skin.bin',byteLength:binary.length}]});
  return {glb,gltf,binary};
}
