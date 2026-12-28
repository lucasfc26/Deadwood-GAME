import { Biquad, Noise, TAU, bodyFilter, clamp, midiToHz, mix, seconds } from './core';

/** Sum of decaying partials, each a two-multiply recursive oscillator. */
export function partials(out: Float32Array, rate: number, list: readonly { hz: number; amp: number; decay: number; phase?: number }[]): Float32Array {
  for (const p of list) {
    if (p.hz > rate * 0.45 || p.hz <= 0) continue;
    const w = (TAU * p.hz) / rate;
    const r = Math.exp(-1 / (p.decay * rate));
    const c = 2 * r * Math.cos(w);
    const rr = r * r;
    const ph = p.phase ?? 0;
    let y1 = p.amp * Math.sin(ph - w) / r;
    let y2 = p.amp * Math.sin(ph - 2 * w) / rr;
    const n = Math.min(out.length, Math.round(p.decay * rate * 8));
    for (let i = 0; i < n; i++) {
      const y = c * y1 - rr * y2;
      y2 = y1;
      y1 = y;
      out[i]! += y;
    }
  }
  return out;
}

/**
 * Saloon upright: stiff strings (stretched partials), three strings per note that nobody has tuned in years, hard
 * hammers. The mistuning is a property of the *key*, so the same key is always wrong in the same way.
 */
export function piano(rate: number, midi: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const key = new Noise(midi * 7919);
  const hz = midiToHz(midi + key.bi() * 0.04);
  const high = clamp((midi - 36) / 60, 0, 1);
  const out = seconds(2.8 - 1.7 * high, rate);
  const inharm = 0.00035 + 0.0012 * high * high;
  const strings = midi < 45 ? [0, 5] : [-key.range(3, 8), key.range(-1.5, 1.5), key.range(4, 10)];
  const count = clamp(Math.floor(7500 / hz), 3, 18);
  const strike = 0.125;
  const list: { hz: number; amp: number; decay: number; phase: number }[] = [];
  for (const cents of strings) {
    for (let k = 1; k <= count; k++) {
      const f = hz * 2 ** (cents / 1200) * k * Math.sqrt(1 + inharm * k * k);
      const tilt = Math.exp(-k * (0.34 - 0.2 * hard)) + 0.03 / k;
      const amp = Math.abs(Math.sin(Math.PI * k * strike)) * tilt * n.range(0.85, 1.15);
      list.push({ hz: f, amp, decay: (0.85 - 0.5 * high) / (1 + 0.13 * (k - 1)) * n.range(0.8, 1.2), phase: 0 });
    }
  }
  partials(out, rate, list);
  // Hammer felt gone hard, and the key hitting the bed.
  const tick = new Biquad(rate, 'bp', 2400 + 1500 * hard, 0.9);
  const bed = new Biquad(rate, 'bp', 190, 1.5);
  const m = Math.min(out.length, Math.round(rate * 0.08));
  for (let i = 0; i < m; i++) {
    const t = i / rate;
    const x = n.bi();
    out[i]! += tick.tick(x) * 0.5 * (0.4 + hard) * Math.exp(-t / 0.004) + bed.tick(x) * 0.7 * Math.exp(-t / 0.018);
  }
  bodyFilter(out, rate, [{ f: 180, q: 2, db: 3 }, { f: 950, q: 1.2, db: 3 }, { f: 2700, q: 1.2, db: 3 }]);
  return new Biquad(rate, 'hp', 60, 0.7).run(out);
}

/** Cast bell: hum, prime, minor third, fifth, nominal. Each partial is a slowly beating pair, like real bronze. */
export function churchBell(rate: number, midi: number, hard: number, seed: number, length = 6): Float32Array {
  const n = new Noise(seed);
  const hz = midiToHz(midi);
  const out = seconds(length, rate);
  const spec: [ratio: number, amp: number, decay: number][] = [
    [0.5, 0.55, 2.6], [1, 0.8, 1.7], [1.19, 0.75, 1.5], [1.5, 0.35, 1], [2, 1, 1.1], [2.51, 0.35, 0.6], [2.66, 0.3, 0.55],
    [3.01, 0.45, 0.5], [4.1, 0.35, 0.34], [5.43, 0.25, 0.22], [6.8, 0.18, 0.15], [8.2, 0.12, 0.1],
  ];
  partials(out, rate, spec.flatMap(([r, a, d], i) => {
    const amp = a * (i > 6 ? 0.4 + 0.9 * hard : 1);
    const beat = n.range(0.3, 0.9);
    return [
      { hz: hz * r, amp: amp * 0.6, decay: d * (length / 6), phase: n.uni() * TAU },
      { hz: hz * r + beat, amp: amp * 0.4, decay: d * 0.9 * (length / 6), phase: n.uni() * TAU },
    ];
  }));
  const clapper = new Biquad(rate, 'bp', 1900, 1);
  for (let i = 0; i < rate * 0.05; i++) out[i]! += clapper.tick(n.bi()) * 1.2 * Math.exp(-i / rate / 0.006);
  const a = Math.round(rate * 0.0015);
  for (let i = 0; i < a; i++) out[i]! *= i / a;
  return out;
}

interface HitOpts {
  length: number;
  decay: number;
  attack?: number;
  lo: number;
  hi: number;
  gain?: number;
}
/** Band of noise with an exponential tail: the workhorse of hits, scuffs and taps. */
export function noiseHit(rate: number, n: Noise, o: HitOpts): Float32Array {
  const out = seconds(o.length, rate);
  const hp = new Biquad(rate, 'hp', o.lo, 0.7);
  const lp = new Biquad(rate, 'lp', o.hi, 0.7);
  const attack = o.attack ?? 0.001;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    out[i] = lp.tick(hp.tick(n.bi())) * Math.exp(-t / o.decay) * Math.min(1, t / attack) * (o.gain ?? 1);
  }
  return out;
}

/** Sine that falls from `from` to `to` Hz: skins, thuds, hearts. */
export function thump(rate: number, length: number, from: number, to: number, fall: number, decay: number, gain = 1): Float32Array {
  const out = seconds(length, rate);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    phase += (to + (from - to) * Math.exp(-t / fall)) / rate;
    out[i] = Math.sin(TAU * phase) * Math.exp(-t / decay) * Math.min(1, t / 0.002) * gain;
  }
  return out;
}

export function brushTap(rate: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const out = noiseHit(rate, n, { length: 0.22, decay: 0.03 + 0.02 * hard, attack: 0.003, lo: 900, hi: 5200 + 2600 * hard });
  mix(out, thump(rate, 0.12, 250, 185, 0.02, 0.03, 0.22 * hard), rate);
  return out;
}
export function brushSwirl(rate: number, hard: number, seed: number, dur: number): Float32Array {
  const n = new Noise(seed);
  const out = seconds(Math.max(0.2, dur), rate);
  const bp = new Biquad(rate, 'bp', 2600, 0.6);
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    if ((i & 63) === 0) bp.set('bp', 2200 + 2000 * Math.sin(Math.PI * t), 0.6);
    out[i] = bp.tick(n.bi()) * Math.sin(Math.PI * t) ** 1.5 * (0.6 + 0.4 * hard);
  }
  return out;
}
export function shaker(rate: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const out = seconds(0.16, rate);
  const bp = new Biquad(rate, 'bp', n.range(5600, 6400), 1.1);
  // Seeds land in two bunches, not one.
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const e = Math.exp(-(((t - 0.022) / 0.012) ** 2)) * 0.55 + (t > 0.034 ? Math.exp(-(t - 0.034) / (0.018 + 0.012 * hard)) : 0);
    out[i] = bp.tick(n.uni() < 0.35 ? n.bi() * 1.7 : 0) * e;
  }
  return out;
}
/** Boot heel on porch planks. */
export function stomp(rate: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const out = seconds(0.45, rate);
  mix(out, thump(rate, 0.45, 118 * n.range(0.95, 1.05), 56, 0.022, 0.075), rate);
  mix(out, noiseHit(rate, n, { length: 0.12, decay: 0.012, lo: 120, hi: 900 + 1200 * hard, gain: 0.8 }), rate);
  partials(out, rate, [{ hz: 212, amp: 0.2, decay: 0.03 }, { hz: 347, amp: 0.12, decay: 0.022 }]);
  return out;
}
/** Low skin drum for the march to the gallows. */
export function tom(rate: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const out = seconds(1.1, rate);
  mix(out, thump(rate, 1.1, 96 * n.range(0.98, 1.02), 68, 0.05, 0.22), rate);
  partials(out, rate, [{ hz: 112, amp: 0.35, decay: 0.12 }, { hz: 158, amp: 0.18, decay: 0.08 }]);
  mix(out, noiseHit(rate, n, { length: 0.1, decay: 0.01, lo: 200, hi: 1000 + 1500 * hard, gain: 0.5 }), rate);
  return out;
}
export function clap(rate: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const out = seconds(0.3, rate);
  // A few pairs of hands, never together.
  for (let k = 0; k < 4; k++) {
    mix(out, noiseHit(rate, n, { length: 0.14, decay: 0.012 + 0.012 * n.uni(), lo: 650, hi: 2600 + 1800 * hard, gain: n.range(0.5, 1) }), rate, n.range(0, 0.022));
  }
  return bodyFilter(out, rate, [{ f: 1150, q: 1.5, db: 6 }]);
}
/** The whip travels (rising hiss), then its tip breaks the sound barrier; the far wall answers. */
export function whip(rate: number, hard: number, seed: number): Float32Array {
  const n = new Noise(seed);
  const out = seconds(0.75, rate);
  const crackAt = 0.17;
  const bp = new Biquad(rate, 'bp', 500, 1.4);
  for (let i = 0; i < crackAt * rate; i++) {
    const t = i / rate / crackAt;
    if ((i & 31) === 0) bp.set('bp', 380 + 3600 * t ** 3, 1.4);
    out[i] = bp.tick(n.bi()) * t ** 2.2 * 0.55;
  }
  const crack = noiseHit(rate, n, { length: 0.2, decay: 0.009, attack: 0.0004, lo: 900, hi: 9000 + 4000 * hard, gain: 1.5 });
  mix(out, crack, rate, crackAt);
  mix(out, new Biquad(rate, 'lp', 2600).run(crack.slice()), rate, crackAt + 0.11, 0.3);
  mix(out, new Biquad(rate, 'lp', 1500).run(crack.slice()), rate, crackAt + 0.2, 0.2);
  return out;
}
