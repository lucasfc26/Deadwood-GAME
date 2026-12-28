import { EventEmitter } from 'node:events';
import { Inject, Injectable } from '@nestjs/common';
import { KV, type Kv } from '../cache/kv.js';
import { CONFIG, type AppConfig } from '../common/config.js';
import { randomToken, sha256 } from '../common/crypto.js';

export interface Session {
  userId: string;
  /** Hash of the cookie token: identifies the session without being able to impersonate it. */
  key: string;
  /** Session on MaselCorp Games, when the player came from there. */
  platformSessionId?: string;
}
interface StoredSession {
  userId: string;
  platformSessionId?: string;
}

@Injectable()
export class SessionsService {
  /** 'ended' (session key): the gateway closes the sockets opened with it. */
  readonly events = new EventEmitter<{ ended: [string] }>();

  constructor(@Inject(KV) private readonly kv: Kv, @Inject(CONFIG) private readonly config: AppConfig) {}

  /** Returns the secret that goes into the cookie. Only its hash is stored. */
  async create(userId: string, platformSessionId?: string): Promise<{ token: string; session: Session }> {
    const token = randomToken();
    const key = sha256(token);
    const stored: StoredSession = platformSessionId ? { userId, platformSessionId } : { userId };
    await this.kv.set(`session:${key}`, JSON.stringify(stored), this.config.sessionTtlSeconds);
    return { token, session: { ...stored, key } };
  }

  async resolve(token: string | undefined): Promise<Session | null> {
    return token ? this.byKey(sha256(token)) : null;
  }
  private async byKey(key: string): Promise<Session | null> {
    const raw = await this.kv.get(`session:${key}`);
    return raw ? { ...(JSON.parse(raw) as StoredSession), key } : null;
  }

  /** Active players are never logged out in the middle of a season. */
  async extend({ key, ...stored }: Session): Promise<void> {
    await this.kv.set(`session:${key}`, JSON.stringify(stored), this.config.sessionTtlSeconds);
  }

  async destroy(session: Session): Promise<void> {
    await this.kv.del(`session:${session.key}`);
    this.events.emit('ended', session.key);
  }

  /** Page scripts can read this one, so it lives for minutes and only opens sockets. */
  async issueSocketToken(session: Session): Promise<string> {
    const token = randomToken();
    await this.kv.set(`socket:${sha256(token)}`, session.key, this.config.socketTokenTtlSeconds);
    return token;
  }
  async resolveSocketToken(token: string): Promise<Session | null> {
    const key = await this.kv.get(`socket:${sha256(token)}`);
    return key ? this.byKey(key) : null;
  }
}
