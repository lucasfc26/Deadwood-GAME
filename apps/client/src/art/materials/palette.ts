/** Roadmap palette plus the derived tones every module shares. Colours are sRGB 0xRRGGBB. */
export const PAL = {
  sand: 0xc58b55, wood: 0x8a583b, gold: 0xd4ad71, sage: 0x71836b, blue: 0x6c7f9b, coal: 0x29231f,
  leather: 0x563a2c, brass: 0xb88b4a, paper: 0xe8d8b8, wine: 0x8d3832,
  woodLight: 0xb27a4d, woodPale: 0xc99a66, woodDark: 0x5c3a28, woodGrey: 0x9a8571, trim: 0xe6cfa4,
  iron: 0x4a4644, steel: 0x8f9090, rust: 0x9c5a34, bone: 0xe9dcc0, straw: 0xdcb45c,
  stone: 0xa89a88, stoneWarm: 0xb99b7c, stoneDark: 0x786c62, brick: 0x9c4f3a, plaster: 0xe2cfae,
  leaf: 0x7d8f45, leafDark: 0x566b3a, cactus: 0x7f9a48, glass: 0x9fc0c4, glassDark: 0x35424a, lamp: 0xffc766,
  red: 0xa8322b, felt: 0x3f7a4a, ink: 0x2b2019, white: 0xf3ead8, water: 0x5f97a0,
} as const;

export const hexToNum = (hex: string): number => Number.parseInt(hex.slice(1), 16);

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Mix two sRGB colours; good enough perceptually for tinting paint. */
export function mix(a: number, b: number, t: number): number {
  const r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t;
  const g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t;
  const c = (a & 255) * (1 - t) + (b & 255) * t;
  return (clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(c);
}
/** Multiply brightness. */
export function shade(a: number, k: number): number {
  return (clamp255(((a >> 16) & 255) * k) << 16) | (clamp255(((a >> 8) & 255) * k) << 8) | clamp255((a & 255) * k);
}
export const css = (c: number, alpha = 1): string =>
  `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${alpha})`;
export const pickBy = <T>(list: readonly T[], i: number): T => list[((i % list.length) + list.length) % list.length] as T;
