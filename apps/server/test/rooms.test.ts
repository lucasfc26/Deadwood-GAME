import { defaultSettings } from '@deadwood/game-data';
import type { RoomSummary } from '@deadwood/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROOM_LIMITS, RoomsService } from '../src/rooms/rooms.service.js';
import { STORE, type Store } from '../src/persistence/store.js';
import { fakeEngine, type FakeFactory } from './fake-engine.js';
import { connect, http, lobby, reconnect, startServer, until, type TestClient, type TestServer } from './harness.js';

let server: TestServer;
let engine: FakeFactory;
const boot = async (ticks?: number) => {
  engine = fakeEngine(ticks);
  server = await startServer({ engine });
};
beforeEach(() => boot());
afterEach(() => server.close());

const failure = (key: string) => ({ ok: false, error: expect.objectContaining({ key }) as unknown });
const members = (c: TestClient) => c.last('room:state')?.members ?? [];

describe('rooms', () => {
  it('creates with an unambiguous code, lists public rooms only and enforces passwords', async () => {
    const { host, code } = await lobby(server.url, 1, { password: 'mina-de-ouro' });
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
    const secret = await connect(server.url, 'Discreto');
    await secret.send('room:create', { name: 'Privada', isPublic: false, mode: 'chaos' });
    const list = await http<RoomSummary[]>(server.url, 'GET', '/rooms', { cookie: host.cookie });
    expect(list.body).toEqual([{ code, name: 'Sala', mode: 'story', players: 1, capacity: 12, hasPassword: true, status: 'lobby' }]);

    const other = await connect(server.url, 'Visitante');
    expect(await other.send('room:join', { code })).toEqual(failure('room.password_required'));
    expect(await other.send('room:join', { code, password: 'errada' })).toEqual(failure('room.wrong_password'));
    expect(await other.send('room:join', { code: 'ZZZZZ' })).toEqual(failure('room.not_found'));
    expect(await other.send('room:join', { code: code.toLowerCase(), password: 'mina-de-ouro' })).toMatchObject({ ok: true });
    expect(JSON.stringify(other.received)).not.toMatch(/argon2|passwordHash|mina-de-ouro/);
  });

  it('gives powers to the host alone', async () => {
    const { clients, host } = await lobby(server.url, 3);
    const [, second, third] = clients as [TestClient, TestClient, TestClient];
    for (const [event, payload] of [
      ['room:settings', { settings: defaultSettings('chaos') }], ['room:kick', { playerId: third.id }],
      ['room:transfer', { playerId: second.id }], ['room:start', {}], ['room:close', {}],
    ] as const) expect(await second.send(event, payload)).toEqual(failure('room.host_only'));

    await host.send('room:settings', { settings: { ...defaultSettings('chaos'), maxPlayers: 5 } });
    await second.waitFor('room:state', (r) => r?.settings.mode === 'chaos' && r.settings.maxPlayers === 5);
    await host.send('room:kick', { playerId: third.id });
    expect(await third.waitFor('room:closed')).toEqual({ reason: { key: 'room.kicked' } });
    await third.waitFor('room:state', (r) => r === null);
    const code = host.last('room:state')?.code ?? '';
    expect(await third.send('room:join', { code })).toEqual(failure('room.kicked'));
    await host.send('room:transfer', { playerId: second.id });
    await second.waitFor('room:state', (r) => r?.hostId === second.id);
    await second.send('room:close');
    expect(await host.waitFor('room:closed')).toEqual({ reason: { key: 'room.closed_by_host' } });
    expect(await host.send('room:join', { code })).toEqual(failure('room.not_found'));
  });

  it('migrates the host when they leave or stay silent, and frees the seats of the absent', async () => {
    const { clients } = await lobby(server.url, 4);
    const [first, second, third] = clients as [TestClient, TestClient, TestClient, TestClient];
    await first.send('room:leave');
    await until(() => second.last('room:state')?.hostId === second.id);
    second.close();
    await until(() => members(third).some((m) => m.id === second.id && !m.connected));
    const rooms = server.app.get(RoomsService);
    rooms.sweep(Date.now() + ROOM_LIMITS.hostGraceMs - 3000);
    expect(third.last('room:state')?.hostId).toBe(second.id);
    rooms.sweep(Date.now() + ROOM_LIMITS.hostGraceMs + 100);
    await until(() => third.last('room:state')?.hostId === third.id);
    rooms.sweep(Date.now() + ROOM_LIMITS.lobbyGraceMs + 100);
    await until(() => members(third).length === 2);
  });

  it('starts only with four ready players and settings the rules accept', async () => {
    const { clients, host, code } = await lobby(server.url, 3);
    expect(await host.send('room:start')).toEqual(failure('room.not_enough_players'));
    const late = await connect(server.url, 'Atrasado');
    await late.send('room:join', { code });
    expect(await host.send('room:start')).toEqual(failure('room.not_ready'));
    await late.send('room:ready', { ready: true });
    await host.send('room:settings', { settings: { ...defaultSettings('story'), enabledRoles: ['sheriff'] } });
    expect(await host.send('room:start')).toEqual(failure('settings.not_enough_roles'));
    await host.send('room:settings', { settings: defaultSettings('story') });
    expect(await host.send('room:start')).toEqual({ ok: true });
    const starts = await Promise.all([...clients, late].map((c) => c.waitFor('game:start')));
    expect(new Set(starts.map((s) => s.you)).size).toBe(4);
    expect(engine.made[0]?.opts.townSeed).not.toBe(engine.made[0]?.opts.secretSeed);
    expect(await host.send('room:kick', { playerId: late.id })).toEqual(failure('room.not_in_lobby'));
    expect(await (await connect(server.url, 'Curioso')).send('room:join', { code })).toEqual(failure('room.in_progress'));
  });

  it('finishes, records the match once with its rewards, and goes back to the lobby on a rematch', async () => {
    await server.close();
    await boot(20);
    const { clients, host } = await lobby(server.url, 4);
    await host.send('room:start');
    await Promise.all(clients.map((c) => c.waitFor('game:result')));
    await until(() => host.last('room:state')?.status === 'finished');
    expect(clients.every((c) => c.all('game:result').length === 1)).toBe(true);
    const store = server.app.get<Store>(STORE);
    await expect.poll(async () => (await store.matches(10)).length).toBe(1);
    const [summary] = await store.matches(10);
    const match = await store.match(summary?.id ?? '');
    expect(match).toMatchObject({ townName: 'Deadwood', winnerFactions: ['TOWN'] });
    expect(match?.evidence[0]?.holders).toHaveLength(2);
    const { body } = await http<{ me: { dollars: number; level: number }; achievements: { id: string; unlockedAt: string | null }[] }>(
      server.url, 'GET', '/profile', { cookie: host.cookie });
    expect(body.me.level).toBe(2);
    expect(body.me.dollars).toBeGreaterThanOrEqual(35 + 20 + 30); // match + "newcomer" + "first win"
    expect(body.achievements.filter((a) => a.unlockedAt).map((a) => a.id)).toEqual(expect.arrayContaining(['newcomer', 'first_win']));

    expect(await clients[1]?.send('room:rematch')).toEqual(failure('room.host_only'));
    await host.send('room:rematch');
    await until(() => host.last('room:state')?.status === 'lobby');
    expect(members(host).some((m) => m.ready)).toBe(false);
  });

  it('survives a match that breaks, without disturbing the one next door', async () => {
    const [bad, good] = await Promise.all([lobby(server.url, 4), lobby(server.url, 4)]);
    await bad.host.send('room:start');
    await good.host.send('room:start');
    const [broken, healthy] = engine.made as [FakeFactory['made'][0], FakeFactory['made'][0]];
    broken.failing = true;
    await bad.host.waitFor('server:error', (e) => e.error.key === 'match.crashed');
    expect(bad.host.last('room:state')?.status).toBe('lobby');
    const before = good.host.all('player:state').length;
    await until(() => good.host.all('player:state').length > before + 10);
    expect(healthy.finished).toBe(false);
    expect(good.host.last('room:state')?.status).toBe('playing');
  });
});

describe('reconnection', () => {
  it('gives the seat back with the full state, and tells nobody else anything new', async () => {
    const { clients, host } = await lobby(server.url, 4);
    await host.send('room:start');
    const lost = clients[2] as TestClient;
    const before = await lost.waitFor('game:start');
    lost.close();
    const match = engine.made[0];
    await until(() => match?.connected.get(lost.id) === false);
    await until(() => members(host).find((m) => m.id === lost.id)?.connected === false);

    const back = await reconnect(server.url, lost);
    await until(() => match?.connected.get(lost.id) === true);
    expect(back.all('player:state')).toHaveLength(0); // silent until it asks
    expect(await back.send('player:reconnect')).toEqual({ ok: true });
    expect(back.last('room:state')?.status).toBe('playing');
    expect(back.last('game:start')).toEqual(before);
    await back.waitFor('player:state');
    expect(host.all('game:start')).toHaveLength(1);
  });

  it('lets a participant who left come back by code, without the password', async () => {
    const { clients, host, code } = await lobby(server.url, 4);
    await host.send('room:start');
    const leaver = clients[3] as TestClient;
    await leaver.send('room:leave');
    expect(leaver.last('room:state')).toBeNull();
    const count = leaver.all('player:state').length;
    await new Promise((r) => setTimeout(r, 200));
    expect(leaver.all('player:state').length).toBe(count); // hears nothing after leaving
    expect(await leaver.send('room:join', { code })).toMatchObject({ ok: true });
    expect(leaver.all('game:start')).toHaveLength(2);
  });

  it('keeps one socket per user: the newer replaces the older', async () => {
    const { clients, host } = await lobby(server.url, 2);
    const old = clients[1] as TestClient;
    const newer = await reconnect(server.url, old);
    await old.waitFor('server:error', (e) => e.error.key === 'session.replaced');
    await until(() => !old.socket.connected);
    expect(newer.socket.connected).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    expect(members(host).find((m) => m.id === old.id)?.connected).toBe(true);
  });

  it('drops a match that everybody abandoned', async () => {
    const { clients, host } = await lobby(server.url, 4);
    await host.send('room:start');
    for (const c of clients) c.close();
    const rooms = server.app.get(RoomsService);
    await until(() => engine.made[0]?.connected.size === 4);
    rooms.sweep(Date.now() + 60_000);
    expect(rooms.count).toBe(1);
    rooms.sweep(Date.now() + 121_000);
    expect(rooms.count).toBe(0);
  });
});
