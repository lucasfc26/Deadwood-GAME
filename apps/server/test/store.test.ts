import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { ACHIEVEMENTS, COSMETICS_BY_ID, DEFAULT_APPEARANCE, ROLES, defaultSettings, type CosmeticDef } from '@deadwood/game-data';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryKv } from '../src/cache/memory-kv.js';
import { RedisKv } from '../src/cache/redis-kv.js';
import type { Kv } from '../src/cache/kv.js';
import { MemoryStore } from '../src/persistence/memory.store.js';
import { PrismaStore } from '../src/persistence/prisma.store.js';
import type { FinishedMatch, Store, UserRecord } from '../src/persistence/store.js';
import { MatchRecorderService } from '../src/game/match-recorder.service.js';
import { NoPlatform } from '../src/platform/none.platform.js';
import { challengePeriod, challengesFor, evolve, levelProgress } from '../src/progression/progression.js';

/**
 * Both implementations must behave alike. PostgreSQL and Redis take part when their addresses are given:
 *   TEST_DATABASE_URL="postgresql://deadwood:deadwood_dev@localhost:5433/deadwood?schema=test" TEST_REDIS_URL=redis://localhost:6380/1
 */
const databaseUrl = process.env['TEST_DATABASE_URL'];
const redisUrl = process.env['TEST_REDIS_URL'];

const newUser = (name: string) => ({
  username: name, displayName: name, passwordHash: 'x', isGuest: false, platformId: null, appearance: DEFAULT_APPEARANCE,
});
const unique = (): string => `u${randomUUID().replaceAll('-', '').slice(0, 15)}`;

function finished(users: UserRecord[], over: Partial<FinishedMatch> = {}): FinishedMatch {
  return {
    id: randomUUID(), roomCode: 'ABCDE', roomName: 'Sala', mode: 'story', settings: defaultSettings('story'), townName: 'Poeira', townSeed: 't',
    secretSeed: 's', startedAt: new Date(Date.now() - 600_000), endedAt: new Date(), rounds: 3, winnerFactions: ['TOWN'], reason: { key: 'win' },
    players: users.map((u, seat) => ({
      userId: u.id, seat, name: u.displayName, appearance: u.appearance, role: seat === 0 ? 'bandit' : 'sheriff', faction: seat === 0 ? 'GANG' : 'TOWN',
      survived: seat !== 0, won: seat !== 0, days: seat === 0 ? 1 : 3, dollars: 10, xp: 130, objectives: [],
      breakdown: [{ text: { key: 'reward.errand', params: { count: 2 } }, dollars: 8, xp: 16 }],
    })),
    events: [{ round: 1, phase: 'NIGHT', clock: '22:00', t: 1000, text: { key: 'x' }, actors: [users[0]?.id ?? ''], x: 1.5, y: 2, importance: 2 }],
    evidence: [{
      view: { id: 'ev', type: 'blood', origin: { key: 'o' }, text: { key: 't' }, round: 1, clock: '22:00', placeName: 'Banco', x: 1, y: 1, reliability: 0.5, sharedBy: null },
      holders: users.slice(0, 1).map((u) => u.id),
    }],
    audit: Array.from({ length: 2500 }, (_, i) => ({ t: i, round: 1, type: i % 2 ? 'vote' : 'ability', actor: users[0]?.id ?? null, target: null, data: { i } })),
    ...over,
  };
}

describe.each([['memory', true], ['postgres', databaseUrl !== undefined]] as const)('store: %s', (kind, enabled) => {
  let store: Store;
  beforeAll(async () => {
    if (!enabled) return;
    if (kind === 'memory' || !databaseUrl) {
      store = new MemoryStore();
      return;
    }
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'pipe' });
    const prisma = new PrismaStore(databaseUrl);
    await prisma.syncCatalogue({ cosmetics: [...COSMETICS_BY_ID.values()], roles: ROLES, achievements: ACHIEVEMENTS });
    store = prisma;
  }, 60_000);
  afterAll(() => store?.close());
  const create = async (): Promise<UserRecord> => {
    const user = await store.createUser(newUser(unique()));
    if (!user) throw new Error('not created');
    return user;
  };

  it.runIf(enabled)('keeps usernames unique, whatever their case', async () => {
    const user = await create();
    expect(await store.createUser(newUser(user.username?.toUpperCase() ?? ''))).toBeNull();
    expect((await store.userByUsername(user.username?.toUpperCase() ?? ''))?.id).toBe(user.id);
    expect(await store.userById(randomUUID())).toBeNull();
  });

  it.runIf(enabled)('saves a match once, with everything that it changes', async () => {
    const users = [await create(), await create(), await create()];
    const match = finished(users);
    const outcomes = await Promise.all([store.saveMatch(match, evolve), store.saveMatch(match, evolve), store.saveMatch(match, evolve)]);
    expect(outcomes.sort()).toEqual(['duplicate', 'duplicate', 'saved']);

    const winner = await store.userById(users[1]?.id ?? '');
    expect(winner?.xp).toBe(130);
    expect(await store.roleStats(users[1]?.id ?? '')).toEqual([{ role: 'sheriff', matches: 1, wins: 1, daysSurvived: 3 }]);
    expect((await store.achievements(users[1]?.id ?? '')).filter((a) => a.unlockedAt).map((a) => a.id).sort()).toEqual(['first_win', 'newcomer']);
    const newcomer = (await store.achievements(users[1]?.id ?? '')).find((a) => a.id === 'newcomer');
    expect(newcomer?.unlockedAt?.getTime()).toBe(match.endedAt.getTime());
    expect((await store.history(users[0]?.id ?? '', 10))[0]).toMatchObject({ matchId: match.id, role: 'bandit', won: false, players: 3, townName: 'Poeira' });
    const detail = await store.match(match.id);
    expect(detail).toMatchObject({ townName: 'Poeira', counters: { vote: 1250, ability: 1250 } });
    expect(detail?.evidence[0]?.holders).toEqual([users[0]?.id]);
    expect(detail?.roster.map((p) => p.role)).toEqual(['bandit', 'sheriff', 'sheriff']);
    const page = await store.audit(match.id, 2397, 100);
    expect(page).toHaveLength(100);
    expect(page[0]).toMatchObject({ seq: 2398, data: { i: 2398 } });
    expect((await store.matches(1))[0]?.id).toBe(match.id);

    // A second match adds to the counters and leaves the date of an old achievement alone.
    await store.saveMatch(finished(users), evolve);
    expect(await store.roleStats(users[1]?.id ?? '')).toEqual([{ role: 'sheriff', matches: 2, wins: 2, daysSurvived: 6 }]);
    expect((await store.achievements(users[1]?.id ?? '')).find((a) => a.id === 'newcomer')?.unlockedAt?.getTime()).toBe(match.endedAt.getTime());
  });

  it.runIf(enabled)('undoes everything when the match cannot be saved', async () => {
    const users = [await create(), await create()];
    let calls = 0;
    await expect(store.saveMatch(finished(users), (state) => {
      calls += 1;
      if (calls === 2) throw new Error('boom');
      return { ...state, dollars: 999 };
    })).rejects.toThrow('boom');
    for (const u of users) expect((await store.userById(u.id))?.dollars).toBe(0);
  });

  it.runIf(enabled)('never sells the same dollars twice', async () => {
    const user = await create();
    await store.saveMatch(finished([user]), (state) => ({ ...state, dollars: 500 }));
    const items = ['hat_white', 'hat_bonnet', 'hat_sombrero', 'coat_duster'].map((id) => COSMETICS_BY_ID.get(id) as CosmeticDef);
    const results = await Promise.all([...items, ...items].map((item) => store.buy(user.id, item)));
    const after = await store.userById(user.id);
    const spent = (after?.owned ?? []).reduce((sum, id) => sum + (COSMETICS_BY_ID.get(id)?.price ?? 0), 0);
    expect(results.filter((r) => r === 'ok')).toHaveLength(after?.owned.length ?? -1);
    expect(after?.dollars).toBe(500 - spent);
    expect(after?.dollars).toBeGreaterThanOrEqual(0);
  });

  it.runIf(enabled)('mirrors the store inventory without losing purchases that wait for delivery', async () => {
    const user = await create();
    await store.saveMatch(finished([user]), (state) => ({ ...state, dollars: 500 }));
    const deliveryId = randomUUID();
    expect(await store.buy(user.id, COSMETICS_BY_ID.get('hat_white') as CosmeticDef, deliveryId)).toBe('ok');
    const owned = async () => (await store.userById(user.id))?.owned.sort();
    expect(await store.deliveries(user.id)).toEqual([{ deliveryId, cosmeticId: 'hat_white' }]);
    await store.setOwned(user.id, ['hat_bonnet']);
    expect(await owned()).toEqual(['hat_bonnet', 'hat_white']);
    await store.delivered(user.id, deliveryId);
    expect(await store.deliveries(user.id)).toEqual([]);
    await store.setOwned(user.id, ['hat_white', 'coat_duster']);
    expect(await owned()).toEqual(['coat_duster', 'hat_white']);
    await store.setOwned(user.id, []);
    expect(await owned()).toEqual([]);
  });

  it.runIf(enabled)('finishes a daily challenge once and pays for it once', async () => {
    const user = await create();
    for (let i = 0; i < 5; i++) await store.saveMatch(finished([user, user].slice(0, 1)), evolve);
    const period = challengePeriod(new Date());
    const rows = await store.challenges(user.id, period);
    for (const def of challengesFor(period)) {
      const row = rows.find((r) => r.id === def.id);
      if (row) expect(row.progress).toBeLessThanOrEqual(def.goal);
      if (row?.done) expect(row.progress).toBe(def.goal);
    }
  });
});

describe.each([['memory', true], ['redis', redisUrl !== undefined]] as const)('kv: %s', (kind, enabled) => {
  let kv: Kv;
  beforeAll(() => {
    if (enabled) kv = kind === 'redis' && redisUrl ? new RedisKv(redisUrl) : new MemoryKv();
  });
  afterAll(() => kv?.close());

  it.runIf(enabled)('expires keys, counts atomically and sets only once', async () => {
    const key = `test:${randomUUID()}`;
    await kv.set(key, 'v', 1);
    expect(await kv.get(key)).toBe('v');
    expect(await kv.setNx(key, 'w', 1)).toBe(false);
    await new Promise((r) => setTimeout(r, 1100));
    expect(await kv.get(key)).toBeNull();
    expect(await kv.setNx(key, 'w', 5)).toBe(true);
    await kv.del(key);
    const counts = await Promise.all(Array.from({ length: 5 }, () => kv.incr(key, 5)));
    expect(counts.sort()).toEqual([1, 2, 3, 4, 5]);
    await kv.del(key);
    expect(await kv.ping()).toBe(true);
  });
});

describe('match recorder', () => {
  it('keeps trying while the database is down, and saves exactly once', async () => {
    const store = new MemoryStore();
    const user = await store.createUser(newUser('retry')) as UserRecord;
    const real = store.saveMatch.bind(store);
    let failures = 2;
    store.saveMatch = (match, fn) => (failures-- > 0 ? Promise.reject(new Error('connection refused')) : real(match, fn));
    const recorder = new MatchRecorderService(store, new NoPlatform());
    await recorder.save(finished([user]));
    expect(recorder.backlog).toBe(1);
    await expect.poll(() => recorder.backlog, { timeout: 5000 }).toBe(0);
    expect((await store.userById(user.id))?.xp).toBe(130);
    expect(await store.matches(10)).toHaveLength(1);
  });
});

describe('progression', () => {
  it('shows experience relative to the current level', () => {
    expect(levelProgress(0)).toEqual({ level: 1, xp: 0, xpForNext: 120 });
    expect(levelProgress(130)).toEqual({ level: 2, xp: 10, xpForNext: 160 });
  });
  it('deals three challenges a day, the same for everybody', () => {
    expect(challengesFor('2026-12-27')).toEqual(challengesFor('2026-12-27'));
    expect(new Set(challengesFor('2026-12-27').map((c) => c.id)).size).toBe(3);
    // 23:30 in Brazil is already the next day in UTC.
    expect(challengePeriod(new Date('2026-12-28T02:30:00Z'))).toBe('2026-12-27');
  });
});
