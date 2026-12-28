import type { MusicMood } from '../../contracts';
import type { Articulation, InstrumentId } from '../dsp/instruments';
import type { Chord, Key } from './theory';

/** 'saloon' is the piano player inside the saloon: same composer, but heard as part of the world. */
export type ScoreMood = Exclude<MusicMood, 'silence'> | 'saloon';
export type Role = 'lead' | 'answer' | 'comp' | 'bass' | 'pad' | 'perc' | 'colour';
export type SectionLabel = 'intro' | 'A' | 'A2' | 'A3' | 'B' | 'solo' | 'break' | 'outro' | 'rest';

export interface ScoreEvent {
  /** Seconds from the start of the section, already swung and humanised. */
  time: number;
  /** Written position, in beats from the start of the section. */
  beat: number;
  /** Seconds the note is held. */
  dur: number;
  inst: InstrumentId;
  /** 0 for unpitched percussion. */
  midi: number;
  /** 0..1 */
  vel: number;
  art: Articulation;
  role: Role;
  /** A chromatic approach note, deliberately outside scale and chord. */
  passing?: true;
}
export interface ChordSpan {
  chord: Chord;
  /** Beats from the start of the section. */
  at: number;
  beats: number;
}
export interface ScoreSection {
  mood: ScoreMood;
  piece: number;
  /** Running index since the composer started. */
  index: number;
  label: SectionLabel;
  key: Key;
  bpm: number;
  bars: number;
  energy: number;
  /** Seconds. */
  duration: number;
  /** Seconds at which each bar starts: where a transition may happen. */
  barTimes: number[];
  chords: ChordSpan[];
  events: ScoreEvent[];
  /** Shape of the theme in use, for diagnostics and tests. */
  theme: string;
}
