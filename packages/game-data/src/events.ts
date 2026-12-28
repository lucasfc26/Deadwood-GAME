import type { EffectSpec, PlaceKind, TownEventId, Weather } from '@deadwood/shared';

export interface TownEventDef {
  id: TownEventId;
  nameKey: `event.${TownEventId}.name`;
  descKey: `event.${TownEventId}.desc`;
  icon: string;
  /** Chance per eligible phase at frequency 1; multiplied by settings.events.frequency. */
  probability: number;
  phases: ('DAY' | 'NIGHT')[];
  conditions: {
    minRound: number;
    /** Not again until this many rounds have passed. */
    cooldownRounds: number;
    maxPerMatch: number;
    /** The town must have this place. */
    place?: PlaceKind;
    minAlive?: number;
  };
  /** Fraction of the phase it lasts. */
  duration: { min: number; max: number };
  /** Interpreted by game-core's event registry. */
  effects: EffectSpec[];
  weather?: Weather;
}

const ev = (e: Omit<TownEventDef, 'nameKey' | 'descKey'>): TownEventDef => ({
  ...e, nameKey: `event.${e.id}.name`, descKey: `event.${e.id}.desc`,
});

export const TOWN_EVENTS: readonly TownEventDef[] = [
  ev({
    id: 'sandstorm', icon: 'wind', probability: 0.3, phases: ['DAY', 'NIGHT'], weather: 'dusty',
    conditions: { minRound: 1, cooldownRounds: 2, maxPerMatch: 2 },
    duration: { min: 0.35, max: 0.55 },
    effects: [{ type: 'sight', params: { factor: 0.55 } }, { type: 'footprints', params: { decay: 6 } }],
  }),
  ev({
    id: 'blackout', icon: 'lamp_off', probability: 0.35, phases: ['NIGHT'],
    conditions: { minRound: 1, cooldownRounds: 2, maxPerMatch: 2 },
    duration: { min: 0.4, max: 0.7 },
    effects: [{ type: 'darken', params: { fraction: 0.5, min: 2 } }],
  }),
  ev({
    id: 'bank_heist', icon: 'safe', probability: 0.3, phases: ['DAY', 'NIGHT'],
    conditions: { minRound: 2, cooldownRounds: 4, maxPerMatch: 1, place: 'bank', minAlive: 4 },
    duration: { min: 0.4, max: 0.6 },
    effects: [{ type: 'open_vault', params: { sacks: 3, dollars: 20, reward: 10 } }],
  }),
  ev({
    id: 'train_arrival', icon: 'train', probability: 0.4, phases: ['DAY'],
    conditions: { minRound: 1, cooldownRounds: 1, maxPerMatch: 3, place: 'station' },
    duration: { min: 0.4, max: 0.6 },
    effects: [{ type: 'freight', params: { parcels: 3 } }],
  }),
  ev({
    id: 'wanted', icon: 'poster', probability: 0.35, phases: ['DAY'],
    conditions: { minRound: 1, cooldownRounds: 2, maxPerMatch: 2, minAlive: 4 },
    duration: { min: 0.75, max: 1 },
    effects: [{ type: 'manhunt', params: { dollars: 25 } }],
  }),
];
export const TOWN_EVENTS_BY_ID: ReadonlyMap<TownEventId, TownEventDef> = new Map(TOWN_EVENTS.map((e) => [e.id, e]));
