/**
 * Building blocks of the synthesiser. Everything in dsp/ is pure (Float32Array in, Float32Array out), so the same
 * code runs in the bake worker, on the main thread as a fallback, and in the unit tests under Node.
 */
export const TAU = Math.PI * 2;

export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (g: number): number => 20 * Math.log10(Math.max(g, 1e-9));
export const midiToHz = (m: number): number => 440 * 2 ** ((m - 69) / 12);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** Fast per-sample noise. The shared Rng is for musical decisions; this one is for hundreds of thousands of draws. */
export class Noise {
  private s: number;
  constructor(seed: number) {
    this.s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
    for (let i = 0; i < 4; i++) this.uni();
  }
  /** [0, 1) */
  uni(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** [-1, 1) */
  bi(): number {
    return this.uni() * 2 - 1;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.uni();
  }
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export type BiquadKind = 'lp' | 'hp' | 'bp' | 'peak' | 'lowshelf' | 'highshelf';

/** RBJ biquad, transposed direct form II. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  constructor(private readonly rate: number, kind: BiquadKind, freq: number, q = 0.707, gainDb = 0) {
    this.set(kind, freq, q, gainDb);
  }

  /** Safe to call while running: the state is kept, so slow sweeps do not click. */
  set(kind: BiquadKind, freq: number, q = 0.707, gainDb = 0): void {
    const w = (TAU * clamp(freq, 5, this.rate * 0.47)) / this.rate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const A = 10 ** (gainDb / 40);
    let b0: number;
    let b1: number;
    let b2: number;
    let a0: number;
    let a1: number;
    let a2: number;
    switch (kind) {
      case 'lp':
        b1 = 1 - cos; b0 = b1 / 2; b2 = b0; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'hp':
        b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'bp':
        b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'peak':
        b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
        break;
      default: {
        const s = 2 * Math.sqrt(A) * alpha;
        const k = kind === 'lowshelf' ? 1 : -1;
        b0 = A * (A + 1 - k * (A - 1) * cos + s);
        b1 = k * 2 * A * (A - 1 - k * (A + 1) * cos);
        b2 = A * (A + 1 - k * (A - 1) * cos - s);
        a0 = A + 1 + k * (A - 1) * cos + s;
        a1 = -k * 2 * (A - 1 + k * (A + 1) * cos);
        a2 = A + 1 + k * (A - 1) * cos - s;
      }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }

  tick(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  run(buf: Float32Array): Float32Array {
    for (let i = 0; i < buf.length; i++) buf[i] = this.tick(buf[i]!);
    return buf;
  }
}

export interface Resonance {
  f: number;
  q: number;
  db: number;
}
/** Colours a signal with the resonances of a wooden (or skin) body. */
export function bodyFilter(buf: Float32Array, rate: number, modes: readonly Resonance[]): Float32Array {
  for (const m of modes) new Biquad(rate, 'peak', m.f, m.q, m.db).run(buf);
  return buf;
}

export const seconds = (s: number, rate: number): Float32Array => new Float32Array(Math.max(1, Math.round(s * rate)));

/** Short raised-cosine ramps at both ends: no buffer may start or end on a step. */
export function fadeEdges(buf: Float32Array, rate: number, inMs = 0.5, outMs = 12): Float32Array {
  const a = Math.min(buf.length >> 1, Math.round((inMs / 1000) * rate));
  const b = Math.min(buf.length >> 1, Math.round((outMs / 1000) * rate));
  for (let i = 0; i < a; i++) buf[i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
  for (let i = 0; i < b; i++) buf[buf.length - 1 - i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / b);
  return buf;
}

/** Drops an inaudible tail so memory is not spent on silence. */
export function trimTail(buf: Float32Array, rate: number, floorDb = -62): Float32Array {
  let peak = 0;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]!));
  const floor = peak * dbToGain(floorDb);
  let end = buf.length - 1;
  while (end > 0 && Math.abs(buf[end]!) < floor) end--;
  return buf.slice(0, Math.min(buf.length, end + Math.round(rate * 0.01) + 1));
}

/** Adds `src` into `dst` at `at` seconds. */
export function mix(dst: Float32Array, src: Float32Array, rate: number, at = 0, gain = 1): Float32Array {
  const o = Math.round(at * rate);
  const n = Math.min(src.length, dst.length - o);
  for (let i = Math.max(0, -o); i < n; i++) dst[i + o]! += src[i]! * gain;
  return dst;
}

export function scale(buf: Float32Array, g: number): Float32Array {
  for (let i = 0; i < buf.length; i++) buf[i]! *= g;
  return buf;
}

export function removeDc(buf: Float32Array, rate: number, hz = 22): Float32Array {
  return new Biquad(rate, 'hp', hz).run(buf);
}

/** Plays `src` back at `ratio` speed (2 = octave up) with cubic interpolation. */
export function repitch(src: Float32Array, ratio: number): Float32Array {
  const out = new Float32Array(Math.floor(src.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const p = i * ratio;
    const k = Math.floor(p);
    const t = p - k;
    const a = src[k - 1] ?? 0;
    const b = src[k] ?? 0;
    const c = src[k + 1] ?? 0;
    const d = src[k + 2] ?? 0;
    out[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  return out;
}

/** Turns a take that is `fade` seconds too long into a seamless loop by crossfading its end into its start. */
export function seamless(buf: Float32Array, rate: number, fade: number): Float32Array {
  const f = Math.round(fade * rate);
  const n = buf.length - f;
  const out = buf.slice(0, n);
  for (let i = 0; i < f; i++) {
    const t = (i / f) * (Math.PI / 2);
    // Equal power: the two ends are uncorrelated noise.
    out[i] = buf[i]! * Math.sin(t) + buf[n + i]! * Math.cos(t);
  }
  return out;
}

/** Slow random curve in [0, 1]: gusts, unsteady hands, crowd swells. */
export class Drift {
  private a: number;
  private b: number;
  private t = 0;
  constructor(private readonly n: Noise, private readonly period: number) {
    this.a = n.uni();
    this.b = n.uni();
  }
  tick(): number {
    this.t += 1 / this.period;
    if (this.t >= 1) {
      this.t -= 1;
      this.a = this.b;
      this.b = this.n.uni();
    }
    return this.a + (this.b - this.a) * (0.5 - 0.5 * Math.cos(Math.PI * this.t));
  }
}
