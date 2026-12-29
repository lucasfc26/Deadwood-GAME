import type { PhaseInfo } from '@deadwood/protocol';

/** Everything the composite and the lights need to paint a moment of the day. */
export interface Grade {
  /** Multiplies the scene; above 1 brightens. */
  ambient: [number, number, number];
  /** Split toning: added to dark and bright areas. */
  shadows: [number, number, number];
  highlights: [number, number, number];
  saturation: number;
  contrast: number;
  vignette: number;
  /** Strength of drifting cloud shadows. */
  clouds: number;
  /** 0 = lamps off, 1 = full night. */
  night: number;
  /** Colour of dust in the air and of the horizon beyond the town. */
  haze: [number, number, number];
  hazeAmount: number;
  /** Brightness of what the viewer cannot see. */
  unseen: number;
  /** Cast shadows: sideways reach (per pixel of height), flattening and opacity. The baked light comes from the left. */
  sunSlant: number;
  sunLength: number;
  sunAlpha: number;
}

const DAWN: Grade = {
  ambient: [0.95, 0.76, 0.78], shadows: [0.05, 0.005, 0.07], highlights: [0.09, 0.03, 0.0], saturation: 1.06, contrast: 1.04,
  vignette: 0.32, clouds: 0.12, night: 0.42, haze: [0.95, 0.68, 0.58], hazeAmount: 0.13, unseen: 0.66,
  sunSlant: 1.25, sunLength: 0.3, sunAlpha: 0.2,
};
const MORNING: Grade = {
  ambient: [1.0, 0.95, 0.9], shadows: [0.02, 0.005, 0.03], highlights: [0.05, 0.03, 0.0], saturation: 1.1, contrast: 1.05,
  vignette: 0.22, clouds: 0.26, night: 0, haze: [0.98, 0.84, 0.66], hazeAmount: 0.05, unseen: 0.72,
  sunSlant: 0.95, sunLength: 0.32, sunAlpha: 0.28,
};
const NOON: Grade = {
  ambient: [1.0, 0.985, 0.95], shadows: [0.01, 0.005, 0.02], highlights: [0.03, 0.02, 0.0], saturation: 1.1, contrast: 1.05,
  vignette: 0.18, clouds: 0.3, night: 0, haze: [0.98, 0.88, 0.72], hazeAmount: 0.03, unseen: 0.74,
  sunSlant: 0.8, sunLength: 0.3, sunAlpha: 0.32,
};
const GOLDEN: Grade = {
  ambient: [1.05, 0.87, 0.72], shadows: [0.04, 0.0, 0.05], highlights: [0.1, 0.045, -0.01], saturation: 1.14, contrast: 1.07,
  vignette: 0.3, clouds: 0.2, night: 0.12, haze: [1.0, 0.72, 0.42], hazeAmount: 0.09, unseen: 0.68,
  sunSlant: 1.35, sunLength: 0.32, sunAlpha: 0.26,
};
const DUSK: Grade = {
  ambient: [0.8, 0.55, 0.62], shadows: [0.05, 0.0, 0.1], highlights: [0.1, 0.02, 0.02], saturation: 1.08, contrast: 1.06,
  vignette: 0.4, clouds: 0.06, night: 0.65, haze: [0.72, 0.4, 0.5], hazeAmount: 0.12, unseen: 0.56,
  sunSlant: 1.5, sunLength: 0.3, sunAlpha: 0.14,
};
const NIGHT: Grade = {
  ambient: [0.21, 0.25, 0.5], shadows: [0.012, 0.012, 0.05], highlights: [0.02, 0.01, 0.0], saturation: 0.98, contrast: 1.04,
  vignette: 0.52, clouds: 0.0, night: 1, haze: [0.16, 0.17, 0.36], hazeAmount: 0.06, unseen: 0.5,
  sunSlant: 0.7, sunLength: 0.28, sunAlpha: 0.12,
};
const TRIAL: Grade = {
  ambient: [0.98, 0.83, 0.7], shadows: [0.03, 0.0, 0.05], highlights: [0.09, 0.04, -0.01], saturation: 1.08, contrast: 1.1,
  vignette: 0.62, clouds: 0.1, night: 0.2, haze: [0.95, 0.66, 0.42], hazeAmount: 0.08, unseen: 0.7,
  sunSlant: 1.2, sunLength: 0.32, sunAlpha: 0.26,
};
const VERDICT: Grade = {
  ambient: [0.92, 0.64, 0.56], shadows: [0.06, 0.0, 0.06], highlights: [0.1, 0.03, 0.0], saturation: 1.04, contrast: 1.12,
  vignette: 0.74, clouds: 0.05, night: 0.4, haze: [0.8, 0.42, 0.34], hazeAmount: 0.12, unseen: 0.6,
  sunSlant: 1.4, sunLength: 0.3, sunAlpha: 0.2,
};

type Key = readonly [at: number, grade: Grade];
// Night runs into day and day into night: each track starts with the light the other one ends with.
const DAY_TRACK: readonly Key[] = [[0, DAWN], [0.12, MORNING], [0.35, NOON], [0.65, NOON], [0.88, GOLDEN], [1, DUSK]];
const NIGHT_TRACK: readonly Key[] = [[0, DUSK], [0.09, NIGHT], [0.93, NIGHT], [1, DAWN]];
const PREP_TRACK: readonly Key[] = [[0, DAWN], [1, DAWN]];
const END_TRACK: readonly Key[] = [[0, GOLDEN], [1, GOLDEN]];
const TRIAL_TRACK: readonly Key[] = [[0, TRIAL], [1, TRIAL]];
const VERDICT_TRACK: readonly Key[] = [[0, VERDICT], [1, VERDICT]];

const TRACKS: Record<PhaseInfo['phase'], readonly Key[]> = {
  LOBBY: PREP_TRACK, PREPARATION: PREP_TRACK, DAY: DAY_TRACK, NIGHT: NIGHT_TRACK,
  DISCUSSION: TRIAL_TRACK, VOTING: TRIAL_TRACK, RESOLUTION: VERDICT_TRACK, FINISHED: END_TRACK,
};

const TRIPLES = ['ambient', 'shadows', 'highlights', 'haze'] as const;
const SCALARS = [
  'saturation', 'contrast', 'vignette', 'clouds', 'night', 'hazeAmount', 'unseen', 'sunSlant', 'sunLength', 'sunAlpha',
] as const;

export const cloneGrade = (g: Grade): Grade => ({
  ...g, ambient: [...g.ambient], shadows: [...g.shadows], highlights: [...g.highlights], haze: [...g.haze],
});

/** out = a + (b - a) * k, without allocating. `out` may be `a`. */
export function mixGrade(a: Grade, b: Grade, k: number, out: Grade): void {
  for (const f of TRIPLES) for (let i = 0; i < 3; i++) out[f][i] = a[f][i]! + (b[f][i]! - a[f][i]!) * k;
  for (const f of SCALARS) out[f] = a[f] + (b[f] - a[f]) * k;
}

/**
 * Turns phase, weather and clock into a grade that always glides: a phase change moves the target, never the picture.
 */
export class Mood {
  readonly grade = cloneGrade(GOLDEN);
  private readonly target = cloneGrade(GOLDEN);
  private fresh = true;
  /** Smoothed weather strengths, 0..1. */
  storm = 0;
  rain = 0;
  dust = 0;
  snow = 0;
  wind = 0.2;
  /** Position of the last phase, 0..1. */
  progress = 0;
  /** Lightning flash, decays quickly. */
  flash = 0;

  update(dtMs: number, phase: PhaseInfo | null, serverNow: number): void {
    const track = phase ? TRACKS[phase.phase] : PREP_TRACK;
    this.progress = phase && phase.endsAt > phase.startedAt
      ? Math.max(0, Math.min(1, (serverNow - phase.startedAt) / (phase.endsAt - phase.startedAt))) : 0;
    let i = 0;
    while (i < track.length - 2 && this.progress > track[i + 1]![0]) i++;
    const [t0, a] = track[i]!;
    const [t1, b] = track[Math.min(i + 1, track.length - 1)]!;
    const k = t1 > t0 ? Math.max(0, Math.min(1, (this.progress - t0) / (t1 - t0))) : 0;
    mixGrade(a, b, k * k * (3 - 2 * k), this.target);

    let storm = 0;
    let rain = 0;
    let dust = 0;
    let snow = 0;
    let wind = 0.22;
    if (phase) {
      if (phase.weather === 'windy') wind = 0.75;
      if (phase.weather === 'dusty') { dust = 1; wind = 0.6; }
      if (phase.weather === 'rain') { rain = 1; wind = 0.45; }
      // A few flakes as a warning, then the blizzard.
      if (phase.weather === 'snow') { snow = phase.crisis && serverNow < phase.crisis.strikesAt ? 0.3 : 1; wind = 0.5 + 0.9 * snow; }
      for (const e of phase.events) if (e.id === 'sandstorm') { storm = 1; wind = 1.6; }
    }
    const ease = this.fresh ? 1 : 1 - Math.exp(-dtMs / 1800);
    this.storm += (storm - this.storm) * ease;
    this.rain += (rain - this.rain) * ease;
    this.dust += (dust - this.dust) * ease;
    this.snow += (snow - this.snow) * ease;
    this.wind += (wind - this.wind) * ease;
    this.flash *= Math.exp(-dtMs / 130);
    if (this.flash < 0.004) this.flash = 0;

    const t = this.target;
    const r = this.rain;
    if (r > 0.01) {
      // Overcast: cooler, flatter, no sun.
      t.ambient[0] *= 1 - 0.42 * r;
      t.ambient[1] *= 1 - 0.3 * r;
      t.ambient[2] *= 1 - 0.12 * r;
      t.saturation *= 1 - 0.2 * r;
      t.sunAlpha *= 1 - 0.8 * r;
      t.clouds *= 1 - r;
      t.night = Math.max(t.night, 0.45 * r);
      t.haze[0] += (0.5 * (1 - t.night * 0.7) - t.haze[0]) * 0.7 * r;
      t.haze[1] += (0.56 * (1 - t.night * 0.7) - t.haze[1]) * 0.7 * r;
      t.haze[2] += (0.64 * (1 - t.night * 0.6) - t.haze[2]) * 0.7 * r;
      t.hazeAmount += 0.1 * r;
    }
    const w = this.snow;
    if (w > 0.01) {
      // Whiteout: pale blue, flat, and lamps lit at noon.
      t.ambient[0] *= 1 - 0.3 * w;
      t.ambient[1] *= 1 - 0.16 * w;
      t.ambient[2] += (Math.max(t.ambient[2], 0.62) - t.ambient[2]) * w;
      t.saturation *= 1 - 0.42 * w;
      t.sunAlpha *= 1 - w;
      t.clouds *= 1 - w;
      t.night = Math.max(t.night, 0.4 * w);
      const pale = 1 - t.night * 0.45;
      t.haze[0] += (0.78 * pale - t.haze[0]) * w;
      t.haze[1] += (0.86 * pale - t.haze[1]) * w;
      t.haze[2] += (0.96 * pale - t.haze[2]) * w;
      t.hazeAmount += 0.55 * w;
      t.vignette += 0.12 * w;
    }
    const s = Math.max(this.storm, this.dust * 0.35);
    if (s > 0.01) {
      t.sunAlpha *= 1 - s;
      t.clouds *= 1 - s;
      t.ambient[2] *= 1 - 0.22 * s;
      t.hazeAmount += 0.16 * s;
      t.night = Math.max(t.night, 0.3 * s);
    }
    mixGrade(this.grade, t, this.fresh ? 1 : 1 - Math.exp(-dtMs / 900), this.grade);
    this.fresh = false;
  }

  /** Next update jumps straight to its target (start of a match). */
  cut(): void {
    this.fresh = true;
  }
}
