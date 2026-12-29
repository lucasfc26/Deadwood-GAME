import { GUN, SHERIFFS, SIM, facingFromVector, type WorldPos } from '@deadwood/shared';
import { RuleError } from '../match/errors.js';
import { dist, fit, msg, note, notify, record, type Hostage, type Shooter, type Shootout } from './state.js';
import type { ContentKey } from '@deadwood/game-data';

const REACH = 1.7;
/** Left alone this long, a hostage is taken back to the house. */
const LOOSE_MS = 15_000;
/** Steps kept between rescuer and hostage. */
const LEASH = 3;
const refuse = (key: ContentKey): never => {
  throw new RuleError(msg(key) as ConstructorParameters<typeof RuleError>[0]);
};

const teamOf = (m: Shootout, law: boolean): Shooter[] => m.players.filter((p) => (p.team === SHERIFFS) === law);

export function touchHostage(m: Shootout, p: Shooter, h: Hostage): void {
  if (h.pos.level !== p.pos.level || dist(h.pos, p.pos) > REACH + 0.3) return refuse('error.too_far');
  if (!m.world.lineOfSight(p.pos, h.pos, m.doorOpen)) return refuse('error.no_line');
  if (p.team !== SHERIFFS) {
    // Bandits only have to grab whoever was left behind.
    if (h.state === 'loose') return sendHome(m, h);
    return refuse('error.only_sheriffs');
  }
  if (h.state === 'following' || h.state === 'safe') return refuse('error.hostage_taken');
  if (m.hostages.some((x) => x.by === p)) return refuse('error.one_hostage');
  p.aimingSince = null;
  p.rest = null;
  p.untying = { hostage: h, startedAt: m.now, endsAt: m.now + (h.state === 'loose' ? GUN.HELP_HOSTAGE_MS : GUN.FREE_HOSTAGE_MS) };
  m.scoreDirty = true;
  if (h.state === 'held') notify(m, teamOf(m, false), 'bad', msg('notify.hostage_touched', { hostage: h.name }), 'handcuffs');
}

function follow(m: Shootout, p: Shooter, h: Hostage): void {
  h.state = 'following';
  h.by = p;
  h.trail = [];
  m.scoreDirty = true;
  for (const q of m.players) q.selfDirty = true;
  note(m, 'freed', p, null, { hostage: h.id });
  record(m, 2, msg('timeline.freed', { name: p.name, hostage: h.name }), [p.id], h.pos);
  notify(m, teamOf(m, true), 'good', msg('notify.hostage_freed', { name: p.name, hostage: h.name }), 'handcuffs');
  notify(m, teamOf(m, false), 'bad', msg('notify.hostage_freed_enemy', { hostage: h.name }), 'handcuffs');
}
function sendHome(m: Shootout, h: Hostage): void {
  h.state = 'held';
  h.by = null;
  h.trail = [];
  h.moving = false;
  h.pos = { ...h.home };
  m.scoreDirty = true;
  for (const q of m.players) q.selfDirty = true;
  notify(m, m.players, 'info', msg('notify.hostage_back', { hostage: h.name }), 'handcuffs');
}

export const paceOf = (m: Shootout, p: Shooter): number => (m.hostages.some((h) => h.by === p) ? GUN.ESCORT_PACE : 1);

export function stepUntying(m: Shootout, p: Shooter): void {
  const u = p.untying;
  if (!u || m.now < u.endsAt) return;
  p.untying = null;
  m.scoreDirty = true;
  if (u.hostage.state === 'held' || u.hostage.state === 'loose') follow(m, p, u.hostage);
}

/** Returns whoever brought a hostage home, once it happens. */
export function stepHostage(m: Shootout, h: Hostage): Shooter | null {
  h.moving = false;
  if (h.state === 'loose' && m.now - h.looseSince > LOOSE_MS) sendHome(m, h);
  const p = h.by;
  if (h.state !== 'following' || !p) return null;
  if (!fit(p)) {
    h.state = 'loose';
    h.by = null;
    h.trail = [];
    h.looseSince = m.now;
    m.scoreDirty = true;
    for (const q of m.players) q.selfDirty = true;
    notify(m, m.players, 'event', msg('notify.hostage_loose', { hostage: h.name }), 'handcuffs');
    return null;
  }
  // Walks exactly where the rescuer walked, so there is nothing to bump into.
  const last = h.trail.at(-1);
  if (!last || last.level !== p.pos.level || dist(last, p.pos) > 0.35) h.trail.push({ ...p.pos });
  let step = (SIM.WALK_SPEED * SIM.TICK_MS) / 1000;
  while (h.trail.length > LEASH && step > 0) {
    const next = h.trail[0]!;
    const d = dist(next, h.pos);
    if (next.level !== h.pos.level || d <= step) {
      if (d > 0.01) h.facing = facingFromVector(next.x - h.pos.x, next.y - h.pos.y);
      step = next.level === h.pos.level ? step - d : 0;
      h.pos = { ...next };
      h.trail.shift();
    } else {
      h.facing = facingFromVector(next.x - h.pos.x, next.y - h.pos.y);
      const k = step / d;
      h.pos = { x: h.pos.x + (next.x - h.pos.x) * k, y: h.pos.y + (next.y - h.pos.y) * k, level: h.pos.level } satisfies WorldPos;
      step = 0;
    }
    h.moving = true;
  }
  const home = m.haven?.building.id;
  if (p.pos.level !== 0 || m.world.buildingAt(p.pos) !== home || dist(h.pos, p.pos) > 3.5) return null;
  h.state = 'safe';
  h.by = null;
  p.rescues++;
  m.scoreDirty = true;
  note(m, 'rescued', p, null, { hostage: h.id });
  record(m, 3, msg('timeline.rescued', { name: p.name, hostage: h.name }), [p.id], p.pos);
  return p;
}
