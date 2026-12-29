import type { GameResult, RoomMember, RoomState, RoomSummary } from '@deadwood/protocol';
import type { Appearance, MatchSettings, PlayerId } from '@deadwood/shared';
import type { MatchHost } from '../game/match-host.js';

export interface Member {
  id: PlayerId;
  name: string;
  level: number;
  appearance: Appearance;
  ready: boolean;
  connected: boolean;
  /** Has the current socket asked for its state? Until then it receives no match events. */
  synced: boolean;
  disconnectedAt: number | null;
  platformId: string | null;
  /** Played by this server: always ready and present, and no reason to keep a room open. */
  isBot: boolean;
  /** Side asked for in the shootout modes. */
  team: number | null;
}

export interface Room {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isPublic: boolean;
  readonly passwordHash: string | null;
  readonly createdAt: number;
  hostId: PlayerId;
  /** In order of arrival, which is also the line of succession. */
  readonly members: Map<PlayerId, Member>;
  settings: MatchSettings;
  status: RoomState['status'];
  match: MatchHost | null;
  lastResult: GameResult | null;
  /** Kicked players and when they may come back. */
  readonly kicked: Map<PlayerId, number>;
  /** Last time something happened, for cleaning up forgotten rooms. */
  activeAt: number;
  /** Since when nobody is connected. */
  desertedAt: number | null;
}

export const people = (room: Room): Member[] => [...room.members.values()].filter((m) => !m.isBot);

export function roomState(room: Room): RoomState {
  return {
    id: room.id, code: room.code, name: room.name, isPublic: room.isPublic, hasPassword: room.passwordHash !== null,
    hostId: room.hostId, settings: room.settings, status: room.status, createdAt: room.createdAt,
    members: [...room.members.values()].map(({ id, name, level, appearance, ready, connected, isBot, team }): RoomMember => (
      { id, name, level, appearance, ready, connected, isHost: id === room.hostId, isBot, team })),
  };
}

export const roomSummary = (room: Room): RoomSummary => ({
  code: room.code, name: room.name, mode: room.settings.mode, players: room.members.size, capacity: room.settings.maxPlayers,
  hasPassword: room.passwordHash !== null, status: room.status,
});
