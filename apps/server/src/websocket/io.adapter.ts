import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';
import { isOriginAllowed, type AppConfig } from '../common/config.js';
import { SOCKET_LIMITS } from './limits.js';

export class DeadwoodIoAdapter extends IoAdapter {
  constructor(app: INestApplicationContext, private readonly config: AppConfig) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    return super.createIOServer(port, {
      ...options,
      serveClient: false,
      maxHttpBufferSize: SOCKET_LIMITS.maxMessageBytes,
      pingInterval: 10_000,
      pingTimeout: 8_000,
      connectTimeout: 10_000,
      // Same-origin in development (Vite proxy) and production (Nginx), so there is no CORS to grant.
      allowRequest: (req, callback) => {
        const allowed = isOriginAllowed(this.config, req.headers.origin);
        callback(allowed ? null : 'origin not allowed', allowed);
      },
      // game:start and game:result shrink several times; snapshots opt out (see ConnectionsService.sendVolatile).
      perMessageDeflate: { threshold: 2048, serverNoContextTakeover: true, clientNoContextTakeover: true },
    } as ServerOptions) as Server;
  }
}
