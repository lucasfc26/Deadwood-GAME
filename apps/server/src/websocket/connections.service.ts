import { Injectable } from '@nestjs/common';
import type { Outbound } from '@deadwood/game-core';
import type { ServerEvent, ServerEvents } from '@deadwood/protocol';
import type { Socket } from 'socket.io';
import type { Session } from '../auth/sessions.service.js';

export interface Connection {
  readonly socket: Socket;
  readonly session: Session;
  readonly platformId: string | null;
  readonly ip: string;
}

/** Who is online, and the only place that writes to sockets. One connection per user. */
@Injectable()
export class ConnectionsService {
  private readonly byUser = new Map<string, Connection>();

  get size(): number {
    return this.byUser.size;
  }
  get(userId: string): Connection | undefined {
    return this.byUser.get(userId);
  }
  all(): IterableIterator<Connection> {
    return this.byUser.values();
  }

  /** Returns the connection that this one replaces. */
  add(connection: Connection): Connection | undefined {
    const previous = this.byUser.get(connection.session.userId);
    this.byUser.set(connection.session.userId, connection);
    return previous;
  }
  /** False when the user already moved on to a newer connection, whose state must not be touched. */
  remove(connection: Connection): boolean {
    if (this.byUser.get(connection.session.userId) !== connection) return false;
    return this.byUser.delete(connection.session.userId);
  }

  send<E extends ServerEvent>(userId: string, event: E, payload: ServerEvents[E]): void {
    this.byUser.get(userId)?.socket.emit(event, payload);
  }
  /** Forwards an engine message; event and payload already belong together there. */
  deliver(userId: string, message: Outbound): void {
    this.byUser.get(userId)?.socket.emit(message.event, message.payload);
  }
  /** For state that the next message supersedes: dropped instead of queued when the client cannot keep up. */
  sendVolatile<E extends ServerEvent>(userId: string, event: E, payload: ServerEvents[E]): void {
    this.byUser.get(userId)?.socket.volatile.compress(false).emit(event, payload);
  }
}
