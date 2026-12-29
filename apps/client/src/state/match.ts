import type {
  ChatChannel, ChatMessage, GameResult, GameStart, NewsReport, Notification, PhaseInfo, PublicPlayer, SelfState, ShootoutStart, ShootoutState, TrialState,
} from '@deadwood/protocol';
import { isShootout, type EvidenceView, type MatchSettings } from '@deadwood/shared';
import { create } from 'zustand';
import type { HoverTarget } from '../contracts';
import { jot, type Sighting } from './diary';
import { appendChat } from './room';

export interface Place {
  id: string;
  kind: string;
  name: string;
}
/** An ability waiting for its target to be picked in the world. */
export interface Targeting {
  abilityId: string;
  target: 'player' | 'body' | 'place';
  range: number | null;
}
export interface Toast extends Notification {
  at: number;
  /** Town clock at that moment. */
  clock: string;
}

/** Somebody fell in a shootout. */
export interface Fall {
  id: number;
  by: string | null;
  target: string;
  livesLeft: number;
  at: number;
}

export interface MatchStore {
  matchId: string | null;
  townSeed: string | null;
  settings: MatchSettings | null;
  you: string | null;
  players: PublicPlayer[];
  phase: PhaseInfo | null;
  self: SelfState | null;
  evidence: EvidenceView[];
  /** Evidence not yet looked at. */
  freshEvidence: ReadonlySet<string>;
  chat: ChatMessage[];
  unread: number;
  trial: TrialState | null;
  /** The extra edition of the last meeting, and whether it is unfolded. */
  news: NewsReport | null;
  newsOpen: boolean;
  /** Who was seen where and when, noted down on its own. */
  diary: readonly Sighting[];
  /** Everything told so far, newest last; the live toasts are the recent ones. */
  log: Toast[];
  result: GameResult | null;
  place: Place | null;
  hover: HoverTarget | null;
  targeting: Targeting | null;
  /** The role card is shown once per match. */
  revealSeen: boolean;
  loading: number | null;
  /** Shootouts only. */
  shootout: ShootoutStart | null;
  falls: Fall[];

  start(data: GameStart): void;
  reset(): void;
  setPhase(phase: PhaseInfo): void;
  setPlayers(players: PublicPlayer[]): void;
  setSelf(self: SelfState): void;
  setTrial(trial: TrialState | null): void;
  addEvidence(e: EvidenceView): void;
  removeEvidence(id: string): void;
  seeEvidence(): void;
  addChat(m: ChatMessage): void;
  readChat(): void;
  notify(n: Notification, at: number, clock: string): void;
  setNews(news: NewsReport): void;
  openNews(open: boolean): void;
  jot(seen: readonly { playerId: string; place: string | null }[], round: number, clock: string): void;
  setResult(result: GameResult): void;
  setPlace(place: Place | null): void;
  setHover(hover: HoverTarget | null): void;
  setTargeting(targeting: Targeting | null): void;
  setRevealSeen(): void;
  setLoading(loading: number | null): void;
  setShootout(state: ShootoutState): void;
  addFall(fall: Omit<Fall, 'id'>): void;
}

const EMPTY = {
  matchId: null, townSeed: null, settings: null, you: null, players: [], phase: null, self: null, evidence: [],
  freshEvidence: new Set<string>(), chat: [], unread: 0, trial: null, news: null, newsOpen: false, diary: [], log: [], result: null,
  place: null, hover: null, targeting: null, revealSeen: false, loading: null, shootout: null, falls: [],
} satisfies Partial<MatchStore>;

const sameHover = (a: HoverTarget | null, b: HoverTarget | null) =>
  a === b || (a !== null && b !== null && a.id === b.id && a.inRange === b.inRange && a.labelKey === b.labelKey);

export const useMatch = create<MatchStore>()((set) => ({
  ...EMPTY,
  start: (d) => set((s) => {
    const again = s.matchId === d.matchId; // reconnection: keep what the server does not resend
    return {
      ...(again ? {} : EMPTY),
      matchId: d.matchId, townSeed: d.townSeed, settings: d.settings, you: d.you, players: d.players, phase: d.phase,
      self: d.self, evidence: d.evidence, chat: d.chat, trial: d.trial, shootout: d.shootout ?? null,
      // Someone who reloads in the middle of the night already knows who they are.
      revealSeen: d.shootout ? true : again ? s.revealSeen : d.phase.phase !== 'PREPARATION',
      targeting: null, hover: null,
    };
  }),
  reset: () => set(EMPTY),
  setPhase: (phase) => set((s) => ({
    phase,
    // The same phase is told again whenever a mission ends or a crisis moves on.
    ...(s.phase?.phase === phase.phase ? {} : { targeting: null, newsOpen: false }),
  })),
  setPlayers: (players) => set({ players }),
  setSelf: (self) => set({ self }),
  setTrial: (trial) => set({ trial }),
  addEvidence: (e) => set((s) => {
    const known = s.evidence.some((x) => x.id === e.id);
    return {
      evidence: known ? s.evidence.map((x) => (x.id === e.id ? e : x)) : [...s.evidence, e],
      freshEvidence: known ? s.freshEvidence : new Set(s.freshEvidence).add(e.id),
    };
  }),
  removeEvidence: (id) => set((s) => ({ evidence: s.evidence.filter((x) => x.id !== id) })),
  seeEvidence: () => set((s) => (s.freshEvidence.size ? { freshEvidence: new Set<string>() } : s)),
  addChat: (m) => set((s) => ({ chat: appendChat(s.chat, m), unread: m.fromId === s.you ? s.unread : s.unread + 1 })),
  readChat: () => set((s) => (s.unread ? { unread: 0 } : s)),
  notify: (n, at, clock) => set((s) => (s.log.some((x) => x.id === n.id) ? s : { log: [...s.log, { ...n, at, clock }].slice(-80) })),
  // Never unfolded by itself: it would cover the accusations.
  setNews: (news) => set({ news, newsOpen: false }),
  openNews: (newsOpen) => set({ newsOpen }),
  jot: (seen, round, clock) => set((s) => { const diary = jot(s.diary, seen, round, clock); return diary === s.diary ? s : { diary }; }),
  setResult: (result) => set({ result, targeting: null, hover: null, newsOpen: false }),
  setPlace: (place) => set({ place }),
  setHover: (hover) => set((s) => (sameHover(s.hover, hover) ? s : { hover })),
  setTargeting: (targeting) => set({ targeting }),
  setRevealSeen: () => set({ revealSeen: true }),
  setLoading: (loading) => set({ loading }),
  setShootout: (state) => set((s) => (s.shootout ? { shootout: { ...s.shootout, state } } : s)),
  addFall: (fall) => set((s) => ({ falls: [...s.falls, { ...fall, id: (s.falls.at(-1)?.id ?? 0) + 1 }].slice(-20) })),
}));

/** Channels the player can write to right now. The first one is the natural default. */
export function usableChannels(s: Pick<MatchStore, 'phase' | 'self' | 'trial' | 'settings'>): ChatChannel[] {
  if (!s.self || !s.phase) return [];
  if (!s.self.alive) return ['dead'];
  if (s.phase.phase === 'FINISHED') return [];
  const out: ChatChannel[] = [];
  if (s.trial || s.phase.phase === 'DISCUSSION' || s.phase.phase === 'VOTING') out.push('trial');
  else out.push('near');
  if (s.settings && isShootout(s.settings.mode)) return s.self.allies.length > 0 ? ['gang', 'near'] : ['near'];
  if (s.self.faction === 'GANG' && s.self.allies.length > 0) out.push('gang');
  return out;
}
