import { defaultSettings } from '@deadwood/game-data';
import type { ProfileResponse } from '@deadwood/protocol';
import { SIM } from '@deadwood/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { realEngine, type EngineFactory } from '../src/game/engine.js';
import { STORE, type Store } from '../src/persistence/store.js';
import { http, lobby, startServer, until, type TestClient, type TestServer } from './harness.js';

/** Each call of the server's loop advances the match by `factor` steps. */
const fast = (factor: number): EngineFactory => ({
  ...realEngine,
  create: (opts) => {
    const engine = realEngine.create(opts);
    const tick = engine.tick.bind(engine);
    let virtual = opts.now;
    engine.tick = () => {
      for (let i = 0; i < factor && !engine.finished; i++) tick(virtual += SIM.TICK_MS);
    };
    return engine;
  },
});
const failure = (key: string) => ({ ok: false, error: expect.objectContaining({ key }) as unknown });

let server: TestServer;
afterEach(() => server.close());

describe('shootouts over the wire', () => {
  it('lets everybody pick a side, the host move others, and two people start', async () => {
    server = await startServer({ engine: fast(4) });
    const { host, clients } = await lobby(server.url, 2);
    const guest = clients[1] as TestClient;
    expect(await host.send('room:start')).toEqual(failure('room.not_enough_players'));
    expect(await host.send('room:team', { playerId: host.id, team: 0 })).toEqual(failure('room.no_such_team'));
    await host.send('room:settings', { settings: defaultSettings('rescue') });
    expect(await guest.send('room:team', { playerId: host.id, team: 1 })).toEqual(failure('room.host_only'));
    expect(await guest.send('room:team', { playerId: guest.id, team: 0 })).toEqual({ ok: true });
    expect(await host.send('room:team', { playerId: host.id, team: 1 })).toEqual({ ok: true });
    expect(await host.send('room:team', { playerId: host.id, team: 2 })).toEqual(failure('room.no_such_team'));
    await guest.send('room:ready', { ready: true });
    await host.send('room:team', { playerId: host.id, team: 0 });
    expect(await host.send('room:start')).toEqual(failure('room.empty_team'));
    await host.send('room:team', { playerId: host.id, team: 1 });
    expect(await host.send('room:start')).toEqual({ ok: true });
    const start = await guest.waitFor('game:start');
    expect(start.shootout?.hostages).toHaveLength(2);
    expect(start.shootout?.state.scores.find((s) => s.id === guest.id)?.team).toBe(0);
    expect(start.shootout?.state.scores.find((s) => s.id === host.id)?.team).toBe(1);

    await host.waitFor('game:phase', (p) => p.phase === 'DAY');
    host.socket.emit('gun:aim', { angle: 0.3, state: 'aim', at: 0 });
    host.socket.emit('gun:aim', { angle: 0.3, state: 'fire', at: 0 });
    await until(() => host.last('player:state')?.gun?.ammo === 5);
    host.socket.emit('gun:aim', { angle: Number.NaN, state: 'fire', at: 0 });
    expect(await host.send('gun:reload')).toEqual({ ok: true });
    await until(() => host.last('player:state')?.gun?.ammo === 6);
    // The guest's gun is nobody else's business, and nothing of the story leaks in.
    expect(guest.last('player:state')?.gun?.ammo).toBe(6);
    expect(await host.send('trial:accuse', { targetId: guest.id })).toMatchObject({ ok: false });
  });

  it('is saved and paid, but leaves the record of roles alone', async () => {
    server = await startServer({ engine: fast(60) });
    const { host, clients } = await lobby(server.url, 2);
    const settings = defaultSettings('bang');
    settings.shootout.minutes = 2;
    await host.send('room:settings', { settings });
    await clients[1]!.send('room:ready', { ready: true });
    await host.send('room:start');
    const result = await host.waitFor('game:result');
    expect(result.shootout).toMatchObject({ mode: 'bang', winner: null });
    const store = server.app.get<Store>(STORE);
    await expect.poll(async () => (await store.matches(10)).length).toBe(1);
    const { body } = await http<ProfileResponse>(server.url, 'GET', '/profile', { cookie: host.cookie });
    expect(body.history).toMatchObject([{ mode: 'bang', won: false }]);
    expect(Object.values(await store.roleStats(host.id))).toEqual([]);
    expect(body.me.xp + body.me.level).toBeGreaterThan(1);
    expect(body.achievements.filter((a) => a.unlockedAt)).toEqual([]);
  });
});
