import { AppError } from '../common/errors.js';
import type { Platform, PlatformIdentity } from './platform.js';

/** Default: the game stands on its own. */
export class NoPlatform implements Platform {
  readonly enabled = false;
  async authenticate(): Promise<PlatformIdentity> {
    throw new AppError(503, 'auth.platform_disabled');
  }
  async inventory(): Promise<string[]> {
    return [];
  }
  async grantItem(): Promise<void> {}
  matchStarted(): void {}
  matchFinished(): void {}
  matchAborted(): void {}
  playerDisconnected(): void {}
  playerReconnected(): void {}
  online(): void {}
  close(): void {}
}
