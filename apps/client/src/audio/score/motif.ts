import type { Rng } from '@deadwood/shared';

/** A melodic cell in scale steps, so it can move through keys, modes and chords and still be recognised. */
export interface MotifNote {
  /** Beats from the start of the motif. */
  at: number;
  /** Beats. */
  len: number;
  /** Scale steps from the anchor. */
  step: number;
}
export interface Motif {
  beats: number;
  notes: MotifNote[];
}

/**
 * The identity of the game: a pickup from the fifth below, an open leap to the fifth above and a slow walk home.
 * Every mood quotes it in its own accent; the win themes state it whole.
 */
export const DEADWOOD_CALL: Motif = {
  beats: 8,
  notes: [
    { at: 0, len: 0.5, step: -3 }, { at: 0.5, len: 0.5, step: 0 }, { at: 1, len: 2.5, step: 4 }, { at: 3.5, len: 0.5, step: 3 },
    { at: 4, len: 1, step: 2 }, { at: 5, len: 1, step: 1 }, { at: 6, len: 2, step: 0 },
  ],
};

export type RhythmFeel = 'calm' | 'lilt' | 'lively' | 'sparse' | 'march';
/** Onsets in beats over one 4-beat bar. */
const CELLS: Record<RhythmFeel, readonly (readonly number[])[]> = {
  calm: [[0, 1.5, 2], [0, 2, 3], [0, 1, 2], [0, 0.5, 1, 3], [0, 3], [1, 2, 3], [0, 1.5, 3]],
  lilt: [[0, 1, 1.5, 2], [0, 1.5, 2, 3], [0.5, 1, 2, 3], [0, 0.5, 1, 2, 3], [0, 1, 2, 2.5, 3], [0, 2, 2.5, 3]],
  lively: [[0, 0.5, 1, 1.5, 2, 3], [0, 1, 1.5, 2, 2.5, 3], [0, 0.5, 1, 2, 2.5, 3], [0, 1, 1.5, 2.5, 3], [0.5, 1, 1.5, 2, 3], [0, 0.5, 1.5, 2, 3, 3.5]],
  sparse: [[0], [0, 3], [0, 2], [1, 2], [0, 2.5], [2, 3]],
  march: [[0, 1.5, 2], [0, 2], [0, 1.5, 2, 3], [0, 3, 3.5], [0, 2, 3.5]],
};

/** Contours read as gestures: arches, sighs, questions. */
const CONTOURS: readonly (readonly number[])[] = [[1, 1, -1, -1], [-1, -1, -1, 1], [1, -1, 1, 1], [1, 1, 1, -1], [-1, 1, 1, -1], [1, -1, -1, 1]];

export function makeMotif(rng: Rng, feel: RhythmFeel, bars: 1 | 2): Motif {
  const notes: MotifNote[] = [];
  const contour = rng.pick(CONTOURS);
  let step = rng.pick([0, 2, 4]);
  let leapt = 0;
  let first: readonly number[] | null = null;
  for (let bar = 0; bar < bars; bar++) {
    // The second bar often answers with the same rhythm: that is what makes a tune hummable.
    const cell: readonly number[] = first && rng.chance(0.4) ? first : rng.pick(CELLS[feel]);
    first ??= cell;
    const last = bar === bars - 1;
    const onsets = last && cell.length > 2 && rng.chance(0.6) ? cell.slice(0, -1) : cell;
    onsets.forEach((at, i) => {
      if (notes.length > 0) {
        const dir = leapt !== 0 ? -leapt : (contour[Math.floor((notes.length / 8) * 4) % 4] ?? 1);
        const size = leapt === 0 && rng.chance(0.22) ? rng.pick([2, 3, 4]) : rng.chance(0.12) ? 0 : 1;
        // A leap is always recovered by step in the other direction.
        leapt = size > 1 ? dir : 0;
        step += dir * size;
        if (step > 7) step -= 2;
        if (step < -4) step += 2;
      }
      const next = onsets[i + 1] ?? (last ? 4 : 4);
      notes.push({ at: bar * 4 + at, len: next - at, step });
    });
  }
  return { beats: bars * 4, notes };
}

const map = (m: Motif, f: (n: MotifNote, i: number) => MotifNote): Motif => ({ beats: m.beats, notes: m.notes.map(f) });
export const transpose = (m: Motif, steps: number): Motif => map(m, (n) => ({ ...n, step: n.step + steps }));
export function invert(m: Motif): Motif {
  const axis = m.notes[0]?.step ?? 0;
  return map(m, (n) => ({ ...n, step: 2 * axis - n.step }));
}
/** The head of the motif, stated and then sequenced a step away: classic way to build tension. */
export function sequence(m: Motif, by: number): Motif {
  const half = m.beats / 2;
  const head = m.notes.filter((n) => n.at < half).map((n) => ({ ...n, len: Math.min(n.len, half - n.at) }));
  return { beats: m.beats, notes: [...head, ...head.map((n) => ({ ...n, at: n.at + half, step: n.step + by }))] };
}
/** Leaves the long and the strong notes. */
export function thin(m: Motif): Motif {
  const kept = m.notes.filter((n, i) => i === 0 || n.len >= 1 || n.at % 2 === 0);
  return { beats: m.beats, notes: kept.map((n, i) => ({ ...n, len: (kept[i + 1]?.at ?? m.beats) - n.at })) };
}
/** Fills long notes with neighbours, as a player does the second time around. */
export function ornament(m: Motif, rng: Rng): Motif {
  const notes: MotifNote[] = [];
  m.notes.forEach((n, i) => {
    const next = m.notes[i + 1];
    if (n.len >= 1 && rng.chance(0.55)) {
      const half = n.len >= 2 ? n.len - 0.5 : n.len / 2;
      const target = next ? next.step : n.step;
      const passing = Math.abs(target - n.step) === 2 ? (n.step + target) / 2 : n.step + (target >= n.step ? 1 : -1);
      notes.push({ ...n, len: half }, { at: n.at + half, len: n.len - half, step: passing });
    } else notes.push(n);
  });
  return { beats: m.beats, notes };
}
/** Same opening, different ending, landing on `step`. */
export function cadence(m: Motif, step: number): Motif {
  const cut = m.beats - 2;
  const head = m.notes.filter((n) => n.at < cut).map((n) => ({ ...n, len: Math.min(n.len, cut - n.at) }));
  const last = head[head.length - 1];
  if (last && Math.abs(last.step - step) > 2) last.step = step + (last.step > step ? 1 : -1);
  return { beats: m.beats, notes: [...head, { at: cut, len: 2, step }] };
}
/** Fingerprint of shape and rhythm, for the "never repeats endlessly" checks. */
export const motifId = (m: Motif): string => m.notes.map((n) => `${n.at}:${n.step}`).join(' ');
