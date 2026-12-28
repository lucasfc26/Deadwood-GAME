import type { FactionId } from '@deadwood/shared';

export interface FactionDef {
  id: FactionId;
  nameKey: `faction.${FactionId}.name`;
  descKey: `faction.${FactionId}.desc`;
  color: string;
  icon: string;
  /** Exactly one living member always holds this ability, so that the faction can never be left unable to act. */
  heirloomAbility: string | null;
}

export const FACTION_DEFS: Record<FactionId, FactionDef> = {
  TOWN: { id: 'TOWN', nameKey: 'faction.TOWN.name', descKey: 'faction.TOWN.desc', color: '#6c7f9b', icon: 'star', heirloomAbility: null },
  GANG: { id: 'GANG', nameKey: 'faction.GANG.name', descKey: 'faction.GANG.desc', color: '#8d3832', icon: 'skull', heirloomAbility: 'murder' },
  NEUTRAL: { id: 'NEUTRAL', nameKey: 'faction.NEUTRAL.name', descKey: 'faction.NEUTRAL.desc', color: '#b88b4a', icon: 'dice', heirloomAbility: null },
};
