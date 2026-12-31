import type { ActorView, GameStart, ObjectiveState, PhaseInfo, PublicPlayer, SelfState, Snapshot } from '@deadwood/protocol';
import { SHERIFFS, SIM, type AnimId } from '@deadwood/shared';
import { paceOf } from './rescue.js';
import { board, dist, fit, friends, msg, round2, type Hostage, type Shooter, type Shootout } from './state.js';

/** Everything that leaves the engine. Nobody is told where an enemy out of sight is. */

export const phaseInfo = (m: Shootout): PhaseInfo => ({
  phase: m.phase, round: 1, startedAt: m.phaseStartedAt, endsAt: m.phaseEndsAt, serverNow: m.now, weather: m.weather, events: [], darkBuildings: [],
  // High noon, for as long as it takes.
  clock: { from: 720, to: 720 }, missions: { done: 0, total: 0 }, bellReadyAt: 0, crisis: null,
});

export const publicPlayers = (m: Shootout): PublicPlayer[] => m.players.map((p) => ({
  id: p.id, name: p.name, appearance: p.appearance, color: p.color, alive: !p.out, connected: p.connected, role: null,
}));

function objectives(m: Shootout, p: Shooter): ObjectiveState[] {
  const one = (id: string, text: ObjectiveState['text'], at?: ObjectiveState['at']): ObjectiveState => ({
    id, text, progress: 0, goal: 1, done: false, kind: at ? 'errand' : 'role', ...(at ? { at } : {}),
  });
  if (m.mode === 'bang') return [one('survive', msg('objective.survive'))];
  if (p.team !== SHERIFFS || !m.haven) return [one('guard', msg('objective.guard'))];
  const mine = m.hostages.find((h) => h.by === p);
  if (mine) {
    const { near, building } = m.haven;
    return [one('escort', msg('objective.escort', { hostage: mine.name }), { itemId: near.id, x: near.x, y: near.y, level: near.level, buildingId: building.id })];
  }
  return m.hostages.filter((h) => h.state === 'held').map((h) =>
    one(`free_${h.id}`, msg('objective.free_hostage', { hostage: h.name }), { itemId: h.near.id, x: h.near.x, y: h.near.y, level: h.near.level, buildingId: h.building.id }));
}

export const selfState = (m: Shootout, p: Shooter): SelfState => ({
  role: m.mode === 'rescue' ? (p.team === SHERIFFS ? 'sheriff' : 'bandit') : 'gunslinger',
  faction: m.mode === 'rescue' ? (p.team === SHERIFFS ? 'TOWN' : 'GANG') : 'NEUTRAL',
  alive: !p.out,
  allies: m.players.filter((q) => q !== p && friends(p, q)).map((q) => ({ id: q.id, role: m.mode === 'rescue' ? (q.team === SHERIFFS ? 'sheriff' : 'bandit') : 'gunslinger' })),
  objectives: objectives(m, p), abilities: [], statuses: [], inventory: [], task: null, bells: 0,
});

export const startPayload = (m: Shootout, p: Shooter): GameStart => ({
  matchId: m.opts.id, townSeed: m.opts.townSeed, settings: m.settings, players: publicPlayers(m), you: p.id, phase: phaseInfo(m), self: selfState(m, p),
  evidence: [], chat: m.chatLog.filter((c) => c.to.has(p.id)).map((c) => c.msg), trial: null,
  shootout: {
    state: board(m), hostages: m.hostages.map(({ id, name, appearance }) => ({ id, name, appearance })),
    haven: m.haven && m.mode === 'rescue' ? { buildingId: m.haven.building.id } : null,
  },
});

function animOf(m: Shootout, p: Shooter): AnimId {
  if (p.out) return 'idle';
  if (p.downUntil > 0) return 'death';
  if (p.vault) return 'vault';
  if (p.untying) return 'interact';
  if (p.moving) return 'walk';
  if (p.rest?.kind === 'seat') return 'sit';
  return p.gesture && p.gesture.until > m.now ? p.gesture.anim : 'idle';
}
function sees(m: Shootout, v: Shooter, id: string, at: { x: number; y: number; level: 0 | 1 }): boolean {
  if (v.out) return true;
  if (m.glances) return m.glances.sees(v.id, id, v.pos, at, m.now);
  return v.pos.level === at.level && dist(v.pos, at) <= SIM.DAY_SIGHT && m.world.lineOfSight(v.pos, at, m.doorOpen);
}
const actor = (m: Shootout, p: Shooter): ActorView => ({
  id: p.id, x: round2(p.rest?.x ?? p.pos.x), y: round2(p.rest?.y ?? p.pos.y), level: p.pos.level, facing: p.rest?.facing ?? p.facing,
  ...(p.rest ? { rest: p.rest.kind } : {}), anim: animOf(m, p), seen: p.out ? 'ghost' : 'clear',
  ...(p.aimingSince !== null ? { aim: round2(p.angle) } : {}), ...(p.shieldUntil > m.now ? { shield: true as const } : {}), ...(p.vault ? { vault: p.vault } : {}),
});
const hostageView = (h: Hostage): ActorView => ({
  id: h.id, x: round2(h.pos.x), y: round2(h.pos.y), level: h.pos.level, facing: h.facing,
  anim: h.moving ? 'walk' : h.state === 'held' ? 'suspicious' : 'idle', seen: 'clear',
});

export function snapshot(m: Shootout, v: Shooter): Snapshot {
  const actors: ActorView[] = [];
  for (const p of m.players) {
    if (p === v || p.left) continue;
    // Out of sight inside the hay, except for friends and ghosts.
    if (p.rest?.kind === 'hide' && !v.out && !friends(v, p)) continue;
    if (p.out ? v.out : sees(m, v, p.id, p.pos)) actors.push(actor(m, p));
  }
  for (const h of m.hostages) if (sees(m, v, h.id, h.pos)) actors.push(hostageView(h));
  const doors: string[] = [];
  for (const d of m.map.doors) {
    if (m.openDoors.has(d.id) && (v.out || m.glances || (d.level === v.pos.level && dist(d, v.pos) <= SIM.DAY_SIGHT + 1))) doors.push(d.id);
  }
  return {
    tick: m.tickNo, t: m.now, ack: v.input.seq,
    you: {
      x: round2(v.pos.x), y: round2(v.pos.y), level: v.pos.level, facing: v.facing, anim: animOf(m, v), frozen: isFrozen(m, v),
      busyUntil: v.untying?.endsAt ?? 0, ...(v.rest ? { rest: { ...v.rest } } : {}), ...(v.vault ? { vault: v.vault } : {}),
    },
    actors,
    bodies: m.bodies.filter((b) => sees(m, v, b.id, b.pos)).map((b) => ({ id: b.id, playerId: b.player.id, x: round2(b.pos.x), y: round2(b.pos.y), level: b.pos.level })),
    openDoors: doors, sight: SIM.DAY_SIGHT,
    gun: { ammo: v.ammo, nextShotAt: v.nextShotAt, reloadUntil: v.reloadUntil, shieldUntil: v.shieldUntil, downUntil: v.downUntil, pace: paceOf(m, v) },
    mates: v.out ? [] : m.players.filter((q) => q !== v && !q.out && friends(v, q)).map((q) => ({ id: q.id, x: round2(q.pos.x), y: round2(q.pos.y) })),
  };
}
export const isFrozen = (m: Shootout, p: Shooter): boolean => m.phase !== 'DAY' || p.vault !== null || (!p.out && !fit(p));
