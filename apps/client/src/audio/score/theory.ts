import type { Rng } from '@deadwood/shared';

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
} as const;
export type ScaleName = keyof typeof SCALES;

export interface Key {
  /** Pitch class of the tonic, 0 = C. */
  tonic: number;
  scale: ScaleName;
}
export const mod12 = (n: number): number => ((n % 12) + 12) % 12;
export const isMinor = (k: Key): boolean => SCALES[k.scale][2] === 3;
export const inScale = (k: Key, midi: number): boolean => (SCALES[k.scale] as readonly number[]).includes(mod12(midi - k.tonic));

/** Scale step (0 = tonic of the octave nearest `centre`, may be negative) to MIDI. */
export function degreeToMidi(key: Key, degree: number, centre: number): number {
  const scale = SCALES[key.scale];
  const oct = Math.floor(degree / 7);
  return tonicNear(key, centre) + oct * 12 + scale[degree - oct * 7]!;
}
export function tonicNear(key: Key, centre: number): number {
  const up = mod12(key.tonic - centre);
  return centre + (up > 6 ? up - 12 : up);
}

export interface Chord {
  symbol: string;
  root: number;
  /** Pitch classes, root first. */
  pcs: number[];
}
const NUMERALS: Record<string, number> = { i: 0, ii: 2, iii: 4, iv: 5, v: 7, vi: 9, vii: 11 };
const QUALITY: Record<string, readonly number[]> = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], sus: [0, 5, 7], '5': [0, 7], dim: [0, 3, 6] };

/** 'I', 'iv', 'bVII', 'V7', 'im7', 'Vsus'... Case gives the quality, as on a lead sheet. */
export function parseChord(symbol: string, key: Key): Chord {
  const m = /^(b?)([ivIV]+)(m7|7|sus|5|dim)?$/.exec(symbol);
  if (!m) throw new Error(`Bad chord ${symbol}`);
  const roman = m[2]!;
  const minor = roman === roman.toLowerCase();
  const suffix = m[3] ?? '';
  const quality = QUALITY[minor && suffix === '7' ? 'm7' : suffix === '' && minor ? 'm' : suffix]!;
  const root = mod12(key.tonic + NUMERALS[roman.toLowerCase()]! - (m[1] ? 1 : 0));
  return { symbol, root, pcs: quality.map((q) => mod12(root + q)) };
}
export const chordHas = (c: Chord, midi: number): boolean => c.pcs.includes(mod12(midi));

/** Closest chord tone to `midi`; ties go down, the way a hand relaxes. */
export function nearestChordTone(c: Chord, midi: number): number {
  for (let d = 0; d <= 6; d++) {
    if (chordHas(c, midi - d)) return midi - d;
    if (chordHas(c, midi + d)) return midi + d;
  }
  return midi;
}
/** Moves by whole octaves into the range, never by any other interval. */
export function fold(midi: number, low: number, high: number): number {
  let m = midi;
  while (m < low) m += 12;
  while (m > high) m -= 12;
  return m;
}

const GUITAR_STRINGS = [40, 45, 50, 55, 59, 64] as const;
/** A chord as a hand would hold it in open position: root in the bass, then the lowest chord tone of each string. */
export function guitarShape(c: Chord): number[] {
  let first = 0;
  let base = 0;
  for (let s = 0; s < 4; s++) {
    const fret = mod12(c.root - GUITAR_STRINGS[s]!);
    if (fret <= 4) {
      first = s;
      base = GUITAR_STRINGS[s]! + fret;
      break;
    }
  }
  const notes = [base];
  for (let s = first + 1; s < 6; s++) {
    for (let fret = 0; fret <= 4; fret++) {
      const m = GUITAR_STRINGS[s]! + fret;
      if (chordHas(c, m) && m !== notes[notes.length - 1]) {
        notes.push(m);
        break;
      }
    }
  }
  return notes;
}

/** Open G banjo with a capo that follows the key. Index 0 is the short drone string, 1..4 run from the first string. */
export function banjoShape(c: Chord, key: Key): number[] {
  const capo = mod12(key.tonic - 7);
  const up = capo > 6 ? capo - 12 : capo;
  const drone = 67 + up;
  const strings = [62 + up, 59 + up, 55 + up, 50 + up].map((open) => {
    let m = open;
    while (!chordHas(c, m)) m++;
    return m < 50 ? m + 12 : m;
  });
  // The drone rings against everything, except when it would rub a semitone against the chord.
  const rub = c.pcs.some((pc) => mod12(pc - drone) === 1 || mod12(pc - drone) === 11) || !(inScale(key, drone) || chordHas(c, drone));
  return [rub ? nearestChordTone(c, drone) : drone, ...strings];
}

/** Next pad note: the chord tone nearest to the previous one, so voices glide instead of jumping. */
export function voiceLead(c: Chord, prev: number, low: number, high: number): number {
  let best = nearestChordTone(c, prev);
  if (best < low || best > high) best = nearestChordTone(c, fold(best, low, high));
  return fold(best, low, high);
}

export const pickKey = (rng: Rng, tonics: readonly number[], scale: ScaleName, avoid: number | null): Key => {
  const options = tonics.filter((t) => t !== avoid);
  return { tonic: rng.pick(options.length ? options : tonics), scale };
};
