import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { CONFIG, type AppConfig } from '../common/config.js';
import { createLog } from '../common/logger.js';
import { KV, type Kv } from './kv.js';
import { MemoryKv } from './memory-kv.js';
import { RedisKv } from './redis-kv.js';

@Global()
@Module({
  providers: [{
    provide: KV,
    inject: [CONFIG],
    useFactory: (config: AppConfig): Kv => {
      if (config.redisUrl) return new RedisKv(config.redisUrl);
      createLog('cache').warn('REDIS_URL is not set: sessions live in memory and are lost on restart (development only)');
      return new MemoryKv();
    },
  }],
  exports: [KV],
})
export class CacheModule implements OnApplicationShutdown {
  constructor(@Inject(KV) private readonly kv: Kv) {}
  async onApplicationShutdown(): Promise<void> {
    await this.kv.close();
  }
}
