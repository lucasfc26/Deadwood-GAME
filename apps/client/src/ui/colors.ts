import type { PublicPlayer } from '@deadwood/protocol';
import type { FactionId } from '@deadwood/shared';
import { useMatch, useSettings } from '../state';

/** Ordered so that neighbours differ in lightness as well as hue; stays distinct under the common CVD types. */
const SAFE_SEATS = ['#e69f00', '#56b4e9', '#009e73', '#f0e442', '#2f7fd6', '#d55e00', '#cc79a7', '#ffffff', '#8c6bd1', '#a3d9c9', '#b98a4a', '#8d8d8d'];

export interface Seat {
  index: number;
  color: string;
  player: PublicPlayer;
}
export function seatOf(players: readonly PublicPlayer[], id: string | null | undefined, safe: boolean): Seat | null {
  const index = players.findIndex((p) => p.id === id);
  const player = players[index];
  if (!player) return null;
  return { index, player, color: safe ? (SAFE_SEATS[index % SAFE_SEATS.length] as string) : player.color };
}
export function useSeats(): (id: string | null | undefined) => Seat | null {
  const players = useMatch((s) => s.players);
  const safe = useSettings((s) => s.safeColors);
  return (id) => seatOf(players, id, safe);
}
export const factionClass = (f: FactionId): string => `f-${f.toLowerCase()}`;
/** Pattern + colour: each faction also has its own emblem. */
export const FACTION_ICON: Record<FactionId, string> = { TOWN: 'sheriff', GANG: 'bandit', NEUTRAL: 'dice' };
