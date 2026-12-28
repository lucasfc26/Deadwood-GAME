import type { PropKind } from '@deadwood/shared';
import type { Builder } from '../geometry/builder';
import type { Decals } from '../materials/decals';

/** Night halo: additive disc centred at a height, in local prop space. */
export interface Halo { x: number; y: number; z: number; r: number; color: number }
export interface PropModel {
  /** Number of distinct looks; any variant index is reduced modulo this. */
  variants: number;
  /** Models the prop around the origin, front towards +z. `frame` counts animation frames. */
  build(b: Builder, variant: number, d: Decals, frame: number): void;
  motion?: 'sway';
  cycle?: { frames: number; fps: number };
  halo?: readonly Halo[];
  /** ground: lies flat under everything; overhead: hangs above the actors. */
  layer?: 'ground' | 'overhead';
}
/** Things only the art knows about: the map marks the spot, the model makes it visible. */
export type ArtKind = PropKind | 'bell_rope';
export type PropBook = Partial<Record<ArtKind, PropModel>>;
