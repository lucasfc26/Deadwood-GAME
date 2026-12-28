import { Biquad, Drift, Noise, TAU, bodyFilter, clamp, midiToHz, seconds, smooth, type Resonance } from './core';

/** Two wavetables (gentle, forceful) crossfaded by effort: blowing harder is brighter, not just louder. */
const TABLE = 2048;
const tables = new Map<string, Float32Array>();
function wavetable(id: string, harmonics: number, amp: (k: number) => number): Float32Array {
  const key = `${id}/${harmonics}`;
  const hit = tables.get(key);
  if (hit) return hit;
  const t = new Float32Array(TABLE + 1);
  let norm = 0;
  for (let k = 1; k <= harmonics; k++) norm += amp(k) ** 2;
  norm = Math.sqrt(norm);
  for (let k = 1; k <= harmonics; k++) {
    // Scattered phases keep the crest factor low.
    const ph = k * k * 0.7;
    const a = amp(k) / norm;
    for (let i = 0; i <= TABLE; i++) t[i]! += a * Math.sin((TAU * k * i) / TABLE + ph);
  }
  tables.set(key, t);
  return t;
}
const read = (t: Float32Array, phase: number): number => {
  const p = phase * TABLE;
  const i = p | 0;
  return t[i]! + (t[i + 1]! - t[i]!) * (p - i);
};
const harmonicsFor = (rate: number, hz: number, max: number): number => clamp(Math.floor((rate * 0.42) / hz), 1, max);

export type BreathStyle = 'plain' | 'bend' | 'slide' | 'swell' | 'fall' | 'staccato' | 'tremolo';

/** Attack-sustain-release shape shared by everything that is blown or bowed. `dur` excludes the release. */
function envelope(t: number, dur: number, attack: number, release: number): number {
  const up = smooth(t / attack);
  return t < dur ? up : up * (0.5 + 0.5 * Math.cos(Math.PI * clamp((t - dur) / release, 0, 1)));
}

const REED_SOFT = [0, 1, 0.55, 0.3, 0.14, 0.08, 0.04, 0.02];
const REED_HARD = [0, 0.62, 1, 0.8, 0.52, 0.5, 0.3, 0.24, 0.17, 0.13, 0.1, 0.075, 0.06, 0.045, 0.035, 0.025, 0.02];

export function harmonica(rate: number, midi: number, dur: number, hard: number, style: BreathStyle, seed: number): Float32Array {
  const n = new Noise(seed);
  const hz = midiToHz(midi);
  const attack = style === 'swell' ? Math.min(0.7, dur * 0.5) : style === 'staccato' ? 0.018 : 0.045;
  const release = style === 'staccato' ? 0.06 : 0.14;
  const out = seconds(dur + release + 0.01, rate);
  const h = harmonicsFor(rate, hz, 16);
  const soft = wavetable('reed-soft', Math.min(h, 7), (k) => REED_SOFT[k] ?? 0);
  const loud = wavetable('reed-hard', h, (k) => REED_HARD[k] ?? 0);
  const air = new Biquad(rate, 'bp', 2400, 0.8);
  const drift = new Drift(n, rate * 0.3);
  const cup = new Biquad(rate, 'lp', 4000, 0.9);
  const vibHz = n.range(4.8, 5.6);
  let phase = n.uni();
  let cents = 0;
  let vib = 0;
  let wah = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    if ((i & 15) === 0) {
      const depth = dur > 0.45 ? smooth((t - 0.22) / 0.35) : 0;
      vib = Math.sin(TAU * vibHz * (t - 0.22)) * depth;
      cents = 11 * vib - 26 * Math.exp(-t / 0.03);
      if (style === 'bend') cents -= 130 * (1 - smooth((t - 0.05) / Math.min(0.28, dur * 0.45)));
      if (style === 'slide') cents -= 70 * Math.exp(-t / 0.06);
      if (style === 'fall') cents -= 110 * smooth((t - dur * 0.72) / (dur * 0.28 + release));
      wah = 0.5 + 0.5 * vib;
      // Hands opening and closing around the instrument.
      cup.set('lp', 2200 + 2600 * hard + 1500 * wah + 900 * (style === 'bend' ? smooth(t / 0.4) : 1), 0.9);
    }
    const e = envelope(t, dur, attack, release);
    const effort = clamp(e * (0.25 + 0.6 * hard + 0.12 * vib) + 0.1 * (drift.tick() - 0.5), 0, 1);
    phase += (hz * 2 ** (cents / 1200)) / rate;
    phase -= Math.floor(phase);
    const reed = read(soft, phase) * (1 - effort) + read(loud, phase) * effort;
    out[i] = cup.tick((reed + air.tick(n.bi()) * (0.05 + 0.25 * Math.exp(-t / 0.04))) * e * (1 + 0.2 * vib));
  }
  return bodyFilter(out, rate, [{ f: 1150, q: 1.4, db: 4 }, { f: 2300, q: 1.6, db: 3 }]);
}

const FIDDLE_BODY: readonly Resonance[] = [
  { f: 278, q: 6, db: 6 }, { f: 460, q: 5, db: 6 }, { f: 560, q: 6, db: 4 }, { f: 860, q: 4, db: -4 },
  { f: 1250, q: 3, db: 3 }, { f: 2500, q: 1.3, db: 6 }, { f: 4200, q: 1.4, db: -3 },
];

export function fiddle(rate: number, midi: number, dur: number, hard: number, style: BreathStyle, seed: number): Float32Array {
  const n = new Noise(seed);
  const hz = midiToHz(midi);
  const attack = style === 'swell' ? Math.min(1.1, dur * 0.55) : style === 'staccato' ? 0.014 : 0.06 - 0.03 * hard;
  const release = style === 'staccato' ? 0.07 : 0.18;
  const out = seconds(dur + release + 0.01, rate);
  const h = harmonicsFor(rate, hz, 48);
  const soft = wavetable('bow-soft', Math.min(h, 14), (k) => 1 / k ** 1.7);
  const loud = wavetable('bow-hard', h, (k) => 1 / k ** 1.05);
  const rosin = new Biquad(rate, 'bp', 3300, 0.7);
  const wander = new Drift(n, rate * 0.16);
  const press = new Drift(n, rate * 0.22);
  const vibHz = n.range(5.3, 6.2);
  const tremHz = n.range(10.5, 12);
  let phase = n.uni();
  let cents = 0;
  let trem = 1;
  let vib = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const w = wander.tick() - 0.5;
    if ((i & 15) === 0) {
      vib = dur > 0.4 && style !== 'tremolo' ? Math.sin(TAU * vibHz * (t - 0.2)) * smooth((t - 0.2) / 0.4) : 0;
      cents = 17 * vib + 7 * w;
      if (style === 'slide') cents -= 170 * (1 - smooth(t / 0.13));
      if (style === 'fall') cents -= 160 * smooth((t - dur * 0.7) / (dur * 0.3 + release));
      if (style === 'tremolo') trem = 0.34 + 0.66 * Math.abs(Math.sin(Math.PI * tremHz * t)) ** 0.7;
    }
    const e = envelope(t, dur, attack, release) * trem;
    const effort = clamp((0.2 + 0.7 * hard + 0.3 * (press.tick() - 0.5)) * (0.4 + 0.6 * e), 0, 1);
    phase += (hz * 2 ** (cents / 1200)) / rate;
    phase -= Math.floor(phase);
    // Rosin noise is louder while the string slips, so it is pitched with the note.
    const slip = 0.35 + 0.65 * (phase < 0.3 ? 1 : 0.25);
    const scratch = rosin.tick(n.bi()) * slip * (0.1 + 0.1 * hard + 0.5 * Math.exp(-t / 0.025) * hard);
    out[i] = (read(soft, phase) * (1 - effort) + read(loud, phase) * effort + scratch) * e * (1 + 0.1 * vib);
  }
  bodyFilter(out, rate, FIDDLE_BODY);
  new Biquad(rate, 'lp', 6800, 0.7).run(out);
  return new Biquad(rate, 'hp', 170, 0.7).run(out);
}

/** A lone human whistle: nearly a sine, all expression in the glide, the vibrato and the breath. */
export function whistle(rate: number, midi: number, dur: number, hard: number, style: BreathStyle, seed: number): Float32Array {
  const n = new Noise(seed);
  const hz = midiToHz(midi);
  const release = 0.2;
  const out = seconds(dur + release + 0.01, rate);
  const breath = new Biquad(rate, 'bp', hz, 5);
  const wander = new Drift(n, rate * 0.2);
  const vibHz = n.range(5.4, 6);
  let phase = 0;
  let cents = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const w = wander.tick() - 0.5;
    if ((i & 15) === 0) {
      cents = 24 * Math.sin(TAU * vibHz * t) * smooth((t - 0.25) / 0.5) * (dur > 0.4 ? 1 : 0) + 10 * w;
      cents -= (style === 'slide' ? 190 : 55) * Math.exp(-t / (style === 'slide' ? 0.07 : 0.03));
      if (style === 'fall') cents -= 220 * smooth((t - dur * 0.75) / (dur * 0.25 + release));
    }
    phase += (hz * 2 ** (cents / 1200)) / rate;
    const e = envelope(t, dur, style === 'swell' ? 0.35 : 0.055, release);
    out[i] = (Math.sin(TAU * phase) + (0.05 + 0.05 * hard) * Math.sin(2 * TAU * phase) + breath.tick(n.bi()) * 0.5) * e * (0.9 + 0.2 * w);
  }
  return out;
}

/** Jaw harp: one low reed whose overtones are picked out by the mouth. */
export function jawharp(rate: number, midi: number, dur: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const hz = midiToHz(midi);
  const len = Math.max(0.35, dur) + 0.25;
  const out = seconds(len, rate);
  const table = wavetable('jaw', harmonicsFor(rate, hz, 40), (k) => (k === 1 ? 0.5 : 1 / k ** 0.55));
  const mouth = new Biquad(rate, 'bp', 900, 5);
  const throat = new Biquad(rate, 'bp', 420, 3);
  const from = n.range(600, 900);
  const to = n.uni() < 0.6 ? n.range(1500, 2100) : n.range(420, 620);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    if ((i & 31) === 0) mouth.set('bp', from + (to - from) * smooth(t / 0.28), 5);
    phase += hz / rate;
    phase -= Math.floor(phase);
    const e = Math.min(1, t / 0.002) * Math.exp(-t / (0.16 + 0.1 * hard));
    const s = read(table, phase) + n.bi() * 0.4 * Math.exp(-t / 0.004);
    out[i] = (mouth.tick(s) * 1.6 + throat.tick(s) * 0.7 + s * 0.08) * e;
  }
  return out;
}
