import * as THREE from 'three';
import type { AnimId, Appearance } from '@deadwood/shared';
import { CLIPS } from '../anims/anims';
import { make2d } from '../atlas/pages';
import { TARGET, type Engine } from '../engine/engine';
import { STUDIO } from '../engine/light';
import { buildCharacter } from '../wardrobe/character';
import { boneHulls, boneTexture } from './bake';
import { BONE_COUNT, Skeleton } from './skeleton';

/** Moment of each clip that makes the best still. */
const STILL: Partial<Record<AnimId, number>> = { vote: 1, celebrate: 0.5, talk: 0.4, hit: 0.1, interact: 0.6, open_door: 0.6, death: 1, walk: 0.05, run: 0.05 };

/** Three-quarter bust (or full figure) on transparency, framed on the actual silhouette so big hats always fit. */
export function bakePortraitCanvas(e: Engine, app: Appearance, size: number, opts: { anim?: AnimId; full?: boolean } = {}): HTMLCanvasElement {
  const model = buildCharacter(app), skel = new Skeleton(model.rest), anim = opts.anim ?? 'idle';
  const pose = CLIPS[anim].pose(STILL[anim] ?? 0.25, model.rest);
  if (!opts.full) { pose.head.rx += 4; pose.head.ry -= 6; }
  skel.pose(pose);
  const tex = boneTexture(1);
  const turn = new THREE.Matrix4().makeRotationY(-0.38);
  skel.write(tex.image.data as Float32Array, 0, turn);
  tex.needsUpdate = true;

  const box = new THREE.Box3(), pts: THREE.Vector3[] = [], m = new THREE.Matrix4();
  boneHulls(model.builder).forEach((h, i) => {
    if (i >= BONE_COUNT || !h.length) return;
    m.multiplyMatrices(skel.world[i]!, model.rest.inverse[i]!).premultiply(turn);
    for (const p of h) { const q = p.clone().applyMatrix4(m); pts.push(q); box.expandByPoint(q); }
  });
  const pitch = opts.full ? 0.2 : 0.13;
  const dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)), up = new THREE.Vector3(0, Math.cos(pitch), -Math.sin(pitch));
  // Bust: from the lower chest upwards. Points below are ignored for width too.
  const cut = opts.full ? -1 : model.rest.build.neckY - 0.2;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of pts) { if (p.y < cut) continue; const y = p.dot(up); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (!opts.full) y0 = new THREE.Vector3(0, cut, 0).dot(up);
  const span = Math.max(x1 - x0, y1 - y0) * 1.05;
  const cx = (x0 + x1) / 2, cy = opts.full || y1 - y0 > x1 - x0 ? (y0 + y1) / 2 : y0 + span / 2;
  const px = Math.min(TARGET, Math.ceil(size * (size <= 512 ? 2 : 1)));
  const k = (2 / span) * (px / TARGET), D = 1 / 8;
  e.vp.value.set(
    k, 0, 0, -1 + px / TARGET - cx * k,
    0, up.y * k, up.z * k, 1 - px / TARGET - cy * k,
    -dir.x * D, -dir.y * D, -dir.z * D, 0,
    0, 0, 0, 1,
  );
  e.eye.value.set(dir.x, dir.y, dir.z, 0);
  const geo = model.builder.build(), mesh = e.mesh(geo, e.skin);
  e.bones.value = tex;
  e.rows.value[0] = 0;
  e.cells.value[0]!.set(1, 1, 0, 0);
  e.lightPoses(box.expandByScalar(0.03), mesh, 1, STUDIO);
  e.drawToTarget([mesh], 1);
  const big = make2d(px, px);
  e.copyOut(big.ctx, px, px, 0, 0);
  geo.dispose();
  tex.dispose();
  if (px === size) return big.canvas;
  const out = make2d(size, size);
  out.ctx.imageSmoothingQuality = 'high';
  out.ctx.drawImage(big.canvas, 0, 0, size, size);
  return out.canvas;
}
