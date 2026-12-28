import { Biquad, Noise, dbToGain, hashString, seconds } from './core';

/**
 * hall: where the band plays, wide and warm. street: a town of wood facades with open desert behind, so discrete
 * slaps and little density. room: planks, curtains and furniture.
 */
export const SPACES = ['hall', 'street', 'room'] as const;
export type SpaceId = (typeof SPACES)[number];

interface Space {
  length: number;
  predelay: number;
  /** Seconds to -60 dB for low, mid and high bands. */
  t60: readonly [number, number, number];
  tail: number;
  /** Early reflections: seconds, dB. */
  early: readonly (readonly [number, number])[];
  /** Low-pass of the reflections. */
  dull: number;
}
const DATA: Record<SpaceId, Space> = {
  hall: { length: 2.6, predelay: 0.024, t60: [2.7, 2.1, 1.1], tail: 1, early: [[0.011, -8], [0.019, -9], [0.031, -10], [0.043, -11], [0.058, -13]], dull: 5200 },
  street: { length: 2, predelay: 0.07, t60: [1.7, 1.3, 0.6], tail: 0.42, early: [[0.038, -5], [0.085, -6], [0.142, -9], [0.231, -11], [0.347, -14], [0.52, -18]], dull: 2600 },
  room: { length: 0.6, predelay: 0.004, t60: [0.55, 0.42, 0.22], tail: 1, early: [[0.004, -4], [0.007, -5], [0.0113, -6], [0.016, -8], [0.023, -9]], dull: 4200 },
};

/**
 * How much louder a tail makes the band where music and voices live, compared with a bare impulse. A dark tail has all
 * its energy down there, so normalising plain energy would make every reverb several dB hotter than its send.
 */
export function presence(ir: Float32Array, rate: number): number {
  const band = (b: Float32Array): number => {
    const x = new Biquad(rate, 'lp', 2500, 0.7).run(new Biquad(rate, 'hp', 200, 0.7).run(b.slice()));
    return x.reduce((a, v) => a + v * v, 0);
  };
  const click = seconds(0.1, rate);
  click[0] = 1;
  return Math.sqrt(band(ir) / band(click));
}

/** Stereo impulse response with unit gain in that band, for a ConvolverNode with `normalize = false`. */
export function renderImpulse(id: SpaceId, rate: number): Float32Array[] {
  const s = DATA[id];
  return [0, 1].map((side) => {
    const n = new Noise(hashString(id) + side * 77);
    const out = seconds(s.length, rate);
    const start = Math.round(s.predelay * rate);
    const low = new Biquad(rate, 'lp', 420, 0.6);
    const midHp = new Biquad(rate, 'hp', 420, 0.6);
    const midLp = new Biquad(rate, 'lp', 2600, 0.6);
    const high = new Biquad(rate, 'hp', 2600, 0.6);
    for (let i = start; i < out.length; i++) {
      const t = (i - start) / rate;
      const x = n.bi();
      const env = (k: 0 | 1 | 2): number => 10 ** ((-3 * t) / s.t60[k]);
      const fadeOut = Math.min(1, (out.length - i) / (rate * 0.08));
      const build = Math.min(1, t / 0.02);
      out[i] = (low.tick(x) * env(0) * 1.3 + midLp.tick(midHp.tick(x)) * env(1) + high.tick(x) * env(2) * 0.3) * s.tail * fadeOut * build;
    }
    // Air and dust eat the top of every reflection.
    new Biquad(rate, 'lp', s.dull, 0.6).run(out);
    const lp = new Biquad(rate, 'lp', s.dull, 0.6);
    const taps = new Float32Array(out.length);
    for (const [at, db] of s.early) {
      // Each wall is hit at a slightly different time by each ear, and smears the reflection a little.
      const o = Math.round((at * (1 + 0.07 * n.bi())) * rate);
      for (let k = 0; k < 24; k++) {
        const i = o + Math.round(n.uni() ** 2 * 0.006 * rate);
        if (i < taps.length) taps[i]! += n.bi() * dbToGain(db);
      }
    }
    lp.run(taps);
    for (let i = 0; i < out.length; i++) out[i]! += taps[i]! * 3;
    const g = 1 / presence(out, rate);
    for (let i = 0; i < out.length; i++) out[i]! *= g;
    return out;
  });
}
