import { createMatch, createWorld, generateTown, validateSettings, type CreateMatch, type ValidateSettings } from '@deadwood/game-core';

/** What the server needs from the rules. Tests plug a scripted engine in here. */
export interface EngineFactory {
  create: CreateMatch;
  validate: ValidateSettings;
  townName(townSeed: string): string;
}
/** DI token. */
export const ENGINE = Symbol('ENGINE');

export const realEngine: EngineFactory = {
  create: createMatch,
  validate: validateSettings,
  townName: (seed) => generateTown(seed).lore.townName,
};

/**
 * Generating a town holds the event loop, and the first one of a process takes several times longer than the next ones
 * because nothing has been optimised yet. Paying that before listening spares the matches already running.
 */
export function warmUp(): void {
  for (let i = 0; i < 4; i++) createWorld(generateTown(`warm-up-${i}`));
}
