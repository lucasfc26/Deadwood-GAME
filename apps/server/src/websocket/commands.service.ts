import { Inject, Injectable } from '@nestjs/common';
import type { Ack, CLIENT_EVENTS, ClientEvent } from '@deadwood/protocol';
import type { z } from 'zod';
import { cleanText } from '../common/text.js';
import { AppError } from '../common/errors.js';
import { CosmeticsService } from '../cosmetics/cosmetics.service.js';
import { RoomsService } from '../rooms/rooms.service.js';

export interface CommandContext {
  userId: string;
  ip: string;
}
type Parsed<E extends ClientEvent> = z.output<(typeof CLIENT_EVENTS)[E]>;
/** Return an Ack, plain data (wrapped in a successful one) or nothing; throw AppError to refuse. */
export type Handlers = { [E in ClientEvent]: (ctx: CommandContext, data: Parsed<E>) => unknown };

/** What each client event does. By the time a handler runs, its payload is validated and rate-limited. */
@Injectable()
export class CommandsService {
  readonly handlers: Handlers;

  constructor(@Inject(RoomsService) rooms: RoomsService, @Inject(CosmeticsService) cosmetics: CosmeticsService) {
    this.handlers = {
      'player:move': ({ userId }, data) => rooms.matchOf(userId).input(userId, data),
      'gun:aim': ({ userId }, data) => rooms.matchOf(userId).aim(userId, data),
      'gun:reload': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'reload', data }),
      'player:interact': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'interact', data }),
      'player:emote': async ({ userId }, data) => {
        rooms.matchOf(userId);
        await cosmetics.assertGesture(userId, data.cosmeticId);
        return rooms.matchOf(userId).command(userId, { type: 'emote', data });
      },
      'player:reconnect': ({ userId }) => rooms.resync(userId),
      'ability:use': ({ userId }, data) => {
        const text = data.target.text === undefined ? undefined : cleanText(data.target.text);
        if (text === '') throw new AppError(400, 'error.empty_text');
        const target = text === undefined ? data.target : { ...data.target, text };
        return rooms.matchOf(userId).command(userId, { type: 'ability', data: { ...data, target } });
      },
      'body:report': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'report', data }),
      'sabotage:start': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'sabotage', data }),
      'evidence:share': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'share_evidence', data }),
      'trial:accuse': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'accuse', data }),
      'trial:rest': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'rest', data }),
      'vote:cast': ({ userId }, data) => rooms.matchOf(userId).command(userId, { type: 'vote', data }),
      'chat:send': ({ userId }, data) => {
        if (data.channel === 'lobby') return rooms.chat(userId, data.text);
        const text = cleanText(data.text);
        if (!text) throw new AppError(400, 'error.empty_text');
        return rooms.matchOf(userId).command(userId, { type: 'chat', data: { ...data, text } });
      },
      'room:create': ({ userId }, data) => rooms.create(userId, data),
      'room:join': ({ userId, ip }, data) => rooms.join(userId, data, ip),
      'room:leave': ({ userId }) => rooms.leave(userId),
      'room:ready': ({ userId }, data) => rooms.ready(userId, data.ready),
      'room:appearance': ({ userId }, data) => cosmetics.saveAppearance(userId, data.appearance),
      'room:settings': ({ userId }, data) => rooms.settings(userId, data),
      'room:kick': ({ userId }, data) => rooms.kick(userId, data.playerId),
      'room:add_bots': ({ userId }, data) => rooms.addBots(userId, data.count),
      'room:team': ({ userId }, data) => rooms.team(userId, data),
      'room:transfer': ({ userId }, data) => rooms.transfer(userId, data.playerId),
      'room:start': ({ userId }) => rooms.start(userId),
      'room:close': ({ userId }) => rooms.close(userId),
      'room:rematch': ({ userId }) => rooms.rematch(userId),
    };
  }
}

export const isAck = (value: unknown): value is Ack<unknown> =>
  typeof value === 'object' && value !== null && 'ok' in value && typeof value.ok === 'boolean';
