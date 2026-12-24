// Node 24 --experimental-transform-types. Build the site's real geometry
// without a browser. The tracer needs the base pigment, not the canvas ink.
import { registerHooks } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import * as THREE from "three";
registerHooks({ resolve(s, ctx, next) {
  if (s.startsWith(".") && !s.endsWith(".ts") && ctx.parentURL?.endsWith(".ts")) s += ".ts";
  return next(s, ctx);
}});
const ctx = new Proxy({
  measureText: () => ({ width: 1 }), createImageData: (w,h) => ({ data: new Uint8Array(4*w*h) }),
  createRadialGradient: () => ctx, createLinearGradient: () => ctx,
}, { get: (o,k) => o[k] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
globalThis.matchMedia = () => ({ matches: false });
const { Camcorder } = await import("../src/camcorder.ts");
const { bakeParts } = await import("../src/bakeParts.ts");
const cam = new Camcorder(new THREE.MeshBasicMaterial());
cam.group.updateMatrixWorld(true);
const parts = bakeParts(cam);
const side = 1536;
let vertexCount = 0;
const triangles = [], samples = [], charts = [], streams = [];
const point = new THREE.Vector3(), normal = new THREE.Vector3();
const ancestor = (o, parent) => o && (o === parent || ancestor(o.parent, parent));
const keys = new Set(["play","rew","ff","stop","volUp","volDown","eject","zoom"]);
for (const o of parts) {
  const g = o.geometry, p = g.attributes.position, n = g.attributes.normal;
  // Hinges are separate rigid lighting islands. Push buttons can receive
  // occlusion from the socket, but must not leave a shadow on it after travel.
  const island = ancestor(o, cam.lcd) ? 1 : ancestor(o, cam.door) ? 2 : ancestor(o, cam.zoomRing) ? 3 : 0;
  const part = o.userData.part;
  const marker = part === "dial" && o.material === cam.buttons.rec.node.children[0].material;
  const casts = !keys.has(part) && !marker && !cam.reels.some(r => ancestor(o,r));
  const color = o.material.color.clone().multiplyScalar(1 - .65 * o.material.metalness);
  const world = new THREE.Matrix4();
  for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
    if (o.isInstancedMesh) { o.getMatrixAt(i, world); world.premultiply(o.matrixWorld); }
    else world.copy(o.matrixWorld);
    if (casts) for (let j = 0; j < (g.index ?? p).count; j += 3) {
      for (let k = j; k < j+3; k++) {
        point.fromBufferAttribute(p, g.index ? g.index.getX(k) : k).applyMatrix4(world);
        triangles.push(point.x, point.y, point.z);
      }
      triangles.push(color.r,color.g,color.b,island);
    }
  }
  if (o.isInstancedMesh) continue;
  const stream = new Uint16Array(p.count * 4);
  streams.push(stream);
  const planes = new Map(), mapped = new Set();
  // Give broad flat faces real texel density even if made of two triangles.
  // The fine curved parts (screws, lathes, bevels) use vertex irradiance.
  // Use triangle planes, not smoothed bevel normals. Cylinders have
  // separate indexed cap vertices, so no cap UV ever crosses into the wall.
  if (!g.index || g.type === "CylinderGeometry") for (let i = 0; i < (g.index ?? p).count; i += 3) {
    const tri = [i,i+1,i+2].map(j => g.index ? g.index.getX(j) : j);
    const a = new THREE.Vector3().fromBufferAttribute(p,tri[0]);
    const b = new THREE.Vector3().fromBufferAttribute(p,tri[1]);
    const c = new THREE.Vector3().fromBufferAttribute(p,tri[2]);
    const face = b.sub(a).cross(c.sub(a)).normalize();
    for (let axis = 0; axis < 3; axis++) {
      const k = face.getComponent(axis), d = a.getComponent(axis);
      if (Math.abs(k)<.999999 || tri.some(j=>Math.abs(p.getComponent(j,axis)-d)>.00001)) continue;
      const id = [axis, Math.sign(k), Math.round(d*10000)].join();
      if (!planes.has(id)) planes.set(id,{axis,d,face,indices:new Set(),lo:[Infinity,Infinity],hi:[-Infinity,-Infinity]});
      const plane = planes.get(id);
      for (const j of tri) {
        plane.indices.add(j);
        for (let a=0;a<2;a++){
          const v=p.getComponent(j,(axis+1+a)%3);
          plane.lo[a]=Math.min(plane.lo[a],v);
          plane.hi[a]=Math.max(plane.hi[a],v);
        }
      }
      break;
    }
  }
  const nm = new THREE.Matrix3().getNormalMatrix(world);
  for(const {axis,d,face,indices,lo,hi} of planes.values()){
    const span = hi.map((v,i)=>v-lo[i]);
    if(Math.min(...span)<.16 || span[0]*span[1]<.32) continue;
    const density = Math.min(48, Math.max(21, 80/Math.sqrt(span[0]*span[1])));
    const [w,h] = span.map(v=>Math.ceil(v*density)+1);
    for(const i of indices) mapped.add(i);
    normal.copy(face).applyNormalMatrix(nm);
    const norm = normal.toArray();
    charts.push({w,h,draw(x,y){
      const u=(axis+1)%3, v=(axis+2)%3;
      for(const i of indices) stream.set([16*(x+(p.getComponent(i,u)-lo[0])*(w-1)/span[0]),
        16*(y+(p.getComponent(i,v)-lo[1])*(h-1)/span[1]),0,65535].map(Math.round), i*4);
      for(let b=0;b<h;b++) for(let a=0;a<w;a++){
        point.setComponent(axis,d).setComponent(u,lo[0]+a*span[0]/(w-1)).setComponent(v,lo[1]+b*span[1]/(h-1)).applyMatrix4(world);
        samples.push(point.x,point.y,point.z,...norm,island,(y+b)*side+x+a);
      }
    }});
  }
  // A long bevel can span an entire panel. Don't interpolate a screw's
  // occlusion across that span. Lay each strip along its longest edge.
  if (!g.index) for (let i=0; i<p.count; i+=3) {
    if (mapped.has(i)) continue;
    const pts = [0,1,2].map(j => new THREE.Vector3().fromBufferAttribute(p,i+j));
    const len = pts.map((a,j) => a.distanceTo(pts[(j+1)%3]));
    const max = Math.max(...len);
    if (max < .72) continue;
    const j = len.indexOf(max), start = pts[j];
    const along = pts[(j+1)%3].clone().sub(start);
    const across = pts[(j+2)%3].clone().sub(start);
    const face = along.clone().cross(across).normalize();
    const offset = across.dot(along) / (max*max);
    across.addScaledVector(along, -offset);
    const width = across.length();
    if (width < 1e-5) continue;
    const w = Math.ceil(max*17)+1, h = Math.ceil(width*17)+1;
    const norm = face.applyNormalMatrix(nm).toArray();
    charts.push({w,h,draw(x,y){
      stream.set([16*x,16*y,0,65535],(i+j)*4);
      stream.set([16*(x+w-1),16*y,0,65535],(i+(j+1)%3)*4);
      stream.set([Math.round(16*(x+(w-1)*offset)),16*(y+h-1),0,65535],(i+(j+2)%3)*4);
      for(let b=0;b<h;b++) for(let a=0;a<w;a++){
        point.copy(start).addScaledVector(along,a/(w-1)).addScaledVector(across,b/(h-1)).applyMatrix4(world);
        samples.push(point.x,point.y,point.z,...norm,island,(y+b)*side+x+a);
      }
    }});
    mapped.add(i).add(i+1).add(i+2);
  }
  const unique = new Map();
  for(let i=0;i<p.count;i++){
    if (mapped.has(i)) continue;
    point.fromBufferAttribute(p,i).applyMatrix4(world);
    normal.fromBufferAttribute(n,i).applyNormalMatrix(nm);
    const loc=[point.x,point.y,point.z,normal.x,normal.y,normal.z];
    const key=loc.map(v=>Math.round(v*10000)).join();
    if(!unique.has(key)){
      unique.set(key,vertexCount);
      samples.push(...loc,island,-1-vertexCount++);
    }
    const j=unique.get(key);
    stream.set([j&65535,j>>>16,0,0],i*4);
  }
}
let x=0,y=0,row=0;
for(const chart of charts.sort((a,b)=>b.h-a.h)){
  if(x+chart.w>side){x=0;y+=row;row=0;}
  if(y+chart.h>side) throw Error("Increase the atlas size");
  chart.draw(x,y);
  x+=chart.w;
  row=Math.max(row,chart.h);
}
const height=y+row;
console.log({triangles:triangles.length/13, samples:samples.length/8, vertexCount, charts:charts.length, side,height});
const dir=mkdtempSync(join(tmpdir(),"tape-gi-"));
try {
  const tracer=join(dir,"trace");
  execFileSync(process.env.CXX ?? "c++",["-O3","-std=c++17",fileURLToPath(new URL("trace-camera.cpp",import.meta.url)),"-o",tracer],{stdio:"inherit"});
  writeFileSync(join(dir,"triangles"),new Float32Array(triangles));
  writeFileSync(join(dir,"points"),new Float32Array(samples));
  execFileSync(tracer,[String(side*height),String(vertexCount)],{cwd:dir,stdio:"inherit"});
  const raw=readFileSync(join(dir,"result"));
  const vertex=raw.subarray(4*side*height);
  if(vertex.length!==4*vertexCount)throw Error("Incomplete bake");
  for(const s of streams)for(let i=0;i<s.length;i+=4){
    if(s[i+3]===65535)continue;
    const j=(s[i]+s[i+1]*65536)*4;
    for(let k=0;k<4;k++)s[i+k]=vertex[j+k];
  }
  const header=new Uint32Array([2,side,height,streams.length,...streams.map(s=>s.length/4)]);
  const out=gzipSync(Buffer.concat([Buffer.from(header.buffer),...streams.map(s=>Buffer.from(s.buffer)),raw.subarray(0,4*side*height)]),{level:9});
  console.log(out.length,"compressed bytes");
  writeFileSync(new URL("../src/materials/camera-gi.bin",import.meta.url),out);
} finally { rmSync(dir,{recursive:true,force:true}); }
