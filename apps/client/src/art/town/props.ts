import * as THREE from 'three';
import { PROP_SPECS } from '@deadwood/game-core';
import type { Engine } from '../engine/engine';
import type { LightPreset } from '../engine/light';
import { propMatrix, propModel, type PropLibrary } from '../props';
import type { ArtKind } from '../props/types';
import { Columns, STRIP, screenBounds, type Cut, type Placed, type SpriteBatch } from './sprites';

/** `d0`..`d1`: screen columns it covers, as x - y relative to the centre of the prop. */
export interface PropPiece { frames: string[]; depth: number; d0: number; d1: number }
export interface PropSprite { pieces: PropPiece[] }

/**
 * Depth of the front-most footprint point of a box [-hx,hx]x[-hy,hy] (relative to its centre) in screen column
 * d = x - y. The strip takes the smaller of its two ends, so anyone standing in front always wins.
 */
export function boxDepth(hx: number, hy: number, d0: number, d1: number): number {
  const at = (d: number): number => {
    const q = Math.max(-(hx + hy), Math.min(hx + hy, d));
    return q >= hx - hy ? 2 * hx - q : 2 * hy + q;
  };
  return Math.min(at(d0), at(d1));
}

/** Flat things on walls take no floor, yet they are as wide as furniture when it comes to sorting. */
const HUNG: Partial<Record<ArtKind, { hx: number; hy: number }>> = { painting: { hx: 0.42, hy: 0.06 }, key_rack: { hx: 0.44, hy: 0.06 }, wanted_board: { hx: 0.8, hy: 0.08 } };

/** Renders one look of a prop in one rotation and cuts it into depth strips when its footprint is long. */
export function bakeProp(engine: Engine, batch: SpriteBatch, lib: PropLibrary, kind: ArtKind, look: number, rot: number, preset: LightPreset, prefix: string): PropSprite {
  const model = propModel(kind);
  const n = model.cycle?.frames ?? 1;
  const m = propMatrix(0, 0, 0, rot);
  const list: Placed[] = [];
  for (let f = 0; f < n; f++) list.push({ geometry: lib.get(kind, look, f).geometry, matrix: m });
  const bb = screenBounds(list);
  const solid = HUNG[kind] ?? (kind === 'bell_rope' ? null : PROP_SPECS[kind].solid);
  const hx = solid ? (rot % 2 ? solid.hy : solid.hx) : 0, hy = solid ? (rot % 2 ? solid.hx : solid.hy) : 0;
  const long = solid !== null && (Math.abs(hx - hy) > 0.2 || Math.max(hx, hy) > 0.6) && !model.layer;
  const cuts: Cut[] = [];
  const pieces: PropPiece[] = [];
  if (!long) {
    cuts.push({ key: '', x0: bb.x0 - 1, y0: bb.y0 - 1, x1: bb.x1 + 1, y1: bb.y1 + 1, ax: 0, ay: 0 });
    pieces.push({ frames: [], depth: 0, d0: bb.x0 / 64, d1: bb.x1 / 64 });
  } else {
    const c0 = Math.floor(bb.x0 / STRIP), c1 = Math.ceil(bb.x1 / STRIP);
    const cols = new Columns(c0 * STRIP, STRIP, c1 - c0);
    for (const p of list) cols.add(p);
    for (let c = 0; c < c1 - c0; c++) {
      const top = cols.top[c] as number, bottom = cols.bottom[c] as number;
      if (bottom <= top) continue;
      const x = (c0 + c) * STRIP;
      cuts.push({ key: '', x0: Math.max(bb.x0 - 1, x - 0.6), y0: top - 1, x1: Math.min(bb.x1 + 1, x + STRIP + 0.6), y1: bottom + 1, ax: 0, ay: 0 });
      pieces.push({ frames: [], depth: boxDepth(hx, hy, x / 64, (x + STRIP) / 64) - 0.12, d0: x / 64, d1: (x + STRIP) / 64 });
    }
  }
  const box = new THREE.Box3();
  for (let f = 0; f < n; f++) {
    const g = lib.get(kind, look, f);
    const mesh = engine.mesh(g.geometry);
    mesh.matrix.copy(m);
    mesh.matrixWorld.copy(m);
    box.copy(g.box).applyMatrix4(m).expandByScalar(0.03);
    const keyed = cuts.map((c, i) => ({ ...c, key: `${prefix}${kind}.${look}.${rot}.${i}.${f}` }));
    keyed.forEach((c, i) => (pieces[i] as PropPiece).frames.push(c.key));
    batch.render(bb, keyed, (first) => {
      engine.lightStatic(box, [mesh], preset);
      engine.isoDepthCentre({ x: 0, y: 1, z: 0 });
      engine.drawToTarget([mesh], 1, first);
    });
  }
  return { pieces };
}
