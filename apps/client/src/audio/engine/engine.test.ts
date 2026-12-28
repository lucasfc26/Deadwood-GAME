import { describe, expect, it } from 'vitest';
import type { Level } from '@deadwood/shared';
import { bedLevels, type Scene } from './ambience';
import { OPEN, place, sliderToGain } from './spatial';

const ear = { x: 20, y: 20, level: 0 as Level };
const at = (dx: number, dy: number, level: Level = 0) => ({ x: 20 + dx, y: 20 + dy, level });

describe('space', () => {
  it('pans by the screen axis, not by world x', () => {
    expect(place(ear, at(5, -5), 2, 30, false).pan).toBeGreaterThan(0.4);
    expect(place(ear, at(-5, 5), 2, 30, false).pan).toBeLessThan(-0.4);
    expect(place(ear, at(6, 6), 2, 30, false).pan).toBeCloseTo(0);
    expect(Math.abs(place(ear, at(500, -500), 2, 30, false).pan)).toBeLessThanOrEqual(0.85);
  });
  it('fades monotonically and reaches silence at the far radius', () => {
    let last = 2;
    for (let d = 0; d <= 30; d++) {
      const g = place(ear, at(d, 0), 2, 30, false).gain;
      expect(g).toBeLessThanOrEqual(last);
      last = g;
    }
    expect(last).toBe(0);
    expect(place(ear, at(1, 0), 2, 30, false)).toMatchObject({ gain: 1, cutoff: OPEN });
  });
  it('walls and floors take level and treble', () => {
    const open = place(ear, at(3, 0), 2, 30, false);
    for (const p of [place(ear, at(3, 0), 2, 30, true), place(ear, at(3, 0, 1), 2, 30, false)]) {
      expect(p.gain).toBeLessThan(open.gain * 0.75);
      expect(p.cutoff).toBeLessThan(1200);
    }
  });
  it('sliders are safe and end where they should', () => {
    expect([sliderToGain(0), sliderToGain(1), sliderToGain(5), sliderToGain(-1), sliderToGain(NaN)]).toEqual([0, 1, 1, 0, 0]);
  });
});

describe('ambience', () => {
  const scene = (s: Partial<Scene>): Scene => ({ night: false, indoors: false, weather: 'clear', storm: false, nearSaloon: 0, ...s });
  it('puts each voice in its hour', () => {
    expect(bedLevels(scene({ night: true })).crickets).toBeGreaterThan(-40);
    expect(bedLevels(scene({})).crickets).toBeLessThan(-100);
    expect(bedLevels(scene({ night: true, weather: 'rain' })).crickets).toBeLessThan(-100);
    expect(bedLevels(scene({ weather: 'rain', indoors: true })).roof).toBeGreaterThan(-40);
    expect(bedLevels(scene({ storm: true })).sand).toBeGreaterThan(bedLevels(scene({ weather: 'dusty' })).sand);
    expect(bedLevels(scene({ nearSaloon: 1, indoors: true })).murmur).toBeGreaterThan(bedLevels(scene({ nearSaloon: 0.3 })).murmur);
  });
});
