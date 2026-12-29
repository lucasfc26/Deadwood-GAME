import type { Ack, AimInput, ClientEvent, ClientPayload, MoveInput, ServerEvent, ServerEvents } from '@deadwood/protocol';
import { io, type Socket } from 'socket.io-client';
import { isMsg } from './errors';

/**
 * - idle: not asked to connect.
 * - connecting: first attempt.
 * - online: handshake done and state requested.
 * - reconnecting: dropped, retrying by itself.
 * - rejected: the session is no longer valid (or was opened elsewhere); needs a new login.
 */
export type ConnectionStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'rejected';
export type AckEvent = Exclude<ClientEvent, 'player:move' | 'gun:aim'>;
export type Command<E extends AckEvent> = Omit<ClientPayload<E>, 'nonce'>;

export interface SocketApi {
  readonly status: ConnectionStatus;
  onStatus(cb: (status: ConnectionStatus) => void): () => void;
  on<E extends ServerEvent>(event: E, cb: (payload: ServerEvents[E]) => void): () => void;
  connect(): void;
  disconnect(): void;
  /** Never rejects: transport problems come back as a failed Ack. */
  send<E extends AckEvent>(event: E, payload: Command<E>): Promise<Ack<unknown>>;
  move(input: MoveInput): void;
  aim(input: AimInput): void;
}

/** Transport surface actually used, so tests can fake it. */
export interface Transport {
  readonly connected: boolean;
  request(event: string, payload: unknown, timeoutMs: number): Promise<unknown>;
  volatile(event: string, payload: unknown): void;
}

let counter = 0;
export const newNonce = (): string =>
  `${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Sends a command and retries once with the *same* nonce when the answer got lost. The server replays its cached
 * answer for a known nonce, so a retry can never run a command twice.
 */
export async function sendCommand(tr: Transport, event: string, payload: object, opts = { timeoutMs: 5000, retryDelayMs: 400 }): Promise<Ack<unknown>> {
  const body = { ...payload, nonce: newNonce() };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!tr.connected) {
      if (attempt === 0) await wait(opts.retryDelayMs);
      if (!tr.connected) return { ok: false, error: { key: 'error.offline' } };
    }
    try {
      const res = await tr.request(event, body, opts.timeoutMs);
      if (typeof res === 'object' && res !== null && 'ok' in res) {
        const ack = res as { ok: unknown; error?: unknown };
        if (ack.ok === true) return res as Ack<unknown>;
        return { ok: false, error: isMsg(ack.error) ? ack.error : { key: 'error.unknown' } };
      }
      return { ok: false, error: { key: 'error.unknown' } };
    } catch {
      /* timed out: go round once more */
    }
  }
  return { ok: false, error: { key: 'error.timeout' } };
}

export interface SocketOptions {
  /** Called before each handshake. The token is short-lived, so it must be fresh. null = no session. */
  getToken(refresh: boolean): Promise<string | null>;
  url?: string;
  /** Where Socket.IO answers; default /socket.io. */
  path?: string;
}

export function createSocketClient(opts: SocketOptions): SocketApi {
  let status: ConnectionStatus = 'idle';
  let refresh = false;
  let rejections = 0;
  /** Last thing the server said before hanging up. */
  let farewell = '';
  const watchers = new Set<(s: ConnectionStatus) => void>();
  const set = (s: ConnectionStatus) => {
    if (s === status) return;
    status = s;
    watchers.forEach((w) => w(s));
  };

  const socket: Socket = io(opts.url ?? window.location.origin, {
    path: opts.path ?? '/socket.io',
    autoConnect: false,
    transports: ['websocket', 'polling'],
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
    auth: (cb) => {
      void opts.getToken(refresh).then((token) => {
        if (token === null) {
          socket.disconnect();
          set('rejected');
          return;
        }
        cb({ token });
      });
    },
  });
  const transport: Transport = {
    get connected() { return socket.connected; },
    request: (event, payload, timeoutMs) => socket.timeout(timeoutMs).emitWithAck(event, payload) as Promise<unknown>,
    volatile: (event, payload) => { socket.volatile.emit(event, payload); },
  };

  socket.on('connect', () => {
    refresh = true; // whatever token we used, the next handshake asks for a new one
    rejections = 0;
    farewell = '';
    set('online');
    // Always ask: after a page load the server may still hold our seat in a room or a match.
    void sendCommand(transport, 'player:reconnect', {});
  });
  socket.on('server:error', (e: ServerEvents['server:error']) => { farewell = e.error.key; });
  socket.on('disconnect', (reason) => {
    if (reason === 'io client disconnect') return;
    if (reason === 'io server disconnect') {
      if (farewell === 'server.restarting') {
        set('reconnecting');
        setTimeout(() => socket.connect(), 1500);
        return;
      }
      // Closed on purpose (another tab took over, or the session ended): do not fight back.
      set('rejected');
      return;
    }
    set('reconnecting');
  });
  socket.on('connect_error', () => {
    if (socket.active) {
      set(status === 'connecting' ? 'connecting' : 'reconnecting');
      return;
    }
    // The handshake was refused by middleware. Once is likely an expired token; more than that is a real refusal.
    refresh = true;
    rejections += 1;
    if (rejections > 2) set('rejected');
    else setTimeout(() => socket.connect(), 600 * rejections);
  });

  return {
    get status() { return status; },
    onStatus(cb) {
      watchers.add(cb);
      return () => { watchers.delete(cb); };
    },
    on(event, cb) {
      const listener = cb as (payload: unknown) => void;
      socket.on(event as string, listener);
      return () => { socket.off(event as string, listener); };
    },
    connect() {
      if (socket.connected || status === 'connecting') return;
      rejections = 0;
      set('connecting');
      socket.connect();
    },
    disconnect() {
      socket.disconnect();
      set('idle');
    },
    send: (event, payload) => sendCommand(transport, event, payload),
    move: (input) => {
      // Stale movement is worthless: drop it rather than queueing while offline.
      if (socket.connected) transport.volatile('player:move', input);
    },
    aim: (input) => {
      if (!socket.connected) return;
      // Another direction follows in a moment, but a shot is only fired once: that one may not be dropped.
      if (input.state === 'aim') transport.volatile('gun:aim', input);
      else socket.emit('gun:aim', input);
    },
  };
}
