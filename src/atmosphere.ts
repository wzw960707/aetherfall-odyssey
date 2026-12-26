import * as T from 'three';
import { randomSequence } from './levels';
import { skyProbe } from './lighting';
import { noise, surface } from './materials';
import type { AetherfallGame } from './game';

const tau = Math.PI * 2;
const domeVertex = `
  varying vec3 ray;
  void main(){
    ray = position;
    vec4 pos = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    gl_Position = pos.xyww;
  }`;
const domeFragment = `
  varying vec3 ray;
  uniform vec3 zenith, edge, sunColor;
  uniform float time;
  uniform sampler2D weather;
  float density(vec2 p){
    return texture2D(weather,p).r;
  }
  void main(){
    vec3 d = normalize(ray);
    float alt = abs(d.y);
    vec3 light = normalize(vec3(0.205,0.169,-1.));
    float r = length(d-light);
    vec3 col = mix(edge,zenith,1.-exp(-alt*3.95));
    float forwardScatter = exp(-r*3.5);
    col += sunColor * (0.4*forwardScatter + .52*exp(-r*11.));
    col += sunColor*(1.-smoothstep(.039,.041,r))*5.;

    // March the cloud deck from its lit surface towards the observer.
    // The periodic density atlas stores six octaves and a sun-facing gradient.
    vec2 base = d.xz / (alt+.085)*.092;
    base.x += time*.0015;
    float coverage = 0.;
    float threshold = .46 + .095*forwardScatter;
    #ifdef TWILIGHT
      threshold += .13;
    #endif
    #ifdef EMBER
      threshold -= .09;
    #endif
    vec3 scatter = vec3(0.);
    for (int i=0;i<4;i++) {
      float t = float(i);
      vec2 uv = base*(1.0-t*.021) + vec2(.008,.016)*t;
      vec2 sampleCloud = texture2D(weather,uv).rg;
      float billow = sampleCloud.x + .23*(density(uv*3.8 + time*.0009)-.5);
      float opacity = smoothstep(threshold,threshold+.19,billow)*.69;
      float shine = clamp(sampleCloud.y*1.28 + .5*(.61-billow)+forwardScatter*.46,0.,1.);
        #ifdef TWILIGHT
          vec3 body = mix(zenith, edge*.7, shine);
        #elif defined(EMBER)
        vec3 body = mix(vec3(.06,.017,.043),vec3(.65,.14,.052),shine);
      #else
        vec3 body = mix(vec3(.28,.48,.76),vec3(1.54,1.32,1.07),shine);
      #endif
      scatter += body * opacity * (1.-coverage);
      coverage += opacity * (1.-coverage);
    }
    float deck = smoothstep(.005,.12,alt);
    col = col*(1.-coverage*deck) + scatter*deck;
    col += sunColor * (1.6*exp(-r*27.) + forwardScatter*.32*coverage);
    float streak = density(vec2(atan(d.y-light.y,d.x-light.x)*1.273239545,.71+time*.002));
    col += sunColor*forwardScatter*streak*.22;
    if (d.y<0.) col=mix(col,edge,.42);
    gl_FragColor = vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function cloudField() {
  const n = 512, data = new Uint8Array(n*n*2);
  for (let y=0;y<n;y++) for(let x=0;x<n;x++) {
    let h=0, amp=.29;
    for(let oct=8;oct<=256;oct*=2) {
      h += noise(x*oct/n,y*oct/n,oct)*amp;
      amp*=.57;
    }
    data[(y*n+x)*2]=Math.min(255,Math.max(0,128+h*255));
  }
  for(let i=0;i<data.length;i+=2) {
    const sunward=data[(i+n*12+8) % data.length];
    data[i+1]=Math.min(255,Math.max(0,135+(data[i]-sunward)*2.8));
  }
  const tex = new T.DataTexture(data,n,n,T.RGFormat);
  tex.magFilter=T.LinearFilter;
  tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=tex.needsUpdate=true;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  return tex;
}

// Broken, overlapping ridgelines with snow catching on sunward slopes.
function mountains(scene:T.Scene, index:number) {
  const sky=index===0;
  const mist=new T.Color(sky?0xadd5ef:0xd55236);
  const foot=new T.Color(sky?0x5375a0:0x40172b);
  const tint=new T.Color();
  const geometry=new T.BufferGeometry();
  const positions:number[]=[], colors:number[]=[], indices:number[]=[];
  const n=640;
  for(let layer=0;layer<3;layer++) {
    const start=positions.length/3;
    for(let i=0;i<=n;i++) {
      const t=i/n, angle=t*tau;
      const detail=noise(t*128,layer+1,128)*2.8+noise(t*512,layer,512)*1.24;
      const ridge=Math.abs(noise(t*32,layer+2,32));
      const peak=10+(1-ridge)*11+noise(t*16,layer+.1,16)*9+detail-layer*5.3;
      for(let j=0;j<=6;j++) {
        const h=j/6, r=133-layer*26-h*17+detail*1.4;
        const a=angle+0.085*h+detail*h*.003;
        positions.push(Math.sin(a)*r,peak-h*(peak+24),Math.cos(a)*r);
        const shade=noise(t*256+h*5,layer+h,256);
        tint.copy(foot).lerp(mist, Math.min(1,.64-layer*.21+h*.62+shade*.13));
        if (sky && peak>21+detail && j<2) tint.lerp(mist, (.8+shade*.2)/(j+1));
        colors.push(tint.r,tint.g,tint.b);
        const k=start+i*7+j;
        if(i && j) indices.push(k-8,k-1,k,k-8,k,k-7);
      }
    }
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  const peaks=new T.Mesh(geometry,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,fog:false}));
  scene.add(peaks);
  return peaks;
}

// The cavern has its own lighting and reflection capture. It never allocates
// a weather texture, cloud dome, distant mountains or outdoor shadow light.
function cavernAir(scene:T.Scene,g:AetherfallGame) {
  const {minX,maxX,minZ,maxZ}=g.world.bounds;
  const middle=(minZ+maxZ)/2;
  const time={value:g.elapsed};
  scene.background=new T.Color(0x0c0920);
  scene.fog=new T.FogExp2(0x19163e,.029);
  scene.environmentIntensity=.43;
  const wash=new T.HemisphereLight(0xbaafff,0x7048b8,1.12);
  const lantern=new T.PointLight(0x91edff,19,14,1.45);
  const bounce=new T.PointLight(0xff89de,12,16,1.4);
  scene.add(wash,lantern,bounce);

  // A dark, faceted radiance field for metal and refractive crystal.
  const geo=new T.IcosahedronGeometry(92,3);
  const vertices=geo.getAttribute('position');
  const colors=[],tint=new T.Color();
  for(let i=0;i<vertices.count;i++) {
    const y=vertices.getY(i)/92;
    tint.setHex(y>.4 ? 0x987bff : 0x3c255e);
    if (Math.sin(vertices.getX(i))>.87) tint.setHex(0x78e2ff);
    colors.push(tint.r,tint.g,tint.b);
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const probe=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.BackSide}));
  probe.visible=false;
  scene.add(probe);

  const shafts=new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    uniforms:{time},
    vertexShader:`
      varying vec2 vUv;
      varying float fade;
      void main(){
        vUv=uv;
        vec4 eye=modelViewMatrix*vec4(position,1.);
        fade=abs(dot(normalize(normalMatrix*normal),normalize(eye.xyz)));
        fade*=smoothstep(1.,6.,-eye.z)*(1.-smoothstep(22.,46.,-eye.z));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform float time;
      varying float fade;
      varying vec2 vUv;
      void main(){
        float striation=.85+.1*sin(44.*vUv.x+time*.28)+.05*sin(135.*vUv.x);
        float intensity=fade*fade*striation*smoothstep(0.,.55,vUv.y)*.18;
        gl_FragColor=vec4(mix(vec3(.23,.36,.98),vec3(.22,1.,1.),vUv.y),intensity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const cone=new T.CylinderGeometry(.35,4.1,30,32,1,true);
  for(let i=0,z=maxZ-13;z>minZ;z-=13,i++){
    const beam=new T.Mesh(cone,shafts);
    beam.name='cave-light-shaft';
    beam.position.set(i%2?-5:6,12,z);
    beam.rotation.z=i%2?.29:-.29;
    beam.rotation.x=.13;
    scene.add(beam);
  }
  const rng=randomSequence(508);
  const spores=new T.BufferGeometry();
  const data=Float32Array.from({length:3*Math.ceil(20*(maxZ-minZ))},()=>rng());
  spores.setAttribute('position',new T.BufferAttribute(data,3));
  const dust=new T.Points(spores,new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    uniforms:{time,span:{value:new T.Vector3(maxX-minX,21,maxZ-minZ)}},
    vertexShader:`
      uniform vec3 span;
      uniform float time;
      varying float alpha;
      varying float seed;
      void main(){
        vec3 p=(position-.5)*span;
        seed=position.x;
        p.y+=1.25*sin(time*.53+position.z*40.);
        p.x+=.8*cos(time*.35+position.y*70.);
        vec4 eye=modelViewMatrix*vec4(p,1.);
        alpha=(.55+.43*sin(2.3*time+seed*31.))*(1.-smoothstep(10.,32.,-eye.z));
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(82./max(1.,-eye.z),1.5,12.);
      }`,
    fragmentShader:`
      varying float alpha;
      varying float seed;
      void main(){
        float r=length(gl_PointCoord-.5);
        vec3 col=mix(vec3(.13,1.,.72),vec3(.68,.49,1.),seed);
        gl_FragColor=vec4(col*2.,alpha*(1.-smoothstep(.02,.48,r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  dust.position.set((minX+maxX)/2,7,middle);
  dust.frustumCulled=false;
  dust.name='glow-spores';
  scene.add(dust);
  return {
    sun:undefined, heat:()=>0,
    probe:(renderer:T.WebGLRenderer)=>skyProbe(renderer,probe),
    update(){
      time.value=g.elapsed;
      const p=g.player;
      lantern.position.set(p.x+2,p.y+4.5,p.z+1.5);
      bounce.position.set(p.x-4,p.y+3,p.z-6);
    }
  };
}

let weather: T.DataTexture | undefined;
export function atmosphere(scene:T.Scene,g:AetherfallGame) {
  const palette=g.palette;
  if (!palette && g.index===1) return cavernAir(scene,g);
  const {minZ,maxZ,minX,maxX}=g.world.bounds;
  const depth=maxZ-minZ, width=maxX-minX;
  const middle=(minZ+maxZ)/2;
  const ember=palette ? g.room==='boss' : g.index===2, sky=!ember;
  const twilight=palette && (g.room==='elite'||g.room==='event');
  const edge=new T.Color(sky?0xffe3b0:0xff7841);
  const fog=new T.Color(sky?0xacd4ec:0xba4634);
  scene.background=edge;
  scene.fog=new T.FogExp2(fog,sky?.018:.024);
  scene.environmentIntensity=sky?.42:.24;
  const time={value:0};
  const dome=new T.Mesh(new T.SphereGeometry(170,40,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    defines:twilight?{TWILIGHT:1}:sky?{}:{EMBER:1},
    uniforms:{time,weather:{value:weather??=cloudField()},edge:{value:edge},
      zenith:{value:new T.Color(sky?0x0955ac:0x240f27)},
      sunColor:{value:new T.Color(sky?0xffd38e:0xff5c21)}},
    vertexShader:domeVertex,fragmentShader:domeFragment
  }));
  dome.renderOrder=99;
  scene.add(dome);
  const peaks=mountains(scene,g.index);
  peaks.position.z=middle;
  const hemi=new T.HemisphereLight(sky?0xcce7ff:0xd196be,sky?0x8885a4:0xff4523,sky?1.06:1.0);
  const sun=new T.DirectionalLight(sky?0xffe3b2:0xff9557,sky?3.2:2.85);
  sun.position.set(19,24,-17);
  const cam=sun.shadow.camera;
  cam.left=cam.bottom=-20;
  cam.right=cam.top=20;
  cam.far=88;
  cam.updateProjectionMatrix();
  sun.shadow.normalBias=.018;
  sun.shadow.bias=-.00022;
  scene.add(hemi,sun,sun.target);
  const rim = new T.DirectionalLight(sky?0x93d5ff:0xffab7c,sky?1.06:1.34);
  rim.position.set(-6,4,5);
  scene.add(rim);

  let lava:T.MeshStandardMaterial|undefined;
  if(ember){
    lava=surface('lava',0x662b2b,0xff4f08,3.65);
    // Animated UV transforms are local to the sea. The boss uses the same
    // texture sources but its armour must stay anchored to its geometry.
    lava.map=lava.map!.clone();
    lava.normalMap=lava.normalMap!.clone();
    lava.roughnessMap=lava.emissiveMap=lava.emissiveMap!.clone();
    const plane=new T.PlaneGeometry(188,188);
    const uv=plane.getAttribute('uv');
    for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*15,uv.getY(i)*15);
    const sea=new T.Mesh(plane,lava);
    sea.rotation.x=-Math.PI/2;
    sea.position.set(0,-5.8,middle);
    scene.add(sea);
  }

  const random=randomSequence(814+g.index);
  const geometry=new T.BufferGeometry();
  const points=Float32Array.from({length:3*2400},()=>random());
  geometry.setAttribute('position',new T.BufferAttribute(points,3));
  const motes=new T.Points(geometry,new T.ShaderMaterial({
    uniforms:{time,span:{value:new T.Vector3(width,23,depth)},tint:{value:new T.Color(ember?0xff5b12:0xffdf89).multiplyScalar(3)}},
    defines:ember?{ASH:1}:{},
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform float time;
      uniform vec3 span;
      varying float alpha;
      void main(){
        vec3 p=position;
        #ifdef ASH
          p.y=fract(p.y+time*(.04+.053*p.z));
          p.x+=.022*sin(9.*p.y+position.x*70.);
        #else
          p.y=fract(p.y+time*.009);
          p.x+=.012*sin(time*.6+position.z*60.);
        #endif
        alpha=sin(p.y*3.1416)*(.56+.41*sin(time*2.+position.y*155.));
        vec4 eye=modelViewMatrix*vec4((p-.5)*span+vec3(0.,8.,0.),1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(46./max(1.,-eye.z),1.,9.);
      }`,
    fragmentShader:`
      varying float alpha;uniform vec3 tint;
      void main(){
        float radial=1.-smoothstep(.04,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(tint,alpha*radial);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  motes.position.set((minX+maxX)/2,0,middle);
  motes.frustumCulled=false;
  scene.add(motes);
  const sanctuary=!!g.world.floors[0]?.sanctuary;
  if(palette) {
    const {horizon,zenith,accent}=palette;
    hemi.color.setHex(palette.rim).lerp(new T.Color(0xffffff),.5);
    hemi.groundColor.setHex(horizon);
    hemi.intensity=twilight?.93:1.37;
    sun.color.setHex(palette.sun);
    sun.intensity=twilight?1.78:2.7;
    rim.color.setHex(palette.rim);
    rim.intensity=twilight?1.85:1.14;
    fog.setHex(palette.fog);
    scene.fog.color.copy(fog);
    scene.fog.density=sanctuary?.013:.019;
    edge.setHex(horizon);
    dome.material.uniforms.zenith.value.setHex(zenith);
    dome.material.uniforms.sunColor.value.setHex(palette.sun).multiplyScalar(twilight?.42:1);
    motes.material.uniforms.tint.value.setHex(accent).multiplyScalar(2.6);
  }
  const horizon=edge.clone(),zenith=dome.material.uniforms.zenith.value.clone();
  const normalFog=scene.fog.density, tint=motes.material.uniforms.tint.value.clone();
  const red=new T.Color(0xff2809), smoke=new T.Color(0x8a1533);
  let heat=0,last=g.elapsed;
  return {sun,heat:()=>heat,probe:(renderer:T.WebGLRenderer)=>skyProbe(renderer,dome,peaks),update(camera:T.Camera){
    time.value=g.elapsed*(sanctuary?.44:1);
    const phase=g.boss?.phase??1;
    heat+=((phase-1)/2-heat)*(1-Math.exp(-5*(g.elapsed-last)));
    last=g.elapsed;
    edge.copy(horizon).lerp(red,heat*.83);
    dome.material.uniforms.zenith.value.copy(zenith).lerp(smoke,heat*.86);
    if(scene.fog instanceof T.FogExp2) {
      scene.fog.density=normalFog*(1+heat*.37);
      scene.fog.color.copy(fog).lerp(red,heat*.54);
    }
    motes.material.uniforms.tint.value.copy(tint).lerp(red,heat*.65);
    geometry.setDrawRange(0,Math.floor((sanctuary?280:ember?1200:640)+1200*heat));
    dome.position.copy(camera.position);
    if(lava) {
      lava.emissiveIntensity=3.5+Math.sin(g.elapsed*1.7)*.4;
      const offset=lava.emissiveMap!.offset.set((g.elapsed*.012)%1,(g.elapsed*.007)%1);
      lava.normalMap!.offset.copy(offset);
      lava.map!.offset.copy(offset);
    }
    // Snap to texels to keep distant shadows stable when the player moves.
    const step=40/sun.shadow.mapSize.x;
    const x=Math.round(g.player.x/step)*step, z=Math.round(g.player.z/step)*step;
    const y=Math.round(g.player.y/step)*step;
    sun.position.set(x+19,y+24,z-17);
    sun.target.position.set(x,y,z);
  }};
}
