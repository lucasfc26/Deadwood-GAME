import { Rng, sizedSeed, sizeOfSeed, TOWN_SIZES, townSizeFor, type TownSize } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { findHaven, placeHostages } from '../shootout/setup.js';
import { createWorld, generateTown } from './index.js';
import { validateTown } from './validate.js';

const COUNT = 20;
describe('town sizes', { timeout: 60_000 }, () => {
  it('travel in the seed, and leave old seeds alone', () => {
    for (const size of TOWN_SIZES) expect(sizeOfSeed(sizedSeed('abc', size))).toBe(size);
    expect(sizedSeed('abc', 'medium')).toBe('abc');
    expect([4, 5, 6, 9, 10, 12].map((n) => townSizeFor('auto', n))).toEqual(['small', 'small', 'medium', 'medium', 'large', 'large']);
    expect(townSizeFor('large', 2)).toBe('large');
  });

  const area: Partial<Record<TownSize, number>> = {};
  it.each(TOWN_SIZES)('%s towns are playable and have two houses for hostages', (size) => {
    let sum = 0;
    for (let i = 0; i < COUNT; i++) {
      const map = generateTown(sizedSeed(`size-${i}`, size));
      const world = createWorld(map);
      expect(validateTown(map), map.seed).toEqual([]);
      const haven = findHaven(world)!;
      const held = placeHostages(world, haven.building, new Rng('h'));
      expect(new Set(held.map((h) => h.building.id)).size, map.seed).toBe(2);
      sum += map.width * map.height;
    }
    area[size] = sum / COUNT;
  });
  it('differ enough to be noticed', () => {
    expect(area.small!).toBeLessThan(area.medium! * 0.8);
    expect(area.large!).toBeGreaterThan(area.medium! * 1.4);
  });
});
