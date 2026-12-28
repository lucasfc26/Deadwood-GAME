import * as THREE from 'three';
import { STOREY, type Level, type Prop, type TownMap } from '@deadwood/shared';
import type { ArtPiece } from '../../contracts';
import { buildBackWalls, buildDoorFrame, buildDoorLeaf, buildFloor, buildLowWall, roomStyle, type Axis, type LowStyle } from '../buildings/interior';
import { lookOf } from '../buildings/exterior';
import { hashString } from '../geometry/builder';
import type { DoorStyle } from '../buildings/parts';
import { roomAt, type BuildingPlan } from '../buildings/plan';
import type { Engine } from '../engine/engine';
import { INTERIOR } from '../engine/light';
import type { Decals } from '../materials/decals';
import { propMatrix, type PropLibrary } from '../props';
import { renderWide } from './shell';
import { Columns, STRIP, screenBounds, type Cut, type SpriteBatch } from './sprites';

interface EdgeCut { frame: string; depth: number }
type EdgeDepth = 'wall' | 'open' | 'open2';

/** Smallest depth (relative to the edge's origin) of a leaf or wall in the columns [d0, d1]. */
function edgeDepth(axis: Axis, kind: EdgeDepth, d0: number, d1: number): number {
  if (kind === 'wall') return axis === 'N' ? Math.max(0, d0) : Math.max(0, -d1);
  // perpendicular leaf, on the jamb at `j`
  const m = Math.abs(d0 + d1) / 2, j = kind === 'open2' && m < 0.62 ? 0.07 : 0.93, len = kind === 'open2' ? 0.42 : 0.84;
  return axis === 'N' ? 2 * j - Math.min(d1, j + len) : 2 * j + Math.max(d0, -(j + len));
}

/** Low walls, frames and door leaves: the same few sprites serve every room of the town. */
export class EdgeLibrary {
  private readonly cache = new Map<string, { cuts: EdgeCut[]; geometry: THREE.InstancedBufferGeometry }>();
  constructor(private readonly engine: Engine, private readonly batch: SpriteBatch) {}
  get(key: string, axis: Axis, kind: EdgeDepth, build: () => THREE.InstancedBufferGeometry): { cuts: EdgeCut[]; geometry: THREE.InstancedBufferGeometry } {
    const id = `e.${key}.${axis}.${kind}`;
    let e = this.cache.get(id);
    if (e) return e;
    const geometry = build(), bb = screenBounds([{ geometry }]), cuts: Cut[] = [];
    e = { cuts: [], geometry };
    const c0 = Math.floor((bb.x0 + 9) / STRIP), c1 = Math.max(c0 + 1, Math.ceil((bb.x1 - 9) / STRIP)); // a few px of thickness stay with the end strips
    for (let c = c0; c < c1; c++) {
      const x0 = c === c0 ? bb.x0 - 1 : c * STRIP - 0.6, x1 = c === c1 - 1 ? bb.x1 + 1 : (c + 1) * STRIP + 0.6, frame = `${id}.${c}`;
      cuts.push({ key: frame, x0, y0: bb.y0 - 1, x1, y1: bb.y1 + 1, ax: 0, ay: 0 });
      e.cuts.push({ frame, depth: edgeDepth(axis, kind, c * 0.5, (c + 1) * 0.5) });
    }
    const mesh = this.engine.mesh(geometry);
    geometry.computeBoundingBox();
    const box = (geometry.boundingBox as THREE.Box3).clone().expandByScalar(0.05);
    this.batch.render(bb, cuts, (first) => { this.engine.lightStatic(box, [mesh], INTERIOR); this.engine.isoDepthCentre({ x: 0, y: 1, z: 0 }); this.engine.drawToTarget([mesh], 1, first); });
    this.cache.set(id, e);
    return e;
  }
  dispose(): void { for (const e of this.cache.values()) e.geometry.dispose(); this.cache.clear(); }
}

const styleKey = (s: LowStyle): string => (s.type === 'bars' ? 'bars' : s.type === 'out' ? `out.${s.kind}.${s.c}.${s.trim}` : `in.${s.s.dado}.${s.s.dadoKind}.${s.s.trim}`);

/** Everything fixed about one storey seen from inside: floor, walls, frames and leaves. Furniture is added by the caller. */
export function* bakeRooms(engine: Engine, batch: SpriteBatch, edges: EdgeLibrary, lib: PropLibrary, d: Decals, map: TownMap, p: BuildingPlan, level: Level, furniture: readonly Prop[], out: ArtPiece[]): Generator<void> {
  const bd = p.building, id = bd.id, z = level * STOREY, look = lookOf(bd), seed = hashString(id);
  const base = { z, level, visibility: 'interior' as const, buildingId: id };
  const casters: THREE.Object3D[] = [];
  const place = (g: THREE.InstancedBufferGeometry, x: number, y: number): void => { const m = engine.mesh(g); m.matrix.makeTranslation(x, 0, y); m.matrixWorld.copy(m.matrix); casters.push(m); };
  const emit = (e: { cuts: EdgeCut[] }, x: number, y: number, lift: number, door?: { id: string; open: boolean }): void => {
    for (const c of e.cuts) out.push({ ...base, layer: 'object', frame: c.frame, x, y, depth: x + y + c.depth + lift, ...(door ? { door } : {}) });
  };

  // rooms that a barred door joins are separated by bars all along
  const pair = (x: number, y: number, side: 'N' | 'W'): string => {
    const a = roomAt(bd, level, x + 0.5, y + 0.5)?.id ?? '', b = (side === 'N' ? roomAt(bd, level, x + 0.5, y - 0.5) : roomAt(bd, level, x - 0.5, y + 0.5))?.id ?? '';
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  const barred = new Set(p.inner.filter((e) => e.level === level && e.door?.style === 'bars').map((e) => pair(e.x, e.y, e.side)));
  const doorAt = (axis: Axis, x: number, y: number, door: { id: string; style: DoorStyle }, trim: number, frame: boolean, lift: number): void => {
    if (frame) { const f = edges.get(`frame.${door.style}.${trim}`, axis, 'wall', () => buildDoorFrame(axis, door.style, trim)); emit(f, x, y, lift); place(f.geometry, x, y); }
    emit(edges.get(`leaf.${door.style}.${look.door}`, axis, 'wall', () => buildDoorLeaf(axis, door.style, look.door, false)), x, y, lift + 0.02, { id: door.id, open: false });
    emit(edges.get(`leaf.${door.style}.${look.door}`, axis, door.style === 'double' || door.style === 'batwing' ? 'open2' : 'open', () => buildDoorLeaf(axis, door.style, look.door, true)), x, y, 0.01, { id: door.id, open: true });
  };
  for (const e of p.inner) {
    if (e.level !== level) continue;
    const axis: Axis = e.side, room = roomAt(bd, level, e.x + 0.5, e.y + 0.5), rs = roomStyle(room?.kind, room ? hashString(room.id) : 0);
    if (e.door) { doorAt(axis, e.x, e.y, e.door, rs.trim, true, 0.02); continue; }
    const s: LowStyle = barred.has(pair(e.x, e.y, e.side)) ? { type: 'bars' } : { type: 'room', s: rs }, v = (e.x * 7 + e.y * 13) % 2;
    const w = edges.get(`low.${styleKey(s)}.${v}`, axis, 'wall', () => buildLowWall(axis, s, v));
    emit(w, e.x, e.y, 0); place(w.geometry, e.x, e.y);
  }
  yield;
  for (const side of ['S', 'E', 'N', 'W'] as const) {
    const n = side === 'S' || side === 'N' ? p.x1 - p.x0 : p.y1 - p.y0, axis: Axis = side === 'S' || side === 'N' ? 'N' : 'W';
    for (let i = 0; i < n; i++) {
      const o = p.faces[side].find((q) => q.level === level && q.u === i && q.type === 'door');
      const x = side === 'S' ? p.x0 + i : side === 'N' ? p.x1 - i - 1 : side === 'E' ? p.x1 : p.x0, y = side === 'S' ? p.y1 : side === 'N' ? p.y0 : side === 'E' ? p.y1 - i - 1 : p.y0 + i;
      const near = side === 'S' || side === 'E';
      if (o?.door) doorAt(axis, x, y, o.door, look.trim, near, near ? 0.02 : 0.05);
      else if (near) {
        const v = (x * 7 + y * 13) % 2, s: LowStyle = { type: 'out', kind: look.wall, c: look.c, trim: look.trim };
        const w = edges.get(`low.${styleKey(s)}.${v}`, axis, 'wall', () => buildLowWall(axis, s, v));
        emit(w, x, y, 0); place(w.geometry, x, y);
      }
    }
  }
  yield;
  const floor = buildFloor(map, bd, level, seed + bd.variant);
  yield;
  const walls = buildBackWalls(p, level, d);
  yield;
  for (const q of furniture) {
    const m = engine.mesh(lib.get(q.kind, lib.lookFor(q)).geometry);
    propMatrix(q.x, q.y, 0, q.rot, m.matrix); m.matrixWorld.copy(m.matrix);
    if (q.kind !== 'rug' && q.kind !== 'chandelier' && q.kind !== 'painting') casters.push(m);
    yield;
  }
  const mf = engine.mesh(floor), mw = engine.mesh(walls), c = { x: (p.x0 + p.x1) / 2, y: 1, z: (p.y0 + p.y1) / 2 };
  engine.lightStatic(new THREE.Box3(new THREE.Vector3(p.x0 - 0.1, -0.1, p.y0 - 0.1), new THREE.Vector3(p.x1 + 0.1, STOREY + 0.1, p.y1 + 0.1)), [mf, mw, ...casters], INTERIOR);

  const strips = (g: THREE.InstancedBufferGeometry, width: number, tag: string, emitStrip: (key: string, x: number) => { ax: number; ay: number }): Cut[] => {
    const bb = screenBounds([{ geometry: g }]), c0 = Math.floor(bb.x0 / width), c1 = Math.ceil(bb.x1 / width), cols = new Columns(c0 * width, width, c1 - c0), cuts: Cut[] = [];
    cols.add({ geometry: g });
    for (let i = 0; i < c1 - c0; i++) {
      const top = cols.top[i] as number, bottom = cols.bottom[i] as number; if (bottom <= top) continue;
      const x = (c0 + i) * width, key = `${id}.${level}.${tag}${i}`;
      cuts.push({ key, x0: Math.max(bb.x0 - 1, x - 0.8), y0: top - 1, x1: Math.min(bb.x1 + 1, x + width + 0.8), y1: bottom + 1, ...emitStrip(key, x) });
    }
    return cuts;
  };
  const floorCuts = strips(floor, 64, 'f', (key) => { out.push({ ...base, layer: 'ground', frame: key, x: p.x0, y: p.y0, depth: p.x0 + p.y0 }); return { ax: (p.x0 - p.y0) * 64, ay: (p.x0 + p.y0) * 32 }; });
  renderWide(engine, batch, floorCuts, [mf], c);
  const wallCuts = strips(walls, STRIP, 'w', (key, x) => {
    const line = (q: number): number => { const e = Math.max(p.x0 - p.y1, Math.min(p.x1 - p.y0, q)); return e >= p.x0 - p.y0 ? 2 * p.y0 + e : 2 * p.x0 - e; };
    const e = Math.max(p.x0 - p.y1, Math.min(p.x1 - p.y0, (x + STRIP / 2) / 64)), at = e >= p.x0 - p.y0 ? { x: p.y0 + e, y: p.y0 } : { x: p.x0, y: p.x0 - e };
    out.push({ ...base, ...at, layer: 'object', frame: key, depth: Math.min(line(x / 64), line((x + STRIP) / 64)) - 0.05 });
    return { ax: (at.x - at.y) * 64, ay: (at.x + at.y) * 32 };
  });
  renderWide(engine, batch, wallCuts, [mw], c);
  floor.dispose(); walls.dispose();
}
