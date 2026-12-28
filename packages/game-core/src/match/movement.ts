import { SIM, facingFromVector } from '@deadwood/shared';
import type { Match, Player } from './state.js';
import { leaveFootprint, trackPlaces } from './traces.js';

const OPEN = (): boolean => true;

/** Speed rule shared with the client's prediction: running needs free hands and free wrists. */
export const canRun = (m: Match, p: Player): boolean => p.detainedUntil <= m.now && !p.casting && !p.carriedBody;

export function stepMovement(m: Match, p: Player): void {
  p.moving = false;
  p.running = false;
  const { dx, dy, run } = p.input;
  const len = Math.hypot(dx, dy);
  if (len < 0.05 || p.frozen || p.left) return;
  if (!p.alive) {
    if (!m.settings.rules.ghosts) return;
  } else if (p.interacting) {
    // A key still held when the interaction starts must not cancel it at once.
    if (m.now - p.interacting.startedAt < 250) return;
    p.interacting = null;
  }
  const k = len > 1 ? 1 / len : 1;
  const dir = { x: dx * k, y: dy * k };
  const running = run && (!p.alive || canRun(m, p));
  const next = m.world.move(p.pos, dir, running ? SIM.RUN_SPEED : SIM.WALK_SPEED, SIM.TICK_MS, p.alive ? m.doorOpen : OPEN);
  p.facing = facingFromVector(dx, dy);
  const moved = Math.hypot(next.x - p.pos.x, next.y - p.pos.y) > 0.005;
  p.pos = next;
  if (!moved) return;
  p.moving = true;
  p.running = running;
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
