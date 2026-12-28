import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { AppConfig } from './common/config.js';
import { ApiExceptionFilter, originGuard, requestLog } from './common/http.js';
import { NestLogBridge } from './common/logger.js';
import { DeadwoodIoAdapter } from './websocket/io.adapter.js';

/** Applies everything main.ts and the integration tests must share. */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.setGlobalPrefix('api');
  // The API only serves JSON; the page and its Content-Security-Policy belong to Nginx.
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use(requestLog);
  app.use(originGuard(config));
  app.useBodyParser('json', { limit: '16kb' });
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useWebSocketAdapter(new DeadwoodIoAdapter(app, config));
}

export async function createServer(config: AppConfig): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), { logger: new NestLogBridge(), bodyParser: false });
  configureApp(app, config);
  return app;
}
