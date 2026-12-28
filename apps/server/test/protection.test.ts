import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TokenBucket } from '../src/common/token-bucket.js';
import { EVENT_RATES } from '../src/websocket/limits.js';
import { fakeEngine, type FakeFactory } from './fake-engine.js';
import { connect, guest, http, lobby, openSocket, startServer, until, type TestClient, type TestServer } from './harness.js';

let server: TestServer;
let engine: FakeFactory;
beforeEach(async () => {
  engine = fakeEngine();
  server = await startServer({ engine, env: { ADMIN_TOKEN: 'test-admin-token-0123456789' } });
});
afterEach(() => server.close());

const failure = (key: string) => ({ ok: false, error: expect.objectContaining({ key }) as unknown });

describe('handshake', () => {
  it('needs a live session and an allowed origin', async () => {
    await expect(openSocket(server.url, {})).rejects.toThrow('error.unauthorized');
    await expect(openSocket(server.url, { token: 'made-up' })).rejects.toThrow('error.unauthorized');
    const { auth } = await guest(server.url, 'Honesto');
    await expect(openSocket(server.url, { token: auth.socketToken }, { origin: 'https://evil.example' })).rejects.toThrow();
    const socket = await openSocket(server.url, { token: auth.socketToken }, { origin: 'http://localhost:5180' });
    expect(socket.connected).toBe(true);
    socket.close();
  });
});

describe('commands', () => {
  it('answers a repeated nonce from the cache instead of running it again', async () => {
    const { host } = await lobby(server.url, 4);
    await host.send('room:start');
    const vote = { nonce: 'the-same-vote', targetId: null };
    const answers = await Promise.all([host.send('vote:cast', vote), host.send('vote:cast', vote), host.send('vote:cast', vote)]);
    expect(answers).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(engine.made[0]?.commands).toHaveLength(1);

    const client = await connect(server.url, 'Duplicado');
    const create = { nonce: 'create-once-1', name: 'Uma só', isPublic: true, mode: 'story' };
    const [a, b] = await Promise.all([client.send('room:create', create), client.send('room:create', create)]);
    expect(a).toMatchObject({ ok: true });
    expect(b).toEqual(a);
  });

  it('refuses malformed payloads without reaching the engine', async () => {
    const { host } = await lobby(server.url, 4);
    await host.send('room:start');
    const bad: [Parameters<TestClient['send']>[0], unknown][] = [
      ['vote:cast', { targetId: 42 }], ['ability:use', { abilityId: 'x'.repeat(200) }], ['chat:send', { channel: 'admin', text: 'oi' }],
      ['chat:send', { channel: 'near', text: '   ' }], ['player:interact', { targetId: { $gt: '' } }], ['trial:accuse', {}],
    ];
    for (const [event, payload] of bad) expect(await host.send(event, payload as object)).toEqual(failure('error.invalid_payload'));
    for (const raw of [null, undefined, 'text', 7, []]) {
      expect(await host.socket.timeout(2000).emitWithAck('vote:cast', raw)).toEqual(failure('error.invalid_payload'));
    }
    host.socket.emit('player:move', { seq: 1, dx: 50, dy: Number.NaN, run: true });
    host.socket.emit('vote:cast'); // no payload, no ack
    host.socket.emit('player:move', { seq: 2, dx: 1, dy: 0, run: false });
    await until(() => engine.made[0]?.inputs.get(host.id)?.seq === 2);
    expect(engine.made[0]?.commands).toHaveLength(0);
  });

  it('limits each event by itself, and closes sockets that insist', async () => {
    const { host } = await lobby(server.url, 2);
    const burst = EVENT_RATES['chat:send'][1];
    const answers = await Promise.all(Array.from({ length: burst + 5 }, (_, i) => host.send('chat:send', { channel: 'lobby', text: `oi ${i}` })));
    expect(answers.filter((a) => a.ok).length).toBeGreaterThanOrEqual(burst);
    expect(answers.at(-1)).toEqual(failure('error.rate_limited'));
    expect(await host.send('room:ready', { ready: true })).toEqual({ ok: true });
    for (let i = 0; i < 400; i++) host.socket.emit('no:such:event', i);
    await until(() => !host.socket.connected);
  });

  it('closes the socket on an oversized message', async () => {
    const client = await connect(server.url, 'Exagerado');
    client.socket.emit('chat:send', { nonce: 'big-message', channel: 'lobby', text: 'x'.repeat(100_000) });
    await until(() => !client.socket.connected);
  });

  it('strips invisible characters from chat and keeps lobby chat out of a running match', async () => {
    const { host, clients } = await lobby(server.url, 4);
    await host.send('chat:send', { channel: 'lobby', text: 'olá\u202e  mundo\u200b' });
    await clients[1]?.waitFor('chat:message', (m) => m.text === 'olá mundo' && m.fromId === host.id);
    await host.send('room:start');
    expect(await host.send('chat:send', { channel: 'lobby', text: 'o xerife é o Zé' })).toEqual(failure('error.chat_channel'));
  });

  it('checks the ownership of gestures', async () => {
    const { host } = await lobby(server.url, 4);
    await host.send('room:start');
    expect(await host.send('player:emote', { cosmeticId: 'gesture_tip_hat' })).toEqual({ ok: true });
    expect(await host.send('player:emote', { cosmeticId: 'gesture_celebrate' })).toEqual(failure('shop.not_owned'));
    expect(await host.send('player:emote', { cosmeticId: 'hat_white' })).toEqual(failure('shop.not_owned'));
  });

  it('refuses game commands outside a match', async () => {
    const client = await connect(server.url, 'Perdido');
    expect(await client.send('vote:cast', { targetId: null })).toEqual(failure('match.not_running'));
    expect(await client.send('room:ready', { ready: true })).toEqual(failure('room.not_in_room'));
  });
});

describe('admin and health', () => {
  it('opens only with the token', async () => {
    const get = (path: string, token?: string) => http(server.url, 'GET', path, token ? { headers: { authorization: `Bearer ${token}` } } : {});
    expect((await get('/admin/rooms')).status).toBe(401);
    expect((await get('/admin/rooms', 'wrong')).status).toBe(401);
    const { host } = await lobby(server.url, 4, { isPublic: false });
    await host.send('room:start');
    const rooms = await get('/admin/rooms', 'test-admin-token-0123456789');
    expect(rooms.body).toHaveLength(1);
    const metrics = await get('/admin/metrics', 'test-admin-token-0123456789');
    expect(metrics.body).toMatchObject({ online: 4, rooms: 1, matches: [{ players: 4 }] });
    expect(JSON.stringify([rooms.body, metrics.body])).not.toMatch(/sheriff|bandit|secretSeed/);
    expect((await get('/admin/matches/not-a-uuid', 'test-admin-token-0123456789')).status).toBe(400);

    const closed = await startServer({ engine: fakeEngine() });
    expect((await http(closed.url, 'GET', '/admin/rooms')).status).toBe(404);
    await closed.close();
  });

  it('reports health', async () => {
    expect((await http(server.url, 'GET', '/health')).body).toMatchObject({ status: 'ok' });
    expect((await http(server.url, 'GET', '/health/ready')).body).toEqual({ status: 'ready', checks: { store: 'memory:up', cache: 'memory:up' } });
  });
});

describe('token bucket', () => {
  it('allows the burst, then the sustained rate', () => {
    const bucket = new TokenBucket(2, 3, 0);
    expect([0, 0, 0, 0].map((t) => bucket.take(t))).toEqual([true, true, true, false]);
    expect(bucket.take(500)).toBe(true);
    expect(bucket.take(600)).toBe(false);
  });
});
