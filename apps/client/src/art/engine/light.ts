import * as THREE from 'three';
import { SKIN_AMBIENT, STATIC_AMBIENT } from '../materials/shaders';

export interface LightPreset {
  /** Direction towards the key light, three.js axes (x = world x, y = up, z = world y). */
  keyDir: [number, number, number];
  key: [number, number, number];
  zenith: [number, number, number];
  horizonLeft: [number, number, number];
  horizonRight: [number, number, number];
  fillDir: [number, number, number];
  fill: [number, number, number];
  bounce: [number, number, number];
  rim: [number, number, number];
  exposure: number;
  /** Penumbra radius in world units. */
  soft: number;
  /** Light that leaks into fully occluded corners, so nothing turns into dark mush. */
  ambientFloor: number;
}

/** Warm neutral daylight. The key comes from the left of the screen, high, slightly in front of the subject. */
export const DAY: LightPreset = {
  keyDir: [-0.42, 0.95, 0.62], key: [2.55, 2.08, 1.5],
  zenith: [0.5, 0.6, 0.86], horizonLeft: [0.86, 0.72, 0.58], horizonRight: [0.66, 0.6, 0.72],
  fillDir: [0.9, 0.35, 0.25], fill: [0.3, 0.25, 0.27], bounce: [0.52, 0.33, 0.19], rim: [0.75, 0.62, 0.48],
  exposure: 0.82, soft: 0.045, ambientFloor: 0.16,
};
/** Rooms: the sun is weaker and the walls bounce warm light around. */
export const INTERIOR: LightPreset = {
  ...DAY, key: [1.7, 1.36, 0.95], zenith: [0.72, 0.68, 0.72], horizonLeft: [0.98, 0.8, 0.6], horizonRight: [0.84, 0.68, 0.6],
  fill: [0.3, 0.23, 0.19], bounce: [0.5, 0.32, 0.2], exposure: 0.88, soft: 0.07, ambientFloor: 0.22,
};
/** Characters read best with a little more fill than the scenery and a stronger rim. */
export const HERO: LightPreset = {
  ...DAY, keyDir: [-0.34, 1.0, 0.72], key: [2.3, 1.94, 1.5], fill: [0.42, 0.35, 0.34], rim: [1.25, 1.05, 0.85], soft: 0.03, ambientFloor: 0.26, exposure: 0.88,
};
export const SUNSET: LightPreset = {
  keyDir: [-0.72, 0.42, 0.42], key: [4.4, 2.35, 1.0],
  zenith: [0.42, 0.36, 0.72], horizonLeft: [1.25, 0.62, 0.36], horizonRight: [0.62, 0.42, 0.74],
  fillDir: [0.75, 0.25, 0.65], fill: [0.42, 0.26, 0.4], bounce: [0.6, 0.3, 0.17], rim: [1.9, 1.1, 0.6],
  exposure: 0.8, soft: 0.05, ambientFloor: 0.2,
};
export const STUDIO: LightPreset = {
  keyDir: [-0.55, 0.75, 0.75], key: [2.15, 1.7, 1.28],
  zenith: [0.55, 0.58, 0.78], horizonLeft: [0.95, 0.74, 0.52], horizonRight: [0.62, 0.55, 0.78],
  fillDir: [0.85, 0.2, 0.5], fill: [0.4, 0.32, 0.36], bounce: [0.5, 0.3, 0.17], rim: [2.1, 1.5, 1.0],
  exposure: 0.78, soft: 0.02, ambientFloor: 0.24,
};

/** Evenly spread, cosine-biased directions over the upper hemisphere. */
function skyDirections(n: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const y = 0.16 + 0.8 * Math.pow((i + 0.5) / n, 0.8);
    const a = i * 2.399963 + 0.7;
    const r = Math.sqrt(1 - y * y);
    out.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  return out;
}

export interface LightUniforms {
  uL: { value: THREE.Matrix4[] };
  uTile: { value: THREE.Vector4[] };
  uGrid: { value: THREE.Vector4 };
  uTexel: { value: number[] };
  uDir: { value: THREE.Vector3[] };
  uCol: { value: THREE.Vector3[] };
  uFillDir: { value: THREE.Vector3 };
  uFill: { value: THREE.Vector3 };
  uBounce: { value: THREE.Vector3 };
  uRim: { value: THREE.Vector3 };
  uExposure: { value: number };
  uSoft: { value: number };
  uAmbFloor: { value: number };
  uShadow: { value: THREE.DepthTexture };
}

const v3 = (a: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

/** Key light plus N sky lights, each with its own tile of one shadow atlas. */
export class LightRig {
  readonly uniforms: LightUniforms;
  readonly views: number;
  private readonly keySize: number;
  private readonly ambSize: number;

  constructor(kind: 'static' | 'skin', shadow: THREE.DepthTexture, atlasW: number, atlasH: number, grid: { cols: number; tile: number } | null) {
    const amb = kind === 'static' ? STATIC_AMBIENT : SKIN_AMBIENT;
    this.views = amb + 1;
    this.keySize = grid ? grid.tile : Math.min(2048, atlasH);
    this.ambSize = grid ? grid.tile : 512;
    const tiles: THREE.Vector4[] = [new THREE.Vector4(0, 0, this.keySize / atlasW, this.keySize / atlasH)];
    for (let i = 0; i < amb; i++) {
      tiles.push(new THREE.Vector4((2048 + (i % 4) * 512) / atlasW, (Math.floor(i / 4) * 512) / atlasH, 512 / atlasW, 512 / atlasH));
    }
    this.uniforms = {
      uL: { value: Array.from({ length: this.views }, () => new THREE.Matrix4()) },
      uTile: { value: tiles },
      uGrid: { value: grid ? new THREE.Vector4(grid.cols, 0, grid.tile / atlasW, grid.tile / atlasH) : new THREE.Vector4() },
      uTexel: { value: new Array<number>(this.views).fill(0.01) },
      uDir: { value: [new THREE.Vector3(0, 1, 0), ...skyDirections(amb)] },
      uCol: { value: Array.from({ length: this.views }, () => new THREE.Vector3()) },
      uFillDir: { value: new THREE.Vector3() }, uFill: { value: new THREE.Vector3() }, uBounce: { value: new THREE.Vector3() },
      uRim: { value: new THREE.Vector3() }, uExposure: { value: 1 }, uSoft: { value: 0.04 }, uAmbFloor: { value: 0.1 },
      uShadow: { value: shadow },
    };
  }

  setPreset(p: LightPreset): void {
    const u = this.uniforms;
    (u.uDir.value[0] as THREE.Vector3).copy(v3(p.keyDir)).normalize();
    (u.uCol.value[0] as THREE.Vector3).copy(v3(p.key));
    const left = v3(p.horizonLeft);
    const right = v3(p.horizonRight);
    const zenith = v3(p.zenith);
    const n = this.views - 1;
    // Normalised so that an unoccluded, upward-facing surface receives roughly the zenith colour.
    let up = 0;
    for (let i = 1; i <= n; i++) up += Math.max(0, (u.uDir.value[i] as THREE.Vector3).y * 0.82 + 0.18);
    for (let i = 1; i <= n; i++) {
      const d = u.uDir.value[i] as THREE.Vector3;
      const side = THREE.MathUtils.clamp(0.5 + (d.x - d.z) * 0.55, 0, 1); // 0 = screen left, 1 = screen right
      const c = (u.uCol.value[i] as THREE.Vector3).copy(left).lerp(right, side).lerp(zenith, THREE.MathUtils.smoothstep(d.y, 0.25, 0.85));
      c.multiplyScalar(1 / up);
    }
    u.uFillDir.value.copy(v3(p.fillDir)).normalize();
    u.uFill.value.copy(v3(p.fill));
    u.uBounce.value.copy(v3(p.bounce));
    u.uRim.value.copy(v3(p.rim));
    u.uExposure.value = p.exposure;
    u.uSoft.value = p.soft;
    u.uAmbFloor.value = p.ambientFloor;
  }

  /** Fit every view to the box that will receive light. Casters outside it still count when they lie towards the light. */
  fit(box: THREE.Box3): void {
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i < this.views; i++) {
      const d = this.uniforms.uDir.value[i] as THREE.Vector3;
      right.set(d.z, 0, -d.x);
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
      right.normalize();
      up.crossVectors(d, right).normalize();
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 8; k++) {
        c.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
        const p = [c.dot(right), c.dot(up), -c.dot(d)];
        for (let a = 0; a < 3; a++) {
          lo[a] = Math.min(lo[a] as number, p[a] as number);
          hi[a] = Math.max(hi[a] as number, p[a] as number);
        }
      }
      const pad = 0.06;
      const sx = 1 / (hi[0]! - lo[0]! + pad * 2);
      const sy = 1 / (hi[1]! - lo[1]! + pad * 2);
      const near = lo[2]! - 6;
      const sz = 1 / (hi[2]! + 0.5 - near);
      (this.uniforms.uL.value[i] as THREE.Matrix4).set(
        right.x * sx, right.y * sx, right.z * sx, (pad - lo[0]!) * sx,
        up.x * sy, up.y * sy, up.z * sy, (pad - lo[1]!) * sy,
        -d.x * sz, -d.y * sz, -d.z * sz, -near * sz,
        0, 0, 0, 1,
      );
      const size = i === 0 ? this.keySize : this.ambSize;
      this.uniforms.uTexel.value[i] = Math.max(1 / sx, 1 / sy) / size;
    }
  }
}
