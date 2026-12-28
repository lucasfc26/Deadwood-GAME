import type { AuthResponse } from '@deadwood/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetError, type RestApi, type SocketApi } from '../net';
import { useMatch, useSession } from '../state';
import { continueHere, resume } from './account';
import { saloonNearness } from './saloon';

const offline = new NetError({ key: 'error.offline' });
const someone = { user: { id: 'u' }, socketToken: 't' } as unknown as AuthResponse;
const services = (session: RestApi['session'], platform: RestApi['platform'] = vi.fn()) => ({
  rest: { session, platform } as unknown as RestApi,
  socket: { connect: vi.fn(), disconnect: vi.fn() } as unknown as SocketApi,
});
const state = () => useSession.getState();

describe('arriving before the server', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(async () => {
    state().setBootError(false);
    await vi.advanceTimersByTimeAsync(2000);
    vi.useRealTimers();
  });

  it('keeps knocking and lets the player in once it answers', async () => {
    const session = vi.fn<RestApi['session']>().mockRejectedValueOnce(offline).mockRejectedValueOnce(offline).mockResolvedValue(someone);
    await resume(services(session));
    expect(state()).toMatchObject({ bootError: true, status: 'anonymous' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(state().bootError).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(state()).toMatchObject({ bootError: false, status: 'authenticated' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(session).toHaveBeenCalledTimes(3);
  });
  it('opens the sign-in screen when the server answers that nobody is signed in', async () => {
    await resume(services(vi.fn<RestApi['session']>().mockRejectedValueOnce(offline).mockRejectedValue(new NetError({ key: 'error.unauthorized' }, 401))));
    await vi.advanceTimersByTimeAsync(2000);
    expect(state()).toMatchObject({ bootError: false, status: 'anonymous' });
  });
  it('does not lose the platform token to a server that was not there yet', async () => {
    const platform = vi.fn<RestApi['platform']>().mockRejectedValueOnce(offline).mockResolvedValue(someone);
    await resume(services(vi.fn<RestApi['session']>().mockRejectedValue(offline), platform), 'token');
    await vi.advanceTimersByTimeAsync(2000);
    expect(platform).toHaveBeenLastCalledWith({ launchToken: 'token' });
    expect(state().status).toBe('authenticated');
  });
});

describe('continue here', () => {
  it('takes the seat back while the session lives, and returns to the sign-in screen when it does not', async () => {
    const s = services(vi.fn<RestApi['session']>().mockResolvedValueOnce(someone).mockRejectedValue(new NetError({ key: 'error.unauthorized' }, 401)));
    s.rest.logout = vi.fn(async () => undefined);
    await continueHere(s);
    expect(s.socket.connect).toHaveBeenCalledOnce();
    expect(state().status).toBe('authenticated');
    useMatch.setState({ matchId: 'm1' });
    await continueHere(s);
    expect(state().status).toBe('anonymous');
    expect(useMatch.getState().matchId).toBeNull();
    expect(s.socket.connect).toHaveBeenCalledOnce();
  });
});

describe('the saloon piano', () => {
  const map = { buildings: [{ kind: 'saloon', rect: { x: 10, y: 10, w: 8, h: 6 } }] } as unknown as Parameters<typeof saloonNearness>[0];
  it('is loudest inside and fades along the street', () => {
    const at = (x: number) => saloonNearness(map, { x, y: 12 }, 'street');
    expect(saloonNearness(map, { x: 12, y: 12 }, 'saloon')).toBe(1);
    expect(at(19)).toBeGreaterThan(at(24));
    expect(at(24)).toBeGreaterThan(0);
    expect(at(40)).toBe(0);
    expect(saloonNearness(null, { x: 0, y: 0 }, null)).toBe(0);
  });
});
