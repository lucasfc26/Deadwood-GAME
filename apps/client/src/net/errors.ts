import type { Msg } from '@deadwood/shared';

/** Any failure of the REST or realtime channel, always carrying a translatable reason. */
export class NetError extends Error {
  constructor(readonly msg: Msg, readonly status = 0) {
    super(msg.key);
    this.name = 'NetError';
  }
}

export const isMsg = (v: unknown): v is Msg =>
  typeof v === 'object' && v !== null && 'key' in v && typeof (v as { key: unknown }).key === 'string';

export const toMsg = (e: unknown): Msg => (e instanceof NetError ? e.msg : { key: 'error.unknown' });
