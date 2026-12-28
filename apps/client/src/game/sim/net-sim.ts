import { Rng } from '@deadwood/shared';

/** Unreliable one-way link driven by a virtual clock. Used by the unit tests and the dev page, never in the game. */
export interface LinkConditions {
  latencyMs: number;
  jitterMs: number;
  /** 0..1 */
  loss: number;
  /** When false, packets keep their order like TCP does (late ones hold back the rest). */
  reorder: boolean;
}

export class Link<T> {
  private readonly queue: { at: number; payload: T }[] = [];
  private lastAt = 0;

  constructor(public conditions: LinkConditions, private readonly rng: Rng) {}

  send(now: number, payload: T): void {
    const c = this.conditions;
    if (this.rng.chance(c.loss)) return;
    let at = now + c.latencyMs + this.rng.next() * c.jitterMs;
    if (!c.reorder) at = Math.max(at, this.lastAt);
    this.lastAt = Math.max(this.lastAt, at);
    let i = this.queue.length;
    while (i > 0 && this.queue[i - 1]!.at > at) i--;
    this.queue.splice(i, 0, { at, payload });
  }

  deliver(now: number, receive: (payload: T, at: number) => void): void {
    while (this.queue.length > 0 && this.queue[0]!.at <= now) {
      const p = this.queue.shift()!;
      receive(p.payload, p.at);
    }
  }
}
