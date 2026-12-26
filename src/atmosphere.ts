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
    #ifdef NIGHT
      vec2 stars = d.xz / max(.01,1.+d.y) * 165.;
      vec2 cell = floor(stars);
      float seed = fract(sin(dot(cell,vec2(9.42,48.16)))*16742.);
      float star = (1.-smoothstep(.01,.2,length(fract(stars)-.5))) * step(.93,seed);
      col += star * (.68+.32*sin(25.*seed+time*1.7)) * smoothstep(.05,.4,d.y);
      float longitude = atan(d.z,d.x) / 6.283185307;
      float arc = .38 + .088*sin(longitude*50.26548246+time*.23) + density(vec2(longitude*3.+time*.006,.1))*.2;
      float curtains = density(vec2(longitude*11.-time*.007,.26+d.y*.06));
      col += mix(vec3(.015,.64,.52),vec3(.41,.085,1.),curtains) * curtains *
        smoothstep(arc-.11,arc,d.y)*exp(-abs(d.y-arc)*5.);
      col += sunColor*(1.-smoothstep(.055,.056,r))*(.73+density(d.xy*2.8))*1.8;
    #else
      col += sunColor*(1.-smoothstep(.039,.041,r))*5.;
    #endif

    // March the cloud deck from its lit surface towards the observer.
    // The periodic density atlas stores six octaves and a sun-facing gradient.
    vec2 base = d.xz / (alt+.085)*.092;
    base.x += time*.0015;
    float coverage = 0.;
    float threshold = .46 + .095*forwardScatter;
    #ifdef EMBER
      threshold -= .09;
    #endif
    #ifdef NIGHT
      threshold += .09;
    #endif
    vec3 scatter = vec3(0.);
    for (int i=0;i<4;i++) {
      float t = float(i);
      vec2 uv = base*(1.0-t*.021) + vec2(.008,.016)*t;
      vec2 sampleCloud = texture2D(weather,uv).rg;
      float billow = sampleCloud.x + .23*(density(uv*3.8 + time*.0009)-.5);
      float opacity = smoothstep(threshold,threshold+.19,billow)*.69;
      float shine = clamp(sampleCloud.y*1.28 + .5*(.61-billow)+forwardScatter*.46,0.,1.);
      #ifdef NIGHT
        vec3 body = mix(vec3(.038,.022,.12),vec3(.24,.16,.52),shine);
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
    #ifndef NIGHT
      float streak = density(vec2(atan(d.y-light.y,d.x-light.x)*1.273239545,.71+time*.002));
      col += sunColor*forwardScatter*streak*.22;
    #endif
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
  const sky=index===0, ember=index===2;
  const mist=new T.Color(sky?0xadd5ef:ember?0xd55236:0x7164b5);
  const foot=new T.Color(sky?0x5375a0:ember?0x40172b:0x20163b);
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

let weather: T.DataTexture | undefined;
export function atmosphere(scene:T.Scene,g:AetherfallGame) {
  const sky=g.index===0, ember=g.index===2;
  const edge=new T.Color(sky?0xffe3b0:ember?0xff7841:0x756ab9);
  const fog=new T.Color(sky?0xacd4ec:ember?0xba4634:0x6660b4);
  scene.background=edge;
  scene.fog=new T.FogExp2(fog,sky?.018:ember?.024:.022);
  scene.environmentIntensity=sky?.42:ember?.24:.3;
  const time={value:0};
  const dome=new T.Mesh(new T.SphereGeometry(170,40,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    defines:sky?{}:ember?{EMBER:1}:{NIGHT:1},
    uniforms:{time,weather:{value:weather??=cloudField()},edge:{value:edge},
      zenith:{value:new T.Color(sky?0x0955ac:ember?0x240f27:0x060623)},
      sunColor:{value:new T.Color(sky?0xffd38e:ember?0xff5c21:0x8fefff)}},
    vertexShader:domeVertex,fragmentShader:domeFragment
  }));
  dome.renderOrder=99;
  scene.add(dome);
  const peaks=mountains(scene,g.index);
  const hemi=new T.HemisphereLight(sky?0xcce7ff:ember?0xd196be:0xa190ff,sky?0x8885a4:ember?0xff4523:0x604bb1,sky?1.06:1.0);
  const sun=new T.DirectionalLight(sky?0xffe3b2:ember?0xff9557:0x95ddff,sky?3.2:2.85);
  sun.position.set(19,24,-17);
  const cam=sun.shadow.camera;
  cam.left=cam.bottom=-20;
  cam.right=cam.top=20;
  cam.far=88;
  cam.updateProjectionMatrix();
  sun.shadow.normalBias=.018;
  sun.shadow.bias=-.00022;
  scene.add(hemi,sun,sun.target);
  const rim = new T.DirectionalLight(sky?0x93d5ff:ember?0xffab7c:0xc58bff,sky?1.06:1.34);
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
    sea.position.y=-5.8;
    scene.add(sea);
  }

  const random=randomSequence(814+g.index);
  const geometry=new T.BufferGeometry();
  const points=Float32Array.from({length:3*2400},()=>random());
  geometry.setAttribute('position',new T.BufferAttribute(points,3));
  const motes=new T.Points(geometry,new T.ShaderMaterial({
    uniforms:{time,tint:{value:new T.Color(ember?0xff5b12:sky?0xffdf89:0x84faff).multiplyScalar(3)}},
    defines:ember?{ASH:1}:{},
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform float time;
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
        vec4 eye=modelViewMatrix*vec4((p-.5)*vec3(46.,18.,46.)+vec3(0.,6.,0.),1.);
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
  motes.frustumCulled=false;
  scene.add(motes);
  const sanctuary=!!g.station;
  if(sanctuary) {
    const shop=g.room==='shop';
    hemi.color.setHex(shop?0xffe5c3:0xd6efff);
    hemi.intensity=1.58;
    sun.color.setHex(shop?0xffcc92:0xe2d4ff);
    sun.intensity=2.15;
    fog.setHex(shop?0xf4cfa4:0xc9c4f4);
    scene.fog.density=.013;
    edge.setHex(shop?0xffdcaf:0xdbc8ff);
    motes.material.uniforms.tint.value.setHex(shop?0xffda8c:0x91fff3).multiplyScalar(2);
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
    sun.position.set(x+19,24,z-17);
    sun.target.position.set(x,0,z);
  }};
}
