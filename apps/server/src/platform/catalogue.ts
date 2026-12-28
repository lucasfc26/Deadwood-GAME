import { ACHIEVEMENTS, CONTENT_PT_BR, COSMETICS, type CosmeticSlot, type Rarity } from '@deadwood/game-data';

/** Keys of the numbers reported after each match. */
export const STATISTIC = { matches: 'deadwood_matches', wins: 'deadwood_wins', daysSurvived: 'deadwood_days_survived' } as const;

const SLOT: Record<CosmeticSlot, string> = {
  hat: 'Chapéu', shirt: 'Camisa', coat: 'Casaco', pants: 'Calça', boots: 'Botas', bandana: 'Lenço', glasses: 'Óculos',
  accessory: 'Acessório', gesture: 'Gesto', victory: 'Comemoração de vitória', effect: 'Efeito', horse: 'Cavalo',
};
const RARITY: Record<Rarity, string> = { common: 'COMMON', uncommon: 'UNCOMMON', rare: 'RARE', legendary: 'LEGENDARY' };

const text = (key: string): string => {
  const value = CONTENT_PT_BR[key];
  if (!value) throw new Error(`missing text: ${key}`);
  return value;
};

/**
 * What the store must know about DEADWOOD, straight from game-data: a new achievement or cosmetic reaches it when the
 * server starts. Free items are left out, since everybody has them.
 */
export const CATALOGUE = {
  minPlayers: 4,
  maxPlayers: 12,
  achievements: ACHIEVEMENTS.map((a) => ({ key: a.id, name: text(a.nameKey), description: text(a.descKey) })),
  statistics: [
    { key: STATISTIC.matches, label: 'Partidas' },
    { key: STATISTIC.wins, label: 'Vitórias' },
    { key: STATISTIC.daysSurvived, label: 'Dias sobrevividos' },
  ],
  items: COSMETICS.filter((c) => c.price > 0).map((c) => ({
    key: c.id, name: text(c.nameKey), description: SLOT[c.slot], rarity: RARITY[c.rarity],
  })),
};
