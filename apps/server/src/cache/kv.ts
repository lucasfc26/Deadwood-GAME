/**
 * Short-lived shared state: sessions, socket tokens and login throttling. Backed by Redis, or by this process'
 * memory in development.
 */
export interface Kv {
  readonly kind: 'redis' | 'memory';
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Sets only when absent; true when this call created the key. */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(...keys: string[]): Promise<void>;
  /** Fixed-window counter: the TTL starts at the first hit. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}
/** DI token. */
export const KV = Symbol('KV');
