import { Biquad, Drift, Noise, TAU, fadeEdges, hashString, removeDc, scale, seamless, seconds, trimTail, dbToGain } from './core';
import { loudness } from './analysis';
import { level } from './instruments';
import { creak } from './sfx';
import { noiseHit, partials } from './struck';
import { murmur, voice } from './voices';

/** Beds are seamless stereo loops; the engine moves their level and tone so the loop itself is never noticed. */
export const BEDS = ['wind', 'sand', 'rain', 'roof', 'crickets', 'heat', 'murmur', 'room'] as const;
export type BedId = (typeof BEDS)[number];
/** Length in seconds. All different, so the combination of beds takes hours to line up again. */
const BED_SECONDS: Record<BedId, number> = { wind: 17, sand: 13, rain: 11, roof: 9.5, crickets: 14.5, heat: 12, murmur: 15.5, room: 10 };
const BED_LUFS = -24;

export function renderBed(id: BedId, rate: number): Float32Array[] {
  const fade = 1.5;
  const len = BED_SECONDS[id] + fade;
  const seed = hashString(id);
  const pair = (f: (n: Noise, out: Float32Array) => void): Float32Array[] =>
    [1, 2].map((k) => {
      const out = seconds(len, rate);
      f(new Noise(seed + k), out);
      return out;
    });
  let ch: Float32Array[];
  switch (id) {
    case 'wind':
      ch = pair((n, out) => {
        const body = new Biquad(rate, 'bp', 300, 0.7);
        const whistle = new Biquad(rate, 'bp', 900, 14);
        const gust = new Drift(n, rate * 2.6);
        const tone = new Drift(n, rate * 1.7);
        for (let i = 0; i < out.length; i++) {
          const g = gust.tick();
          const t = tone.tick();
          if ((i & 63) === 0) {
            body.set('bp', 180 + 420 * g, 0.7);
            whistle.set('bp', 620 + 520 * t * g, 14);
          }
          const x = n.bi();
          out[i] = body.tick(x) * (0.35 + g) + whistle.tick(x) * 0.5 * g * g;
        }
        new Biquad(rate, 'lp', 1600, 0.6).run(out);
      });
      break;
    case 'sand':
      ch = pair((n, out) => {
        const roar = new Biquad(rate, 'bp', 420, 0.6);
        const hiss = new Biquad(rate, 'bp', 4800, 0.7);
        const gust = new Drift(n, rate * 1.1);
        const flick = new Drift(n, rate * 0.05);
        for (let i = 0; i < out.length; i++) {
          const g = gust.tick();
          if ((i & 63) === 0) roar.set('bp', 260 + 620 * g, 0.6);
          const x = n.bi();
          out[i] = roar.tick(x) * (0.5 + g) + hiss.tick(x) * (0.06 + 0.24 * g * flick.tick());
        }
      });
      break;
    case 'rain':
      ch = pair((n, out) => {
        const hp = new Biquad(rate, 'hp', 900, 0.7);
        const lp = new Biquad(rate, 'lp', 7500, 0.6);
        const d = new Drift(n, rate * 1.5);
        for (let i = 0; i < out.length; i++) out[i] = lp.tick(hp.tick(n.bi())) * (0.16 + 0.06 * d.tick());
        drops(out, rate, n, 55, 1200, 5200, 0.35);
      });
      break;
    case 'roof':
      ch = pair((n, out) => {
        const lp = new Biquad(rate, 'lp', 700, 0.7);
        for (let i = 0; i < out.length; i++) out[i] = lp.tick(n.bi()) * 0.16;
        drops(out, rate, n, 70, 240, 900, 0.5);
      });
      break;
    case 'crickets': {
      const l = seconds(len, rate);
      const r = seconds(len, rate);
      const n = new Noise(seed);
      for (let c = 0; c < 7; c++) {
        const hz = n.range(3900, 4900);
        const pan = n.uni();
        const far = n.range(0.12, 1) ** 1.5;
        const period = n.range(0.42, 0.85);
        const pulses = 2 + Math.floor(n.uni() * 3);
        let sing = n.uni() < 0.6;
        let until = n.range(2, 6);
        for (let t = n.uni() * period; t < len - 0.2; t += period * n.range(0.97, 1.03)) {
          if (t > until) {
            sing = !sing;
            until = t + (sing ? n.range(3, 8) : n.range(1, 3.5));
          }
          if (!sing) continue;
          for (let p = 0; p < pulses; p++) {
            const a = Math.round((t + p * 0.034) * rate);
            const m = Math.round(0.02 * rate);
            for (let i = 0; i < m && a + i < l.length; i++) {
              const s = Math.sin((TAU * hz * i) / rate) * Math.sin((Math.PI * i) / m) ** 2 * far * (0.6 + 0.2 * p);
              l[a + i]! += s * Math.cos((pan * Math.PI) / 2);
              r[a + i]! += s * Math.sin((pan * Math.PI) / 2);
            }
          }
        }
      }
      ch = [l, r];
      break;
    }
    case 'heat':
      // Cicadas in the scrub: a dry shimmer that comes and goes with the heat.
      ch = pair((n, out) => {
        const bp = new Biquad(rate, 'bp', n.range(5200, 5900), 7);
        const swell = new Drift(n, rate * 2.2);
        const hz = n.range(88, 96);
        const air = new Biquad(rate, 'lp', 260, 0.7);
        for (let i = 0; i < out.length; i++) {
          const x = n.bi();
          out[i] = bp.tick(x) * (0.4 + 0.6 * Math.sin((TAU * hz * i) / rate) ** 2) * swell.tick() ** 2 * 0.5 + air.tick(x) * 0.12;
        }
      });
      break;
    case 'murmur': {
      ch = murmur(rate, len, seed, 13);
      const n = new Noise(seed + 9);
      // Glasses on the counter, a chair dragged now and then.
      for (let i = 0; i < 11; i++) {
        const f = n.range(1900, 3300);
        const clink = partials(seconds(0.4, rate), rate, [{ hz: f, amp: 0.07, decay: 0.06 }, { hz: f * 2.32, amp: 0.05, decay: 0.035 }, { hz: f * 3.9, amp: 0.02, decay: 0.02 }]);
        const at = Math.floor(n.range(0.2, len - 0.6) * rate);
        const pan = n.uni();
        for (let k = 0; k < clink.length; k++) {
          ch[0]![at + k]! += clink[k]! * (1 - pan);
          ch[1]![at + k]! += clink[k]! * pan;
        }
      }
      break;
    }
    case 'room':
      ch = pair((n, out) => {
        const lp = new Biquad(rate, 'lp', 210, 0.6);
        const d = new Drift(n, rate * 1.3);
        for (let i = 0; i < out.length; i++) out[i] = lp.tick(n.bi()) * (0.6 + 0.5 * d.tick());
      });
      break;
  }
  ch = ch.map((c) => seamless(removeDc(c, rate, 30), rate, fade));
  // Both channels share one gain, so the stereo image is not skewed.
  const g = dbToGain(BED_LUFS - loudness(ch, rate).integrated);
  return ch.map((c) => scale(c, g));
}

function drops(out: Float32Array, rate: number, n: Noise, perSecond: number, lo: number, hi: number, gain: number): void {
  const total = Math.round((out.length / rate) * perSecond);
  for (let i = 0; i < total; i++) {
    const at = Math.floor(n.uni() * out.length);
    const f = n.range(lo, hi);
    const g = gain * n.uni() ** 3;
    const m = Math.min(out.length - at, Math.round(0.02 * rate));
    for (let k = 0; k < m; k++) out[at + k]! += Math.sin((TAU * f * k) / rate) * g * Math.exp(-k / (0.004 * rate)) * Math.min(1, k / 12);
  }
}

/** Things that live around the town. Placed at random directions and distances by the engine. */
export const CREATURES = ['coyote', 'owl', 'hawk', 'crow', 'horse', 'dog', 'rooster', 'creak', 'sign', 'fly', 'chair'] as const;
export type CreatureId = (typeof CREATURES)[number];
export const CREATURE_TAKES = 4;

export function renderCreature(id: CreatureId, take: number, rate: number): Float32Array {
  const seed = hashString(`${id}#${take}`);
  const n = new Noise(seed);
  let buf: Float32Array;
  switch (id) {
    case 'coyote': {
      const f = n.range(380, 470);
      const hold = n.range(1.1, 1.9);
      const pts = [{ t: 0, hz: f, amp: 0 }, { t: 0.25, hz: f * 1.35, amp: 0.7 }, { t: 0.6, hz: f * 2, amp: 1 }, { t: 0.6 + hold, hz: f * 1.88, amp: 0.85 }, { t: 1.2 + hold, hz: f * 1.2, amp: 0 }];
      if (take % 2 === 1) {
        // A few yips before the howl: the pack answering.
        const yips = [0, 0.24, 0.45].flatMap((t) => [{ t, hz: f * 1.5, amp: 0 }, { t: t + 0.05, hz: f * 2.4, amp: 0.6 }, { t: t + 0.16, hz: f * 1.7, amp: 0 }]);
        pts.forEach((p) => (p.t += 0.72));
        pts.unshift(...yips);
      }
      buf = voice(rate, seed, { points: pts, formants: [{ hz: 780, q: 1.4, gain: 1 }, { hz: 1650, q: 2.5, gain: 0.4 }], breath: 0.05, rough: 0.05, shake: [22, 5.5], buzz: 0.1 });
      break;
    }
    case 'owl': {
      const f = n.range(300, 345);
      const beats = take % 2 ? [[0, 0.32], [0.55, 0.16], [0.78, 0.42]] : [[0, 0.22], [0.4, 0.14], [0.6, 0.14], [0.95, 0.4]];
      buf = voice(rate, seed, {
        points: beats.flatMap(([t, d]) => [{ t: t!, hz: f * 0.96, amp: 0 }, { t: t! + 0.05, hz: f * 1.04, amp: 1 }, { t: t! + d! * 0.7, hz: f, amp: 0.8 }, { t: t! + d!, hz: f * 0.94, amp: 0 }]),
        formants: [{ hz: 340, q: 1.5, gain: 1 }], breath: 0.12, buzz: 0.04,
      });
      break;
    }
    case 'hawk': {
      const f = n.range(2700, 3200);
      buf = voice(rate, seed, {
        points: [{ t: 0, hz: f * 0.85, amp: 0 }, { t: 0.06, hz: f * 1.12, amp: 1 }, { t: 0.4, hz: f, amp: 0.8 }, { t: 1.15, hz: f * 0.74, amp: 0 }],
        formants: [{ hz: 3000, q: 1.2, gain: 1 }, { hz: 5400, q: 2, gain: 0.4 }], breath: 0.5, rough: 0.35, shake: [30, 31], buzz: 0.35,
      });
      break;
    }
    case 'crow': {
      const f = n.range(430, 520);
      const caws = 2 + (take % 3);
      buf = voice(rate, seed, {
        points: Array.from({ length: caws }, (_, i) => i * n.range(0.42, 0.5)).flatMap((t) => [{ t, hz: f, amp: 0 }, { t: t + 0.03, hz: f * 1.15, amp: 1 }, { t: t + 0.16, hz: f, amp: 0.85 }, { t: t + 0.27, hz: f * 0.8, amp: 0 }]),
        formants: [{ hz: 1250, q: 2.5, gain: 1 }, { hz: 2300, q: 3, gain: 0.7 }], breath: 0.45, rough: 0.8, buzz: 0.9,
      });
      break;
    }
    case 'horse':
      if (take % 2) {
        const snort = noiseHit(rate, n, { length: 0.9, decay: 0.28, attack: 0.03, lo: 180, hi: 1900 });
        for (let i = 0; i < snort.length; i++) snort[i]! *= 0.3 + 0.7 * Math.abs(Math.sin((Math.PI * 24 * i) / rate));
        buf = snort;
      } else {
        const f = n.range(900, 1050);
        buf = voice(rate, seed, {
          points: [{ t: 0, hz: f * 0.7, amp: 0 }, { t: 0.12, hz: f * 1.2, amp: 0.9 }, { t: 0.5, hz: f, amp: 1 }, { t: 1.1, hz: f * 0.6, amp: 0.6 }, { t: 1.55, hz: f * 0.36, amp: 0 }],
          formants: [{ hz: 900, q: 1.5, gain: 1 }, { hz: 2100, q: 2, gain: 0.6 }], breath: 0.3, rough: 0.3, shake: [170, 11.5], buzz: 0.5,
        });
      }
      break;
    case 'dog':
      buf = voice(rate, seed, {
        points: [0, 0.36, ...(take % 2 ? [0.95] : [])].flatMap((t) => [{ t, hz: 240, amp: 0 }, { t: t + 0.02, hz: 420, amp: 1 }, { t: t + 0.09, hz: 330, amp: 0.6 }, { t: t + 0.17, hz: 210, amp: 0 }]),
        formants: [{ hz: 620, q: 2, gain: 1 }, { hz: 1350, q: 2.5, gain: 0.7 }], breath: 0.4, rough: 0.5, buzz: 0.7,
      });
      break;
    case 'rooster': {
      const f = n.range(520, 600);
      const p = (t: number, k: number, amp: number) => ({ t, hz: f * k, amp });
      buf = voice(rate, seed, {
        points: [p(0, 1, 0), p(0.04, 1.15, 0.8), p(0.16, 1, 0), p(0.24, 1.1, 0), p(0.28, 1.35, 0.8), p(0.4, 1.2, 0), p(0.47, 1.3, 0), p(0.55, 1.75, 1), p(0.95, 1.85, 0.95), p(1.5, 1.35, 0.6), p(1.85, 0.95, 0)],
        formants: [{ hz: 1150, q: 2, gain: 1 }, { hz: 2500, q: 2.5, gain: 0.6 }], breath: 0.18, rough: 0.25, shake: [18, 9], buzz: 0.75,
      });
      break;
    }
    case 'creak': buf = creak(rate, n, n.range(0.5, 1), n.range(18, 30), n.range(40, 70), n.range(300, 460)); break;
    // The sign of the general store on its rusty hooks.
    case 'sign': {
      buf = seconds(2.2, rate);
      const tone = n.range(1050, 1300);
      for (const [at, k] of [[0, 1], [0.95, 0.86]] as const) {
        const c = creak(rate, n, 0.7, 70, 130, tone * k);
        for (let i = 0; i < c.length; i++) buf[Math.round(at * rate) + i]! += c[i]!;
      }
      break;
    }
    case 'fly': {
      buf = seconds(n.range(1.6, 2.6), rate);
      const d = new Drift(n, rate * 0.18);
      let ph = 0;
      for (let i = 0; i < buf.length; i++) {
        const g = d.tick();
        ph += (165 + 55 * g) / rate;
        ph -= Math.floor(ph);
        buf[i] = Math.tanh(4 * Math.sin(TAU * ph) + 1.2) * Math.sin((Math.PI * i) / buf.length) ** 2 * (0.4 + 0.6 * g);
      }
      new Biquad(rate, 'hp', 300).run(buf);
      break;
    }
    case 'chair': buf = noiseHit(rate, n, { length: 0.45, decay: 0.16, attack: 0.05, lo: 160, hi: 900 }); break;
  }
  buf = trimTail(removeDc(buf, rate, 40), rate, -55);
  fadeEdges(buf, rate, 3, 40);
  return level(buf, rate, -24, 0.9);
}
