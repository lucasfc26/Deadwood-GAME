import { COSMETICS_BY_ID, type ContentKey } from '@deadwood/game-data';
import type { Appearance, Rng } from '@deadwood/shared';
import { msg } from './core.js';
import type { GameMsg, Player } from './state.js';

/**
 * How a stranger would describe somebody. The categories are coarse on purpose: several people always fit each one,
 * so a description narrows the circle without closing it, and no cosmetic makes its owner easier to single out.
 */
type Cloth = 'red' | 'blue' | 'green' | 'brown' | 'light' | 'dark' | 'purple';

const WIDE_HATS = new Set(['cattleman', 'sombrero', 'feathered', 'flat']);
const LONG_COATS = new Set(['duster', 'poncho', 'apron']);

const shapeOf = (id: string): string => COSMETICS_BY_ID.get(id)?.shape ?? 'none';

export function looksOf(a: Appearance): [ContentKey, ContentKey, ContentKey] {
  const hat = shapeOf(a.hat);
  const coat = shapeOf(a.coat);
  return [
    `look.build.${a.body}`,
    `look.hat.${hat === 'none' ? 'none' : WIDE_HATS.has(hat) ? 'wide' : 'small'}`,
    `look.coat.${coat === 'none' ? 'none' : LONG_COATS.has(coat) ? 'long' : 'short'}`,
  ];
}
export const lookOf = (p: Player, rng: Rng): GameMsg => msg(rng.pick(looksOf(p.appearance)));

export function clothOf(a: Appearance): GameMsg {
  const coat = COSMETICS_BY_ID.get(a.coat);
  const hex = (coat && coat.shape !== 'none' ? coat.colors[0] : COSMETICS_BY_ID.get(a.shirt)?.colors[0]) ?? '#8a583b';
  return msg(`cloth.${clothFamily(hex)}`);
}

export function clothFamily(hex: string): Cloth {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const c = max - min;
  if (max > 0.8 && c < 0.25) return 'light';
  if (max < 0.27 || (c < 0.06 && max < 0.5)) return 'dark';
  let h = 0;
  if (c > 0) h = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  h *= 60;
  if (h >= 330 || h < 14) return 'red';
  if (h < 60) return 'brown';
  if (h < 170) return 'green';
  return h < 255 ? 'blue' : 'purple';
}
