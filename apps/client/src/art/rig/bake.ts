import * as THREE from 'three';
import { ANIMS, PX_PER_Z, type AnimId, type Appearance, type Facing, vectorFromFacing, worldToScreen } from '@deadwood/shared';
import type { BakedFrame, CharacterSheet } from '../../contracts';
import { CLIPS, clipPhase } from '../anims/anims';
import { make2d } from '../atlas/pages';
import { TARGET, type Engine } from '../engine/engine';
import { HERO } from '../engine/light';
import type { Slicer } from '../engine/scheduler';
import type { Builder } from '../geometry/builder';
import { buildCharacter } from '../wardrobe/character';
import { BONE_COUNT, BONES, Skeleton } from './skeleton';

/** Baked pixels per screen pixel at zoom 1: the upper limit; wide outfits (sombreros, skirts) drop a little to fit the budget. */
export const CHARACTER_SCALE = 1.35;
/** Pixels available for one character (2048 x ~2300 after packing losses). */
const PIXEL_BUDGET = 2048 * 2200;
/** Rendered facings: S, SW, W, NW, N. The right-hand ones are drawn mirrored. */
const FACING_SET: readonly Facing[] = [0, 1, 2, 3, 4];
const MIRROR: Readonly<Record<number, Facing>> = { 5: 3, 6: 2, 7: 1 };

/** Sample directions of a bone's outline. Too few and small bumps, such as the two lobes of a hat crown, fall outside the frame. */
const DIRS = 128;

/** Extreme points per bone along a fixed set of directions: enough to bound any pose without visiting every vertex. */
export function boneHulls(b: Builder): THREE.Vector3[][] {
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < DIRS; i++) { const y = 1 - (2 * (i + 0.5)) / DIRS, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
  const best = BONES.map(() => dirs.map(() => -Infinity)), at = BONES.map(() => dirs.map(() => -1));
  const { pos, bone, wgt, count } = b.raw();
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    for (let k = 0; k < 3; k++) {
      if (wgt[i * 4 + k]! < 40) continue;
      const bi = bone[i * 4 + k]!, bb = best[bi]!, aa = at[bi]!;
      for (let d = 0; d < dirs.length; d++) { const v = dirs[d]!, s = v.x * x + v.y * y + v.z * z; if (s > bb[d]!) { bb[d] = s; aa[d] = i; } }
    }
  }
  return at.map((l) => [...new Set(l.filter((i) => i >= 0))].map((i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])));
}

export const facingMatrix = (f: Facing): THREE.Matrix4 => { const v = vectorFromFacing(f); return new THREE.Matrix4().makeRotationY(Math.atan2(v.dx, v.dy)); };

export function boneTexture(rows: number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Float32Array(BONE_COUNT * 12 * rows), BONE_COUNT * 3, rows, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  return t;
}

interface Pose2D { key: string; row: number; b: [number, number, number, number]; x0: number; y0: number; w: number; h: number; px: number; py: number }

/** All poses of one character are drawn with instancing: a few draw calls for hundreds of frames. */
export async function bakeCharacterSheet(e: Engine, app: Appearance, slicer: Slicer, only?: { anims?: readonly AnimId[] }): Promise<CharacterSheet> {
  const model = buildCharacter(app);
  await slicer.tick();
  const hulls = boneHulls(model.builder);
  const skel = new Skeleton(model.rest);
  const list = only?.anims ?? ANIMS;
  const poses: Pose2D[] = [];
  let rows = 0;
  for (const a of list) rows += CLIPS[a].frames * FACING_SET.length;
  const tex = boneTexture(rows);
  const data = tex.image.data as Float32Array;
  const PAD = 3;
  const box = new THREE.Box3();
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  let row = 0;
  for (const a of list) {
    const clip = CLIPS[a];
    for (let i = 0; i < clip.frames; i++) {
      skel.pose(clip.pose(clipPhase(clip, i), model.rest));
      for (const f of FACING_SET) {
        const F = facingMatrix(f);
        skel.write(data, row, F);
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (let bi = 0; bi < BONE_COUNT; bi++) {
          const pts = hulls[bi]!;
          if (!pts.length) continue;
          m.multiplyMatrices(skel.world[bi]!, model.rest.inverse[bi]!).premultiply(F);
          for (const p of pts) {
            v.copy(p).applyMatrix4(m);
            box.expandByPoint(v);
            const s = worldToScreen(v.x, v.z, v.y);
            if (s.sx < x0) x0 = s.sx; if (s.sx > x1) x1 = s.sx; if (s.sy < y0) y0 = s.sy; if (s.sy > y1) y1 = s.sy;
          }
        }
        poses.push({ key: `${a}_${f}_${i}`, row, b: [x0, y0, x1, y1], x0: 0, y0: 0, w: 0, h: 0, px: 0, py: 0 });
        row++;
      }
    }
    await slicer.tick();
  }
  tex.needsUpdate = true;

  let area = 0;
  for (const p of poses) area += (p.b[2] - p.b[0] + 3) * (p.b[3] - p.b[1] + 3);
  const S = Math.min(CHARACTER_SCALE, Math.sqrt(PIXEL_BUDGET / area));
  for (const p of poses) {
    p.x0 = Math.floor(p.b[0] * S) - PAD; p.y0 = Math.floor(p.b[1] * S) - PAD;
    p.w = Math.ceil(p.b[2] * S) + PAD - p.x0; p.h = Math.ceil(p.b[3] * S) + PAD - p.y0;
  }
  // Shelf packing in blocks of the render target; a frame never straddles two blocks.
  const order = poses.slice().sort((p, q) => q.h - p.h || q.w - p.w);
  let x = 0, y = 0, sh = 0;
  for (const p of order) {
    if (x + p.w > TARGET) { x = 0; y += sh; sh = 0; }
    if (Math.floor(y / TARGET) !== Math.floor((y + p.h - 1) / TARGET)) { y = Math.ceil(y / TARGET) * TARGET; x = 0; sh = 0; }
    p.px = x; p.py = y; x += p.w; sh = Math.max(sh, p.h);
  }
  const height = Math.ceil((y + sh) / 4) * 4;
  const { canvas, ctx } = make2d(TARGET, height);

  const geo = model.builder.build();
  const mesh = e.mesh(geo, e.skin);
  e.bones.value = tex;
  box.expandByScalar(0.03);
  // Each block of the page is drawn batch by batch; batches share a block so the copies can be whole-target.
  for (let at = 0; at < order.length;) {
    const block = Math.floor(order[at]!.py / TARGET);
    const batch: Pose2D[] = [];
    while (at < order.length && batch.length < e.posesPerBatch && Math.floor(order[at]!.py / TARGET) === block) batch.push(order[at++]!);
    e.bones.value = tex; // another bake may have run while we yielded
    batch.forEach((p, i) => {
      e.rows.value[i] = p.row;
      // Pose origin sits at pixel (px - x0, py - y0): shift the clip-space result of the shared camera.
      const ox = p.px - p.x0, oy = p.py - block * TARGET - p.y0;
      e.cells.value[i]!.set(1, 1, (ox * 2) / TARGET, (-oy * 2) / TARGET);
    });
    e.lightPoses(box, mesh, batch.length, HERO);
    e.isoCamera(0, 0, S);
    e.drawToTarget([mesh], batch.length);
    const by0 = Math.min(...batch.map((p) => p.py)) - block * TARGET, by1 = Math.max(...batch.map((p) => p.py + p.h)) - block * TARGET;
    e.copyOut(ctx, TARGET, by1 - by0, 0, block * TARGET + by0, 0, by0);
    await slicer.tick();
  }
  geo.dispose();
  tex.dispose();

  const frames: Record<string, BakedFrame> = {};
  for (const p of poses) frames[p.key] = { page: 0, x: p.px, y: p.py, w: p.w, h: p.h, ax: -p.x0, ay: -p.y0 };
  const anims = {} as CharacterSheet['anims'];
  for (const a of ANIMS) { const c = CLIPS[a]; anims[a] = { frames: c.frames, fps: c.fps, loop: c.loop }; }
  const top = model.rest.headY + model.rest.build.head * (model.hasHat ? 1.62 : 1.12);
  return {
    pages: [canvas], frames, scale: S, anims, heightPx: Math.round(top * PX_PER_Z),
    frame(anim, facing, index) {
      const n = CLIPS[anim].frames, i = CLIPS[anim].loop ? ((index % n) + n) % n : Math.max(0, Math.min(n - 1, index));
      const mirror = MIRROR[facing];
      return { key: `${anim}_${mirror ?? facing}_${i}`, mirrored: mirror !== undefined };
    },
  };
}
