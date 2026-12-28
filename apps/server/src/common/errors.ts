import type { Msg } from '@deadwood/shared';

/**
 * An expected failure that the player should read about. Everything else is a bug: it is logged with its stack and
 * the client only sees `error.internal`.
 */
export class AppError extends Error {
  constructor(readonly status: number, readonly key: string, readonly params?: Msg['params']) {
    super(key);
    this.name = 'AppError';
  }
  toMsg(): Msg {
    return this.params ? { key: this.key, params: this.params } : { key: this.key };
  }
}

export const INTERNAL_ERROR: Msg = { key: 'error.internal' };

export function toMsg(err: unknown): Msg {
  return err instanceof AppError ? err.toMsg() : INTERNAL_ERROR;
}
