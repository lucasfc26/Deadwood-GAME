import type { Msg } from '@deadwood/shared';
import type { ContentKey } from '@deadwood/game-data';
import { msg } from './core.js';
import type { GameMsg } from './state.js';

/** A refused command. It becomes `{ ok: false, error }` at the engine's door; nothing else catches it. */
export class RuleError extends Error {
  constructor(readonly msg: GameMsg) {
    super(msg.key);
  }
}
export const fail = (key: ContentKey, params?: Msg['params']): never => {
  throw new RuleError(msg(key, params));
};
