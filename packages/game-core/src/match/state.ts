import type { AbilityCmd, Ack, ChatMessage, GameResult, ReplayTrack, TimelineEntry, TrialState } from '@deadwood/protocol';
import type { ContentKey, ErrandDef, EvidenceTemplateId, RewardId, TownEventDef } from '@deadwood/game-data';
import type {
  AbilityDef, AnimId, Appearance, CrisisKind, EffectSpec, Facing, FactionId, Interactable, Level, Door, MatchSettings, Msg, Phase,
  PlayerId, RoleDef, Rng, TaskKind, TownMap, Vec2, Weather, WorldPos, Vault,
} from '@deadwood/shared';
import type { AuditEntry, MatchOptions, Outbound, World } from '../contracts.js';
import type { Glances } from '../world/glances.js';

/** Msg whose key is guaranteed (at compile time) to exist in the content dictionary. */
export interface GameMsg extends Msg {
  key: ContentKey;
}
export type MsgParams = NonNullable<Msg['params']>;

export type ProtectionKind = 'medical' | 'self' | 'vest';
export interface Protection {
  kind: ProtectionKind;
  sourceId: PlayerId;
  charges: number;
  /** Its owner knows it is there. */
  visible: boolean;
  until: number;
}

/** Who caused a death and how; also what the scene looks like to those who read it. */
export type DeathCause = 'knife' | 'gun' | 'poison' | 'storm';

export interface AbilityRuntime {
  def: AbilityDef;
  readyAt: number;
  usedMatch: number;
}

export interface Casting {
  ability: AbilityRuntime;
  target: ResolvedTarget;
  startedAt: number;
  endsAt: number;
}
export interface Interacting {
  item: Interactable;
  startedAt: number;
  /** Infinity: it goes on until its owner says so or walks away. */
  endsAt: number;
  /** The job of a mission. */
  task: { kind: TaskKind; title: GameMsg; readyAt: number } | null;
}

export interface ResolvedTarget {
  raw: AbilityCmd['target'];
  player: Player | null;
  second: Player | null;
  body: Body | null;
  evidence: EvidenceRec | null;
  /** Building id, or area id for open places. */
  placeId: string | null;
  text: string | null;
}

export interface Errand {
  def: ErrandDef;
  title: GameMsg;
  steps: { item: Interactable; placeName: string }[];
  progress: number;
  done: boolean;
  dollars: number;
  /** Set for the 'wanted' race: only the first to finish is paid. */
  eventId: string | null;
}

/** Where the body is while its owner sits or hides, when that is not where their feet were. */
export interface Rest {
  kind: 'seat' | 'hide';
  x: number;
  y: number;
  facing: Facing;
}

export interface RoleGoal {
  targetId: PlayerId | null;
  progress: number;
  goal: number;
  done: boolean;
}

export interface Player {
  id: PlayerId;
  name: string;
  appearance: Appearance;
  color: string;
  seat: number;
  role: RoleDef;
  faction: FactionId;
  abilities: AbilityRuntime[];
  alive: boolean;
  /** The town knows about the death. Until then PublicPlayer.alive stays true. */
  publiclyDead: boolean;
  publicRole: boolean;
  /** Gave up or never came back from a disconnection. */
  left: boolean;
  diedAt: { t: number; round: number; cause: DeathCause | 'prison'; by: PlayerId | null } | null;
  /** Condemned: where their body sits behind bars for the rest of the match. Public knowledge. */
  cell: Vec2 | null;
  connected: boolean;
  disconnectedAt: number | null;

  pos: WorldPos;
  facing: Facing;
  input: { seq: number; dx: number; dy: number };
  moving: boolean;
  frozen: boolean;
  /** Transient animation (emotes, votes, hits). */
  gesture: { anim: AnimId; until: number } | null;
  sitting: boolean;
  hidden: boolean;
  /** Read it through `isResting`. */
  rest: Rest | null;
  /** On the way through a window. */
  vault: Vault | null;
  casting: Casting | null;
  interacting: Interacting | null;
  carrying: { item: string; until: number } | null;
  carriedBody: Body | null;

  sole: number;
  dollars: number;
  items: Map<ItemId, number>;
  evidence: Set<string>;
  goal: RoleGoal;
  errands: Errand[];
  extraErrand: Errand | null;
  bells: number;
  trapsLeft: number;
  trapReadyAt: number;
  trappedUntil: number;
  /** Seconds out in the storm. */
  chill: number;

  protections: Protection[];
  lastPatient: PlayerId | null;
  selfProtected: number;
  blessing: { by: PlayerId; until: number; triggered: boolean } | null;
  /** Spoofed suspicion, for a while. */
  framed: { suspicion: number; until: number } | null;
  detainedUntil: number;
  poison: { by: PlayerId; diesAt: number } | null;
  tailing: { target: PlayerId; radius: number; until: number; since: number } | null;

  building: string | null;
  lastStep: { x: number; y: number };
  /** Interactable id -> round when it was last used for its once-per-round benefit. */
  used: Map<string, number>;
  deeds: Map<RewardId, number>;
  selfDirty: boolean;
  witnessed: number;
  nonces: Map<string, Ack>;
  bucket: { tokens: number; at: number };
  chatBucket: { tokens: number; at: number };
  losAt: number;
  doorsSeen: string[];
  sitSince: number;
}
export type ItemId = 'antidote' | 'vest' | 'lantern' | 'gold' | 'relic';

export interface Body {
  id: string;
  playerId: PlayerId;
  pos: WorldPos;
  cause: DeathCause;
  round: number;
  t: number;
  clock: string;
  placeName: string;
  /** scene: where it fell. wake: laid at the cemetery for one more round. gone: buried for good. */
  stage: 'scene' | 'wake' | 'gone';
  found: boolean;
  finders: Set<PlayerId>;
  carriedBy: PlayerId | null;
  moved: boolean;
  /** Inside a wardrobe or similar: only a search finds it. */
  stashedIn: string | null;
  /** Deeper clues, handed out by those who know how to read a scene. */
  clues: EvidenceRec[];
  relicTaken: boolean;
  /** Autopsy guesses are fixed once, so repeating it cannot narrow them down. */
  trades: [ContentKey, ContentKey];
}

export interface EvidenceRec {
  id: string;
  template: EvidenceTemplateId;
  params: MsgParams;
  round: number;
  clock: string;
  t: number;
  placeName: string;
  pos: WorldPos;
  /** Person it points to, truly or not. */
  subject: PlayerId | null;
  forged: boolean;
  forgedBy: PlayerId | null;
  /** Everybody who had access to it, in order. */
  holders: PlayerId[];
  sharedBy: PlayerId | null;
  reliability: number;
}

/** Loose clue lying in the world until somebody walks over it. */
export interface WorldClue {
  evidence: EvidenceRec;
  pos: WorldPos;
  /** Those who left it do not "find" it. */
  authors: PlayerId[];
  round: number;
}

export interface PlaceLogEntry {
  buildingId: string;
  playerId: PlayerId;
  dir: 'in' | 'out';
  t: number;
  round: number;
  phase: Phase;
  clock: string;
}

/** Something a person did that others may have perceived or that a reading of behaviour picks up. */
export interface Deed {
  playerId: PlayerId;
  weight: number;
  round: number;
  t: number;
}

export interface Footprint {
  id: number;
  x: number;
  y: number;
  level: Level;
  facing: Facing;
  sole: number;
  bornAt: number;
  /** Total life in ms under the weather at birth. */
  life: number;
  playerId: PlayerId;
}

/** An effect on its way. */
export interface QueuedEffect {
  dueAt: number;
  actor: Player;
  ability: AbilityDef;
  effect: EffectSpec;
  target: ResolvedTarget;
  t: number;
  order: number;
}

export interface Trial {
  stage: TrialState['stage'];
  stageEndsAt: number;
  accusations: { by: PlayerId; target: PlayerId }[];
  candidates: PlayerId[];
  speakerIndex: number;
  votes: Map<PlayerId, PlayerId | null>;
  revoted: boolean;
  verdict: TrialState['verdict'];
  condemned: PlayerId | null;
  /** All votes are in: closes shortly instead of waiting for the clock. */
  closing: boolean;
  ready: Set<PlayerId>;
  call: MeetingCall;
}
export type MeetingCall = TrialState['call'];

export interface CrisisSiteRec {
  item: Interactable;
  placeName: string;
  done: number;
  need: number;
}
export interface Crisis {
  id: string;
  kind: CrisisKind;
  by: PlayerId;
  clock: string;
  startedAt: number;
  strikesAt: number;
  endsAt: number;
  buildings: string[];
  sites: CrisisSiteRec[];
  /** Leak: since when every site has had somebody on it. */
  heldSince: number | null;
  helpers: Set<PlayerId>;
  /** Weather to go back to. */
  weather: Weather;
  /** Fire: it has already jumped to the next house. */
  spread: boolean;
}
export interface Trap {
  id: string;
  pos: WorldPos;
  by: PlayerId;
  armedAt: number;
  clock: string;
  victim: PlayerId | null;
}

export interface ActiveEvent {
  def: TownEventDef;
  startsAt: number;
  endsAt: number;
  started: boolean;
  data: { sacks: number; parcels: number; pool: string[]; subject: PlayerId | null; reward: number; dollars: number };
}

/** Facts gathered since the last edition of the paper. */
export interface NewsFacts {
  /** Ms since match start of the last edition. */
  since: number;
  shots: Fact[];
  struggles: Fact[];
  burgled: Fact[];
  deaths: Body[];
  windows: Fact[];
  crises: { kind: CrisisKind; clock: string; placeName: string; helpers: string[] }[];
}
export interface Fact {
  placeName: string;
  clock: string;
}

export interface Match {
  opts: MatchOptions;
  settings: MatchSettings;
  map: TownMap;
  world: World;
  rng: { events: Rng; evidence: Rng; news: Rng; errands: Rng; abilities: Rng; misc: Rng; ids: Rng };
  now: number;
  start: number;
  tickNo: number;

  phase: Phase;
  round: number;
  phaseStartedAt: number;
  phaseEndsAt: number;
  /** Set during a meeting: the town's clock stands still and will go on from here. */
  paused: { at: number; phase: 'DAY' | 'NIGHT'; startedAt: number; endsAt: number } | null;
  weather: Weather;
  forecast: { weather: Weather; event: TownEventDef | null };

  players: Player[];
  byId: Map<PlayerId, Player>;
  interactables: Map<string, Interactable>;
  doors: Map<string, Door>;
  openDoors: Set<string>;
  doorOpen: (id: string) => boolean;
  bodies: Body[];
  evidence: Map<string, EvidenceRec>;
  clues: WorldClue[];
  placeLog: PlaceLogEntry[];
  deeds: Deed[];
  footprints: Footprint[];
  footprintSeq: number;
  queue: QueuedEffect[];
  /** Building id -> last round during which its papers are missing. */
  burgled: Map<string, number>;
  /** Shared objects used up this round (a file already checked out...). */
  usedShared: Map<string, number>;
  /** Proof of a break-in, waiting for somebody to search the building. */
  breakIns: Map<string, EvidenceRec>;
  thefts: { victim: PlayerId; noticeAt: number; evidenceId: string | null }[];
  medicineStock: number;
  pianoUntil: { until: number; pos: WorldPos } | null;
  bellReadyAt: number;

  trial: Trial | null;
  crisis: Crisis | null;
  /** Set, but nobody has smelled the smoke yet. */
  fuse: { buildingId: string; by: PlayerId; at: number } | null;
  sabotageReadyAt: number;
  traps: Trap[];
  /** The paper has named the gang. */
  exposed: boolean;
  /** The town is gone: nobody gets to say that they survived it. */
  ruined: boolean;
  /** Something that everybody sees in PhaseInfo has changed. */
  phaseDirty: boolean;
  events: ActiveEvent[];
  eventHistory: { id: string; round: number }[];
  darkBuildings: Set<string>;
  sightFactor: number;
  footprintDecay: number;
  news: NewsFacts;
  /** Opaque silhouette ids of the current phase: `viewer|target` -> id. */
  shapeIds: Map<string, string>;
  losCache: Map<number, boolean>;
  /** Null when the town is seen from above. */
  glances: Glances | null;

  chatLog: { msg: ChatMessage; to: Set<PlayerId> }[];
  out: Outbound[];
  audit: AuditEntry[];
  timeline: TimelineEntry[];
  phasesLog: ReplayTrack['phases'];
  tracks: Map<PlayerId, number[]>;
  nextSampleAt: number;
  /** Mixed into footprint numbers so that they do not count everybody's steps. */
  printSalt: number;

  finished: boolean;
  result: GameResult | null;
  /** Set as soon as somebody wins; consumed by finish(). */
  winners: { factions: FactionId[]; reason: GameMsg } | null;
  curtainAt: number;
}
