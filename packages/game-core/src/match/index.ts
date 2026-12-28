import type { CreateMatch } from '../contracts.js';
import { createWorld, generateTown } from '../world/index.js';
import { DeadwoodMatch } from './engine.js';

/** Throws when `settings` cannot be dealt to this many players; call validateSettings first. */
export const createMatch: CreateMatch = (opts) => new DeadwoodMatch(opts, createWorld(generateTown(opts.townSeed)));

export { assignRoles, validateSettings } from './roster.js';
export { Bot, BOT_THINK_MS } from './bot.js';
export { standingSpot, withinReach } from './interact.js';
