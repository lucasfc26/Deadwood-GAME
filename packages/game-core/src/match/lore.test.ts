import { CONTENT_PT_BR } from '@deadwood/game-data';
import { expect, it } from 'vitest';
import { LORE_STORY_TEMPLATES } from '../world/index.js';

it('the dictionary carries the same town stories as the generator', () => {
  for (const [key, text] of Object.entries(LORE_STORY_TEMPLATES)) expect(CONTENT_PT_BR[key]).toBe(text);
});
