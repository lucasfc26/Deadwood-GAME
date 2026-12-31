/**
 * World space: 1 unit = 1 tile. +x runs down-right on screen, +y runs down-left, +z is up.
 * The camera is a true orthographic one at 30 degrees of elevation looking from (+x,+y), so anything rendered in
 * Three.js with that camera lines up with these formulas. North and west walls are therefore the *back* walls.
 */
export const TILE_W = 128;
export const TILE_H = 64;
/** Pixels per world unit along a horizontal axis perpendicular to the view: TILE_W / sqrt(2). */
export const PX_PER_UNIT = TILE_W / Math.SQRT2;
/** Screen pixels per unit of height: PX_PER_UNIT * cos(30deg). */
export const PX_PER_Z = PX_PER_UNIT * Math.cos(Math.PI / 6);
/** Height of one building storey, in world units. */
export const STOREY = 2.6;
/** How large people are drawn, compared with their models. */
export const PERSON = 0.8;

export interface ScreenPoint {
  sx: number;
  sy: number;
}

export function worldToScreen(x: number, y: number, z = 0): ScreenPoint {
  return { sx: (x - y) * (TILE_W / 2), sy: (x + y) * (TILE_H / 2) - z * PX_PER_Z };
}

/** Inverse of worldToScreen on the plane z = `z`. */
export function screenToWorld(sx: number, sy: number, z = 0): { x: number; y: number } {
  const a = sx / (TILE_W / 2);
  const b = (sy + z * PX_PER_Z) / (TILE_H / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** 8 facings, clockwise on screen, starting at screen-south (towards the camera). */
export const FACINGS = ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE'] as const;
/** Index into FACINGS. */
export type Facing = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Facing for a world-space direction. */
export function facingFromVector(dx: number, dy: number): Facing {
  const sx = dx - dy; // screen right
  const sy = dx + dy; // screen down
  const angle = Math.atan2(-sx, sy); // 0 = down, grows clockwise on screen (down -> left -> up -> right)
  return ((Math.round(angle / (Math.PI / 4)) + 8) % 8) as Facing;
}

/** Unit world-space direction of a facing. */
export function vectorFromFacing(facing: Facing): { dx: number; dy: number } {
  const angle = facing * (Math.PI / 4);
  const sx = -Math.sin(angle);
  const sy = Math.cos(angle);
  return { dx: (sx + sy) / Math.SQRT2, dy: (sy - sx) / Math.SQRT2 };
}
