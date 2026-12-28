import {
  BEARD_STYLES, BODY_TYPES, FACE_STYLES, HAIR_COLORS, HAIR_STYLES, SKIN_TONES, type Appearance, type Rng,
} from '@deadwood/shared';

export const COSMETIC_SLOTS = [
  'hat', 'shirt', 'coat', 'pants', 'boots', 'bandana', 'glasses', 'accessory', 'gesture', 'victory', 'effect', 'horse',
] as const;
export type CosmeticSlot = (typeof COSMETIC_SLOTS)[number];
export type WearableSlot = 'hat' | 'shirt' | 'coat' | 'pants' | 'boots' | 'bandana' | 'glasses' | 'accessory';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary';

export interface CosmeticDef {
  id: string;
  slot: CosmeticSlot;
  nameKey: string;
  rarity: Rarity;
  /** Deadwood dollars. 0 = owned by everyone. */
  price: number;
  /** Mesh archetype the art builder knows how to model. */
  shape: string;
  colors: string[];
  minLevel: number;
}

const c = (
  slot: CosmeticSlot, name: string, shape: string, colors: string[], price = 0, rarity: Rarity = 'common', minLevel = 1,
): CosmeticDef => ({ id: `${slot}_${name}`, slot, nameKey: `cosmetic.${slot}_${name}`, rarity, price, shape, colors, minLevel });

export const COSMETICS: readonly CosmeticDef[] = [
  c('hat', 'none', 'none', []),
  c('hat', 'cattleman', 'cattleman', ['#7a4a2b', '#3a241a']),
  c('hat', 'gambler', 'flat', ['#29231f', '#8d3832']),
  c('hat', 'straw', 'cattleman', ['#d8b066', '#8a583b']),
  c('hat', 'bowler', 'bowler', ['#3a3431', '#6c7f9b']),
  c('hat', 'white', 'cattleman', ['#ece2cf', '#b88b4a'], 250, 'uncommon'),
  c('hat', 'sombrero', 'sombrero', ['#c58b55', '#8d3832'], 400, 'uncommon'),
  c('hat', 'top', 'top', ['#1f1b1a', '#6b3f7a'], 600, 'rare', 3),
  c('hat', 'bonnet', 'bonnet', ['#e8d8b8', '#8fa6c4'], 200, 'uncommon'),
  c('hat', 'coonskin', 'coonskin', ['#6b4a32', '#2c1f18'], 700, 'rare', 4),
  c('hat', 'conductor', 'cap', ['#24344f', '#d4ad71'], 500, 'rare', 2),
  c('hat', 'feathered', 'feathered', ['#8d3832', '#71836b'], 900, 'rare', 6),
  c('hat', 'golden', 'cattleman', ['#e2b23c', '#fff0b0'], 2500, 'legendary', 10),
  c('shirt', 'plain', 'plain', ['#e8d8b8']),
  c('shirt', 'red', 'plain', ['#a8423a']),
  c('shirt', 'blue', 'plain', ['#6c7f9b']),
  c('shirt', 'sage', 'plain', ['#71836b']),
  c('shirt', 'plaid', 'plaid', ['#8d3832', '#29231f'], 150),
  c('shirt', 'striped', 'striped', ['#e8d8b8', '#6c7f9b'], 150),
  c('shirt', 'corset', 'corset', ['#6b3f7a', '#e8d8b8'], 350, 'uncommon'),
  c('shirt', 'frilled', 'frilled', ['#f3ead8', '#b88b4a'], 450, 'rare', 3),
  c('coat', 'none', 'none', []),
  c('coat', 'vest', 'vest', ['#563a2c', '#b88b4a']),
  c('coat', 'vest_wine', 'vest', ['#8d3832', '#d4ad71'], 200),
  c('coat', 'duster', 'duster', ['#8a6a48', '#563a2c'], 450, 'uncommon'),
  c('coat', 'duster_black', 'duster', ['#2b2624', '#5a5049'], 800, 'rare', 4),
  c('coat', 'poncho', 'poncho', ['#8d3832', '#d4ad71'], 550, 'uncommon', 2),
  c('coat', 'suit', 'suit', ['#3b4356', '#e8d8b8'], 600, 'rare', 3),
  c('coat', 'fringe', 'fringe', ['#b07a45', '#7a4a2b'], 700, 'rare', 5),
  c('coat', 'apron', 'apron', ['#d9c8a4', '#8a583b'], 180),
  c('pants', 'brown', 'plain', ['#5b4030']),
  c('pants', 'denim', 'plain', ['#46597a']),
  c('pants', 'charcoal', 'plain', ['#38322f']),
  c('pants', 'chaps', 'chaps', ['#5b4030', '#a87443'], 350, 'uncommon'),
  c('pants', 'striped', 'striped', ['#38322f', '#6f665f'], 200),
  c('pants', 'skirt', 'skirt', ['#7d4a52', '#e8d8b8'], 0),
  c('pants', 'skirt_blue', 'skirt', ['#4f6688', '#e8d8b8'], 250, 'uncommon'),
  c('boots', 'brown', 'plain', ['#4a2f1f']),
  c('boots', 'black', 'plain', ['#241e1b']),
  c('boots', 'spurs', 'spurs', ['#5b3a26', '#d4ad71'], 300, 'uncommon'),
  c('boots', 'snake', 'plain', ['#71836b', '#29231f'], 500, 'rare', 3),
  c('bandana', 'none', 'none', []),
  c('bandana', 'red', 'neck', ['#a8322b']),
  c('bandana', 'blue', 'neck', ['#41618c']),
  c('bandana', 'yellow', 'neck', ['#d4a63c'], 100),
  c('bandana', 'tie', 'tie', ['#29231f', '#d4ad71'], 250, 'uncommon'),
  c('bandana', 'scarf', 'scarf', ['#71836b', '#e8d8b8'], 300, 'uncommon'),
  c('glasses', 'none', 'none', []),
  c('glasses', 'round', 'round', ['#b88b4a'], 150),
  c('glasses', 'dark', 'round', ['#1d1a19', '#1d1a19'], 350, 'uncommon'),
  c('glasses', 'monocle', 'monocle', ['#d4ad71'], 500, 'rare', 3),
  c('glasses', 'patch', 'patch', ['#1d1a19'], 400, 'rare', 2),
  c('accessory', 'none', 'none', []),
  c('accessory', 'belt', 'belt', ['#3a241a', '#d4ad71']),
  c('accessory', 'bandolier', 'bandolier', ['#563a2c', '#d4ad71'], 300, 'uncommon'),
  c('accessory', 'satchel', 'satchel', ['#8a583b', '#563a2c'], 250),
  c('accessory', 'pocket_watch', 'watch', ['#d4ad71'], 400, 'rare', 2),
  c('accessory', 'guitar', 'guitar', ['#b0652b', '#3a241a'], 900, 'rare', 5),
  c('accessory', 'cape', 'cape', ['#8d3832', '#d4ad71'], 1500, 'legendary', 8),
  c('gesture', 'tip_hat', 'talk', []),
  c('gesture', 'point', 'vote', []),
  c('gesture', 'suspicious', 'suspicious', []),
  c('gesture', 'celebrate', 'celebrate', [], 300, 'uncommon'),
  c('victory', 'cheer', 'celebrate', []),
  c('victory', 'gold_rain', 'gold_rain', ['#e2b23c'], 1200, 'rare', 5),
  c('effect', 'none', 'none', []),
  c('effect', 'dust', 'dust', ['#d8b98a'], 600, 'rare', 4),
  c('effect', 'fireflies', 'fireflies', ['#ffe08a'], 1400, 'legendary', 8),
  c('horse', 'none', 'none', []),
  c('horse', 'bay', 'horse', ['#7a4a2b', '#1e1814'], 800, 'uncommon', 3),
  c('horse', 'pinto', 'horse', ['#ece2cf', '#7a4a2b'], 1600, 'rare', 6),
];

export const COSMETICS_BY_ID: ReadonlyMap<string, CosmeticDef> = new Map(COSMETICS.map((d) => [d.id, d]));

export const cosmeticsFor = (slot: CosmeticSlot): CosmeticDef[] => COSMETICS.filter((d) => d.slot === slot);

export const DEFAULT_APPEARANCE: Appearance = {
  body: 'average', skin: 1, hairColor: 1, hair: 'short', beard: 'none', face: 'friendly',
  hat: 'hat_cattleman', shirt: 'shirt_plain', coat: 'coat_vest', pants: 'pants_brown', boots: 'boots_brown',
  bandana: 'bandana_red', glasses: 'glasses_none', accessory: 'accessory_belt',
};

/** Random look. `ownedOnly` keeps to free items (used for new accounts and the dice button). */
export function randomAppearance(rng: Rng, owned?: ReadonlySet<string>): Appearance {
  const wear = (slot: WearableSlot) =>
    rng.pick(cosmeticsFor(slot).filter((d) => d.price === 0 || owned?.has(d.id))).id;
  return {
    body: rng.pick(BODY_TYPES), skin: rng.int(0, SKIN_TONES.length - 1), hairColor: rng.int(0, HAIR_COLORS.length - 1),
    hair: rng.pick(HAIR_STYLES), beard: rng.pick(BEARD_STYLES), face: rng.pick(FACE_STYLES),
    hat: wear('hat'), shirt: wear('shirt'), coat: wear('coat'), pants: wear('pants'), boots: wear('boots'),
    bandana: wear('bandana'), glasses: wear('glasses'), accessory: wear('accessory'),
  };
}
