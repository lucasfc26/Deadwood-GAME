import { loadConfig } from './common/config.js';
import { createLog } from './common/logger.js';
import { CATALOGUE } from './persistence/persistence.module.js';
import { PrismaStore } from './persistence/prisma.store.js';

/** `pnpm --filter @deadwood/server prisma:seed`: fills the catalogue tables. The server does the same at boot. */
const log = createLog('seed');
const { databaseUrl } = loadConfig();
if (!databaseUrl) throw new Error('DATABASE_URL is required to seed');
const store = new PrismaStore(databaseUrl);
await store.syncCatalogue(CATALOGUE);
await store.close();
log.info('catalogue synchronised', {
  cosmetics: CATALOGUE.cosmetics.length, roles: CATALOGUE.roles.length, achievements: CATALOGUE.achievements.length,
});
