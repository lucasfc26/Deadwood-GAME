import type { ReplayTrack, TimelineEntry } from '@deadwood/protocol';

/** Pure replay maths: everything the "A Verdade" screen needs to know about time and position. */
const STRIDE = 4;
export interface Pose {
  x: number;
  y: number;
  level: number;
  alive: boolean;
}
export type Track = readonly number[];
type PhaseSpan = ReplayTrack['phases'][number];

export const sampleCount = (track: Track): number => Math.floor(track.length / STRIDE);
export function replayDuration(r: Pick<ReplayTrack, 'stepMs' | 'tracks' | 'phases'>): number {
  const samples = Math.max(0, ...Object.values(r.tracks).map(sampleCount));
  return Math.max((samples - 1) * r.stepMs, r.phases.at(-1)?.to ?? 0, 0);
}
const raw = (track: Track, i: number): Pose => ({
  x: (track[i * STRIDE] ?? 0) / 10, y: (track[i * STRIDE + 1] ?? 0) / 10, level: track[i * STRIDE + 2] ?? 0, alive: (track[i * STRIDE + 3] ?? 0) === 1,
});
/** Nobody runs faster than ~5 tiles/s, so a longer hop is a stairway, a trial seat or a respawn: cut, do not slide. */
const isJump = (a: Pose, b: Pose, stepMs: number): boolean => a.level !== b.level || Math.hypot(a.x - b.x, a.y - b.y) > Math.max(2, (stepMs / 1000) * 9);

export function poseAt(track: Track, stepMs: number, t: number): Pose | null {
  const n = sampleCount(track);
  if (n === 0) return null;
  const at = Math.min(n - 1, Math.max(0, t / stepMs));
  const i = Math.floor(at);
  const a = raw(track, i);
  if (i + 1 >= n) return a;
  const b = raw(track, i + 1);
  const k = at - i;
  if (isJump(a, b, stepMs)) return k < 0.5 ? a : b;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, level: a.level, alive: a.alive };
}

/** Polylines walked in [from, to]; broken wherever the track jumps or the walker is dead. */
export function trailOf(track: Track, stepMs: number, from: number, to: number): Pose[][] {
  const n = sampleCount(track);
  if (n === 0 || to <= from) return [];
  const out: Pose[][] = [];
  let line: Pose[] = [];
  const push = (p: Pose | null) => {
    if (!p) return;
    const last = line.at(-1);
    if (!p.alive || (last && isJump(last, p, stepMs))) { if (line.length > 1) out.push(line); line = []; }
    if (p.alive) line.push(p);
  };
  push(poseAt(track, stepMs, from));
  for (let i = Math.floor(Math.max(0, from) / stepMs) + 1; i * stepMs < to && i < n; i++) push(raw(track, i));
  push(poseAt(track, stepMs, to));
  if (line.length > 1) out.push(line);
  return out;
}

/** First instant the track says "dead", or null for survivors. */
export function deathTime(track: Track, stepMs: number): number | null {
  const n = sampleCount(track);
  for (let i = 0; i < n; i++) if (!raw(track, i).alive) return i * stepMs;
  return null;
}
export const phaseAt = (phases: readonly PhaseSpan[], t: number): PhaseSpan | null =>
  phases.find((p) => t >= p.from && t < p.to) ?? (t >= (phases.at(-1)?.to ?? Infinity) ? (phases.at(-1) ?? null) : null);

export const sortTimeline = (timeline: readonly TimelineEntry[]): TimelineEntry[] => [...timeline].sort((a, b) => a.t - b.t);
/** Index of the last moment at or before t, -1 before the first. `sorted` must be ordered by t. */
export function momentIndex(sorted: readonly Pick<TimelineEntry, 't'>[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid] as { t: number }).t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export const FOCUS_LEAD_MS = 2500;
export const FOCUS_TAIL_MS = 4500;
/** Key moment on stage at t: starts a little before it happens and lingers after. The most important one wins. */
export function focusAt(sorted: readonly TimelineEntry[], t: number, minImportance = 3): TimelineEntry | null {
  let best: TimelineEntry | null = null;
  for (let i = momentIndex(sorted, t + FOCUS_LEAD_MS); i >= 0; i--) {
    const e = sorted[i] as TimelineEntry;
    if (t - e.t > FOCUS_TAIL_MS) break;
    if (e.importance >= minImportance && (!best || e.importance > best.importance)) best = e;
  }
  return best;
}
/** Playback speed at t: races through quiet stretches and slows down so that a murder can actually be watched. */
export const directorSpeed = (base: number, focus: TimelineEntry | null): number => (focus ? Math.min(base, Math.max(1.5, base / 8)) : base);
