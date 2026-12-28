/** Cosmetic look of a player. It never correlates with a role. All fields are ids from the cosmetics catalogue. */
export interface Appearance {
  body: BodyType;
  /** Index into SKIN_TONES. */
  skin: number;
  /** Index into HAIR_COLORS. */
  hairColor: number;
  hair: HairStyle;
  beard: BeardStyle;
  face: FaceStyle;
  hat: string;
  shirt: string;
  coat: string;
  pants: string;
  boots: string;
  bandana: string;
  glasses: string;
  accessory: string;
  /** Trail or aura drawn around the character. Absent = none. */
  effect?: string;
  /** Celebration used on the result screen and when winning. Absent = victory_cheer. */
  victory?: string;
  /** Decorative horse shown beside the player in the lobby and menus, never on the match map. Absent = none. */
  horse?: string;
}

export const BODY_TYPES = ['slim', 'average', 'stout', 'tall', 'short'] as const;
export type BodyType = (typeof BODY_TYPES)[number];
export const HAIR_STYLES = ['bald', 'short', 'slick', 'long', 'bun', 'braids', 'curly', 'ponytail'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];
export const BEARD_STYLES = ['none', 'stubble', 'moustache', 'handlebar', 'goatee', 'full', 'long'] as const;
export type BeardStyle = (typeof BEARD_STYLES)[number];
export const FACE_STYLES = ['friendly', 'grumpy', 'sly', 'tired', 'surprised', 'elder'] as const;
export type FaceStyle = (typeof FACE_STYLES)[number];

export const SKIN_TONES = ['#f6d3b3', '#e8b98f', '#d39a6a', '#b57a4c', '#8f5a36', '#6b4128', '#4c2d1d'] as const;
export const HAIR_COLORS = ['#1e1814', '#4a2f1f', '#7a4a26', '#b0652b', '#d9a753', '#a33a22', '#9a948c', '#e9e3d8'] as const;
