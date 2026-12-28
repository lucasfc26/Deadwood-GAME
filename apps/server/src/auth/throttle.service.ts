import { Inject, Injectable } from '@nestjs/common';
import { KV, type Kv } from '../cache/kv.js';
import { CONFIG, type AppConfig } from '../common/config.js';
import { AppError } from '../common/errors.js';

@Injectable()
export class ThrottleService {
  constructor(@Inject(KV) private readonly kv: Kv, @Inject(CONFIG) private readonly config: AppConfig) {}

  /** Throws 429 once `subject` goes over `limit` hits per window. */
  async hit(bucket: string, subject: string, limit: number, windowSeconds: number): Promise<void> {
    const count = await this.kv.incr(`rate:${bucket}:${subject}`, windowSeconds);
    if (count > limit * this.config.authRateMultiplier) throw new AppError(429, 'error.rate_limited');
  }
}
