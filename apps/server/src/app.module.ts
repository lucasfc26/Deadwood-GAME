import { Module, type DynamicModule } from '@nestjs/common';
import { ProfileModule } from './accounts/profile.module.js';
import { AdminModule } from './admin/admin.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { SessionsModule } from './auth/sessions.module.js';
import { CacheModule } from './cache/cache.module.js';
import { CONFIG, type AppConfig } from './common/config.js';
import { HealthModule } from './health/health.controller.js';
import { PersistenceModule } from './persistence/persistence.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { RoomsModule } from './rooms/rooms.module.js';
import { WebsocketModule } from './websocket/websocket.module.js';

@Module({})
class ConfigModule {}

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        { module: ConfigModule, global: true, providers: [{ provide: CONFIG, useValue: config }], exports: [CONFIG] },
        CacheModule, PersistenceModule, PlatformModule, SessionsModule,
        AuthModule, ProfileModule, RoomsModule, WebsocketModule, HealthModule, AdminModule,
      ],
    };
  }
}
