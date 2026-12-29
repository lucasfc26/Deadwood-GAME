import type { Appearance, FactionId, GameMode, Msg, RoleId } from '@deadwood/shared';
import { z } from 'zod';

/** REST contracts, prefix /api. Auth: httpOnly cookie session (`dw_session`), also accepted as a Bearer token. */
export const RegisterBody = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,20}$/),
  displayName: z.string().trim().min(2).max(20),
  password: z.string().min(8).max(100),
});
export type RegisterBody = z.infer<typeof RegisterBody>;
export const LoginBody = z.object({ username: z.string().trim().min(3).max(20), password: z.string().min(1).max(100) });
export type LoginBody = z.infer<typeof LoginBody>;
export const GuestBody = z.object({ displayName: z.string().trim().min(2).max(20) });
export type GuestBody = z.infer<typeof GuestBody>;
/** MaselCorp Games launch token, exchanged server-side. */
export const PlatformLoginBody = z.object({ launchToken: z.string().min(10).max(4000) });
export type PlatformLoginBody = z.infer<typeof PlatformLoginBody>;
export const BuyBody = z.object({ cosmeticId: z.string().min(1).max(40) });
export type BuyBody = z.infer<typeof BuyBody>;

export interface AuthEntry {
  /** Set when only MaselCorp Games accounts may enter: the address of the store. */
  storeUrl: string | null;
}
export interface AuthResponse {
  user: Me;
  /** Short-lived token used in the Socket.IO handshake (`auth.token`). */
  socketToken: string;
}
export interface Me {
  id: string;
  username: string | null;
  displayName: string;
  isGuest: boolean;
  level: number;
  xp: number;
  xpForNext: number;
  dollars: number;
  appearance: Appearance;
  /** Cosmetic ids owned beyond the free ones. */
  owned: string[];
}
export interface ProfileResponse {
  me: Me;
  totals: { matches: number; wins: number; losses: number; daysSurvived: number };
  byRole: { role: RoleId; matches: number; wins: number }[];
  byFaction: { faction: FactionId; matches: number; wins: number }[];
  achievements: { id: string; nameKey: string; descKey: string; icon: string; progress: number; goal: number; unlockedAt: string | null }[];
  challenges: { id: string; text: Msg; progress: number; goal: number; rewardDollars: number; done: boolean }[];
  history: { mode: GameMode; matchId: string; playedAt: string; role: RoleId; won: boolean; survived: boolean; players: number; townName: string }[];
}
/**
 * POST /auth/register|login|guest|platform -> AuthResponse; POST /auth/logout; GET /auth/session -> AuthResponse; GET /auth/entry -> AuthEntry
 * GET /profile -> ProfileResponse; PUT /profile/appearance (Appearance) -> Me; POST /shop/buy (BuyBody) -> Me
 * GET /rooms -> RoomSummary[]; GET /health, /health/ready
 * Errors: { error: Msg }
 */
export interface ApiError {
  error: Msg;
}
