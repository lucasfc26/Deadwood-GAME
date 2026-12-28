/** Accompaniment: how each player turns one bar of harmony into notes. */
import type { Rng } from '@deadwood/shared';
import type { Articulation, InstrumentId } from '../dsp/instruments';
import { RANGES } from '../dsp/instruments';
import type { ChordSpan, Role, SectionLabel } from './types';
import {
  banjoShape, chordHas, fold, guitarShape, inScale, isMinor, mod12, voiceLead, type Chord, type Key,
} from './theory';

export interface Written {
  /** Beats from the start of the section. */
  beat: number;
  len: number;
  inst: InstrumentId;
  midi: number;
  vel: number;
  art?: Articulation;
  role: Role;
  passing?: true;
}
export interface Bar {
  index: number;
  bars: number;
  /** Beat at which the bar starts. */
  at: number;
  spans: ChordSpan[];
  next: Chord;
  key: Key;
  /** 0..1 */
  energy: number;
  label: SectionLabel;
  /** Last bar of a phrase: room for a fill. */
  fill: boolean;
  rng: Rng;
  /** Player memory that survives across bars and sections (voice leading, last pattern). */
  memo: Map<string, number>;
  put(n: Written): void;
}
export type Pattern = (b: Bar) => void;

const spanAt = (b: Bar, beat: number): Chord =>
  (b.spans.find((s) => beat >= s.at && beat < s.at + s.beats) ?? b.spans[b.spans.length - 1]!).chord;

/** Picks an index different from the one used in the previous bar most of the time. */
function vary(b: Bar, slot: string, count: number, stay = 0.45): number {
  const prev = b.memo.get(slot);
  if (prev !== undefined && prev < count && b.rng.chance(stay)) return prev;
  let pick = b.rng.int(0, count - 1);
  if (pick === prev) pick = (pick + 1) % count;
  b.memo.set(slot, pick);
  return pick;
}

/** Strings are crossed one after the other: a strum is a very fast arpeggio. */
function strum(b: Bar, beat: number, notes: number[], vel: number, len: number, inst: 'guitar' | 'banjo', art: Articulation = 'plain', spread = 0.022): void {
  notes.forEach((midi, i) => b.put({ beat: beat + i * spread, len, inst, midi, vel: vel * (0.82 + 0.06 * i), art, role: 'comp' }));
}

const [BL, BH] = RANGES.bass;
const bassNote = (pc: number): number => fold(BL + mod12(pc - BL), BL, 45);
const fifthOf = (c: Chord): number => c.pcs.find((pc) => mod12(pc - c.root) === 7) ?? c.root;

/** Two or three steps that lead into the next root from below or above. */
function approach(b: Bar, target: number, steps: number): { midi: number; passing?: true }[] {
  const up = b.rng.chance(0.6) && target - BL >= 4;
  const out: { midi: number; passing?: true }[] = [];
  let m = target;
  for (let i = 0; i < steps; i++) {
    m += up ? -1 : 1;
    while (!inScale(b.key, m)) m += up ? -1 : 1;
    out.unshift({ midi: m });
  }
  // The last step may be chromatic: the classic country walk.
  if (steps > 1 && b.rng.chance(0.3)) {
    const c = target + (up ? -1 : 1);
    out[steps - 1] = inScale(b.key, c) || chordHas(b.next, c) ? { midi: c } : { midi: c, passing: true };
  }
  return out;
}

const boomChick: Pattern = (b) => {
  const v = 0.42 + 0.22 * b.energy;
  for (let q = 0; q < 4; q++) {
    const chord = spanAt(b, b.at + q);
    const shape = guitarShape(chord);
    if (q % 2 === 0) {
      const alt = shape.find((m, i) => i > 0 && m <= 52) ?? shape[0]!;
      b.put({ beat: b.at + q, len: 0.9, inst: 'guitar', midi: q === 0 ? shape[0]! : alt, vel: v + 0.08, role: 'comp' });
    } else {
      const top = shape.slice(-3);
      strum(b, b.at + q, top, v * 0.8, 0.45, 'guitar', b.rng.chance(0.2) ? 'mute' : 'plain');
      if (b.rng.chance(0.12 + 0.45 * b.energy)) strum(b, b.at + q + 0.5, top.slice().reverse().slice(0, 2), v * 0.5, 0.4, 'guitar');
    }
  }
};

/** Thumb keeps two strings walking while the fingers syncopate above. */
const TRAVIS: readonly (readonly (readonly [beat: number, voice: number])[])[] = [
  [[0, 3], [1.5, 2], [2.5, 3]], [[0.5, 2], [1.5, 3], [2, 2], [3.5, 3]], [[0, 2], [0.5, 3], [1.5, 2], [2.5, 3], [3.5, 2]], [[1, 3], [1.5, 2], [2.5, 3]],
  [[0.5, 3], [2.5, 2], [3, 3]],
];
const travis: Pattern = (b) => {
  const v = 0.36 + 0.24 * b.energy;
  for (let q = 0; q < 4; q++) {
    if (b.energy < 0.3 && q % 2 === 1 && b.rng.chance(0.6)) continue;
    const s = guitarShape(spanAt(b, b.at + q));
    b.put({ beat: b.at + q, len: 1, inst: 'guitar', midi: q % 2 ? s[2] ?? s[0]! : q === 0 ? s[0]! : s[1] ?? s[0]!, vel: v * (q % 2 ? 0.72 : 1), role: 'comp' });
  }
  for (const [at, voice] of TRAVIS[vary(b, 'travis', TRAVIS.length)]!) {
    if (!b.rng.chance(0.62 + 0.35 * b.energy)) continue;
    const s = guitarShape(spanAt(b, b.at + at));
    b.put({ beat: b.at + at, len: 1.2, inst: 'guitar', midi: s[s.length - (voice === 3 ? 1 : 2)]!, vel: v * 0.85, role: 'comp', art: b.rng.chance(0.07) ? 'hammer' : 'plain' });
  }
};

const ARPS: readonly (readonly number[])[] = [[0, 2, 3, 4, 3, 2, 3, 4], [0, 3, 2, 4, 3, 5, 4, 3], [0, 2, 4, 3, 5, 3, 4, 2], [0, 1, 2, 3, 4, 3, 2, 1], [0, 4, 3, 5, 2, 4, 3, 2]];
const arpeggio: Pattern = (b) => {
  const pattern = ARPS[vary(b, 'arp', ARPS.length)]!;
  const v = 0.36 + 0.22 * b.energy;
  pattern.forEach((string, i) => {
    if (i % 2 === 1 && !b.rng.chance(0.5 + 0.5 * b.energy)) return;
    if (i > 5 && b.label === 'outro' && b.index === b.bars - 1) return;
    const s = guitarShape(spanAt(b, b.at + i / 2));
    b.put({ beat: b.at + i / 2, len: 2.5, inst: 'guitar', midi: s[Math.min(string, s.length - 1)]!, vel: v * (i === 0 ? 1.12 : i % 2 ? 0.74 : 0.9), role: 'comp' });
  });
};

const wideChord: Pattern = (b) => {
  const s = guitarShape(b.spans[0]!.chord);
  strum(b, b.at, s, 0.34 + 0.2 * b.energy, 3.8, 'guitar', 'plain', 0.06);
  if (b.fill && b.rng.chance(0.5)) {
    b.put({ beat: b.at + 2.5, len: 1.4, inst: 'guitar', midi: fold(s[s.length - 1]! + 12, 64, 79), vel: 0.3, role: 'comp', art: 'harmonic' });
  }
};

/** Low strings through an old amplifier. Whole notes, a slow walk at the end of the phrase. */
const tremoloGuitar: Pattern = (b) => {
  const c = b.spans[0]!.chord;
  const s = guitarShape(c);
  const v = 0.42 + 0.25 * b.energy;
  b.put({ beat: b.at, len: 3.8, inst: 'guitar', midi: s[0]!, vel: v, role: 'comp', art: 'tremolo' });
  if (b.rng.chance(0.55)) b.put({ beat: b.at + 1.5, len: 2.4, inst: 'guitar', midi: s[Math.min(3, s.length - 1)]!, vel: v * 0.6, role: 'comp', art: 'tremolo' });
  if (b.rng.chance(0.3 + 0.3 * b.energy)) b.put({ beat: b.at + b.rng.pick([2, 2.5, 3]), len: 1.8, inst: 'guitar', midi: s[s.length - 1]!, vel: v * 0.5, role: 'comp', art: 'tremolo' });
};

/** Right-hand rolls, as string indexes of `banjoShape` (0 = short drone string). */
const ROLLS: readonly (readonly number[])[] = [
  [3, 2, 1, 0, 2, 1, 0, 1], [2, 1, 0, 2, 1, 0, 2, 1], [1, 2, 0, 1, 2, 0, 1, 2], [3, 2, 0, 1, 4, 2, 0, 1], [3, 2, 1, 0, 1, 2, 3, 1], [4, 2, 1, 0, 3, 2, 1, 0],
];
function roll(b: Bar, div: number, vel: number, density: number): void {
  const steps = 4 / div;
  let pattern = ROLLS[vary(b, 'roll', ROLLS.length, 0.35)]!;
  for (let i = 0; i < steps; i++) {
    if (i === 8) pattern = ROLLS[vary(b, 'roll', ROLLS.length, 0.35)]!;
    const accent = i % (1 / div) === 0;
    if (!accent && !b.rng.chance(density)) continue;
    const shape = banjoShape(spanAt(b, b.at + i * div), b.key);
    const string = pattern[i % 8]!;
    b.put({
      beat: b.at + i * div, len: div * 2.5, inst: 'banjo', midi: shape[string]!, role: 'comp',
      vel: vel * (accent ? 1 : 0.76) * (string === 0 ? 0.82 : 1), art: string === 3 && b.rng.chance(0.18) ? 'hammer' : 'plain',
    });
  }
}
const banjoRoll: Pattern = (b) => roll(b, 0.5, 0.36 + 0.2 * b.energy, 0.45 + 0.5 * b.energy);
const banjoDrive: Pattern = (b) => roll(b, 0.25, 0.36 + 0.18 * b.energy, 0.6 + 0.38 * b.energy);
const banjoVamp: Pattern = (b) => {
  for (const q of [1, 3]) {
    const s = banjoShape(spanAt(b, b.at + q), b.key);
    strum(b, b.at + q, [s[3]!, s[2]!, s[1]!], 0.34 + 0.18 * b.energy, 0.2, 'banjo', 'mute', 0.012);
  }
};

const bassTwo: Pattern = (b) => {
  const v = 0.5 + 0.18 * b.energy;
  const one = b.spans[0]!.chord;
  const three = spanAt(b, b.at + 2);
  b.put({ beat: b.at, len: 1.6, inst: 'bass', midi: bassNote(one.root), vel: v, role: 'bass' });
  const target = bassNote(b.next.root);
  const moves = b.next.root !== three.root;
  if (moves && b.rng.chance(0.3 + 0.3 * b.energy)) {
    const walk = approach(b, target, 2);
    walk.forEach((n, i) => {
      if (n.midi >= BL && n.midi <= BH) b.put({ beat: b.at + 2 + i, len: 0.9, inst: 'bass', midi: n.midi, vel: v * 0.86, role: 'bass', ...(n.passing ? { passing: true as const } : {}) });
    });
  } else {
    const pc = three.root === one.root ? fifthOf(three) : three.root;
    b.put({ beat: b.at + 2, len: 1.5, inst: 'bass', midi: bassNote(pc), vel: v * 0.86, role: 'bass' });
  }
};
const bassLong: Pattern = (b) => {
  b.spans.forEach((s) => b.put({ beat: s.at, len: s.beats * 0.95, inst: 'bass', midi: bassNote(s.chord.root), vel: 0.44 + 0.2 * b.energy, role: 'bass' }));
  if (b.fill && b.rng.chance(0.4)) b.put({ beat: b.at + 3, len: 0.9, inst: 'bass', midi: bassNote(fifthOf(spanAt(b, b.at + 3))), vel: 0.36, role: 'bass' });
};
/** Dragging feet: root, silence, a step down, back. */
const bassMarch: Pattern = (b) => {
  const v = 0.52 + 0.25 * b.energy;
  const c = b.spans[0]!.chord;
  const root = bassNote(c.root);
  b.put({ beat: b.at, len: 1.3, inst: 'bass', midi: root, vel: v, role: 'bass' });
  if (b.energy > 0.35) b.put({ beat: b.at + 1.5, len: 0.45, inst: 'bass', midi: root, vel: v * 0.7, role: 'bass', art: 'mute' });
  b.put({ beat: b.at + 2, len: 0.9, inst: 'bass', midi: bassNote(fifthOf(spanAt(b, b.at + 2))), vel: v * 0.82, role: 'bass' });
  if (b.energy > 0.55 || b.fill) {
    const [n] = approach(b, bassNote(b.next.root), 1);
    if (n && n.midi >= BL && n.midi <= BH) b.put({ beat: b.at + 3, len: 0.8, inst: 'bass', midi: n.midi, vel: v * 0.74, role: 'bass' });
  }
};

function pad(b: Bar, inst: 'fiddle' | 'harmonica', art: Articulation, voices: { slot: string; from: number; low: number; high: number }[], vel: number): void {
  let taken = -1;
  for (const v of voices) {
    b.spans.forEach((s, i) => {
      let m = voiceLead(s.chord, b.memo.get(v.slot) ?? v.from, v.low, v.high);
      if (m === taken) m = voiceLead(s.chord, m + 4, v.low, v.high);
      taken = m;
      b.memo.set(v.slot, m);
      b.put({ beat: s.at, len: s.beats * (inst === 'harmonica' ? 0.8 : 0.98), inst, midi: m, vel, role: 'pad', art: i === 0 ? art : 'plain' });
    });
  }
}
const fiddlePad: Pattern = (b) =>
  pad(b, 'fiddle', 'swell', [{ slot: 'pad1', from: 62, low: 57, high: 69 }, ...(b.energy > 0.5 ? [{ slot: 'pad2', from: 69, low: 64, high: 76 }] : [])], 0.24 + 0.16 * b.energy);
const fiddleShiver: Pattern = (b) =>
  pad(b, 'fiddle', 'tremolo', [{ slot: 'shiver1', from: 62, low: 56, high: 68 }, ...(b.energy > 0.6 ? [{ slot: 'shiver2', from: 74, low: 68, high: 80 }] : [])], 0.22 + 0.26 * b.energy);
/** One thin high note held over everything: the sound of being watched. */
const fiddleGlass: Pattern = (b) => {
  if (b.index % 2 === 1) return;
  const m = voiceLead(b.spans[0]!.chord, b.memo.get('glass') ?? 86, 80, 92);
  b.memo.set('glass', m);
  b.put({ beat: b.at, len: 6.5, inst: 'fiddle', midi: m, vel: 0.13 + 0.08 * b.energy, role: 'pad', art: 'swell' });
};
const harmonicaPad: Pattern = (b) => {
  if (b.index % 2 === 0) pad(b, 'harmonica', 'swell', [{ slot: 'hp1', from: 64, low: 60, high: 72 }, { slot: 'hp2', from: 69, low: 65, high: 77 }], 0.24 + 0.1 * b.energy);
};

const hit = (b: Bar, inst: InstrumentId, at: number, vel: number, len = 0.2): void => b.put({ beat: b.at + at, len, inst, midi: 0, vel, role: 'perc' });
const brushSoft: Pattern = (b) => {
  hit(b, 'swirl', 0, 0.22 + 0.1 * b.energy, 0.9);
  hit(b, 'swirl', 2, 0.2 + 0.1 * b.energy, 0.9);
  hit(b, 'brush', 1, 0.4 + 0.2 * b.energy);
  hit(b, 'brush', 3, 0.44 + 0.2 * b.energy);
  if (b.fill && b.rng.chance(0.6)) for (const at of b.rng.pick([[2.5, 3.5], [3.5], [2.67, 3.33, 3.67]])) hit(b, 'brush', at, 0.28);
  else if (b.rng.chance(0.3)) hit(b, 'brush', 1.5, 0.22);
};
/** Train beat: the rails under a freight car. */
const brushTrain: Pattern = (b) => {
  for (let i = 0; i < 16; i++) {
    const back = i % 8 === 4;
    if (i % 2 === 1 && !b.rng.chance(0.4 + 0.4 * b.energy)) continue;
    hit(b, 'brush', i / 4, back ? 0.55 + 0.2 * b.energy : i % 4 === 0 ? 0.34 : 0.22);
  }
};
const shaker8: Pattern = (b) => {
  for (let i = 0; i < 8; i++) if (i % 2 === 1 || b.rng.chance(0.75)) hit(b, 'shaker', i / 2, (i % 2 ? 0.42 : 0.26) + 0.12 * b.energy);
};
const stomps: Pattern = (b) => {
  hit(b, 'stomp', 0, 0.55 + 0.2 * b.energy);
  hit(b, 'stomp', 2, 0.48 + 0.2 * b.energy);
  if (b.fill && b.rng.chance(0.5)) hit(b, 'stomp', 3.5, 0.4);
};
const stompClap: Pattern = (b) => {
  stomps(b);
  hit(b, 'clap', 1, 0.45 + 0.25 * b.energy);
  hit(b, 'clap', 3, 0.5 + 0.25 * b.energy);
};
const tomMarch: Pattern = (b) => {
  const v = 0.44 + 0.34 * b.energy;
  hit(b, 'tom', 0, v);
  hit(b, 'tom', 2, v * 0.85);
  if (b.energy > 0.45) hit(b, 'tom', 3.5, v * 0.5);
  if (b.energy > 0.7) for (const at of [1.5, 2.75]) hit(b, 'tom', at, v * 0.45);
  if (b.fill && b.energy > 0.3) for (let i = 0; i < 4; i++) hit(b, 'tom', 3 + i / 4, v * (0.3 + 0.14 * i));
};
/** Snare-like brush roll that swells through the bar. */
const brushRoll: Pattern = (b) => {
  if (b.index % 2 === 0 && b.energy < 0.75) return;
  for (let i = 0; i < 16; i++) hit(b, 'brush', i / 4, (0.12 + 0.022 * i) * (0.6 + 0.6 * b.energy));
};
const tolling: Pattern = (b) => {
  if (b.index % 4 === 0) b.put({ beat: b.at, len: 4, inst: 'bell', midi: fold(48 + mod12(b.key.tonic), 50, 62), vel: 0.3 + 0.12 * b.energy, role: 'colour' });
};
const whipAccent: Pattern = (b) => {
  if (b.index % 4 === 3 || (b.index % 4 === 1 && b.rng.chance(0.35))) hit(b, 'whip', 2.7, 0.5 + 0.2 * b.energy);
};
const JAW: readonly (readonly number[])[] = [[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], [0, 0.75, 1.5, 2, 2.75, 3.5], [0, 1, 1.5, 2, 3, 3.5]];
const jaw: Pattern = (b) => {
  const c = b.spans[0]!.chord;
  // A jaw harp has a single note: it stays on the tonic and sits out when the harmony refuses it.
  const midi = fold(36 + mod12(b.key.tonic), RANGES.jawharp[0], 45);
  if (!chordHas(c, midi) && !chordHas(c, midi + 7)) return;
  for (const at of JAW[vary(b, 'jaw', JAW.length, 0.6)]!) {
    b.put({ beat: b.at + at, len: 0.4, inst: 'jawharp', midi, vel: (at % 1 === 0 ? 0.42 : 0.3) + 0.12 * b.energy, role: 'colour' });
  }
};
/** A dark figure on the low strings that never quite resolves. */
const lowRiff: Pattern = (b) => {
  const c = b.spans[0]!.chord;
  const root = guitarShape(c)[0]!;
  const third = root + (c.pcs[1] !== undefined ? mod12(c.pcs[1] - c.root) : 7);
  const fifth = root + mod12(fifthOf(c) - c.root);
  const v = 0.42 + 0.25 * b.energy;
  const cells: readonly (readonly [number, number, number])[][] = [
    [[0, root, 1], [1.5, root, 0.6], [2, third, 0.9], [3, root, 0.7]], [[0, root, 1], [1.5, fifth, 0.7], [2, third, 0.9], [2.5, root, 0.6]], [[0, root, 1], [2, fifth, 0.8], [3, third, 0.8], [3.5, root, 0.6]],
  ];
  for (const [at, midi, g] of cells[vary(b, 'riff', cells.length, 0.6)]!) {
    b.put({ beat: b.at + at, len: 0.7, inst: 'guitar', midi, vel: v * g, role: 'comp', art: at % 1 ? 'mute' : 'plain' });
  }
};

const stride: Pattern = (b) => {
  const v = 0.4 + 0.18 * b.energy;
  for (let q = 0; q < 4; q++) {
    const c = spanAt(b, b.at + q);
    if (q % 2 === 0) {
      const root = fold(36 + mod12((q === 0 || c !== b.spans[0]!.chord ? c.root : fifthOf(c)) - 36), 34, 46);
      b.put({ beat: b.at + q, len: 0.8, inst: 'piano', midi: root, vel: v, role: 'comp' });
      if (q === 0 || b.rng.chance(0.3)) b.put({ beat: b.at + q, len: 0.8, inst: 'piano', midi: root + 12, vel: v * 0.7, role: 'comp' });
    } else {
      let from = 53;
      for (const pc of c.pcs.slice(0, 3)) {
        from = 53 + mod12(pc - 53);
        b.put({ beat: b.at + q, len: 0.4, inst: 'piano', midi: from, vel: v * 0.62, role: 'comp', art: 'staccato' });
      }
    }
  }
};

export const PATTERNS = {
  boomChick, travis, arpeggio, wideChord, tremoloGuitar, banjoRoll, banjoDrive, banjoVamp, bassTwo, bassLong, bassMarch, fiddlePad,
  fiddleShiver, fiddleGlass, harmonicaPad, brushSoft, brushTrain, shaker8, stomps, stompClap, tomMarch, brushRoll, tolling, whipAccent,
  jaw, lowRiff, stride,
} satisfies Record<string, Pattern>;
export type PatternId = keyof typeof PATTERNS;
/** Minor keys want the leading tone under a dominant; used when a melody crosses an altered chord. */
export function alter(midi: number, chord: Chord, key: Key): number {
  if (chordHas(chord, midi)) return midi;
  if (chordHas(chord, midi + 1) && !inScale(key, midi + 1)) return midi + 1;
  if (chordHas(chord, midi - 1) && !inScale(key, midi - 1)) return midi - 1;
  return isMinor(key) && !inScale(key, midi) ? midi - 1 : midi;
}
