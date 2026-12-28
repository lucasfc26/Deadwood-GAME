import type { MusicMood } from '../../contracts';
import { dbToGain } from '../dsp/core';
import { SUSTAINED, type InstrumentId, type NoteSpec } from '../dsp/instruments';
import { Composer } from '../score/composer';
import type { ScoreEvent, ScoreMood, ScoreSection } from '../score/types';
import type { Bank } from './bank';

/** Seat of each player on stage: level (dB), position, reverb send. */
const STAGE: Record<InstrumentId, readonly [db: number, pan: number, wet: number]> = {
  guitar: [0, -0.28, 0.22], banjo: [-3.5, 0.34, 0.2], bass: [1, 0, 0.06], harmonica: [-3, 0.12, 0.4], fiddle: [-3.5, 0.3, 0.42], whistle: [-3.5, -0.08, 0.6],
  piano: [-1, -0.18, 0.2], jawharp: [-7, -0.38, 0.25], bell: [-5, 0.2, 0.8], brush: [-6, 0.16, 0.12], swirl: [-12, -0.16, 0.12], shaker: [-9, -0.42, 0.14],
  stomp: [-2, 0.04, 0.16], tom: [-4, -0.06, 0.4], clap: [-5, 0.1, 0.35], whip: [-6, 0.4, 0.6],
};
/** Loudness trim and distance of each mood. Levels were set from measurements on the dev page. */
export const MOOD_MIX: Record<ScoreMood, { db: number; wet: number }> = {
  menu: { db: 4.2, wet: 1.5 }, lobby: { db: 0.9, wet: 0.7 }, day: { db: 1.1, wet: 0.7 }, night: { db: 5.4, wet: 2 }, dawn: { db: 3.6, wet: 1.3 },
  trial: { db: 4.1, wet: 1.3 }, win_town: { db: -0.4, wet: 0.7 }, win_gang: { db: 0.9, wet: 1 }, win_neutral: { db: 2.8, wet: 0.6 }, saloon: { db: 3.1, wet: 0.4 },
};
/** Seconds: how long the old music takes to leave, the new one to arrive, and the longest wait for a bar line. */
const ENTRANCE: Record<ScoreMood, { out: number; in: number; wait: number }> = {
  menu: { out: 2.5, in: 0.8, wait: 1.5 }, lobby: { out: 2, in: 0.5, wait: 2 }, day: { out: 3, in: 1, wait: 2.5 }, night: { out: 3.5, in: 1.5, wait: 2.5 },
  dawn: { out: 3, in: 1, wait: 2.5 }, trial: { out: 1.6, in: 0.1, wait: 1.2 }, win_town: { out: 1, in: 0.02, wait: 1 }, win_gang: { out: 1, in: 0.02, wait: 1 },
  win_neutral: { out: 1, in: 0.02, wait: 1 }, saloon: { out: 1.5, in: 0.6, wait: 0 },
};
const COMPOSE_AHEAD = 6;

export function toSpec(e: ScoreEvent, salt: number): NoteSpec {
  const sustained = SUSTAINED[e.inst] === true;
  return {
    inst: e.inst, midi: e.midi, layer: e.vel < 0.36 ? 0 : e.vel < 0.62 ? 1 : 2, dur: sustained ? Math.max(0.125, Math.round(e.dur * 8) / 8) : 0,
    // Hammer-ons are played live with the pitch of the source, so they share the plain recording.
    art: e.art === 'hammer' ? 'plain' : e.art, take: salt % (sustained ? 2 : 3),
  };
}

/** Freezes a parameter where it is, even in the middle of a ramp: leaving during the entrance must not click. */
function hold(p: AudioParam, at: number): void {
  if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(at);
  else {
    const v = p.value;
    p.cancelScheduledValues(at);
    p.setValueAtTime(v, at);
  }
}

interface Strip {
  input: GainNode;
  nodes: AudioNode[];
}

/** One mood being played: composes ahead, asks for its notes, and hands them to the audio clock just in time. */
export class Deck {
  readonly dry: GainNode;
  readonly wet: GainNode;
  private readonly strips = new Map<InstrumentId, Strip>();
  private readonly queue: { section: ScoreSection; start: number; next: number; asked: number }[] = [];
  private readonly live = new Set<AudioBufferSourceNode>();
  private end = 0;
  private started = false;
  private stopAt = Infinity;
  /** Dev bench only: mutes everything else, to measure one part. */
  solo: ((e: ScoreEvent) => boolean) | null = null;
  notes = 0;
  dropped = 0;
  readonly history: ScoreSection[] = [];

  constructor(private readonly ctx: BaseAudioContext, private readonly bank: Bank, out: { dry: AudioNode; wet: AudioNode }, private readonly composer: Composer) {
    this.dry = new GainNode(ctx, { gain: 0 });
    this.wet = new GainNode(ctx, { gain: 0 });
    this.dry.connect(out.dry);
    this.wet.connect(out.wet);
  }
  get mood(): ScoreMood {
    return this.composer.mood;
  }
  get playing(): ScoreSection | null {
    const t = this.ctx.currentTime;
    return this.queue.find((q) => t >= q.start && t < q.start + q.section.duration)?.section ?? null;
  }

  private compose(until: number): void {
    while (this.end < until) {
      const section = this.composer.next();
      this.queue.push({ section, start: this.end, next: 0, asked: 0 });
      this.history.push(section);
      if (this.history.length > 40) this.history.shift();
      this.end += section.duration;
    }
  }

  /** Composes and prints the notes of the first `seconds`; resolves when they can be played. */
  async prepare(seconds: number): Promise<void> {
    this.compose(seconds);
    const wanted: Promise<AudioBuffer>[] = [];
    for (const q of this.queue) {
      q.section.events.forEach((e, i) => {
        if (q.start + e.time < seconds) wanted.push(this.bank.request({ kind: 'note', spec: toSpec(e, i) }, 1));
      });
    }
    await Promise.all(wanted);
  }

  /** Until now time was counted from zero; from here on it is the clock of the context. */
  start(at: number, fadeIn: number): void {
    for (const q of this.queue) q.start += at;
    this.end += at;
    this.started = true;
    const mix = MOOD_MIX[this.mood];
    for (const [node, level] of [[this.dry, dbToGain(mix.db)], [this.wet, dbToGain(mix.db) * mix.wet]] as const) {
      node.gain.setValueAtTime(level * (fadeIn > 0.05 ? 0.25 : 1), at);
      node.gain.linearRampToValueAtTime(level, at + Math.max(0.01, fadeIn));
    }
  }

  pump(horizon: number): void {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const until = Math.min(now + horizon, this.stopAt);
    // Woken up late (sleeping laptop, throttled tab): move the score instead of playing a burst of old notes.
    const head = this.queue[0];
    if (head && this.end < now) {
      const shift = now + 0.1 - head.start;
      for (const q of this.queue) q.start += shift;
      this.end += shift;
    }
    this.compose(until + COMPOSE_AHEAD);
    for (const q of this.queue) {
      if (q.start > until + COMPOSE_AHEAD) break;
      const { events } = q.section;
      for (; q.asked < events.length && q.start + events[q.asked]!.time < until + COMPOSE_AHEAD; q.asked++) {
        void this.bank.request({ kind: 'note', spec: toSpec(events[q.asked]!, q.asked) }, 1);
      }
      for (; q.next < events.length; q.next++) {
        const i = q.next;
        const e = events[i]!;
        const t = q.start + e.time;
        if (t >= until) break;
        const buffer = this.bank.get({ kind: 'note', spec: toSpec(e, i) });
        if (!buffer || t < now - 0.04) {
          this.dropped++;
          continue;
        }
        if (this.solo && !this.solo(e)) continue;
        this.note(e, buffer, Math.max(now, t));
      }
      // The cache may have let go of a note printed a while ago (two decks playing at once): get it back in time,
      // and keep the ones about to sound at the young end of the queue.
      for (let i = q.next; i < events.length && q.start + events[i]!.time < until + 2; i++) void this.bank.request({ kind: 'note', spec: toSpec(events[i]!, i) }, 0);
    }
    while (this.queue.length > 1 && this.queue[0]!.start + this.queue[0]!.section.duration < now - 1 && this.queue[0]!.next >= this.queue[0]!.section.events.length) this.queue.shift();
  }

  private strip(inst: InstrumentId): GainNode {
    let s = this.strips.get(inst);
    if (!s) {
      const [db, pan, wet] = STAGE[inst];
      const input = new GainNode(this.ctx, { gain: dbToGain(db) });
      const seat = new StereoPannerNode(this.ctx, { pan });
      const send = new GainNode(this.ctx, { gain: wet });
      input.connect(seat).connect(this.dry);
      seat.connect(send).connect(this.wet);
      s = { input, nodes: [input, seat, send] };
      this.strips.set(inst, s);
    }
    return s.input;
  }

  private note(e: ScoreEvent, buffer: AudioBuffer, t: number): void {
    const src = new AudioBufferSourceNode(this.ctx, { buffer });
    const ringing = SUSTAINED[e.inst] !== true && e.midi > 0;
    // A plucked melody dies between notes while a blown one does not: measured, it needs 3.5 dB to stand in front.
    const front = ringing && e.inst !== 'piano' && (e.role === 'lead' || e.role === 'answer') ? 1.5 : 1;
    const amp = new GainNode(this.ctx, { gain: e.vel ** 1.45 * front });
    src.connect(amp).connect(this.strip(e.inst));
    if (e.art === 'hammer') {
      src.playbackRate.setValueAtTime(2 ** (-2 / 12), t);
      src.playbackRate.setValueAtTime(2 ** (-2 / 12), t + 0.045);
      src.playbackRate.linearRampToValueAtTime(1, t + 0.062);
    }
    src.start(t);
    if (ringing && e.inst !== 'bell' && e.dur < buffer.duration) {
      const release = e.art === 'staccato' || e.art === 'mute' ? 0.03 : e.inst === 'bass' ? 0.05 : 0.09;
      amp.gain.setTargetAtTime(0, t + e.dur, release);
      src.stop(t + e.dur + release * 7);
    }
    this.live.add(src);
    this.notes++;
    src.onended = () => {
      src.disconnect();
      amp.disconnect();
      this.live.delete(src);
    };
  }

  /** First bar line after `after`, or the nearest beat when the bar is too far away. */
  boundary(after: number, wait: number): number {
    for (const q of this.queue) {
      const { section, start } = q;
      if (start + section.duration <= after) continue;
      const bar = section.barTimes.map((b) => start + b).find((b) => b >= after) ?? start + section.duration;
      if (bar - after <= wait) return bar;
      const beat = 60 / section.bpm;
      return start + Math.ceil((after - start) / beat) * beat;
    }
    return after;
  }

  /** Leaves the stage; resolves nothing, the player removes it after `goneAt`. */
  leave(at: number, seconds: number): number {
    for (const node of [this.dry, this.wet]) {
      const p = node.gain;
      hold(p, at);
      // The exponential tail has the shape of a natural decay and starts from whatever the value is.
      p.setTargetAtTime(0, at, seconds / 4);
    }
    this.stopAt = at + seconds;
    return at + seconds * 1.6;
  }
  dispose(): void {
    for (const src of this.live) {
      src.onended = null;
      src.stop();
      src.disconnect();
    }
    this.live.clear();
    for (const s of this.strips.values()) for (const n of s.nodes) n.disconnect();
    this.dry.disconnect();
    this.wet.disconnect();
  }
}

/** Decides who plays: one deck per mood, musically timed changes, never a hard cut. */
export class MusicPlayer {
  private current: Deck | null = null;
  private leaving: { deck: Deck; goneAt: number }[] = [];
  private target: MusicMood = 'silence';
  private visit = 0;

  constructor(private readonly ctx: BaseAudioContext, private readonly bank: Bank, private readonly out: { dry: AudioNode; wet: AudioNode }, private readonly seed: string) {}

  get status(): { mood: MusicMood; deck: Deck | null; leaving: number } {
    return { mood: this.target, deck: this.current, leaving: this.leaving.length };
  }

  setMood(mood: MusicMood): void {
    if (mood === this.target) return;
    this.target = mood;
    const visit = ++this.visit;
    if (mood === 'silence') {
      this.retire(this.ctx.currentTime + 0.02, 2.2);
      return;
    }
    const deck = new Deck(this.ctx, this.bank, this.out, new Composer(`${this.seed}/${visit}`, mood));
    const patience = new Promise<void>((r) => setTimeout(r, 4000));
    void Promise.race([deck.prepare(5), patience]).then(() => {
      if (visit !== this.visit) {
        deck.dispose();
        return;
      }
      const { out, in: fadeIn, wait } = ENTRANCE[mood];
      const soon = this.ctx.currentTime + 0.15;
      const at = this.current ? this.current.boundary(soon, wait) : soon;
      this.retire(Math.max(this.ctx.currentTime + 0.02, at - out * 0.35), out);
      deck.start(at, fadeIn);
      this.current = deck;
    });
  }

  private retire(at: number, seconds: number): void {
    if (this.current) this.leaving.push({ deck: this.current, goneAt: this.current.leave(at, seconds) });
    this.current = null;
  }

  pump(horizon: number): void {
    this.current?.pump(horizon);
    const now = this.ctx.currentTime;
    for (const l of this.leaving) if (now < l.goneAt) l.deck.pump(horizon);
    this.leaving = this.leaving.filter((l) => {
      if (now < l.goneAt) return true;
      l.deck.dispose();
      return false;
    });
  }
  dispose(): void {
    this.visit++;
    this.current?.dispose();
    for (const l of this.leaving) l.deck.dispose();
    this.current = null;
    this.leaving = [];
  }
}
