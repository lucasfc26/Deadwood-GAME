/**
 * Look at generated towns. Build first (npx tsc -b packages/game-core), then:
 *
 *   node packages/game-core/src/world/dev/preview.mjs <seed>                    ground floor as ASCII
 *   node packages/game-core/src/world/dev/preview.mjs <out-dir> <seed> [...]    one SVG per seed and level
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateTown, townToAscii, townToSvg } from '../../../dist/world/index.js';

const [first, ...seeds] = process.argv.slice(2);
if (!first) {
  console.error('usage: preview.mjs <seed> | preview.mjs <out-dir> <seed> [...]');
  process.exit(1);
}
if (seeds.length === 0) {
  console.log(townToAscii(generateTown(first)));
} else {
  mkdirSync(first, { recursive: true });
  for (const seed of seeds) {
    const map = generateTown(seed);
    for (const level of [0, 1]) writeFileSync(join(first, `${seed}-${level}.svg`), townToSvg(map, level));
    console.log(`${seed}: ${map.lore.townName}, ${map.width}x${map.height}`);
  }
}
