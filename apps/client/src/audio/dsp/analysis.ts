/** Objective measurements. The bake uses them to level sounds; tests and the dev page use them to verify the result. */
import { Biquad, TAU, gainToDb } from './core';

/** ITU-R BS.1770 K-weighting (shelf + high-pass), written with the RBJ forms so it works at any rate. */
function kWeighted(buf: Float32Array, rate: number): Float32Array {
  const out = buf.slice();
  new Biquad(rate, 'highshelf', 1682, 0.707, 4).run(out);
  new Biquad(rate, 'hp', 38, 0.5).run(out);
  return out;
}

export interface Loudness {
  /** Gated programme loudness, LUFS. */
  integrated: number;
  /** Loudest 400 ms window, LUFS. Shorter sounds are measured as if padded with silence. */
  momentary: number;
}
export function loudness(channels: readonly Float32Array[], rate: number): Loudness {
  const win = Math.round(rate * 0.4);
  const hop = win >> 2;
  const len = channels[0]?.length ?? 0;
  const blocks = new Float64Array(Math.max(1, Math.ceil((len - win) / hop) + 1));
  for (const ch of channels) {
    const k = kWeighted(ch, rate);
    for (let b = 0; b < blocks.length; b++) {
      let sum = 0;
      const end = Math.min(len, b * hop + win);
      for (let i = b * hop; i < end; i++) sum += k[i]! * k[i]!;
      blocks[b]! += sum / win;
    }
  }
  const lufs = (p: number): number => -0.691 + 10 * Math.log10(Math.max(p, 1e-12));
  let max = 0;
  for (const p of blocks) max = Math.max(max, p);
  const mean = (list: number[]): number => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  const loud = [...blocks].filter((p) => lufs(p) > -70);
  const gate = lufs(mean(loud)) - 10;
  return { integrated: lufs(mean(loud.filter((p) => lufs(p) > gate))), momentary: lufs(max) };
}

export interface Stats {
  peak: number;
  rms: number;
  dc: number;
  /** Samples at or above full scale. */
  clipped: number;
  /** Largest jump between neighbouring samples: a click shows up here. */
  maxStep: number;
  nan: boolean;
}
export function stats(buf: Float32Array): Stats {
  let peak = 0;
  let sum = 0;
  let sq = 0;
  let clipped = 0;
  let maxStep = 0;
  let prev = 0;
  let nan = false;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i]!;
    if (!Number.isFinite(v)) nan = true;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if (a >= 1) clipped++;
    const d = Math.abs(v - prev);
    if (d > maxStep) maxStep = d;
    prev = v;
    sum += v;
    sq += v * v;
  }
  return { peak, rms: Math.sqrt(sq / buf.length), dc: sum / buf.length, clipped, maxStep, nan };
}

/** In-place radix-2 FFT. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TAU / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len >> 1; k++) {
        const a = i + k;
        const b = a + (len >> 1);
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a]! += xr;
        im[a]! += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/** Hann-windowed magnitude spectrum starting at `at` (samples). Bin k = k * rate / size. */
export function spectrum(buf: Float32Array, at: number, size: number): Float64Array {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = (buf[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((TAU * i) / size));
  fft(re, im);
  const out = new Float64Array(size >> 1);
  for (let i = 0; i < out.length; i++) out[i] = Math.hypot(re[i]!, im[i]!) / (size / 4);
  return out;
}

/** Energy-weighted mean frequency over the whole buffer, Hz. */
export function spectralCentroid(buf: Float32Array, rate: number): number {
  const size = 2048;
  let num = 0;
  let den = 0;
  for (let at = 0; at < Math.max(1, buf.length - size); at += size) {
    const s = spectrum(buf, at, size);
    for (let k = 1; k < s.length; k++) {
      const p = s[k]! * s[k]!;
      num += p * k * (rate / size);
      den += p;
    }
  }
  return den > 0 ? num / den : 0;
}

/** Fundamental near `expected` Hz: normalised autocorrelation within +-1 semitone, refined over several periods. */
export function measurePitch(buf: Float32Array, rate: number, expected: number, from = 0.08, span = 0.25): number {
  const a = Math.round(from * rate);
  const n = Math.min(Math.round(span * rate), Math.floor((buf.length - a) * 0.6));
  // Many periods of lag divide the interpolation error, as long as the search window cannot jump a period.
  const periods = 6;
  const base = (rate / expected) * periods;
  const width = Math.ceil((rate / expected) * 0.35);
  const corr = (lag: number): number => {
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < n; i++) {
      const x = buf[a + i]!;
      const y = buf[a + i + lag] ?? 0;
      xy += x * y;
      xx += x * x;
      yy += y * y;
    }
    return xy / Math.sqrt(xx * yy + 1e-20);
  };
  let best = 0;
  let bestC = -2;
  for (let lag = Math.floor(base) - width; lag <= Math.ceil(base) + width; lag++) {
    const c = corr(lag);
    if (c > bestC) {
      bestC = c;
      best = lag;
    }
  }
  const l = corr(best - 1);
  const r = corr(best + 1);
  const shift = (l - r) / (2 * (l - 2 * bestC + r) || 1);
  return (rate * periods) / (best + shift);
}

export const centsBetween = (hz: number, ref: number): number => 1200 * Math.log2(hz / ref);

/** Onsets per second by spectral flux with an adaptive threshold. */
export function onsetDensity(buf: Float32Array, rate: number): number {
  const size = 1024;
  const hop = 512;
  let prev: Float64Array | null = null;
  const flux: number[] = [];
  for (let at = 0; at + size < buf.length; at += hop) {
    const s = spectrum(buf, at, size);
    if (prev) {
      let f = 0;
      for (let k = 2; k < s.length; k++) f += Math.max(0, Math.log1p(200 * s[k]!) - Math.log1p(200 * prev[k]!));
      flux.push(f);
    }
    prev = s;
  }
  let count = 0;
  let last = -10;
  for (let i = 1; i < flux.length - 1; i++) {
    const w = flux.slice(Math.max(0, i - 20), i + 20);
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    if (flux[i]! > mean * 1.6 + 1.2 && flux[i]! >= flux[i - 1]! && flux[i]! > flux[i + 1]! && i - last > 5) {
      count++;
      last = i;
    }
  }
  return count / (buf.length / rate);
}

export const summary = (channels: readonly Float32Array[], rate: number) => {
  const s = channels.map(stats);
  const l = loudness(channels, rate);
  const mono = channels[0]!;
  return {
    seconds: mono.length / rate,
    peakDb: gainToDb(Math.max(...s.map((x) => x.peak))),
    rmsDb: gainToDb(Math.max(...s.map((x) => x.rms))),
    dc: Math.max(...s.map((x) => Math.abs(x.dc))),
    clipped: s.reduce((a, x) => a + x.clipped, 0),
    maxStep: Math.max(...s.map((x) => x.maxStep)),
    nan: s.some((x) => x.nan),
    lufs: l.integrated,
    lufsM: l.momentary,
    centroid: spectralCentroid(mono, rate),
  };
};
