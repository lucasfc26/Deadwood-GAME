import * as THREE from 'three';
import type { TownMap } from '@deadwood/shared';
import type { Engine } from '../engine/engine';
import { GroundPlane } from '../terrain/ground';
import { groundFragment } from '../terrain/shader';

const cut = groundFragment.indexOf('vec3 dx=dFdx(vP), dy=dFdy(vP); vec3 N=vec3(0.,1.,0.);');
/** The painter's shader up to where it would start lighting. */
const PAINT = `${groundFragment.slice(0, cut)}o=vec4(clamp(c,0.,1.),1.);\n}`;
const MARGIN = 6;

/** Runs the costly ground painter once and keeps two pictures: the town, and the piece of desert that repeats around it. */
export async function paintGround(engine: Engine, map: TownMap, size: number): Promise<{ town: THREE.WebGLRenderTarget; desert: THREE.WebGLRenderTarget; area: THREE.Vector4 }> {
  if (cut < 0) throw new Error('The ground shader changed: the live view no longer finds where its paint ends');
  const g = new GroundPlane(engine, map), r = engine.renderer, scene = new THREE.Scene(), cam = new THREE.Camera(), old = g.plane.material as THREE.RawShaderMaterial;
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: old.vertexShader, fragmentShader: PAINT, uniforms: { ...old.uniforms, uVP: { value: new THREE.Matrix4() } }, side: THREE.DoubleSide, blending: THREE.NoBlending, depthTest: false, depthWrite: false });
  g.plane.material = m; scene.add(g.plane); scene.matrixWorldAutoUpdate = false;
  const shoot = (n: number, x: number, z: number, w: number, h: number, wrap: THREE.Wrapping): THREE.WebGLRenderTarget => {
    const t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap, wrapT: wrap, anisotropy: Math.min(8, engine.maxAniso) });
    (m.uniforms.uVP!.value as THREE.Matrix4).set(2 / w, 0, 0, -1 - (2 * x) / w, 0, 0, 2 / h, -1 - (2 * z) / h, 0, 0, 0, 0, 0, 0, 0, 1); m.uniformsNeedUpdate = true;
    r.setRenderTarget(t); r.render(scene, cam); r.setRenderTarget(null);
    return t;
  };
  await r.compileAsync(scene, cam);
  const area = new THREE.Vector4(-MARGIN, -MARGIN, map.width + MARGIN * 2, map.height + MARGIN * 2);
  const out = { town: shoot(size, area.x, area.y, area.z, area.w, THREE.ClampToEdgeWrapping), desert: shoot(512, -40, -40, 8, 8, THREE.RepeatWrapping), area };
  g.dispose(); m.dispose();
  return out;
}
