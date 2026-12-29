import type { Weather } from '@deadwood/shared';
import { CREATURE_TAKES, type BedId, type CreatureId } from '../dsp/ambience';
import { dbToGain } from '../dsp/core';
import { Composer } from '../score/composer';
import type { Bank } from './bank';
import type { Mixer } from './mixer';
import { Deck } from './music';
import { OPEN } from './spatial';

export interface Scene {
  night: boolean;
  indoors: boolean;
  weather: Weather;
  storm: boolean;
  /** 0..1 */
  nearSaloon: number;
}
const OFF = -120;

/** Level in dB of every bed for a scene. Pure, so the balance can be read and tested in one place. */
export function bedLevels(s: Scene): Record<BedId, number> {
  const rain = s.weather === 'rain' && !s.storm;
  const windy = { clear: -12, windy: -5, dusty: -7, rain: -10, snow: -3 }[s.weather];
  const calm = !rain && !s.storm && s.weather !== 'snow';
  const near = Math.min(1, Math.max(0, s.nearSaloon));
  return {
    wind: s.storm ? -7 : windy + (s.night ? -1 : 0),
    sand: s.storm ? -3 : s.weather === 'dusty' ? -13 : OFF,
    rain: rain ? -4 : OFF,
    roof: rain && s.indoors ? -7 : OFF,
    crickets: s.night && calm && s.weather !== 'windy' ? -10 : s.night && calm ? -15 : OFF,
    heat: !s.night && calm && s.weather === 'clear' ? -15 : OFF,
    murmur: near > 0.02 ? 20 * Math.log10(near) + (s.indoors ? -4 : -10) + (s.night ? -2 : 0) : OFF,
    room: s.indoors ? -11 : OFF,
  };
}

interface Visitor {
  id: CreatureId;
  /** Seconds between visits. */
  every: readonly [number, number];
  db: number;
  wet: number;
  when(s: Scene): boolean;
}
const outside = (s: Scene): boolean => !s.storm && s.weather !== 'rain' && s.weather !== 'snow';
const VISITORS: readonly Visitor[] = [
  { id: 'coyote', every: [38, 95], db: -9, wet: 1.2, when: (s) => s.night && outside(s) },
  { id: 'owl', every: [22, 60], db: -9, wet: 0.7, when: (s) => s.night && outside(s) },
  { id: 'dog', every: [45, 120], db: -12, wet: 1, when: (s) => outside(s) },
  { id: 'hawk', every: [35, 95], db: -10, wet: 1, when: (s) => !s.night && outside(s) },
  { id: 'crow', every: [30, 85], db: -11, wet: 0.6, when: (s) => !s.night && outside(s) },
  { id: 'horse', every: [32, 90], db: -8, wet: 0.5, when: (s) => !s.night && !s.storm },
  { id: 'sign', every: [16, 45], db: -12, wet: 0.4, when: (s) => s.weather === 'windy' || s.weather === 'dusty' || s.weather === 'snow' || s.storm },
  { id: 'fly', every: [28, 80], db: -14, wet: 0.05, when: (s) => !s.night && outside(s) },
  { id: 'creak', every: [14, 40], db: -9, wet: 0.4, when: (s) => s.indoors },
  { id: 'chair', every: [18, 50], db: -11, wet: 0.3, when: (s) => s.indoors && s.nearSaloon > 0.4 },
];

interface Bed {
  src: AudioBufferSourceNode;
  gain: GainNode;
  quietSince: number;
}

/** The town breathing: loops that never sound like loops, and rare visitors. */
export class AmbiencePlayer {
  /** null until the game says where we are: a menu has no weather. */
  private scene: Scene | null = null;
  private readonly beds = new Map<BedId, Bed>();
  private readonly asked = new Set<BedId>();
  /** Everything outdoors goes through one wall. */
  private readonly wall: BiquadFilterNode;
  private readonly wallGain: GainNode;
  private readonly saloonTone: BiquadFilterNode;
  private readonly saloonGain: GainNode;
  private readonly saloonSend: GainNode;
  private piano: Deck | null = null;
  private pianoQuietSince = 0;
  private pianoVisits = 0;
  private readonly nextVisit = new Map<CreatureId, number>();
  private gustAt = 0;
  private disposed = false;

  constructor(private readonly ctx: BaseAudioContext, private readonly bank: Bank, private readonly mixer: Mixer, private readonly seed: string) {
    this.wall = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: OPEN, Q: 0.3 });
    this.wallGain = new GainNode(ctx);
    this.wall.connect(this.wallGain).connect(mixer.ambience);
    this.saloonTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 700, Q: 0.3 });
    this.saloonGain = new GainNode(ctx, { gain: 0 });
    this.saloonSend = new GainNode(ctx, { gain: 0.35 });
    this.saloonTone.connect(this.saloonGain).connect(mixer.ambience);
    this.saloonGain.connect(this.saloonSend).connect(mixer.ambienceSend);
  }

  get status(): { beds: string[]; piano: boolean } {
    return { beds: [...this.beds.keys()], piano: this.piano !== null };
  }

  set(scene: Scene): void {
    const prev = this.scene;
    const same = prev && prev.night === scene.night && prev.indoors === scene.indoors && prev.weather === scene.weather && prev.storm === scene.storm && Math.abs(prev.nearSaloon - scene.nearSaloon) < 0.015;
    if (same) return;
    this.scene = { ...scene };
    const t = this.ctx.currentTime;
    if (!prev || prev.indoors !== scene.indoors) {
      this.wall.frequency.setTargetAtTime(scene.indoors ? 520 : OPEN, t, 0.1);
      this.wallGain.gain.setTargetAtTime(scene.indoors ? 0.5 : 1, t, 0.12);
      this.mixer.setIndoors(scene.indoors);
    }
    const near = Math.min(1, Math.max(0, scene.nearSaloon));
    // From the street the piano comes through the batwing doors; inside it is bright and close.
    const inside = scene.indoors ? near : near * 0.35;
    this.saloonTone.frequency.setTargetAtTime(500 * 24 ** inside, t, 0.2);
    this.saloonGain.gain.setTargetAtTime(near ** 1.3 * (scene.indoors ? 0.55 : 0.4), t, 0.25);
    this.mixer.setDiegetic(near ** 0.8);
    if (prev?.night && !scene.night && !scene.storm) this.nextVisit.set('rooster', t + 1.5 + Math.random() * 3);
    this.balance(prev ? 0.9 : 1.6);
  }

  /** Nobody is in the town any more: everything fades and the visitors stay home. */
  clear(): void {
    if (!this.scene) return;
    this.scene = null;
    this.nextVisit.clear();
    const t = this.ctx.currentTime;
    for (const bed of this.beds.values()) {
      bed.gain.gain.setTargetAtTime(0, t, 0.7);
      bed.quietSince = Math.min(bed.quietSince, t);
    }
    this.saloonGain.gain.setTargetAtTime(0, t, 0.5);
    this.mixer.setDiegetic(0);
    this.mixer.setIndoors(false);
  }

  private balance(glide: number): void {
    if (!this.scene) return;
    const t = this.ctx.currentTime;
    const levels = bedLevels(this.scene);
    for (const id of Object.keys(levels) as BedId[]) {
      const db = levels[id];
      const bed = this.beds.get(id);
      if (bed) {
        bed.gain.gain.setTargetAtTime(db <= OFF ? 0 : dbToGain(db), t, glide);
        bed.quietSince = db <= OFF ? Math.min(bed.quietSince, t) : Infinity;
      } else if (db > OFF) this.open(id);
    }
  }

  private open(id: BedId): void {
    if (this.asked.has(id)) return;
    this.asked.add(id);
    void this.bank.request({ kind: 'bed', id }, 2).then((buffer) => {
      this.asked.delete(id);
      if (this.disposed || this.beds.has(id)) return;
      const src = new AudioBufferSourceNode(this.ctx, { buffer, loop: true });
      const gain = new GainNode(this.ctx, { gain: 0 });
      src.connect(gain).connect(id === 'murmur' ? this.saloonTone : id === 'room' || id === 'roof' ? this.mixer.ambience : this.wall);
      src.start(this.ctx.currentTime, Math.random() * buffer.duration);
      this.beds.set(id, { src, gain, quietSince: Infinity });
      this.balance(1.2);
    });
  }

  update(horizon: number): void {
    const s = this.scene;
    const now = this.ctx.currentTime;
    for (const [id, bed] of this.beds) {
      if (now - bed.quietSince > 8) {
        bed.src.stop();
        bed.src.disconnect();
        bed.gain.disconnect();
        this.beds.delete(id);
      }
    }
    this.playPiano(s?.nearSaloon ?? 0, now, horizon);
    if (!s) return;
    if (now >= this.gustAt) {
      // The bed has gusts of its own; this second, slower wave keeps the loop from being recognised.
      this.gustAt = now + 4 + Math.random() * 6;
      const wind = this.beds.get('wind');
      if (wind) {
        wind.gain.gain.setTargetAtTime(dbToGain(bedLevels(s).wind + Math.random() * 7 - 4), now, 2.2);
        wind.src.playbackRate.setTargetAtTime(0.88 + Math.random() * 0.24, now, 3);
      }
    }
    for (const v of VISITORS) {
      if (!v.when(s)) {
        this.nextVisit.delete(v.id);
        continue;
      }
      const due = this.nextVisit.get(v.id);
      const wait = v.every[0] + Math.random() * (v.every[1] - v.every[0]);
      if (due === undefined) this.nextVisit.set(v.id, now + wait * Math.random());
      else if (now >= due) {
        this.nextVisit.set(v.id, now + wait);
        this.visit(v);
      }
    }
    const rooster = this.nextVisit.get('rooster');
    if (rooster !== undefined && now >= rooster) {
      this.nextVisit.delete('rooster');
      if (!s.night) this.visit({ id: 'rooster', db: -9, wet: 0.9 });
    }
  }

  private visit(v: Pick<Visitor, 'id' | 'db' | 'wet'>): void {
    void this.bank.request({ kind: 'creature', id: v.id, take: Math.floor(Math.random() * CREATURE_TAKES) }, 2).then((buffer) => {
      if (this.disposed) return;
      const { ctx } = this;
      const far = Math.random();
      const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 0.94 + Math.random() * 0.12 });
      const tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 7000 - 4500 * far, Q: 0.3 });
      const amp = new GainNode(ctx, { gain: dbToGain(v.db - 6 * far) });
      const from = Math.random() * 1.7 - 0.85;
      const pan = new StereoPannerNode(ctx, { pan: from });
      const send = new GainNode(ctx, { gain: v.wet });
      // Insects cross the room; everything else calls from where it is.
      if (v.id === 'fly') pan.pan.linearRampToValueAtTime(-from, ctx.currentTime + buffer.duration);
      const inside = v.id === 'creak' || v.id === 'chair';
      src.connect(tone).connect(amp).connect(pan);
      pan.connect(inside ? this.mixer.ambience : this.wall);
      pan.connect(send).connect(this.mixer.ambienceSend);
      src.start();
      src.onended = () => [src, tone, amp, pan, send].forEach((n) => n.disconnect());
    });
  }

  private playPiano(near: number, now: number, horizon: number): void {
    const wanted = near > 0.04;
    if (wanted) this.pianoQuietSince = 0;
    else if (this.pianoQuietSince === 0) this.pianoQuietSince = now;
    if (wanted && !this.piano) {
      const deck = new Deck(this.ctx, this.bank, { dry: this.saloonTone, wet: this.mixer.ambienceSend }, new Composer(`${this.seed}/saloon${this.pianoVisits++}`, 'saloon'));
      this.piano = deck;
      void deck.prepare(4).then(() => {
        if (this.piano === deck) deck.start(this.ctx.currentTime + 0.1, 0.8);
      });
    } else if (this.piano && !wanted && now - this.pianoQuietSince > 6) {
      this.piano.dispose();
      this.piano = null;
    }
    this.piano?.pump(horizon);
  }

  dispose(): void {
    this.disposed = true;
    this.piano?.dispose();
    for (const b of this.beds.values()) {
      b.src.stop();
      b.src.disconnect();
    }
    this.beds.clear();
  }
}
