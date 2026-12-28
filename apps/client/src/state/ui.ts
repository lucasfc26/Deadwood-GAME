import type { NotificationTone } from '@deadwood/protocol';
import type { Msg } from '@deadwood/shared';
import { create } from 'zustand';

/** Screens reachable outside a match. Being in a room or in a match overrides them (see App). */
export type Screen = 'menu' | 'rooms' | 'create' | 'customize' | 'profile' | 'stats' | 'shop' | 'settings' | 'howto';
/** Panels opened over the match. Only one at a time: the map stays the protagonist. */
export type MatchPanel = 'info' | 'map' | 'notebook' | 'inventory' | 'settings' | 'howto' | 'abilities' | null;

export interface Flash {
  id: number;
  tone: NotificationTone;
  text: Msg;
}
export interface UiStore {
  screen: Screen;
  panel: MatchPanel;
  flashes: Flash[];
  /** Result screen: showing the replay. */
  truth: boolean;
  go(screen: Screen): void;
  openPanel(panel: MatchPanel): void;
  togglePanel(panel: Exclude<MatchPanel, null>): void;
  flash(text: Msg, tone?: NotificationTone): void;
  dismiss(id: number): void;
  setTruth(truth: boolean): void;
}

let seq = 0;
export const useUi = create<UiStore>()((set) => ({
  screen: 'menu',
  panel: null,
  flashes: [],
  truth: false,
  go: (screen) => set({ screen }),
  openPanel: (panel) => set({ panel }),
  togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  flash: (text, tone = 'info') => set((s) => {
    // Hammering a blocked button should not pile up identical messages.
    if (s.flashes.some((f) => f.text.key === text.key)) return s;
    return { flashes: [...s.flashes, { id: ++seq, tone, text }].slice(-4) };
  }),
  dismiss: (id) => set((s) => ({ flashes: s.flashes.filter((f) => f.id !== id) })),
  setTruth: (truth) => set({ truth }),
}));
