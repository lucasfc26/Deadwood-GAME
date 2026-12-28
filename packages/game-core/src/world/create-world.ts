import type { Area, Level, TownMap, WorldPos } from '@deadwood/shared';
import type { CreateWorld, World } from '../contracts.js';
import { Collision } from './collision.js';
import { LightField } from './lighting.js';
import { Navigation } from './navigation.js';

/** World plus the internals that the generator's validation pass needs. */
export interface CompiledWorld extends World {
  readonly navigation: Navigation;
  readonly collision: Collision;
}

export function compileWorld(map: TownMap): CompiledWorld {
  const { width: w, height: h } = map;
  const collision = new Collision(map);
  const navigation = new Navigation(map, collision);
  // The generator's validator never needs light, so baking waits for the first query (createWorld asks at once).
  let lights: LightField | null = null;

  const tile = (pos: WorldPos): number => {
    const x = Math.floor(pos.x);
    const y = Math.floor(pos.y);
    return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1;
  };

  // Area rectangles are whole tiles, so "first match wins" can be painted once, last area first.
  const areaGrid = ([0, 1] as const).map((level: Level) => {
    const grid = new Int32Array(w * h).fill(-1);
    for (let i = map.areas.length - 1; i >= 0; i--) {
      const a = map.areas[i]!;
      if (a.level !== null && a.level !== level) continue;
      paint(grid, w, h, a, i);
    }
    return grid;
  });
  const buildingGrid = new Int32Array(w * h).fill(-1);
  map.buildings.forEach((b, i) => paint(buildingGrid, w, h, b.rect, i));

  return {
    map,
    collision,
    navigation,
    move: (pos, dir, speed, dtMs, doorOpen) => collision.move(pos, dir, speed, dtMs, doorOpen),
    isFree: (pos, doorOpen) => collision.isFree(pos.x, pos.y, pos.level, doorOpen),
    lineOfSight: (a, b, doorOpen) => a.level === b.level && collision.sees(a.x, a.y, b.x, b.y, a.level, doorOpen),
    wallsBetween(a, b, doorOpen) {
      const on = (level: Level) => collision.countEdges(a.x, a.y, b.x, b.y, level, doorOpen, Infinity);
      // A floor muffles like two walls, on top of whatever stands in between on the thicker of the two levels.
      return a.level === b.level ? on(a.level) : 2 + Math.max(on(0), on(1));
    },
    areaAt(pos): Area | null {
      const t = tile(pos);
      return t < 0 ? null : (map.areas[areaGrid[pos.level]![t] as number] ?? null);
    },
    buildingAt(pos) {
      const t = tile(pos);
      return t < 0 ? null : (map.buildings[buildingGrid[t] as number]?.id ?? null);
    },
    isIndoors(pos) {
      const t = tile(pos);
      return t >= 0 && (map.floors[pos.level][t] as number) !== 0;
    },
    lightAt(pos, darkBuildings) {
      lights ??= new LightField(map, collision);
      return lights.at(pos, darkBuildings);
    },
    findPath: (from, to) => navigation.findPath(from, to),
    nearestFree: (pos) => navigation.nearestFree(pos),
  };
}

export const createWorld: CreateWorld = (map) => {
  const world = compileWorld(map);
  // Pay for the light bake while the match loads, not on the first tick of the first night.
  world.lightAt({ x: 0, y: 0, level: 0 }, new Set());
  return world;
};

function paint(grid: Int32Array, w: number, h: number, r: { x: number; y: number; w: number; h: number }, value: number): void {
  for (let y = Math.max(0, r.y); y < Math.min(h, r.y + r.h); y++) grid.fill(value, y * w + Math.max(0, r.x), y * w + Math.min(w, r.x + r.w));
}
