import type { GameStart } from '@deadwood/protocol';
import { isShootout, teamsOf, type PlayerId, type Rng } from '@deadwood/shared';
import type { BotMind, CreateMatch, MatchEngine, ValidateSettings } from '../contracts.js';
import { ShootoutBot } from '../shootout/bot.js';
import { ShootoutMatch } from '../shootout/engine.js';
import { createWorld, generateTown } from '../world/index.js';
import { Bot } from './bot.js';
import { DeadwoodMatch } from './engine.js';
import { validateSettings as validateRoles } from './roster.js';

/** Throws when `settings` cannot be dealt to this many players; call validateSettings first. */
export const createMatch: CreateMatch = (opts) => {
  const world = createWorld(generateTown(opts.townSeed));
  return isShootout(opts.settings.mode) ? new ShootoutMatch(opts, world) : new DeadwoodMatch(opts, world);
};

export const validateSettings: ValidateSettings = (settings, players) => {
  if (!isShootout(settings.mode)) return validateRoles(settings, players);
  const teams = teamsOf(settings.mode, settings.shootout);
  return teams > players ? [{ key: 'error.too_many_teams', params: { teams, players } }] : [];
};

/** The right mind for the mode. `spared` is left alone during the first round of a story. */
export const createBot = (id: PlayerId, start: GameStart, engine: MatchEngine, rng: Rng, spared: PlayerId | null = null): BotMind =>
  (isShootout(start.settings.mode) ? new ShootoutBot(id, start, engine, rng) : new Bot(id, start, engine, rng, spared));

export { assignRoles } from './roster.js';
export { Bot, BOT_THINK_MS } from './bot.js';
export { standingSpot, withinReach } from './interact.js';
