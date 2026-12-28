import type { ActorView } from '@deadwood/protocol';
import type { AnimId, Facing, Level } from '@deadwood/shared';

const CLOCK_WINDOW = 48;

/**
 * Estimates `serverTime - localTime`. The least delayed packet of the last couple of seconds is the best witness of the
 * real offset; the others only tell how much jitter must be absorbed by the interpolation delay.
 */
export class ServerClock {
  private readonly samples = new Float64Array(CLOCK_WINDOW);
  private readonly lateness = new Float64Array(CLOCK_WINDOW);
  private count = 0;
  private head = 0;
  private offset = 0;
  private delay = 110;

  reset(): void {
    this.count = 0;
    this.head = 0;
    this.delay = 110;
  }

  observe(serverT: number, localT: number): void {
    const sample = serverT - localT;
    this.samples[this.head] = sample;
    this.head = (this.head + 1) % CLOCK_WINDOW;
    this.count = Math.min(CLOCK_WINDOW, this.count + 1);
    let best = -Infinity;
    for (let i = 0; i < this.count; i++) if (this.samples[i]! > best) best = this.samples[i]!;
    if (this.count === 1 || Math.abs(best - this.offset) > 300) this.offset = best;
    else this.offset += Math.max(-1.5, Math.min(1.5, best - this.offset));

    for (let i = 0; i < this.count; i++) this.lateness[i] = best - this.samples[i]!;
    const view = this.lateness.subarray(0, this.count);
    view.sort();
    const p90 = view[Math.floor((this.count - 1) * 0.9)]!;
    // One tick to have two samples to blend, plus the usual jitter, plus a frame of margin.
    const wanted = Math.max(100, Math.min(220, 50 + p90 + 25));
    this.delay += Math.max(-1, Math.min(2.5, wanted - this.delay));
  }

  /** Server time estimate for a local instant. */
  now(localT: number): number {
    return localT + this.offset;
  }
  /** Instant at which remote actors are drawn. */
  renderTime(localT: number): number {
    return localT + this.offset - this.delay;
  }
  get delayMs(): number {
    return this.delay;
  }
}

export interface ActorPose {
  x: number;
  y: number;
  level: Level;
  facing: Facing;
  anim: AnimId;
  seen: ActorView['seen'];
  carrying: string | undefined;
  rest: ActorView['rest'];
  /** Tiles per second. */
  speed: number;
  /** False once the server stopped mentioning the actor (as of the render time). */
  present: boolean;
}
export const newPose = (): ActorPose => ({
  x: 0, y: 0, level: 0, facing: 0, anim: 'idle', seen: 'clear', carrying: undefined, rest: undefined, speed: 0, present: false,
});

interface Sample {
  t: number;
  x: number;
  y: number;
  level: Level;
  facing: Facing;
  anim: AnimId;
  seen: ActorView['seen'];
  carrying: string | undefined;
  rest: ActorView['rest'];
}

const RING = 24;
export const MAX_EXTRAPOLATION_MS = 120;
/** Faster than anybody can walk: the actor used stairs or was moved by the server. */
const TELEPORT_SPEED = 14;

/** Time-ordered buffer of one remote actor. Tolerates lost, late and duplicated snapshots. */
export class ActorTrack {
  private readonly ring: Sample[] = Array.from({ length: RING }, () => ({
    t: -1, x: 0, y: 0, level: 0 as Level, facing: 0 as Facing, anim: 'idle' as AnimId, seen: 'clear' as const, carrying: undefined, rest: undefined,
  }));
  /** Number of valid samples; ring[0..count) is ordered by t. */
  private count = 0;
  private goneAt = Infinity;

  get lastT(): number {
    return this.count > 0 ? this.ring[this.count - 1]!.t : -Infinity;
  }

  push(t: number, a: ActorView): void {
    let i = this.count;
    while (i > 0 && this.ring[i - 1]!.t > t) i--;
    if (i > 0 && this.ring[i - 1]!.t === t) return;
    const ring = this.ring;
    if (this.count === RING) {
      if (i === 0) return;
      // Recycle the oldest slot instead of allocating.
      const oldest = ring[0]!;
      for (let j = 1; j < RING; j++) ring[j - 1] = ring[j]!;
      ring[RING - 1] = oldest;
      this.count--;
      i--;
    }
    const slot = ring[this.count]!;
    for (let j = this.count; j > i; j--) ring[j] = ring[j - 1]!;
    ring[i] = slot;
    slot.t = t;
    slot.x = a.x;
    slot.y = a.y;
    slot.level = a.level;
    slot.facing = a.facing;
    slot.anim = a.anim;
    slot.seen = a.seen;
    slot.carrying = a.carrying;
    slot.rest = a.rest;
    this.count++;
    if (this.goneAt !== Infinity && t >= this.goneAt) {
      // Back in sight: whatever happened in between is unknown, so do not draw a slide between the two places.
      if (i === this.count - 1) {
        ring[i] = ring[0]!;
        ring[0] = slot;
        this.count = 1;
      }
      this.goneAt = Infinity;
    }
  }

  /** A snapshot at `t` did not mention the actor. */
  absent(t: number): void {
    if (t > this.lastT && this.goneAt === Infinity) this.goneAt = t;
  }

  sample(t: number, out: ActorPose): ActorPose {
    if (this.count === 0) {
      out.present = false;
      return out;
    }
    let hi = 0;
    while (hi < this.count && this.ring[hi]!.t <= t) hi++;
    out.present = t < this.goneAt;
    if (hi === 0) {
      // Not drawn before its first sighting.
      this.copy(this.ring[0]!, out);
      out.speed = 0;
      out.present = false;
      return out;
    }
    const a = this.ring[hi - 1]!;
    this.copy(a, out);
    if (hi < this.count) {
      const b = this.ring[hi]!;
      const span = b.t - a.t;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (a.level !== b.level || a.rest !== b.rest || dist / span > TELEPORT_SPEED / 1000) {
        out.speed = 0;
        return out;
      }
      const k = (t - a.t) / span;
      out.x = a.x + (b.x - a.x) * k;
      out.y = a.y + (b.y - a.y) * k;
      out.speed = (dist / span) * 1000;
      if (k > 0.5) out.facing = b.facing;
      return out;
    }
    // Starved: carry on for a moment along the last known velocity, then wait.
    out.speed = 0;
    if (hi >= 2 && this.goneAt === Infinity) {
      const p = this.ring[hi - 2]!;
      const span = a.t - p.t;
      const dist = Math.hypot(a.x - p.x, a.y - p.y);
      if (p.level === a.level && span > 0 && span <= 200 && dist / span <= TELEPORT_SPEED / 1000) {
        const ahead = Math.min(MAX_EXTRAPOLATION_MS, t - a.t);
        out.x = a.x + ((a.x - p.x) / span) * ahead;
        out.y = a.y + ((a.y - p.y) / span) * ahead;
        out.speed = t - a.t < MAX_EXTRAPOLATION_MS ? (dist / span) * 1000 : 0;
      }
    }
    return out;
  }

  private copy(s: Sample, out: ActorPose): void {
    out.x = s.x;
    out.y = s.y;
    out.level = s.level;
    out.facing = s.facing;
    out.anim = s.anim;
    out.seen = s.seen;
    out.carrying = s.carrying;
    out.rest = s.rest;
  }
}
