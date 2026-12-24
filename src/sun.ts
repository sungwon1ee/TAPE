import * as THREE from "three";
import { canvas } from "./art";
import { mobile } from "./rendering";
import { SUN_RANGE } from "./shadow";

const SIZE = mobile ? 1024 : 1536;

/**
 * Late sun past a tree. Three depths of foliage, each blurred by how far it is
 * from the wall and moved by its own wind, make one moving picture of light. The
 * same picture decides where the air glows and which dust catches the light.
 */
export class Sun {
  readonly light = new THREE.SpotLight("#fff0dc", 8.4, 0, 0.42, 0.25, 0);
  readonly dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private map = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private leaves = new THREE.ShaderMaterial({
    uniforms: { near: { value: null }, mid: { value: null }, far: { value: null }, time: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D near, mid, far; uniform float time;
      // A gust crosses the tree; twigs lag behind boughs and leaves tremble on top.
      vec2 wind(vec2 p,float depth){
        float gust=.55+.45*sin(time*.23+p.x*1.7)*sin(time*.11+1.3);
        vec2 bough=vec2(sin(time*.62+depth*2.1),.6*sin(time*.47+depth*3.7+.8));
        vec2 twig=vec2(sin(time*1.7+p.y*9.+depth*5.),cos(time*1.45+p.x*11.+depth*4.));
        vec2 leaf=vec2(sin(time*4.3+p.y*47.+p.x*31.),cos(time*3.9+p.x*53.-p.y*29.));
        return (bough*.0075+twig*.0026*gust+leaf*.0007*gust)*mix(1.,.6,depth);
      }
      void main(){
        float a=texture2D(near,vUv+wind(vUv,0.)).r, b=texture2D(mid,vUv+wind(vUv,.5)).r, c=texture2D(far,vUv+wind(vUv,1.)).r;
        // The camcorder, its LCD and the desk before them stay in clear sun.
        vec2 q=(vUv-vec2(.60,.40))/vec2(.26,.23); float clear=smoothstep(.55,1.25,length(q));
        float light=(1.-a*.93*clear)*(1.-b*.86*clear)*(1.-c*.62*mix(.35,1.,clear));
        gl_FragColor=vec4(vec3(light),1.);
      }`,
    depthTest: false, depthWrite: false,
  });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.leaves);
  private quadCamera = new THREE.Camera();
  private still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor() {
    this.growLeaves();
    this.quad.frustumCulled = false;
    const l = this.light;
    // From the side, so the shafts run across the view instead of along it.
    l.position.set(-88, 64, 27);
    l.target.position.set(2, 1, -4);
    l.map = this.map.texture;
    l.castShadow = true;
    const size = mobile ? 2560 : 3072;
    l.shadow.mapSize.set(size, size);
    l.shadow.autoUpdate = false;
    l.shadow.camera.near = SUN_RANGE.near;
    l.shadow.camera.far = SUN_RANGE.far;
    l.shadow.bias = -0.00012;
    l.shadow.normalBias = 0.05;

    const N = 9000, at = new Float32Array(N * 3), seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      at.set([(Math.random() - 0.5) * 64, Math.random() * 30 - 3.8, Math.random() * 66 - 26], i * 3);
      seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(at, 3));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 4));
    this.dust = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, sun: { value: l.shadow.matrix }, cookie: { value: this.map.texture }, height: { value: 800 }, focus: { value: 50 } },
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float time, height, focus; uniform mat4 sun; uniform sampler2D cookie;
        varying float glow, fibre, turn;
        // One slow body of air: neighbours are carried together, never each on its own path.
        vec3 flow(vec3 p,float t){ return vec3(
          sin(p.y*.21+t*.11)+.5*sin(p.z*.37-t*.17+p.y*.13), .6*sin(p.x*.19-t*.09)+.4*cos(p.z*.29+t*.13), cos(p.x*.23+t*.10)+.5*sin(p.y*.33+t*.15)); }
        void main(){
          vec3 p=position; float t=time;
          p.x+=t*.10; p.y-=t*(.012+.03*seed.x);
          p=mod(p-vec3(-32.,-3.8,-26.),vec3(64.,30.,66.))+vec3(-32.,-3.8,-26.);
          p+=flow(p,t)*1.5; p+=flow(p*2.7+9.,t*1.6)*.22;
          vec4 s=sun*vec4(p,1.); vec2 uv=s.xy/s.w;
          float lit=smoothstep(.15,.9,texture2D(cookie,uv).g)*step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
          vec4 v=modelViewMatrix*vec4(p,1.); float d=-v.z, px=height*.5*projectionMatrix[1][1]/d;
          // Nearly all of it is finer than a pixel; a few specks are lint.
          fibre=step(.985,seed.w);
          float grain=mix(.008,.027,pow(seed.y,4.))*px*(1.+fibre*5.);
          float size=max(2.,grain*1.6+abs(d-focus)/d*height*.006);
          // The same light spread over a wider blur: far from focus a speck all but vanishes.
          float energy=min(1.,grain*grain*(fibre>.5?.25:3.)/(size*size));
          turn=seed.z*6.28+t*(.1+.35*seed.x);
          float flat_=pow(abs(sin(turn*1.3+seed.y*30.)),10.);
          glow=.55*lit*energy*(.7+.9*seed.x+2.6*flat_*step(.8,seed.z))*smoothstep(9.,24.,d);
          gl_PointSize=size; gl_Position=projectionMatrix*v;
        }`,
      fragmentShader: /* glsl */ `
        varying float glow, fibre, turn;
        void main(){
          if(glow<.002) discard;
          vec2 q=(gl_PointCoord-.5)*2.; float a=exp(-dot(q,q)*3.2);
          if(fibre>.5){ float c=cos(turn),s=sin(turn); q=mat2(c,-s,s,c)*q; q.y+=.35*q.x*q.x-.1; a=exp(-q.y*q.y*55.)*smoothstep(.9,.5,abs(q.x)); }
          gl_FragColor=vec4(vec3(1.,.93,.80)*glow*a*(1.-smoothstep(.8,1.,length((gl_PointCoord-.5)*2.))),0.);
        }`,
      transparent: true, depthWrite: false,
      // Adds light but leaves alpha alone, so no speck can land on the video.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.dust.frustumCulled = false;
  }

  private growLeaves() {
    const K = SIZE / 512;
    // Averages the picture over a disc, exactly what the width of the sun does to a shadow.
    const soften = (from: HTMLCanvasElement, radius: number) => {
      const [to, x] = canvas(SIZE, SIZE);
      x.globalCompositeOperation = "lighter";
      const n = 60;
      for (let i = 0; i < n; i++) {
        const a = i * 2.4, r = Math.sqrt((i + 0.5) / n) * radius * K;
        x.globalAlpha = 1 / n + 0.0012;
        x.drawImage(from, Math.cos(a) * r, Math.sin(a) * r);
      }
      return to;
    };
    const R = Math.random;
    /** One leaf turned at random in space: it lets a little light through, its veins do not. */
    const leaf = (x: CanvasRenderingContext2D, px: number, py: number, angle: number, l: number) => {
      const turned = 0.22 + 0.78 * Math.abs(Math.cos(R() * 2.4 - 0.9)), w = l * 0.27, bow = (R() - 0.5) * 0.3 * l;
      x.save();
      x.translate(px, py);
      x.rotate(angle);
      x.strokeStyle = "#fff";
      x.lineCap = "round";
      x.lineWidth = l * 0.028;
      x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * 0.1, 0, l * 0.18, bow * 0.1); x.stroke();
      x.translate(l * 0.18, bow * 0.1);
      x.scale(1, turned);
      const edge = (side: number) => {
        // Widest a third of the way along, drawn out to a point, faintly toothed.
        for (let i = 1; i <= 26; i++) {
          const t = side > 0 ? i / 26 : 1 - i / 26;
          const half = w * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.86) * (i % 2 ? 1 : 0.955);
          x.lineTo(t * l, bow * t * t + side * half);
        }
      };
      x.beginPath(); x.moveTo(0, 0); edge(1); edge(-1); x.closePath();
      x.fillStyle = "rgb(214,214,214)";
      x.fill();
      x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * 0.5, bow * 0.1, l, bow); x.stroke();
      x.lineWidth = l * 0.011;
      for (let i = 1; i < 7; i++) for (const s of [-1, 1]) {
        const t = i / 7.6;
        x.beginPath(); x.moveTo(t * l, bow * t * t); x.quadraticCurveTo(t * l + l * 0.07, bow * t * t + s * w * 0.4, t * l + l * 0.14, bow * t * t + s * w * 0.74 * Math.sin(Math.PI * Math.pow(t, 0.72))); x.stroke();
      }
      x.restore();
    };
    /** A shoot bends towards the light and carries leaves in turn left and right. */
    const shoot = (x: CanvasRenderingContext2D, px: number, py: number, a: number, steps: number, thick: number, l: number, forks: number) => {
      const curl = (R() - 0.5) * 0.09;
      for (let i = 0; i < steps; i++) {
        const step = l * (0.36 + R() * 0.16), nx = px + Math.cos(a) * step, ny = py + Math.sin(a) * step, left = 1 - i / steps;
        x.strokeStyle = "#fff"; x.lineCap = "round"; x.lineWidth = Math.max(0.5 * K, thick * left);
        x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke();
        const side = i % 2 ? 1 : -1;
        if (forks > 0 && i > 1 && R() < 0.42) shoot(x, nx, ny, a + side * (0.55 + R() * 0.4), Math.ceil(steps * (0.35 + left * 0.35)), thick * 0.55, l * 0.94, forks - 1);
        else if (i > 0) leaf(x, nx, ny, a + side * (0.55 + R() * 0.55), l * (0.72 + R() * 0.4));
        px = nx; py = ny; a += curl + (R() - 0.5) * 0.2;
      }
      leaf(x, px, py, a, l * 0.85);
    };
    const layer = (radius: number, draw: (x: CanvasRenderingContext2D) => void) => {
      const [c, x] = canvas(SIZE, SIZE);
      x.fillStyle = "#000";
      x.fillRect(0, 0, SIZE, SIZE);
      draw(x);
      const t = new THREE.CanvasTexture(soften(c, radius));
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      return t;
    };
    const u = this.leaves.uniforms;
    // Positions are in the light's own picture, 512 across; the wall is its left half.
    u.near.value = layer(1.5, (x) => {
      shoot(x, -8 * K, 118 * K, 0.42, 12, 3 * K, 27 * K, 2);
      shoot(x, 232 * K, -12 * K, 1.95, 7, 2.4 * K, 25 * K, 1);
    });
    u.mid.value = layer(4.5, (x) => {
      shoot(x, -10 * K, 262 * K, -0.2, 11, 3 * K, 24 * K, 2);
      shoot(x, 330 * K, -14 * K, 2.2, 10, 3 * K, 24 * K, 2);
      shoot(x, 60 * K, 530 * K, -0.75, 9, 3 * K, 24 * K, 2);
      shoot(x, 520 * K, 120 * K, 2.8, 7, 3 * K, 24 * K, 1);
    });
    // The crown of the tree: gaps between far leaves turn into round spots of sun.
    u.far.value = layer(12, (x) => {
      for (let i = 0; i < 30; i++) shoot(x, R() * SIZE, R() * SIZE, R() * 6.3, 5, 2 * K, 26 * K, 1);
    });
  }

  private lastWind = -Infinity;

  /** Only the leaves move. The light and its depth map stay put as the tree sways. */
  render(renderer: THREE.WebGLRenderer, now: number, refresh: boolean) {
    if (!refresh && (this.still || now - this.lastWind < 1000 / 20 - 1)) return;
    this.lastWind = now;
    this.leaves.uniforms.time.value = this.still ? 0 : (now / 1000) % 5000;
    renderer.setRenderTarget(this.map);
    renderer.render(this.quad, this.quadCamera);
    renderer.setRenderTarget(null);
  }

  /** Starts on the shader of the leaves along with everybody else's. */
  prepare(renderer: THREE.WebGLRenderer) {
    renderer.setRenderTarget(this.map);
    const ready = renderer.compileAsync(this.quad, this.quadCamera);
    renderer.setRenderTarget(null);
    return ready;
  }

  update(time: number, focus: number, height: number) {
    const u = this.dust.material.uniforms;
    u.focus.value = focus;
    u.height.value = height;
    if (this.still) return;
    u.time.value = time;
  }

  get cookie() { return this.map.texture; }
}

/**
 * What the camcorder reflects. Metal has no colour of its own to speak of, so this
 * has to look like a lived-in room: a tall window with bars, dark furniture, a
 * doorway and a wooden floor. A plain grey room would turn steel into grey plastic.
 */
export function roomScene() {
  const s = new THREE.Scene();
  const panel = (w: number, h: number, color: string, power: number, p: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...p); m.lookAt(0, 0, 0); s.add(m);
  };
  s.add(new THREE.Mesh(new THREE.BoxGeometry(30, 16, 30), new THREE.MeshBasicMaterial({ color: "#4d4944", side: THREE.BackSide })));
  panel(30, 30, "#b3afa8", 0.8, [0, 7.9, 0.01]);
  panel(30, 30, "#a88a62", 0.5, [0, -7.9, 0.01]);
  // The window: four panes, brighter where the sky is.
  for (const x of [-1.9, 1.9]) for (const y of [-0.6, 2.6]) panel(3.4, 2.9, y > 0 ? "#fff8ee" : "#f3e6cf", y > 0 ? 16 : 9, [-12 + x * 0.6, 3 + y, 9 + x]);
  panel(5, 6, "#c3cfe0", 1.6, [13, 3, 6]);
  panel(9, 1.2, "#ffe2b8", 3, [4, 6.5, -11]);
  // Behind the viewer: a pale curtain, a doorway into the dark, shelves, and a lamp.
  panel(2.6, 11, "#fff1da", 2.6, [-5.4, 1, 13.5]);
  panel(4.2, 11, "#0b0908", 1, [1.6, -1, 13.8]);
  panel(1.1, 11, "#efe6d6", 1.5, [4.6, 0, 13.4]);
  for (let i = 0; i < 4; i++) panel(5.5, 1.5, "#120e0b", 1, [9.8, -3.6 + i * 2.6, 10.6]);
  panel(1.3, 1.3, "#ffd9a0", 9, [8, 1.4, 10]);
  panel(3, 12, "#16120e", 1, [-13.6, 0, 1]);
  return s;
}
