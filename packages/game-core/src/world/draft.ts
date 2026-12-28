/** Mutable town under construction: lists of things plus a tile occupancy grid that keeps every open tile reachable. */
import { TERRAINS, type Interactable, type InteractKind, type Prop, type PropKind, type Rect, type Rng, type Terrain, type TownMap, type Vec2 } from '@deadwood/shared';
import type { Rot } from './blueprint.js';
import { PROP_SPECS, PROP_VERBS } from './prop-specs.js';

export const FREE = 0;
/** Walkable for good: streets, door fronts, trial ring. */
export const KEEP = 1;
export const BLOCKED = 2;
export const BUILDING = 3;
/** Beyond the natural barrier: scenery only. */
export const OUTSIDE = 4;

export interface PutOptions {
  /** Skip the connectivity rule (barriers and fences are designed as a whole). */
  force?: boolean;
  mute?: boolean;
  verb?: InteractKind;
  ms?: number;
  variant?: number;
  /** Shift inside the reserved tiles so that rows of things do not look stamped. */
  jitter?: boolean;
}

export class Draft {
  readonly occupancy: Uint8Array;
  private nextProp = 0;
  private nextInteract = 0;

  constructor(readonly map: TownMap, readonly rng: Rng) {
    this.occupancy = new Uint8Array(map.width * map.height);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.map.width && y < this.map.height;
  }
  at(x: number, y: number): number {
    return this.inside(x, y) ? (this.occupancy[y * this.map.width + x] as number) : BLOCKED;
  }
  mark(r: Rect, value: number, onlyFree = false): void {
    for (let y = Math.max(0, r.y); y < Math.min(this.map.height, r.y + r.h); y++) {
      for (let x = Math.max(0, r.x); x < Math.min(this.map.width, r.x + r.w); x++) {
        if (!onlyFree || this.at(x, y) === FREE) this.occupancy[y * this.map.width + x] = value;
      }
    }
  }
  paint(r: Rect, terrain: Terrain, chance = 1): void {
    const code = TERRAINS.indexOf(terrain);
    for (let y = Math.max(0, r.y); y < Math.min(this.map.height, r.y + r.h); y++) {
      for (let x = Math.max(0, r.x); x < Math.min(this.map.width, r.x + r.w); x++) {
        if (chance >= 1 || this.rng.chance(chance)) this.map.terrain[y * this.map.width + x] = code;
      }
    }
  }
  terrainAt(x: number, y: number): Terrain {
    return TERRAINS[this.map.terrain[y * this.map.width + x] as number] as Terrain;
  }

  /**
   * Local test that blocking a rectangle cannot split the open ground: walking around its border, the passable tiles
   * must form a single run. Any route that used the rectangle can then go around it, so the town stays connected no
   * matter how many props are added, without ever flooding the whole map.
   */
  canBlock(r: Rect): boolean {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (this.at(x, y) !== FREE) return false;
    const ring: boolean[] = [];
    const corner: boolean[] = [];
    const push = (x: number, y: number, c: boolean) => {
      const o = this.at(x, y);
      ring.push(o === FREE || o === KEEP);
      corner.push(c);
    };
    push(r.x - 1, r.y - 1, true);
    for (let x = r.x; x < r.x + r.w; x++) push(x, r.y - 1, false);
    push(r.x + r.w, r.y - 1, true);
    for (let y = r.y; y < r.y + r.h; y++) push(r.x + r.w, y, false);
    push(r.x + r.w, r.y + r.h, true);
    for (let x = r.x + r.w - 1; x >= r.x; x--) push(x, r.y + r.h, false);
    push(r.x - 1, r.y + r.h, true);
    for (let y = r.y + r.h - 1; y >= r.y; y--) push(r.x - 1, y, false);
    const start = ring.indexOf(false);
    if (start < 0) return true;
    let runs = 0;
    let useful = false;
    for (let k = 1; k <= ring.length; k++) {
      const i = (start + k) % ring.length;
      if (ring[i]) {
        // A lone diagonal tile was never connected through this rectangle.
        if (!corner[i]) useful = true;
      } else {
        if (useful) runs++;
        useful = false;
      }
    }
    return runs === 1;
  }

  /** Places a prop whose reserved tiles start at (tx, ty). Null when it does not fit. */
  put(kind: PropKind, tx: number, ty: number, rot: Rot = 0, opts: PutOptions = {}): Prop | null {
    const spec = PROP_SPECS[kind];
    const turned = rot % 2 === 1;
    const rect: Rect = { x: tx, y: ty, w: turned ? spec.td : spec.tw, h: turned ? spec.tw : spec.td };
    if (spec.solid) {
      if (!opts.force && !this.canBlock(rect)) return null;
      this.mark(rect, BLOCKED);
    } else if (this.at(tx, ty) >= BLOCKED && !opts.force) {
      return null;
    }
    const solid = spec.solid ? (turned ? { hx: spec.solid.hy, hy: spec.solid.hx } : { ...spec.solid }) : null;
    const pos = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
    if (opts.jitter) {
      pos.x += this.rng.range(-1, 1) * Math.max(0, rect.w / 2 - (solid?.hx ?? 0.2) - 0.05);
      pos.y += this.rng.range(-1, 1) * Math.max(0, rect.h / 2 - (solid?.hy ?? 0.2) - 0.05);
    }
    return this.exact(kind, pos.x, pos.y, rot, opts);
  }

  exact(kind: PropKind, x: number, y: number, rot: Rot, opts: PutOptions = {}): Prop {
    const spec = PROP_SPECS[kind];
    const solid = spec.solid ? (rot % 2 === 1 ? { hx: spec.solid.hy, hy: spec.solid.hx } : { ...spec.solid }) : null;
    const prop: Prop = {
      id: `out_${this.nextProp++}`, kind, x: round(x), y: round(y), level: 0, rot, variant: opts.variant ?? this.rng.int(0, 7), solid, opaque: spec.opaque, buildingId: null,
    };
    this.map.props.push(prop);
    const verb = opts.verb ?? PROP_VERBS[kind]?.kind;
    if (verb && !opts.mute) {
      const radius = 1.5 + (Math.max(spec.tw, spec.td) - 1) * 0.35;
      this.interact(verb, prop, radius, opts.ms ?? PROP_VERBS[kind]?.ms ?? 2000, prop.id, null);
    }
    return prop;
  }

  interact(kind: InteractKind, at: Vec2, radius: number, durationMs: number, refId: string | null, buildingId: string | null): void {
    const item: Interactable = { id: `use_${this.nextInteract++}`, kind, x: round(at.x), y: round(at.y), level: 0, radius, buildingId, refId, durationMs };
    this.map.interactables.push(item);
  }

  light(x: number, y: number, z: number, radius: number, color: number, flicker: number, buildingId: string | null): void {
    this.map.lights.push({ id: `light_out_${this.map.lights.length}`, x: round(x), y: round(y), level: 0, z, radius, color, flicker, buildingId });
  }

  /** Random position where a w x h rectangle of free ground exists, preferring high scores. */
  findSpot(w: number, h: number, within: Rect, score: (x: number, y: number) => number = () => 0): Vec2 | null {
    let best: Vec2 | null = null;
    let bestScore = -Infinity;
    for (let y = within.y; y <= within.y + within.h - h; y++) {
      for (let x = within.x; x <= within.x + within.w - w; x++) {
        if (this.at(x, y) !== FREE || !this.canBlock({ x, y, w, h })) continue;
        const s = score(x + w / 2, y + h / 2) + this.rng.next();
        if (s > bestScore) {
          bestScore = s;
          best = { x, y };
        }
      }
    }
    return best;
  }
}

/** Positions are kept to 1/1000 tile: enough for art, and immune to float formatting differences. */
export const round = (v: number): number => Math.round(v * 1000) / 1000;
