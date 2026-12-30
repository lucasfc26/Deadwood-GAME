import type * as THREE from 'three';

/** A rectangle that nobody sees through: a house from the street, or its own walls from within. */
export interface Block { x0: number; y0: number; x1: number; y1: number; height: number }
/** An opening in an outer wall, seen from above. */
export interface Gap { ax: number; ay: number; bx: number; by: number }
interface Shade extends Block { mid: number; half: number; reach: number }
interface Slit { mid: number; half: number }
const turn = (a: number): number => (a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a);

/**
 * Finds out what stands wholly behind a house, or beyond the walls of the room one is in, before any of it is sent to the graphics card.
 * Works on the plan of the town, so it costs a few comparisons per thing. It only ever errs towards drawing too much.
 */
export class Screen {
  private x = 0; private y = 0; private z = 0;
  private readonly shades: Shade[] = [];
  private slits: Slit[] | null = null;

  /** `gaps`: windows and open doors of the house the eye is in; null in the open. */
  set(eye: THREE.Vector3, blocks: Iterable<Block>, gaps: readonly Gap[] | null): void {
    this.x = eye.x; this.y = eye.z; this.z = eye.y; this.shades.length = 0; this.slits = null;
    if (gaps) {
      this.slits = [];
      for (const g of gaps) {
        // Standing in the doorway: everything is open.
        if (Math.hypot((g.ax + g.bx) / 2 - this.x, (g.ay + g.by) / 2 - this.y) < 1) { this.slits = null; break; }
        const a = Math.atan2(g.ay - this.y, g.ax - this.x), half = Math.abs(turn(Math.atan2(g.by - this.y, g.bx - this.x) - a)) / 2;
        this.slits.push({ mid: turn(a + turn(Math.atan2(g.by - this.y, g.bx - this.x) - a) / 2), half });
      }
    }
    for (const b of blocks) {
      if (this.x > b.x0 - 0.3 && this.x < b.x1 + 0.3 && this.y > b.y0 - 0.3 && this.y < b.y1 + 0.3) continue;
      const mid = Math.atan2((b.y0 + b.y1) / 2 - this.y, (b.x0 + b.x1) / 2 - this.x); let lo = 0, hi = 0, reach = 0;
      for (const cx of [b.x0, b.x1]) for (const cy of [b.y0, b.y1]) { const d = turn(Math.atan2(cy - this.y, cx - this.x) - mid); lo = Math.min(lo, d); hi = Math.max(hi, d); reach = Math.max(reach, Math.hypot(cx - this.x, cy - this.y)); }
      this.shades.push({ ...b, mid: turn(mid + (lo + hi) / 2), half: (hi - lo) / 2, reach });
    }
    // The widest hide the most.
    this.shades.sort((a, b) => b.half - a.half); if (this.shades.length > 8) this.shades.length = 8;
  }
  clear(): void { this.shades.length = 0; this.slits = null; }

  /** `px`, `py`: place on the map; `pz`: height; `r`: radius of a ball around the thing. */
  hides(px: number, py: number, pz: number, r: number): boolean {
    if (!this.slits && this.shades.length === 0) return false;
    const dx = px - this.x, dy = py - this.y, d = Math.hypot(dx, dy);
    if (d <= r + 0.1) return false;
    const a = Math.atan2(dy, dx), half = Math.asin(Math.min(1, r / d));
    if (this.slits && !this.slits.some((s) => Math.abs(turn(a - s.mid)) < half + s.half + 0.02)) return true;
    for (const s of this.shades) {
      if (Math.abs(turn(a - s.mid)) + half > s.half) continue;
      // Past the far side of the house, and not higher than its roof line.
      const tx = dx === 0 ? Infinity : ((dx > 0 ? s.x1 : s.x0) - this.x) / dx, ty = dy === 0 ? Infinity : ((dy > 0 ? s.y1 : s.y0) - this.y) / dy;
      if (Math.min(tx, ty) > 1) continue;
      const top = pz + r - this.z;
      if (top <= 0 ? s.height > this.z : top / (d - r) <= (s.height - this.z) / s.reach) return true;
    }
    return false;
  }
}
