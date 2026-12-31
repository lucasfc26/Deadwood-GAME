import { AIM_Z } from './people';
import type { World } from '@deadwood/game-core';
import type { CrisisState, Snapshot, WorldCue } from '@deadwood/protocol';
import { STOREY, type Building, type WorldPos } from '@deadwood/shared';
import type { AudioDirector, LiveFrame, LiveShape, LiveTown } from '../../contracts';
import type { Mood } from '../scene/mood';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const pick = <T>(...l: readonly T[]): T => l[Math.floor(Math.random() * l.length)] as T;
interface Bit { shape: LiveShape; x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; drag: number; age: number; life: number; size: number; grow: number; color: number; alpha: number; glow: boolean; spin: number; turn: number; floor: number }
type Spark = Partial<Bit> & Pick<Bit, 'shape' | 'x' | 'y' | 'z' | 'life' | 'size' | 'color' | 'alpha'>;

/** Smoke, fire, rain, bullets: everything that moves and has no body. Heights are world units, speeds are per second. */
export class Effects {
  private readonly bits: Bit[] = [];
  private readonly tracers: { a: [number, number, number]; b: [number, number, number]; life: number }[] = [];
  readonly flashes: { x: number; y: number; z: number; r: number; life: number; color: number }[] = [];
  crisis: CrisisState | null = null;
  traps: NonNullable<Snapshot['traps']> = [];
  /** How hard the camera shakes, 0..1. */
  shake = 0;
  amount = 1;
  private debt = 0;
  private arc = 0;
  private readonly houses: ReadonlyMap<string, Building>;
  private readonly chimneys: { x: number; y: number; z: number; next: number }[];
  constructor(private readonly world: World, private readonly town: LiveTown, private readonly audio: AudioDirector, private readonly mood: Mood) {
    this.houses = new Map(world.map.buildings.map((b) => [b.id, b]));
    this.chimneys = world.map.buildings.filter((_, i) => i % 2 === 0).map((b) => ({ x: b.rect.x + b.rect.w * 0.7, y: b.rect.y + b.rect.h * 0.3, z: b.storeys * STOREY + 1.5, next: Math.random() }));
  }
  spawn(p: Spark): void { if (this.bits.length < 900 * this.amount) this.bits.push({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, age: 0, grow: 1, glow: false, spin: 0, turn: Math.random() * 6, floor: -9, ...p }); }
  puffs(x: number, y: number, z: number, n: number, color: number, spread: number, life: number, size = 0.35): void {
    for (let i = 0; i < n; i++) this.spawn({ shape: 'puff', x: x + rand(-0.15, 0.15), y: y + rand(-0.15, 0.15), z, vx: rand(-spread, spread), vy: rand(-spread, spread), vz: rand(0.1, spread * 0.8), drag: 1.6, life: life * rand(0.7, 1.3), size: size * rand(0.7, 1.3), grow: 2.4, color, alpha: 0.5, spin: rand(-0.6, 0.6) });
  }

  /** Remaining share of a fire. */
  private get heat(): number { const s = this.crisis?.sites ?? [], need = s.reduce((n, q) => n + q.need, 0); return need > 0 ? 0.35 + 0.65 * (1 - s.reduce((n, q) => n + q.done, 0) / need) : 1; }

  update(dtMs: number, time: number, now: number, me: WorldPos & { buildingId: string | null }, eye: readonly [number, number, number], ahead: { x: number; y: number }): LiveFrame['lights'] {
    const dt = dtMs / 1000, { sprites: S } = this.town, { mood } = this, lights: { x: number; z: number; y: number; r: number; color: number; power: number; indoors: boolean }[] = [];
    this.shake *= Math.exp(-dt * 5);
    const c = this.crisis;
    if (c?.kind === 'fire') for (const id of c.buildings) this.burn(id, dt, time, me, eye, lights);
    if (c?.kind === 'leak') this.leak(c, dt, now, time, lights);
    if (c?.kind === 'lights') for (const s of c.sites) if (s.done < s.need) lights.push({ x: s.item.x, y: s.item.y, z: 1.9, r: 2.5, color: 0xffa050, power: 0.35 + 0.2 * Math.sin(time * 3 + s.item.x), indoors: false });
    for (const t of this.traps) { this.town.item(t.sprung ? 'trapShut' : 'trap', t.x, t.y, t.level * STOREY + 0.01, 0, 1.25); S.add('ring', t.x, t.y, t.level * STOREY + 0.03, 0.48, 0xd8dde6, 0.35 + 0.15 * Math.sin(time * 3), { flat: true, glow: true }); }
    if (me.buildingId === null) this.weather(dt, time, eye, ahead);
    for (const q of this.chimneys) { q.next -= dt; if (q.next > 0 || Math.hypot(q.x - eye[0], q.y - eye[2]) > 45) continue; q.next = rand(0.35, 0.7); this.spawn({ shape: 'puff', x: q.x, y: q.y, z: q.z, vx: 0.5 * mood.wind, vz: rand(0.5, 0.9), life: rand(2.5, 4), size: 0.3, grow: 4, color: 0x8f857c, alpha: 0.28, spin: 0.3 }); }

    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]!; b.age += dt;
      if (b.age >= b.life) { this.bits[i] = this.bits[this.bits.length - 1]!; this.bits.pop(); continue; }
      const k = Math.exp(-b.drag * dt); b.vx *= k; b.vy *= k; b.vz = b.vz * k - b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.turn += b.spin * dt;
      if (b.z < b.floor) { b.z = b.floor; b.vz *= -0.3; b.vx *= 0.6; b.vy *= 0.6; }
      const u = b.age / b.life;
      S.add(b.shape, b.x, b.y, b.z, b.size * (1 + (b.grow - 1) * u), b.color, b.alpha * Math.min(1, u * 9) * (1 - u), { glow: b.glow, spin: b.turn });
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) { const t = this.tracers[i]!; t.life -= dt * 7; if (t.life <= 0) { this.tracers.splice(i, 1); continue; } S.line(t.a, t.b, 0.022, 0xffe6a8, t.life, true); }
    for (let i = this.flashes.length - 1; i >= 0; i--) { const f = this.flashes[i]!; f.life -= dt * 6; if (f.life <= 0) { this.flashes.splice(i, 1); continue; } lights.push({ x: f.x, y: f.y, z: f.z, r: f.r, color: f.color, power: f.life * 2, indoors: me.buildingId !== null }); }
    return lights;
  }

  private weather(dt: number, time: number, eye: readonly [number, number, number], ahead: { x: number; y: number }): void {
    const { rain, snow, wind } = this.mood, { sprites: S } = this.town, storm = Math.max(this.mood.storm, this.mood.dust * 0.3);
    // A box of drops that travels with the eye; each one is a pure function of time.
    const fall = (n: number, size: number, speed: number, put: (x: number, y: number, z: number, i: number) => void): void => {
      for (let i = 0; i < n; i++) {
        const a = Math.sin(i * 12.9898) * 43758.5453, b = Math.sin(i * 78.233) * 12543.123, c = Math.sin(i * 39.425) * 9871.37, f = (v: number): number => v - Math.floor(v);
        const x = (f(f(a) + (time * wind * 1.4) / size - eye[0] / size) - 0.5) * size, y = (f(f(b) - eye[2] / size) - 0.5) * size, z = f(f(c) - (time * speed) / 9) * 9;
        // Nothing is spent on what falls behind one's back.
        if (x * ahead.x + y * ahead.y > -1) put(eye[0] + x, eye[2] + y, z, i);
      }
    };
    if (rain > 0.02) fall(Math.round(520 * rain * this.amount), 18, 13, (x, y, z) => S.line([x, z, y], [x + 0.05 * wind, z + 0.5, y], 0.008, 0xb9cbe0, 0.42 * rain));
    if (snow > 0.02) fall(Math.round(1100 * snow * this.amount), 20, 1.6 + snow, (x, y, z, i) => S.add('flake', x + Math.sin(time * 1.3 + i) * 0.3, y, z, 0.035 + (i % 5) * 0.008, 0xf4f8ff, 0.9));
    if (storm > 0.02 && Math.random() < storm * dt * 40 * this.amount) this.spawn({ shape: 'puff', x: eye[0] + rand(-14, 14) - 4, y: eye[2] + rand(-14, 14), z: rand(0.3, 2.5), vx: 5 * wind, vz: rand(-0.1, 0.3), life: rand(1.5, 3), size: rand(1, 2.4), grow: 1.6, color: 0xd9b27c, alpha: 0.3 * storm });
  }

  private burn(id: string, dt: number, time: number, me: { buildingId: string | null; level: number }, eye: readonly [number, number, number], lights: { x: number; z: number; y: number; r: number; color: number; power: number; indoors: boolean }[]): void {
    const b = this.houses.get(id); if (!b) return;
    const { x, y, w, h } = b.rect, inside = me.buildingId === id, { heat } = this, top = b.storeys * STOREY, S = this.town.sprites, k = heat * (0.85 + 0.1 * Math.sin(time * 9.1) + 0.05 * Math.sin(time * 23));
    lights.push({ x: x + w / 2, y: y + h / 2, z: inside ? me.level * STOREY + 2 : top * 0.7, r: w + h, color: 0xff7a28, power: 1.3 * k, indoors: inside });
    if (Math.hypot(x + w / 2 - eye[0], y + h / 2 - eye[2]) > 60 || (me.buildingId !== null && !inside)) return;
    let i = 0;
    // Each tongue has a place of its own: buckets put them out one by one.
    const tongue = (tx: number, ty: number, z: number, size: number): void => {
      const s = Math.abs((Math.sin(++i * 127.1 + x * 311.7 + y * 74.7) * 43758.5) % 1); if (s > heat) return;
      const beat = time * (6 + s * 3) + s * 40, q = size * (0.85 + 0.4 * s) * (1 + 0.14 * Math.sin(beat));
      S.add('flame', tx, ty, z + q * 0.8, q, s > 0.5 ? 0xff7a20 : 0xff9a30, 0.95, { glow: true, spin: 0.12 * Math.sin(beat * 0.6) - 0.15 * this.mood.wind });
      S.add('dot', tx, ty, z + q * 0.6, q * 1.7, 0xff6a1e, 0.22, { glow: true });
    };
    const o = inside ? -0.5 : 0.2, z0 = inside ? me.level * STOREY : 0;
    for (let a = 0.8; a < w; a += 1.7) { tongue(x + a, y - o, z0, 0.75); tongue(x + a, y + h + o, z0, 0.75); }
    for (let a = 0.8; a < h; a += 1.7) { tongue(x - o, y + a, z0, 0.75); tongue(x + w + o, y + a, z0, 0.75); }
    if (!inside) for (let a = 1; a < w; a += 2.2) for (let c = 1; c < h; c += 2.6) tongue(x + a, y + c, top + 0.3, 1.1);
    this.debt = Math.min(12, this.debt + dt * 26 * heat);
    while (this.debt >= 1) {
      this.debt--;
      const px = x + w * Math.random(), py = y + h * Math.random(), pz = inside ? z0 + rand(0.2, 1.5) : top + rand(0, 1);
      if (Math.random() < 0.5) this.spawn({ shape: 'spark', x: px, y: py, z: pz, vx: rand(-0.4, 0.4) + this.mood.wind, vy: rand(-0.4, 0.4), vz: rand(1.5, 3.4), life: rand(0.8, 2), size: rand(0.02, 0.05), color: 0xffc06a, alpha: 1, glow: true });
      else this.spawn({ shape: 'puff', x: px, y: py, z: pz + 0.6, vx: this.mood.wind * 1.2, vz: inside ? 0.3 : rand(1.2, 2.2), life: rand(1.8, 3.4), size: inside ? 0.4 : 0.9, grow: 3, color: pick(0x2b2422, 0x3a312c, 0x4a3d34), alpha: inside ? 0.25 : 0.5, spin: rand(-0.4, 0.4) });
    }
  }

  private leak(c: CrisisState, dt: number, now: number, time: number, lights: { x: number; z: number; y: number; r: number; color: number; power: number; indoors: boolean }[]): void {
    const valve = c.sites.find((s) => s.item.kind === 'valve'), wire = c.sites.find((s) => s.item.kind === 'wire'); if (!valve || !wire) return;
    const a = valve.item, b = wire.item, k = Math.max(0, Math.min(1, (now - c.startedAt) / Math.max(1, c.endsAt - c.startedAt))), far = Math.hypot(b.x - a.x, b.y - a.y), n = Math.min(60, Math.ceil(far * k * 1.6) + 1);
    // The water gets to the wire exactly when time is up.
    for (let i = 0; i < n; i++) { const t = far > 0 ? Math.min(k, i / 1.6 / far) : 0; this.town.sprites.add('spark', a.x + (b.x - a.x) * t + Math.sin(i * 2.4) * 0.2, a.y + (b.y - a.y) * t + Math.cos(i * 1.7) * 0.2, 0.02 + i * 0.0002, i === 0 ? 1.5 : 0.75, 0x3f7fb0, 0.6, { flat: true }); }
    if (valve.done < valve.need) for (let i = 0; i < 2; i++) if (Math.random() < dt * 30 * (valve.held > 0 ? 0.35 : 1)) this.spawn({ shape: 'spark', x: a.x, y: a.y, z: 0.9, vx: rand(-1.3, 1.3), vy: rand(-1.3, 1.3), vz: rand(1.5, 3.4), g: 8, floor: 0.03, life: rand(0.5, 0.9), size: rand(0.04, 0.09), color: 0x9fd2f0, alpha: 0.85 });
    this.arc -= dt;
    if (wire.done < wire.need) {
      lights.push({ x: b.x, y: b.y, z: 0.4, r: 4, color: 0x9ad8ff, power: Math.sin(time * 31) > 0.2 ? 0.9 : 0.25, indoors: false });
      if (this.arc <= 0) { this.arc = rand(0.12, 0.7); for (let i = 0; i < 9; i++) this.spawn({ shape: 'spark', x: b.x, y: b.y, z: 0.25, vx: rand(-2, 2), vy: rand(-2, 2), vz: rand(0.6, 3), g: 7, floor: 0.03, life: rand(0.3, 0.8), size: 0.03, color: 0xcdf0ff, alpha: 1, glow: true }); }
    }
  }

  /** Somebody is back on their feet: a ring on the floor, dust and a few sparks. */
  rebirth(x: number, y: number, z: number): void {
    this.flashes.push({ x, y, z: z + 0.8, r: 5, life: 1.4, color: 0xffe2a0 }); this.puffs(x, y, z + 0.1, 10, 0xe6c79a, 0.7, 0.9, 0.35);
    for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; this.spawn({ shape: 'spark', x: x + Math.cos(a) * 0.38, y: y + Math.sin(a) * 0.38, z: z + 0.05, vx: Math.cos(a) * 0.25, vy: Math.sin(a) * 0.25, vz: rand(0.7, 1.7), life: rand(0.5, 1), size: 0.035, color: 0xffdf8a, alpha: 0.95, glow: true }); }
  }

  cue(c: WorldCue, viewer: WorldPos): void {
    if (c.kind === 'emote') { this.audio.play('emote', { at: c, gain: c.loudness, muffled: c.muffled }); return; }
    this.audio.play(c.kind, { at: { x: c.x, y: c.y, level: c.level }, gain: c.loudness, muffled: c.muffled });
    const near = Math.max(0, 1 - Math.hypot(c.x - viewer.x, c.y - viewer.y) / 26), seen = !c.muffled && c.level === viewer.level, z = c.level * STOREY, bump = (k: number): void => { this.shake = Math.max(this.shake, k); };
    if (c.kind === 'thunder') this.mood.flash = Math.max(this.mood.flash, 0.5 + 0.5 * c.loudness);
    if (c.kind === 'gunshot') bump(0.2 + 0.4 * near); else if (c.kind === 'explosion') bump(1); else if (c.kind === 'train' || c.kind === 'trap' || c.kind === 'struggle') bump(0.2 * near);
    if (!seen) return;
    switch (c.kind) {
      case 'gunshot': {
        this.flashes.push({ x: c.x, y: c.y, z: z + AIM_Z + 0.1, r: 9, life: 1, color: 0xffc070 }); this.puffs(c.x, c.y, z + AIM_Z, 5, 0xd8d0c8, 0.5, 0.6, 0.14);
        if (!c.to) break;
        const l = Math.max(0.1, Math.hypot(c.to.x - c.x, c.to.y - c.y)), s = Math.min(0.6, l / 2) / l;
        this.tracers.push({ a: [c.x + (c.to.x - c.x) * s, z + AIM_Z, c.y + (c.to.y - c.y) * s], b: [c.to.x, z + AIM_Z, c.to.y], life: 1 }); this.puffs(c.to.x, c.to.y, z + AIM_Z, c.hit ? 7 : 4, c.hit ? 0xc05a48 : 0xd9b48a, 0.6, 0.5, 0.14); break;
      }
      case 'glass': for (let i = 0; i < 14; i++) this.spawn({ shape: 'dash', x: c.x, y: c.y, z: z + 1.3, vx: rand(-1.5, 1.5), vy: rand(-1.5, 1.5), vz: rand(0, 2), g: 8, floor: z + 0.02, life: rand(0.8, 1.6), size: 0.03, color: 0xe8f6ff, alpha: 1, spin: rand(-9, 9) }); break;
      case 'coins': for (let i = 0; i < 9; i++) this.spawn({ shape: 'spark', x: c.x, y: c.y, z: z + 0.9, vx: rand(-1, 1), vy: rand(-1, 1), vz: rand(1.4, 2.8), g: 8, floor: z + 0.03, life: rand(0.7, 1.2), size: 0.04, color: 0xffd45e, alpha: 1 }); break;
      case 'splash': for (let i = 0; i < 16; i++) this.spawn({ shape: 'spark', x: c.x, y: c.y, z: z + 0.6, vx: rand(-1.8, 1.8), vy: rand(-1.8, 1.8), vz: rand(0.8, 2.8), g: 8, floor: z + 0.03, life: rand(0.4, 0.9), size: rand(0.04, 0.09), color: 0x9fd2f0, alpha: 0.9 }); this.puffs(c.x, c.y, z + 0.7, 6, 0xe8eef2, 0.7, 1); break;
      case 'smoke': this.puffs(c.x, c.y, z + 0.4, 22, 0xc9c2bd, 1.4, 2.6, 0.6); break;
      case 'struggle': case 'trap': this.puffs(c.x, c.y, z + 0.2, 7, 0xd9b48a, 0.7, 0.6, 0.2); break;
      case 'piano': for (let i = 0; i < 5; i++) this.spawn({ shape: 'spark', x: c.x + rand(-0.4, 0.4), y: c.y, z: z + 1.2, vz: 0.5, life: 1.4 + i * 0.2, size: 0.04, color: 0xffe3a0, alpha: 0.9, glow: true }); break;
      case 'explosion':
        this.flashes.push({ x: c.x, y: c.y, z: z + 1, r: 40, life: 3, color: 0xffb050 });
        for (let i = 0; i < 40; i++) { const a = rand(0, 6.28), v = rand(1.5, 8); this.spawn({ shape: 'puff', x: c.x, y: c.y, z: z + 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(1, 6), drag: 2.2, life: rand(0.5, 1.3), size: rand(0.7, 1.8), grow: 1.7, color: pick(0xff7a2a, 0xffb03c, 0xffe08a), alpha: 0.9, glow: true }); }
        this.puffs(c.x, c.y, z + 0.8, 26, 0x4a3d34, 3, 3, 1.3); break;
      default: break;
    }
  }
}
