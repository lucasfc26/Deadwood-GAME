import { Controller, Get, Inject, Module, Res } from '@nestjs/common';
import type { Response } from 'express';
import { KV, type Kv } from '../cache/kv.js';
import { STORE, type Store } from '../persistence/store.js';

/** A probe must answer even when the thing it probes hangs. */
async function check(probe: () => Promise<boolean>): Promise<boolean> {
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000).unref());
  return Promise.race([probe().catch(() => false), timeout]);
}

@Controller('health')
export class HealthController {
  constructor(@Inject(STORE) private readonly store: Store, @Inject(KV) private readonly kv: Kv) {}

  /** Liveness: the process answers. */
  @Get()
  live(): { status: 'ok'; uptime: number } {
    return { status: 'ok', uptime: Math.round(process.uptime()) };
  }

  /** Readiness: its dependencies answer too. */
  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response): Promise<{ status: 'ready' | 'degraded'; checks: Record<string, string> }> {
    const [db, kv] = await Promise.all([check(() => this.store.ping()), check(() => this.kv.ping())]);
    if (!db || !kv) res.status(503);
    return {
      status: db && kv ? 'ready' : 'degraded',
      checks: { store: `${this.store.kind}:${db ? 'up' : 'down'}`, cache: `${this.kv.kind}:${kv ? 'up' : 'down'}` },
    };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
