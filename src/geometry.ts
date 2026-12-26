import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point } from './types';

export function group(parent:T.Object3D,x=0,y=0,z=0){
  const g=new T.Group();
  g.position.set(x,y,z);parent.add(g);
  return g;
}
export function place(o:T.Object3D,p:Point,y=0){o.position.set(p.x,p.y+y,p.z);}
export function bright(color:number,opacity=1) {
  return new T.MeshBasicMaterial({color,transparent:opacity<1,opacity,side:T.DoubleSide,depthWrite:opacity>=1});
}

export type Vec = [number,number,number];
export function lathe(profile:[number,number][],segments=24){
  return new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),segments);
}
export function relief(points:[number,number][], depth:number,bevel=.012){
  const shape=new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)));
  shape.closePath();
  return new T.ExtrudeGeometry(shape,{depth,bevelThickness:bevel,bevelSize:bevel,bevelSegments:2}).translate(0,0,-depth/2);
}
export function tube(points:Vec[],radius:number,segments=16){
  return new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v))),segments,radius,7);
}
// Sweep a tapered elliptical cross-section along a curved spine. Each ring
// follows the local tangent, so the silhouette remains smooth around bends.
export function plume(points:Vec[],width:number,depth:number,axis:Vec=[1,0,0],steps=12){
  const curve=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)));
  const geom=new T.PlaneGeometry(1,1,10,steps);
  const pos=geom.getAttribute('position');
  const side=new T.Vector3(...axis), n=new T.Vector3(), p=new T.Vector3();
  for(let i=0;i<=steps;i++){
    const u=i/steps, center=curve.getPoint(u), tangent=curve.getTangent(u);
    n.crossVectors(side,tangent).normalize();
    side.crossVectors(tangent,n).normalize();
    const taper=.018+Math.pow(1-u,.73)*(.62+.7*Math.sin(u*Math.PI));
    for(let j=0;j<=10;j++){
      const angle=j*Math.PI/5;
      p.copy(center).addScaledVector(side,width*taper*Math.cos(angle)).addScaledVector(n,depth*taper*Math.sin(angle));
      pos.setXYZ(i*11+j,p.x,p.y,p.z);
    }
  }
  geom.computeVertexNormals();
  // The wrap has duplicate vertices with different UVs but one smooth normal.
  const normals = geom.getAttribute('normal');
  for(let i=0;i<=steps;i++){
    const a=i*11,b=a+10;
    n.fromBufferAttribute(normals,a).add(p.fromBufferAttribute(normals,b)).normalize();
    normals.setXYZ(a,n.x,n.y,n.z);
    normals.setXYZ(b,n.x,n.y,n.z);
  }
  return geom;
}

const shapes = {
  box:new T.BoxGeometry(),
  trim:new RoundedBoxGeometry(1,1,1,1,.12),
  bevel:new RoundedBoxGeometry(1,1,1,2,.12),
  orb:new T.SphereGeometry(1,20,14),
  jewel:lathe([[0,-1],[.87,-.37],[1,.49],[.44,.85],[0,1]],6).toNonIndexed(),
  pillar:new T.CylinderGeometry(1,1,1,28),
  cone:new T.ConeGeometry(1,1,18),
  ring:new T.TorusGeometry(1,.024,8,64),
  disc:new T.CircleGeometry(1,64),
  slash:new T.RingGeometry(.88,1,56,1,.12,Math.PI*1.17),
  slab:new T.PlaneGeometry(1,1),
};
shapes.jewel.computeVertexNormals();
export function part<M extends T.Material>(parent:T.Object3D,shape:keyof typeof shapes|T.BufferGeometry,
    material:M,x=0,y=0,z=0,w=1,h=w,d=w){
  const mesh=new T.Mesh(typeof shape==='string'?shapes[shape]:shape,material);
  mesh.position.set(x,y,z);
  mesh.scale.set(w,h,d);
  mesh.castShadow=mesh.receiveShadow=material instanceof T.MeshStandardMaterial;
  parent.add(mesh);
  return mesh;
}
export function flat<M extends T.Material>(parent:T.Object3D,shape:'ring'|'disc'|'slash'|'slab'|T.BufferGeometry,
    m:M,x:number,y:number,z:number,r:number){
  const o=part(parent,shape,m,x,y,z,r);
  o.rotation.x=-Math.PI/2;
  return o;
}

// Instance repeated primitives across static islands and architecture.
export function batch(parent:T.Object3D){
  const clusters=new Map<string,T.Mesh[]>();
  parent.updateWorldMatrix(true,true);
  const inverse=parent.matrixWorld.clone().invert();
  parent.traverse(o=>{
    if(o instanceof T.Mesh && !(o instanceof T.InstancedMesh)){
      const key=[o.geometry.id,o.material.id,o.castShadow,o.receiveShadow].join('-');
      if(!clusters.has(key))clusters.set(key,[]);
      clusters.get(key)!.push(o);
    }
  });
  for(const list of clusters.values()){
    if(list.length<2)continue;
    const first=list[0],mesh=new T.InstancedMesh(first.geometry,first.material,list.length);
    mesh.castShadow=first.castShadow;mesh.receiveShadow=first.receiveShadow;
    list.forEach((o,i)=>{
      mesh.setMatrixAt(i,new T.Matrix4().multiplyMatrices(inverse,o.matrixWorld));
      o.removeFromParent();
    });
    parent.add(mesh);
  }
}

// Fuse the fixed pieces within a single articulated part. Keep pivots,
// transparent effects and animation targets outside these groups.
export function fuse(parent:T.Object3D){
  const groups=new Map<T.Material,T.Mesh[]>();
  parent.updateWorldMatrix(true,true);
  const inv=parent.matrixWorld.clone().invert();
  parent.traverse(o=>{
    if(o instanceof T.Mesh && !o.material.transparent){
      if(!groups.has(o.material))groups.set(o.material,[]);
      groups.get(o.material)!.push(o);
    }
  });
  for(const [mat,list] of groups){
    if(list.length<2)continue;
    const pieces=list.map(o=>{
      const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv,o.matrixWorld));
      o.removeFromParent();
      return g;
    });
    part(parent,mergeGeometries(pieces),mat);
  }
}

export function disposeScene(scene:T.Object3D){
  const mats=new Set<T.Material>(),geos=new Set<T.BufferGeometry>(),textures=new Set<T.Texture>();
  const skeletons=new Set<T.Skeleton>();
  scene.traverse(o=>{
    if(o instanceof T.SkinnedMesh)skeletons.add(o.skeleton);
    if(o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Line){
      geos.add(o.geometry);
      for (const m of Array.isArray(o.material)?o.material:[o.material])mats.add(m);
    }
    if(o instanceof T.InstancedMesh)o.dispose();
    if(o instanceof T.DirectionalLight)o.shadow.dispose();
  });
  for(const m of mats){
    for(const value of Object.values(m))if(value instanceof T.Texture)textures.add(value);
    if(m instanceof T.ShaderMaterial)
      for(const u of Object.values(m.uniforms))if(u.value instanceof T.Texture)textures.add(u.value);
    m.dispose();
  }
  skeletons.forEach(s=>s.dispose());
  geos.forEach(g=>g.dispose());
  textures.forEach(t=>{
    t.dispose();
    if(typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap)t.image.close();
  });
  scene.clear();
}
