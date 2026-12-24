import * as THREE from "three";
import { mobile } from "./rendering";
import { SUN_RANGE } from "./shadow";

const FOCUS_SAMPLES = mobile ? 18 : 22;
const AIR_STEPS = mobile ? 18 : 22;

/**
 * Photographs the 3D scene: contact shadows, sunlit air, a lens that can only
 * focus at one distance, a little halation and fine grain.
 * Alpha is carried through, so the YouTube player shows through the LCD's glass.
 */
const vertexShader = "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }";

export class Film {
  private scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
  private shade = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false });
  private glowA = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private glowB = this.glowA.clone();
  private sharp = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private soft = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private small = this.soft.clone();
  private beam = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, type: THREE.HalfFloatType, depthBuffer: false });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private quadScene = new THREE.Scene().add(this.quad);
  private quadCamera = new THREE.Camera();
  private passes: THREE.ShaderMaterial[] = [];
  private still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  private occlusion = this.pass({ depth: this.scene.depthTexture, size: new THREE.Vector2(), inverse: new THREE.Matrix4(), scale: 1,
    world: new THREE.Matrix4(), sun: new THREE.Matrix4(), sunAt: new THREE.Vector3(), sunPower: 0, sunDepth: null as THREE.Texture | null, cookie: null as THREE.Texture | null }, `
    uniform sampler2D depth; uniform vec2 size; uniform mat4 inverse; uniform float scale;
    uniform sampler2D sunDepth, cookie; uniform mat4 world, sun; uniform vec3 sunAt; uniform float sunPower;
    float cm(float d){ return ${(SUN_RANGE.near * SUN_RANGE.far).toFixed(1)}/(${SUN_RANGE.far.toFixed(1)}-d*${(SUN_RANGE.far - SUN_RANGE.near).toFixed(1)}); }
    // How much of the light on a surface comes from the room and not straight from
    // the sun. A corner hides the room, but the sun has its own shadows already.
    float roomShare(vec3 p, vec3 n, float spin){
      vec3 at=(world*vec4(p,1.)).xyz, up=normalize(mat3(world)*n); float facing=dot(up,normalize(sunAt-at));
      if(facing<=0.) return 1.;
      vec4 s=sun*vec4(at+up*.1,1.); s.xyz/=s.w;
      float here=cm(s.z), lit=0.; vec2 o=vec2(cos(spin),sin(spin))*.2/(here*.9);
      for(int i=0;i<4;i++){ lit+=.25*step(here-.4,cm(textureLod(sunDepth,s.xy+o,0.).r)); o=vec2(-o.y,o.x); }
      // A coarse mip of the leaves: this pass does not run again when only the wind moves.
      lit*=facing*smoothstep(.5,.365,length(s.xy-.5))*textureLod(cookie,s.xy,5.).g;
      return 2./(2.+sunPower*lit);
    }
    // The inverse of a projection is mostly zeros. Writing out the rest saves a phone a good part of this pass.
    vec3 at(vec2 uv){ vec3 q=vec3(uv,texture2D(depth,uv).r)*2.-1.;
      return vec3(q.xy*vec2(inverse[0].x,inverse[1].y)+inverse[3].xy,inverse[3].z)/(inverse[2].w*q.z+inverse[3].w); }
    void main(){
      vec3 p=at(vUv); vec2 px=1./size;
      if(-p.z>=85.){ gl_FragColor=vec4(1.); return; }
      vec3 l=p-at(vUv-vec2(px.x,0.)), r=at(vUv+vec2(px.x,0.))-p, d=p-at(vUv-vec2(0.,px.y)), u=at(vUv+vec2(0.,px.y))-p;
      vec3 n=normalize(cross(abs(l.z)<abs(r.z)?l:r, abs(d.z)<abs(u.z)?d:u));
      float spin=6.2831*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))), dark=0.;
      for(int i=0;i<14;i++){
        float k=(float(i)+.5)/14., a=spin+float(i)*2.39996;
        // Reuse five of the existing taps at a shorter radius to follow
        // contacts on moving keys, door rails and the undersides of tapes.
        float tight = (i % 3 == 0) ? 1. : 0.;
        float radius = min(scale/-p.z,90.) * mix(1.,.16,tight);
        vec2 o=vec2(cos(a),sin(a))*max(1.,sqrt(k)*radius)*px;
        vec3 v=at(vUv+o)-p; float len=length(v);
        dark+=max(0.,dot(n,v)/(len+.02)-.12)*(1.-smoothstep(.3,1.6,len/mix(1.,.16,tight)))*(1.+.55*tight);
      }
      // Depth is too coarse for this on far walls, where it would only draw stripes.
      dark*=smoothstep(85.,60.,-p.z);
      dark=clamp(dark/14.*2.6,0.,1.);
      gl_FragColor=vec4(vec3(dark>0. ? 1.-dark*roomShare(p,n,spin) : 1.),1.);
    }`);

  // Light scattered toward the lens by the air, wherever the window lets sun in.
  private air = this.pass({ depth: this.scene.depthTexture, inverse: new THREE.Matrix4(), world: new THREE.Matrix4(), sun: new THREE.Matrix4(), cookie: null as THREE.Texture | null, time: 0 }, `
    uniform sampler2D depth, cookie; uniform mat4 inverse, world, sun; uniform float time;
    float h(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
    float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
    void main(){
      vec4 q=inverse*vec4(vec3(vUv,texture2D(depth,vUv).r)*2.-1.,1.); vec3 end=q.xyz/q.w;
      vec3 a=(world*vec4(0.,0.,0.,1.)).xyz, b=(world*vec4(end,1.)).xyz; float len=min(length(b-a),170.); vec3 dir=normalize(b-a);
      float start=max(0.,len-62.), stepLen=(len-start)/${AIR_STEPS}., sum=0.;
      float j=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      for(int i=0;i<${AIR_STEPS};i++){
        vec3 p=a+dir*(start+(float(i)+j)*stepLen);
        vec4 s=sun*vec4(p,1.); vec2 uv=s.xy/s.w;
        if(uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.){
          float lit=smoothstep(.12,.85,textureLod(cookie,uv,0.).g);
          if(lit==0.) continue;
          // The dust hangs unevenly and rolls slowly, so the shafts are never quite solid.
          vec3 w=p+vec3(time*.35,-time*.08,time*.12);
          float thick=.45+.8*n(w*.16)+.35*n(w*.47);
          sum+=lit*thick;
        }
      }
      gl_FragColor=vec4(vec3(sum*stepLen/62.),1.);
    }`);

  /**
   * Everything off the plane of focus spreads into a disc the size of its blur.
   * This was the dearest pass on a phone. There the picture is halved first, with its
   * distance in alpha (`half`), the neighbours are gathered from that (`near`), and `focus`
   * only mixes them in, so whatever is sharp keeps every pixel.
   */
  private lens = { map: this.scene.texture, depth: this.scene.depthTexture, px: new THREE.Vector2(), inverse: new THREE.Matrix4(), distance: 50, strength: 1 };
  private blurred = (part: "HALVE" | "GATHER" | "MIX" | "WHOLE") => this.pass({ ...this.lens, small: this.small.texture, soft: this.soft.texture, softSize: new THREE.Vector2() }, `
    #define ${part}
    uniform sampler2D map, depth, small, soft; uniform vec2 px, softSize; uniform mat4 inverse; uniform float distance, strength;
    float z(vec2 uv){
      float d=texture2D(depth,uv).r*2.-1.;
      return -inverse[3].z/(inverse[2].w*d+inverse[3].w);
    }
    float disc(float d){ return clamp(max(0.,abs(d-distance)/d-.09)*strength,0.,strength*.62); }
    void main(){
      #ifdef GATHER
        vec4 mid=texture2D(small,vUv); float d=mid.a; mid.a=1.;
      #else
        vec4 mid=texture2D(map,vUv); float d=z(vUv);
        #ifdef HALVE
          gl_FragColor=vec4(mid.rgb/max(mid.a,.5),d); return;
        #endif
        // The LCD is composited over real video. It never takes part in the blur.
        if(mid.a<.995){ gl_FragColor=mid; return; }
      #endif
      #ifdef MIX
        // The four nearest gathered pixels, less of those that lie at another depth, or outlines would fray.
        vec2 at=vUv*softSize-.5, f=fract(at), corner=(floor(at)+.5)/softSize; vec4 sum=vec4(0.); float all=1e-5;
        for(int i=0;i<4;i++){
          vec2 o=vec2(i&1,i>>1), uv=corner+o/softSize, side=mix(1.-f,f,o);
          float k=(side.x*side.y+.001)/(.004+abs(z(uv)-d)/d);
          sum+=texture2D(soft,uv)*k; all+=k;
        }
        sum/=all;
        gl_FragColor=vec4(mix(mid.rgb,sum.rgb/max(sum.a,.001),sum.a),mid.a);
        return;
      #endif
      float own=disc(d); vec4 c=mid; float w=1.;
      float spin=6.2831*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      float reach=max(own,strength*.3);
      vec2 dir=vec2(cos(spin),sin(spin));
      for(int i=0;i<${FOCUS_SAMPLES};i++){
        float r=sqrt((float(i)+.5)/${FOCUS_SAMPLES}.)*reach;
        vec2 uv=vUv+dir*r*px;
        #ifdef GATHER
          vec4 s=texture2D(small,uv); float sd=s.a; s.a=1.;
        #else
          vec4 s=texture2D(map,uv); float sd=z(uv);
        #endif
        float sr=disc(sd);
        dir=mat2(-.737369,.675490,-.675490,-.737369)*dir; // golden angle
        // Things behind may not smear over sharper things in front of them.
        float k=smoothstep(r-1.,r+1.,sd>d?min(sr,own):sr);
        c+=s*k; w+=k;
      }
      #ifdef GATHER
        // The neighbours alone, weighted by their share of the finished pixel.
        c-=mid; float share=1.-1./w; gl_FragColor=vec4(c.rgb/max(c.a,.001)*share,share);
      #else
        c/=w; gl_FragColor=vec4(c.rgb/max(c.a,.001)*mid.a,mid.a);
      #endif
    }`);
  private half = mobile ? this.blurred("HALVE") : null;
  private near = mobile ? this.blurred("GATHER") : null;
  private focus = this.blurred(mobile ? "MIX" : "WHOLE");

  private bright = this.pass({ map: this.scene.texture }, `
    uniform sampler2D map;
    void main(){ vec4 c=texture2D(map,vUv); float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(min(c.rgb*smoothstep(1.15,2.2,l),6.),1.); }`);

  private blur = this.pass({ map: null as THREE.Texture | null, dir: new THREE.Vector2() }, `
    uniform sampler2D map; uniform vec2 dir;
    void main(){ vec3 c=vec3(0.); float w=0.;
      for(int i=-7;i<=7;i++){ float g=exp(-float(i*i)/22.); c+=texture2D(map,vUv+dir*float(i)).rgb*g; w+=g; }
      gl_FragColor=vec4(c/w,1.); }`);

  private print = this.pass({ map: this.sharp.texture, beam: this.beam.texture, shade: this.shade.texture, glow: this.glowA.texture, size: new THREE.Vector2(), shadeSize: new THREE.Vector2(), time: 0, ratio: 1 }, `
    uniform sampler2D map, shade, glow, beam; uniform vec2 size, shadeSize; uniform float time, ratio;
    float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){
      vec2 c=vUv-.5; float edge=dot(c,c);
      vec4 mid=texture2D(map,vUv); float a=mid.a;
      // The cheap zoom lens bends red and blue apart toward the corners.
      vec2 bend=c*edge*.0028;
      vec3 col=vec3(texture2D(map,vUv+bend).r,mid.g,texture2D(map,vUv-bend).b)/max(a,.001);
      float ao=0.;
      for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) ao+=texture2D(shade,vUv+vec2(x,y)*1.4/shadeSize).r;
      col*=mix(vec3(.10,.065,.05),vec3(1.),ao/9.);
      // Halation: light scattering back through the film base comes out red.
      col+=texture2D(glow,vUv).rgb*vec3(.30,.21,.15);
      float air=0.;
      for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) air+=texture2D(beam,vUv+vec2(x,y)*1.7/(shadeSize*.5)).r;
      // Only the brighter part shows as shafts; the rest would just be fog.
      col+=vec3(1.,.84,.60)*smoothstep(.45,1.25,air/9.)*.055;
      col*=1.-edge*.55;
      gl_FragColor=vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec3 p=gl_FragColor.rgb;
      p=mix(p,p*p*(3.-2.*p),.3);
      float l=dot(p,vec3(.299,.587,.114));
      p+=mix(vec3(-.004,.002,.009),vec3(.008,.002,-.008),l); // cool shadows, warm lights
      vec2 g=floor(vUv*size/ratio*1.5); float f=mod(floor(time*12.),61.);
      p+=(hash(g+f*vec2(13.,7.))-.5)*.026*(1.1-l*.7);
      gl_FragColor=vec4(clamp(p,0.,1.)*a,a);
    }`);

  constructor(private renderer: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
  }

  /** Compiles for `room` without holding up the page: all of it, or only a `part` that is about to join it. */
  prepare(room: THREE.Scene, camera: THREE.Camera, part: THREE.Object3D = room) {
    // Match the linear target used by render(), not the canvas's tone-mapped output.
    this.renderer.setRenderTarget(this.glowA);
    const ready = this.renderer.compileAsync(part, camera, room);
    this.renderer.setRenderTarget(null);
    return ready;
  }

  /** The same for the passes over the finished picture. */
  preparePasses() {
    return Promise.all(this.passes.map((material) => {
      this.quad.material = material;
      this.renderer.setRenderTarget(material === this.print ? null : this.glowA);
      const ready = this.renderer.compileAsync(this.quadScene, this.quadCamera);
      this.renderer.setRenderTarget(null);
      return ready;
    }));
  }

  /**
   * A driver only finishes a shader when something is drawn with it. All of them in
   * the first frame would freeze the page, so draw a few kinds of material at a
   * time into a single pixel and let the page breathe in between.
   */
  async warm(room: THREE.Scene, camera: THREE.Camera, sun: THREE.SpotLight, step: (share: number) => void) {
    const kinds = new Map<unknown, THREE.Material[]>();
    room.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m?.visible) return;
      const { currentProgram } = this.renderer.properties.get(m) as { currentProgram?: unknown };
      const kind = kinds.get(currentProgram) ?? [];
      if (!kind.includes(m)) kinds.set(currentProgram, [...kind, m]);
    });
    const all = [...kinds.values()].flat();
    const show = (kind: THREE.Material[]) => {
      // Back to normal before anybody else gets to see the room.
      for (const m of all) m.visible = kind.includes(m);
      this.renderer.setRenderTarget(this.scene);
      this.renderer.render(room, camera);
      this.renderer.setRenderTarget(null);
      for (const m of all) m.visible = true;
    };
    const targets = new Map([[this.occlusion, this.shade], [this.air, this.beam], [this.focus, this.sharp], [this.print, null]]);
    const steps = [
      () => { sun.shadow.needsUpdate = true; show(all.filter((m) => m.colorWrite && !m.transparent).slice(0, 1)); },
      ...[...kinds.values()].map((kind) => () => show(kind)),
      ...this.passes.map((pass) => () => this.draw(pass, targets.has(pass) ? targets.get(pass)! : this.glowA)),
    ];
    for (const [i, draw] of steps.entries()) {
      draw();
      if (i % 4 < 3 && i < steps.length - 1) continue;
      await this.drawn();
      step((i + 1) / steps.length);
    }
  }

  /** Resolves when the graphics chip has worked through everything it was given, without blocking for it. */
  async drawn() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return;
    gl.flush();
    const until = performance.now() + 3000;
    do await new Promise((r) => setTimeout(r, 4));
    while (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED && performance.now() < until);
    gl.deleteSync(sync);
  }

  private pass(values: Record<string, unknown>, main: string) {
    const material = new THREE.ShaderMaterial({
      uniforms: Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }])),
      vertexShader, fragmentShader: `varying vec2 vUv;\n${main}`, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.passes.push(material);
    return material;
  }

  get height() { return this.scene.height; }

  /** `view` is the height the lens was framed for, when the picture runs on past it. */
  setSize(width: number, height: number, view: number, ratio: number) {
    const w = Math.floor(width * ratio), h = Math.floor(height * ratio);
    this.scene.setSize(w, h);
    this.sharp.setSize(w, h);
    this.beam.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
    for (const t of [this.small, this.soft]) t.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    for (const pass of [this.half, this.near, this.focus]) {
      if (!pass) continue;
      pass.uniforms.px.value.set(1 / w, 1 / h);
      pass.uniforms.softSize.value.set(this.soft.width, this.soft.height);
      pass.uniforms.strength.value = view * ratio * 0.0075;
    }
    this.shade.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    for (const t of [this.glowA, this.glowB]) t.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
    this.occlusion.uniforms.size.value.set(this.shade.width, this.shade.height);
    this.print.uniforms.shadeSize.value.set(this.shade.width, this.shade.height);
    this.print.uniforms.size.value.set(w, h);
    this.print.uniforms.ratio.value = ratio;
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number, distance: number, sun: { light: THREE.SpotLight; cookie: THREE.Texture }, depthChanged: boolean) {
    this.renderer.setRenderTarget(this.scene);
    this.renderer.render(scene, camera);
    // Only geometry writes depth. Moving leaves, airborne dust and the LCD picture do not.
    if (depthChanged) {
      const o = this.occlusion.uniforms;
      o.inverse.value.copy(camera.projectionMatrixInverse);
      o.world.value.copy(camera.matrixWorld);
      o.sun.value.copy(sun.light.shadow.matrix);
      o.sunAt.value.copy(sun.light.position);
      o.sunPower.value = sun.light.intensity;
      o.sunDepth.value = sun.light.shadow.map?.depthTexture ?? null;
      o.cookie.value = sun.cookie;
      o.scale.value = (this.shade.height / 2) * camera.projectionMatrix.elements[5] * 1.1;
      this.draw(this.occlusion, this.shade);
    }
    const a = this.air.uniforms;
    a.inverse.value.copy(camera.projectionMatrixInverse);
    a.world.value.copy(camera.matrixWorld);
    a.sun.value.copy(sun.light.shadow.matrix);
    a.cookie.value = sun.cookie;
    a.time.value = this.still ? 0 : time % 1000;
    this.draw(this.air, this.beam);
    for (const pass of [this.half, this.near, this.focus]) {
      if (!pass) continue;
      pass.uniforms.inverse.value.copy(camera.projectionMatrixInverse);
      pass.uniforms.distance.value = distance;
    }
    if (this.half && this.near) {
      this.draw(this.half, this.small);
      this.draw(this.near, this.soft);
    }
    this.draw(this.focus, this.sharp);
    this.draw(this.bright, this.glowA);
    const u = this.blur.uniforms;
    for (const spread of [1, 2.2]) {
      u.map.value = this.glowA.texture; u.dir.value.set(spread / this.glowA.width, 0); this.draw(this.blur, this.glowB);
      u.map.value = this.glowB.texture; u.dir.value.set(0, spread / this.glowA.height); this.draw(this.blur, this.glowA);
    }
    this.print.uniforms.time.value = this.still ? 0 : time % 1000;
    this.draw(this.print, null);
  }
}
