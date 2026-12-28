import { Rng } from '@deadwood/shared';
import { RANGES, type Articulation, type InstrumentId } from '../dsp/instruments';
import { DEADWOOD_CALL, cadence, invert, makeMotif, motifId, ornament, sequence, thin, transpose, type Motif } from './motif';
import { PATTERNS, alter, type Bar, type PatternId, type Written } from './patterns';
import { STYLES, type FormStep, type Style } from './styles';
import { chordHas, degreeToMidi, fold, mod12, nearestChordTone, parseChord, pickKey, type Key } from './theory';
import type { ChordSpan, Role, ScoreMood, ScoreSection } from './types';

/** Where each lead instrument sings best. */
const TESSITURA: Partial<Record<InstrumentId, number>> = { banjo: 67, guitar: 64, harmonica: 72, fiddle: 74, whistle: 81, piano: 74 };
const MELODIC_LOW: Partial<Record<InstrumentId, number>> = { banjo: 59, guitar: 55, harmonica: 62, fiddle: 60, whistle: 74, piano: 65 };

/** Personal timing: positive = lays back. Milliseconds. */
const FEEL_MS: Partial<Record<InstrumentId, number>> = { bass: -3, guitar: 2, banjo: -2, fiddle: 8, harmonica: 10, whistle: 9, brush: 1, shaker: 3, clap: 6 };

interface Piece {
  number: number;
  key: Key;
  bpm: number;
  a: string[];
  b: string[];
  form: readonly FormStep[];
  lead: InstrumentId;
  answer: InstrumentId;
  solo: InstrumentId;
  themeA: Motif;
  themeB: Motif;
  band: PatternId[];
}

const gauss = (rng: Rng): number => (rng.next() + rng.next() + rng.next() - 1.5) / 0.75;
const bpb = 4;

/**
 * Endless score for one mood. A piece has a key, a band, two themes and a form; sections develop the themes.
 * Same seed, same music; the next piece never keeps the key, the lead or the harmony of the previous one.
 */
export class Composer {
  private piece: Piece | null = null;
  private step = 0;
  private index = 0;
  private pieces = 0;
  private readonly memo = new Map<string, number>();
  private readonly style: Style;
  private readonly rng: Rng;
  private readonly heard: string[] = [];

  constructor(seed: string, readonly mood: ScoreMood) {
    this.rng = new Rng(`score/${seed}/${mood}`);
    this.style = STYLES[mood];
  }

  next(): ScoreSection {
    if (!this.piece || this.step >= this.piece.form.length) {
      // The trial has one piece only: starting over would release the tension.
      if (this.piece && this.mood === 'trial') this.step = 1;
      else {
        this.piece = this.plan();
        this.step = 0;
      }
    }
    const form = this.piece.form[this.step]!;
    const section = this.write(this.piece, form, this.rng.fork(`s${this.index}`));
    this.step++;
    this.index++;
    return section;
  }

  private plan(): Piece {
    const rng = this.rng.fork(`p${this.pieces}`);
    const s = this.style;
    const prev = this.piece;
    const fresh = <T>(list: readonly T[], last: T | undefined): T => {
      const rest = list.filter((x) => x !== last);
      return rng.pick(rest.length ? rest : list);
    };
    const harmony = rng.pick(s.harmony);
    const lead = fresh(s.leads, prev?.lead);
    const seconds = s.answers.filter((x) => x !== lead);
    const answer = seconds.length ? fresh(seconds, prev?.answer) : lead;
    const others = [...s.leads, ...s.answers].filter((x) => x !== lead && x !== answer);
    let themeA = rng.chance(s.call) ? DEADWOOD_CALL : makeMotif(rng, s.feel, 2);
    for (let i = 0; i < 8 && themeA !== DEADWOOD_CALL && this.heard.includes(motifId(themeA)); i++) themeA = makeMotif(rng, s.feel, 2);
    this.heard.push(motifId(themeA));
    if (this.heard.length > 24) this.heard.shift();
    const seats = new Set<string>();
    const band = s.layers.filter((l) => {
      if (l.seat && seats.has(l.seat)) return false;
      if (!rng.chance(l.chance ?? 1)) return false;
      if (l.seat) seats.add(l.seat);
      return true;
    }).map((l) => l.pattern);
    return {
      number: this.pieces++, key: pickKey(rng, s.tonics, harmony.scale, prev?.key.tonic ?? null), bpm: rng.range(s.bpm[0], s.bpm[1]),
      a: fresh(harmony.a, prev?.a.join(' ')).split(' '), b: rng.pick(harmony.b).split(' '), form: fresh(s.forms, prev?.form),
      lead, answer, solo: others.length ? rng.pick(others) : lead, themeA, themeB: makeMotif(rng, s.feel, 2), band,
    };
  }

  private write(p: Piece, form: FormStep, rng: Rng): ScoreSection {
    const { bars, label } = form;
    let { energy } = form;
    let { bpm } = p;
    let key = p.key;
    if (this.mood === 'trial') {
      energy = Math.min(1, 0.18 + this.index * 0.105);
      bpm += Math.min(18, this.index * 2.4);
      // Up a semitone every other section, until there is no more room.
      key = { ...key, tonic: mod12(key.tonic + Math.min(4, Math.floor(this.index / 2))) };
    }
    const beats = bars * bpb;
    const source = label === 'B' || label === 'break' ? p.b : p.a;
    const offset = label === 'outro' ? source.length - bars : 0;
    const chords: ChordSpan[] = [];
    for (let bar = 0; bar < bars; bar++) {
      let symbol = source[(bar + offset) % source.length]!;
      if (label === 'outro' && bar === bars - 1) symbol = p.a[0]!;
      chords.push({ chord: parseChord(symbol, key), at: bar * bpb, beats: bpb });
    }
    const theme = label === 'B' || label === 'break' ? p.themeB : p.themeA;
    const written: Written[] = [];
    if (label !== 'rest') this.accompany(p, form, energy, chords, key, rng.fork('band'), written);
    this.sing(p, form, energy, chords, key, rng.fork('melody'), written);

    const spb = 60 / bpm;
    const swing = this.style.swing;
    // The last bars of a piece slow down like a band that watches the singer.
    const slowFrom = label === 'outro' ? beats - 6 : Infinity;
    const toSec = (beat: number): number => {
      const whole = Math.floor(beat);
      const fr = beat - whole;
      const b = whole + (fr < 0.5 ? fr * (1 + 2 * swing) : 0.5 + swing + (fr - 0.5) * (1 - 2 * swing));
      const over = Math.max(0, b - slowFrom);
      return (b + (over * over * 0.3) / 12) * spb;
    };
    const human = rng.fork('hands');
    const duration = toSec(beats);
    const events = written
      .filter((w) => w.beat < beats)
      .map((w) => {
        const loose = w.role === 'lead' || w.role === 'answer' ? 9 : 5;
        const time = Math.max(0, toSec(w.beat) + (gauss(human) * loose + (FEEL_MS[w.inst] ?? 0)) / 1000);
        const swell = 1 + 0.06 * Math.sin((w.beat / beats) * Math.PI);
        return {
          time, beat: w.beat, dur: Math.max(0.06, toSec(w.beat + w.len) - toSec(w.beat)), inst: w.inst, midi: w.midi,
          vel: Math.min(1, Math.max(0.05, w.vel * swell * (1 + gauss(human) * 0.09))), art: w.art ?? ('plain' as const), role: w.role,
          ...(w.passing ? { passing: w.passing } : {}),
        };
      })
      .sort((a, b) => a.time - b.time);
    return {
      mood: this.mood, piece: p.number, index: this.index, label, key, bpm, bars, energy, duration,
      barTimes: Array.from({ length: bars }, (_, i) => toSec(i * bpb)), chords, events, theme: motifId(theme),
    };
  }

  private accompany(p: Piece, form: FormStep, energy: number, chords: ChordSpan[], key: Key, rng: Rng, out: Written[]): void {
    const { bars, label } = form;
    const after = parseChord((p.form[this.step + 1]?.label === 'B' ? p.b : p.a)[0]!, key);
    const active = this.style.layers.filter((l) => p.band.includes(l.pattern) && energy >= l.from && energy < (l.to ?? 2));
    // Variation of arrangement: now and then one player who is not the foundation sits a section out.
    const tacet = this.mood !== 'trial' && active.length > 3 && rng.chance(0.35) ? rng.pick(active.slice(1)) : null;
    // Late arrivals: a section that is richer than its foundation brings the last player in halfway through.
    const late = active.length > 2 && rng.chance(0.4) ? active[active.length - 1]! : null;
    for (const layer of active) {
      if (layer === tacet) continue;
      const own = rng.fork(layer.pattern);
      for (let i = layer === late ? Math.floor(bars / 2) : 0; i < bars; i++) {
        const last = i === bars - 1;
        // The final bar of a piece belongs to one chord left ringing.
        const pattern = label === 'outro' && last && PLUCKED_COMP.has(layer.pattern) ? 'wideChord' : layer.pattern;
        if (label === 'outro' && last && RHYTHM.has(layer.pattern)) continue;
        const bar: Bar = {
          index: i, bars, at: i * bpb, spans: chords.filter((c) => c.at >= i * bpb && c.at < (i + 1) * bpb), next: chords[i + 1]?.chord ?? after,
          key, energy, label, fill: i % 4 === 3, rng: own, memo: this.memo, put: (n) => out.push(n),
        };
        PATTERNS[pattern](bar);
      }
    }
  }

  private sing(p: Piece, form: FormStep, energy: number, chords: ChordSpan[], key: Key, rng: Rng, out: Written[]): void {
    const { label, bars } = form;
    const [a, b] = [p.themeA, p.themeB];
    const { air } = this.style;
    type Phrase = { m: Motif; who: InstrumentId; role: Role } | null;
    const lead = (m: Motif): Phrase => ({ m, who: p.lead, role: 'lead' });
    const answer = (m: Motif): Phrase => ({ m, who: p.answer, role: 'answer' });
    const solo = (m: Motif): Phrase => ({ m, who: p.solo, role: 'lead' });
    let units: Phrase[];
    switch (label) {
      case 'intro': units = [null, rng.chance(0.6) ? answer(thin(a)) : null]; break;
      case 'A': units = [lead(a), answer(thin(invert(a))), lead(rng.chance(0.5) ? a : ornament(a, rng)), lead(cadence(a, 0))]; break;
      case 'A2': units = [lead(ornament(a, rng)), answer(ornament(thin(a), rng)), lead(sequence(a, rng.pick([1, -1, 2]))), lead(cadence(ornament(a, rng), 0))]; break;
      case 'A3': units = [lead(transpose(a, rng.pick([0, 2]))), lead(sequence(a, 1)), answer(invert(a)), lead(cadence(a, rng.pick([0, 0, 2])))]; break;
      case 'B': units = [lead(b), lead(sequence(b, rng.pick([1, 2]))), answer(transpose(b, 1)), lead(cadence(b, 4))]; break;
      case 'solo': units = [solo(ornament(b, rng)), solo(ornament(invert(a), rng)), solo(ornament(sequence(a, 1), rng)), solo(cadence(ornament(a, rng), 0))]; break;
      case 'break': units = [answer(thin(b)), null]; break;
      case 'outro': units = [lead(thin(a)), lead(cadence(thin(a), 0))]; break;
      // During a rest someone may hum two bars of the theme, far away, and stop.
      case 'rest': units = Array.from({ length: Math.floor(bars / 2) }, (_, i) => (i === 1 && rng.chance(0.35) ? answer(thin(a)) : null)); break;
    }
    units.slice(0, Math.floor(bars / 2)).forEach((u, i) => {
      const keep = i === 0 || i === units.length - 1 || label === 'outro';
      if (!u || (!keep && rng.chance(air))) return;
      // Trial: the lead only speaks in fragments until late.
      const m = this.mood === 'trial' && energy < 0.6 ? thin(u.m) : u.m;
      this.phrase(m, u.who, u.role, i * 8, chords, key, energy, label, rng, out);
    });
  }

  private phrase(m: Motif, who: InstrumentId, role: Role, at: number, chords: ChordSpan[], key: Key, energy: number, label: string, rng: Rng, out: Written[]): void {
    const [low, high] = RANGES[who as keyof typeof RANGES];
    const floor = MELODIC_LOW[who] ?? low;
    const centre = TESSITURA[who] ?? 72;
    const raw = m.notes.map((n) => degreeToMidi(key, n.step, centre));
    // Move the phrase as a whole, so its contour survives; single notes are folded only if it is wider than the instrument.
    let shift = 0;
    while (Math.min(...raw) + shift < floor && Math.max(...raw) + shift + 12 <= high) shift += 12;
    while (Math.max(...raw) + shift > high && Math.min(...raw) + shift - 12 >= low) shift -= 12;
    const vel = this.style.leadVel * (role === 'answer' ? 0.86 : 1) * (0.85 + 0.25 * energy) * (label === 'rest' ? 0.7 : 1);
    m.notes.forEach((n, i) => {
      const beat = at + n.at;
      const span = chords.find((c) => beat >= c.at && beat < c.at + c.beats) ?? chords[chords.length - 1]!;
      const strong = n.at % 2 === 0 || n.len >= 1.5;
      let midi = fold(raw[i]! + shift, low, high);
      midi = strong ? nearestChordTone(span.chord, midi) : alter(midi, span.chord, key);
      // A held note a semitone above a chord tone sounds like a mistake, not a colour.
      if (!chordHas(span.chord, midi) && n.len >= 1 && chordHas(span.chord, midi - 1)) midi -= 1;
      midi = fold(midi, low, high);
      const peak = i > 0 && raw[i]! >= Math.max(...raw) ? 1.08 : 1;
      const v = vel * (strong ? 1.04 : 0.88) * peak;
      const last = i === m.notes.length - 1;
      // A note may only hang over a chord change if the next chord welcomes it.
      const room = span.at + span.beats - beat;
      const held = n.len > room && !chordHas(chords.find((c) => c.at === span.at + span.beats)?.chord ?? span.chord, midi) ? room : n.len;
      out.push({ beat, len: held * (held >= 1 ? 0.92 : 0.86), inst: who, midi, vel: v, role, art: this.articulate(who, n.len, i === 0, last, strong, rng) });
      this.embellish(who, midi, n.len, beat, v, span, energy, role, rng, out);
    });
  }

  private articulate(who: InstrumentId, len: number, first: boolean, last: boolean, strong: boolean, rng: Rng): Articulation {
    const long = len >= 1.5;
    switch (who) {
      case 'harmonica':
        if (long && strong && rng.chance(0.38)) return 'bend';
        if (last && long && rng.chance(0.4)) return 'fall';
        return first && rng.chance(0.4) ? 'slide' : 'plain';
      case 'fiddle':
      case 'whistle':
        if (len >= 1 && rng.chance(0.34)) return 'slide';
        if (last && long && rng.chance(0.3)) return 'fall';
        return long && who === 'fiddle' && rng.chance(0.25) ? 'swell' : 'plain';
      case 'guitar':
        if (this.mood === 'night' && long) return 'tremolo';
        return strong && rng.chance(0.25) ? 'hammer' : 'plain';
      case 'banjo':
        return strong && rng.chance(0.3) ? 'hammer' : 'plain';
      default:
        return 'plain';
    }
  }

  /** What a player adds without being asked: double stops, a roll under a long note, octaves on the piano. */
  private embellish(who: InstrumentId, midi: number, len: number, beat: number, vel: number, span: ChordSpan, energy: number, role: Role, rng: Rng, out: Written[]): void {
    const below = (min: number): number | null => {
      for (let m = midi - min; m >= midi - 9; m--) if (chordHas(span.chord, m)) return m;
      return null;
    };
    const end = span.at + span.beats;
    if ((who === 'fiddle' || who === 'harmonica') && len >= 1 && beat + len <= end && rng.chance(0.15 + 0.4 * energy)) {
      const m = below(3);
      if (m !== null && m >= RANGES[who][0]) out.push({ beat, len: len * 0.85, inst: who, midi: m, vel: vel * 0.55, role });
    } else if (who === 'banjo' && len >= 1.5) {
      for (let t = 0.5; t < Math.min(len, end - beat) - 0.25; t += 0.5) {
        const m = below(t % 1 === 0.5 ? 3 : 5);
        if (m !== null && m >= RANGES.banjo[0] && rng.chance(0.8)) out.push({ beat: beat + t, len: 0.6, inst: 'banjo', midi: m, vel: vel * 0.5, role });
      }
    } else if (who === 'guitar' && len >= 1 && this.mood !== 'night' && rng.chance(0.4)) {
      const m = below(3);
      if (m !== null && m >= RANGES.guitar[0]) out.push({ beat, len, inst: 'guitar', midi: m, vel: vel * 0.6, role });
    } else if (who === 'piano') {
      if (midi + 12 <= RANGES.piano[1] && len >= 1) out.push({ beat, len, inst: 'piano', midi: midi + 12, vel: vel * 0.7, role });
      const m = len >= 0.5 ? below(3) : null;
      if (m !== null && rng.chance(0.4)) out.push({ beat, len, inst: 'piano', midi: m, vel: vel * 0.6, role });
    }
  }
}
const PLUCKED_COMP = new Set<PatternId>(['boomChick', 'travis', 'arpeggio']);
const RHYTHM = new Set<PatternId>(['brushSoft', 'brushTrain', 'shaker8', 'banjoRoll', 'banjoVamp', 'banjoDrive', 'stomps', 'stompClap', 'tomMarch', 'stride']);
