import type { GameResult, HostageState, MoveInput, Notification, ServerEvent, ServerEvents, ShootoutScore, ShootoutState } from '@deadwood/protocol';
import type { ContentKey } from '@deadwood/game-data';
import type { AnimId, Appearance, Building, Facing, Interactable, MatchSettings, Msg, Phase, PlayerId, Rng, ShootoutMode, TownMap, Vault, Vec2, Weather, WorldPos } from '@deadwood/shared';
import type { Rest } from '../match/state.js';
import type { Glances } from '../world/glances.js';
import type { AuditEntry, MatchOptions, Outbound, World } from '../contracts.js';
import type { Ack, ChatMessage, TimelineEntry } from '@deadwood/protocol';

export interface Shooter {
  readonly id: PlayerId;
  readonly name: string;
  readonly appearance: Appearance;
  readonly seat: number;
  readonly team: number;
  readonly color: string;
  pos: WorldPos;
  facing: Facing;
  input: MoveInput;
  moving: boolean;
  /** Where they stood during the last ticks, newest last: shots are judged against what the shooter saw. */
  past: { t: number; x: number; y: number; level: number }[];
  /** Since when the trigger is held; null = gun lowered. */
  aimingSince: number | null;
  angle: number;
  ammo: number;
  nextShotAt: number;
  reloadUntil: number;
  shieldUntil: number;
  /** On the ground until then; 0 = standing. */
  downUntil: number;
  lives: number;
  kills: number;
  falls: number;
  rescues: number;
  /** No lives left, or gone for good: a ghost. */
  out: boolean;
  left: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  gesture: { anim: AnimId; until: number } | null;
  /** On a seat or inside a hideout; the feet stay where they were. */
  rest: Rest | null;
  restSince: number;
  /** On the way through a window. */
  vault: Vault | null;
  /** Untying a hostage. */
  untying: { hostage: Hostage; startedAt: number; endsAt: number } | null;
  nonces: Map<string, Ack>;
  bucket: { tokens: number; at: number };
  chatBucket: { tokens: number; at: number };
  selfDirty: boolean;
}

export interface Hostage {
  readonly id: string;
  readonly name: string;
  readonly appearance: Appearance;
  readonly home: WorldPos;
  readonly building: Building;
  /** Thing of the house next to them: what the errand arrow of the client can point at. */
  readonly near: Interactable;
  pos: WorldPos;
  facing: Facing;
  state: HostageState['state'];
  by: Shooter | null;
  /** Steps of the rescuer still to be walked. */
  trail: WorldPos[];
  moving: boolean;
  looseSince: number;
}

export interface Shootout {
  readonly opts: MatchOptions;
  readonly mode: ShootoutMode;
  readonly settings: MatchSettings;
  /** 0 = everybody alone. */
  readonly teams: number;
  readonly world: World;
  readonly map: TownMap;
  readonly rng: { shots: Rng; spawns: Rng; misc: Rng };
  now: number;
  readonly start: number;
  tickNo: number;
  phase: Phase;
  phaseStartedAt: number;
  phaseEndsAt: number;
  readonly weather: Weather;
  readonly players: Shooter[];
  readonly byId: Map<PlayerId, Shooter>;
  readonly hostages: Hostage[];
  readonly haven: { building: Building; near: Interactable; door: Vec2 } | null;
  /** Open ground all over town, all reachable on foot. */
  readonly grounds: Vec2[];
  readonly openDoors: Set<string>;
  readonly doorOpen: (id: string) => boolean;
  /** Null when the town is seen from above. */
  readonly glances: Glances | null;
  bodies: { id: string; player: Shooter; pos: WorldPos }[];
  out: Outbound[];
  audit: AuditEntry[];
  chatLog: { msg: ChatMessage; to: Set<PlayerId> }[];
  timeline: TimelineEntry[];
  tracks: Map<PlayerId, number[]>;
  nextSampleAt: number;
  ids: number;
  bellReadyAt: number;
  scoreDirty: boolean;
  finished: boolean;
  result: GameResult | null;
}

export const msg = (key: ContentKey, params?: Msg['params']): Msg => (params ? { key, params } : { key });
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const round2 = (v: number): number => Math.round(v * 100) / 100;
/** Standing up and able to act. */
export const fit = (p: Shooter): boolean => !p.out && p.downUntil === 0;
export const everyone = (m: Shootout): PlayerId[] => m.players.map((p) => p.id);
export const friends = (a: Shooter, b: Shooter): boolean => a.team === b.team;

export function send<E extends ServerEvent>(m: Shootout, to: PlayerId[], event: E, payload: ServerEvents[E]): void {
  if (to.length > 0) m.out.push({ to, event, payload } as Outbound);
}
export function notify(m: Shootout, to: Shooter[], tone: Notification['tone'], text: Msg, icon: string): void {
  send(m, to.map((p) => p.id), 'game:notification', { id: `n_${++m.ids}`, tone, text, private: false, icon });
}
export function note(m: Shootout, type: string, actor: Shooter | null, target: Shooter | null, data: Record<string, unknown> = {}): void {
  m.audit.push({ t: m.now - m.start, round: 1, type, actor: actor?.id ?? null, target: target?.id ?? null, data });
}
export function record(m: Shootout, importance: 1 | 2 | 3, text: Msg, actors: PlayerId[], pos: Vec2): void {
  const s = Math.max(0, Math.floor((m.now - m.start) / 1000));
  m.timeline.push({
    round: 1, phase: m.phase, clock: `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`,
    t: m.now - m.start, text, actors, x: Math.round(pos.x * 10) / 10, y: Math.round(pos.y * 10) / 10, importance,
  });
}

export const scores = (m: Shootout): ShootoutScore[] =>
  m.players.map((p) => ({ id: p.id, team: p.team, lives: p.lives, kills: p.kills, falls: p.falls }));
export const board = (m: Shootout): ShootoutState => ({
  scores: scores(m),
  hostages: m.hostages.map((h) => {
    // Where they are held is known to all; where they are being taken, only to whoever sees them go.
    const at = h.state === 'following' ? h.home : h.pos;
    return { id: h.id, buildingId: h.building.id, x: round2(at.x), y: round2(at.y), level: at.level, state: h.state, by: h.by?.id ?? null, alarm: m.players.some((p) => p.untying?.hostage === h) };
  }),
});
