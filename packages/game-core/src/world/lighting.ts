/**
 * Artificial light, as the *rules* see it (who is recognisable at night), not as it is drawn.
 *
 * Walls stop light, so visibility from each lamp to each tile is baked once: walls lie on tile edges, which means that
 * a tile is always entirely on one side of a wall and one factor per (lamp, tile) is enough. A query then reads only
 * the lamps that reach that tile. Furniture casts no shadow here, because every flame hangs above it.
 */
import type { Level, TownMap, WorldPos } from '@deadwood/shared';
import { CellIndex, type Collision } from './collision.js';

const SAMPLES: readonly (readonly [number, number])[] = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];

export class LightField {
  private readonly index: readonly [CellIndex, CellIndex];
  /** Fraction of the tile that sees the lamp, parallel to index[level].items. */
  private readonly factor: readonly [Float32Array, Float32Array];

  constructor(private readonly map: TownMap, collision: Collision) {
    const bake = (level: Level): [CellIndex, Float32Array] => {
      const pairs: [number, number, number][] = [];
      map.lights.forEach((light, i) => {
        if (light.level !== level) return;
        const r = light.radius;
        for (let y = Math.max(0, Math.floor(light.y - r)); y <= Math.min(map.height - 1, Math.floor(light.y + r)); y++) {
          for (let x = Math.max(0, Math.floor(light.x - r)); x <= Math.min(map.width - 1, Math.floor(light.x + r)); x++) {
            let seen = 0;
            for (const [sx, sy] of SAMPLES) if (collision.countEdges(light.x, light.y, x + sx, y + sy, level, null, 1) === 0) seen++;
            if (seen > 0) pairs.push([y * map.width + x, i, seen / SAMPLES.length]);
          }
        }
      });
      // CellIndex fills each cell in input order, so sorting by cell first keeps `factor` aligned with `items`.
      pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      return [new CellIndex(map.width * map.height, pairs.map(([c, i]) => [c, i] as const)), Float32Array.from(pairs, (p) => p[2])];
    };
    const ground = bake(0);
    const upper = bake(1);
    this.index = [ground[0], upper[0]];
    this.factor = [ground[1], upper[1]];
  }

  at(pos: WorldPos, dark: ReadonlySet<string>): number {
    const { map } = this;
    const cx = Math.floor(pos.x);
    const cy = Math.floor(pos.y);
    if (!(cx >= 0 && cy >= 0 && cx < map.width && cy < map.height)) return 0;
    const index = this.index[pos.level];
    const factor = this.factor[pos.level];
    const c = cy * map.width + cx;
    const end = index.start[c + 1] as number;
    let sum = 0;
    for (let k = index.start[c] as number; k < end; k++) {
      const light = map.lights[index.items[k] as number]!;
      if (light.buildingId !== null && dark.has(light.buildingId)) continue;
      const d = Math.hypot(light.x - pos.x, light.y - pos.y) / light.radius;
      if (d >= 1) continue;
      // Flat near the flame, then a soft edge.
      sum += (1 - d * d) * (1 - d * d) * (factor[k] as number);
      if (sum >= 1) return 1;
    }
    return sum;
  }
}
