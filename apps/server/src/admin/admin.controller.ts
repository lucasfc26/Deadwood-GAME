import {
  Controller, Get, Inject, Injectable, Module, Param, Query, UseGuards, type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { ThrottleService } from '../auth/throttle.service.js';
import { CONFIG, type AppConfig } from '../common/config.js';
import { safeEqual } from '../common/crypto.js';
import { AppError } from '../common/errors.js';
import { ZodPipe } from '../common/http.js';
import { createLog } from '../common/logger.js';
import { GameModule } from '../game/game.module.js';
import { GameService, type MatchOverview } from '../game/game.service.js';
import { MatchRecorderService } from '../game/match-recorder.service.js';
import { STORE, type AuditRow, type MatchDetail, type MatchSummary, type Store } from '../persistence/store.js';
import { RoomsModule } from '../rooms/rooms.module.js';
import { RoomsService } from '../rooms/rooms.service.js';
import { ConnectionsModule } from '../websocket/connections.module.js';
import { ConnectionsService } from '../websocket/connections.service.js';

const log = createLog('admin');

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: AppConfig, @Inject(ThrottleService) private readonly throttle: ThrottleService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    // Without a token configured the whole surface does not exist.
    if (!this.config.adminToken) throw new AppError(404, 'error.not_found');
    const given = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    if (!safeEqual(given, this.config.adminToken)) {
      await this.throttle.hit('admin', req.ip ?? '', 10, 60);
      log.warn('refused', { ip: req.ip, path: req.path });
      throw new AppError(401, 'error.unauthorized');
    }
    log.info('access', { ip: req.ip, path: req.path });
    return true;
  }
}

const MatchId = z.uuid();
const MatchesQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), before: z.coerce.date().optional() });
const AuditQuery = z.object({ limit: z.coerce.number().int().min(1).max(5000).default(1000), after: z.coerce.number().int().min(-1).default(-1) });

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(GameService) private readonly game: GameService,
    @Inject(MatchRecorderService) private readonly recorder: MatchRecorderService,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
  ) {}

  @Get('metrics')
  metrics(): { online: number; rooms: number; unsavedMatches: number; memoryMb: number; matches: MatchOverview[] } {
    return {
      online: this.connections.size, rooms: this.rooms.count, unsavedMatches: this.recorder.backlog,
      memoryMb: Math.round(process.memoryUsage.rss() / 1_048_576), matches: this.game.overview(),
    };
  }
  @Get('rooms')
  listRooms(): ReturnType<RoomsService['overview']> {
    return this.rooms.overview();
  }
  @Get('matches')
  matches(@Query(new ZodPipe(MatchesQuery)) query: z.output<typeof MatchesQuery>): Promise<MatchSummary[]> {
    return this.store.matches(query.limit, query.before);
  }
  @Get('matches/:id')
  async match(@Param('id', new ZodPipe(MatchId)) id: string): Promise<MatchDetail> {
    const match = await this.store.match(id);
    if (!match) throw new AppError(404, 'error.not_found');
    return match;
  }
  /** Pages with ?after=<last seq>. */
  @Get('matches/:id/audit')
  audit(@Param('id', new ZodPipe(MatchId)) id: string, @Query(new ZodPipe(AuditQuery)) query: z.output<typeof AuditQuery>): Promise<AuditRow[]> {
    return this.store.audit(id, query.after, query.limit);
  }
}

@Module({ imports: [RoomsModule, GameModule, ConnectionsModule], controllers: [AdminController], providers: [AdminGuard] })
export class AdminModule {}
