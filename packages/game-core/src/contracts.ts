/**
 * Seams inside game-core. world/ is owned by the World team, match/ by the Rules team. Both are pure TypeScript:
 * no Node or DOM APIs, no Date.now(), no Math.random().
 */
import type { AbilityCmd, AccuseCmd, Ack, AimInput, ChatCmd, GameResult, GameStart, InteractCmd, MoveInput, PhaseInfo, ReportCmd, SabotageCmd, ServerEvent, ServerEvents, Snapshot, VoteCmd } from '@deadwood/protocol';
import type { Appearance, Area, Level, MatchSettings, Msg, PlayerId, TownMap, Vec2, WorldPos } from '@deadwood/shared';

// ------------------------------------------------------------------ world (world/index.ts)

/** Read-only predicate: is this door open right now? */
export type DoorOpen = (doorId: string) => boolean;

/** export const createWorld: CreateWorld. Precomputes spatial indices, cheap to query at 20 Hz for 12 players. */
export interface World {
  readonly map: TownMap;
  /** Circle vs walls, closed doors, solid props and map bounds, with sliding. Used by the server AND by client prediction. */
  move(pos: WorldPos, dir: Vec2, speed: number, dtMs: number, doorOpen: DoorOpen): WorldPos;
  isFree(pos: WorldPos, doorOpen: DoorOpen): boolean;
  /** Walls, closed doors (except batwing/bars) and opaque props block; windows do not. Different levels never see each other. */
  lineOfSight(a: WorldPos, b: WorldPos, doorOpen: DoorOpen): boolean;
  /** Number of walls and closed doors between two points; for sound. Other level counts as 2. */
  wallsBetween(a: WorldPos, b: WorldPos, doorOpen: DoorOpen): number;
  areaAt(pos: WorldPos): Area | null;
  buildingAt(pos: WorldPos): string | null;
  /** True when the floor material is not 'none'. */
  isIndoors(pos: WorldPos): boolean;
  /** 0..1 artificial light at a point at night. `darkBuildings` have their lights off. */
  lightAt(pos: WorldPos, darkBuildings: ReadonlySet<string>): number;
  /** Smoothed A* on the same collision world, crossing levels through stairs; doors count as passable. */
  findPath(from: WorldPos, to: WorldPos): WorldPos[] | null;
  /** Nearest walkable position. */
  nearestFree(pos: WorldPos): WorldPos;
}
export type GenerateTown = (seed: string) => TownMap;
export type CreateWorld = (map: TownMap) => World;

// ------------------------------------------------------------------ match (match/index.ts)

export interface MatchPlayerSeed {
  id: PlayerId;
  name: string;
  appearance: Appearance;
  /** Side asked for in a shootout. */
  team?: number | null;
}
export interface MatchOptions {
  id: string;
  /** Public. */
  townSeed: string;
  /** Secret: roles, events, protections... Never sent before the end. */
  secretSeed: string;
  settings: MatchSettings;
  players: MatchPlayerSeed[];
  /** Epoch ms at creation. */
  now: number;
}

/** One message to deliver. `to` is explicit: the engine, not the transport, decides who may know what. */
export type Outbound = {
  [E in ServerEvent]: { to: PlayerId[]; event: E; payload: ServerEvents[E] };
}[ServerEvent];

/** Append-only audit trail, persisted by the server and restricted to administrators. */
export interface AuditEntry {
  t: number;
  round: number;
  type: string;
  actor: PlayerId | null;
  target: PlayerId | null;
  data: Record<string, unknown>;
}

/** Authoritative simulation of one match. Single-threaded, synchronous and transport-agnostic. */
export interface MatchEngine {
  readonly id: string;
  /** The town of this match: the same one every client rebuilds from the seed. */
  readonly world: World;
  readonly finished: boolean;
  /** Movement intention. Only the latest is kept; unknown players and stale seqs are ignored. */
  input(playerId: PlayerId, input: MoveInput): void;
  /** The gun. Only the shootout modes have one. */
  aim?(playerId: PlayerId, input: AimInput): void;
  command(playerId: PlayerId, cmd: MatchCommand): Ack;
  setConnected(playerId: PlayerId, connected: boolean): void;
  /** Advance to `now` (epoch ms), in fixed SIM.TICK_MS steps. Catch-up is capped at 5 steps per call. */
  tick(now: number): void;
  /** Messages produced since the last call, in order. */
  drain(): Outbound[];
  /** Per-viewer state for this tick; null when nothing should be sent. */
  snapshot(playerId: PlayerId): Snapshot | null;
  /** Where this player stands. Only for the player themself. */
  whereIs(playerId: PlayerId): WorldPos | null;
  /** Everything one player may know; used at start and on reconnection. */
  startPayload(playerId: PlayerId): GameStart;
  phase(): PhaseInfo;
  /** Null until finished. */
  result(): GameResult | null;
  drainAudit(): AuditEntry[];
}
/** A seat played by the server. It is told exactly what a player would be. */
export interface BotMind {
  readonly id: PlayerId;
  receive(message: Outbound): void;
  /** Every BOT_THINK_MS. */
  think(snapshot: Snapshot): void;
  /** On every step in between, to stay on its path. */
  steer(at: WorldPos): void;
}
export type MatchCommand =
  | { type: 'interact'; data: InteractCmd }
  | { type: 'ability'; data: AbilityCmd }
  | { type: 'accuse'; data: AccuseCmd }
  | { type: 'report'; data: ReportCmd }
  | { type: 'sabotage'; data: SabotageCmd }
  | { type: 'rest'; data: { nonce: string } }
  | { type: 'reload'; data: { nonce: string } }
  | { type: 'vote'; data: VoteCmd }
  | { type: 'chat'; data: ChatCmd }
  | { type: 'share_evidence'; data: { nonce: string; evidenceId: string } }
  | { type: 'emote'; data: { nonce: string; cosmeticId: string } };
/** export const createMatch: CreateMatch. Throws on an impossible composition. */
export type CreateMatch = (opts: MatchOptions) => MatchEngine;

/** Returns i18n errors for host-edited settings; [] = valid for this many players. */
export type ValidateSettings = (settings: MatchSettings, playerCount: number) => Msg[];

export type { Level };
