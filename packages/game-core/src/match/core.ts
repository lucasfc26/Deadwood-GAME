import type { NotificationTone, ServerEvent, ServerEvents, WorldCue } from '@deadwood/protocol';
import { REWARD_RULES, type ContentKey, type RewardId } from '@deadwood/game-data';
import type { PlayerId, WorldPos } from '@deadwood/shared';
import type { Outbound } from '../contracts.js';
import type { GameMsg, Match, MsgParams, Player } from './state.js';

/** Small primitives shared by every module of the engine. */

export const msg = (key: ContentKey, params?: MsgParams): GameMsg => (params ? { key, params } : { key });

export const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

export const living = (m: Match): Player[] => m.players.filter((p) => p.alive);
/** The town is loose: people walk, work and stab. */
export const isRoaming = (m: Match): boolean => m.phase === 'DAY' || m.phase === 'NIGHT';
export const allIds = (m: Match): PlayerId[] => m.players.map((p) => p.id);

/** Ids carry no order or count: a sequential id would tell how much is happening elsewhere. */
export function newId(m: Match, prefix: string): string {
  const part = (): string => Math.floor(m.rng.ids.next() * 0x7fffffff).toString(36);
  return `${prefix}_${part()}${part()}`;
}

export function send<E extends ServerEvent>(m: Match, to: PlayerId[], event: E, payload: ServerEvents[E]): void {
  if (to.length > 0) m.out.push({ to, event, payload } as Outbound);
}

export function notify(m: Match, to: Player | Player[], tone: NotificationTone, text: GameMsg, opts: { private?: boolean; icon?: string } = {}): void {
  const ids = (Array.isArray(to) ? to : [to]).map((p) => p.id);
  send(m, ids, 'game:notification', {
    id: newId(m, 'n'), tone, text, private: opts.private ?? false, ...(opts.icon ? { icon: opts.icon } : {}),
  });
}

/** Minutes since midnight from sunrise to sunset and on to the next sunrise, past 24 h. */
const DAYLIGHT = { DAY: [360, 1080], NIGHT: [1080, 1800] } as const;
/** The town's clock at the start and at the end of the current phase. It stands still during a meeting. */
export function clockSpan(m: Match): { from: number; to: number } {
  if (m.phase === 'DAY' || m.phase === 'NIGHT') {
    const [from, to] = DAYLIGHT[m.phase];
    return { from, to };
  }
  const at = minutesAt(m, m.now);
  return { from: at, to: at };
}
function minutesAt(m: Match, at: number): number {
  const p = m.paused ?? (m.phase === 'DAY' || m.phase === 'NIGHT' ? { at, phase: m.phase, startedAt: m.phaseStartedAt, endsAt: m.phaseEndsAt } : null);
  if (!p) return DAYLIGHT.DAY[0];
  const [from, to] = DAYLIGHT[p.phase];
  const f = Math.min(1, Math.max(0, (Math.min(at, p.at) - p.startedAt) / Math.max(1, p.endsAt - p.startedAt)));
  return from + (to - from) * f;
}
/** In-game clock of a moment of the current phase, rounded to five minutes. */
export const clockAt = (m: Match, at: number = m.now): string => formatClock(minutesAt(m, at));
export function formatClock(minutes: number): string {
  const r = ((Math.round(minutes / 5) * 5) % 1440 + 1440) % 1440;
  return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
}
export function shiftClock(clock: string, minutes: number): string {
  const [h, min] = clock.split(':').map(Number);
  return formatClock((h ?? 0) * 60 + (min ?? 0) + minutes);
}

export function placeNameAt(m: Match, pos: WorldPos): string {
  return m.world.areaAt(pos)?.name ?? m.map.lore.townName;
}
export function buildingName(m: Match, placeId: string): string {
  return m.map.buildings.find((b) => b.id === placeId)?.name ?? m.map.areas.find((a) => a.id === placeId)?.name ?? m.map.lore.townName;
}

export function audit(m: Match, type: string, actor: PlayerId | null, target: PlayerId | null, data: Record<string, unknown> = {}): void {
  m.audit.push({ t: m.now - m.start, round: m.round, type, actor, target, data });
}

export function record(m: Match, importance: 1 | 2 | 3, text: GameMsg, actors: PlayerId[], pos: { x: number; y: number }): void {
  m.timeline.push({
    round: m.round, phase: m.phase, clock: clockAt(m), t: m.now - m.start, text, actors, x: round1(pos.x), y: round1(pos.y), importance,
  });
}
export const round1 = (v: number): number => Math.round(v * 10) / 10;
export const round2 = (v: number): number => Math.round(v * 100) / 100;

/** Plays a sound for everyone who can hear it. The source is blurred for those who hear it through walls. */
export function cue(
  m: Match, kind: WorldCue['kind'], pos: WorldPos, radius: number, opts: { floor?: number; ref?: string; skip?: Player } = {},
): Player[] {
  const heard: Player[] = [];
  for (const p of m.players) {
    if (p === opts.skip) continue;
    const d = dist(p.pos, pos);
    if (d > radius && !opts.floor) continue;
    const walls = m.world.wallsBetween(p.pos, pos, m.doorOpen);
    const loudness = Math.max(opts.floor ?? 0, 1 - (d + walls * 2.5) / radius);
    if (loudness <= 0.03) continue;
    const blur = walls > 0 && p.alive ? Math.min(6, 0.8 + d * 0.15) : 0;
    heard.push(p);
    send(m, [p.id], 'game:cue', {
      kind,
      x: round2(pos.x + (blur ? m.rng.misc.range(-blur, blur) : 0)),
      y: round2(pos.y + (blur ? m.rng.misc.range(-blur, blur) : 0)),
      level: pos.level, loudness: round2(Math.min(1, loudness)), muffled: walls > 0,
      // A door is only named to those who can tell which one moved.
      ...(opts.ref && walls === 0 ? { ref: opts.ref } : {}),
    });
  }
  return heard;
}

/** Counts towards the rewards of the match, up to the rule's cap. */
export function credit(p: Player, id: RewardId, amount = 1): void {
  p.deeds.set(id, Math.min(REWARD_RULES[id].max, (p.deeds.get(id) ?? 0) + amount));
}

export function pay(p: Player, dollars: number): void {
  p.dollars = Math.max(0, p.dollars + dollars);
  p.selfDirty = true;
}

export function giveItem(p: Player, item: 'antidote' | 'vest' | 'lantern' | 'gold' | 'relic', count = 1): void {
  const next = (p.items.get(item) ?? 0) + count;
  if (next > 0) p.items.set(item, next);
  else p.items.delete(item);
  p.selfDirty = true;
}

/** True the first time in this round; used for once-per-round benefits. */
export function oncePerRound(m: Match, p: Player, key: string): boolean {
  if (p.used.get(key) === m.round) return false;
  p.used.set(key, m.round);
  return true;
}
