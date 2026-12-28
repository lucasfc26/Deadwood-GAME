import { COSMETICS, defaultSettings, randomAppearance } from '@deadwood/game-data';
import type { Appearance, Rng } from '@deadwood/shared';

const everything = new Set(COSMETICS.map((c) => c.id));
export const randomLook = (rng: Rng): Appearance => randomAppearance(rng, everything);
export const DEFAULT_MATCH = defaultSettings('story');
