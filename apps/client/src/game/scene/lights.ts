import { STOREY, worldToScreen, type Building, type Level, type LightSource, type TownMap } from '@deadwood/shared';
import type { World } from '@deadwood/game-core';
import type { LightBuffers, LightMesh } from '../gfx/lightmap';
import { Sprite, type Region } from '../gfx/sprite';
import type { ViewTransform } from '../gfx/view';
import type { Cutout } from '../gfx/world-batch';
import { Effect } from '../gfx/world-pipeline';
import { Geometry, type SightField } from '../sim/sight-field';
import { compare, footprint, hides, paintOrder, silhouette, type Footprint } from '../sim/volumes';
import type { Mood } from './mood';

interface Lamp {
  /** Street lamps: smoothed on/off of their own. */
  power: number;
  def: LightSource;
  r: number;
  g: number;
  b: number;
  sx: number;
  sy: number;
  indoors: string | null;
  /** Shape between walls; recomputed when a door nearby moves. */
  mesh: LightMesh;
  dirty: boolean;
  phase: number;
  halo: Sprite;
  /** Buildings between the lamp and the camera. */
  behind: string[];
}
/** Light that one facade throws on the ground through its windows and open doors. */
interface Pool {
  buildingId: string;
  /** Outward direction. */
  dx: number;
  dy: number;
  openings: { x: number; y: number; level: Level; half: number; door: string | null }[];
  mesh: LightMesh;
  dirty: boolean;
  /** Projected bounds. */
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface Volume {
  building: Building;
  mesh: LightMesh;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** One step of the back-to-front painting of the light buffer. */
type Step = { volume: Volume } | { lamp: Lamp } | { pool: Pool };

export interface LightScene {
  time: number;
  dtMs: number;
  view: ViewTransform;
  mood: Mood;
  place: { buildingId: string | null; level: Level };
  dark: ReadonlySet<string>;
  /** Colour of what no lamp reaches. */
  ambient: readonly [number, number, number];
  cut: Cutout;
  /** Opacity of a building's outside. */
  shell: (buildingId: string) => number;
  /** Whether the street lamp standing there still burns. */
  lit: (x: number, y: number) => boolean;
  x: number;
  y: number;
  /** Light carried by the viewer; painted at the viewer's depth. */
  viewer: () => void;
}

/** Offset of the sun patch per unit of height, matching the direction of the baked key light. */
const SUN_X = 0.44;
const SUN_Y = -0.62;
const POOL_REACH = 3.6;
const SEEN = [1, 0, 0] as const;

const offscreen = (v: ViewTransform, b: { left: number; right: number; top: number; bottom: number }): boolean =>
  b.right < v.left || b.left > v.right || b.bottom < v.top || b.top > v.bottom;

/**
 * Every lamp of the town. The light buffer is painted like the scene itself, back to front: a building covers the light
 * behind it with its own unlit silhouette before the lamps in front of it are added.
 */
export class Lamps {
  private readonly steps: Step[] = [];
  private readonly places: Footprint[] = [];
  private readonly volumes: Volume[] = [];
  private readonly scratch = new Geometry();
  private readonly sun = new Map<string, LightMesh>();
  /** Smoothed on/off per building, so that a blackout dies with a few sputters. */
  private readonly power = new Map<string, number>();
  private readonly openDoors = new Set<string>();
  readonly halos: Sprite[] = [];

  constructor(private readonly map: TownMap, world: World, private readonly field: SightField, private readonly buffers: LightBuffers, halo: Region) {
    const steps: Step[] = [];
    const places: Footprint[] = [];
    for (const building of map.buildings) {
      this.power.set(building.id, 1);
      const mesh = buffers.createMesh();
      this.scratch.clear();
      silhouette(building, this.scratch);
      buffers.updateMesh(mesh, this.scratch, false);
      const volume = { building, mesh, ...this.scratch.bounds() };
      this.volumes.push(volume);
      steps.push({ volume });
      places.push(footprint(building));
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
        const pool = this.pool(building, dx, dy);
        if (pool.openings.length === 0) {
          buffers.deleteMesh(pool.mesh);
          continue;
        }
        const f = footprint(building);
        steps.push({ pool });
        places.push(dy !== 0
          ? { x0: f.x0 + 0.3, x1: f.x1 - 0.3, y0: dy > 0 ? f.y1 : f.y0 - 0.4, y1: dy > 0 ? f.y1 + 0.4 : f.y0 }
          : { y0: f.y0 + 0.3, y1: f.y1 - 0.3, x0: dx > 0 ? f.x1 : f.x0 - 0.4, x1: dx > 0 ? f.x1 + 0.4 : f.x0 });
      }
    }
    map.lights.forEach((def, i) => {
      const p = worldToScreen(def.x, def.y, def.z + def.level * STOREY);
      const at = { x: def.x, y: def.y, level: def.level };
      const sprite = new Sprite(halo);
      sprite.x = p.sx;
      sprite.y = p.sy;
      sprite.tint = def.color;
      sprite.effect = Effect.additive;
      steps.push({
        lamp: {
          def, r: ((def.color >> 16) & 255) / 255, g: ((def.color >> 8) & 255) / 255, b: (def.color & 255) / 255, sx: p.sx, sy: p.sy,
          indoors: world.isIndoors(at) ? (def.buildingId ?? world.buildingAt(at)) : null, mesh: buffers.createMesh(), dirty: true, phase: (i * 0.618) % 1, halo: sprite, power: 1,
          behind: map.buildings.filter((b) => hides(b, def.x, def.y, def.z + def.level * STOREY)).map((b) => b.id),
        },
      });
      places.push({ x0: def.x, y0: def.y, x1: def.x, y1: def.y });
    });
    for (const i of paintOrder(places)) {
      this.steps.push(steps[i]!);
      this.places.push(places[i]!);
    }
  }

  private pool(b: Building, dx: number, dy: number): Pool {
    const { x, y, w, h } = b.rect;
    const side = dy !== 0 ? 'N' : 'W';
    const line = dy > 0 ? y + h : dy < 0 ? y : dx > 0 ? x + w : x;
    const mine = (e: { side: string; x: number; y: number; buildingId: string }) => e.buildingId === b.id && e.side === side && (dy !== 0 ? e.y : e.x) === line;
    const at = (e: { x: number; y: number }) => (dy !== 0 ? { x: e.x + 0.5, y: line } : { x: line, y: e.y + 0.5 });
    const openings = [
      ...this.map.windows.filter(mine).map((e) => ({ ...at(e), level: e.level, half: 0.32, door: null })),
      ...this.map.doors.filter((d) => mine(d) && d.level === 0).map((d) => ({ ...at(d), level: d.level, half: 0.42, door: d.style === 'batwing' ? null : d.id })),
    ];
    return { buildingId: b.id, dx, dy, openings, mesh: this.buffers.createMesh(), dirty: true, left: 0, right: 0, top: 0, bottom: 0 };
  }
  private shapePool(p: Pool): void {
    p.dirty = false;
    const g = this.scratch;
    g.clear();
    for (const o of p.openings) {
      if (o.door && !this.openDoors.has(o.door)) continue;
      // Light from upstairs lands further away, wider and fainter; the shader measures from a line behind the wall.
      const from = o.level === 0 ? 0 : 0.9;
      const free = this.field.free(0, o.x + p.dx * 0.02, o.y + p.dy * 0.02, p.dx, p.dy, POOL_REACH + from);
      const reach = Math.min(POOL_REACH, free - from);
      if (reach < 0.3) continue;
      const wide = o.half * 1.25 + 0.1 + reach * 0.43;
      const corner = (d: number, side: number) => {
        const u = from + d;
        g.point(o.x + p.dx * u - p.dy * side, o.y + p.dy * u + p.dx * side, 0, d + from * 1.3, side, o.half + from * 0.2);
      };
      corner(0, -wide); corner(reach, -wide); corner(reach, wide);
      corner(0, -wide); corner(reach, wide); corner(0, wide);
    }
    Object.assign(p, g.bounds());
    this.buffers.updateMesh(p.mesh, g, false);
  }

  doorMoved(id: string, open: boolean, x: number, y: number): void {
    if (open) this.openDoors.add(id);
    else this.openDoors.delete(id);
    for (const s of this.steps) {
      if ('lamp' in s && Math.hypot(s.lamp.def.x - x, s.lamp.def.y - y) < s.lamp.def.radius + 2) s.lamp.dirty = true;
      if ('pool' in s && s.pool.openings.some((o) => o.door === id)) s.pool.dirty = true;
    }
  }

  /** Must run between LightBuffers.beginLight and endLight. */
  draw(s: LightScene): void {
    this.halos.length = 0;
    const night = s.mood.grade.night;
    for (const [id, p] of this.power) {
      const want = s.dark.has(id) ? 0 : 1;
      if (p !== want) this.power.set(id, Math.abs(want - p) < 0.01 ? want : p + (want - p) * Math.min(1, s.dtMs / 420));
    }
    const at = this.slot(s.x, s.y);
    for (let i = 0; i < this.steps.length; i++) {
      if (i === at) s.viewer();
      const step = this.steps[i]!;
      if ('volume' in step) {
        if (!offscreen(s.view, step.volume)) this.buffers.drawCover(step.volume.mesh, s.ambient, s.shell(step.volume.building.id), s.cut, true);
      } else if ('lamp' in step) this.lamp(step.lamp, s, night);
      else if (night > 0.03) this.throwPool(step.pool, s, night);
    }
    if (at >= this.steps.length) s.viewer();
  }
  /** The viewer paints right after everything they stand in front of. */
  private slot(x: number, y: number): number {
    const me = { x0: x, y0: y, x1: x, y1: y };
    for (let i = this.places.length - 1; i >= 0; i--) if (compare(me, this.places[i]!) >= 0) {
      if ('volume' in this.steps[i]! && compare(me, this.places[i]!) === 1) return i + 1;
    }
    return 0;
  }

  private lamp(l: Lamp, s: LightScene, night: number): void {
    // From outside, rooms show only through their windows (see Pool), and from inside only the current floor is drawn.
    const here = l.indoors === s.place.buildingId && l.def.level === s.place.level;
    if (l.indoors !== null && !here) return;
    const owner = l.def.buildingId;
    if (owner === null) l.power += ((s.lit(l.def.x, l.def.y) ? 1 : 0) - l.power) * Math.min(1, s.dtMs / 420);
    const power = owner !== null ? (this.power.get(owner) ?? 1) : l.power;
    let strength = l.indoors === null ? night : 0.26 + night * 0.74;
    if (strength < 0.03 || power < 0.02) return;
    const reach = l.def.radius * 90;
    const v = s.view;
    if (l.sx + reach < v.left || l.sx - reach > v.right || l.sy + reach < v.top || l.sy - reach > v.bottom) return;
    const t = s.time * 7 + l.phase * 60;
    const sputter = power > 0.05 && power < 0.95 ? (Math.sin(t * 6) > 0 ? 1 : 0.25) : 1;
    const flame = 1 - l.def.flicker * (0.5 + 0.28 * Math.sin(t) + 0.22 * Math.sin(t * 2.31 + 1.3));
    strength *= power * flame * sputter;
    if (l.dirty) {
      l.dirty = false;
      this.field.visible(l.def.level, l.def.x, l.def.y, l.def.z + l.def.level * STOREY, l.def.radius, l.indoors === null, this.scratch, false);
      this.buffers.updateMesh(l.mesh, this.scratch, false);
    }
    const k = strength * 0.66;
    this.buffers.drawLight(l.mesh, l.r * k, l.g * k, l.b * k, l.def.radius, 0.45);
    const h = l.halo;
    h.scaleX = h.scaleY = 1.1 + 0.15 * flame;
    h.alpha = Math.min(0.36, 0.3 * strength);
    for (const id of l.behind) h.alpha *= 1 - s.shell(id);
    this.halos.push(h);
  }

  private throwPool(p: Pool, s: LightScene, night: number): void {
    const power = this.power.get(p.buildingId) ?? 1;
    if (power < 0.02) return;
    if (p.dirty) this.shapePool(p);
    if (offscreen(s.view, p)) return;
    const k = 0.72 * night * power * (0.95 + 0.05 * Math.sin(s.time * 5 + p.left));
    this.buffers.drawPool(p.mesh, k, k * 0.62, k * 0.27);
  }

  /** What stands in front of nothing is always "seen": building fronts are never painted with sight shadows. */
  drawSeen(view: ViewTransform, shell: (id: string) => number, cut: Cutout): void {
    for (const v of this.volumes) if (!offscreen(view, v)) this.buffers.drawCover(v.mesh, SEEN, shell(v.building.id), cut, false);
  }

  /** Daylight falling through the windows of the room, slanted like the shadows outside. */
  drawSun(buildingId: string, level: Level, mood: Mood): void {
    const g = mood.grade;
    const k = Math.max(0, 1 - g.night * 1.3) * (1 - mood.rain * 0.8) * (1 - mood.storm * 0.7);
    if (k < 0.05) return;
    const key = `${buildingId}:${level}`;
    let mesh = this.sun.get(key);
    if (!mesh) {
      mesh = this.buffers.createMesh();
      this.sun.set(key, mesh);
      const out = this.scratch;
      out.clear();
      const z = level * STOREY;
      const b = this.map.buildings.find((x) => x.id === buildingId);
      for (const w of this.map.windows) {
        if (w.buildingId !== buildingId || w.level !== level || !b) continue;
        // The sun stands to the west-south-west: only the windows of those two facades let it in.
        const west = w.side === 'W' && w.x === b.rect.x;
        const south = w.side === 'N' && w.y === b.rect.y + b.rect.h;
        if (!west && !south) continue;
        const [x0, y0, x1, y1] = west ? [w.x, w.y + 0.18, w.x, w.y + 0.82] : [w.x + 0.18, w.y, w.x + 0.82, w.y];
        const point = (x: number, y: number, h: number) => {
          const p = worldToScreen(Math.max(b.rect.x, x + SUN_X * h * 1.3), Math.min(b.rect.y + b.rect.h, y + SUN_Y * h * 1.3), z);
          out.flat(p.sx, p.sy);
        };
        point(x0, y0, 0.8); point(x1, y1, 0.8); point(x1, y1, 2.0);
        point(x0, y0, 0.8); point(x1, y1, 2.0); point(x0, y0, 2.0);
      }
      this.buffers.updateMesh(mesh, out, false);
    }
    this.buffers.drawLight(mesh, 0.42 * k, 0.33 * k, 0.19 * k, 1, 0);
  }

  destroy(): void {
    for (const s of this.steps) this.buffers.deleteMesh('lamp' in s ? s.lamp.mesh : 'pool' in s ? s.pool.mesh : s.volume.mesh);
    for (const m of this.sun.values()) this.buffers.deleteMesh(m);
  }
}
