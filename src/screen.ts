import * as THREE from "three";
import { canvas } from "./art";
import { CHARACTERS, generate, type Line } from "./osd";
import { STATIC } from "./static";

export type Picture = "off" | "blue" | "camera" | "snow";

const TONES: Record<Picture, THREE.Color> = { off: new THREE.Color(0, 0, 0), blue: new THREE.Color(0.02, 0.06, 0.6), camera: new THREE.Color(0.5, 0.45, 0.35), snow: new THREE.Color(0.24, 0.25, 0.28) };

/** Seconds of black between the noise and a clip. The real machine cuts, black, then picture; nothing fades. */
const BLANK = 0.13;

/** What the LCD shows whenever it is not showing YouTube. */
export class Screen {
  readonly feed = new THREE.WebGLRenderTarget(640, 480, { type: THREE.HalfFloatType, samples: 2 });
  readonly material: THREE.ShaderMaterial;
  picture: Picture = "off";
  private c = canvas(640, 480);
  /** Characters, also laid over YouTube by the glass. */
  readonly osd: THREE.CanvasTexture;
  /** 1 while the panel stays black just before a clip; the glass draws it over YouTube. */
  readonly blank = { value: 0 };
  private video = false;
  /** Seconds since the clip began to show. */
  private since = 0;
  private printed = "";

  constructor() {
    this.osd = new THREE.CanvasTexture(this.c[0]);
    this.osd.generateMipmaps = false;
    this.osd.minFilter = THREE.LinearFilter;
    generate(this.c[1], []);
    this.material = new THREE.ShaderMaterial({
      uniforms: { feed: { value: this.feed.texture }, osd: { value: this.osd }, mode: { value: 0 }, time: { value: 0 }, light: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform sampler2D feed, osd; uniform float mode, time, light;
        float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        ${CHARACTERS}
        ${STATIC}
        void main(){
          vec2 uv=vUv; vec3 col=vec3(.004);
          float line=floor(uv.y*240.);
          if(mode>2.5){ col=tape(uv,time); }
          else if(mode>1.5){
            float w=(hash(vec2(line,floor(time*30.)))-.5)*.0016;
            vec2 u=uv+vec2(w,0.);
            col=vec3(texture2D(feed,u+vec2(.0022,0.)).r,texture2D(feed,u).g,texture2D(feed,u-vec2(.0022,0.)).b);
            col=col*1.05+(hash(uv*vec2(640.,480.)+time)-.5)*.035;
          } else if(mode>.5){ col=vec3(.008,.03,.34)+(hash(floor(uv*vec2(320.,240.))+floor(time*30.))-.5)*vec3(.004,.006,.03); }
          float edge; vec3 tint, ink=characters(osd,uv,time,mode>2.5?.0016:.0006,edge,tint);
          col=mix(col*(1.-edge),tint,ink);
          col*=.9+.1*sin(uv.y*480.*3.14159);
          vec2 q=uv-vec2(.5,.42); col*=1.05-.5*dot(q,q); // one small tube lights the panel from below
          gl_FragColor=vec4(mix(vec3(.004,.005,.006),max(col,0.),light),1.);
          #include <colorspace_fragment>
        }`,
    });
  }

  /** Backlight eases in, the way a cold-cathode tube does. */
  update(time: number, dt: number, video: boolean) {
    const u = this.material.uniforms;
    u.time.value = time % 1000;
    // Only noise needs the gap: back from a short pause the picture is there at once.
    if (video && !this.video) this.since = u.mode.value === 3 ? 0 : BLANK;
    else this.since += dt;
    this.blank.value = video && this.since < BLANK ? 1 : 0;
    if (!video) u.mode.value = { off: 0, blue: 1, camera: 2, snow: 3 }[this.picture];
    this.video = video;
    u.light.value += ((this.picture === "off" ? 0 : 1) - u.light.value) * Math.min(1, dt * (this.picture === "off" ? 14 : 5));
  }

  /** The light the panel gives off. */
  get tone() { return TONES[this.picture]; }

  /** Puts characters over the picture. */
  print(lines: Line[]) {
    const now = JSON.stringify(lines);
    if (now === this.printed) return;
    this.printed = now;
    generate(this.c[1], lines);
    this.osd.needsUpdate = true;
  }
}
