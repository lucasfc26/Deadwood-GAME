import { Inject, type BeforeApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { WebSocketGateway, type OnGatewayInit } from '@nestjs/websockets';
import { CLIENT_EVENTS, type Ack, type ClientEvent } from '@deadwood/protocol';
import type { Server, Socket } from 'socket.io';
import { SESSION_COOKIE } from '../auth/auth.guard.js';
import { SessionsService, type Session } from '../auth/sessions.service.js';
import { CONFIG, type AppConfig } from '../common/config.js';
import { AppError, toMsg } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import { PLATFORM, type Platform } from '../platform/platform.js';
import { RoomsService } from '../rooms/rooms.service.js';
import { STORE, type Store } from '../persistence/store.js';
import { ClientState } from './client-state.js';
import { CommandsService, isAck, type CommandContext } from './commands.service.js';
import { ConnectionsService, type Connection } from './connections.service.js';
import { SOCKET_LIMITS } from './limits.js';

const log = createLog('socket');

interface SocketData {
  session: Session;
  platformId: string | null;
}
type Schema = (typeof CLIENT_EVENTS)[ClientEvent];
type AnyHandler = (ctx: CommandContext, data: unknown) => unknown;

function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of header?.split(';') ?? []) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/**
 * One pipeline for every client event: known event -> rate limit -> schema -> nonce replay -> handler -> ack.
 * Adding an event to CLIENT_EVENTS without a handler and a rate does not compile.
 */
@WebSocketGateway()
export class GameGateway implements OnGatewayInit<Server>, OnModuleInit, BeforeApplicationShutdown {
  private readonly clients = new Map<string, ClientState>();
  private upkeep: NodeJS.Timeout | null = null;

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(STORE) private readonly store: Store,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(CommandsService) private readonly commands: CommandsService,
    @Inject(PLATFORM) private readonly platform: Platform,
  ) {}

  onModuleInit(): void {
    this.sessions.events.on('ended', (key) => {
      for (const c of [...this.connections.all()]) if (c.session.key === key) c.socket.disconnect(true);
    });
    this.upkeep = setInterval(() => {
      const now = Date.now();
      for (const [id, state] of this.clients) {
        if (now - state.lastSeen > SOCKET_LIMITS.forgetAfterMs && !this.connections.get(id)) this.clients.delete(id);
      }
      this.platform.online(this.connections.size);
    }, 15_000).unref();
  }
  beforeApplicationShutdown(): void {
    if (this.upkeep) clearInterval(this.upkeep);
    for (const { session } of this.connections.all()) {
      this.connections.send(session.userId, 'server:error', { error: { key: 'server.restarting' } });
    }
  }

  afterInit(server: Server): void {
    server.use((socket, next) => {
      this.authenticate(socket).then(
        (data) => {
          Object.assign(socket.data as object, data);
          next();
        },
        (err: unknown) => {
          if (!(err instanceof AppError)) log.error('handshake failed', { err });
          next(new Error(toMsg(err).key));
        },
      );
    });
    server.on('connection', (socket) => this.accept(socket));
  }

  private async authenticate(socket: Socket): Promise<SocketData> {
    const { token } = socket.handshake.auth as { token?: unknown };
    // The cookie is the fallback for automatic reconnections, when the short-lived token has expired. It is safe
    // because the origin of the handshake has already been checked.
    const session = (typeof token === 'string' && token.length < 200 ? await this.sessions.resolveSocketToken(token) : null)
      ?? await this.sessions.resolve(cookieValue(socket.handshake.headers.cookie, SESSION_COOKIE));
    const user = session && await this.store.userById(session.userId);
    if (!session || !user) throw new AppError(401, 'error.unauthorized');
    return { session, platformId: user.platformId };
  }

  private clientIp(socket: Socket): string {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    if (this.config.trustProxy > 0 && typeof forwarded === 'string') {
      // The right-most entries were appended by our own proxies; anything further left is client-supplied.
      const hops = forwarded.split(',').map((h) => h.trim());
      return hops[Math.max(0, hops.length - this.config.trustProxy)] ?? socket.handshake.address;
    }
    return socket.handshake.address;
  }

  private accept(socket: Socket): void {
    const { session, platformId } = socket.data as SocketData;
    const { userId } = session;
    const ip = this.clientIp(socket);
    const connection: Connection = { socket, session, platformId, ip };
    const replaced = this.connections.add(connection);
    if (replaced) {
      replaced.socket.emit('server:error', { error: { key: 'session.replaced' } });
      replaced.socket.disconnect(true);
    }
    const client = this.clients.get(userId) ?? new ClientState(Date.now());
    this.clients.set(userId, client);

    const ctx: CommandContext = { userId, ip };
    for (const event of Object.keys(CLIENT_EVENTS) as ClientEvent[]) {
      socket.on(event, (payload: unknown, ack: unknown) => void this.dispatch(socket, client, ctx, event, payload, ack));
    }
    socket.onAny((event: string) => {
      if (!Object.hasOwn(CLIENT_EVENTS, event)) this.strike(socket, client, userId);
    });
    socket.on('disconnect', (reason) => this.closed(connection, client, reason));

    this.rooms.connected(userId);
    const matchId = this.rooms.isPlaying(userId);
    if (platformId && matchId) this.platform.playerReconnected(platformId, matchId);
    log.debug('connected', { userId, replaced: replaced !== undefined });
  }

  private closed(connection: Connection, client: ClientState, reason: string): void {
    client.lastSeen = Date.now();
    if (!this.connections.remove(connection)) return; // a newer socket took over
    const { userId, platformSessionId } = connection.session;
    if (connection.platformId && platformSessionId && this.rooms.isPlaying(userId)) {
      this.platform.playerDisconnected(connection.platformId, platformSessionId);
    }
    this.rooms.disconnected(userId);
    log.debug('disconnected', { userId, reason });
  }

  private strike(socket: Socket, client: ClientState, userId: string): void {
    if (client.strike(Date.now())) return;
    log.warn('disconnected for flooding', { userId });
    socket.emit('server:error', { error: { key: 'error.rate_limited' } });
    socket.disconnect(true);
  }

  private async dispatch(
    socket: Socket, client: ClientState, ctx: CommandContext, event: ClientEvent, payload: unknown, ack: unknown,
  ): Promise<void> {
    const reply = (answer: Ack<unknown>): void => {
      if (typeof ack === 'function') (ack as (answer: Ack<unknown>) => void)(answer);
    };
    const now = Date.now();
    client.lastSeen = now;
    if (!client.allow(event, now)) {
      this.strike(socket, client, ctx.userId);
      return reply({ ok: false, error: { key: 'error.rate_limited' } });
    }
    const parsed = (CLIENT_EVENTS[event] as Schema).safeParse(payload);
    if (!parsed.success) {
      this.strike(socket, client, ctx.userId);
      return reply({ ok: false, error: { key: 'error.invalid_payload', params: { field: parsed.error.issues[0]?.path.join('.') ?? '' } } });
    }
    const handler = this.commands.handlers[event] as AnyHandler;
    if (!('nonce' in parsed.data)) {
      // player:move: 20 a second, no answer, and harmless when it arrives outside a match.
      try {
        handler(ctx, parsed.data);
      } catch (err) {
        if (!(err instanceof AppError)) log.error('handler failed', { event, err });
      }
      return;
    }
    const { nonce } = parsed.data;
    const known = client.replay(nonce, now);
    if (known) return reply(await known);
    const answer = this.run(handler, ctx, event, parsed.data);
    // Stored before it settles, so that a duplicate arriving meanwhile waits for the same answer.
    client.remember(nonce, answer, now);
    reply(await answer);
  }

  private async run(handler: AnyHandler, ctx: CommandContext, event: ClientEvent, data: unknown): Promise<Ack<unknown>> {
    try {
      const result = await handler(ctx, data);
      if (isAck(result)) return result;
      return result === undefined ? { ok: true } : { ok: true, data: result };
    } catch (err) {
      if (!(err instanceof AppError)) log.error('handler failed', { event, userId: ctx.userId, err });
      return { ok: false, error: toMsg(err) };
    }
  }
}
