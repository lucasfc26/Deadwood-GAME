import { Global, Inject, Module, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ACHIEVEMENTS, COSMETICS, ROLES } from '@deadwood/game-data';
import { CONFIG, type AppConfig } from '../common/config.js';
import { createLog } from '../common/logger.js';
import { MemoryStore } from './memory.store.js';
import { PrismaStore, type Catalogue } from './prisma.store.js';
import { STORE, type Store } from './store.js';

const log = createLog('persistence');
export const CATALOGUE: Catalogue = { cosmetics: COSMETICS, roles: ROLES, achievements: ACHIEVEMENTS };

@Global()
@Module({
  providers: [{
    provide: STORE,
    inject: [CONFIG],
    useFactory: (config: AppConfig): Store => {
      if (config.databaseUrl) return new PrismaStore(config.databaseUrl);
      log.warn('DATABASE_URL is not set: accounts and history live in memory and are lost on restart (development only)');
      return new MemoryStore();
    },
  }],
  exports: [STORE],
})
export class PersistenceModule implements OnModuleInit, OnApplicationShutdown {
  constructor(@Inject(STORE) private readonly store: Store) {}

  /** Matches reference roles and items by foreign key, so a server never runs with an outdated catalogue. */
  async onModuleInit(): Promise<void> {
    if (!(this.store instanceof PrismaStore)) return;
    await this.store.syncCatalogue(CATALOGUE);
    log.info('database ready, catalogue synchronised');
  }
  async onApplicationShutdown(): Promise<void> {
    await this.store.close();
  }
}
