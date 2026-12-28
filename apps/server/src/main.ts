import 'reflect-metadata';
import { loadConfig } from './common/config.js';
import { configureLogger, createLog } from './common/logger.js';
import { warmUp } from './game/engine.js';
import { createServer } from './server.js';

const log = createLog('main');

process.on('unhandledRejection', (err) => log.error('unhandled rejection', { err }));
process.on('uncaughtException', (err) => {
  // The state of the process is unknown from here on; the supervisor starts a clean one.
  log.error('uncaught exception', { err });
  process.exit(1);
});

try {
  const config = loadConfig();
  configureLogger({ level: config.logLevel, format: config.logFormat });
  const app = await createServer(config);
  app.enableShutdownHooks();
  warmUp();
  await app.listen(config.port, config.host);
  log.info('DEADWOOD server listening', { port: config.port, env: config.env });
} catch (err) {
  log.error('startup failed', { err });
  process.exit(1);
}
