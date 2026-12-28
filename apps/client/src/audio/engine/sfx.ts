import type { SfxId } from '../../contracts';
import { dbToGain } from '../dsp/core';
import { SFX, SFX_IDS } from '../dsp/sfx';
import type { Bank } from './bank';
import type { Mixer } from './mixer';
import { OPEN, place, type Place } from './spatial';

export interface PlayOpts {
  at?: Place;
  gain?: number;
  muffled?: boolean;
}
interface Voice {
  id: SfxId;
  src: AudioBufferSourceNode;
  amp: GainNode;
  tone: BiquadFilterNode | null;
  pan: StereoPannerNode | null;
  send: GainNode | null;
  base: number;
  opts: PlayOpts;
  started: number;
  ends: number;
}
const MAX_VOICES = 26;
/** Two copies of a sound closer than this are one sound (several cues of the same event, double hover). */
const MIN_GAP = 0.028;

export class SfxPlayer {
  private voices: Voice[] = [];
  private readonly recent = new Map<SfxId, number[]>();
  private readonly lastAt = new Map<SfxId, number>();
  private ear: Place = { x: 0, y: 0, level: 0 };

  constructor(private readonly ctx: BaseAudioContext, private readonly bank: Bank, private readonly mixer: Mixer) {}

  /** Prints everything in the background, what the player will need first at the front. */
  warmUp(): void {
    const order = [...SFX_IDS].sort((a, b) => weight(a) - weight(b));
    for (const id of order) for (let take = 0; take < SFX[id].takes; take++) void this.bank.request({ kind: 'sfx', id, take }, id.startsWith('ui') ? 2 : 3);
  }
  get active(): number {
    return this.voices.length;
  }
  setListener(ear: Place): void {
    this.ear = ear;
  }

  play(id: SfxId, opts: PlayOpts = {}): void {
    const def = SFX[id];
    const take = this.pickTake(id, def.takes);
    const now = this.ctx.currentTime;
    const buffer = this.bank.get({ kind: 'sfx', id, take });
    if (buffer) this.start(id, buffer, opts);
    else {
      // Not printed yet (first seconds of the page): a step that is late is wrong, a bell that is late is fine.
      const patience = def.priority === 3 ? 1.2 : 0.12;
      void this.bank.request({ kind: 'sfx', id, take }, 0).then((b) => {
        if (this.ctx.currentTime - now <= patience) this.start(id, b, opts);
      });
    }
  }

  private pickTake(id: SfxId, takes: number): number {
    const past = this.recent.get(id) ?? [];
    let take = Math.floor(Math.random() * takes);
    // Not one of the last ones, so a walk never turns into a machine gun.
    const memory = Math.min(past.length, Math.max(0, Math.ceil(takes / 2) - 1));
    while (past.slice(-memory || past.length).includes(take) && memory > 0) take = (take + 1) % takes;
    past.push(take);
    if (past.length > 8) past.shift();
    this.recent.set(id, past);
    return take;
  }

  private start(id: SfxId, buffer: AudioBuffer, opts: PlayOpts): void {
    const def = SFX[id];
    const { ctx } = this;
    const now = ctx.currentTime;
    if (now - (this.lastAt.get(id) ?? -1) < MIN_GAP) return;
    const p = opts.at ? place(this.ear, opts.at, def.near, def.far, opts.muffled ?? false) : null;
    const base = Math.min(1.5, Math.max(0, opts.gain ?? 1)) * dbToGain((Math.random() * 2 - 1) * def.vary[1]);
    if (base * (p?.gain ?? 1) < 0.004) return;
    this.lastAt.set(id, now);
    this.reap(now);
    this.makeRoom(id, now);

    const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 1 + (Math.random() * 2 - 1) * def.vary[0] });
    // Without a panner a mono source feeds both speakers at full level: 3 dB more than one placed in the world.
    const amp = new GainNode(ctx, { gain: p ? base * p.gain : base * Math.SQRT1_2 });
    let tone: BiquadFilterNode | null = null;
    let pan: StereoPannerNode | null = null;
    let head: AudioNode = src;
    if (p || opts.muffled) {
      tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: p?.cutoff ?? 620, Q: 0.4 });
      head = head.connect(tone);
    }
    head = head.connect(amp);
    if (p) {
      pan = new StereoPannerNode(ctx, { pan: p.pan });
      head = head.connect(pan);
    }
    head.connect(this.mixer.sfx);
    let send: GainNode | null = null;
    if (def.wet > 0) {
      send = new GainNode(ctx, { gain: def.wet * (p?.wet ?? 1) });
      head.connect(send).connect(this.mixer.sfxSend);
    }
    const voice: Voice = { id, src, amp, tone, pan, send, base, opts, started: now, ends: now + buffer.duration / src.playbackRate.value };
    src.onended = () => this.release(voice);
    src.start(now);
    this.voices.push(voice);
    if (def.duck) {
      // A far-away shot barely moves the music; one next door clears the room.
      const presence = Math.min(1, base * (p?.gain ?? 1) * 1.3);
      this.mixer.duck(def.duck[0] * presence, def.duck[1]);
    }
  }

  /** Long sounds keep their place in the world while the listener walks. */
  update(): void {
    const t = this.ctx.currentTime;
    for (const v of this.voices) {
      if (!v.opts.at || !v.pan || !v.tone || t - v.started < 0.15) continue;
      const def = SFX[v.id];
      const p = place(this.ear, v.opts.at, def.near, def.far, v.opts.muffled ?? false);
      v.pan.pan.setTargetAtTime(p.pan, t, 0.06);
      v.amp.gain.setTargetAtTime(v.base * p.gain, t, 0.06);
      v.tone.frequency.setTargetAtTime(p.cutoff, t, 0.06);
    }
  }

  private makeRoom(id: SfxId, now: number): void {
    const same = this.voices.filter((v) => v.id === id);
    if (same.length >= SFX[id].poly) this.steal(same[0]!, now);
    if (this.voices.length >= MAX_VOICES) {
      let victim = this.voices[0]!;
      for (const v of this.voices) if (SFX[v.id].priority < SFX[victim.id].priority) victim = v;
      this.steal(victim, now);
    }
  }
  private steal(v: Voice, now: number): void {
    v.amp.gain.cancelScheduledValues(now);
    v.amp.gain.setTargetAtTime(0, now, 0.012);
    v.src.stop(now + 0.08);
    this.voices = this.voices.filter((x) => x !== v);
  }
  private reap(now: number): void {
    this.voices = this.voices.filter((v) => v.ends > now - 0.5);
  }
  private release(v: Voice): void {
    v.src.disconnect();
    for (const n of [v.tone, v.amp, v.pan, v.send]) n?.disconnect();
    this.voices = this.voices.filter((x) => x !== v);
  }
  stopAll(): void {
    for (const v of [...this.voices]) this.steal(v, this.ctx.currentTime);
  }
}
const weight = (id: SfxId): number => (id.startsWith('ui') ? 0 : id.startsWith('step') ? 1 : id.startsWith('door') || id === 'notify' ? 2 : 3);
