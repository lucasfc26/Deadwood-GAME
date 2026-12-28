import type {
  ApiError, AuthEntry, AuthResponse, BuyBody, GuestBody, LoginBody, Me, PlatformLoginBody, ProfileResponse, RegisterBody, RoomSummary,
} from '@deadwood/protocol';
import type { Appearance } from '@deadwood/shared';
import { isMsg, NetError } from './errors';

export interface RestApi {
  /** How people sign in here. */
  entry(): Promise<AuthEntry>;
  register(body: RegisterBody): Promise<AuthResponse>;
  login(body: LoginBody): Promise<AuthResponse>;
  guest(body: GuestBody): Promise<AuthResponse>;
  platform(body: PlatformLoginBody): Promise<AuthResponse>;
  logout(): Promise<void>;
  session(): Promise<AuthResponse>;
  profile(): Promise<ProfileResponse>;
  saveAppearance(appearance: Appearance): Promise<Me>;
  buy(body: BuyBody): Promise<Me>;
  rooms(): Promise<RoomSummary[]>;
}

const TIMEOUT_MS = 12_000;

export function createRestClient(base = '/api', fetcher: typeof fetch = (...a) => fetch(...a)): RestApi {
  async function call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetcher(base + path, {
        method,
        credentials: 'same-origin',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
    } catch (e) {
      throw new NetError({ key: e instanceof DOMException && e.name === 'TimeoutError' ? 'error.timeout' : 'error.offline' });
    }
    const text = await res.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    if (!res.ok) {
      const error = (data as Partial<ApiError> | undefined)?.error;
      if (isMsg(error)) throw new NetError(error, res.status);
      const key = res.status === 401 ? 'error.unauthorized' : res.status === 429 ? 'error.rate_limited' : res.status >= 500 ? 'error.offline' : 'error.unknown';
      throw new NetError({ key }, res.status);
    }
    return data as T;
  }

  return {
    entry: () => call('GET', '/auth/entry'),
    register: (b) => call('POST', '/auth/register', b),
    login: (b) => call('POST', '/auth/login', b),
    guest: (b) => call('POST', '/auth/guest', b),
    platform: (b) => call('POST', '/auth/platform', b),
    logout: () => call('POST', '/auth/logout', {}),
    session: () => call('GET', '/auth/session'),
    profile: () => call('GET', '/profile'),
    saveAppearance: (a) => call('PUT', '/profile/appearance', a),
    buy: (b) => call('POST', '/shop/buy', b),
    rooms: () => call('GET', '/rooms'),
  };
}
