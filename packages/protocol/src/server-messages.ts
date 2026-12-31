import type {
  AnimId, Appearance, CrisisKind, EvidenceView, FactionId, Facing, Interactable, Level, MatchSettings, Msg, Phase, PlaceKind, PlayerId, RoleId,
  SabotageId, ShootoutMode, TaskKind, TownEventId, Weather, Vault, WorldPos,
} from '@deadwood/shared';
import type { ChatChannel } from './client-messages.js';
import type { RoomState } from './rooms.js';

export type Ack<T = undefined> = { ok: true; data?: T } | { ok: false; error: Msg };

/** Public identity of a participant. Contains nothing secret. */
export interface PublicPlayer {
  id: PlayerId;
  name: string;
  appearance: Appearance;
  /** Seat colour used by the UI, assigned per match. */
  color: string;
  alive: boolean;
  connected: boolean;
  /** Only once publicly revealed. */
  role: RoleId | null;
  /** Condemned by the town: the spot, on the ground floor, where they are locked up for everybody to see. */
  cell?: { x: number; y: number };
}

/**
 * Sent once at match start and again on reconnection. `townSeed` lets the client regenerate the town; it is a
 * *different* string from the match's secret RNG seed, which never leaves the server before the end.
 */
export interface GameStart {
  matchId: string;
  townSeed: string;
  settings: MatchSettings;
  players: PublicPlayer[];
  you: PlayerId;
  phase: PhaseInfo;
  self: SelfState;
  evidence: EvidenceView[];
  chat: ChatMessage[];
  trial: TrialState | null;
  /** Only in the shootout modes. */
  shootout?: ShootoutStart;
}

export interface PhaseInfo {
  phase: Phase;
  /** The day, counted from 1. */
  round: number;
  /** In-game clock at `startedAt` and at `endsAt`, in minutes since midnight; it runs evenly in between and may pass 24 h. */
  clock: { from: number; to: number };
  /** Server epoch ms. */
  startedAt: number;
  endsAt: number;
  serverNow: number;
  weather: Weather;
  /** Publicly announced events in progress. */
  events: { id: TownEventId; endsAt: number }[];
  /** Building ids without lights (blackout). */
  darkBuildings: string[];
  /** Missions of the whole town, finished and in total. */
  missions: { done: number; total: number };
  /** The bell cannot be rung before this. */
  bellReadyAt: number;
  crisis: CrisisState | null;
}

/** Something that the town must deal with before the clock runs out. */
export interface CrisisState {
  id: string;
  kind: CrisisKind;
  startedAt: number;
  endsAt: number;
  /** Storm: when it reaches the town. Until then it is only a warning. */
  strikesAt: number;
  /** Fire: what is burning. */
  buildings: string[];
  sites: CrisisSite[];
}
export interface CrisisSite {
  /** Used like anything else in town. */
  item: Interactable;
  placeName: string;
  done: number;
  need: number;
  /** Leak: how many people are holding this one right now. */
  held: number;
}

export interface AbilityState {
  abilityId: string;
  /** Server epoch ms; 0 = ready. */
  readyAt: number;
  usesLeftMatch: number | null;
  /** i18n reason when unusable right now, or null. */
  blocked: Msg | null;
}
export interface ObjectiveState {
  id: string;
  text: Msg;
  progress: number;
  goal: number;
  done: boolean;
  /** 'role' objectives decide victory; 'errand' ones are the missions of each person. */
  kind: 'role' | 'errand';
  /** Missions: the thing to use next. Absent once done. */
  at?: { itemId: string; x: number; y: number; level: Level; buildingId: string | null };
}
export type StatusId = 'detained' | 'trapped' | 'freezing' | 'poisoned' | 'protected' | 'blessed' | 'hidden' | 'busy';

/** Private: only ever sent to its owner. */
export interface SelfState {
  role: RoleId;
  faction: FactionId;
  alive: boolean;
  /** Gang members when the rules allow it. */
  allies: { id: PlayerId; role: RoleId }[];
  objectives: ObjectiveState[];
  abilities: AbilityState[];
  /** Only statuses the player is allowed to know about (a poisoned player feels sick only after a while). */
  statuses: { id: StatusId; until: number }[];
  inventory: { id: string; itemKey: string; count: number }[];
  /** The job in hand. It ends when its owner says so, but never before `readyAt`. */
  task: { itemId: string; kind: TaskKind; title: Msg; readyAt: number } | null;
  /** Times this person may still ring the bell; null = as often as they like. */
  bells: number | null;
  /** Gang only. */
  sabotage?: { id: SabotageId; readyAt: number; blocked: Msg | null }[];
}

export interface ActorView {
  /**
   * Player id when `seen` is 'clear'. For silhouettes this is an opaque per-viewer id that changes every night, so
   * it cannot be correlated with a player.
   */
  id: string;
  x: number;
  y: number;
  level: Level;
  facing: Facing;
  anim: AnimId;
  seen: 'clear' | 'silhouette' | 'ghost';
  /** Visible hand-held object, e.g. 'sack', 'letter', 'body'. */
  carrying?: string;
  /** Sitting on a seat or tucked into a hideout: `x`, `y` and `facing` are those of that place. */
  rest?: 'seat' | 'hide';
  /** Shootout: pointing a gun this way, in radians. */
  aim?: number;
  /** Shootout: just came back and cannot be hit. */
  shield?: true;
  /** On the way through a window. */
  vault?: Vault;
}
export interface BodyView {
  id: string;
  /** null while unidentified (too far or too dark). */
  playerId: PlayerId | null;
  x: number;
  y: number;
  level: Level;
}
/** A snare on the ground: only its makers and those about to step on it see it, until it has caught somebody. */
export interface TrapView {
  id: string;
  x: number;
  y: number;
  level: Level;
  /** Set by your side. */
  yours: boolean;
  sprung: boolean;
}
export interface FootprintView {
  id: number;
  x: number;
  y: number;
  level: Level;
  facing: Facing;
  /** 0..1, 1 = fresh. */
  fresh: number;
  /** Boot-sole pattern index 0-5; several players share each pattern. */
  sole: number;
}

/** `player:state`, 20 Hz, built for one viewer. It never mentions anything the viewer cannot perceive. */
export interface Snapshot {
  tick: number;
  /** Server epoch ms. */
  t: number;
  /** Last MoveInput.seq applied. */
  ack: number;
  you: WorldPos & {
    facing: Facing; anim: AnimId; frozen: boolean; busyUntil: number;
    /** Where to draw your body while you sit or hide. Your position, for walking, is still `x` and `y`. */
    rest?: { kind: 'seat' | 'hide'; x: number; y: number; facing: Facing };
    /** What is in your hands, as in `ActorView`. */
    carrying?: string;
    /** On the way through a window. */
    vault?: Vault;
  };
  actors: ActorView[];
  bodies: BodyView[];
  traps?: TrapView[];
  /** Ids of open doors within sight; doors within sight and absent here are closed. */
  openDoors: string[];
  /** Included at ~2 Hz only. */
  footprints?: FootprintView[];
  /** Current effective sight in tiles, so the client draws matching darkness. */
  sight: number;
  /** Your gun. Only in the shootout modes. */
  gun?: GunState;
  /** Where your team is, seen or not, for the map. */
  mates?: { id: PlayerId; x: number; y: number }[];
}

/** Times are server epoch ms; 0 = not happening. */
export interface GunState {
  ammo: number;
  nextShotAt: number;
  reloadUntil: number;
  shieldUntil: number;
  /** Lying on the ground until then. */
  downUntil: number;
  /** Fraction of the walking speed: a hostage slows down whoever leads them. */
  pace: number;
}
export interface ShootoutScore {
  id: PlayerId;
  /** Index of the side; everybody has their own when there are no teams. */
  team: number;
  lives: number;
  kills: number;
  falls: number;
}
export interface HostageState {
  id: string;
  /** House where they are held. */
  buildingId: string;
  x: number;
  y: number;
  level: Level;
  /** held: tied up. following: behind `by`. loose: free but alone; they walk back if nobody comes. safe: rescued. */
  state: 'held' | 'following' | 'loose' | 'safe';
  by: PlayerId | null;
  /** Somebody is untying them right now: the bandits hear the struggle. */
  alarm: boolean;
}
export interface ShootoutState {
  scores: ShootoutScore[];
  hostages: HostageState[];
}
export interface ShootoutStart {
  state: ShootoutState;
  /** They walk the town as actors with these ids, but are nobody's seat. */
  hostages: { id: string; name: string; appearance: Appearance }[];
  /** Where the hostages must be brought. */
  haven: { buildingId: string } | null;
}

export type NotificationTone = 'info' | 'good' | 'bad' | 'mystery' | 'event';
export interface Notification {
  id: string;
  tone: NotificationTone;
  text: Msg;
  /** Shown as a private role result rather than a toast. */
  private: boolean;
  icon?: string;
}

/** A sound or visual the viewer perceives in the world (already filtered by distance and walls). */
export interface WorldCue {
  kind:
    | 'gunshot' | 'scream' | 'door_open' | 'door_close' | 'bell' | 'glass' | 'train' | 'struggle' | 'piano' | 'emote' | 'smoke' | 'coins' | 'thunder'
    | 'trap' | 'splash' | 'explosion';
  x: number;
  y: number;
  level: Level;
  /** 0..1 */
  loudness: number;
  /** Behind walls: play it low-passed. */
  muffled: boolean;
  actorId?: string;
  ref?: string;
  /** Gunshots in plain view: where the bullet stopped. */
  to?: { x: number; y: number };
  /** The bullet found somebody. */
  hit?: boolean;
}

export interface ChatMessage {
  id: string;
  channel: ChatChannel;
  /** null = anonymous (postman letters, voices in the dark). */
  fromId: PlayerId | null;
  fromName: string | null;
  text: string;
  at: number;
}

export interface TrialState {
  stage: 'gathering' | 'discussion' | 'defense' | 'voting' | 'last_words' | 'verdict';
  stageEndsAt: number;
  accusations: { by: PlayerId; target: PlayerId }[];
  /** Up to 3, in speaking order. */
  candidates: PlayerId[];
  /** Who has the floor. */
  speaker: PlayerId | null;
  /** voterId -> target (null = abstain). Only filled with open voting; otherwise empty until the verdict. */
  votes: Record<PlayerId, PlayerId | null>;
  votesCast: number;
  votesNeeded: number;
  /** The viewer's own vote; undefined = has not voted. */
  myVote?: PlayerId | null;
  accusationsLeft: number;
  /** Those who asked to skip the rest of the discussion. */
  ready: PlayerId[];
  /** What brought the town together. */
  call: { kind: 'body' | 'bell' | 'exposed'; by: PlayerId | null };
  verdict: { condemned: PlayerId | null; reason: 'majority' | 'tie' | 'abstain' | 'no_accusation'; tally: Record<string, number>; role: RoleId | null } | null;
}

/** The extra edition handed out at every meeting: a deliberately partial account of what happened since the last one. */
export interface NewsReport {
  round: number;
  clock: string;
  /** What made the presses run. 'exposed': the town finished its missions and the paper names the outlaws. */
  cause: 'body' | 'bell' | 'exposed';
  paperName: string;
  headline: Msg;
  /** Tone drives the illustration. */
  articles: { text: Msg; tone: NotificationTone; illustration: string }[];
  /** `from` and `to`: when it must have happened. Empty strings while nobody has found the body. */
  deaths: { playerId: PlayerId; role: RoleId | null; placeName: string; from: string; to: string }[];
  /** Named by the paper. */
  outlaws: PlayerId[];
}

/** Everything is revealed at the end, including the replay used by the "A Verdade" screen. */
export interface GameResult {
  matchId: string;
  winners: { factions: FactionId[]; players: PlayerId[]; reason: Msg };
  players: {
    id: PlayerId;
    name: string;
    role: RoleId;
    faction: FactionId;
    survived: boolean;
    won: boolean;
    objectives: ObjectiveState[];
    rewards: { dollars: number; xp: number; breakdown: { text: Msg; dollars: number; xp: number }[] };
  }[];
  timeline: TimelineEntry[];
  replay: ReplayTrack;
  /** The secret seed, published for auditing. */
  secretSeed: string;
  /** Final board of a shootout. `winner` is a team index, or null for a draw. */
  shootout?: { mode: ShootoutMode; teams: number; winner: number | null; scores: ShootoutScore[] };
}
export interface TimelineEntry {
  round: number;
  phase: Phase;
  clock: string;
  /** Ms since match start; lines up with ReplayTrack. */
  t: number;
  text: Msg;
  actors: PlayerId[];
  x: number;
  y: number;
  importance: 1 | 2 | 3;
}
export interface ReplayTrack {
  /** Sampling period in ms. */
  stepMs: number;
  phases: { phase: Phase; round: number; from: number; to: number }[];
  /** Flat [x, y, level, alive] quadruples per sample, x and y in tenths of a tile. */
  tracks: Record<PlayerId, number[]>;
}

/** Server -> client event map. */
export interface ServerEvents {
  'room:state': RoomState | null;
  'room:closed': { reason: Msg };
  'game:start': GameStart;
  'game:phase': PhaseInfo;
  'game:players': PublicPlayer[];
  'game:self': SelfState;
  'player:state': Snapshot;
  'game:notification': Notification;
  'game:cue': WorldCue;
  'evidence:found': EvidenceView;
  /** The recipient no longer holds this piece. A robbed player is told only when they notice the theft. */
  'evidence:lost': { id: string };
  'trial:state': TrialState | null;
  'game:news': NewsReport;
  'game:result': GameResult;
  'chat:message': ChatMessage;
  'shootout:state': ShootoutState;
  /** Somebody fell. `by` is null when they left. */
  'shootout:fall': { by: PlayerId | null; target: PlayerId; livesLeft: number };
  'server:error': { error: Msg };
}
export type ServerEvent = keyof ServerEvents;

export interface PlaceSummary {
  id: string;
  kind: PlaceKind;
  name: string;
}
