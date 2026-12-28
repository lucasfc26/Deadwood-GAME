import { Biquad, Noise, TAU, bodyFilter, clamp, midiToHz, seconds, type Resonance } from './core';

interface StringOpts {
  hz: number;
  length: number;
  /** Seconds to decay 60 dB at the fundamental. */
  t60: number;
  /** Loop damping of the high partials, 0 (steel, endless) .. 0.5 (dull). */
  damp: number;
  /** Plucking point as a fraction of the string: 0.5 = middle (hollow), 0.08 = by the bridge (twangy). */
  pick: number;
  /** Cut-off of the pluck itself, Hz: a soft finger or a hard pick. */
  hardness: number;
  /** Share of noise in the pluck: roughness of nail and finger. */
  grit: number;
}

/**
 * Extended Karplus-Strong. The all-pass coefficient compensates the phase delay of the damping filter at the
 * fundamental, so notes are in tune across the whole neck instead of drifting flat in the high register.
 */
function pluckedString(rate: number, o: StringOpts, n: Noise): Float32Array {
  const w = (TAU * o.hz) / rate;
  const b = o.damp;
  const loopDelay = Math.atan2(b * Math.sin(w), 1 - b + b * Math.cos(w)) / w;
  const total = rate / o.hz - loopDelay;
  const size = Math.max(2, Math.floor(total - 0.3));
  const d = total - size;
  const ap = Math.sin(((1 - d) * w) / 2) / Math.sin(((1 + d) * w) / 2);
  const mag = Math.hypot(1 - b + b * Math.cos(w), b * Math.sin(w));
  const rho = Math.min(0.99998, 10 ** (-3 / (o.hz * o.t60)) / mag);

  // One period of excitation: a smooth plectrum pulse plus noise, combed by the plucking position.
  const raw = new Float32Array(size);
  const width = Math.max(2, Math.min(size, rate / o.hardness));
  for (let i = 0; i < size; i++) {
    const pulse = i < width ? 0.5 - 0.5 * Math.cos((TAU * i) / width) : 0;
    raw[i] = pulse * 1.6 * (1 - o.grit) + n.bi() * o.grit;
  }
  const lp = new Biquad(rate, 'lp', o.hardness, 0.6);
  // Twice around the period so the filter has settled and the wrap is continuous.
  for (let i = 0; i < size; i++) lp.tick(raw[i]!);
  for (let i = 0; i < size; i++) raw[i] = lp.tick(raw[i]!);
  // A plucked body does not release every partial at the same instant. Dispersing the phases (all-pass, so the
  // colour is untouched) turns the spike of a textbook Karplus-Strong into a rounder, fuller attack.
  for (let k = 0; k < 14; k++) {
    const c = 0.72 - 0.03 * k;
    let x1 = raw[size - 1]!;
    let y1 = 0;
    for (let pass = 0; pass < 2; pass++) {
      const from = pass ? raw : raw.slice();
      for (let i = 0; i < size; i++) {
        const x = from[i]!;
        const y = -c * x + x1 + c * y1;
        x1 = x;
        y1 = y;
        if (pass) raw[i] = y;
      }
    }
  }
  const line = new Float32Array(size);
  const comb = Math.max(1, Math.round(size * o.pick));
  let mean = 0;
  for (let i = 0; i < size; i++) {
    line[i] = raw[i]! - 0.92 * raw[(i - comb + size) % size]!;
    mean += line[i]! / size;
  }
  for (let i = 0; i < size; i++) line[i]! -= mean;

  const out = seconds(o.length, rate);
  let p = 0;
  let prev = 0;
  let ax = 0;
  let ay = 0;
  for (let i = 0; i < out.length; i++) {
    const s = line[p]!;
    out[i] = s;
    const f = (1 - b) * s + b * prev;
    prev = s;
    const y = ap * (f - ay) + ax;
    ax = f;
    ay = y;
    line[p] = rho * y;
    if (++p === size) p = 0;
  }
  return out;
}

/** The hand and the box: a short knock under every pluck. */
function knock(buf: Float32Array, rate: number, hz: number, decay: number, gain: number, n: Noise): void {
  const bp = new Biquad(rate, 'bp', hz * 3.1, 1.2);
  const len = Math.min(buf.length, Math.round(rate * decay * 6));
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const env = Math.exp(-t / decay) * Math.min(1, t / 0.0015);
    buf[i]! += env * gain * (Math.sin(TAU * hz * t) + 0.8 * bp.tick(n.bi()));
  }
}

const GUITAR_BODY: readonly Resonance[] = [
  { f: 102, q: 5, db: 4 }, { f: 204, q: 4, db: 4 }, { f: 410, q: 3, db: 2.5 }, { f: 620, q: 3, db: -3 },
  { f: 2600, q: 0.9, db: 3 }, { f: 5200, q: 1, db: 2 },
];
const BANJO_BODY: readonly Resonance[] = [
  { f: 290, q: 3, db: 4 }, { f: 760, q: 2.4, db: 7 }, { f: 1450, q: 2, db: 4 }, { f: 2900, q: 1.2, db: 5 },
  { f: 5200, q: 1.2, db: 2 },
];
const BASS_BODY: readonly Resonance[] = [
  { f: 62, q: 3, db: 3 }, { f: 112, q: 3, db: 4 }, { f: 230, q: 2.5, db: 3 }, { f: 700, q: 1.4, db: 4 },
];

/** In what follows `hard` 0..1 is how firmly the string is played: brightness, not volume. */
export type PluckStyle = 'open' | 'mute' | 'harmonic' | 'tremolo';

/**
 * Fingers never press a string twice with the same force: +-2 cents per take. Printed here rather than played with
 * `playbackRate`, because at rate 1 the browser copies samples instead of interpolating them.
 */
const fretted = (n: Noise, midi: number): number => midiToHz(midi + n.bi() * 0.02);

export function guitar(rate: number, midi: number, hard: number, style: PluckStyle, seed: number): Float32Array {
  const n = new Noise(seed);
  const hz = fretted(n, midi);
  const high = clamp((midi - 40) / 36, 0, 1);
  const mute = style === 'mute';
  const harm = style === 'harmonic';
  const t60 = (mute ? 0.32 : harm ? 3.4 : style === 'tremolo' ? 5.5 : 4.2) * (1 - 0.55 * high);
  const o: StringOpts = {
    hz, t60, length: Math.min(t60 * 0.95, mute ? 0.5 : 3.6), damp: mute ? 0.42 : 0.2 - 0.09 * high + 0.08 * (1 - hard),
    pick: harm ? 0.5 : n.range(0.15, 0.2), hardness: harm ? 2600 : 1900 + 4600 * hard, grit: harm ? 0.05 : 0.2 + 0.14 * hard,
  };
  const a = pluckedString(rate, o, n);
  // Second polarisation of the same string: slightly detuned and shorter, which gives the two-stage decay.
  const b = pluckedString(rate, { ...o, hz: hz * 2 ** (0.9 / 1200), t60: t60 * 0.45, pick: o.pick + 0.05 }, n);
  for (let i = 0; i < a.length; i++) a[i] = a[i]! * 0.7 + (b[i] ?? 0) * 0.45;
  knock(a, rate, 104, 0.022, 0.06 + 0.08 * hard, n);
  bodyFilter(a, rate, GUITAR_BODY);
  // The combed pluck starves the fundamental; the air inside the box gives it back.
  new Biquad(rate, 'lowshelf', 260, 0.7, 4).run(a);
  if (style === 'tremolo') {
    // An old amplifier's tremolo circuit: the night's signature.
    new Biquad(rate, 'lp', 3000, 0.7).run(a);
    const hzT = 5.1;
    for (let i = 0; i < a.length; i++) a[i]! *= 1 - 0.62 * (0.5 - 0.5 * Math.cos((TAU * hzT * i) / rate));
  }
  return a;
}

export function banjo(rate: number, midi: number, hard: number, style: PluckStyle, seed: number): Float32Array {
  const n = new Noise(seed);
  const hz = fretted(n, midi);
  const high = clamp((midi - 50) / 31, 0, 1);
  const mute = style === 'mute';
  const t60 = (mute ? 0.16 : style === 'harmonic' ? 1.9 : 1.45) * (1 - 0.45 * high);
  const a = pluckedString(rate, {
    hz, t60, length: Math.min(1.5, t60), damp: (mute ? 0.3 : 0.12) + 0.06 * (1 - hard),
    pick: style === 'harmonic' ? 0.5 : n.range(0.085, 0.12), hardness: 3600 + 5200 * hard, grit: 0.26,
  }, n);
  const b = pluckedString(rate, {
    hz: hz * 2 ** (-1.4 / 1200), t60: t60 * 0.4, length: Math.min(1.5, t60), damp: 0.08, pick: 0.07, hardness: 7000, grit: 0.4,
  }, n);
  for (let i = 0; i < a.length; i++) a[i] = a[i]! * 0.75 + (b[i] ?? 0) * 0.4;
  // The skin head answers with a dry, pitched thump.
  knock(a, rate, 310, 0.011, 0.16 + 0.14 * hard, n);
  bodyFilter(a, rate, BANJO_BODY);
  return new Biquad(rate, 'hp', 170, 0.7).run(a);
}

export function bass(rate: number, midi: number, hard: number, style: PluckStyle, seed: number): Float32Array {
  const n = new Noise(seed);
  const hz = fretted(n, midi);
  const high = clamp((midi - 28) / 27, 0, 1);
  const t60 = (style === 'mute' ? 0.45 : 2.6) * (1 - 0.35 * high);
  const a = pluckedString(rate, {
    hz, t60, length: Math.min(2.2, t60), damp: 0.4, pick: n.range(0.2, 0.26), hardness: 750 + 900 * hard, grit: 0.12,
  }, n);
  knock(a, rate, 88, 0.03, 0.1 + 0.12 * hard, n);
  bodyFilter(a, rate, BASS_BODY);
  return new Biquad(rate, 'lp', 3400, 0.7).run(a);
}
