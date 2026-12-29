import type { ContentKey } from '@deadwood/game-data';
import type { AbilityDef, EffectSpec } from '@deadwood/shared';
import type { GameMsg, Match, Player, ResolvedTarget } from '../state.js';

export interface EffectContext {
  m: Match;
  actor: Player;
  ability: AbilityDef;
  effect: EffectSpec;
  target: ResolvedTarget;
}
export interface Conspicuous {
  act: ContentKey;
  weight: number;
  /** Sleight of hand: only noticed this close (default: as far as one can see)... */
  radius?: number;
  /** ...and only sometimes. */
  chance?: number;
  /** The target does not notice what is being done to them. */
  targetBlind?: boolean;
}
export interface EffectHandler {
  /** Extra validation when the ability is requested. */
  check?(ctx: EffectContext): GameMsg | null;
  /** For delayed effects: something to register at the moment of use. */
  queued?(ctx: EffectContext): void;
  /** `usedAt`: ms since match start when the ability was used (earlier than now for delayed effects). */
  run(ctx: EffectContext, usedAt: number): void;
  /** Leaves witnesses and weighs on later readings of behaviour. */
  conspicuous?: Conspicuous;
  /** Takes effect even if whoever used it died meanwhile. */
  outlivesActor?: boolean;
}
export const num = (ctx: EffectContext, key: string, fallback: number): number => {
  const v = ctx.effect.params?.[key];
  return typeof v === 'number' ? v : fallback;
};
export const flag = (ctx: EffectContext, key: string): boolean => ctx.effect.params?.[key] === true;
export const text = (ctx: EffectContext, key: string): string => String(ctx.effect.params?.[key] ?? '');
