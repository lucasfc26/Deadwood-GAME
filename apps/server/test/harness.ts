import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Ack, AuthResponse, ClientEvent, ServerEvent, ServerEvents } from '@deadwood/protocol';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module.js';
import { loadConfig } from '../src/common/config.js';
import { configureLogger, NestLogBridge } from '../src/common/logger.js';
import { ENGINE, realEngine, type EngineFactory } from '../src/game/engine.js';
import { PLATFORM, type Platform } from '../src/platform/platform.js';
import { configureApp } from '../src/server.js';

const level = (process.env['TEST_LOG'] ?? 'silent') as 'silent' | 'info';
configureLogger({ level, format: 'pretty' });

export interface TestServer {
  app: NestExpressApplication;
  url: string;
  close(): Promise<void>;
}
export async function startServer(opts: { engine?: EngineFactory; env?: Record<string, string>; platform?: Platform } = {}): Promise<TestServer> {
  // Never the caller's environment: a DATABASE_URL lying around must not send tests to a real database.
  const config = loadConfig({ NODE_ENV: 'test', AUTH_RATE_MULTIPLIER: '100', ...opts.env });
  let builder = Test.createTestingModule({ imports: [AppModule.register(config)] }).overrideProvider(ENGINE).useValue(opts.engine ?? realEngine);
  if (opts.platform) builder = builder.overrideProvider(PLATFORM).useValue(opts.platform);
  const module = await builder.compile();
  const app = module.createNestApplication<NestExpressApplication>({ logger: new NestLogBridge(), bodyParser: false });
  configureApp(app, config);
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, url: `http://127.0.0.1:${port}`, close: () => app.close() };
}

export interface HttpAnswer<T = unknown> {
  status: number;
  body: T;
  cookie: string | null;
  headers: Headers;
}
export async function http<T = unknown>(
  url: string, method: string, path: string, opts: { body?: unknown; cookie?: string | null; headers?: Record<string, string> } = {},
): Promise<HttpAnswer<T>> {
  const res = await fetch(`${url}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(opts.cookie ? { cookie: opts.cookie } : {}), ...opts.headers },
    ...(opts.body === undefined ? {} : { body: typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body) }),
  });
  const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? null;
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T, cookie, headers: res.headers };
}

export interface Received {
  event: string;
  payload: unknown;
}
let nonces = 0;
export const nonce = (): string => `test-nonce-${nonces++}`;

/** A real Socket.IO client that remembers everything it was sent. */
export class TestClient {
  readonly received: Received[] = [];
  constructor(readonly auth: AuthResponse, readonly cookie: string, readonly socket: Socket) {
    socket.onAny((event: string, payload: unknown) => this.received.push({ event, payload }));
  }
  get id(): string {
    return this.auth.user.id;
  }
  send(event: ClientEvent, payload: object = {}): Promise<Ack<{ code: string }>> {
    return this.socket.timeout(5000).emitWithAck(event, { nonce: nonce(), ...payload }) as Promise<Ack<{ code: string }>>;
  }
  all<E extends ServerEvent>(event: E): ServerEvents[E][] {
    return this.received.filter((r) => r.event === event).map((r) => r.payload as ServerEvents[E]);
  }
  last<E extends ServerEvent>(event: E): ServerEvents[E] | undefined {
    return this.all(event).at(-1);
  }
  async waitFor<E extends ServerEvent>(event: E, test: (payload: ServerEvents[E]) => boolean = () => true, timeoutMs = 5000): Promise<ServerEvents[E]> {
    await until(() => this.all(event).some(test), timeoutMs, `${event} for ${this.auth.user.displayName}`);
    return this.all(event).findLast(test) as ServerEvents[E];
  }
  close(): void {
    this.socket.disconnect();
  }
}
export async function until(test: () => boolean, timeoutMs = 5000, what = 'condition'): Promise<void> {
  const limit = Date.now() + timeoutMs;
  while (!test()) {
    if (Date.now() > limit) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

export async function openSocket(url: string, auth: Record<string, unknown>, headers: Record<string, string> = {}): Promise<Socket> {
  const socket = io(url, { auth, transports: ['websocket'], reconnection: false, forceNew: true, extraHeaders: headers });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', (err) => { socket.close(); reject(err); });
  });
  return socket;
}
export async function guest(url: string, displayName: string): Promise<{ auth: AuthResponse; cookie: string }> {
  const res = await http<AuthResponse>(url, 'POST', '/auth/guest', { body: { displayName } });
  if (res.status !== 200 || !res.cookie) throw new Error(`guest login failed: ${JSON.stringify(res.body)}`);
  return { auth: res.body, cookie: res.cookie };
}
export async function connect(url: string, displayName: string): Promise<TestClient> {
  const { auth, cookie } = await guest(url, displayName);
  return new TestClient(auth, cookie, await openSocket(url, { token: auth.socketToken }));
}
/** Same account, new socket: a page reload. */
export async function reconnect(url: string, client: TestClient): Promise<TestClient> {
  const socket = await openSocket(url, {}, { cookie: client.cookie });
  return new TestClient(client.auth, client.cookie, socket);
}
/** A room with everybody inside and ready; the first client is the host. */
export async function lobby(url: string, count: number, create: object = {}): Promise<{ clients: TestClient[]; host: TestClient; code: string }> {
  const clients = await Promise.all(Array.from({ length: count }, (_, i) => connect(url, `Jogador ${i + 1}`)));
  const host = clients[0] as TestClient;
  const created = await host.send('room:create', { name: 'Sala', isPublic: true, mode: 'story', ...create });
  if (!created.ok || !created.data) throw new Error(`create failed: ${JSON.stringify(created)}`);
  const { code } = created.data;
  for (const client of clients.slice(1)) {
    const joined = await client.send('room:join', { code });
    if (!joined.ok) throw new Error(`join failed: ${JSON.stringify(joined)}`);
    await client.send('room:ready', { ready: true });
  }
  return { clients, host, code };
}
