import * as THREE from "three";
import { daylight, Surroundings } from "./window";

/**
 * The front of the zoom lens. Behind the first surface there is no geometry: each
 * pixel follows its own ray through the glass, past the inner elements and their
 * black retaining rings, down to the iris. Every element sends back its own image
 * of the window in the colour of its coating, some upright, some inverted, and
 * they slide against each other as the camera moves, as in a real lens.
 *
 * Local +Z points out of the lens; z = 0 is where the front glass meets its ring.
 */
export const APERTURE = 1.64;
const CURVE = 3, DOME = CURVE - Math.sqrt(CURVE * CURVE - APERTURE * APERTURE);

// Vertex depth, radius of curvature (negative: hollow towards us), clear radius, coating, strength.
const ELEMENTS: [z: number, curve: number, clear: number, coat: [number, number, number], strength: number][] = [
  [-0.12, 3.1, 1.58, [1.0, 0.32, 0.78], 0.007],
  [-0.4, 2.2, 1.47, [0.3, 1.0, 0.62], 0.007],
  [-0.85, -6.5, 1.33, [1.0, 0.62, 0.26], 0.008],
  [-1.55, -2.6, 1.05, [0.46, 0.42, 1.0], 0.012],
  [-2.15, 1.5, 0.88, [0.35, 0.95, 0.9], 0.008],
];
const IRIS = -2.75;

const f = (n: number) => n.toFixed(4);
const list = (type: string, name: string, values: string[]) => `const ${type} ${name}[${values.length}]=${type}[${values.length}](${values.join(",")});`;

export class LensGlass {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private room = new Surroundings(daylight(30));

  constructor() {
    const g = new THREE.SphereGeometry(CURVE, 96, 32, 0, Math.PI * 2, 0, Math.asin(APERTURE / CURVE));
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, DOME - CURVE);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { room: { value: this.room.texture }, key: { value: new THREE.Vector2(0.7, 0.7) } },
      vertexShader: "varying vec3 p, eye; varying mat3 turn; void main(){ p=position; eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz; turn=mat3(modelMatrix); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: /* glsl */ `
        varying vec3 p, eye; varying mat3 turn;
        uniform samplerCube room; uniform vec2 key;
        const int N=${ELEMENTS.length};
        ${list("float", "Z", ELEMENTS.map((e) => f(e[0])))}
        ${list("float", "C", ELEMENTS.map((e) => f(e[1])))}
        ${list("float", "A", ELEMENTS.map((e) => f(e[2])))}
        ${list("vec3", "COAT", ELEMENTS.map((e) => `vec3(${e[3].map(f).join(",")})`))}
        ${list("float", "K", ELEMENTS.map((e) => f(e[4])))}
        const vec3 FRONT=vec3(0.,0.,${f(DOME - CURVE)});
        float lod;
        vec3 see(vec3 d){ return textureLod(room,turn*d,lod).rgb; }
        // Distance to a surface through (0,0,z), taking the cap that faces us.
        float hit(vec3 o,vec3 d,float z,float c){
          vec3 q=o-vec3(0.,0.,z-c); float b=dot(q,d), h=b*b-dot(q,q)+c*c;
          return h<0. ? (z-o.z)/d.z : -b-sign(c)*sqrt(h);
        }
        // Satin black metal turned on a lathe: it only shines across the light.
        vec3 turned(vec2 q,float rad,float z){
          float across=dot(q/rad,key), w=fwidth(rad)*110.;
          float groove=1.-.35*(.5+.5*sin(rad*110.))*smoothstep(.8,.2,w);
          return vec3(1.,.95,.88)*(.007+.05*pow(abs(across),7.)+.014*max(0.,-across))*groove*exp(z*.42);
        }
        void main(){
          vec3 v=normalize(p-eye), n=normalize(p-FRONT);
          lod=.9+max(0.,log2(length(p-eye)/22.));
          float facing=max(0.,-dot(v,n)), side=1.-facing;
          // The outer coating turns from blue towards rose at a glancing angle.
          vec3 col=see(reflect(v,n))*(mix(vec3(.5,.68,1.),vec3(1.,.62,.86),smoothstep(.0,.45,side))*.013+.85*pow(side,5.));
          vec3 o=p, d=refract(v,n,1./1.6); bool open=true; float past=1.;
          for(int i=0;i<N;i++){
            float t=hit(o,d,Z[i],C[i]); vec3 q=o+d*t; float rad=length(q.xy), w=max(fwidth(rad),.002);
            float ring=smoothstep(A[i]-w,A[i]+w,rad);
            // A bright hair where the bevel of the ring catches light.
            float across=max(0.,dot(q.xy/max(rad,.001),key));
            col+=past*vec3(.9,.95,1.)*exp(-pow((rad-A[i]-.012)/(.010+w),2.))*(.012+.10*pow(across,5.))*exp(Z[i]*.4);
            if(ring>0.) col+=past*ring*turned(q.xy,rad,Z[i]);
            past*=1.-ring;
            if(past<=0.) break;
            vec3 m=normalize(q-vec3(0.,0.,Z[i]-C[i]))*sign(C[i]), r=reflect(d,m);
            // Back out through the front glass, unless the barrel is in the way.
            vec3 a=q-FRONT; float b=dot(a,r), h=b*b-dot(a,a)+${f(CURVE * CURVE)};
            vec3 e=q+r*(-b+sqrt(max(h,0.))), x=refract(r,-normalize(e-FRONT),1.6);
            float free=smoothstep(${f(APERTURE)},${f(APERTURE - 0.08)},length(e.xy))*step(0.,r.z)*step(.01,dot(x,x));
            if(free>0.) col+=past*free*see(x)*COAT[i]*K[i];
          }
          if(past>0.){
            vec2 q=(o+d*((${f(IRIS)}-o.z)/d.z)).xy; float rad=length(q), a=atan(q.y,q.x)+.3;
            float w=max(fwidth(q.x)+fwidth(q.y),.002);
            float hole=rad*cos(mod(a,1.0472)-.5236)-.43;
            float blade=floor((a+1.1*smoothstep(.4,.9,rad))/1.0472);
            vec3 metal=vec3(.80,.86,1.)*(.010+.020*pow(abs(sin(blade*1.9+.7)),3.))+vec3(.02)*exp(-abs(hole)*45.);
            // Past the iris only the sensor's filter gives anything back.
            vec3 deep=vec3(.010,.003,.007)*smoothstep(.5,.0,length(q-key*.12));
            col+=past*mix(deep,metal,smoothstep(-w,w,hole));
          }
          gl_FragColor=vec4(col,1.);
        }`,
    }));
    this.mesh.rotation.y = Math.PI;
    this.mesh.raycast = () => {};
  }

  /** Photographs what stands in front of the lens. */
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[]) {
    const at = this.mesh.localToWorld(new THREE.Vector3(0, 0, DOME));
    // Up and to the side of whoever is looking into the lens, clear of the poster.
    const way = new THREE.Vector3(0.62, 0.5, 0.6).normalize(), w = this.room.window;
    this.mesh.localToWorld(w.position.copy(way).multiplyScalar(29));
    w.scale.setScalar(0.62);
    w.lookAt(at);
    this.room.capture(renderer, scene, at, hide);
    this.mesh.material.uniforms.key.value.set(way.x, way.y).normalize();
  }
}
