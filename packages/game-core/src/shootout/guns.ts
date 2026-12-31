import { GUN, SHERIFFS, facingFromVector, funnelAt } from '@deadwood/shared';
import type { AimInput } from '@deadwood/protocol';
import { besideTheGun, bulletReach } from './ballistics.js';
import { dist, fit, friends, msg, note, record, round2, send, type Shooter, type Shootout } from './state.js';

/** What a player may claim to have been looking at: interpolation plus a poor connection. */
const REWIND_MS = 350;
/** Beyond this a shot is only a line in the audit trail. */
const HEARING = 34;

const canHold = (m: Shootout, p: Shooter): boolean => m.phase === 'DAY' && fit(p) && !p.untying && !p.vault;

export function aimGun(m: Shootout, p: Shooter, input: AimInput): void {
  if (!Number.isFinite(input.angle) || !canHold(m, p)) {
    p.aimingSince = null;
    return;
  }
  if (input.state !== 'rest') p.rest = null;
  p.angle = Math.atan2(Math.sin(input.angle), Math.cos(input.angle));
  if (input.state === 'rest') {
    p.aimingSince = null;
    return;
  }
  p.facing = facingFromVector(Math.cos(p.angle), Math.sin(p.angle));
  if (input.state === 'aim') {
    // Nobody steadies a gun while filling it: the clock starts when the last bullet is in.
    p.aimingSince ??= Math.max(m.now, p.reloadUntil);
    return;
  }
  const held = p.aimingSince === null ? 0 : m.now - p.aimingSince;
  p.aimingSince = null;
  shoot(m, p, held, input.at);
}

export function reload(m: Shootout, p: Shooter): boolean {
  if (!fit(p) || p.reloadUntil > 0 || p.ammo >= m.settings.shootout.magazine) return false;
  p.reloadUntil = m.now + GUN.RELOAD_MS;
  p.aimingSince = null;
  return true;
}
export function stepReload(m: Shootout, p: Shooter): void {
  if (p.reloadUntil === 0 || p.reloadUntil > m.now) return;
  p.reloadUntil = 0;
  p.ammo = m.settings.shootout.magazine;
}

function placeThen(p: Shooter, t: number): { x: number; y: number; level: number } {
  let seen: { x: number; y: number; level: number } = p.pos;
  for (let i = p.past.length - 1; i >= 0; i--) {
    const h = p.past[i]!;
    seen = h;
    if (h.t <= t) {
      const next = p.past[i + 1];
      if (next && next.level === h.level) {
        const k = (t - h.t) / (next.t - h.t);
        return { x: h.x + (next.x - h.x) * k, y: h.y + (next.y - h.y) * k, level: h.level };
      }
      break;
    }
  }
  return seen;
}

function shoot(m: Shootout, p: Shooter, heldMs: number, at: number): void {
  if (p.nextShotAt > m.now || p.reloadUntil > 0) return;
  if (p.ammo <= 0) {
    reload(m, p);
    return;
  }
  p.ammo--;
  p.nextShotAt = m.now + GUN.COOLDOWN_MS;
  p.shieldUntil = 0;
  // Anywhere across the funnel alike: beside the line of the gun, and further off it with every tile.
  const off = m.rng.shots.range(-1, 1);
  const angle = p.angle + off * GUN.DRIFT;
  const from = besideTheGun(m.world, m.doorOpen, p.pos, p.angle, off * funnelAt(heldMs));
  const reach = bulletReach(m.world, m.doorOpen, from, angle);
  const seenAt = Math.min(m.now, Math.max(m.now - REWIND_MS, at));
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  let victim: Shooter | null = null;
  let stop = reach;
  for (const q of m.players) {
    if (q === p || !fit(q) || friends(p, q) || q.shieldUntil > m.now) continue;
    // A straw wall stops no bullet: whoever hides in the hay can still be hit there.
    const spot = placeThen(q, seenAt);
    if (spot.level !== p.pos.level) continue;
    const dx = spot.x - from.x;
    const dy = spot.y - from.y;
    const along = dx * ux + dy * uy;
    if (along < -0.1 || along > stop + (q.rest?.kind === 'hide' ? 0.9 : 0) || Math.abs(dx * uy - dy * ux) > GUN.HIT_RADIUS) continue;
    victim = q;
    stop = Math.max(0.1, Math.min(stop, along));
  }
  const end = { x: round2(from.x + ux * stop), y: round2(from.y + uy * stop) };
  note(m, 'shot', p, victim, { held: Math.round(heldMs), distance: round2(stop) });
  report(m, p, end, victim !== null);
  if (victim) fell(m, victim, p);
  if (p.ammo === 0) reload(m, p);
}

/** Everybody hears a shot; only those with a view of either end see the bullet. */
function report(m: Shootout, p: Shooter, end: { x: number; y: number }, hit: boolean): void {
  for (const q of m.players) {
    const d = dist(q.pos, p.pos);
    if (q !== p && d > HEARING) continue;
    const ghost = q.out;
    const seesShooter = q === p || ghost || (q.pos.level === p.pos.level && m.world.lineOfSight(q.pos, p.pos, m.doorOpen));
    const sees = seesShooter || (q.pos.level === p.pos.level && m.world.lineOfSight(q.pos, { ...end, level: p.pos.level }, m.doorOpen));
    send(m, [q.id], 'game:cue', {
      kind: 'gunshot', x: round2(p.pos.x), y: round2(p.pos.y), level: p.pos.level, loudness: round2(Math.max(0.15, 1 - d / HEARING)), muffled: !sees,
      ...(seesShooter ? { actorId: p.id } : {}), ...(sees ? { to: end, hit } : {}),
    });
  }
}

/** Loses a life and drops whatever they were doing. */
export function fell(m: Shootout, victim: Shooter, by: Shooter): void {
  if (victim.vault) victim.pos = { ...victim.vault.to };
  victim.vault = null;
  victim.lives = Math.max(0, victim.lives - 1);
  victim.falls++;
  by.kills++;
  victim.downUntil = m.now + (m.mode === 'rescue' && victim.team === SHERIFFS ? GUN.RESPAWN_LAW_MS : GUN.RESPAWN_MS);
  victim.aimingSince = null;
  victim.reloadUntil = 0;
  victim.untying = null;
  victim.rest = null;
  victim.gesture = null;
  victim.moving = false;
  m.scoreDirty = true;
  note(m, 'fall', by, victim, { livesLeft: victim.lives });
  record(m, victim.lives === 0 ? 3 : 2, msg('timeline.shot', { name: by.name, victim: victim.name }), [by.id, victim.id], victim.pos);
  send(m, m.players.map((q) => q.id), 'shootout:fall', { by: by.id, target: victim.id, livesLeft: victim.lives });
}
