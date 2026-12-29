import type { Appearance, GameMode, MatchSettings, PlayerId } from '@deadwood/shared';

export interface RoomMember {
  id: PlayerId;
  name: string;
  level: number;
  appearance: Appearance;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  /** Played by the server. Always ready, never the host. */
  isBot: boolean;
  /** Side chosen for the shootout modes; null = wherever there is room. */
  team: number | null;
}
export interface RoomState {
  id: string;
  code: string;
  name: string;
  isPublic: boolean;
  hasPassword: boolean;
  hostId: PlayerId;
  members: RoomMember[];
  settings: MatchSettings;
  status: 'lobby' | 'playing' | 'finished';
  createdAt: number;
}
export interface RoomSummary {
  code: string;
  name: string;
  mode: GameMode;
  players: number;
  capacity: number;
  hasPassword: boolean;
  status: RoomState['status'];
}
