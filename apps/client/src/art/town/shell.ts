import * as THREE from 'three';
import { ISO_EYE, type Engine } from '../engine/engine';
import { DAY } from '../engine/light';
import type { ArtPiece } from '../../contracts';
import type { Exterior } from '../buildings/exterior';
import type { BuildingPlan } from '../buildings/plan';
import { TARGET } from '../engine/engine';
import { Columns, STRIP, screenBounds, type Cut, type Placed, type SpriteBatch } from './sprites';
import type { PageSet } from '../atlas/pages';
import { Builder, surf } from '../geometry/builder';
import { PANE_PAD, type Decals } from '../materials/decals';
import { TEX } from '../materials/layers';

/** Depth of the front-most footprint point of a building in the screen column d = x - y. */
export function footprintDepth(p: { x0: number; y0: number; x1: number; y1: number }, d: number): number {
  const q = Math.max(p.x0 - p.y1, Math.min(p.x1 - p.y0, d));
  return q >= p.x1 - p.y1 ? 2 * p.x1 - q : 2 * p.y1 + q;
}
/** That footprint point itself: pieces are anchored on it, so consumers can tell where they stand. */
export function footprintPoint(p: { x0: number; y0: number; x1: number; y1: number }, d: number): { x: number; y: number } {
  const q = Math.max(p.x0 - p.y1, Math.min(p.x1 - p.y0, d));
  return q >= p.x1 - p.y1 ? { x: p.x1, y: p.x1 - q } : { x: p.y1 + q, y: p.y1 };
}
export const stripDepth = (p: BuildingPlan, sx: number, w = STRIP): number => Math.min(footprintDepth(p, sx / 64), footprintDepth(p, (sx + w) / 64)) + 0.05;

const meshBox = (g: THREE.InstancedBufferGeometry, pad = 0.05): THREE.Box3 => {
  g.computeBoundingBox();
  return (g.boundingBox as THREE.Box3).clone().expandByScalar(pad);
};

/** Renders cuts of a big picture, split into columns of whole strips when it is wider than the target. */
export function renderWide(engine: Engine, batch: SpriteBatch, cuts: readonly Cut[], meshes: THREE.Object3D[], centre: { x: number; y: number; z: number }): void {
  const maxW = (TARGET - 16) / batch.scale;
  let i = 0;
  while (i < cuts.length) {
    const first = cuts[i] as Cut;
    const box = { x0: first.x0, y0: first.y0, x1: first.x1, y1: first.y1 };
    let n = i + 1;
    for (; n < cuts.length; n++) {
      const c = cuts[n] as Cut;
      if (c.x1 - box.x0 > maxW) break;
      box.x1 = Math.max(box.x1, c.x1); box.y0 = Math.min(box.y0, c.y0); box.y1 = Math.max(box.y1, c.y1);
    }
    batch.render(box, cuts.slice(i, n), (clear) => { engine.isoDepthCentre(centre); engine.drawToTarget(meshes, 1, clear); });
    i = n;
  }
}

/** Something small fixed to a facade, already in world space. */
export interface Fixture { geometry: THREE.InstancedBufferGeometry; matrix: THREE.Matrix4; x: number; y: number }

/** True when the shell stands between a point and the camera. */
export function hiddenByShell(g: THREE.BufferGeometry, at: THREE.Vector3): boolean {
  const ray = new THREE.Ray(at, ISO_EYE), pos = g.getAttribute('position'), idx = g.index as THREE.BufferAttribute, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), hit = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) if (ray.intersectTriangle(a.fromBufferAttribute(pos, idx.getX(i)), b.fromBufferAttribute(pos, idx.getX(i + 1)), c.fromBufferAttribute(pos, idx.getX(i + 2)), false, hit) && hit.distanceTo(at) > 0.12) return true;
  return false;
}

/** Bakes the outside of one building: facade strips, free-standing posts and closed door leaves. */
export function bakeShell(engine: Engine, batch: SpriteBatch, p: BuildingPlan, ext: Exterior, d: Decals, fixtures: readonly Fixture[] = []): ArtPiece[] {
  const id = p.building.id, out: ArtPiece[] = [];
  const base = { x: 0, y: 0, z: 0, level: 0 as const, layer: 'object' as const, visibility: 'shell' as const, buildingId: id };
  const shell = engine.mesh(ext.shell), posts = ext.posts.map((q) => engine.mesh(q.geometry)), leaves = ext.doors.map((q) => engine.mesh(q.geometry));
  const box = meshBox(ext.shell);
  for (const q of ext.posts) box.union(meshBox(q.geometry));
  const c = { x: (p.x0 + p.x1) / 2, y: 2, z: (p.y0 + p.y1) / 2 };
  const mask = new THREE.Mesh(ext.shell, engine.occluder); mask.frustumCulled = false; mask.matrixAutoUpdate = false; mask.renderOrder = -1;
  // the ground catches the light that would otherwise leak in from below
  engine.lightStatic(box, [shell, ...posts, ...leaves], DAY);

  const placed: Placed[] = [{ geometry: ext.shell }], bb = screenBounds(placed);
  const c0 = Math.floor(bb.x0 / STRIP), c1 = Math.ceil(bb.x1 / STRIP), cols = new Columns(c0 * STRIP, STRIP, c1 - c0);
  for (const q of placed) cols.add(q);
  const cuts: Cut[] = [];
  for (let i = 0; i < c1 - c0; i++) {
    const top = cols.top[i] as number, bottom = cols.bottom[i] as number;
    if (bottom <= top) continue;
    const x = (c0 + i) * STRIP, key = `${id}.s${c0 + i}`, at = footprintPoint(p, (x + STRIP / 2) / 64);
    cuts.push({ key, x0: Math.max(bb.x0 - 1, x - 0.8), y0: top - 1, x1: Math.min(bb.x1 + 1, x + STRIP + 0.8), y1: bottom + 1, ax: (at.x - at.y) * 64, ay: (at.x + at.y) * 32 });
    out.push({ ...base, ...at, frame: key, depth: stripDepth(p, x) });
  }
  renderWide(engine, batch, cuts, [shell], c);

  ext.posts.forEach((q, i) => {
    const b = screenBounds([{ geometry: q.geometry }]), key = `${id}.p${i}`;
    batch.render(b, [{ key, x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1, ax: (q.x - q.y) * 64, ay: (q.x + q.y) * 32 }], (clear) => { engine.isoDepthCentre(c); engine.drawToTarget([mask, posts[i] as THREE.Object3D], 1, clear); });
    out.push({ ...base, frame: key, x: q.x, y: q.y, depth: q.x + q.y });
  });
  ext.doors.forEach((q, i) => {
    const b = screenBounds([{ geometry: q.geometry }]), list: Cut[] = [];
    for (let s = Math.floor(b.x0 / STRIP); s * STRIP < b.x1; s++) {
      const x0 = Math.max(b.x0 - 1, s * STRIP - 0.6), x1 = Math.min(b.x1 + 1, (s + 1) * STRIP + 0.6), key = `${id}.d${i}.${s}`, at = footprintPoint(p, (s + 0.5) * 0.5);
      if (x1 - x0 < 1.5) continue;
      list.push({ key, x0, y0: b.y0 - 1, x1, y1: b.y1 + 1, ax: (at.x - at.y) * 64, ay: (at.x + at.y) * 32 });
      out.push({ ...base, ...at, frame: key, depth: stripDepth(p, s * STRIP) + 0.02, door: { id: q.door.id, open: false } });
    }
    batch.render({ x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, list, (clear) => { engine.isoDepthCentre(c); engine.drawToTarget([mask, leaves[i] as THREE.Object3D], 1, clear); });
  });
  // Lanterns and the like: baked with the facade, because canopies and signs may cover them.
  fixtures.forEach((q, i) => {
    const mesh = engine.mesh(q.geometry); mesh.matrix.copy(q.matrix); mesh.matrixWorld.copy(q.matrix);
    const b = screenBounds([{ geometry: q.geometry, matrix: q.matrix }]), key = `${id}.x${i}`;
    batch.render(b, [{ key, x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1, ax: (q.x - q.y) * 64, ay: (q.x + q.y) * 32 }], (clear) => { engine.isoDepthCentre(c); engine.drawToTarget([mask, mesh], 1, clear); });
    out.push({ ...base, frame: key, x: q.x, y: q.y, depth: q.x + q.y + 0.1 });
  });
  // Lit windows, minus whatever hangs in front of them: porch roofs, posts, signs.
  ext.panes.forEach((q, i) => {
    const b3 = new Builder(false, 1), hw = q.w / 2 + PANE_PAD, hh = q.h / 2 + PANE_PAD, o = 0.05, s = surf(0xffd9a0, TEX.decal, { spec: 0, gloss: 0, glow: 1 }), uv = d.uv(q.round ? 'paneRound' : 'pane');
    if (q.side === 'S') b3.quad([q.x - hw, q.z - hh, q.y + o], [q.x + hw, q.z - hh, q.y + o], [q.x + hw, q.z + hh, q.y + o], [q.x - hw, q.z + hh, q.y + o], s, uv);
    else b3.quad([q.x + o, q.z - hh, q.y + hw], [q.x + o, q.z - hh, q.y - hw], [q.x + o, q.z + hh, q.y - hw], [q.x + o, q.z + hh, q.y + hw], s, uv);
    const g = b3.build(), mesh = engine.mesh(g), b = screenBounds([{ geometry: g }]), list: Cut[] = [];
    for (let c = Math.floor(b.x0 / STRIP); c * STRIP < b.x1; c++) {
      const key = `${id}.pane${i}.${c}`, at = footprintPoint(p, (c + 0.5) * 0.5);
      list.push({ key, x0: Math.max(b.x0, c * STRIP), y0: b.y0, x1: Math.min(b.x1, (c + 1) * STRIP), y1: b.y1, ax: (at.x - at.y) * 64, ay: (at.x + at.y) * 32 });
      out.push({ ...base, ...at, frame: key, depth: stripDepth(p, c * STRIP) + 0.03, glow: true });
    }
    batch.render({ x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, list, (clear) => { engine.isoDepthCentre(c); engine.drawToTarget([mask, mesh], 1, clear); });
    g.dispose();
  });
  return out;
}

/** The open state on a shell is what the facade already shows, so its frames alias a part of the facade strips. */
export function aliasOpenDoors(pages: PageSet, p: BuildingPlan, pieces: readonly ArtPiece[]): ArtPiece[] {
  const out: ArtPiece[] = [];
  for (const q of pieces) {
    if (!q.door || q.door.open || q.visibility !== 'shell') continue;
    const f = pages.frames[q.frame], strip = pages.frames[`${p.building.id}.s${q.frame.split('.')[2] ?? ''}`];
    if (!f || !strip) continue;
    const dx = Math.max(0, strip.ax - f.ax), dy = Math.max(0, strip.ay - f.ay), w = Math.min(f.w, strip.w - dx), h = Math.min(f.h, strip.h - dy);
    if (w < 2 || h < 2) continue;
    const key = `${q.frame}.o`;
    pages.frames[key] = { page: strip.page, x: strip.x + dx, y: strip.y + dy, w, h, ax: strip.ax - dx, ay: strip.ay - dy };
    out.push({ ...q, frame: key, door: { id: q.door.id, open: true } });
  }
  return out;
}
