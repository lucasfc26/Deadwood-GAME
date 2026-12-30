import * as THREE from 'three';
import type { Engine } from '../engine/engine';

export const NOISE = `float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ return vn(p)*.5+vn(p*2.03+3.1)*.25+vn(p*4.1+7.7)*.15+vn(p*8.3+1.3)*.1; }`;

/** One of the flat-topped rocks on the horizon: height 0..1 at `x`. */
export const BUTTE = `float butte(float x,float seed,float dens){ float i=floor(x), f=fract(x), r=h1(vec2(i,seed)), w=.2+.26*h1(vec2(i,seed+3.)); if(r>dens) return 0.;
  float e=abs(f-.5)+(vn(vec2(x*26.,seed))-.5)*.035, top=.45+.55*h1(vec2(i,seed+7.)); float a=1.-smoothstep(w-.055,w-.02,e), b=1.-smoothstep(w*.5-.05,w*.5-.02,e), skirt=max(0.,1.-max(e-w,0.)*5.)*.3; return max(max(a*top*.72,b*top),skirt*top)+(vn(vec2(x*60.,seed+9.))-.5)*.02*a; }`;

/** Sunset sky with painted clouds and three ranks of mesas, drawn behind everything. */
export function makeSky(engine: Engine, sun: THREE.Vector3): { mesh: THREE.Mesh; time: { value: number }; dispose(): void } {
  const time = { value: 0 };
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NoBlending,
    uniforms: { uVP: engine.vp, uEye: engine.eye, uSun: { value: sun.clone().normalize() }, uT: time },
    vertexShader: 'precision highp float; in vec3 position; uniform mat4 uVP; uniform vec4 uEye; out vec3 vD; void main(){ vD=position; gl_Position=uVP*vec4(uEye.xyz+position*40.,1.); }',
    fragmentShader: `precision highp float; in vec3 vD; out vec4 o; uniform vec3 uSun; uniform float uT; ${NOISE}
${BUTTE}
void main(){
  vec3 d=normalize(vD); float y=d.y, s=max(dot(d,uSun),0.), a=atan(d.x,-d.z);
  vec3 low=vec3(.99,.66,.36), mid=vec3(.90,.47,.35), high=vec3(.50,.36,.50), top=vec3(.17,.22,.42);
  vec3 c=mix(low,mid,smoothstep(.0,.15,y)); c=mix(c,high,smoothstep(.1,.36,y)); c=mix(c,top,smoothstep(.3,.75,y));
  c+=vec3(1.,.55,.2)*pow(s,8.)*.12;
  vec2 q=vec2(a*2.1+uT*.0035,y*8.5); float n=fbm(q*vec2(1.,1.6)+4.), n2=fbm(q*vec2(1.,1.6)+4.+vec2(.05,-.28));
  float m=smoothstep(.47,.66,n)*smoothstep(.05,.16,y)*(1.-smoothstep(.45,.75,y)); float under=clamp((n-n2)*4.+.55,0.,1.);
  c=mix(c,mix(vec3(.60,.38,.47),vec3(1.,.72,.46),under)+vec3(.25,.16,.06)*pow(s,6.),m*.85);
  c+=vec3(1.,.80,.45)*(pow(s,90.)*.28+pow(s,700.)*.5); c=mix(c,vec3(1.,.96,.80),smoothstep(.99935,.9996,s));
  for(int i=0;i<3;i++){ float k=float(i), sc=2.6-k*.55, x=a*sc+k*7.3+2.2; float h=(.10-.018*k)*butte(x,k*11.+2.,.62+.1*k)+.012+.01*fbm(vec2(x*3.,k)); float g=smoothstep(h+.0012,h-.0012,y);
    float lit=clamp(.5+(butte(x-.02,k*11.+2.,.62+.1*k)-butte(x+.02,k*11.+2.,.62+.1*k))*1.2,0.,1.); vec3 rock=mix(vec3(.50,.27,.30),vec3(.86,.44,.28),lit)*(.9+.2*vn(vec2(x*40.,y*160.))); float haze=.68-.17*k; vec3 mc=mix(rock,mix(low,vec3(1.,.62,.36),.4),clamp(haze+smoothstep(.05,.0,y)*.2+pow(s,10.)*.25,0.,1.)); c=mix(c,mc,g); }
  o=vec4(c,1.);
}`,
  });
  const g = new THREE.SphereGeometry(1, 24, 16);
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = -20;
  return { mesh, time, dispose() { g.dispose(); material.dispose(); } };
}

/** Floating motes and slow banks of dust that catch the light. Positions are pure functions of time. */
export function makeDust(engine: Engine, box: THREE.Box3): { mesh: THREE.Mesh; time: { value: number }; dispose(): void } {
  const time = { value: 0 }, N = 190, BANKS = 16, n = N + BANKS;
  const seed = new Float32Array(n * 4 * 3), uv = new Float32Array(n * 4 * 2), kind = new Float32Array(n * 4 * 4), index = new Uint16Array(n * 6);
  for (let i = 0; i < n; i++) {
    const s = [Math.random(), Math.random(), Math.random()], big = i >= N, size = big ? 1.6 + Math.random() * 2 : 0.006 + Math.pow(Math.random(), 3) * 0.02, w = Math.random();
    for (let k = 0; k < 4; k++) { seed.set(s, (i * 4 + k) * 3); uv.set([k === 1 || k === 2 ? 1 : -1, k > 1 ? 1 : -1], (i * 4 + k) * 2); kind.set([size, big ? 1 : 0, w, big ? 0.045 + Math.random() * 0.04 : 0.25 + Math.random() * 0.55], (i * 4 + k) * 4); }
    index.set([0, 1, 2, 0, 2, 3].map((q) => q + i * 4), i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(seed, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aKind', new THREE.BufferAttribute(kind, 4)); g.setIndex(new THREE.BufferAttribute(index, 1));
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
    uniforms: { uVP: engine.vp, uT: time, uLo: { value: box.min.clone() }, uSize: { value: box.getSize(new THREE.Vector3()) } },
    vertexShader: `precision highp float; in vec3 position; in vec2 uv; in vec4 aKind; uniform mat4 uVP; uniform float uT; uniform vec3 uLo, uSize; out vec2 vUv; out float vA;
void main(){ float big=aKind.y, w=aKind.z*6.28; vec3 v=vec3(.018+.02*aKind.z,big>.5?0.:.006,.004)*(big>.5?.8:1.); vec3 f=fract(position+v*uT); vec3 p=uLo+f*uSize*vec3(1.,big>.5?.05:1.,1.);
  p+=vec3(sin(uT*.5+w),sin(uT*.7+w*2.),cos(uT*.4+w))*(big>.5?.2:.09); vUv=uv; vec3 e=min(f,1.-f)*8.; vA=aKind.w*min(1.,min(e.x,e.z))*(big>.5?1.:.45+.55*sin(uT*1.3+w*3.));
  p.xy+=uv*aKind.x*(big>.5?vec2(1.7,.42):vec2(1.)); gl_Position=uVP*vec4(p,1.); }`,
    fragmentShader: 'precision highp float; in vec2 vUv; in float vA; out vec4 o; void main(){ float a=pow(max(0.,1.-length(vUv)),1.6)*max(vA,0.); o=vec4(vec3(1.,.74,.44)*a,a); }',
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 20;
  return { mesh, time, dispose() { g.dispose(); material.dispose(); } };
}
