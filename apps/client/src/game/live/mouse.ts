/** Below this many pixels nothing is ever doubted. */
const PLAIN = 70;
/** How much further than the movements just before it a single one may go. */
const LEAP = 5;
/** A doubtful movement waits this long for the next one to agree with it. */
const WAIT_MS = 70;
/** No hand does this between two reports. */
const ABSURD = 1500;

/**
 * Browsers now and then invent a movement of hundreds of pixels while they hold the pointer, usually against the way the
 * hand was going. A real flick grows from one report to the next and goes on; an invented one stands alone. So a
 * sudden jump is held back until the next report says the same.
 */
export class MouseFilter {
  /** Usual size of a movement lately; fades when the mouse rests. */
  private level = 0;
  private at = -Infinity;
  private doubt: { x: number; y: number; at: number } | null = null;
  readonly out = { x: 0, y: 0 };

  forget(): void { this.level = 0; this.at = -Infinity; this.doubt = null; }

  /** The movement to apply for this report, in `out`. */
  take(x: number, y: number, now: number): { x: number; y: number } {
    const { out } = this, size = Math.hypot(x, y); out.x = out.y = 0;
    if (size === 0) return out;
    this.level *= Math.exp(-Math.max(0, now - this.at) / 160); this.at = now;
    const held = this.doubt; this.doubt = null;
    if (size > ABSURD) return out;
    if (size <= Math.max(PLAIN, this.level * LEAP)) { this.level = Math.max(this.level * 0.8, size); out.x = x; out.y = y; return out; }
    const other = held && now - held.at < WAIT_MS ? Math.hypot(held.x, held.y) : 0;
    if (held && other > 0 && (held.x * x + held.y * y) / (other * size) > 0.8 && Math.min(size, other) / Math.max(size, other) > 0.3) {
      // Two alike in a row: it was a real flick after all, and nothing of it is lost.
      this.level = size; out.x = x + held.x; out.y = y + held.y; return out;
    }
    this.doubt = { x, y, at: now };
    return out;
  }
}
