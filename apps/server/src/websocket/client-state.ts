import type { Ack, ClientEvent } from '@deadwood/protocol';
import { TokenBucket } from '../common/token-bucket.js';
import { EVENT_RATES, SOCKET_LIMITS } from './limits.js';

/** Per-user protection state: rate limits, strikes and the answers given to recent nonces. */
export class ClientState {
  lastSeen: number;
  private readonly buckets = new Map<ClientEvent, TokenBucket>();
  private readonly strikes: TokenBucket;
  private readonly answers = new Map<string, { at: number; answer: Promise<Ack<unknown>> }>();

  constructor(now: number) {
    this.lastSeen = now;
    this.strikes = new TokenBucket(SOCKET_LIMITS.strikesForgiven, SOCKET_LIMITS.strikes, now);
  }

  allow(event: ClientEvent, now: number): boolean {
    let bucket = this.buckets.get(event);
    if (!bucket) {
      const [perSecond, burst] = EVENT_RATES[event];
      bucket = new TokenBucket(perSecond, burst, now);
      this.buckets.set(event, bucket);
    }
    return bucket.take(now);
  }
  /** False once the client has misbehaved for long enough to be disconnected. */
  strike(now: number): boolean {
    return this.strikes.take(now);
  }

  /** The answer already given (or being computed) for this nonce. */
  replay(nonce: string, now: number): Promise<Ack<unknown>> | null {
    const known = this.answers.get(nonce);
    return known && now - known.at < SOCKET_LIMITS.nonceTtlMs ? known.answer : null;
  }
  remember(nonce: string, answer: Promise<Ack<unknown>>, now: number): void {
    this.answers.delete(nonce); // re-insert at the end
    this.answers.set(nonce, { at: now, answer });
    if (this.answers.size <= SOCKET_LIMITS.nonceCache) return;
    const oldest = this.answers.keys().next().value;
    if (oldest !== undefined) this.answers.delete(oldest);
  }
}
