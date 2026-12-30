/**
 * How sharp the picture may be on this machine: gives up sharpness before fluidity, and takes it back when there is time to spare.
 * Slowness that comes from elsewhere (a busy processor, a browser held at 30 Hz) is recognised by sharpness making no difference.
 */
export class Pace {
  /** Share of the wanted resolution, 0.5..1. */
  ease = 1;
  /** Smoothed, for display. */
  fps = 60;
  private sum = 0;
  private frames = 0;
  /** Mean frame time before the last step down, and what was given up for it. */
  private before: { ms: number; ease: number } | null = null;
  /** Time to wait before trying again; the first seconds of a match are never typical. */
  private rest = 3000;
  private patience = 20_000;
  private calm = 0;

  /** Returns true when `ease` changed. */
  frame(ms: number): boolean {
    // A pause, a hidden tab: says nothing about drawing.
    if (ms > 250) { this.sum = this.frames = 0; return false; }
    this.fps += (1000 / Math.max(1, ms) - this.fps) * 0.05;
    this.sum += ms; this.frames++;
    if (this.sum < 1000) return false;
    const mean = this.sum / this.frames, was = this.ease, { before } = this;
    this.rest = Math.max(0, this.rest - this.sum); this.sum = this.frames = 0;
    if (before) {
      this.before = null;
      if (mean > before.ms * 0.93) { this.ease = before.ease; this.rest = this.patience; this.patience = Math.min(300_000, this.patience * 2); return this.ease !== was; }
    }
    if (mean > 19.5) {
      this.calm = 0;
      if (this.rest === 0 && this.ease > 0.5) { this.before = { ms: mean, ease: this.ease }; this.ease = Math.max(0.5, this.ease * 0.82); }
    } else if (++this.calm >= (mean < 9 ? 2 : 5) && this.ease < 1 && mean < 14) { this.calm = 0; this.ease = Math.min(1, this.ease * (mean < 9 ? 1.3 : 1.1)); }
    return this.ease !== was;
  }
  reset(): void { this.ease = 1; this.before = null; this.rest = 0; this.sum = this.frames = this.calm = 0; }
}
