import type { Level, Vec2, WorldPos } from './world.js';
import { STOREY } from './iso.js';

/** Going through a window: a hand on the sill, both legs over it, down on the other side. The same path for the server and every screen. */
export interface Vault {
  from: WorldPos;
  to: WorldPos;
  /** Middle of the window. */
  sill: Vec2;
  /** Straight through the wall. */
  way: Vec2;
  /** Server epoch ms. */
  startedAt: number;
}
export const VAULT = { MS: 850, /** Height of the sill above its floor. */ SILL: 0.86, /** When the hand takes the sill, and when it lets go. */ GRAB: 0.1, FREE: 0.7 } as const;
/** Fractions of the time at which the body gets to the wall and has it behind. */
const NEAR = 0.32, PAST = 0.66, TOP = 0.49, BESIDE = 0.3, HOP = 0.76;
const ease = (k: number): number => k * k * (3 - 2 * k);

export interface VaultSpot extends WorldPos {
  /** Height of the feet in the world, not above the floor. */
  z: number;
  /** 0..1 of the whole jump. */
  k: number;
}
export function vaultAt(v: Vault, now: number): VaultSpot {
  const k = Math.min(1, Math.max(0, (now - v.startedAt) / VAULT.MS)), { from, to, sill, way } = v;
  const a = { x: sill.x - way.x * BESIDE, y: sill.y - way.y * BESIDE }, b = { x: sill.x + way.x * BESIDE, y: sill.y + way.y * BESIDE };
  const mix = (p: Vec2, q: Vec2, t: number): Vec2 => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const at = k < NEAR ? mix(from, a, ease(k / NEAR)) : k < PAST ? mix(a, b, (k - NEAR) / (PAST - NEAR)) : mix(b, to, (k - PAST) / (1 - PAST));
  const top = from.level * STOREY + HOP, floor = to.level * STOREY;
  const z = k < TOP ? top - HOP * (1 - ease(Math.max(0, (k - 0.2) / (TOP - 0.2)))) : top + (floor - top) * Math.pow((k - TOP) / (1 - TOP), 1.7);
  const level: Level = k < 0.5 ? from.level : to.level;
  return { x: at.x, y: at.y, level, z, k };
}
