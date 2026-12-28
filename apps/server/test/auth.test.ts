import type { AuthResponse, Me, ProfileResponse } from '@deadwood/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlatformConfig } from '../src/common/config.js';
import { loadConfig } from '../src/common/config.js';
import { MaselCorpPlatform } from '../src/platform/maselcorp.platform.js';
import { CosmeticsService } from '../src/cosmetics/cosmetics.service.js';
import { STORE, type Store } from '../src/persistence/store.js';
import { fakeEngine } from './fake-engine.js';
import { http, openSocket, startServer, type TestServer } from './harness.js';

let server: TestServer;
beforeAll(async () => {
  server = await startServer({ engine: fakeEngine() });
});
afterAll(() => server.close());

const account = (username: string) => ({ username, displayName: 'Calamity Jane', password: 'cavalo-bravo-1' });

describe('accounts', () => {
  it('registers, keeps the session in an httpOnly cookie and logs out', async () => {
    const res = await http<AuthResponse>(server.url, 'POST', '/auth/register', { body: account('Jane_1') });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/dw_session=.+HttpOnly; SameSite=Lax/);
    expect(res.body.user).toMatchObject({ username: 'Jane_1', isGuest: false, level: 1, dollars: 0, owned: [] });
    expect(JSON.stringify(res.body)).not.toContain('argon2');

    const session = await http<AuthResponse>(server.url, 'GET', '/auth/session', { cookie: res.cookie });
    expect(session.body.user.id).toBe(res.body.user.id);
    await http(server.url, 'POST', '/auth/logout', { cookie: res.cookie, body: {} });
    expect((await http(server.url, 'GET', '/auth/session', { cookie: res.cookie })).status).toBe(401);
    // The socket token dies with its session.
    await expect(openSocket(server.url, { token: session.body.socketToken })).rejects.toThrow('error.unauthorized');
  });

  it('treats usernames as case-insensitive and answers alike to a wrong user and a wrong password', async () => {
    await http(server.url, 'POST', '/auth/register', { body: account('Wild_Bill') });
    expect((await http(server.url, 'POST', '/auth/register', { body: account('wild_bill') })).body).toEqual({ error: { key: 'auth.username_taken' } });
    expect((await http(server.url, 'POST', '/auth/login', { body: { username: 'WILD_BILL', password: 'cavalo-bravo-1' } })).status).toBe(200);
    const wrongPassword = await http(server.url, 'POST', '/auth/login', { body: { username: 'Wild_Bill', password: 'x' } });
    const wrongUser = await http(server.url, 'POST', '/auth/login', { body: { username: 'nobody_here', password: 'x' } });
    expect(wrongPassword).toMatchObject({ status: 401, body: { error: { key: 'auth.invalid_credentials' } } });
    expect(wrongUser.body).toEqual(wrongPassword.body);
  });

  it('lets a guest become an account without losing the profile', async () => {
    const asGuest = await http<AuthResponse>(server.url, 'POST', '/auth/guest', { body: { displayName: 'Forasteiro' } });
    const claimed = await http<AuthResponse>(server.url, 'POST', '/auth/register', { body: account('from_guest'), cookie: asGuest.cookie });
    expect(claimed.body.user).toMatchObject({ id: asGuest.body.user.id, isGuest: false, username: 'from_guest' });
    expect((await http(server.url, 'GET', '/auth/session', { cookie: asGuest.cookie })).status).toBe(401); // rotated
  });

  it('rejects malformed bodies, foreign origins and anonymous access', async () => {
    expect((await http(server.url, 'POST', '/auth/register', { body: { username: 'a b' } })).body).toMatchObject({ error: { key: 'error.invalid_payload' } });
    expect((await http(server.url, 'POST', '/auth/guest', { body: '{oops' })).status).toBe(400);
    expect((await http(server.url, 'POST', '/auth/guest', { body: { displayName: 'x'.repeat(40_000) } })).status).toBe(413);
    expect((await http(server.url, 'POST', '/auth/guest', { body: { displayName: '\u202e\u200b' } })).status).toBe(400);
    const foreign = await http(server.url, 'POST', '/auth/guest', { body: { displayName: 'Jane' }, headers: { origin: 'https://evil.example' } });
    expect(foreign.status).toBe(403);
    for (const path of ['/profile', '/rooms', '/auth/session']) expect((await http(server.url, 'GET', path)).status).toBe(401);
    expect((await http(server.url, 'GET', '/nothing')).body).toEqual({ error: { key: 'error.not_found' } });
  });

  it('throttles password guessing', async () => {
    const strict = await startServer({ engine: fakeEngine(), env: { AUTH_RATE_MULTIPLIER: '1' } });
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await http(strict.url, 'POST', '/auth/login', { body: { username: 'target', password: `guess${i}` } })).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    await strict.close();
  });
});

describe('profile and shop', () => {
  it('sells an item once, only to those who can pay, and dresses only what is owned', async () => {
    const { body, cookie } = await http<AuthResponse>(server.url, 'POST', '/auth/guest', { body: { displayName: 'Comprador' } });
    const buy = (cosmeticId: string) => http<Me>(server.url, 'POST', '/shop/buy', { cookie, body: { cosmeticId } });
    const wear = (hat: string) => http<Me>(server.url, 'PUT', '/profile/appearance', { cookie, body: { ...body.user.appearance, hat } });

    expect((await wear('hat_white')).body).toEqual({ error: { key: 'shop.not_owned', params: { item: 'hat_white' } } });
    expect((await wear('shirt_plain')).status).toBe(403); // an owned item in the wrong slot
    const equip = (extra: object) => http<Me>(server.url, 'PUT', '/profile/appearance', { cookie, body: { ...body.user.appearance, ...extra } });
    for (const extra of [{ effect: 'effect_dust' }, { victory: 'victory_gold_rain' }, { horse: 'horse_bay' }, { horse: 'effect_none' }]) {
      expect((await equip(extra)).status).toBe(403);
    }
    const free = { effect: 'effect_none', victory: 'victory_cheer', horse: 'horse_none' };
    expect((await equip(free)).body).toMatchObject({ appearance: free });
    expect((await buy('hat_white')).body).toMatchObject({ error: { key: 'shop.not_enough_dollars' } });
    expect((await buy('hat_golden')).body).toMatchObject({ error: { key: 'shop.level_too_low' } });
    expect((await buy('hat_nope')).status).toBe(404);

    const store = server.app.get<Store>(STORE);
    await grant(store, body.user.id, 300);
    const results = await Promise.all([buy('hat_white'), buy('hat_white'), buy('hat_white')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await wear('hat_white')).body).toMatchObject({ dollars: 50, owned: ['hat_white'], appearance: { hat: 'hat_white' } });

    const profile = await http<ProfileResponse>(server.url, 'GET', '/profile', { cookie });
    expect(profile.body.challenges).toHaveLength(3);
    expect(profile.body.totals).toEqual({ matches: 1, wins: 0, losses: 1, daysSurvived: 0 });
  });
});

/** Pays through the only door that gives dollars: a finished match. */
async function grant(store: Store, userId: string, dollars: number): Promise<void> {
  await store.saveMatch({
    id: crypto.randomUUID(), endedAt: new Date(), townName: 'X', players: [{ userId, role: 'sheriff', days: 0 }], audit: [], evidence: [], events: [],
  } as unknown as Parameters<Store['saveMatch']>[0], (state) => ({ ...state, dollars: state.dollars + dollars }));
}

describe('MaselCorp Games', () => {
  const config: PlatformConfig = { apiUrl: 'https://platform.test/api/v1', clientId: 'cid', clientSecret: 'shh' };
  const identity = { userId: crypto.randomUUID(), username: 'lu', displayName: 'Lu', sessionId: crypto.randomUUID(), avatarUrl: null };
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it('exchanges a launch token for one stable account, server to server', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const platform = new MaselCorpPlatform(config, {}, (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return (init.body as string).includes('good-token') ? answer(201, identity) : answer(401, { message: 'no' });
    }) as typeof fetch);
    const s = await startServer({ engine: fakeEngine(), platform });
    const first = await http<AuthResponse>(s.url, 'POST', '/auth/platform', { body: { launchToken: 'good-token' } });
    const again = await http<AuthResponse>(s.url, 'POST', '/auth/platform', { body: { launchToken: 'good-token-2' } });
    expect(first.body.user).toMatchObject({ displayName: 'Lu', isGuest: false });
    expect(again.body.user.id).toBe(first.body.user.id);
    expect(calls[0]).toMatchObject({ url: 'https://platform.test/api/v1/integration/auth/validate', init: { headers: { 'x-masel-client-id': 'cid', 'x-masel-client-secret': 'shh' } } });
    expect(await http(s.url, 'POST', '/auth/platform', { body: { launchToken: 'bad-token-1' } }))
      .toMatchObject({ status: 401, body: { error: { key: 'auth.invalid_launch_token' } } });
    await s.close();
  });

  it('reports in order, retries outages and never throws', async () => {
    const paths: string[] = [];
    let failures = 2;
    const platform = new MaselCorpPlatform(config, { backoffMs: 1 }, (async (url: string) => {
      if (failures-- > 0) throw new TypeError('network down');
      paths.push(new URL(url).pathname.replace('/api/v1/integration', ''));
      return answer(201, { id: crypto.randomUUID() });
    }) as typeof fetch);
    platform.matchStarted('m1', ['a', 'b'], { mode: 'story', players: 5 });
    platform.matchFinished('m1', [{ platformId: 'a', totals: { matches: 1, wins: 1, daysSurvived: 2 }, unlocked: ['newcomer'] }]);
    await expect.poll(() => paths).toEqual([
      '/matches', '/matches/players', '/matches/finish', '/statistics', '/statistics', '/statistics', '/achievements',
    ]);
  });

  it('lets nobody in but the store when it is required, and keeps the cookie in its own folder', async () => {
    const platform = new MaselCorpPlatform(config, {}, (async () => answer(201, identity)) as unknown as typeof fetch);
    const s = await startServer({
      engine: fakeEngine(), platform,
      env: { MASEL_API_URL: 'https://store.test/api/v1', MASEL_CLIENT_ID: 'cid', MASEL_CLIENT_SECRET: 'shh', MASEL_REQUIRED: '1', PUBLIC_PATH: '/deadwood/' },
    });
    expect((await http(s.url, 'GET', '/auth/entry')).body).toEqual({ storeUrl: 'https://store.test' });
    for (const [path, body] of [['guest', { displayName: 'Jane' }], ['register', account('Jane_9')], ['login', { username: 'Jane_9', password: 'cavalo-bravo-1' }]] as const) {
      expect(await http(s.url, 'POST', `/auth/${path}`, { body })).toMatchObject({ status: 403, body: { error: { key: 'auth.platform_only' } } });
    }
    const res = await http<AuthResponse>(s.url, 'POST', '/auth/platform', { body: { launchToken: 'good-token' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain('Path=/deadwood/');
    await s.close();
    expect((await http(server.url, 'GET', '/auth/entry')).body).toEqual({ storeUrl: null });
  });

  it('follows the store inventory: purchases go there, sales and trades come back', async () => {
    // A stand-in for the store that keeps copies by reference, as the real one does.
    const copies = new Map<string, string>();
    const catalogues: { items: { key: string; rarity: string }[] }[] = [];
    let down = false;
    let calls = 0;
    const platform = new MaselCorpPlatform(config, { backoffMs: 1 }, (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname.replace('/api/v1/integration', '');
      if (path === '/auth/validate') return answer(201, identity);
      calls += 1;
      if (down) throw new TypeError('network down');
      const body = init.body ? JSON.parse(init.body as string) as Record<string, string> : {};
      if (path === '/catalog') catalogues.push(body as never);
      if (path === '/inventory/grant') copies.set(body['reference'] ?? '', body['key'] ?? '');
      if (path === `/inventory/${identity.userId}`) return answer(200, { items: [...copies.values()].map((key) => ({ id: crypto.randomUUID(), key })) });
      return answer(200, {});
    }) as typeof fetch);
    const s = await startServer({ engine: fakeEngine(), platform });
    const store = s.app.get<Store>(STORE);
    const cosmetics = s.app.get(CosmeticsService);
    const login = await http<AuthResponse>(s.url, 'POST', '/auth/platform', { body: { launchToken: 'good-token' } });
    const { cookie, body: { user } } = login;
    const refreshed = async () => {
      await cosmetics.refresh(user.id, true);
      return (await http<ProfileResponse>(s.url, 'GET', '/profile', { cookie })).body.me;
    };
    await grant(store, user.id, 1000);

    // Bought in the game: the store gets one copy, however often the server refreshes.
    expect((await http<Me>(s.url, 'POST', '/shop/buy', { cookie, body: { cosmeticId: 'hat_white' } })).body).toMatchObject({ dollars: 750, owned: ['hat_white'] });
    await refreshed();
    expect([...copies.values()]).toEqual(['hat_white']);
    expect((await http<Me>(s.url, 'PUT', '/profile/appearance', { cookie, body: { ...user.appearance, hat: 'hat_white', horse: 'horse_bay' } })).status).toBe(403);
    expect((await http<Me>(s.url, 'PUT', '/profile/appearance', { cookie, body: { ...user.appearance, hat: 'hat_white' } })).body.appearance.hat).toBe('hat_white');

    // Traded away there for something else: it leaves the game, and the head, too.
    copies.clear();
    copies.set('trade', 'horse_bay');
    copies.set('retired', 'hat_that_no_longer_exists');
    const after = await refreshed();
    expect(after).toMatchObject({ owned: ['horse_bay'], dollars: 750 });
    expect(after.appearance.hat).toBe('hat_cattleman');
    expect((await http<Me>(s.url, 'PUT', '/profile/appearance', { cookie, body: { ...after.appearance, horse: 'horse_bay' } })).status).toBe(200);

    // Store out of reach: the purchase holds, nothing is lost, and the delivery happens later, once.
    down = true;
    expect((await http<Me>(s.url, 'POST', '/shop/buy', { cookie, body: { cosmeticId: 'hat_bonnet' } })).body.owned.sort()).toEqual(['hat_bonnet', 'horse_bay']);
    expect((await refreshed()).owned.sort()).toEqual(['hat_bonnet', 'horse_bay']);
    // Several purchases waiting cost one timeout, not one each: this runs while somebody waits to sign in.
    await grant(store, user.id, 1000);
    expect((await http<Me>(s.url, 'POST', '/shop/buy', { cookie, body: { cosmeticId: 'hat_white' } })).status).toBeLessThan(300);
    calls = 0;
    expect((await refreshed()).owned.sort()).toEqual(['hat_bonnet', 'hat_white', 'horse_bay']);
    expect(calls).toBe(1);
    down = false;
    await refreshed();
    expect((await refreshed()).owned.sort()).toEqual(['hat_bonnet', 'hat_white', 'horse_bay']);
    expect([...copies.values()].filter((key) => key === 'hat_bonnet')).toHaveLength(1);

    platform.online(1);
    await expect.poll(() => catalogues.length).toBe(1);
    expect(catalogues[0]?.items).toContainEqual({ key: 'hat_golden', name: expect.any(String), description: 'Chapéu', rarity: 'LEGENDARY' });
    expect(catalogues[0]?.items.some((item) => item.key === 'hat_none')).toBe(false);
    await s.close();
  });

  it('is off by default', async () => {
    expect(await http(server.url, 'POST', '/auth/platform', { body: { launchToken: 'whatever-token' } })).toMatchObject({ status: 503 });
  });
});

describe('configuration', () => {
  it('refuses to start production without its services, and half-configured integrations', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('DATABASE_URL, REDIS_URL, ALLOWED_ORIGINS');
    expect(() => loadConfig({ MASEL_API_URL: 'https://x.test' })).toThrow('must be set together');
    expect(() => loadConfig({ MASEL_REQUIRED: '1' })).toThrow('must be set together');
    expect(() => loadConfig({ PUBLIC_PATH: 'deadwood' })).toThrow('PUBLIC_PATH');
    expect(() => loadConfig({ ADMIN_TOKEN: 'short' })).toThrow('ADMIN_TOKEN');
    expect(loadConfig({})).toMatchObject({ databaseUrl: null, redisUrl: null, port: 4100 });
  });
});
