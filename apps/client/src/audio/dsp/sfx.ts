import type { SfxId } from '../../contracts';
import { Biquad, Drift, Noise, TAU, fadeEdges, hashString, mix, removeDc, repitch, seconds, smooth, trimTail } from './core';
import { level, renderNote, type Articulation, type InstrumentId } from './instruments';
import { churchBell, noiseHit, partials, thump, whip } from './struck';
import { voice } from './voices';

export interface SfxDef {
  /** Loudest 400 ms at the listener's position, LUFS. The whole sound design is balanced in this column. */
  lufs: number;
  /** Different recordings of the same event. */
  takes: number;
  /** Simultaneous voices of this sound. */
  poly: number;
  /** Higher survives when the voice limit is reached. */
  priority: 0 | 1 | 2 | 3;
  /** World units at which it is still at full level, and at which it is gone. */
  near: number;
  far: number;
  /** Reverb send. */
  wet: number;
  /** Random playback rate, +- fraction, and random level, +- dB. */
  vary: readonly [rate: number, db: number];
  /** Music steps aside: dB of reduction and seconds held. */
  duck?: readonly [db: number, hold: number];
  render(rate: number, n: Noise, take: number): Float32Array;
}

// Full level is a runner on planks; the game asks for a third of that when someone walks.
const step = (o: Partial<SfxDef> & Pick<SfxDef, 'render' | 'lufs'>): SfxDef => ({ takes: 9, poly: 7, priority: 0, near: 1.5, far: 13, wet: 0.1, vary: [0.05, 1.6], ...o });
const ui = (o: Partial<SfxDef> & Pick<SfxDef, 'render' | 'lufs'>): SfxDef => ({ takes: 3, poly: 3, priority: 2, near: 1, far: 2, wet: 0, vary: [0.012, 0.6], ...o });
const world = (o: Partial<SfxDef> & Pick<SfxDef, 'render' | 'lufs'>): SfxDef => ({ takes: 3, poly: 3, priority: 2, near: 3, far: 26, wet: 0.25, vary: [0.03, 1], ...o });

/** A few notes played by the band, printed into one buffer. */
type Tuple = readonly [at: number, inst: InstrumentId, midi: number, gain: number, dur?: number, art?: Articulation];
function phrase(rate: number, length: number, take: number, notes: readonly Tuple[]): Float32Array {
  const out = seconds(length, rate);
  for (const [at, inst, midi, gain, dur, art] of notes) {
    mix(out, renderNote({ inst, midi, layer: gain > 0.75 ? 2 : gain > 0.4 ? 1 : 0, dur: dur ?? 0.5, art: art ?? 'plain', take }, rate), rate, at, gain);
  }
  return out;
}

/** Boots: heel, then sole. Weight, gap and brightness change with every take. */
function boot(rate: number, n: Noise, heel: () => Float32Array, sole: () => Float32Array, spur: number): Float32Array {
  const out = seconds(0.42, rate);
  const gap = n.range(0.055, 0.095);
  mix(out, heel(), rate, 0, n.range(0.8, 1));
  mix(out, sole(), rate, gap, n.range(0.4, 0.75));
  if (n.uni() < spur) {
    const at = gap + n.range(0, 0.03);
    mix(out, partials(seconds(0.2, rate), rate, Array.from({ length: 5 }, () => ({ hz: n.range(4200, 8600), amp: n.range(0.004, 0.014), decay: n.range(0.015, 0.05) }))), rate, at);
  }
  return out;
}
/** Many tiny particles: sand, gravel, glass dust. */
function grains(rate: number, n: Noise, length: number, count: number, lo: number, hi: number, decay: number, shape: (x: number) => number): Float32Array {
  const out = seconds(length, rate);
  for (let i = 0; i < count; i++) {
    const x = n.uni();
    const f = lo * (hi / lo) ** n.uni();
    const bp = new Biquad(rate, 'bp', f, 2.5);
    const o = Math.floor(x * out.length * 0.92);
    const g = shape(x) * n.range(0.25, 1);
    const len = Math.min(out.length - o, Math.round(decay * rate * 5));
    for (let k = 0; k < len; k++) out[o + k]! += bp.tick(n.bi()) * g * Math.exp(-k / rate / decay) * Math.min(1, k / 8);
  }
  return out;
}
/** Dry wood or a rusty hinge: stick-slip clicks at a wandering rate, ringing through the plank. */
export function creak(rate: number, n: Noise, length: number, from: number, to: number, tone: number): Float32Array {
  const out = seconds(length, rate);
  const wander = new Drift(n, rate * 0.09);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const x = i / out.length;
    phase += ((from + (to - from) * Math.sin(Math.PI * x * 0.9)) * (0.6 + 0.8 * wander.tick())) / rate;
    if (phase >= 1) {
      phase -= 1;
      out[i] = n.range(0.5, 1);
    }
    out[i]! *= Math.sin(Math.PI * x) ** 0.8;
  }
  const a = out.slice();
  const b = out.slice();
  new Biquad(rate, 'bp', tone, 9).run(out);
  mix(out, new Biquad(rate, 'bp', tone * 2.27, 11).run(a), rate, 0, 0.8);
  mix(out, new Biquad(rate, 'bp', tone * 4.1, 8).run(b), rate, 0, 0.35);
  return out;
}
const latch = (rate: number, n: Noise, gain: number): Float32Array => {
  const out = noiseHit(rate, n, { length: 0.12, decay: 0.004, lo: 1500, hi: 8000, gain });
  return partials(out, rate, [2350, 3720, 5130].map((hz) => ({ hz: hz * n.range(0.96, 1.04), amp: 0.16 * gain, decay: 0.014 })));
};
/** Block of hard wood: the material shared by the gavel, the ballot box and every button. */
const block = (rate: number, hz: number, decay: number, gain = 1): Float32Array =>
  partials(seconds(decay * 9, rate), rate, [[1, 1, 1], [2.31, 0.55, 0.7], [3.9, 0.3, 0.45], [5.6, 0.14, 0.3]].map(([r, a, d]) => ({ hz: hz * r!, amp: a! * gain, decay: decay * d! })));

const crinkle = (rate: number, n: Noise, length: number): Float32Array => {
  const out = grains(rate, n, length, Math.round(length * 160), 1800, 8500, 0.0035, (x) => 0.3 + 0.7 * Math.abs(Math.sin(x * 9 + 1)));
  mix(out, noiseHit(rate, n, { length, decay: length / 3, attack: length / 5, lo: 1500, hi: 6000, gain: 0.12 }), rate);
  return out;
};

export const SFX: Record<SfxId, SfxDef> = {
  step_sand: step({
    lufs: -27,
    render: (r, n) => boot(r, n,
      () => mix(noiseHit(r, n, { length: 0.2, decay: n.range(0.03, 0.045), attack: 0.009, lo: 180, hi: n.range(1300, 1900) }), grains(r, n, 0.18, 34, 1200, 4500, 0.003, (x) => 0.5 * (1 - x)), r),
      () => grains(r, n, 0.2, 46, 900, 4200, 0.004, (x) => 0.8 * Math.sin(Math.PI * x)), 0.25),
  }),
  step_wood: step({
    lufs: -25.5,
    render: (r, n, take) => {
      const p = n.range(0.9, 1.12);
      const out = boot(r, n,
        () => mix(mix(thump(r, 0.2, 180 * p, 112 * p, 0.012, 0.028, 0.6), partials(seconds(0.2, r), r, [{ hz: 236 * p, amp: 0.55, decay: 0.03 }, { hz: 418 * p, amp: 0.45, decay: 0.022 }, { hz: 790 * p, amp: 0.25, decay: 0.013 }]), r), noiseHit(r, n, { length: 0.05, decay: 0.004, lo: 500, hi: 4200, gain: 0.9 }), r),
        () => mix(thump(r, 0.12, 190 * p, 130 * p, 0.01, 0.018, 0.6), noiseHit(r, n, { length: 0.07, decay: 0.01, lo: 500, hi: 3000, gain: 0.3 }), r), 0.25);
      // One board in this street is loose.
      if (take % 4 === 3) mix(out, creak(r, n, 0.24, 60, 110, 640 * p), r, 0.05, 0.5);
      return out;
    },
  }),
  step_stone: step({
    lufs: -26,
    render: (r, n) => boot(r, n,
      () => mix(mix(noiseHit(r, n, { length: 0.06, decay: 0.0045, lo: 1100, hi: n.range(4500, 6500), gain: 0.9 }), thump(r, 0.1, 230, 140, 0.008, 0.014, 0.6), r), block(r, n.range(950, 1250), 0.007, 0.25), r),
      () => mix(noiseHit(r, n, { length: 0.09, decay: 0.014, lo: 900, hi: 3800, gain: 0.35 }), grains(r, n, 0.09, 9, 2000, 6000, 0.002, () => 0.5), r), 0.35),
  }),
  step_grass: step({
    lufs: -28,
    render: (r, n) => boot(r, n,
      () => mix(noiseHit(r, n, { length: 0.16, decay: 0.025, attack: 0.012, lo: 150, hi: 900, gain: 0.8 }), grains(r, n, 0.2, 40, 2200, 7000, 0.005, (x) => 0.7 * Math.sin(Math.PI * Math.sqrt(x))), r),
      () => grains(r, n, 0.24, 44, 2600, 7600, 0.006, (x) => 0.6 * Math.sin(Math.PI * x)), 0.15),
  }),

  ui_hover: ui({ lufs: -40, takes: 5, poly: 2, priority: 0, render: (r, n) => mix(block(r, 1180 * n.range(0.97, 1.03), 0.007), noiseHit(r, n, { length: 0.03, decay: 0.003, lo: 2500, hi: 9000, gain: 0.2 }), r) }),
  ui_click: ui({ lufs: -30, takes: 4, render: (r, n, k) => mix(phrase(r, 0.35, k, [[0.004, 'guitar', 67, 0.5, 0.2, 'mute']]), block(r, 590, 0.013, 0.32), r) }),
  ui_open: ui({ lufs: -29, render: (r, n, k) => mix(phrase(r, 0.7, k, [[0.02, 'banjo', 67, 0.45], [0.1, 'banjo', 74, 0.55]]), crinkle(r, n, 0.22), r, 0, 0.12) }),
  ui_close: ui({ lufs: -30, render: (r, n, k) => mix(phrase(r, 0.6, k, [[0.01, 'banjo', 74, 0.45], [0.09, 'banjo', 67, 0.5, 0.2, 'mute']]), block(r, 440, 0.012, 0.16), r, 0.1) }),
  ui_error: ui({ lufs: -26, poly: 1, render: (r, n, k) => mix(phrase(r, 0.7, k, [[0, 'guitar', 43, 0.8, 0.3, 'mute'], [0.012, 'guitar', 49, 0.7, 0.3, 'mute'], [0.13, 'guitar', 43, 0.8, 0.3, 'mute'], [0.142, 'guitar', 49, 0.6, 0.3, 'mute']]), block(r, 210, 0.018, 0.25), r) }),
  notify: ui({ lufs: -24, poly: 2, wet: 0.2, duck: [-3, 0.5], render: (r, n, k) => phrase(r, 2, k, [[0, 'guitar', 74, 0.6, 1, 'harmonic'], [0.13, 'guitar', 79, 0.7, 1, 'harmonic'], [0.13, 'banjo', 67, 0.18]]) }),
  private_info: ui({
    lufs: -23, poly: 1, wet: 0.45, priority: 3, duck: [-6, 1.6],
    render: (r, n, k) => mix(phrase(r, 3, k, [[0, 'guitar', 52, 0.6, 2, 'tremolo'], [0.16, 'guitar', 67, 0.42, 2, 'tremolo'], [0.42, 'guitar', 78, 0.5, 1.5, 'harmonic'], [0.2, 'fiddle', 83, 0.12, 1.6, 'swell']]),
      noiseHit(r, n, { length: 0.9, decay: 0.25, attack: 0.3, lo: 2500, hi: 7000, gain: 0.03 }), r),
  }),
  evidence: ui({
    lufs: -22, poly: 1, wet: 0.35, priority: 3, duck: [-6, 1.4],
    render: (r, n, k) => phrase(r, 2.8, k, [[0, 'guitar', 52, 0.55], [0.12, 'guitar', 59, 0.6], [0.24, 'guitar', 66, 0.75], [0.24, 'fiddle', 76, 0.2, 1.4, 'tremolo'], [0.5, 'guitar', 79, 0.4, 1, 'harmonic'], [0, 'shaker', 0, 0.3]]),
  }),
  paper: ui({ lufs: -28, takes: 4, render: (r, n) => crinkle(r, n, n.range(0.4, 0.6)) }),
  vote: ui({
    lufs: -23, wet: 0.2, priority: 3, duck: [-3, 0.4],
    render: (r, n) => {
      const out = seconds(0.9, r);
      mix(out, crinkle(r, n, 0.24), r, 0, 0.22);
      mix(out, block(r, 260, 0.03, 0.7), r, 0.24);
      mix(out, thump(r, 0.3, 150, 95, 0.02, 0.05, 0.5), r, 0.24);
      mix(out, block(r, 330, 0.014, 0.2), r, 0.33);
      return out;
    },
  }),
  gavel: ui({
    lufs: -19, wet: 0.5, poly: 2, priority: 3, duck: [-9, 1.2],
    render: (r, n) => {
      const out = seconds(1.3, r);
      for (const [at, g] of [[0, 1], [0.27 + n.range(-0.01, 0.01), 0.82]] as const) {
        mix(out, block(r, 385 * n.range(0.985, 1.015), 0.034, g), r, at);
        mix(out, thump(r, 0.35, 170, 92, 0.016, 0.06, g), r, at);
        mix(out, noiseHit(r, n, { length: 0.05, decay: 0.003, lo: 1200, hi: 6500, gain: 0.8 * g }), r, at);
      }
      return out;
    },
  }),
  heartbeat: ui({
    lufs: -21, poly: 1, priority: 3, vary: [0.01, 0.4],
    render: (r) => {
      const out = seconds(0.75, r);
      mix(out, thump(r, 0.35, 88, 46, 0.03, 0.075), r, 0);
      mix(out, thump(r, 0.3, 104, 56, 0.024, 0.055, 0.72), r, 0.27);
      // Saturation adds harmonics so a laptop speaker can also suggest the low end.
      for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]! * 2.6);
      return new Biquad(r, 'lp', 420).run(out);
    },
  }),
  death: ui({
    lufs: -19, poly: 1, wet: 0.45, priority: 3, duck: [-14, 3],
    render: (r, n, k) => {
      const out = phrase(r, 5, k, [
        [0, 'tom', 0, 1], [0, 'piano', 33, 0.8], [0.01, 'piano', 39, 0.5], [0.02, 'piano', 45, 0.6], [0.1, 'fiddle', 74, 0.42, 1.7, 'fall'], [0.1, 'fiddle', 68, 0.34, 1.7, 'fall'],
        [0.55, 'tom', 0, 0.6], [1.9, 'bell', 50, 0.4],
      ]);
      return mix(out, thump(r, 1.2, 70, 38, 0.1, 0.35, 0.3), r);
    },
  }),
  phase_day: ui({
    lufs: -19, takes: 2, poly: 1, wet: 0.45, priority: 3, duck: [-14, 2.8],
    render: (r, n, k) => phrase(r, 5, k, [
      [0, 'guitar', 43, 0.6], [0.11, 'guitar', 50, 0.5], [0.22, 'guitar', 55, 0.55], [0.33, 'guitar', 59, 0.6], [0.44, 'guitar', 62, 0.65], [0.55, 'guitar', 67, 0.8], [0, 'bass', 31, 0.55],
      [0.66, 'harmonica', 74, 0.45, 0.35], [1.02, 'harmonica', 79, 0.55, 1.6, 'bend'], [1.02, 'harmonica', 71, 0.32, 1.6], [0.66, 'bell', 67, 0.3], [2.0, 'bell', 67, 0.2],
    ]),
  }),
  phase_night: ui({
    lufs: -20, takes: 2, poly: 1, wet: 0.6, priority: 3, duck: [-14, 3.2],
    render: (r, n, k) => phrase(r, 5.6, k, [
      [0, 'guitar', 40, 0.8, 3, 'tremolo'], [0.02, 'bass', 28, 0.6], [0.55, 'guitar', 55, 0.5, 2, 'tremolo'], [0.3, 'whistle', 83, 0.3, 0.4, 'slide'], [0.8, 'whistle', 81, 0.28, 0.35],
      [1.2, 'whistle', 79, 0.32, 0.4], [1.65, 'whistle', 76, 0.34, 1.6, 'fall'], [0, 'tom', 0, 0.5], [0, 'bell', 52, 0.22], [1.1, 'fiddle', 71, 0.12, 2, 'swell'],
    ]),
  }),
  role_reveal: ui({
    lufs: -17, takes: 2, poly: 1, wet: 0.45, priority: 3, duck: [-14, 2.4],
    render: (r, n, k) => {
      const out = seconds(4.6, r);
      mix(out, whip(r, 0.8, k + 5), r, 0, 0.42);
      // The hit lands on the crack.
      return mix(out, phrase(r, 4.4, k, [
        [0, 'tom', 0, 0.95], [0, 'bass', 33, 0.8], [0, 'guitar', 45, 0.85], [0.03, 'guitar', 52, 0.8], [0.06, 'guitar', 57, 0.8], [0.09, 'guitar', 62, 0.8], [0.12, 'guitar', 64, 0.85],
        [0.1, 'fiddle', 69, 0.3, 1.5, 'tremolo'], [0.55, 'tom', 0, 0.45], [0.9, 'harmonica', 76, 0.42, 1.5, 'bend'],
      ]), r, 0.17);
    },
  }),

  gunshot: world({
    lufs: -18.5, takes: 4, near: 7, far: 70, wet: 0.6, priority: 3, duck: [-8, 1.2],
    render: (r, n) => {
      const out = seconds(2.6, r);
      const crack = mix(noiseHit(r, n, { length: 0.4, decay: 0.022, attack: 0.0015, lo: 260, hi: 3000 }), thump(r, 0.4, 170, 70, 0.03, 0.07, 0.3), r);
      mix(out, crack, r);
      // The report rolls down the street and comes back from the hills, duller each time.
      let at = 0;
      [0.42, 0.26, 0.17, 0.1].forEach((g, i) => {
        at += n.range(0.13, 0.24);
        mix(out, new Biquad(r, 'lp', 1500 / (1 + i * 0.6)).run(crack.slice()), r, at, g);
      });
      const roll = new Biquad(r, 'bp', 300, 0.6);
      const d = new Drift(n, r * 0.12);
      for (let i = 0; i < out.length; i++) {
        const t = i / r;
        out[i]! += roll.tick(n.bi()) * 0.5 * Math.exp(-t / 0.55) * smooth(t / 0.05) * (0.4 + d.tick());
      }
      return out;
    },
  }),
  scream: world({
    lufs: -20, near: 5, far: 48, wet: 0.6, poly: 2, priority: 3, duck: [-7, 1.2],
    render: (r, n, k) => {
      const base = [430, 520, 610][k % 3]!;
      return voice(r, 91 + k, {
        points: [{ t: 0, hz: base, amp: 0 }, { t: 0.07, hz: base * 1.5, amp: 0.9 }, { t: 0.35, hz: base * 1.75, amp: 1 }, { t: 0.8, hz: base * 1.6, amp: 0.75 }, { t: 1.25, hz: base * 1.05, amp: 0 }],
        formants: [{ hz: 880, q: 3, gain: 1 }, { hz: 1500, q: 4, gain: 0.7 }, { hz: 2900, q: 4, gain: 0.35 }], breath: 0.22, rough: 0.35, shake: [45, 6.5], buzz: 0.7,
      });
    },
  }),
  door_open: world({
    lufs: -26, takes: 5, far: 20,
    render: (r, n) => {
      const out = seconds(0.95, r);
      mix(out, latch(r, n, 0.7), r, 0);
      mix(out, latch(r, n, 0.4), r, n.range(0.05, 0.08));
      mix(out, creak(r, n, n.range(0.45, 0.7), n.range(34, 50), n.range(80, 130), n.range(480, 720)), r, 0.12, 1.4);
      mix(out, thump(r, 0.25, 110, 70, 0.02, 0.05, 0.25), r, 0.06);
      return out;
    },
  }),
  door_close: world({
    lufs: -24, takes: 5, far: 22,
    render: (r, n) => {
      const out = seconds(0.9, r);
      const at = n.range(0.16, 0.24);
      mix(out, creak(r, n, at + 0.04, 70, 45, n.range(480, 700)), r, 0, 0.8);
      mix(out, thump(r, 0.4, 160, 84, 0.018, 0.06, 0.65), r, at);
      mix(out, block(r, n.range(210, 260), 0.032, 0.6), r, at);
      mix(out, noiseHit(r, n, { length: 0.1, decay: 0.012, lo: 250, hi: 2800, gain: 1.2 }), r, at);
      mix(out, latch(r, n, 0.45), r, at + 0.035);
      return out;
    },
  }),
  window: world({
    lufs: -26, takes: 4, far: 18,
    render: (r, n) => {
      const out = seconds(0.95, r);
      const scrape = noiseHit(r, n, { length: 0.5, decay: 0.4, attack: 0.08, lo: 350, hi: 2200, gain: 0.35 });
      const d = new Drift(n, r * 0.025);
      for (let i = 0; i < scrape.length; i++) scrape[i]! *= d.tick() * (1 - i / scrape.length);
      mix(out, scrape, r, 0, 1.3);
      mix(out, creak(r, n, 0.4, 50, 70, 900), r, 0.03, 0.4);
      mix(out, block(r, 300, 0.022, 0.5), r, 0.48);
      // Loose panes.
      for (let i = 0; i < 4; i++) mix(out, partials(seconds(0.15, r), r, [{ hz: n.range(2600, 3400), amp: 0.09, decay: 0.02 }, { hz: n.range(5200, 6400), amp: 0.05, decay: 0.012 }]), r, 0.48 + i * n.range(0.018, 0.03));
      return out;
    },
  }),
  bell: world({
    lufs: -19, takes: 2, poly: 1, near: 14, far: 120, wet: 0.5, priority: 3, vary: [0, 0], duck: [-8, 3],
    render: (r, n, k) => {
      const out = seconds(8.5, r);
      [0, 1.55, 3.1].forEach((at, i) => mix(out, churchBell(r, 57, i === 1 ? 0.75 : 0.6, 40 + k * 3 + i, 5.4), r, at + n.range(-0.02, 0.02), 1 - 0.12 * i));
      return out;
    },
  }),
  glass: world({
    lufs: -22, takes: 4, near: 4, far: 34, duck: [-4, 0.5],
    render: (r, n) => {
      const out = seconds(1.3, r);
      mix(out, noiseHit(r, n, { length: 0.12, decay: 0.012, lo: 1800, hi: 9500, gain: 0.8 }), r);
      for (let i = 0; i < 34; i++) {
        const at = 0.004 + n.uni() ** 2 * 0.75;
        const f = n.range(2300, 8200);
        const d = n.range(0.012, 0.07);
        mix(out, partials(seconds(d * 7, r), r, [{ hz: f, amp: 0.2, decay: d }, { hz: f * 1.53, amp: 0.12, decay: d * 0.6 }]), r, at, (1 - at) * n.range(0.2, 0.7));
      }
      return out;
    },
  }),
  train: world({
    lufs: -20, takes: 2, poly: 1, near: 12, far: 110, wet: 0.5, priority: 3, duck: [-6, 4], vary: [0.01, 0.5],
    render: (r, n) => {
      const out = seconds(7.5, r);
      const breath = new Biquad(r, 'bp', 1300, 0.8);
      // Steam whistle: a chord of pipes that rises as the pressure builds and sags when the cord is released.
      const pipes = [311, 370, 440, 554].map((hz) => ({ hz, ph: n.uni(), g: n.range(0.7, 1) }));
      for (const [from, len] of [[0.2, 1.1], [1.7, 2.3]] as const) {
        const a = Math.round(from * r);
        const total = Math.round((len + 0.35) * r);
        for (let i = 0; i < total; i++) {
          const t = i / r;
          const e = smooth(t / 0.14) * (1 - smooth((t - len) / 0.35));
          const bend = 2 ** ((-1.6 * Math.exp(-t / 0.07) - 2.2 * smooth((t - len + 0.1) / 0.45)) / 12);
          let s = breath.tick(n.bi()) * 0.5;
          for (const p of pipes) {
            p.ph += (p.hz * bend) / r;
            s += (Math.sin(TAU * p.ph) + 0.35 * Math.sin(2 * TAU * p.ph) + 0.12 * Math.sin(3 * TAU * p.ph)) * p.g * 0.3;
          }
          out[a + i]! += s * e;
        }
      }
      // Chuffing underneath, slowing down.
      let t = 0.1;
      for (let i = 0; t < 7; i++) {
        mix(out, noiseHit(r, n, { length: 0.3, decay: 0.07, attack: 0.02, lo: 90, hi: i % 4 === 0 ? 1100 : 750, gain: i % 4 === 0 ? 1 : 0.65 }), r, t, 0.75 * (1 - t / 9));
        t += 0.2 + 0.02 * i * 0.6;
      }
      return out;
    },
  }),
  struggle: world({
    lufs: -25, takes: 4, near: 3, far: 20,
    render: (r, n) => {
      const out = seconds(1.5, r);
      let at = 0;
      for (let i = 0; i < 5; i++) {
        mix(out, noiseHit(r, n, { length: 0.3, decay: 0.07, attack: 0.03, lo: 350, hi: n.range(1500, 3000), gain: n.range(0.3, 0.6) }), r, at);
        if (n.uni() < 0.7) mix(out, thump(r, 0.25, n.range(150, 200), 85, 0.02, 0.045, n.range(0.25, 0.5)), r, at + n.range(0.02, 0.1));
        at += n.range(0.14, 0.29);
      }
      return out;
    },
  }),
  piano: world({
    lufs: -23, takes: 4, poly: 1, near: 4, far: 32, wet: 0.3, vary: [0, 0.8],
    render: (r, n, k) => {
      const licks: readonly (readonly number[])[] = [[72, 75, 76, 79, 81, 79, 76, 72], [79, 76, 77, 78, 79, 84, 81, 79], [67, 69, 72, 76, 74, 72, 69, 67], [84, 82, 79, 76, 75, 76, 72, 72]];
      const eighth = n.range(0.125, 0.15);
      const notes: Tuple[] = [];
      let at = 0;
      licks[k % licks.length]!.forEach((m, i, all) => {
        notes.push([at + n.range(0, 0.012), 'piano', m, n.range(0.45, 0.7)]);
        if (i % 4 === 0) notes.push([at, 'piano', i ? 43 : 48, 0.5]);
        if (i === all.length - 1) for (const c of [48, 60, 64]) notes.push([at + n.range(0, 0.02), 'piano', c, 0.5]);
        at += i % 2 ? eighth * 0.85 : eighth * 1.15;
      });
      return phrase(r, 3.4, k, notes);
    },
  }),
  emote: world({
    lufs: -27, takes: 6, near: 2.5, far: 16, poly: 4, priority: 1,
    // Whistled from the porch: hey, over here.
    render: (r, n, k) => {
      const root = [81, 79, 83][k % 3]!;
      const shapes: Tuple[][] = [
        [[0, 'whistle', root, 0.5, 0.1, 'slide'], [0.17, 'whistle', root + 5, 0.6, 0.24, 'slide']], [[0, 'whistle', root + 5, 0.5, 0.2, 'fall'], [0.28, 'whistle', root, 0.5, 0.22, 'fall']],
        [[0, 'whistle', root + 3, 0.6, 0.32, 'fall']],
      ];
      return phrase(r, 0.9, k, shapes[k % shapes.length]!);
    },
  }),
  smoke: world({
    lufs: -23, near: 4, far: 28,
    render: (r, n) => {
      const out = seconds(1.8, r);
      mix(out, thump(r, 0.6, 130, 42, 0.05, 0.13, 0.9), r);
      const lp = new Biquad(r, 'lp', 3000, 0.8);
      for (let i = 0; i < out.length; i++) {
        const t = i / r;
        if ((i & 63) === 0) lp.set('lp', 350 + 3200 * Math.exp(-t / 0.22), 0.8);
        out[i]! += lp.tick(n.bi()) * smooth(t / 0.03) * (Math.exp(-t / 0.18) + 0.22 * Math.exp(-t / 0.6)) * 0.8;
      }
      return out;
    },
  }),
  coins: world({
    lufs: -27, takes: 5, near: 2.5, far: 15,
    render: (r, n) => {
      const out = seconds(0.9, r);
      const count = 5 + Math.floor(n.uni() * 4);
      let at = 0;
      for (let i = 0; i < count; i++) {
        const f = n.range(2500, 3500);
        mix(out, partials(seconds(0.3, r), r, [[1, 1, 0.05], [1.62, 0.8, 0.04], [2.41, 0.5, 0.028], [2.98, 0.3, 0.02]].map(([m, a, d]) => ({ hz: f * m!, amp: a! * 0.25, decay: d! }))), r, at, n.range(0.4, 1));
        mix(out, noiseHit(r, n, { length: 0.02, decay: 0.002, lo: 3000, hi: 10000, gain: 0.3 }), r, at);
        at += n.range(0.03, 0.11);
      }
      return out;
    },
  }),
  thunder: world({
    lufs: -18, takes: 3, poly: 2, near: 30, far: 200, wet: 0.3, priority: 3, duck: [-5, 2.5],
    render: (r, n) => {
      const out = seconds(6, r);
      const lp = new Biquad(r, 'lp', 900, 0.6);
      const roll = new Drift(n, r * 0.17);
      const swell = new Drift(n, r * 0.6);
      for (let i = 0; i < out.length; i++) {
        const t = i / r;
        if ((i & 63) === 0) lp.set('lp', 90 + 1500 * Math.exp(-t / 0.45), 0.6);
        out[i] = lp.tick(n.bi()) * smooth(t / 0.04) * Math.exp(-t / 1.7) * (0.25 + 1.1 * roll.tick() ** 1.5) * (0.5 + swell.tick()) * (1 + 2.2 * smooth(t / 0.7));
      }
      return mix(out, grains(r, n, 0.5, 26, 500, 3000, 0.012, (x) => 1 - x), r, 0.01, 0.25);
    },
  }),
  // Jaws of iron: the trigger, the snap, and the spring left singing.
  trap: world({
    lufs: -20, takes: 3, near: 4, far: 30, priority: 3, duck: [-4, 0.6],
    render: (r, n) => {
      const out = seconds(1.1, r);
      mix(out, latch(r, n, 0.6), r, 0);
      const at = n.range(0.05, 0.07);
      mix(out, noiseHit(r, n, { length: 0.12, decay: 0.01, lo: 900, hi: 8000, gain: 1.4 }), r, at);
      mix(out, thump(r, 0.3, 210, 95, 0.015, 0.05, 0.8), r, at);
      mix(out, partials(seconds(0.9, r), r, [410, 677, 1130, 1720, 2630].map((hz, i) => ({ hz: hz * n.range(0.98, 1.02), amp: 0.24 / (1 + i * 0.35), decay: 0.22 / (1 + i * 0.4) }))), r, at);
      return out;
    },
  }),
  splash: world({
    lufs: -23, takes: 4, near: 3, far: 26,
    render: (r, n) => {
      const out = seconds(1.2, r);
      mix(out, noiseHit(r, n, { length: 0.5, decay: 0.11, attack: 0.012, lo: 300, hi: 4200, gain: 1 }), r, 0);
      mix(out, thump(r, 0.2, 170, 80, 0.02, 0.05, 0.35), r, 0);
      // Drops: short sines that rise as each bubble closes.
      for (let i = 0; i < 16; i++) {
        const drop = seconds(0.05, r);
        const f = n.range(500, 1700);
        let ph = 0;
        for (let k = 0; k < drop.length; k++) {
          const x = k / drop.length;
          ph += (f * (1 + 0.8 * x)) / r;
          drop[k] = Math.sin(TAU * ph) * Math.sin(Math.PI * x) * (1 - x);
        }
        mix(out, drop, r, 0.05 + n.uni() ** 1.6 * 0.9, n.range(0.06, 0.22));
      }
      return out;
    },
  }),
  explosion: world({
    lufs: -15, takes: 2, poly: 1, near: 40, far: 260, wet: 0.5, priority: 3, duck: [-12, 4],
    render: (r, n) => {
      const out = seconds(5, r);
      mix(out, thump(r, 1.6, 120, 28, 0.06, 0.45, 1.6), r, 0.01);
      const lp = new Biquad(r, 'lp', 5000, 0.7);
      const roll = new Drift(n, r * 0.12);
      for (let i = 0; i < out.length; i++) {
        const t = i / r;
        if ((i & 63) === 0) lp.set('lp', 110 + 5200 * Math.exp(-t / 0.18), 0.7);
        out[i]! += lp.tick(n.bi()) * smooth(t / 0.004) * (Math.exp(-t / 0.22) + 0.5 * Math.exp(-t / 1.1) * (0.4 + roll.tick()));
      }
      // Planks coming back down.
      for (let i = 0; i < 14; i++) mix(out, block(r, n.range(160, 420), n.range(0.02, 0.05), n.range(0.1, 0.35)), r, 0.7 + n.uni() * 2.4);
      return out;
    },
  }),
  // The fire bell: somebody hammering on an iron triangle.
  alarm: ui({
    lufs: -19, takes: 2, poly: 1, priority: 3, wet: 0.35, duck: [-7, 2],
    render: (r, n) => {
      const out = seconds(2.6, r);
      for (let i = 0; i < 11; i++) {
        const at = i * 0.135 + n.range(0, 0.012);
        const g = i % 2 ? 0.75 : 1;
        mix(out, partials(seconds(1, r), r, [[1180, 0.5, 0.2], [2710, 0.32, 0.14], [4390, 0.2, 0.08], [6120, 0.1, 0.05]].map(([hz, amp, decay]) => ({ hz: hz! * (i % 2 ? 1.02 : 1), amp: amp! * g, decay: decay! }))), r, at);
        mix(out, noiseHit(r, n, { length: 0.02, decay: 0.002, lo: 2500, hi: 9000, gain: 0.35 * g }), r, at);
      }
      return out;
    },
  }),
  // Your own bullet found somebody: two dry ticks, over everything else.
  hit_marker: ui({
    lufs: -20, takes: 2, poly: 2, priority: 3,
    render: (r, n) => {
      const out = seconds(0.22, r);
      for (const [at, k] of [[0, 1], [0.055, 1.24]] as const) {
        mix(out, partials(seconds(0.14, r), r, [{ hz: 1850 * k, amp: 0.6, decay: 0.03 }, { hz: 3100 * k, amp: 0.3, decay: 0.018 }]), r, at);
        mix(out, noiseHit(r, n, { length: 0.012, decay: 0.002, lo: 1800, hi: 8000, gain: 0.5 }), r, at);
      }
      return out;
    },
  }),
  task_done: ui({
    lufs: -24, takes: 2,
    render: (r, n, k) => phrase(r, 1.1, k, [[0, 'banjo', 67, 0.6], [0.09, 'banjo', 71, 0.6], [0.18, 'banjo', 74, 0.65], [0.29 + n.range(0, 0.01), 'banjo', 79, 0.8]]),
  }),
};
export const SFX_IDS = Object.keys(SFX) as SfxId[];

export function renderSfx(id: SfxId, take: number, rate: number): Float32Array {
  const def = SFX[id];
  let buf = def.render(rate, new Noise(hashString(`${id}#${take}`)), take);
  // A touch of tape-speed difference between takes on top of what each recipe already varies.
  if (def.vary[0] > 0.02) buf = repitch(buf, 1 + ((take % 5) - 2) * 0.012);
  buf = trimTail(removeDc(buf, rate, 25), rate, -58);
  fadeEdges(buf, rate, 0.3, 30);
  return level(buf, rate, def.lufs, 0.95);
}
