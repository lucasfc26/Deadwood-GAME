import type { InstrumentId } from '../dsp/instruments';
import type { RhythmFeel } from './motif';
import type { PatternId } from './patterns';
import type { ScaleName } from './theory';
import type { ScoreMood, SectionLabel } from './types';

export interface FormStep {
  label: SectionLabel;
  bars: number;
  energy: number;
}
export interface Layer {
  pattern: PatternId;
  /** Section energy at which the player joins, and optionally leaves. */
  from: number;
  to?: number;
  /** Chance of being in the band for this piece at all. */
  chance?: number;
  /** Players sharing a seat exclude each other: the first one admitted plays. */
  seat?: string;
}
export interface Style {
  tonics: readonly number[];
  /** Harmony per scale: 8-bar progressions for the A and B parts. A space splits a bar in two. */
  harmony: readonly { scale: ScaleName; a: readonly string[]; b: readonly string[] }[];
  bpm: readonly [number, number];
  /** Delay of the off-beat eighth, in beats. */
  swing: number;
  feel: RhythmFeel;
  forms: readonly (readonly FormStep[])[];
  leads: readonly InstrumentId[];
  answers: readonly InstrumentId[];
  layers: readonly Layer[];
  /** Chance that a piece is built on the Deadwood call instead of a new theme. */
  call: number;
  /** Chance that a two-bar unit of melody is left empty. */
  air: number;
  leadVel: number;
}

const f = (spec: string): FormStep[] =>
  spec.split(' ').map((s) => {
    const [label, bars, energy] = s.split(':');
    return { label: label as SectionLabel, bars: Number(bars), energy: Number(energy) / 100 };
  });

export const STYLES: Record<ScoreMood, Style> = {
  menu: {
    tonics: [2, 4, 9, 7],
    harmony: [
      { scale: 'mixolydian', a: ['I I bVII bVII IV IV I I', 'I bVII IV I I bVII IV I', 'I v IV I I v bVII I'], b: ['IV IV I I bVII IV I I', 'v v IV IV bVII bVII I I'] },
      { scale: 'dorian', a: ['i i bVII IV i i bVII i', 'i bIII bVII IV i bIII bVII i', 'i IV i IV bIII bVII i i'], b: ['bIII bIII bVII bVII IV IV i i', 'bVII IV i i bVII IV v i'] },
    ],
    bpm: [70, 80], swing: 0, feel: 'calm',
    forms: [f('intro:4:20 A:8:35 A2:8:50 B:8:65 break:4:25 A3:8:60 outro:4:25 rest:2:0'), f('intro:4:15 A:8:35 B:8:55 A2:8:60 solo:8:70 A3:8:45 outro:4:20 rest:3:0'), f('intro:2:20 B:8:35 A:8:50 break:4:30 A2:8:65 outro:4:25 rest:2:0')],
    leads: ['whistle', 'harmonica', 'fiddle'], answers: ['guitar', 'harmonica', 'fiddle'],
    layers: [
      { pattern: 'arpeggio', from: 0 }, { pattern: 'bassLong', from: 0.3 }, { pattern: 'fiddlePad', from: 0.45 }, { pattern: 'brushSoft', from: 0.58, chance: 0.6 },
      { pattern: 'stomps', from: 0.55, chance: 0.5 }, { pattern: 'fiddleGlass', from: 0, to: 0.3, chance: 0.7 },
    ],
    call: 0.6, air: 0.12, leadVel: 0.62,
  },
  lobby: {
    tonics: [7, 0, 2, 9],
    harmony: [
      { scale: 'major', a: ['I I IV I I I V I', 'I IV I V I IV V I', 'I I IV IV I V I V', 'I vi IV V I vi V I'], b: ['IV IV I I V V I I', 'vi vi IV I ii7 V7 I I', 'IV I IV I II7 II7 V V'] },
      { scale: 'mixolydian', a: ['I bVII IV I I bVII IV I', 'I I IV I bVII IV I I'], b: ['IV IV I I bVII bVII IV V'] },
    ],
    bpm: [90, 100], swing: 0.12, feel: 'lilt',
    forms: [f('intro:4:25 A:8:40 A2:8:55 B:8:60 A3:8:50 outro:4:30 rest:2:0'), f('intro:4:30 A:8:45 B:8:55 solo:8:65 break:4:25 A2:8:60 outro:4:30 rest:3:0')],
    leads: ['harmonica', 'guitar', 'fiddle', 'banjo'], answers: ['banjo', 'guitar', 'harmonica', 'whistle'],
    layers: [
      { pattern: 'boomChick', from: 0, chance: 0.65, seat: 'guitar' }, { pattern: 'travis', from: 0, seat: 'guitar' }, { pattern: 'bassTwo', from: 0.35 },
      { pattern: 'brushSoft', from: 0.45, chance: 0.8 }, { pattern: 'banjoRoll', from: 0.55, chance: 0.5, seat: 'banjo' }, { pattern: 'banjoVamp', from: 0.5, chance: 0.7, seat: 'banjo' },
      { pattern: 'stomps', from: 0.58, chance: 0.5 }, { pattern: 'shaker8', from: 0.6, chance: 0.5 },
    ],
    call: 0.2, air: 0.2, leadVel: 0.68,
  },
  day: {
    tonics: [7, 2, 0, 9, 5],
    harmony: [
      { scale: 'major', a: ['I I IV I I I V V', 'I IV I I I IV V I', 'I V IV I I V I I', 'I I vi vi IV V I I'], b: ['IV IV I I IV I V I', 'vi IV I V vi IV V I', 'V V I I IV V I I'] },
      { scale: 'mixolydian', a: ['I I bVII I I I bVII I', 'I bVII I IV I bVII IV I'], b: ['IV I bVII I IV I bVII I', 'bVII bVII IV IV I bVII I I'] },
    ],
    bpm: [98, 110], swing: 0.06, feel: 'lively',
    // Hours of play: more air than notes, and no two pieces with the same plan in a row.
    forms: [
      f('intro:4:20 A:8:30 rest:4:0 A2:8:45 B:8:55 outro:4:25 rest:8:0'), f('intro:2:25 A:8:40 B:8:50 break:4:20 A2:8:60 outro:4:30 rest:10:0'),
      f('A:8:25 rest:6:0 break:4:20 rest:6:0'), f('intro:4:20 B:8:35 A:8:50 solo:8:65 A2:8:45 outro:4:25 rest:9:0'), f('intro:4:20 A:8:35 outro:4:20 rest:8:0'),
    ],
    leads: ['banjo', 'guitar', 'harmonica', 'fiddle', 'whistle'], answers: ['harmonica', 'guitar', 'fiddle', 'banjo'],
    layers: [
      { pattern: 'travis', from: 0, seat: 'guitar', chance: 0.75 }, { pattern: 'boomChick', from: 0, seat: 'guitar' }, { pattern: 'bassTwo', from: 0.33 },
      { pattern: 'brushSoft', from: 0.44, chance: 0.7 }, { pattern: 'banjoRoll', from: 0.4, chance: 0.6 }, { pattern: 'shaker8', from: 0.55, chance: 0.5 },
    ],
    call: 0.15, air: 0.3, leadVel: 0.5,
  },
  night: {
    tonics: [9, 4, 2, 11],
    harmony: [
      { scale: 'minor', a: ['i i bVI bVI iv iv i i', 'i i iv iv bVI V i i', 'i bVII bVI V i bVII bVI V'], b: ['iv iv i i bVI bVI V V', 'bVI bVI i i iv iv V7 V7'] },
      { scale: 'dorian', a: ['i i IV IV i i bVII i', 'i i i IV bIII bVII i i'], b: ['bVI bVI bVII bVII i i V V', 'iv iv i i V V i i'] },
    ],
    bpm: [56, 64], swing: 0, feel: 'sparse',
    forms: [f('intro:4:10 A:8:25 rest:2:0 A2:8:40 B:8:55 outro:4:15 rest:4:0'), f('intro:4:15 B:8:30 A:8:45 break:4:15 A2:8:35 outro:4:10 rest:4:0'), f('A:8:20 rest:3:0 break:4:15 B:8:50 outro:4:20 rest:4:0')],
    leads: ['whistle', 'harmonica', 'fiddle', 'guitar'], answers: ['harmonica', 'guitar', 'fiddle'],
    layers: [
      { pattern: 'tremoloGuitar', from: 0 }, { pattern: 'fiddleGlass', from: 0, to: 0.5, chance: 0.75 }, { pattern: 'bassLong', from: 0.25 },
      { pattern: 'fiddleShiver', from: 0.4, chance: 0.7 }, { pattern: 'tomMarch', from: 0.48, to: 0.6, chance: 0.4 }, { pattern: 'tolling', from: 0.3, chance: 0.3 },
      { pattern: 'jaw', from: 0.35, to: 0.5, chance: 0.25 },
    ],
    call: 0.35, air: 0.32, leadVel: 0.48,
  },
  dawn: {
    tonics: [7, 2, 9, 0],
    harmony: [{ scale: 'major', a: ['I I IV IV I I V V', 'IV IV I I IV IV V I', 'I V vi IV I V IV I'], b: ['vi vi IV IV I I V V', 'IV V I vi IV V I I'] }],
    bpm: [74, 82], swing: 0, feel: 'calm',
    forms: [f('intro:4:15 A:8:35 A2:8:55 B:8:70 A3:8:55 outro:4:25 rest:4:0'), f('intro:2:20 A:8:40 B:8:60 A2:8:70 outro:4:30 rest:4:0')],
    leads: ['fiddle', 'harmonica', 'guitar'], answers: ['guitar', 'whistle', 'harmonica'],
    layers: [
      { pattern: 'arpeggio', from: 0 }, { pattern: 'fiddlePad', from: 0.3 }, { pattern: 'bassLong', from: 0.35 }, { pattern: 'harmonicaPad', from: 0, to: 0.3, chance: 0.6 },
      { pattern: 'brushSoft', from: 0.6 }, { pattern: 'banjoRoll', from: 0.66, chance: 0.6 },
    ],
    call: 0.5, air: 0.12, leadVel: 0.54,
  },
  trial: {
    tonics: [2, 4, 0],
    harmony: [{ scale: 'harmonicMinor', a: ['i i bVI V i i iv V', 'i i iv i bVI iv V V', 'i bVI i V i bVI iv V7'], b: ['iv iv i i bVI bVI V7 V7', 'bVI V i iv bVI V i V'] }],
    bpm: [62, 66], swing: 0, feel: 'march',
    // Energy, tempo and key are overridden by the composer: this piece only climbs.
    forms: [f('intro:4:20 A:8:30 B:8:40 A2:8:50 B:8:60 A3:8:70')],
    leads: ['fiddle', 'harmonica'], answers: ['guitar', 'fiddle'],
    layers: [
      { pattern: 'tomMarch', from: 0 }, { pattern: 'bassMarch', from: 0.22 }, { pattern: 'tolling', from: 0 }, { pattern: 'lowRiff', from: 0.36 }, { pattern: 'fiddleShiver', from: 0.45 },
      { pattern: 'brushRoll', from: 0.6 }, { pattern: 'jaw', from: 0.55 }, { pattern: 'stomps', from: 0.78 }, { pattern: 'tremoloGuitar', from: 0, to: 0.35 },
    ],
    call: 0.5, air: 0.28, leadVel: 0.52,
  },
  win_town: {
    tonics: [7, 2, 9],
    harmony: [{ scale: 'major', a: ['I I IV I I I V I', 'I IV I V I IV V I', 'I V vi IV I V I I'], b: ['IV IV I I II7 II7 V V', 'V V I I IV V I I'] }],
    bpm: [114, 122], swing: 0.04, feel: 'lively',
    forms: [f('A:8:80 A2:8:90 B:8:75 A3:8:100 break:4:45 solo:8:75 A2:8:85 outro:4:50 rest:1:0')],
    leads: ['fiddle', 'harmonica', 'banjo'], answers: ['banjo', 'fiddle', 'harmonica'],
    layers: [
      { pattern: 'boomChick', from: 0 }, { pattern: 'bassTwo', from: 0 }, { pattern: 'banjoDrive', from: 0.7 }, { pattern: 'banjoVamp', from: 0.4, to: 0.7 }, { pattern: 'stompClap', from: 0.72 },
      { pattern: 'stomps', from: 0.4, to: 0.72 }, { pattern: 'brushTrain', from: 0.6 },
    ],
    call: 1, air: 0, leadVel: 0.88,
  },
  win_gang: {
    tonics: [4, 9, 2],
    harmony: [{ scale: 'minor', a: ['i i bVII bVII bVI bVI V i', 'i bVII i bVII bVI V i i', 'i i iv i bVI bVII i i'], b: ['bVI bVI bIII bIII iv iv V V', 'iv i iv i bVI V i i'] }],
    bpm: [86, 94], swing: 0.08, feel: 'lilt',
    forms: [f('A:8:70 A2:8:85 B:8:75 A3:8:95 break:4:40 solo:8:70 A2:8:80 outro:4:45 rest:1:0')],
    leads: ['whistle', 'harmonica', 'guitar'], answers: ['harmonica', 'fiddle', 'guitar'],
    layers: [
      { pattern: 'lowRiff', from: 0 }, { pattern: 'bassMarch', from: 0.3 }, { pattern: 'stompClap', from: 0.6 }, { pattern: 'stomps', from: 0.3, to: 0.6 }, { pattern: 'jaw', from: 0.35 },
      { pattern: 'whipAccent', from: 0.65 }, { pattern: 'fiddleShiver', from: 0.8 }, { pattern: 'tolling', from: 0, chance: 0.5 },
    ],
    call: 1, air: 0, leadVel: 0.72,
  },
  win_neutral: {
    tonics: [0, 5, 10],
    harmony: [{ scale: 'mixolydian', a: ['I7 I7 IV7 IV7 I7 V7 I7 V7', 'I7 IV7 I7 I7 IV7 IV7 V7 I7'], b: ['IV7 IV7 I7 I7 II7 II7 V7 V7', 'VI7 VI7 II7 II7 V7 V7 I7 I7'] }],
    bpm: [100, 108], swing: 0.16, feel: 'lilt',
    forms: [f('A:8:70 A2:8:80 B:8:75 solo:8:85 break:4:40 A3:8:90 outro:4:50 rest:1:0')],
    leads: ['harmonica', 'whistle', 'banjo'], answers: ['banjo', 'harmonica', 'guitar'],
    layers: [{ pattern: 'stride', from: 0 }, { pattern: 'bassTwo', from: 0.5 }, { pattern: 'brushSoft', from: 0.4 }, { pattern: 'banjoVamp', from: 0.78 }, { pattern: 'shaker8', from: 0.72 }],
    call: 1, air: 0, leadVel: 0.7,
  },
  saloon: {
    tonics: [0, 5, 7],
    harmony: [{ scale: 'major', a: ['I VI7 II7 V7 I VI7 II7 I', 'I I V7 V7 V7 V7 I I', 'I IV I V7 I IV V7 I'], b: ['IV IV I I II7 II7 V7 V7', 'IV I V7 I IV I V7 I'] }],
    bpm: [98, 112], swing: 0.1, feel: 'lively',
    forms: [f('A:8:50 A2:8:60 B:8:55 A3:8:65 rest:4:0'), f('intro:4:40 A:8:50 B:8:60 A2:8:60 outro:4:45 rest:5:0')],
    leads: ['piano'], answers: ['piano'], layers: [{ pattern: 'stride', from: 0 }],
    call: 0.1, air: 0.1, leadVel: 0.62,
  },
};
