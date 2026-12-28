import { clamp, dbToGain, fadeEdges, hashString, removeDc, scale, trimTail } from './core';
import { loudness, stats } from './analysis';
import { banjo, bass, guitar, type PluckStyle } from './strings';
import { fiddle, harmonica, jawharp, whistle, type BreathStyle } from './sustained';
import { brushSwirl, brushTap, churchBell, clap, piano, shaker, stomp, tom, whip } from './struck';

export const PITCHED = ['banjo', 'guitar', 'bass', 'harmonica', 'fiddle', 'whistle', 'piano', 'jawharp', 'bell'] as const;
export const PERCUSSION = ['brush', 'swirl', 'shaker', 'stomp', 'tom', 'clap', 'whip'] as const;
export type InstrumentId = (typeof PITCHED)[number] | (typeof PERCUSSION)[number];
export const INSTRUMENTS: readonly InstrumentId[] = [...PITCHED, ...PERCUSSION];

/** How a note is played. Each instrument honours the ones that make sense for it. */
export type Articulation = 'plain' | 'mute' | 'harmonic' | 'tremolo' | 'bend' | 'slide' | 'swell' | 'fall' | 'staccato' | 'hammer';

/** Playable range, MIDI. Composition never leaves it; tests enforce that. */
export const RANGES: Record<(typeof PITCHED)[number], readonly [low: number, high: number]> = {
  banjo: [50, 84], guitar: [40, 79], bass: [28, 52], harmonica: [59, 91], fiddle: [55, 93], whistle: [72, 95], piano: [33, 96],
  jawharp: [33, 48], bell: [48, 76],
};
/** Whether the length of the note must be baked in. The others ring and are damped live by a gain node. */
export const SUSTAINED: Partial<Record<InstrumentId, true>> = { harmonica: true, fiddle: true, whistle: true, jawharp: true, swirl: true };

export interface NoteSpec {
  inst: InstrumentId;
  midi: number;
  /** 0..2: soft, medium, hard. Changes the timbre; the level comes from the live gain. */
  layer: 0 | 1 | 2;
  /** Seconds, only for sustained instruments. Quantised so repeated notes share a buffer. */
  dur: number;
  art: Articulation;
  /** Round robin: the same note is never the same recording twice in a row. */
  take: number;
}
export const noteKey = (s: NoteSpec): string => `${s.inst}:${s.midi}:${s.layer}:${s.dur}:${s.art}:${s.take}`;

/** Every note leaves the bake at the same perceived level, so balance is decided by the arranger alone. */
const NOTE_LUFS = -20;
const BREATH: Partial<Record<Articulation, BreathStyle>> = {
  bend: 'bend', slide: 'slide', swell: 'swell', fall: 'fall', staccato: 'staccato', tremolo: 'tremolo', hammer: 'slide',
};
const PLUCK: Partial<Record<Articulation, PluckStyle>> = { mute: 'mute', staccato: 'mute', harmonic: 'harmonic', tremolo: 'tremolo' };

export function renderNote(s: NoteSpec, rate: number): Float32Array {
  const seed = hashString(noteKey(s));
  const hard = [0.2, 0.55, 0.95][s.layer] ?? 0.55;
  const dur = clamp(s.dur, 0.08, 6);
  const breath = BREATH[s.art] ?? 'plain';
  const pluck = PLUCK[s.art] ?? 'open';
  let buf: Float32Array;
  switch (s.inst) {
    case 'banjo': buf = banjo(rate, s.midi, hard, pluck, seed); break;
    case 'guitar': buf = guitar(rate, s.midi, hard, pluck, seed); break;
    case 'bass': buf = bass(rate, s.midi, hard, pluck, seed); break;
    case 'harmonica': buf = harmonica(rate, s.midi, dur, hard, breath, seed); break;
    case 'fiddle': buf = fiddle(rate, s.midi, dur, hard, breath, seed); break;
    case 'whistle': buf = whistle(rate, s.midi, dur, hard, breath, seed); break;
    case 'jawharp': buf = jawharp(rate, s.midi, dur, hard, seed); break;
    case 'piano': buf = piano(rate, s.midi, hard, seed); break;
    case 'bell': buf = churchBell(rate, s.midi, hard, seed); break;
    case 'brush': buf = brushTap(rate, hard, seed); break;
    case 'swirl': buf = brushSwirl(rate, hard, seed, dur); break;
    case 'shaker': buf = shaker(rate, hard, seed); break;
    case 'stomp': buf = stomp(rate, hard, seed); break;
    case 'tom': buf = tom(rate, hard, seed); break;
    case 'clap': buf = clap(rate, hard, seed); break;
    case 'whip': buf = whip(rate, hard, seed); break;
  }
  buf = trimTail(removeDc(buf, rate), rate);
  fadeEdges(buf, rate, 0.4, 25);
  return level(buf, rate, NOTE_LUFS, 0.9, 14.5);
}

/**
 * Scales to a loudness target. Peaks more than `CREST` dB above it are rounded off, as tape would: the ear does not
 * miss them in a click of two milliseconds, and the limiter never has to work for a footstep. Notes get a lower crest,
 * because a whole band plucks on the same beat.
 */
const CREST = 17.5;
export function level(buf: Float32Array, rate: number, lufs: number, maxPeak: number, crest = CREST): Float32Array {
  const ceiling = Math.min(maxPeak, dbToGain(lufs + crest));
  for (let pass = 0; pass < 3; pass++) {
    scale(buf, dbToGain(lufs - loudness([buf], rate).momentary));
    if (stats(buf).peak <= ceiling) return buf;
    const knee = ceiling * 0.6;
    for (let i = 0; i < buf.length; i++) {
      const a = Math.abs(buf[i]!);
      if (a > knee) buf[i] = Math.sign(buf[i]!) * (knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee)));
    }
  }
  return buf;
}
