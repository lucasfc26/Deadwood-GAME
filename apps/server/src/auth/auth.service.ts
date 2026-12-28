import { Inject, Injectable } from '@nestjs/common';
import { randomAppearance } from '@deadwood/game-data';
import type { GuestBody, LoginBody, RegisterBody } from '@deadwood/protocol';
import { Rng } from '@deadwood/shared';
import { KV, type Kv } from '../cache/kv.js';
import { randomToken, sha256 } from '../common/crypto.js';
import { AppError } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import { cleanText } from '../common/text.js';
import { STORE, type Store, type UserRecord } from '../persistence/store.js';
import { PLATFORM, type Platform } from '../platform/platform.js';
import { hashPassword, verifyNothing, verifyPassword } from './passwords.js';
import type { Session } from './sessions.service.js';

const log = createLog('auth');
const newLook = () => randomAppearance(new Rng(randomToken(12)));

function displayName(raw: string): string {
  const name = cleanText(raw).slice(0, 20);
  if (name.length < 2) throw new AppError(400, 'auth.invalid_name');
  return name;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(KV) private readonly kv: Kv,
    @Inject(PLATFORM) private readonly platform: Platform,
  ) {}

  /** Registering while playing as a guest keeps the guest's progress. */
  async register(body: RegisterBody, current: Session | null): Promise<UserRecord> {
    const account = { username: body.username, displayName: displayName(body.displayName), passwordHash: await hashPassword(body.password) };
    const guest = current ? await this.store.userById(current.userId) : null;
    const user = guest?.isGuest
      ? await this.store.claimGuest(guest.id, account)
      : await this.store.createUser({ ...account, isGuest: false, platformId: null, appearance: newLook() });
    if (!user) throw new AppError(409, 'auth.username_taken');
    log.info('account registered', { userId: user.id, fromGuest: guest?.isGuest ?? false });
    return user;
  }

  async login(body: LoginBody): Promise<UserRecord> {
    const user = await this.store.userByUsername(body.username);
    const valid = user?.passwordHash ? await verifyPassword(user.passwordHash, body.password) : await verifyNothing(body.password);
    // One answer for both cases: do not confirm that a username exists.
    if (!user || !valid) throw new AppError(401, 'auth.invalid_credentials');
    await this.store.touch(user.id);
    return user;
  }

  async guest(body: GuestBody): Promise<UserRecord> {
    const user = await this.store.createUser({
      username: null, displayName: displayName(body.displayName), passwordHash: null, isGuest: true, platformId: null, appearance: newLook(),
    });
    if (!user) throw new Error('guest creation cannot conflict');
    return user;
  }

  async platformLogin(launchToken: string): Promise<{ user: UserRecord; platformSessionId: string }> {
    const identity = await this.platform.authenticate(launchToken);
    // The launch token travels in a URL, so it may sit in histories and logs: it stops working soon after its first use.
    // A few seconds of grace cover a page that asks twice while loading.
    const key = `launch:${sha256(launchToken)}`;
    if (!(await this.kv.setNx(key, String(Date.now()), 900)) && Date.now() - Number(await this.kv.get(key)) > 20_000) {
      throw new AppError(401, 'auth.launch_token_used');
    }
    const name = cleanText(identity.displayName || identity.username).slice(0, 20).padEnd(2, '_');
    const existing = await this.store.userByPlatformId(identity.userId);
    if (existing) {
      if (existing.displayName !== name) await this.store.setDisplayName(existing.id, name);
      await this.store.touch(existing.id);
      return { user: { ...existing, displayName: name }, platformSessionId: identity.sessionId };
    }
    const user = await this.store.createUser({
      username: null, displayName: name, passwordHash: null, isGuest: false, platformId: identity.userId, appearance: newLook(),
    }) ?? await this.store.userByPlatformId(identity.userId); // lost a race against a second tab
    if (!user) throw new Error('platform account could not be created');
    log.info('platform account linked', { userId: user.id });
    return { user, platformSessionId: identity.sessionId };
  }
}
