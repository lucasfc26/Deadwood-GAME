/** How big a town is generated. It travels inside the seed, so that everybody who has the seed builds the same town. */
export const TOWN_SIZES = ['small', 'medium', 'large'] as const;
export type TownSize = (typeof TOWN_SIZES)[number];
/** auto: whatever suits the number of players. */
export const MAP_SIZES = ['auto', ...TOWN_SIZES] as const;
export type MapSize = (typeof MAP_SIZES)[number];

export const townSizeFor = (size: MapSize, players: number): TownSize => (size !== 'auto' ? size : players <= 5 ? 'small' : players <= 9 ? 'medium' : 'large');

/** Medium leaves the seed alone: seeds from before there were sizes keep their town. */
export const sizedSeed = (seed: string, size: TownSize): string => (size === 'medium' ? seed : `${seed}.${size}`);
export const sizeOfSeed = (seed: string): TownSize => (seed.endsWith('.small') ? 'small' : seed.endsWith('.large') ? 'large' : 'medium');
