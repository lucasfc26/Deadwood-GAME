import { bake, jobKey, type BakeReply, type BakeRequest, type Job } from './bake';

/** Lower goes first. */
export type Urgency = 0 | 1 | 2 | 3;
interface Pending {
  job: Job;
  key: string;
  urgency: Urgency;
  promise: Promise<AudioBuffer>;
  resolve(b: AudioBuffer): void;
  sent: boolean;
}

/**
 * Lazily printed sounds. A worker does the synthesis; if it cannot start (strict CSP, old browser), jobs run on the
 * main thread one per task. Notes are a least-recently-used cache; effects and beds stay, since they are few.
 */
export class Bank {
  private readonly ready = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Pending>();
  private worker: Worker | null = null;
  private inFlight = 0;
  private noteBytes = 0;
  private dead = false;
  private mainThreadQueued = false;

  constructor(private readonly ctx: BaseAudioContext, private readonly noteBudget = 72 * 1024 * 1024, useWorker = true) {
    if (!useWorker) return;
    try {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'deadwood-audio' });
      this.worker.onmessage = (e: MessageEvent<BakeReply>) => {
        this.inFlight--;
        this.finish(e.data.key, e.data.channels);
        this.pump();
      };
      this.worker.onerror = () => this.fallBack();
    } catch {
      this.worker = null;
    }
  }

  get size(): { buffers: number; waiting: number; noteMb: number } {
    return { buffers: this.ready.size, waiting: this.pending.size, noteMb: this.noteBytes / 1048576 };
  }

  get(job: Job): AudioBuffer | undefined {
    const key = jobKey(job);
    const b = this.ready.get(key);
    if (b && job.kind === 'note') {
      // Re-insert: Map order is the recency order.
      this.ready.delete(key);
      this.ready.set(key, b);
    }
    return b;
  }

  request(job: Job, urgency: Urgency): Promise<AudioBuffer> {
    const done = this.get(job);
    if (done) return Promise.resolve(done);
    const key = jobKey(job);
    const known = this.pending.get(key);
    if (known) {
      if (urgency < known.urgency) known.urgency = urgency;
      return known.promise;
    }
    let resolve: (b: AudioBuffer) => void = () => {};
    const promise = new Promise<AudioBuffer>((r) => (resolve = r));
    this.pending.set(key, { job, key, urgency, promise, resolve, sent: false });
    this.pump();
    return promise;
  }

  private nextJob(): Pending | null {
    let best: Pending | null = null;
    for (const p of this.pending.values()) if (!p.sent && (!best || p.urgency < best.urgency)) best = p;
    return best;
  }

  private pump(): void {
    if (this.dead) return;
    if (this.worker) {
      // Two at a time: the worker never idles, yet an urgent sound never waits behind a long queue.
      while (this.inFlight < 2) {
        const p = this.nextJob();
        if (!p) return;
        p.sent = true;
        this.inFlight++;
        const msg: BakeRequest = { key: p.key, job: p.job, rate: this.ctx.sampleRate };
        this.worker.postMessage(msg);
      }
    } else if (!this.mainThreadQueued && this.pending.size > 0) {
      this.mainThreadQueued = true;
      setTimeout(() => {
        this.mainThreadQueued = false;
        const p = this.dead ? null : this.nextJob();
        if (!p) return;
        this.finish(p.key, bake(p.job, this.ctx.sampleRate));
        this.pump();
      }, 4);
    }
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    this.inFlight = 0;
    for (const p of this.pending.values()) p.sent = false;
    this.pump();
  }

  private finish(key: string, channels: Float32Array[]): void {
    const p = this.pending.get(key);
    if (!p || this.dead) return;
    this.pending.delete(key);
    const buffer = this.ctx.createBuffer(channels.length, channels[0]!.length, this.ctx.sampleRate);
    channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    this.ready.set(key, buffer);
    if (p.job.kind === 'note') {
      this.noteBytes += buffer.length * 4;
      this.evict();
    }
    p.resolve(buffer);
  }

  private evict(): void {
    if (this.noteBytes <= this.noteBudget) return;
    for (const [key, b] of this.ready) {
      if (!key.includes(':')) continue;
      this.ready.delete(key);
      this.noteBytes -= b.length * 4;
      if (this.noteBytes <= this.noteBudget * 0.85) return;
    }
  }

  dispose(): void {
    this.dead = true;
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
    this.ready.clear();
  }
}
