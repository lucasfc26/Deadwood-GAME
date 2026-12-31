import { GUN, type Interactable, type InteractKind } from '@deadwood/shared';
import { fail } from '../match/errors.js';
import { freeSeat, hideoutAt, overTheSill, vaultOver } from '../match/places.js';
import { dist, fit, msg, note, notify, send, type Shooter, type Shootout } from './state.js';

/** What there is to do in a shootout besides shooting: jump windows, hide, sit, drink and ring the bell. */

const BELL_MS = 30_000;
const NEARBY = 14;

export const ANTICS: Partial<Record<InteractKind, (m: Shootout, p: Shooter, i: Interactable) => void>> = {
  /** In or out through the ground floor; from upstairs, down to the street. */
  window: (m, p, i) => {
    if (m.hostages.some((h) => h.by === p)) return fail('error.hands_full');
    const w = m.map.windows.find((x) => x.id === i.refId);
    if (!w) return fail('error.no_such_thing');
    const landing = overTheSill(m.world, w, p.pos, m.doorOpen);
    if (!landing) return fail('error.window_blocked');
    p.vault = vaultOver(w, p.pos, landing, m.now);
    p.moving = false;
    p.rest = null;
    p.aimingSince = null;
    for (const q of m.players) {
      const d = dist(q.pos, landing);
      if (d < NEARBY) send(m, [q.id], 'game:cue', { kind: 'glass', x: landing.x, y: landing.y, level: 0, loudness: Math.max(0.1, 0.6 * (1 - d / NEARBY)), muffled: false });
    }
  },

  hide: (m, p, i) => {
    if (m.hostages.some((h) => h.by === p)) return fail('error.hands_full');
    if (p.rest?.kind === 'hide') {
      p.rest = null;
      p.restSince = m.now;
      return;
    }
    if (m.now - p.restSince < GUN.HIDE_AGAIN_MS) return fail('error.hide_rests');
    if (m.players.some((q) => q !== p && q.rest?.kind === 'hide' && q.pos.level === i.level && dist(q.rest, i) < 1)) return fail('error.seat_taken');
    settle(m, p, hideoutAt(m.map, i, p.facing));
    notify(m, [p], 'mystery', msg('notify.duel_hidden'), 'eye');
  },

  sit,
  pray: sit,

  drink: (m, p) => {
    p.gesture = { anim: 'celebrate', until: m.now + 1800 };
    notify(m, [p], 'info', msg('notify.duel_drink'), 'mug');
  },

  ring_bell: (m, p, i) => {
    if (m.now < m.bellReadyAt) return fail('error.bell_rests');
    m.bellReadyAt = m.now + BELL_MS;
    for (const q of m.players) send(m, [q.id], 'game:cue', { kind: 'bell', x: i.x, y: i.y, level: i.level, loudness: Math.max(0.35, 1 - dist(q.pos, i) / 90), muffled: false });
    note(m, 'bell', p, null);
  },
};

function sit(m: Shootout, p: Shooter, i: Interactable): void {
  const seat = freeSeat(m.map, i, p.pos, m.players.flatMap((q) => (q !== p && q.rest && q.pos.level === i.level ? [q.rest] : [])));
  if (seat === null) return fail('error.no_such_thing');
  if (seat === 'taken') return fail('error.seat_taken');
  settle(m, p, seat);
}
function settle(m: Shootout, p: Shooter, rest: NonNullable<Shooter['rest']>): void {
  p.rest = rest;
  p.restSince = m.now;
  p.aimingSince = null;
  p.moving = false;
}

/** Straw up the nose: sooner or later everybody gives themselves away. */
export function stepRest(m: Shootout, p: Shooter): void {
  if (!p.rest) return;
  // Wanting to walk is enough, even against a wall.
  if (!fit(p) || p.moving || p.input.dx !== 0 || p.input.dy !== 0) {
    if (p.rest.kind === 'hide') p.restSince = m.now;
    p.rest = null;
    return;
  }
  if (p.rest.kind !== 'hide' || m.now - p.restSince < GUN.HIDE_MS) return;
  p.rest = null;
  p.restSince = m.now;
  notify(m, [p], 'bad', msg('notify.sneezed'), 'eye');
  const near = m.players.filter((q) => q !== p && q.pos.level === p.pos.level && dist(q.pos, p.pos) < NEARBY);
  if (near.length > 0) notify(m, near, 'event', msg('notify.sneeze_heard'), 'sound');
}
