import { describe, expect, it } from 'vitest';
import { PERCUSSION, RANGES, type InstrumentId } from '../dsp/instruments';
import { Composer } from './composer';
import { DEADWOOD_CALL, cadence, invert, makeMotif, motifId, ornament, sequence, thin, transpose } from './motif';
import { STYLES } from './styles';
import { banjoShape, chordHas, guitarShape, inScale, mod12, parseChord, type Key } from './theory';
import type { ScoreMood, ScoreSection } from './types';
import { Rng } from '@deadwood/shared';

const MOODS = Object.keys(STYLES) as ScoreMood[];
const SEEDS = ['a', 'b', 'c', 'd'];
const take = (seed: string, mood: ScoreMood, n: number): ScoreSection[] => {
  const c = new Composer(seed, mood);
  return Array.from({ length: n }, () => c.next());
};
const chordAt = (s: ScoreSection, beat: number) => s.chords.find((c) => beat >= c.at - 1e-6 && beat < c.at + c.beats - 1e-6)!.chord;
const melody = (s: ScoreSection) => s.events.filter((e) => e.role === 'lead' || e.role === 'answer');
const print = (s: ScoreSection): string => melody(s).map((e) => `${e.beat.toFixed(2)}:${e.midi}:${e.inst}`).join(' ');

describe('harmony', () => {
  const g: Key = { tonic: 7, scale: 'major' };
  it('reads chords as on a lead sheet', () => {
    expect(parseChord('I', g).pcs).toEqual([7, 11, 2]);
    expect(parseChord('bVII', g).pcs).toEqual([5, 9, 0]);
    expect(parseChord('ii7', g).pcs).toEqual([9, 0, 4, 7]);
    expect(parseChord('V7', g).pcs).toEqual([2, 6, 9, 0]);
    expect(() => parseChord('H', g)).toThrow();
  });
  it('finds the open G shape every guitarist knows', () => {
    expect(guitarShape(parseChord('I', g))).toEqual([43, 47, 50, 55, 59, 67]);
  });
  it('gives playable shapes for every chord of every mood in every key', () => {
    for (const style of Object.values(STYLES)) {
      for (const h of style.harmony) {
        for (const tonic of Array.from({ length: 12 }, (_, i) => i)) {
          const key: Key = { tonic, scale: h.scale };
          for (const symbol of [...h.a, ...h.b].flatMap((p) => p.split(' '))) {
            const c = parseChord(symbol, key);
            const shape = guitarShape(c);
            expect(shape.length).toBeGreaterThanOrEqual(3);
            expect(mod12(shape[0]!)).toBe(c.root);
            expect(shape.every((m) => chordHas(c, m) && m >= 40 && m <= 68)).toBe(true);
            const [drone, ...strings] = banjoShape(c, key);
            expect(strings.every((m) => chordHas(c, m))).toBe(true);
            expect(inScale(key, drone!) || chordHas(c, drone!)).toBe(true);
          }
        }
      }
    }
  });
  it('writes every progression in whole eight-bar periods', () => {
    for (const style of Object.values(STYLES)) for (const h of style.harmony) for (const p of [...h.a, ...h.b]) expect(p.split(' ')).toHaveLength(8);
  });
});

describe('motifs', () => {
  it('stay singable: small range, leaps recovered', () => {
    for (let i = 0; i < 200; i++) {
      const m = makeMotif(new Rng(`m${i}`), 'lilt', 2);
      const steps = m.notes.map((n) => n.step);
      expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(12);
      for (let k = 1; k < steps.length; k++) expect(Math.abs(steps[k]! - steps[k - 1]!)).toBeLessThanOrEqual(5);
    }
  });
  it('fill their length exactly after every development', () => {
    const rng = new Rng('dev');
    for (let i = 0; i < 100; i++) {
      const m = i === 0 ? DEADWOOD_CALL : makeMotif(rng, 'lively', 2);
      for (const d of [m, transpose(m, 2), invert(m), sequence(m, 1), thin(m), ornament(m, rng), cadence(m, 0)]) {
        expect(d.beats).toBe(m.beats);
        d.notes.forEach((n, k) => {
          expect(n.len).toBeGreaterThan(0);
          expect(n.at + n.len).toBeLessThanOrEqual((d.notes[k + 1]?.at ?? d.beats) + 1e-9);
        });
      }
    }
  });
  it('cadence lands on the asked degree', () => {
    expect(cadence(DEADWOOD_CALL, 0).notes.at(-1)).toMatchObject({ at: 6, len: 2, step: 0 });
  });
});

describe.each(MOODS)('score: %s', (mood) => {
  const runs = SEEDS.map((s) => take(s, mood, 24));

  it('same seed, same music; another seed, other music', () => {
    expect(take('a', mood, 6)).toEqual(runs[0]!.slice(0, 6));
    expect(runs[1]!.map(print)).not.toEqual(runs[0]!.map(print));
  });

  it('every note is in the scale or in the chord, unless it is a marked approach', () => {
    for (const s of runs.flat()) {
      for (const e of s.events) {
        // The bell and the jaw harp own a single note, the tonic, which is in every scale.
        if (e.midi === 0 || e.passing) continue;
        const ok = inScale(s.key, e.midi) || chordHas(chordAt(s, e.beat), e.midi);
        if (!ok) throw new Error(`${mood} ${s.label} beat ${e.beat} ${e.inst} ${e.midi} over ${chordAt(s, e.beat).symbol}`);
      }
    }
  });

  it('long notes on strong beats belong to the harmony', () => {
    const held = runs.flat().flatMap((s) => melody(s).filter((e) => e.beat % 2 === 0 && e.dur > (60 / s.bpm) * 0.8).map((e) => chordHas(chordAt(s, e.beat), e.midi)));
    expect(held.length).toBeGreaterThan(20);
    expect(held.filter(Boolean).length / held.length).toBeGreaterThan(0.97);
  });

  it('stays inside what each instrument can play', () => {
    for (const e of runs.flat().flatMap((s) => s.events)) {
      if ((PERCUSSION as readonly InstrumentId[]).includes(e.inst)) expect(e.midi).toBe(0);
      else {
        const [low, high] = RANGES[e.inst as keyof typeof RANGES];
        expect(e.midi).toBeGreaterThanOrEqual(low);
        expect(e.midi).toBeLessThanOrEqual(high);
      }
      expect(e.vel).toBeGreaterThan(0);
      expect(e.vel).toBeLessThanOrEqual(1);
      expect(e.dur).toBeGreaterThan(0);
    }
  });

  it('is written in time: sorted, inside the section, bars increasing', () => {
    for (const s of runs.flat()) {
      expect(s.barTimes).toHaveLength(s.bars);
      expect(s.duration).toBeGreaterThan(s.barTimes.at(-1)!);
      s.events.forEach((e, i) => {
        expect(e.time).toBeGreaterThanOrEqual(s.events[i - 1]?.time ?? 0);
        expect(e.time).toBeLessThan(s.duration + 0.05);
      });
      for (let b = 1; b < s.bars; b++) expect(s.barTimes[b]!).toBeGreaterThan(s.barTimes[b - 1]!);
    }
  });

  it('is humanised: notes written on the beat are not all played on it', () => {
    const s = runs[0]!.find((x) => x.events.length > 12)!;
    const beat = 60 / s.bpm;
    const off = s.events.filter((e) => e.beat % 1 === 0 && e.beat > 0 && e.beat < s.bars * 4 - 8).map((e) => e.time - e.beat * beat);
    expect(new Set(off.map((x) => x.toFixed(5))).size).toBeGreaterThan(off.length * 0.6);
    // Loose, not sloppy.
    expect(Math.max(...off.map(Math.abs))).toBeLessThan(0.06);
  });

  it('never loops: no two sections share a melody, no bar is played three times running', () => {
    for (const run of runs) {
      const tunes = run.filter((s) => melody(s).length >= 8).map(print);
      expect(new Set(tunes).size).toBe(tunes.length);
      const bars = run.flatMap((s) =>
        Array.from({ length: s.bars }, (_, b) =>
          s.events.filter((e) => Math.floor(e.beat / 4) === b).map((e) => `${(e.beat % 4).toFixed(2)}${e.inst}${e.midi}`).sort().join('|'),
        ).filter((x) => x !== ''),
      );
      for (let i = 2; i < bars.length; i++) expect(bars[i] === bars[i - 1] && bars[i] === bars[i - 2] && bars[i]!.length > 0).toBe(false);
    }
  });
});

describe('form', () => {
  it('has contrasting sections, and players that enter and leave', () => {
    for (const mood of MOODS.filter((m) => m !== 'trial' && m !== 'saloon')) {
      const run = take('form', mood, 24);
      const labels = new Set(run.map((s) => s.label));
      expect(labels.has('A') && labels.has('B')).toBe(true);
      const bands = run.filter((s) => s.events.length).map((s) => [...new Set(s.events.map((e) => e.inst))].sort().join());
      expect(new Set(bands).size, mood).toBeGreaterThan(3);
    }
  });
  it('changes key and lead from one piece to the next', () => {
    for (const mood of ['day', 'lobby', 'night', 'menu'] as const) {
      const run = take('keys', mood, 60);
      const keys = [...new Map(run.map((s) => [s.piece, s.key.tonic])).values()];
      expect(keys.length).toBeGreaterThan(4);
      for (let i = 1; i < keys.length; i++) expect(keys[i]).not.toBe(keys[i - 1]);
    }
  });
  it('answers: the second voice is another instrument', () => {
    for (const s of take('call', 'lobby', 30)) {
      const lead = new Set(s.events.filter((e) => e.role === 'lead').map((e) => e.inst));
      for (const e of s.events) if (e.role === 'answer') expect(lead.has(e.inst)).toBe(false);
    }
  });
  it('win themes open with the Deadwood call; the other moods only quote it', () => {
    for (const mood of ['win_town', 'win_gang', 'win_neutral'] as const) for (const seed of SEEDS) expect(take(seed, mood, 1)[0]!.theme).toBe(motifId(DEADWOOD_CALL));
    const themes = new Set(take('themes', 'day', 60).map((s) => s.theme));
    expect(themes.size).toBeGreaterThan(8);
  });
  it('the trial only climbs: energy, tempo and density never fall back', () => {
    const run = take('gallows', 'trial', 14);
    for (let i = 1; i < run.length; i++) {
      expect(run[i]!.energy).toBeGreaterThanOrEqual(run[i - 1]!.energy);
      expect(run[i]!.bpm).toBeGreaterThanOrEqual(run[i - 1]!.bpm);
    }
    const density = (s: ScoreSection) => s.events.length / s.duration;
    expect(density(run[9]!)).toBeGreaterThan(density(run[1]!) * 1.8);
    expect(run.at(-1)!.bpm).toBeLessThan(90);
  });
  it('the day leaves room to breathe', () => {
    const run = take('air', 'day', 80);
    const total = run.reduce((a, s) => a + s.duration, 0);
    const rest = run.filter((s) => s.label === 'rest').reduce((a, s) => a + s.duration, 0);
    expect(rest / total).toBeGreaterThan(0.1);
    expect(rest / total).toBeLessThan(0.5);
    expect(run.reduce((a, s) => a + s.events.length, 0) / total).toBeLessThan(8);
  });
});
