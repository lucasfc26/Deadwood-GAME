import * as THREE from 'three';
import type { Prop } from '@deadwood/shared';
import { Builder, hashString } from '../geometry/builder';
import type { Decals } from '../materials/decals';
import { FURNITURE } from './furniture';
import { NATURE } from './nature';
import { RAIL } from './rail';
import { STREET } from './street';
import { TRADE } from './trade';
import type { ArtKind, PropModel } from './types';

const BOOK: Partial<Record<ArtKind, PropModel>> = { ...NATURE, ...STREET, ...RAIL, ...FURNITURE, ...TRADE };
export function propModel(kind: ArtKind): PropModel {
  const m = BOOK[kind];
  if (!m) throw new Error(`No model for prop ${kind}`);
  return m;
}

export interface PropGeometry { geometry: THREE.InstancedBufferGeometry; box: THREE.Box3 }

/** Builds each (kind, look, frame) once; rotations and copies reuse the same buffers through their matrix. */
export class PropLibrary {
  private readonly cache = new Map<string, PropGeometry>();
  constructor(private readonly decals: Decals) {}

  look(kind: ArtKind, variant: number): number {
    return variant % propModel(kind).variants;
  }
  /** Look of a placed prop: a few models depend on how they stand rather than on chance. */
  lookFor(q: Pick<Prop, 'variant' | 'rot' | 'level'> & { kind: ArtKind }): number {
    if (q.kind === 'stairs') return q.level === 1 ? 1 : 0;
    // seen from behind, a full backdrop would hide the room
    if (q.kind === 'stage') return q.rot === 1 || q.rot === 2 ? 1 : 0;
    return this.look(q.kind, q.variant);
  }
  get(kind: ArtKind, look: number, frame = 0): PropGeometry {
    const key = `${kind}|${look}|${frame}`;
    let g = this.cache.get(key);
    if (!g) {
      const b = new Builder(false, hashString(`${kind}${look}`)); // same seed for every frame of a cycle
      propModel(kind).build(b, look, this.decals, frame);
      g = { geometry: b.build(), box: b.box3.clone() };
      this.cache.set(key, g);
    }
    return g;
  }
  dispose(): void {
    for (const g of this.cache.values()) g.geometry.dispose();
    this.cache.clear();
  }
}

/** Quarter turns clockwise seen from above; rot 0 looks towards world +y (three +z). */
export function propMatrix(x: number, y: number, z: number, rot: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  const c = [1, 0, -1, 0][rot & 3] as number, s = [0, -1, 0, 1][rot & 3] as number;
  return out.set(c, 0, s, x, 0, 1, 0, z, -s, 0, c, y, 0, 0, 0, 1);
}
