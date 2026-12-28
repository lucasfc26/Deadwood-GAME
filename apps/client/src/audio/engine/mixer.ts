import { dbToGain } from '../dsp/core';
import type { Bank } from './bank';
import { sliderToGain } from './spatial';

export interface Volumes {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
}
const LIMIT_DB = -4;
const RATIO = 20;

/** Rounds what little gets past the limiter. Straight line up to 0.8, asymptote below full scale. */
function ceilingCurve(): Float32Array<ArrayBuffer> {
  const n = 8193;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 4;
    const a = Math.abs(x);
    c[i] = a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17));
  }
  return c;
}

/**
 *   music  -> duck -> music volume ----------------+
 *   effects ---------> sfx volume -----------------+-> master -> DC filter -> limiter -> ceiling -> out
 *   ambience --------> ambience volume ------------+
 *   *Send  -> same volumes -> hall / street / room convolvers -+
 */
export class Mixer {
  readonly music: GainNode;
  readonly musicSend: GainNode;
  readonly sfx: GainNode;
  readonly sfxSend: GainNode;
  readonly ambience: GainNode;
  readonly ambienceSend: GainNode;
  readonly master: GainNode;
  readonly out: AudioNode;
  /** Reverbs loaded. Dry sound works before that. */
  readonly ready: Promise<void>;
  private readonly duckDry: GainNode;
  private readonly duckWet: GainNode;
  private readonly diegetic: GainNode[];
  private readonly street: GainNode;
  private readonly room: GainNode;
  private duckUntil = 0;
  private duckGain = 1;

  constructor(readonly ctx: BaseAudioContext, bank: Bank, destination: AudioNode = ctx.destination) {
    const g = (v = 1): GainNode => new GainNode(ctx, { gain: v });
    this.master = g(0);
    const dc = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 24, Q: 0.6 });
    const limiter = new DynamicsCompressorNode(ctx, { threshold: LIMIT_DB, ratio: RATIO, knee: 0, attack: 0.002, release: 0.16 });
    // Browsers add make-up gain to the compressor by specification; this takes it back so levels stay honest.
    const makeup = 0.6 * (-LIMIT_DB + LIMIT_DB / RATIO);
    const undo = g(dbToGain(-makeup) / 4);
    const ceiling = new WaveShaperNode(ctx, { curve: ceilingCurve() });
    this.master.connect(dc).connect(limiter).connect(undo).connect(ceiling).connect(destination);
    this.out = ceiling;

    this.music = g(0);
    this.musicSend = g(0);
    this.sfx = g(0);
    this.sfxSend = g(0);
    this.ambience = g(0);
    this.ambienceSend = g(0);
    this.duckDry = g();
    this.duckWet = g();
    this.diegetic = [g(), g()];
    this.duckDry.connect(this.diegetic[0]!).connect(this.music).connect(this.master);
    this.duckWet.connect(this.diegetic[1]!).connect(this.musicSend);
    this.sfx.connect(this.master);
    this.ambience.connect(this.master);

    this.street = g(1);
    this.room = g(0);
    for (const s of [this.sfxSend, this.ambienceSend]) {
      // Rumble in the tail only makes mud: wooden facades do not return it anyway.
      const lean = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 150, Q: 0.6 });
      s.connect(lean);
      lean.connect(this.street);
      lean.connect(this.room);
    }
    const reverb = (id: 'hall' | 'street' | 'room', input: AudioNode): Promise<void> =>
      bank.request({ kind: 'space', id }, 1).then((buffer) => {
        const c = new ConvolverNode(ctx, { disableNormalization: true });
        c.buffer = buffer;
        input.connect(c).connect(this.master);
      });
    this.ready = Promise.all([reverb('hall', this.musicSend.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 170, Q: 0.5 }))), reverb('street', this.street), reverb('room', this.room)]).then(() => undefined);
  }
  /** Where the score plugs in: before ducking. */
  get musicIn(): { dry: AudioNode; wet: AudioNode } {
    return { dry: this.duckDry, wet: this.duckWet };
  }

  setVolumes(v: Volumes, glide = 0.04): void {
    const t = this.ctx.currentTime;
    const set = (n: GainNode, value: number): void => {
      n.gain.cancelScheduledValues(t);
      if (glide === 0) n.gain.value = value;
      else n.gain.setTargetAtTime(value, t, glide);
    };
    set(this.master, sliderToGain(v.master));
    for (const n of [this.music, this.musicSend]) set(n, sliderToGain(v.music));
    for (const n of [this.sfx, this.sfxSend]) set(n, sliderToGain(v.sfx));
    for (const n of [this.ambience, this.ambienceSend]) set(n, sliderToGain(v.ambience));
  }

  /** The score steps back for an important cue. Overlapping cues keep the deepest dip and the latest end. */
  duck(db: number, hold: number, at = this.ctx.currentTime): void {
    const active = at < this.duckUntil;
    this.duckGain = active ? Math.min(this.duckGain, dbToGain(db)) : dbToGain(db);
    this.duckUntil = Math.max(this.duckUntil, at + hold);
    for (const n of [this.duckDry, this.duckWet]) {
      n.gain.cancelScheduledValues(at);
      n.gain.setTargetAtTime(this.duckGain, at, 0.045);
      n.gain.setTargetAtTime(1, this.duckUntil, 0.7);
    }
  }

  /** 0 = the score has the stage; 1 = the saloon piano has it. Two tunes in two keys must not fight. */
  setDiegetic(amount: number): void {
    for (const n of this.diegetic) n.gain.setTargetAtTime(1 - 0.85 * amount, this.ctx.currentTime, 0.6);
  }

  setIndoors(indoors: boolean): void {
    const t = this.ctx.currentTime;
    this.street.gain.setTargetAtTime(indoors ? 0.12 : 1, t, 0.12);
    this.room.gain.setTargetAtTime(indoors ? 0.9 : 0, t, 0.12);
  }
}
