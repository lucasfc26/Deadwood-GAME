import type { ChatMessage, RoomState, RoomSummary } from '@deadwood/protocol';
import { create } from 'zustand';

const CHAT_LIMIT = 200;
export const appendChat = (list: ChatMessage[], m: ChatMessage): ChatMessage[] =>
  list.some((x) => x.id === m.id) ? list : [...list, m].slice(-CHAT_LIMIT);

export interface RoomStore {
  room: RoomState | null;
  chat: ChatMessage[];
  list: RoomSummary[] | null;
  /** Invite code from the URL, waiting for a session. */
  pendingInvite: string | null;
  setRoom(room: RoomState | null): void;
  addChat(m: ChatMessage): void;
  setList(list: RoomSummary[] | null): void;
  setInvite(code: string | null): void;
}

export const useRoom = create<RoomStore>()((set) => ({
  room: null,
  chat: [],
  list: null,
  pendingInvite: null,
  setRoom: (room) => set((s) => ({ room, chat: room && (s.room === null || s.room.id === room.id) ? s.chat : [] })),
  addChat: (m) => set((s) => ({ chat: appendChat(s.chat, m) })),
  setList: (list) => set({ list }),
  setInvite: (pendingInvite) => set({ pendingInvite }),
}));

export interface StartCheck {
  ok: boolean;
  missing: number;
  waiting: string[];
}
/** Mirrors what the server requires so the button can explain itself; the server still decides. */
export function canStart(room: RoomState, minPlayers: number): StartCheck {
  const missing = Math.max(0, minPlayers - room.members.length);
  const waiting = room.members.filter((m) => !m.isHost && (!m.ready || !m.connected)).map((m) => m.name);
  return { ok: missing === 0 && waiting.length === 0, missing, waiting };
}
