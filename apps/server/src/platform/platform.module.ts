import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { CONFIG, type AppConfig } from '../common/config.js';
import { createLog } from '../common/logger.js';
import { MaselCorpPlatform } from './maselcorp.platform.js';
import { NoPlatform } from './none.platform.js';
import { PLATFORM, type Platform } from './platform.js';

@Global()
@Module({
  providers: [{
    provide: PLATFORM,
    inject: [CONFIG],
    useFactory: (config: AppConfig): Platform => {
      createLog('platform').info(config.platform ? 'MaselCorp Games integration enabled' : 'standalone: no platform configured');
      return config.platform ? new MaselCorpPlatform(config.platform) : new NoPlatform();
    },
  }],
  exports: [PLATFORM],
})
export class PlatformModule implements OnApplicationShutdown {
  constructor(@Inject(PLATFORM) private readonly platform: Platform) {}
  onApplicationShutdown(): void {
    this.platform.close();
  }
}
