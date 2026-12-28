import * as THREE from 'three';
import { worldToScreen } from '@deadwood/shared';
import { make2d, type PageSet } from '../atlas/pages';
import { TARGET, type Engine } from '../engine/engine';

/** Width of a depth strip at zoom 1: half a world unit along the x - y axis. */
export const STRIP = 32;

export interface Placed { geometry: THREE.InstancedBufferGeometry; matrix?: THREE.Matrix4 }
export interface ScreenBox { x0: number; y0: number; x1: number; y1: number }

const C30Z = worldToScreen(0, 0, 0).sy - worldToScreen(0, 0, 1).sy;

/** Exact vertical extent of the projected triangles in each column of `width` px starting at `x0`. */
export class Columns {
  readonly top: Float32Array;
  readonly bottom: Float32Array;
  constructor(readonly x0: number, readonly width: number, readonly n: number) {
    this.top = new Float32Array(n).fill(Infinity);
    this.bottom = new Float32Array(n).fill(-Infinity);
  }
  add(p: Placed): void {
    const pos = p.geometry.getAttribute('position').array as Float32Array;
    const index = (p.geometry.index as THREE.BufferAttribute).array;
    const m = p.matrix?.elements;
    const count = pos.length / 3;
    const sx = new Float32Array(count), sy = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let x = pos[i * 3] as number, y = pos[i * 3 + 1] as number, z = pos[i * 3 + 2] as number;
      if (m) {
        const X = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, Y = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, Z = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
        x = X; y = Y; z = Z;
      }
      sx[i] = ((x - z) * 64 - this.x0) / this.width;
      sy[i] = (x + z) * 32 - y * C30Z;
    }
    const { top, bottom, n } = this;
    const edge = (a: number, b: number): void => {
      let ax = sx[a] as number, ay = sy[a] as number, bx = sx[b] as number, by = sy[b] as number;
      if (ax > bx) { let t = ax; ax = bx; bx = t; t = ay; ay = by; by = t; }
      const c0 = Math.max(0, Math.floor(ax)), c1 = Math.min(n - 1, Math.floor(bx));
      const k = bx - ax > 1e-6 ? (by - ay) / (bx - ax) : 0;
      for (let c = c0; c <= c1; c++) {
        const y0 = ay + k * (Math.max(ax, c) - ax), y1 = bx - ax > 1e-6 ? ay + k * (Math.min(bx, c + 1) - ax) : by;
        const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
        if (lo < (top[c] as number)) top[c] = lo;
        if (hi > (bottom[c] as number)) bottom[c] = hi;
      }
    };
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] as number, b = index[i + 1] as number, c = index[i + 2] as number;
      edge(a, b); edge(b, c); edge(c, a);
    }
  }
}

export function screenBounds(list: readonly Placed[]): ScreenBox {
  const r: ScreenBox = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const v = new THREE.Vector3();
  for (const p of list) {
    const pos = p.geometry.getAttribute('position').array as Float32Array;
    for (let i = 0; i < pos.length; i += 3) {
      v.set(pos[i] as number, pos[i + 1] as number, pos[i + 2] as number);
      if (p.matrix) v.applyMatrix4(p.matrix);
      const sx = (v.x - v.z) * 64, sy = (v.x + v.z) * 32 - v.y * C30Z;
      if (sx < r.x0) r.x0 = sx; if (sx > r.x1) r.x1 = sx;
      if (sy < r.y0) r.y0 = sy; if (sy > r.y1) r.y1 = sy;
    }
  }
  return r;
}

/** One rectangle cut out of a rendered image, in zoom-1 screen pixels, with its anchor in the same space. */
export interface Cut { key: string; x0: number; y0: number; x1: number; y1: number; ax: number; ay: number }

interface Job { px: number; py: number; ox: number; oy: number; cuts: readonly Cut[] }

/**
 * Collects many small renders in the off-screen target, each lit on its own, and copies them to the atlas pages with
 * a single read of the GPU canvas.
 */
export class SpriteBatch {
  private readonly scratch = make2d(TARGET, TARGET);
  private jobs: Job[] = [];
  private x = 0;
  private y = 0;
  private row = 0;
  private fresh = true;
  /** Number of target flushes, for the statistics. */
  flushes = 0;
  constructor(private readonly engine: Engine, private readonly pages: PageSet, readonly scale: number) {}

  /** True when a w x h (zoom-1 px) image still fits without flushing. */
  render(box: ScreenBox, cuts: readonly Cut[], draw: (first: boolean) => void): void {
    const s = this.scale;
    const w = Math.ceil((box.x1 - box.x0) * s) + 6, h = Math.ceil((box.y1 - box.y0) * s) + 6;
    if (w > TARGET || h > TARGET) throw new Error(`Render of ${w}x${h} exceeds the target`);
    if (this.x + w > TARGET) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > TARGET) this.flush();
    // The world pixel grid is kept: screen origin lands on whole baked pixels.
    const px0 = Math.floor(box.x0 * s) - 3, py0 = Math.floor(box.y0 * s) - 3;
    this.engine.isoCamera((px0 - this.x) / s, (py0 - this.y) / s, s);
    this.engine.region = { x: this.x, y: this.y, w, h };
    draw(this.fresh);
    this.engine.region = null;
    this.fresh = false;
    this.jobs.push({ px: this.x, py: this.y, ox: px0, oy: py0, cuts });
    this.x += w;
    this.row = Math.max(this.row, h);
  }

  flush(): void {
    if (this.jobs.length === 0) return;
    const used = Math.min(TARGET, this.y + this.row);
    const { ctx, canvas } = this.scratch;
    ctx.globalCompositeOperation = 'copy';
    this.engine.copyOut(ctx, TARGET, used, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    const s = this.scale;
    // Tallest first: shelves pack far better, whatever order the strips of a sloping roof come in.
    const all = this.jobs.flatMap((j) => j.cuts.map((c) => ({ j, c }))).sort((a, b) => b.c.y1 - b.c.y0 - (a.c.y1 - a.c.y0));
    for (const { j, c } of all) {
      const x0 = Math.floor(c.x0 * s), y0 = Math.floor(c.y0 * s), x1 = Math.ceil(c.x1 * s), y1 = Math.ceil(c.y1 * s);
      const w = x1 - x0, h = y1 - y0;
      const at = this.pages.alloc(w, h);
      at.ctx.drawImage(canvas, x0 - j.ox + j.px, y0 - j.oy + j.py, w, h, at.x, at.y, w, h);
      this.pages.frames[c.key] = { page: at.page, x: at.x, y: at.y, w, h, ax: c.ax * s - x0, ay: c.ay * s - y0 };
    }
    this.jobs = [];
    this.x = this.y = this.row = 0;
    this.fresh = true;
    this.flushes++;
  }
  dispose(): void { this.scratch.canvas.width = this.scratch.canvas.height = 1; }
}
