import type { Kv } from './kv.js';

export class MemoryKv implements Kv {
  readonly kind = 'memory';
  private readonly data = new Map<string, { value: string; expires: number }>();
  private readonly sweeper = setInterval(() => this.sweep(), 60_000).unref();

  private live(key: string): { value: string; expires: number } | null {
    const entry = this.data.get(key);
    if (!entry) return null;
    if (entry.expires > Date.now()) return entry;
    this.data.delete(key);
    return null;
  }
  private sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.data) if (entry.expires <= now) this.data.delete(key);
  }

  async get(key: string): Promise<string | null> {
    return this.live(key)?.value ?? null;
  }
  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.data.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
  }
  async setNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (this.live(key)) return false;
    this.data.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
    return true;
  }
  async del(...keys: string[]): Promise<void> {
    for (const key of keys) this.data.delete(key);
  }
  async incr(key: string, ttlSeconds: number): Promise<number> {
    const entry = this.live(key);
    const count = Number(entry?.value ?? 0) + 1;
    this.data.set(key, { value: String(count), expires: entry?.expires ?? Date.now() + ttlSeconds * 1000 });
    return count;
  }
  async ping(): Promise<boolean> {
    return true;
  }
  async close(): Promise<void> {
    clearInterval(this.sweeper);
  }
}
