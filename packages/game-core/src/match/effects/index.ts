import { ATTACK_EFFECTS } from './attack.js';
import { DECEIT_EFFECTS } from './deceit.js';
import { INFO_EFFECTS } from './info.js';
import { PROTECTION_EFFECTS } from './protection.js';
import type { EffectHandler } from './types.js';

/** Verbs of the game. A new role only needs code here when it does something nobody did before. */
export const EFFECTS: Readonly<Record<string, EffectHandler>> = {
  ...PROTECTION_EFFECTS, ...ATTACK_EFFECTS, ...DECEIT_EFFECTS, ...INFO_EFFECTS,
};
export type { EffectContext, EffectHandler } from './types.js';
