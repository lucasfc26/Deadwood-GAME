import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from './settings';

/** Private deductions. They never leave this browser. */
export type Suspicion = 'trusted' | 'unsure' | 'suspect';
export interface MatchNotes {
  text: string;
  marks: Record<string, Suspicion>;
  perPlayer: Record<string, string>;
  touchedAt: number;
}
const EMPTY: MatchNotes = { text: '', marks: {}, perPlayer: {}, touchedAt: 0 };
const KEEP = 5;

export interface NotebookStore {
  byMatch: Record<string, MatchNotes>;
  setText(matchId: string, text: string): void;
  mark(matchId: string, playerId: string, mark: Suspicion | null): void;
  setPlayerNote(matchId: string, playerId: string, text: string): void;
}

/** Old matches are dropped so storage never grows without bound. */
export function pruneNotes(all: Record<string, MatchNotes>, keep = KEEP): Record<string, MatchNotes> {
  return Object.fromEntries(Object.entries(all).sort((a, b) => b[1].touchedAt - a[1].touchedAt).slice(0, keep));
}

export const useNotebook = create<NotebookStore>()(
  persist(
    (set) => {
      const edit = (matchId: string, fn: (n: MatchNotes) => Partial<MatchNotes>) =>
        set((s) => {
          const now = s.byMatch[matchId] ?? EMPTY;
          return { byMatch: pruneNotes({ ...s.byMatch, [matchId]: { ...now, ...fn(now), touchedAt: Date.now() } }) };
        });
      return {
        byMatch: {},
        setText: (id, text) => edit(id, () => ({ text: text.slice(0, 4000) })),
        mark: (id, playerId, mark) => edit(id, (n) => {
          const marks = { ...n.marks };
          if (mark === null) delete marks[playerId];
          else marks[playerId] = mark;
          return { marks };
        }),
        setPlayerNote: (id, playerId, text) => edit(id, (n) => ({ perPlayer: { ...n.perPlayer, [playerId]: text.slice(0, 200) } })),
      };
    },
    { name: 'deadwood.notebook', version: 1, storage: createJSONStorage(safeStorage), partialize: (s) => ({ byMatch: s.byMatch }) },
  ),
);
export const notesFor = (s: NotebookStore, matchId: string | null): MatchNotes => (matchId ? s.byMatch[matchId] : undefined) ?? EMPTY;
