import type { CrisisState, TrapView } from '@deadwood/protocol';
import { STOREY, worldToScreen, type Building, type TownMap } from '@deadwood/shared';
import type { LightBuffers } from '../gfx/lightmap';
import { Sprite } from '../gfx/sprite';
import type { ViewTransform } from '../gfx/view';
import type { Particles } from './particles';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const pick = <T>(...items: readonly T[]): T => items[Math.floor(Math.random() * items.length)] as T;

const pickAt = <T>(items: readonly T[], i: number): T => items[((i % items.length) + items.length) % items.length] as T;

interface Place {
  buildingId: string | null;
  level: number;
}

/** What sabotage looks like: houses on fire, water running towards a live wire, street lamps out, snares in the sand. */
export class Troubles {
  crisis: CrisisState | null = null;
  private traps: readonly TrapView[] = [];
  private readonly trapSprites: Sprite[] = [];
  private readonly puddle: Sprite[] = [];
  private readonly houses: ReadonlyMap<string, Building>;
  private debt = 0;
  private arc = 0;
  /** Things lying on the ground, under everybody's feet. */
  readonly floor: Sprite[] = [];
  /** Tongues of fire among people and furniture, sorted by depth with them... */
  readonly blaze: Sprite[] = [];
  /** ...and those on the roofs, over everything. */
  readonly rooftops: Sprite[] = [];
  private readonly flames: Sprite[] = [];

  constructor(map: TownMap, private readonly fx: Particles) {
    this.houses = new Map(map.buildings.map((b) => [b.id, b]));
  }

  setTraps(traps: readonly TrapView[]): void {
    this.traps = traps;
  }

  /** Whether a street lamp still burns. */
  readonly lampLit = (x: number, y: number): boolean => {
    const c = this.crisis;
    return c?.kind !== 'lights' || c.sites.some((s) => s.done >= s.need && Math.hypot(s.item.x - x, s.item.y - y) < 0.6);
  };

  /** 0..1, how much of the fire is left: every bucket shows. */
  private get heat(): number {
    const sites = this.crisis?.sites ?? [];
    const need = sites.reduce((n, s) => n + s.need, 0);
    return need > 0 ? 0.35 + 0.65 * (1 - sites.reduce((n, s) => n + s.done, 0) / need) : 1;
  }

  update(dtMs: number, time: number, now: number, view: ViewTransform, place: Place, wind: number): void {
    const dt = dtMs / 1000;
    this.floor.length = this.blaze.length = this.rooftops.length = 0;
    const c = this.crisis;
    if (c?.kind === 'fire') for (const id of c.buildings) this.burn(id, dt, time, view, place, wind);
    if (c?.kind === 'leak') this.leak(c, dt, time, now, place);
    this.traps.forEach((t, i) => {
      if (t.level !== place.level) return;
      const s = (this.trapSprites[i] ??= new Sprite(this.fx.region('trapOpen')));
      s.region = this.fx.region(t.sprung ? 'trapShut' : 'trapOpen');
      const p = worldToScreen(t.x, t.y, t.level * STOREY);
      s.x = p.sx;
      s.y = p.sy;
      s.depth = t.x + t.y;
      s.scaleX = s.scaleY = 0.9;
      s.alpha = t.sprung ? 1 : 0.72 + 0.16 * Math.sin(time * 3);
      s.tint = 0xffffff;
      this.floor.push(s);
    });
  }

  /** Fixed places along a house, each with its own rhythm: buckets put them out one by one. */
  private tongues(b: Building, inside: boolean, level: number, time: number, heat: number, wind: number): void {
    const { x, y, w, h } = b.rect;
    const add = (list: Sprite[], tx: number, ty: number, z: number, size: number, k: number) => {
      const luck = (Math.sin(k * 127.1 + x * 311.7 + y * 74.7) * 43758.5) % 1;
      const seed = luck < 0 ? luck + 1 : luck;
      if (seed > heat) return;
      const i = this.blaze.length + this.rooftops.length;
      const s = (this.flames[i] ??= new Sprite(this.fx.region('flame0')));
      const beat = time * (6 + seed * 3) + seed * 40;
      s.region = this.fx.region(pickAt(['flame0', 'flame1', 'flame2'] as const, Math.floor(beat / 1.4)));
      const p = worldToScreen(tx, ty, z);
      s.x = p.sx;
      s.y = p.sy;
      s.depth = tx + ty + 0.05;
      s.scaleX = size * (0.8 + 0.35 * seed) * (1 + 0.07 * Math.sin(beat * 1.7));
      s.scaleY = size * (0.85 + 0.4 * seed) * (1 + 0.16 * Math.sin(beat));
      s.skew = 10 * Math.sin(beat * 0.6) + 22 * wind;
      s.flip = seed > 0.5;
      list.push(s);
    };
    let k = 0;
    // The two walls in sight: those facing the camera, or, indoors, those behind the furniture.
    for (let a = 0.8; a < w; a += 1.7) add(this.blaze, x + a, inside ? y + 0.5 : y + h + 0.12, inside ? level * STOREY : 0, inside ? 1.3 : 1.5, k++);
    for (let a = 0.8; a < h; a += 1.7) add(this.blaze, inside ? x + 0.5 : x + w + 0.12, y + a, inside ? level * STOREY : 0, inside ? 1.3 : 1.5, k++);
    if (inside) return;
    const top = b.storeys * STOREY;
    for (let a = 1; a < w; a += 2.1) add(this.rooftops, x + a, y + h, top, 1.9, k++);
    for (let a = 1; a < h; a += 2.1) add(this.rooftops, x + w, y + a, top, 1.9, k++);
    for (let a = 1.5; a < w - 1; a += 2.6) for (let c = 1.5; c < h - 1; c += 2.6) add(this.rooftops, x + a, y + c, top + 0.9, 2.1, k++);
    this.rooftops.sort((p, q) => p.y - q.y);
  }

  private burn(id: string, dt: number, time: number, view: ViewTransform, place: Place, wind: number): void {
    const b = this.houses.get(id);
    if (!b) return;
    const inside = place.buildingId === id;
    // From another room there is nothing to see but walls.
    if (place.buildingId !== null && !inside) return;
    const { x, y, w, h } = b.rect;
    const centre = worldToScreen(x + w / 2, y + h / 2, STOREY);
    if (centre.sx < view.left - 700 || centre.sx > view.right + 700 || centre.sy < view.top - 500 || centre.sy > view.bottom + 600) return;
    const heat = this.heat;
    this.tongues(b, inside, place.level, time, heat, wind);
    this.debt = Math.min(24, this.debt + dt * 74 * heat);
    const top = b.storeys * STOREY;
    while (this.debt >= 1) {
      this.debt--;
      // Two facades face the camera; indoors, the two walls behind the furniture.
      const south = Math.random() < w / (w + h);
      const along = Math.random();
      const fx = south ? x + w * along : inside ? x : x + w;
      const fy = south ? (inside ? y : y + h) : y + h * along;
      const roof = !inside && Math.random() < 0.55;
      const at = roof
        ? worldToScreen(x + w * Math.random(), y + h * Math.random(), top + rand(0.1, 0.9))
        : worldToScreen(fx, fy, inside ? place.level * STOREY + rand(0, 0.5) : rand(0, top * 0.95));
      const big = rand(30, 74) * (0.6 + 0.4 * heat);
      this.fx.spawn({
        frame: pick('puff0', 'puff1', 'puff2'), layer: 'glow', x: at.sx, y: at.sy, vx: 26 * wind + rand(-12, 12), vy: rand(-150, -70), life: rand(0.4, 0.85), size: big, grow: 0.25,
        alpha: 0.85, tint: pick(0xff6a1e, 0xff8a2a, 0xffb03c), spin: rand(-1.5, 1.5), fadeIn: 0.12, additive: true,
      });
      if (Math.random() < 0.5) {
        this.fx.spawn({
          frame: 'core', layer: 'glow', x: at.sx, y: at.sy + 6, vy: rand(-90, -40), life: rand(0.25, 0.5), size: big * 0.55, grow: 0.2, alpha: 0.8, tint: 0xffe08a, fadeIn: 0.1, additive: true,
        });
      }
      if (Math.random() < 0.3) {
        this.fx.spawn({
          frame: 'spark', layer: 'glow', x: at.sx, y: at.sy, vx: rand(-30, 40) + 60 * wind, vy: rand(-240, -120), life: rand(0.8, 1.9), size: rand(4, 8), grow: 0.4, alpha: 1, tint: 0xffc06a, sway: 10,
        });
      }
      if (!inside && Math.random() < 0.42) {
        this.fx.spawn({
          frame: pick('puff0', 'puff1', 'puff2'), layer: 'air', x: at.sx, y: at.sy - 70, vx: 24 + 90 * wind, vy: rand(-90, -50), drag: 0.15, life: rand(1.8, 3.4), size: rand(50, 90), grow: 3.2,
          alpha: 0.42, tint: pick(0x2b2422, 0x3a312c, 0x4a3d34), spin: rand(-0.4, 0.4), fadeIn: 0.2,
        });
      }
    }
  }

  private leak(c: CrisisState, dt: number, time: number, now: number, place: Place): void {
    const valve = c.sites.find((s) => s.item.kind === 'valve');
    const wire = c.sites.find((s) => s.item.kind === 'wire');
    if (!valve || !wire || place.buildingId !== null) return;
    const a = worldToScreen(valve.item.x, valve.item.y);
    const b = worldToScreen(wire.item.x, wire.item.y);
    // The water creeps towards the wire and gets there exactly when time is up.
    const k = Math.max(0, Math.min(1, (now - c.startedAt) / Math.max(1, c.endsAt - c.startedAt)));
    const far = Math.hypot(b.sx - a.sx, b.sy - a.sy);
    const n = Math.min(40, Math.ceil((far * k) / 60) + 1);
    for (let i = 0; i < n; i++) {
      const s = (this.puddle[i] ??= new Sprite(this.fx.region('dot')));
      const t = far > 0 ? Math.min(k, (i * 60) / far) : 0;
      const wobble = Math.sin(i * 2.4) * 16;
      s.x = a.sx + (b.sx - a.sx) * t + wobble;
      s.y = a.sy + (b.sy - a.sy) * t + wobble * 0.4 + 6;
      s.scaleX = (i === 0 ? 2.6 : 1.5) + 0.05 * Math.sin(time * 2 + i);
      s.scaleY = s.scaleX * 0.5;
      s.tint = 0x3f7fb0;
      s.alpha = 0.6;
      this.floor.push(s);
    }
    if (valve.done < valve.need) {
      const force = valve.held > 0 ? 0.35 : 1;
      this.debt = Math.min(10, this.debt + dt * 60 * force);
      while (this.debt >= 1) {
        this.debt--;
        this.fx.spawn({
          frame: 'core', layer: 'world', depth: valve.item.x + valve.item.y + 0.2, x: a.sx + rand(-4, 4), y: a.sy - 52, vx: rand(-90, 90) * force, vy: rand(-230, -90) * force, gravity: 620,
          floor: a.sy + rand(-10, 22), life: rand(0.5, 0.9), size: rand(6, 12), alpha: 0.85, tint: 0x9fd2f0, fadeIn: 0,
        });
      }
    }
    this.arc -= dt;
    if (wire.done < wire.need && this.arc <= 0) {
      this.arc = (wire.held > 0 ? 1.6 : 1) * rand(0.12, 0.7);
      this.fx.spawn({ frame: 'flash', layer: 'glow', x: b.sx, y: b.sy - 14, life: 0.12, size: 74, grow: 1.4, alpha: 1, tint: 0xa9e4ff, rotation: rand(0, 6), fadeIn: 0 });
      for (let i = 0; i < 9; i++) {
        this.fx.spawn({
          frame: 'spark', layer: 'glow', x: b.sx, y: b.sy - 14, vx: rand(-150, 150), vy: rand(-220, -30), gravity: 520, floor: b.sy + rand(-4, 10), life: rand(0.3, 0.8), size: rand(4, 8),
          alpha: 1, tint: 0xcdf0ff, fadeIn: 0,
        });
      }
    }
  }

  light(lights: LightBuffers, time: number, place: Place): void {
    const c = this.crisis;
    if (c?.kind === 'fire') {
      const k = this.heat * (0.85 + 0.1 * Math.sin(time * 9.1) + 0.05 * Math.sin(time * 23));
      for (const id of c.buildings) {
        const b = this.houses.get(id);
        if (!b || (place.buildingId !== null && place.buildingId !== id)) continue;
        const p = worldToScreen(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2, STOREY * 0.4);
        const reach = (b.rect.w + b.rect.h) * 70 + 260;
        lights.addBlob(p.sx, p.sy, reach, reach * 0.62, 0.95 * k, 0.42 * k, 0.12 * k);
      }
    } else if (c?.kind === 'leak' && place.buildingId === null) {
      const wire = c.sites.find((s) => s.item.kind === 'wire');
      if (!wire || wire.done >= wire.need) return;
      const p = worldToScreen(wire.item.x, wire.item.y);
      const k = Math.sin(time * 31) > 0.2 ? 0.7 : 0.25;
      lights.addBlob(p.sx, p.sy - 10, 170, 110, 0.35 * k, 0.6 * k, 0.9 * k);
    }
    if (c?.kind !== 'lights' || place.buildingId !== null) return;
    // A dying ember, to find the lamp by.
    for (const s of c.sites) {
      if (s.done >= s.need) continue;
      const p = worldToScreen(s.item.x, s.item.y, 1.9);
      const k = 0.35 + 0.2 * Math.sin(time * 3 + s.item.x);
      lights.addBlob(p.sx, p.sy, 90, 70, 0.7 * k, 0.4 * k, 0.12 * k);
    }
  }
}
