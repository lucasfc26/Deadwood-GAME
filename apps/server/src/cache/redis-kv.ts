import { Redis } from 'ioredis';
import { createLog } from '../common/logger.js';
import type { Kv } from './kv.js';

const log = createLog('redis');
const PREFIX = 'dw:';

export class RedisKv implements Kv {
  readonly kind = 'redis';
  private readonly client: Redis;
  private down = false;

  constructor(url: string) {
    this.client = new Redis(url, {
      keyPrefix: PREFIX,
      maxRetriesPerRequest: 2,
      retryStrategy: (attempt) => Math.min(attempt * 200, 3000),
    });
    // Log transitions, not every failed attempt.
    this.client.on('error', (err: Error) => {
      if (!this.down) log.error('redis unavailable', { err });
      this.down = true;
    });
    this.client.on('ready', () => {
      log.info(this.down ? 'redis is back' : 'redis connected');
      this.down = false;
    });
  }

  get(key: string): Promise<string | null> {
    return this.client.get(key);
  }
  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }
  async setNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    return (await this.client.set(key, value, 'EX', ttlSeconds, 'NX')) === 'OK';
  }
  async del(...keys: string[]): Promise<void> {
    if (keys.length > 0) await this.client.del(...keys);
  }
  async incr(key: string, ttlSeconds: number): Promise<number> {
    // SET NX + INCR in one transaction: the counter can never be left without an expiry.
    const results = await this.client.multi().set(key, '0', 'EX', ttlSeconds, 'NX').incr(key).exec();
    return Number(results?.[1]?.[1] ?? 0);
  }
  async ping(): Promise<boolean> {
    if (this.client.status !== 'ready') return false;
    return (await this.client.ping()) === 'PONG';
  }
  async close(): Promise<void> {
    await this.client.quit().catch(() => this.client.disconnect());
  }
}
