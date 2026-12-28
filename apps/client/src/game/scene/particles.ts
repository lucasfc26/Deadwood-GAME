import type { FxFrame } from '../gfx/fx-atlas';
import { Sprite, type AtlasTextures, type Region } from '../gfx/sprite';
import { Effect } from '../gfx/world-pipeline';

/** Where a particle is drawn. `world` is sorted with the actors; `glow` is added after lighting. */
export type ParticleLayer = 'world' | 'air' | 'glow';

export interface ParticleSpec {
  frame: FxFrame;
  layer: ParticleLayer;
  /** Projected pixels. */
  x: number;
  y: number;
  depth?: number;
  vx?: number;
  vy?: number;
  /** Downwards acceleration, px/s². */
  gravity?: number;
  /** Fraction of the speed lost per second. */
  drag?: number;
  life: number;
  size: number;
  /** Final size relative to the first. */
  grow?: number;
  /** Vertical squash (things lying on the ground). */
  squash?: number;
  alpha: number;
  tint: number;
  spin?: number;
  rotation?: number;
  additive?: boolean;
  /** Fraction of the life spent appearing. */
  fadeIn?: number;
  /** y at which it lands (bounces once), or undefined. */
  floor?: number;
  /** Sideways wander, px. */
  sway?: number;
}

class Particle {
  readonly sprite: Sprite;
  layer: ParticleLayer = 'air';
  age = 0;
  life = 0;
  vx = 0;
  vy = 0;
  gravity = 0;
  drag = 0;
  size = 1;
  grow = 1;
  squash = 1;
  alpha = 1;
  spin = 0;
  fadeIn = 0.1;
  floor = Infinity;
  sway = 0;
  seed = 0;
  baseX = 0;

  constructor(region: Region) {
    this.sprite = new Sprite(region);
  }
}

/** Fixed pool: spawning reuses the oldest slot instead of allocating. */
export class Particles {
  private readonly live: Particle[] = [];
  private readonly free: Particle[] = [];
  private readonly regions = new Map<FxFrame, Region>();
  readonly world: Sprite[] = [];
  readonly air: Sprite[] = [];
  readonly glow: Sprite[] = [];

  constructor(private readonly atlas: AtlasTextures, private capacity: number) {
    const region = this.region('dot');
    for (let i = 0; i < 640; i++) this.free.push(new Particle(region));
  }

  setCapacity(n: number): void {
    this.capacity = Math.min(640, n);
  }
  region(name: FxFrame): Region {
    let r = this.regions.get(name);
    if (!r) {
      const found = this.atlas.region(name);
      if (!found) throw new Error(`Missing effect frame ${name}`);
      r = found;
      this.regions.set(name, r);
    }
    return r;
  }

  spawn(s: ParticleSpec): void {
    if (this.live.length >= this.capacity) return;
    const p = this.free.pop();
    if (!p) return;
    const q = p.sprite;
    q.region = this.region(s.frame);
    q.x = p.baseX = s.x;
    q.y = s.y;
    q.depth = s.depth ?? 0;
    q.tint = s.tint;
    q.rotation = s.rotation ?? 0;
    q.effect = s.additive ? Effect.additive : Effect.normal;
    q.alpha = 0;
    p.layer = s.layer;
    p.age = 0;
    p.life = s.life;
    p.vx = s.vx ?? 0;
    p.vy = s.vy ?? 0;
    p.gravity = s.gravity ?? 0;
    p.drag = s.drag ?? 0;
    p.size = s.size / q.region.w;
    p.grow = s.grow ?? 1;
    p.squash = s.squash ?? 1;
    p.alpha = s.alpha;
    p.spin = s.spin ?? 0;
    p.fadeIn = s.fadeIn ?? 0.12;
    p.floor = s.floor ?? Infinity;
    p.sway = s.sway ?? 0;
    p.seed = Math.random() * 6.28;
    this.live.push(p);
  }

  update(dtMs: number, time: number): void {
    const dt = dtMs / 1000;
    this.world.length = this.air.length = this.glow.length = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        this.live[i] = this.live[this.live.length - 1]!;
        this.live.pop();
        this.free.push(p);
        continue;
      }
      const k = p.age / p.life;
      const s = p.sprite;
      p.vy += p.gravity * dt;
      const keep = Math.max(0, 1 - p.drag * dt);
      p.vx *= keep;
      p.vy *= keep;
      p.baseX += p.vx * dt;
      s.y += p.vy * dt;
      s.x = p.sway === 0 ? p.baseX : p.baseX + Math.sin(time * 1.7 + p.seed) * p.sway;
      if (s.y > p.floor) {
        s.y = p.floor;
        p.vy *= -0.35;
        p.vx *= 0.5;
        p.spin *= 0.5;
      }
      s.rotation += p.spin * dt;
      const size = p.size * (1 + (p.grow - 1) * Math.sqrt(k));
      s.scaleX = size;
      s.scaleY = size * p.squash;
      const appear = p.fadeIn > 0 ? Math.min(1, k / p.fadeIn) : 1;
      s.alpha = p.alpha * appear * (1 - Math.max(0, (k - 0.35) / 0.65)) ;
      (p.layer === 'world' ? this.world : p.layer === 'glow' ? this.glow : this.air).push(s);
    }
  }

  clear(): void {
    for (const p of this.live) this.free.push(p);
    this.live.length = 0;
  }
  get count(): number {
    return this.live.length;
  }
}
