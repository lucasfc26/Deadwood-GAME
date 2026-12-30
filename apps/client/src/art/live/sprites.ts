import * as THREE from 'three';
import type { LiveShape, LiveSprites } from '../../contracts';
import { spriteFragment, spriteVertex } from './shader';

const SHAPES: Record<LiveShape, number> = { dot: 0, puff: 1, flame: 2, spark: 3, ring: 4, sole: 5, flake: 6, dash: 7 };
const MAX = 3200;

/** Everything without a body: shadows on the floor, smoke, sparks, rain, footprints, arrows. One draw call. */
export class SpriteList implements LiveSprites {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly lists = [4, 4, 4, 4].map((k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; });
  private n = 0;
  constructor(uniforms: Record<string, { value: unknown }>) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aPos', 'aCol', 'aWhat', 'aEnd'].forEach((k, i) => g.setAttribute(k, this.lists[i]!));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: spriteVertex, fragmentShader: spriteFragment, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -8;
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 30;
  }
  private put(x: number, y: number, z: number, size: number, color: number, alpha: number, shape: number, glow: number, flat: number, spin: number, ex: number, ey: number, ez: number, line: number): void {
    if (this.n >= MAX || alpha <= 0.004) return;
    const i = this.n++, [p, c, w, e] = this.lists as [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
    p.setXYZW(i, x, z, y, size); c.setXYZW(i, ((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, alpha); w.setXYZW(i, shape, glow, flat, spin); e.setXYZW(i, ex, ez, ey, line);
  }
  add(shape: LiveShape, x: number, y: number, z: number, size: number, color: number, alpha: number, o: { glow?: boolean; flat?: boolean; spin?: number } = {}): void {
    this.put(x, y, z, size, color, alpha, SHAPES[shape], o.glow ? 1 : 0, o.flat ? 1 : 0, o.spin ?? 0, 0, 0, 0, 0);
  }
  line(a: readonly [number, number, number], b: readonly [number, number, number], width: number, color: number, alpha: number, glow = false): void {
    this.put(a[0], a[1], a[2], width, color, alpha, SHAPES.dash, glow ? 1 : 0, 0, 0, b[0], b[1], b[2], 1);
  }
  /** Sends the list and starts a new one. */
  flush(): number {
    const { n } = this; this.geometry.instanceCount = n; this.n = 0;
    for (const a of this.lists) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    return n;
  }
  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
