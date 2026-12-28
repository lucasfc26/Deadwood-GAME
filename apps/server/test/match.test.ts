import { createWorld, generateTown, type World } from '@deadwood/game-core';
import { defaultSettings } from '@deadwood/game-data';
import type { GameResult, GameStart, PhaseInfo, ProfileResponse, Snapshot } from '@deadwood/protocol';
import { ROLE_IDS, SIM } from '@deadwood/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { realEngine, type EngineFactory } from '../src/game/engine.js';
import { GameService } from '../src/game/game.service.js';
import type { MatchHost } from '../src/game/match-host.js';
import { STORE, type Store } from '../src/persistence/store.js';
import { http, lobby, reconnect, startServer, until, type TestClient, type TestServer } from './harness.js';

/**
 * The real rules on fast-forward: each call of the server's loop advances the engine by `factor` steps, so a match of
 * several minutes takes seconds while everything around it (sockets, loop, rooms, store) runs as in production.
 */
function accelerated(factor: number): EngineFactory & { secrets: { matchId: string; secretSeed: string }[] } {
  const secrets: { matchId: string; secretSeed: string }[] = [];
  return {
    ...realEngine,
    secrets,
    create: (opts) => {
      const engine = realEngine.create(opts);
      secrets.push({ matchId: opts.id, secretSeed: opts.secretSeed });
      const tick = engine.tick.bind(engine);
      let virtual = opts.now;
      engine.tick = () => {
        for (let i = 0; i < factor && !engine.finished; i++) tick(virtual += SIM.TICK_MS);
      };
      return engine;
    },
  };
}
const shortMatch = () => {
  const settings = defaultSettings('story');
  settings.durations = { preparation: 5, day: 20, night: 40, dawn: 5, discussion: 10, defense: 5, voting: 10, resolution: 5 };
  settings.rules.maxRounds = 3;
  return settings;
};

/** Just enough of a player to make things happen: walks to the plaza, uses what it has on whoever is near, votes. */
class Autopilot {
  private readonly world: World;
  private seq = 0;
  private path: { x: number; y: number }[] = [];
  constructor(private readonly client: TestClient, private readonly start: GameStart) {
    this.world = createWorld(generateTown(start.townSeed));
    client.socket.on('player:state', (snap: Snapshot) => this.step(snap));
  }
  private step(snap: Snapshot): void {
    const { you } = snap;
    if (this.path.length === 0 && Math.random() < 0.2) {
      const target = snap.actors[0] ?? this.world.map.plaza;
      this.path = this.world.findPath(you, { x: target.x, y: target.y, level: 0 }) ?? [];
    }
    while (this.path[0] && Math.hypot(this.path[0].x - you.x, this.path[0].y - you.y) < 1.2) this.path.shift();
    const next = this.path[0];
    const d = next ? Math.hypot(next.x - you.x, next.y - you.y) : 1;
    this.client.socket.emit('player:move', { seq: ++this.seq, dx: next ? (next.x - you.x) / d : 0, dy: next ? (next.y - you.y) / d : 0 });

    const prey = snap.actors.find((a) => Math.hypot(a.x - you.x, a.y - you.y) < 2);
    const self = this.client.last('game:self') ?? this.start.self;
    const ability = self.abilities.find((a) => a.blocked === null && a.readyAt === 0);
    if (ability && prey && Math.random() < 0.3) void this.client.send('ability:use', { abilityId: ability.abilityId, target: { playerId: prey.id } });
    const trial = this.client.last('trial:state');
    if (!trial || Math.random() > 0.2) return;
    const other = this.start.players.find((p) => p.id !== this.start.you);
    if (trial.stage === 'discussion' && trial.accusationsLeft > 0 && other) void this.client.send('trial:accuse', { targetId: other.id });
    if (trial.stage === 'voting' && trial.myVote === undefined) void this.client.send('vote:cast', { targetId: trial.candidates.find((id) => id !== this.start.you) ?? null });
  }
}

/** Every string value and key inside a payload. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (typeof value === 'object' && value !== null) for (const [k, v] of Object.entries(value)) { out.push(k); strings(v, out); }
  return out;
}

let server: TestServer;
afterEach(() => server.close());

describe('a whole match over the wire, with the real rules', () => {
  it('is played by 12 sockets, leaks nothing, ends, and is recorded with its rewards', async () => {
    const engine = accelerated(25);
    server = await startServer({ engine });
    const { clients, host } = await lobby(server.url, 12);
    expect(await host.send('room:settings', { settings: shortMatch() })).toEqual({ ok: true });
    expect(await host.send('room:start')).toEqual({ ok: true });
    const starts = await Promise.all(clients.map((c) => c.waitFor('game:start')));
    clients.forEach((c, i) => new Autopilot(c, starts[i] as GameStart));

    // Somebody loses the connection in the middle and gets the same role back.
    await until(() => clients[5] !== undefined && clients[5].all('player:state').length > 10);
    const lost = clients[5] as TestClient;
    lost.close();
    const back = await reconnect(server.url, lost);
    await back.send('player:reconnect');
    const again = back.last('game:start');
    if (again) expect(again.self.role).toBe(starts[5]?.self.role);
    else expect(back.last('room:state')?.status).toBe('finished');

    const everyone = clients.map((c) => (c === lost ? back : c));
    const results = await Promise.all(everyone.map((c) => c.waitFor('game:result', () => true, 15_000)));
    const result = results[0] as GameResult;
    const roleOf = new Map(result.players.map((p) => [p.id, p.role]));
    const { secretSeed } = engine.secrets[0] ?? { secretSeed: '' };
    expect(result.secretSeed).toBe(secretSeed);
    expect(new Set(starts.map((s) => s.townSeed))).toEqual(new Set([starts[0]?.townSeed]));

    // ---- what travelled before the end
    for (const client of [...clients, back]) {
      const start = client.all('game:start')[0];
      if (!start) continue;
      // The curtain falls with game:players (every role revealed), then the FINISHED phase, then the result.
      const finale = client.received.findIndex((r) => r.event === 'game:phase' && (r.payload as PhaseInfo).phase === 'FINISHED');
      const before = client.received.slice(0, finale === -1 ? undefined : finale - 1);
      if (finale > 0) expect(client.received[finale - 1]?.event).toBe('game:players');
      const wire = JSON.stringify(before);
      expect(wire).not.toContain(secretSeed);
      expect(wire).not.toMatch(/secretSeed|passwordHash|tampered|"authentic"/);
      const publicly = new Set<string>();
      for (const { event, payload } of before) {
        const players = event === 'game:players' ? payload : event === 'game:start' ? (payload as GameStart).players : [];
        for (const p of players as { id: string; role: string | null }[]) {
          if (p.role === null) continue;
          expect(p.role).toBe(roleOf.get(p.id));
          publicly.add(p.id);
        }
        if (event === 'player:state') {
          const roles = strings(payload).filter((s) => (ROLE_IDS as readonly string[]).includes(s));
          expect(roles).toEqual([]);
        }
      }
      const self = client.last('game:self') ?? start.self;
      const allies = self.allies.map((a) => a.id);
      if (self.faction !== 'GANG') expect(allies).toEqual([]);
      else for (const id of allies) expect(result.players.find((p) => p.id === id)?.faction).toBe('GANG');
      // A living player is never exposed by the public roster.
      for (const id of publicly) expect(result.players.find((p) => p.id === id)?.survived).toBe(false);
    }

    // ---- what was kept
    const store = server.app.get<Store>(STORE);
    await expect.poll(async () => (await store.matches(5)).length).toBe(1);
    const match = await store.match(result.matchId);
    expect(match?.roster).toHaveLength(12);
    expect(match?.roster.map((p) => p.role)).toEqual(starts.map((s) => s.self.role));
    expect(match?.events.length).toBeGreaterThan(0);
    expect((await store.audit(result.matchId, -1, 5000)).length).toBeGreaterThan(10);
    const mine = result.players.find((p) => p.id === host.id);
    const profile = await http<ProfileResponse>(server.url, 'GET', '/profile', { cookie: host.cookie });
    expect(profile.body.history[0]).toMatchObject({ matchId: result.matchId, role: mine?.role, won: mine?.won, players: 12 });
    expect(profile.body.me.dollars).toBeGreaterThanOrEqual(mine?.rewards.dollars ?? Infinity);
  }, 40_000);

  it('is played by one person and seven bots who walk about and use things', async () => {
    server = await startServer({ engine: accelerated(2) });
    const { host } = await lobby(server.url, 1);
    await host.send('room:settings', { settings: shortMatch() });
    expect(await host.send('room:add_bots', { count: 7 })).toEqual({ ok: true });
    expect(await host.send('room:start')).toEqual({ ok: true });
    const start = await host.waitFor('game:start');
    expect(start.players).toHaveLength(8);
    // Enough to see that they are alive; the rules package plays whole matches with them.
    const { audit } = [...(server.app.get(GameService) as unknown as { running: Map<string, { host: MatchHost }> }).running.values()][0]!.host;
    await until(() => audit.filter((e) => e.type === 'interact' && e.actor !== host.id).length >= 3, 20_000, 'bots using things');
    const seen = host.all('game:players').at(-1) ?? start.players;
    expect(seen.every((p) => p.connected)).toBe(true);
  }, 30_000);
});
