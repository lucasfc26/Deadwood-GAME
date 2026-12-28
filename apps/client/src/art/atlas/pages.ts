import type { BakedFrame } from '../../contracts';

export const PAGE = 4096;

export function make2d(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return { canvas, ctx };
}

interface Step { x: number; y: number; w: number }
interface Page { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; line: Step[]; holes: { x: number; y: number; w: number; h: number }[]; bottom: number }

/**
 * Packs frames into 4096x4096 pages along a skyline: each frame goes where its lower edge ends highest, and the space
 * that gets buried under it is remembered for small frames. Facade strips have sloping heights, which rows waste.
 */
export class PageSet {
  private readonly pages: Page[] = [];
  readonly frames: Record<string, BakedFrame> = {};
  constructor(private readonly pad = 2) {}

  alloc(w: number, h: number): { page: number; x: number; y: number; ctx: CanvasRenderingContext2D } {
    const W = Math.ceil(w) + this.pad, H = Math.ceil(h) + this.pad;
    if (W > PAGE || H > PAGE) throw new Error(`Frame of ${W}x${H} exceeds the page size`);
    for (let i = 0; i < this.pages.length; i++) {
      const p = this.pages[i] as Page, at = this.hole(p, W, H) ?? this.sky(p, W, H);
      if (at) { p.bottom = Math.max(p.bottom, at.y + H); return { page: i, x: at.x, y: at.y, ctx: p.ctx }; }
    }
    this.pages.push({ ...make2d(PAGE, PAGE), line: [{ x: 0, y: 0, w: PAGE }], holes: [], bottom: 0 });
    return this.alloc(w, h);
  }

  private hole(p: Page, W: number, H: number): { x: number; y: number } | null {
    let at = -1, cost = Infinity;
    for (let k = 0; k < p.holes.length; k++) { const f = p.holes[k]!; if (f.w >= W && f.h >= H) { const c = f.w * f.h; if (c < cost) { cost = c; at = k; } } }
    if (at < 0) return null;
    const f = p.holes.splice(at, 1)[0]!;
    const right = { x: f.x + W, y: f.y, w: f.w - W, h: f.w - W > f.h - H ? f.h : H }, below = { x: f.x, y: f.y + H, w: f.w - W > f.h - H ? W : f.w, h: f.h - H };
    for (const q of [right, below]) if (q.w > 8 && q.h > 8) p.holes.push(q);
    return f;
  }

  private sky(p: Page, W: number, H: number): { x: number; y: number } | null {
    const { line } = p;
    let best = -1, by = 0, cost = Infinity;
    for (let i = 0; i < line.length; i++) {
      const x = line[i]!.x;
      if (x + W > PAGE) break;
      let y = 0, left = W, waste = 0, k = i;
      for (; left > 0; k++) { const s = line[k]!; y = Math.max(y, s.y); left -= s.w; }
      if (y + H > PAGE) continue;
      left = W; for (let q = i; q < k; q++) { const s = line[q]!; waste += (y - s.y) * Math.min(left, s.w); left -= s.w; }
      const c = y + H + (waste / W) * 1.5;
      if (c < cost) { cost = c; best = i; by = y; }
    }
    if (best < 0) return null;
    const x = line[best]!.x, end = x + W;
    // bury what lies underneath and raise the line
    let k = best;
    while (k < line.length && line[k]!.x < end) {
      const s = line[k]!, w = Math.min(s.x + s.w, end) - s.x;
      if (by - s.y > 8 && w > 8) p.holes.push({ x: s.x, y: s.y, w, h: by - s.y });
      if (s.x + s.w > end) { s.w = s.x + s.w - end; s.x = end; break; }
      line.splice(k, 1);
    }
    line.splice(best, 0, { x, y: by + H, w: W });
    for (let i = line.length - 1; i > 0; i--) { const a = line[i - 1]!, b = line[i]!; if (a.y === b.y) { a.w += b.w; line.splice(i, 1); } }
    return { x, y: by };
  }

  /** Crops the pages to what they use. `breathe` runs between pages. */
  async finish(breathe: () => Promise<void> = async () => undefined): Promise<HTMLCanvasElement[]> {
    const out: HTMLCanvasElement[] = [];
    for (const p of this.pages) {
      const h = Math.min(PAGE, Math.max(4, Math.ceil(p.bottom / 4) * 4));
      if (h > PAGE - 256) { out.push(p.canvas); continue; }
      const c = make2d(PAGE, h);
      c.ctx.drawImage(p.canvas, 0, 0);
      p.canvas.width = p.canvas.height = 1; // free the big backing store now
      out.push(c.canvas);
      await breathe();
    }
    return out;
  }
}
