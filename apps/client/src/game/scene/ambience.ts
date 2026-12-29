import { Rng, STOREY, TERRAINS, worldToScreen, type TownMap, type WorldPos } from '@deadwood/shared';
import type { World } from '@deadwood/game-core';
import { Sprite } from '../gfx/sprite';
import type { ViewTransform } from '../gfx/view';
import { Effect } from '../gfx/world-pipeline';
import type { Mood } from './mood';
import type { Particles } from './particles';

/** Something in the town that breathes: a chimney, the forge, the locomotive. */
interface Emitter {
  kind: 'chimney' | 'forge' | 'steam' | 'candle';
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  depth: number;
  indoors: string | null;
  level: 0 | 1;
  next: number;
}
interface Bird {
  sprite: Sprite;
  shadow: Sprite;
  phase: number;
}
interface Weed {
  sprite: Sprite;
  shadow: Sprite;
  x: number;
  y: number;
  hop: number;
  speed: number;
  life: number;
}
interface Firefly {
  sprite: Sprite;
  x: number;
  y: number;
  phase: number;
}

const CLOSED = (): boolean => false;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/**
 * Small life that nobody asked the server about: it is cosmetic, so it uses Math.random and differs between players.
 */
export class Ambience {
  private readonly emitters: Emitter[] = [];
  private readonly birds: Bird[] = [];
  private flockX = 0;
  private flockY = 0;
  private flockVx = 0;
  private flockVy = 0;
  private flockLife = 0;
  private flockIn = 4;
  private readonly weeds: Weed[] = [];
  private weedIn = 3;
  private readonly flies: Firefly[] = [];
  private rainDebt = 0;
  private dustDebt = 0;
  private snowDebt = 0;
  private readonly meadow: { x: number; y: number }[] = [];
  readonly shadows: Sprite[] = [];
  readonly standing: Sprite[] = [];
  readonly sky: Sprite[] = [];
  /** Emissive points for the light buffer: fireflies and forge glow. */
  readonly glowing: Firefly[] = [];

  constructor(private readonly map: TownMap, private readonly world: World, private readonly fx: Particles) {
    const rng = new Rng(`${map.seed}/ambience`);
    const height = new Map(map.buildings.map((b) => [b.id, b.storeys]));
    for (const p of map.props) {
      const add = (kind: Emitter['kind'], x: number, y: number, z: number, indoors: string | null) => {
        const s = worldToScreen(x, y, z);
        this.emitters.push({ kind, x, y, z, sx: s.sx, sy: s.sy, depth: x + y, indoors, level: p.level, next: rng.range(0, 1.5) });
      };
      if ((p.kind === 'stove' || p.kind === 'fireplace' || p.kind === 'forge') && p.buildingId) {
        add('chimney', p.x, p.y, (height.get(p.buildingId) ?? 1) * STOREY + 1.5, null);
      }
      if (p.kind === 'forge') add('forge', p.x, p.y, 0.9, p.buildingId);
      if (p.kind === 'locomotive') {
        const along = p.rot % 2 === 0 ? { x: 0, y: 1 } : { x: 1, y: 0 };
        const sign = p.rot === 0 || p.rot === 3 ? 1 : -1;
        add('steam', p.x + along.x * sign * 1.6, p.y + along.y * sign * 1.6, 2.7, null);
      }
      if (p.kind === 'candelabra') add('candle', p.x, p.y, 1.3, p.buildingId);
    }
    const grass = TERRAINS.indexOf('grass');
    for (let y = 1; y < map.height - 1; y++) {
      for (let x = 1; x < map.width - 1; x++) {
        if (map.terrain[y * map.width + x] === grass && map.floors[0][y * map.width + x] === 0) this.meadow.push({ x, y });
      }
    }
    for (let i = 0; i < 7; i++) {
      const sprite = new Sprite(fx.region('bird0'));
      sprite.tint = 0x2a2328;
      sprite.scaleX = sprite.scaleY = 0.8;
      const shadow = new Sprite(fx.region('shadow'));
      shadow.tint = 0x1c1018;
      shadow.scaleX = shadow.scaleY = 0.28;
      this.birds.push({ sprite, shadow, phase: rng.range(0, 6.28) });
    }
    for (let i = 0; i < 34; i++) {
      const sprite = new Sprite(fx.region('core'));
      sprite.tint = 0xdfff8a;
      sprite.effect = Effect.additive;
      this.flies.push({ sprite, x: 0, y: 0, phase: rng.range(0, 100) });
    }
  }

  update(dtMs: number, time: number, view: ViewTransform, mood: Mood, place: { buildingId: string | null; level: number }, density: number, trainBusy: boolean): void {
    const dt = dtMs / 1000;
    this.shadows.length = this.standing.length = this.sky.length = this.glowing.length = 0;
    const outside = place.buildingId === null;
    this.emit(dt, view, mood, place, density, trainBusy);
    if (outside) this.weather(dt, view, mood, density);
    this.fly(dt, time, view, mood, outside);
    this.roll(dt, view, mood, outside);
    this.glimmer(time, view, mood, outside, density);
  }

  private emit(dt: number, view: ViewTransform, mood: Mood, place: { buildingId: string | null; level: number }, density: number, trainBusy: boolean): void {
    const g = mood.grade;
    const smoke = g.night > 0.6 ? 0x8f93b4 : 0xd9cdbf;
    for (const e of this.emitters) {
      if (e.sx < view.left - 200 || e.sx > view.right + 200 || e.sy < view.top - 100 || e.sy > view.bottom + 260) continue;
      e.next -= dt;
      if (e.next > 0) continue;
      const inside = place.buildingId !== null;
      if (e.kind === 'chimney') {
        e.next = rand(0.28, 0.5) / density;
        if (inside) continue;
        this.fx.spawn({
          frame: pick('puff0', 'puff1', 'puff2'), layer: 'air', x: e.sx + rand(-3, 3), y: e.sy, vx: 10 + 46 * mood.wind, vy: rand(-34, -24), drag: 0.18,
          life: rand(3.4, 4.8), size: 24, grow: 4.4, alpha: 0.32, tint: smoke, spin: rand(-0.3, 0.3), fadeIn: 0.16,
        });
      } else if (e.kind === 'steam') {
        e.next = (trainBusy ? rand(0.05, 0.1) : rand(0.35, 0.8)) / density;
        if (inside) continue;
        this.fx.spawn({
          frame: pick('puff0', 'puff1', 'puff2'), layer: 'air', x: e.sx + rand(-5, 5), y: e.sy, vx: 8 + 40 * mood.wind, vy: trainBusy ? rand(-95, -65) : rand(-46, -30),
          drag: 0.4, life: rand(2.6, 4.2), size: trainBusy ? 44 : 28, grow: 4.2, alpha: trainBusy ? 0.55 : 0.34, tint: g.night > 0.6 ? 0xaab0d0 : 0xf4eee6, spin: rand(-0.4, 0.4),
        });
      } else if (e.indoors === place.buildingId && e.level === place.level) {
        const forge = e.kind === 'forge';
        e.next = forge ? rand(0.05, 0.16) : rand(0.6, 1.4);
        this.fx.spawn({
          frame: 'spark', layer: 'glow', x: e.sx + rand(-12, 12), y: e.sy + rand(-4, 4), vx: rand(-20, 20), vy: rand(-90, -30), gravity: forge ? 40 : -10,
          life: rand(0.5, 1.3), size: forge ? 7 : 4, alpha: 0.9, tint: forge ? 0xffa44a : 0xffd28a, grow: 0.4, sway: 5,
        });
      } else e.next = 0.5;
    }
  }

  private weather(dt: number, view: ViewTransform, mood: Mood, density: number): void {
    const w = view.right - view.left;
    const h = view.bottom - view.top;
    const scale = (w * h) / (1920 * 1080);
    this.rainDebt += mood.rain * 210 * scale * density * dt;
    while (this.rainDebt >= 1) {
      this.rainDebt--;
      const x = rand(view.left - 80, view.right + 80);
      const y = rand(view.top, view.bottom + 60);
      this.fx.spawn({
        frame: 'streak', layer: 'air', x: x - 60, y: y - 300, vx: 190, vy: 950, life: 0.32, size: 3.4, alpha: 0.42, tint: 0xc2d3ea, rotation: -0.2, fadeIn: 0,
      });
      if (Math.random() < 0.55) {
        this.fx.spawn({ frame: 'splash', layer: 'world', depth: -999, x, y, life: 0.34, size: 9, grow: 2.2, alpha: 0.5, tint: 0xc6d8ec, fadeIn: 0 });
      }
    }
    this.snowDebt += mood.snow * mood.snow * 420 * scale * density * dt;
    while (this.snowDebt >= 1) {
      this.snowDebt--;
      const close = Math.random() < 0.12;
      this.fx.spawn({
        frame: 'flake', layer: 'air', x: rand(view.left - 420, view.right), y: rand(view.top - 120, view.bottom), vx: rand(210, 420) * (0.4 + mood.snow * 0.7) * (close ? 1.5 : 1), vy: rand(90, 210),
        life: rand(0.9, 1.7), size: close ? rand(18, 30) : rand(6, 13), alpha: close ? 0.55 : 0.95, tint: 0xf4f8ff, sway: 16, fadeIn: 0.15,
      });
      if (Math.random() < 0.07) {
        this.fx.spawn({
          frame: pick('puff0', 'puff1', 'puff2'), layer: 'air', x: rand(view.left - 300, view.right), y: rand(view.top, view.bottom), vx: rand(220, 420), vy: rand(10, 50), life: rand(1.2, 2.2),
          size: rand(140, 280), grow: 1.6, alpha: 0.3 * mood.snow, tint: 0xe6effa, spin: rand(-0.2, 0.2), fadeIn: 0.3,
        });
      }
    }
    const gusts = Math.max(mood.storm * 170, mood.dust * 46, Math.max(0, mood.wind - 0.3) * 26, 5 * (1 - mood.rain)) * (1 - mood.snow);
    this.dustDebt += gusts * scale * density * dt;
    while (this.dustDebt >= 1) {
      this.dustDebt--;
      const strong = mood.storm > 0.3 || mood.dust > 0.3;
      const y = rand(view.top, view.bottom);
      const night = mood.grade.night > 0.6;
      if (strong && Math.random() < 0.7) {
        this.fx.spawn({
          frame: 'grain', layer: 'air', x: rand(view.left - 300, view.right), y, vx: rand(500, 900) * (0.5 + mood.wind * 0.5), vy: rand(60, 150), life: rand(0.5, 1),
          size: rand(20, 52), alpha: 0.45, tint: night ? 0x9a93ae : 0xf1cf98, rotation: 0.14, fadeIn: 0.2,
        });
      } else if (strong && Math.random() < 0.3) {
        this.fx.spawn({
          frame: pick('puff0', 'puff1', 'puff2'), layer: 'air', x: rand(view.left - 200, view.right), y, vx: rand(160, 340) * mood.wind, vy: rand(5, 40), life: rand(1.6, 3),
          size: rand(120, 260), grow: 1.7, alpha: 0.12 + 0.12 * mood.storm, tint: night ? 0x6d6a88 : 0xd9ab70, spin: rand(-0.3, 0.3), fadeIn: 0.3,
        });
      } else if (mood.wind > 0.55 && Math.random() < 0.4) {
        this.fx.spawn({
          frame: 'leaf', layer: 'air', x: rand(view.left - 200, view.right), y, vx: rand(90, 220) * mood.wind, vy: rand(10, 60), life: rand(1.5, 3.4), size: rand(5, 8),
          alpha: 0.85, tint: Math.random() < 0.5 ? 0x9a8a4a : 0xa86f3c, spin: rand(-5, 5), sway: 14,
        });
      } else {
        // Motes in the light.
        this.fx.spawn({
          frame: 'core', layer: night ? 'air' : 'glow', x: rand(view.left, view.right), y, vx: rand(4, 26) * (0.5 + mood.wind), vy: rand(-9, 5), life: rand(3, 7), size: rand(2, 4),
          alpha: night ? 0.14 : 0.3, tint: 0xffe6b8, sway: 12, fadeIn: 0.3,
        });
      }
    }
  }

  private fly(dt: number, time: number, view: ViewTransform, mood: Mood, outside: boolean): void {
    this.flockLife -= dt;
    if (this.flockLife <= 0) {
      this.flockIn -= dt;
      if (this.flockIn > 0 || mood.grade.night > 0.55 || mood.storm > 0.2 || mood.rain > 0.4 || mood.snow > 0.2) return;
      this.flockIn = rand(16, 40);
      const right = Math.random() < 0.5;
      this.flockX = right ? view.left - 160 : view.right + 160;
      this.flockY = rand(view.top - 60, view.bottom - 120);
      this.flockVx = (right ? 1 : -1) * rand(150, 210);
      this.flockVy = rand(-26, 40);
      this.flockLife = (view.right - view.left + 700) / Math.abs(this.flockVx);
    }
    this.flockX += this.flockVx * dt;
    this.flockY += this.flockVy * dt;
    if (!outside) return;
    const dir = Math.sign(this.flockVx);
    this.birds.forEach((b, i) => {
      const row = Math.ceil(i / 2);
      const wing = i % 2 === 0 ? 1 : -1;
      const beat = time * 8 + b.phase;
      const gliding = Math.sin(time * 0.7 + b.phase) > 0.55;
      b.sprite.region = this.fx.region(gliding ? 'bird1' : (['bird0', 'bird1', 'bird2', 'bird1'] as const)[Math.floor(beat) % 4]!);
      b.sprite.x = this.flockX - dir * row * 40 + Math.sin(time * 1.3 + b.phase) * 7;
      b.sprite.y = this.flockY + wing * row * 21 + Math.sin(time * 1.9 + b.phase) * 6;
      b.sprite.alpha = 0.9;
      b.shadow.x = b.sprite.x + 90;
      b.shadow.y = b.sprite.y + 330;
      b.shadow.alpha = mood.grade.sunAlpha * 0.9;
      this.sky.push(b.sprite);
      this.shadows.push(b.shadow);
    });
  }

  private roll(dt: number, view: ViewTransform, mood: Mood, outside: boolean): void {
    this.weedIn -= dt * (0.5 + mood.wind * 1.6);
    if (this.weedIn <= 0) {
      this.weedIn = rand(5, 13);
      if (this.weeds.length < 4 && outside) this.launch(view);
    }
    for (let i = this.weeds.length - 1; i >= 0; i--) {
      const w = this.weeds[i]!;
      const speed = w.speed * (0.7 + mood.wind);
      // The wind blows to the right of the screen, like every other thing that drifts here.
      const next: WorldPos = { x: w.x + speed * dt * 0.76, y: w.y - speed * dt * 0.64, level: 0 };
      w.life -= dt;
      const free = this.world.isFree(next, CLOSED);
      if (free) {
        w.x = next.x;
        w.y = next.y;
      } else w.life = Math.min(w.life, 0.7);
      w.hop += dt * (3.2 + mood.wind);
      const p = worldToScreen(w.x, w.y);
      const lift = free ? Math.abs(Math.sin(w.hop)) * 20 : 0;
      const alpha = Math.min(1, w.life / 0.7);
      w.sprite.x = w.shadow.x = p.sx;
      w.sprite.y = p.sy - 15 - lift;
      w.shadow.y = p.sy;
      w.sprite.depth = w.x + w.y;
      if (free) w.sprite.rotation += speed * dt * 1.5;
      w.sprite.alpha = alpha;
      w.shadow.alpha = alpha * (0.45 - lift * 0.01);
      if (w.life <= 0 || p.sx > view.right + 500) {
        this.weeds.splice(i, 1);
        continue;
      }
      this.standing.push(w.sprite);
      this.shadows.push(w.shadow);
    }
  }

  private launch(view: ViewTransform): void {
    for (let tries = 0; tries < 8; tries++) {
      const sx = view.left - 60 + Math.random() * 200;
      const sy = rand(view.top + 100, view.bottom + 200);
      const x = (sx / 64 + sy / 32) / 2;
      const y = (sy / 32 - sx / 64) / 2;
      if (x < 1 || y < 1 || x > this.map.width - 1 || y > this.map.height - 1) continue;
      if (!this.world.isFree({ x, y, level: 0 }, CLOSED) || this.world.isIndoors({ x, y, level: 0 })) continue;
      const sprite = new Sprite(this.fx.region('weed'));
      sprite.scaleX = sprite.scaleY = rand(0.7, 1);
      const shadow = new Sprite(this.fx.region('shadow'));
      shadow.tint = 0x1c1018;
      shadow.scaleX = shadow.scaleY = 0.62;
      this.weeds.push({ sprite, shadow, x, y, hop: rand(0, 3), speed: rand(1.6, 2.8), life: 16 });
      return;
    }
  }

  private glimmer(time: number, view: ViewTransform, mood: Mood, outside: boolean, density: number): void {
    const amount = Math.max(0, mood.grade.night - 0.7) / 0.3 * (1 - mood.rain) * (1 - mood.storm) * (1 - mood.snow);
    if (amount <= 0 || !outside) return;
    const n = Math.floor(this.flies.length * Math.min(1, density));
    for (let i = 0; i < n; i++) {
      const f = this.flies[i]!;
      if (f.x < view.left - 80 || f.x > view.right + 80 || f.y < view.top - 80 || f.y > view.bottom + 80) {
        // Prefer vegetation; a few wander anywhere.
        const spot = this.meadow.length > 0 && i % 4 !== 0 ? this.meadow[Math.floor(Math.random() * this.meadow.length)]! : null;
        const p = spot ? worldToScreen(spot.x + Math.random(), spot.y + Math.random()) : null;
        if (p && p.sx > view.left - 60 && p.sx < view.right + 60 && p.sy > view.top - 60 && p.sy < view.bottom + 60) {
          f.x = p.sx;
          f.y = p.sy - 14;
        } else if (i % 4 === 0) {
          f.x = rand(view.left - 60, view.right + 60);
          f.y = rand(view.top - 60, view.bottom + 60);
        } else continue;
      }
      f.x += Math.sin(time * 0.7 + f.phase) * 0.28 + Math.sin(time * 0.31 + f.phase * 2.1) * 0.22;
      f.y += Math.cos(time * 0.53 + f.phase * 1.3) * 0.2;
      const blink = Math.max(0, Math.sin(time * 1.35 + f.phase * 3));
      const s = f.sprite;
      s.x = f.x;
      s.y = f.y + Math.sin(time * 1.1 + f.phase) * 5;
      s.scaleX = s.scaleY = 0.42;
      s.alpha = amount * blink * blink;
      if (s.alpha > 0.03) this.glowing.push(f);
    }
  }
}

function pick<T>(...items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)] as T;
}
