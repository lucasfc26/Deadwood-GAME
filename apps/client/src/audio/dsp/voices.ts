import { Biquad, Drift, Noise, TAU, clamp, seconds, smooth } from './core';

export interface VoicePoint {
  t: number;
  hz: number;
  /** 0..1 */
  amp: number;
}
export interface VoiceOpts {
  points: readonly VoicePoint[];
  /** Resonances of throat and mouth or beak. */
  formants: readonly { hz: number; q: number; gain: number }[];
  /** Share of breath. */
  breath?: number;
  /** Irregular vocal folds, 0..1. */
  rough?: number;
  /** Shake of the pitch: depth in cents and rate in Hz. */
  shake?: readonly [cents: number, hz: number];
  /** 0 = nearly a sine (howl), 1 = buzzy (crow). */
  buzz: number;
}

/** Anything with a throat: source with a drawn pitch line, shaped by formants. */
export function voice(rate: number, seed: number, o: VoiceOpts): Float32Array {
  const n = new Noise(seed);
  const end = o.points[o.points.length - 1]!.t;
  const out = seconds(end + 0.02, rate);
  const filters = o.formants.map((f) => ({ bp: new Biquad(rate, 'bp', f.hz, f.q), gain: f.gain }));
  const jitter = new Drift(n, rate * 0.011);
  const slow = new Drift(n, rate * 0.12);
  let phase = 0;
  let k = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    while (k < o.points.length - 2 && t >= o.points[k + 1]!.t) k++;
    const a = o.points[k]!;
    const b = o.points[k + 1]!;
    const x = smooth((t - a.t) / (b.t - a.t));
    const amp = a.amp + (b.amp - a.amp) * x;
    const rough = o.rough ?? 0;
    const cents = (jitter.tick() - 0.5) * 240 * rough + (slow.tick() - 0.5) * 60 + (o.shake ? o.shake[0] * Math.sin(TAU * o.shake[1] * t) : 0);
    phase += (a.hz * (b.hz / a.hz) ** x * 2 ** (cents / 1200)) / rate;
    phase -= Math.floor(phase);
    const s = Math.sin(TAU * phase);
    // Folding the sine through tanh adds harmonics smoothly, without aliasing at these pitches.
    const src = o.buzz > 0 ? s * (1 - o.buzz) + Math.tanh(6 * (s + 0.35)) * o.buzz : s;
    const x0 = (src + n.bi() * (o.breath ?? 0.05)) * amp * (1 - rough * 0.35 * jitterGate(phase));
    let y = 0;
    for (const f of filters) y += f.bp.tick(x0) * f.gain;
    out[i] = filters.length ? y : x0;
  }
  return out;
}
const jitterGate = (phase: number): number => (phase > 0.5 ? 1 : 0);

const VOWELS: readonly (readonly [number, number])[] = [[720, 1150], [500, 1750], [320, 2200], [480, 900], [330, 780], [600, 1450]];
/** Twelve people talking at once in the next room. No word can be made out: only cadence and vowels. */
export function murmur(rate: number, length: number, seed: number, people: number): Float32Array[] {
  const left = seconds(length, rate);
  const right = seconds(length, rate);
  for (let p = 0; p < people; p++) {
    const n = new Noise(seed + p * 131);
    const base = n.uni() < 0.7 ? n.range(88, 145) : n.range(165, 225);
    const f1 = new Biquad(rate, 'bp', 500, 4);
    const f2 = new Biquad(rate, 'bp', 1400, 6);
    const pan = n.uni();
    const gl = Math.cos((pan * Math.PI) / 2);
    const gr = Math.sin((pan * Math.PI) / 2);
    const near = n.range(0.35, 1);
    let phase = n.uni();
    let sylEnd = 0;
    let sylStart = 0;
    let talkUntil = n.range(0.5, 3);
    let silentUntil = 0;
    let level = 0;
    let target = 0;
    let v: readonly [number, number] = VOWELS[0]!;
    let w: readonly [number, number] = VOWELS[1]!;
    let accent = 1;
    let arc = 0;
    for (let i = 0; i < left.length; i++) {
      const t = i / rate;
      if (t >= sylEnd) {
        sylStart = t;
        sylEnd = t + n.range(0.11, 0.26);
        v = w;
        w = VOWELS[Math.floor(n.uni() * VOWELS.length)]!;
        accent = n.range(0.45, 1);
        if (t > talkUntil && t > silentUntil) {
          silentUntil = t + n.range(0.4, 2.6);
          talkUntil = silentUntil + n.range(1, 4);
        }
        arc = talkUntil - t;
      }
      const x = (t - sylStart) / (sylEnd - sylStart);
      if ((i & 63) === 0) {
        target = t < silentUntil ? 0 : Math.sin(Math.PI * clamp(x, 0, 1)) ** 0.6 * accent;
        f1.set('bp', v[0] + (w[0] - v[0]) * x, 4);
        f2.set('bp', v[1] + (w[1] - v[1]) * x, 6);
      }
      level += (target - level) * 0.002;
      // Sentences fall in pitch towards their end.
      phase += (base * (1 + 0.1 * clamp(arc, 0, 2) + 0.06 * Math.sin(t * 5 + p))) / rate;
      phase -= Math.floor(phase);
      const src = (phase < 0.38 ? Math.sin((Math.PI * phase) / 0.38) : 0) - 0.24 + n.bi() * 0.04;
      const y = (f1.tick(src) + 0.5 * f2.tick(src)) * level * near;
      left[i]! += y * gl;
      right[i]! += y * gr;
    }
  }
  for (const ch of [left, right]) new Biquad(rate, 'lp', 2600).run(ch);
  return [left, right];
}
