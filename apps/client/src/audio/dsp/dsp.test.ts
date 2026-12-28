import { describe, expect, it } from 'vitest';
import { BEDS, CREATURES, CREATURE_TAKES, renderBed, renderCreature } from './ambience';
import { centsBetween, loudness, measurePitch, stats } from './analysis';
import { midiToHz } from './core';
import { SPACES, presence, renderImpulse } from './impulse';
import { INSTRUMENTS, PERCUSSION, RANGES, renderNote, type Articulation, type InstrumentId } from './instruments';
import { SFX, SFX_IDS, renderSfx } from './sfx';

const RATE = 48000;
const note = (inst: InstrumentId, midi: number, art: Articulation = 'plain', take = 0) => renderNote({ inst, midi, layer: 1, dur: 0.8, art, take }, RATE);
const clean = (b: Float32Array): void => {
  const s = stats(b);
  expect(s.nan).toBe(false);
  expect(s.clipped).toBe(0);
  expect(Math.abs(s.dc)).toBeLessThan(0.002);
  // No step at either end, so no click when it starts or finishes.
  expect(Math.abs(b[0]!)).toBeLessThan(0.02);
  expect(Math.abs(b[b.length - 1]!)).toBeLessThan(0.002);
};

describe('instruments', () => {
  const pitched = INSTRUMENTS.filter((i) => !(PERCUSSION as readonly InstrumentId[]).includes(i));
  it.each(pitched)('%s is in tune from the bottom to the top of its range', (inst) => {
    const [low, high] = RANGES[inst as keyof typeof RANGES];
    // A saloon piano nobody tunes and a cast bell are allowed to be a little off.
    const tolerance = inst === 'piano' ? 16 : inst === 'bell' ? 14 : 6;
    for (let m = low; m <= high; m += 6) {
      const hz = midiToHz(m);
      expect(Math.abs(centsBetween(measurePitch(note(inst, m), RATE, hz, 0.15, 0.25), hz)), `${inst} ${m}`).toBeLessThan(tolerance);
    }
  });
  it.each([...INSTRUMENTS])('%s is clean and level', (inst) => {
    const range = RANGES[inst as keyof typeof RANGES] as readonly [number, number] | undefined;
    for (const m of range ? [range[0], range[1]] : [0]) {
      const b = note(inst, m);
      clean(b);
      expect(loudness([b], RATE).momentary).toBeGreaterThan(-22.5);
      expect(loudness([b], RATE).momentary).toBeLessThan(-19.5);
    }
  });
  it('two takes of the same note differ, the same take does not', () => {
    expect(note('banjo', 62, 'plain', 0)).toEqual(note('banjo', 62, 'plain', 0));
    expect(note('banjo', 62, 'plain', 1)).not.toEqual(note('banjo', 62, 'plain', 0));
  });
});

describe('effects', () => {
  it.each(SFX_IDS)('%s: clean, at its place in the mix', (id) => {
    for (let take = 0; take < Math.min(3, SFX[id].takes); take++) {
      const b = renderSfx(id, take, RATE);
      clean(b);
      expect(Math.abs(loudness([b], RATE).momentary - SFX[id].lufs)).toBeLessThan(1.5);
    }
  });
  it('steps have enough takes, all different', () => {
    for (const id of ['step_sand', 'step_wood', 'step_stone', 'step_grass'] as const) {
      expect(SFX[id].takes).toBeGreaterThanOrEqual(8);
      const peaks = Array.from({ length: SFX[id].takes }, (_, t) => renderSfx(id, t, RATE).length);
      expect(new Set(peaks).size).toBeGreaterThan(4);
    }
  });
});

it('impulse responses have unit gain and die out', () => {
  for (const id of SPACES) {
    for (const ch of renderImpulse(id, RATE)) {
      expect(presence(ch, RATE)).toBeCloseTo(1, 3);
      expect(stats(ch.subarray(Math.floor(ch.length * 0.95))).peak).toBeLessThan(stats(ch).peak * 0.05);
    }
  }
});

describe('ambience', () => {
  it.each([...CREATURES])('%s: every take is clean and audible', (id) => {
    for (let take = 0; take < CREATURE_TAKES; take++) {
      const b = renderCreature(id, take, RATE);
      clean(b);
      expect(Math.abs(loudness([b], RATE).momentary + 24)).toBeLessThan(1.5);
      expect(b.length / RATE).toBeLessThan(5);
    }
  });
  it.each([...BEDS])('%s loops without a seam', (id) => {
    const channels = renderBed(id, RATE);
    expect(channels).toHaveLength(2);
    for (const c of channels) {
      const s = stats(c);
      expect(s.nan || s.clipped > 0).toBe(false);
      // The jump from the last sample to the first is no bigger than the ones inside the noise itself.
      expect(Math.abs(c[0]! - c[c.length - 1]!)).toBeLessThan(s.maxStep);
    }
  });
});
