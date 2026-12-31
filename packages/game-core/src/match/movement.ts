import { SIM, facingFromVector, vaultAt } from '@deadwood/shared';
import { walk } from '../world/stairs.js';
import type { Match, Player } from './state.js';
import { leaveFootprint, trackPlaces } from './traces.js';

const OPEN = (): boolean => true;

export function stepMovement(m: Match, p: Player): void {
  p.moving = false;
  if (p.vault) {
    const { k, x, y, level } = vaultAt(p.vault, m.now);
    if (level !== p.pos.level) m.losCache.clear();
    p.pos = { x, y, level };
    p.facing = facingFromVector(p.vault.way.x, p.vault.way.y);
    if (p.carriedBody) p.carriedBody.pos = { ...p.pos };
    if (k < 1) return;
    p.vault = null;
    if (p.alive) trackPlaces(m, p);
    return;
  }
  const { dx, dy } = p.input;
  const len = Math.hypot(dx, dy);
  if (len < 0.05 || p.frozen || p.left || p.trappedUntil > m.now) return;
  if (!p.alive && !m.settings.rules.ghosts) return;
  if (p.interacting) {
    // A key still held when the interaction starts must not cancel it at once.
    if (m.now - p.interacting.startedAt < 250) return;
    p.interacting = null;
    p.selfDirty = true;
  }
  const k = len > 1 ? 1 / len : 1;
  const dir = { x: dx * k, y: dy * k };
  const next = walk(m.world, p.pos, dir, SIM.WALK_SPEED, SIM.TICK_MS, p.alive ? m.doorOpen : OPEN);
  p.facing = facingFromVector(dx, dy);
  const moved = Math.hypot(next.x - p.pos.x, next.y - p.pos.y) > 0.005;
  if (next.level !== p.pos.level) m.losCache.clear();
  p.pos = next;
  if (!moved) return;
  p.moving = true;
  if (!p.alive) return;
  if (p.hidden) {
    p.hidden = false;
    p.selfDirty = true;
  }
  p.sitting = false;
  if (p.carriedBody) p.carriedBody.pos = { ...p.pos };
  trackPlaces(m, p);
  leaveFootprint(m, p);
}
