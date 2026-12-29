import type { Interactable } from '@deadwood/shared';
import { audit, clockAt, credit, cue, dist, living, msg, newId, notify, placeNameAt, record } from './core.js';
import { cancelActivity } from './bodies.js';
import { giveEvidence, makeEvidence } from './evidence.js';
import type { GameMsg, Match, Player, Trap } from './state.js';
import { ownTrap } from './visibility.js';

/** Snares that the gang leaves on the ground. They hold, they do not kill; what comes next is up to whoever set them. */

const ARM_MS = 2000;
const HOLD_MS = 13000;
const COOLDOWN_MS = 30000;
const APART = 1.5;
const CATCH = 0.5;
export const TRAPS_EACH = 3;

export function trapBlocked(m: Match, p: Player): GameMsg | null {
  if (p.trapsLeft <= 0) return msg('error.no_uses_match');
  return m.traps.some((t) => t.pos.level === p.pos.level && dist(t.pos, p.pos) < APART) ? msg('error.trap_too_close') : null;
}
export function setTrap(m: Match, p: Player): void {
  p.trapsLeft--;
  p.trapReadyAt = m.now + COOLDOWN_MS;
  p.gesture = { anim: 'suspicious', until: m.now + 900 };
  p.selfDirty = true;
  m.traps.push({ id: newId(m, 't'), pos: { ...p.pos }, by: p.id, armedAt: m.now + ARM_MS, clock: clockAt(m), victim: null });
  record(m, 2, msg('timeline.trap_set', { name: p.name, place: placeNameAt(m, p.pos) }), [p.id], p.pos);
  notify(m, p, 'good', msg('notify.trap_set', { count: p.trapsLeft }), { private: true, icon: 'trap' });
}

const friends = (m: Match, t: Trap): Player[] => living(m).filter((p) => ownTrap(m, p, t.by));

/** Every tick. */
export function stepTraps(m: Match): void {
  if (m.traps.length === 0) return;
  for (const t of m.traps) {
    if (t.victim || m.now < t.armedAt) continue;
    const prey = living(m).find((p) => p.moving && p.pos.level === t.pos.level && dist(p.pos, t.pos) < CATCH && !ownTrap(m, p, t.by));
    if (prey) spring(m, t, prey);
  }
  const over = m.traps.filter((t) => {
    const v = t.victim ? m.byId.get(t.victim) : undefined;
    return v && (!v.alive || v.trappedUntil <= m.now);
  });
  if (over.length === 0) return;
  for (const t of over) {
    const v = m.byId.get(t.victim as string);
    if (v?.alive) freed(m, v);
  }
  m.traps = m.traps.filter((t) => !over.includes(t));
}

function spring(m: Match, t: Trap, prey: Player): void {
  t.victim = prey.id;
  cancelActivity(prey);
  prey.trappedUntil = m.now + HOLD_MS;
  prey.selfDirty = true;
  const place = placeNameAt(m, t.pos);
  cue(m, 'trap', t.pos, 16);
  notify(m, prey, 'bad', msg('notify.trapped', { seconds: HOLD_MS / 1000 }), { icon: 'trap' });
  for (const p of friends(m, t)) notify(m, p, 'good', msg('notify.trap_caught', { place }), { private: true, icon: 'trap' });
  const owner = m.byId.get(t.by);
  if (owner) credit(owner, 'ability_success');
  // A thread of the coat of whoever knelt here stays on the spring.
  giveEvidence(m, prey, makeEvidence(m, 'trap_scrap', t.pos, { subject: owner ?? null, params: { clock: t.clock } }));
  record(m, 2, msg('timeline.trapped', { target: prey.name, name: owner?.name ?? '', place }), [prey.id, t.by], t.pos);
  audit(m, 'trap', t.by, prey.id);
}
function freed(m: Match, p: Player): void {
  p.trappedUntil = 0;
  p.selfDirty = true;
}

export function trapItem(m: Match, id: string): Interactable | undefined {
  const t = m.traps.find((x) => x.id === id);
  return t && { id: t.id, kind: 'untrap', ...t.pos, radius: 1.6, buildingId: null, refId: null, durationMs: 1800 };
}
/** Opens a snare: it lets its prey go, or never gets one. */
export function disarm(m: Match, p: Player, id: string): void {
  const t = m.traps.find((x) => x.id === id);
  if (!t) return;
  m.traps = m.traps.filter((x) => x !== t);
  const prey = t.victim ? m.byId.get(t.victim) : undefined;
  if (prey) {
    freed(m, prey);
    if (prey !== p) notify(m, prey, 'good', msg('notify.freed_by', { name: p.name }), { icon: 'trap' });
  }
  if (!ownTrap(m, p, t.by)) giveEvidence(m, p, makeEvidence(m, 'trap_scrap', t.pos, { subject: m.byId.get(t.by) ?? null, params: { clock: t.clock } }));
  notify(m, p, 'good', msg('notify.trap_opened'), { icon: 'trap' });
}
export const trapCheck = (m: Match, p: Player, id: string): boolean => m.traps.find((t) => t.id === id)?.victim !== p.id;
