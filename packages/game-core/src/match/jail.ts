import type { Door, Vec2 } from '@deadwood/shared';
import { cue, msg, notify } from './core.js';
import { fell } from './bodies.js';
import type { Match, Player } from './state.js';

/**
 * Whoever the town condemns is locked up for the rest of the match: they count as gone, leave no body to examine and
 * stay in a cell where everybody can see them. Their player goes on as a ghost, if the house rules allow ghosts.
 */
export function imprison(m: Match, p: Player): void {
  const { cells, center } = m.map.trial;
  const taken = m.players.filter((q) => q.cell).length;
  const spot: Vec2 = cells[taken % Math.max(1, cells.length)] ?? center;
  fell(m, p, 'prison', null);
  p.cell = { x: spot.x, y: spot.y };
  // The ghost steps out of the body where it stood, free to go. Without ghosts, the player watches from the cell.
  if (!m.settings.rules.ghosts) p.pos = { ...p.cell, level: 0 };
  for (const d of m.map.doors) {
    if (d.kind !== 'cell' || !m.openDoors.delete(d.id)) continue;
    m.losCache.clear();
  }
  cue(m, 'door_close', { ...p.cell, level: 0 }, 14);
  notify(m, p, 'bad', msg('notify.jailed'), { private: true, icon: 'gavel' });
}

/** Nobody lets the prisoners out. Empty cells stay open to the curious. */
export const cellLocked = (m: Match, door: Door): boolean => door.kind === 'cell' && m.players.some((p) => p.cell);
