import * as THREE from "three";
import { canvas } from "./art";
import { CHARACTERS } from "./osd";
import { ROOM } from "./room";
import { daylight, Surroundings } from "./window";

/** Size of the whole pane, and where the picture's centre sits on it, in cm. */
type Pane = { width: number; height: number; x: number; y: number };

/**
 * The glass over the LCD. It really reflects the room, photographed from where
 * the panel stands, and carries a trace of grease and dust, a little sun and the
 * soft shadow of the rim. The pane is wider than the picture, so one reflection
 * runs across the black border too. Colour is premultiplied: what is left of
 * alpha lets the picture through.
 */
export class Glass {
  // The glass samples only the 128px and 8px mip levels. One extra level softens fine edges.
  private room = new Surroundings(daylight(5), 256);
  /** Replaces the canvas, so the player behind it shows through the glass. */
  readonly window: THREE.ShaderMaterial;
  /** The same glass laid over the camera's own pictures. */
  readonly sheet: THREE.Mesh;
  /** The rest of the pane, around the picture. */
  readonly border: THREE.Mesh;

  constructor(width: number, height: number, pane: Pane, sun: THREE.SpotLight, cookie: THREE.Texture, osd: THREE.Texture, blank: { value: number }) {
    const uniforms = {
      room: { value: this.room.texture }, at: { value: new THREE.Vector3() }, low: { value: ROOM.min }, high: { value: ROOM.max },
      osd: { value: osd }, blank, time: { value: 0 }, marks: { value: marks() }, sun: { value: sun.shadow.matrix }, cookie: { value: cookie }, from: { value: sun.position },
      size: { value: new THREE.Vector2(pane.width, pane.height) }, picture: { value: new THREE.Vector4(pane.x, pane.y, width / 2, height / 2) },
    };
    const make = (part: "WINDOW" | "SHEET" | "BORDER", extra: THREE.ShaderMaterialParameters) => new THREE.ShaderMaterial({
      uniforms, ...extra, defines: { [part]: "" },
      vertexShader: /* glsl */ `
        uniform vec4 picture; varying vec2 cm; varying vec3 p, n, r, u;
        void main(){
          cm=position.xy;
          #ifndef BORDER
            cm+=picture.xy;
          #endif
          vec4 w=modelMatrix*vec4(position,1.); p=w.xyz; mat3 m=mat3(modelMatrix);
          r=normalize(m[0]); u=normalize(m[1]); n=normalize(m[2]); gl_Position=projectionMatrix*viewMatrix*w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 cm; varying vec3 p, n, r, u;
        uniform samplerCube room; uniform sampler2D marks, cookie; uniform vec3 at, low, high, from; uniform mat4 sun; uniform vec2 size; uniform vec4 picture;
        #ifdef WINDOW
          uniform sampler2D osd; uniform float time, blank;
          ${CHARACTERS}
        #endif
        void main(){
          vec2 inside=picture.zw-abs(cm-picture.xy);
          #ifdef BORDER
            if(min(inside.x,inside.y)>0.) discard;
          #endif
          vec2 c=cm/size; vec3 v=normalize(p-cameraPosition);
          // Never perfectly flat: a slight bow, and a slower ripple along it.
          vec2 bow=c*.15+.006*vec2(sin(c.y*7.+1.),sin(c.x*6.+c.y*3.));
          vec3 bent=normalize(n+r*bow.x+u*bow.y);
          float facing=max(0.,-dot(v,bent));
          vec3 d=reflect(v,bent);
          vec3 k=max((low-p)/d,(high-p)/d); float t=min(k.x,min(k.y,k.z));
          vec3 to=normalize(p+d*t-at);
          // The eye is focused on the picture, so the room behind it stays a little soft.
          vec3 sx=normalize(cross(to,vec3(.01,1.,.02))), sy=cross(to,sx), seen=vec3(0.);
          for(int i=0;i<16;i++){ float q=sqrt((float(i)+.5)/16.)*.03, a=float(i)*2.39996; seen+=textureLod(room,to+sx*cos(a)*q+sy*sin(a)*q,1.).rgb; }
          seen/=16.;
          vec3 haze=textureLod(room,to,5.).rgb;
          vec2 mark=texture2D(marks,c+.5).rg; // grease, dust
          float fresnel=.045+.95*pow(1.-facing,5.);
          vec4 s=sun*vec4(p,1.); vec2 q=s.xy/s.w; vec3 l=normalize(from-p);
          float lit=smoothstep(.15,.9,texture2D(cookie,q).g)*max(0.,dot(n,l));
          // Grease takes the edge off the reflection and spreads it; it has no light of its own.
          vec3 light=mix(seen,haze,.12+mark.r*.5)*fresnel*1.7+haze*(mark.r*.022+mark.g*.05)
            +vec3(1.,.86,.64)*lit*(.012+mark.r*.02+mark.g*.16);
          // The rim shades the glass a little, and an old panel dims from the side.
          vec2 e=size*.5-abs(cm);
          float dark=.4*exp(-e.x*5.)+(cm.y>0.?.5:.22)*exp(-e.y*5.)+.5*pow(1.-facing,2.)+.05;
          #ifndef BORDER
            dark+=.3*exp(-min(inside.x,inside.y)*16.); // the picture lies just under the glass
          #endif
          float keep=1.-clamp(dark,0.,.8), top=max(light.r,max(light.g,light.b)), a=1.-exp(-top);
          vec3 under=vec3(0.); float through=1.;
          #ifdef WINDOW
            // YouTube shows through from behind the canvas, so the characters go on here.
            vec2 uv=(cm-picture.xy)/(picture.zw*2.)+.5; float edge; vec3 tint, ink=characters(osd,uv,time,.0006,edge,tint);
            edge=min(1.,edge*1.5); // footage can be white, and the characters must still read
            under=tint*ink*(.9+.1*sin(uv.y*480.*3.14159)); through=(1.-blank)*(1.-edge)*(1.-max(ink.r,max(ink.g,ink.b)));
          #endif
          gl_FragColor=vec4(under*keep*(1.-a)+light/max(top,1e-4)*a, 1.-keep*(1.-a)*through);
        }`,
    });
    const over: THREE.ShaderMaterialParameters = {
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    };
    this.window = make("WINDOW", { blending: THREE.NoBlending });
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, height), make("SHEET", over));
    this.border = new THREE.Mesh(new THREE.PlaneGeometry(pane.width, pane.height), make("BORDER", over));
    this.sheet.raycast = this.border.raycast = () => {};
  }

  /** Photographs the room from the panel, without the camcorder itself. */
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, normal: THREE.Vector3, hide: THREE.Object3D[]) {
    const side = new THREE.Vector3(0, 1, 0).cross(normal).normalize(), w = this.room.window;
    w.position.copy(at).addScaledVector(normal, 60).addScaledVector(side, -19).add(new THREE.Vector3(0, 19, 0));
    w.lookAt(at);
    w.rotateZ(-0.05);
    this.room.capture(renderer, scene, at, hide);
    this.window.uniforms.at.value.copy(at);
  }
}

/** Red: grease left by hands, in soft uneven patches. Green: dust and a few hairlines. */
function marks() {
  const [c, x] = canvas(1024, 768), R = Math.random;
  x.fillStyle = "#000";
  x.fillRect(0, 0, 1024, 768);
  x.globalCompositeOperation = "lighter";
  const patch = (px: number, py: number, r: number, a: number) => {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(255,0,0,${a})`); g.addColorStop(0.5, `rgba(255,0,0,${a * 0.45})`); g.addColorStop(1, "rgba(255,0,0,0)");
    x.save(); x.translate(px, py); x.rotate(R() * 6.3); x.scale(1, 0.45 + R() * 0.55); x.fillStyle = g; x.fillRect(-r, -r, r * 2, r * 2); x.restore();
  };
  for (let i = 0; i < 46; i++) patch(R() * 1024, R() * 768, 60 + R() * 170, 0.03 + R() * 0.05);
  // Fingers land near the edges, where the panel is held.
  for (const [px, py] of [[930, 600], [968, 505], [60, 690]]) for (let i = 0; i < 7; i++) patch(px + (R() - 0.5) * 44, py + (R() - 0.5) * 60, 18 + R() * 26, 0.07);
  for (let i = 0; i < 420; i++) {
    x.fillStyle = `rgba(0,255,0,${0.12 + R() * R() * 0.75})`;
    x.beginPath(); x.arc(R() * 1024, R() * 768, 0.4 + R() * R() * 1.1, 0, 7); x.fill();
  }
  for (let i = 0; i < 9; i++) {
    const a = R() * 1024, b = R() * 768, turn = R() * 6.3, l = 12 + R() * 40;
    x.lineWidth = 0.6; x.strokeStyle = `rgba(0,255,0,${0.05 + R() * 0.12})`;
    x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo(a + Math.cos(turn) * l * 0.5 + R() * 5, b + Math.sin(turn) * l * 0.5 + R() * 5, a + Math.cos(turn) * l, b + Math.sin(turn) * l); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}
