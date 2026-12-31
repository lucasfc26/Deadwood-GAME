import type Phaser from 'phaser';
import type { WorldCue } from '@deadwood/protocol';
import { STOREY, worldToScreen, type WorldPos } from '@deadwood/shared';
import type { AudioDirector } from '../../contracts';
import type { LightBuffers } from '../gfx/lightmap';
import type { ViewTransform } from '../gfx/view';
import type { Actor } from './actors';
import type { CameraRig } from './camera';
import type { Labels } from './labels';
import type { Mood } from './mood';
import type { Particles } from './particles';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** A bullet's path, for the blink of an eye. */
interface Tracer {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  life: number;
}

interface Flash {
  x: number;
  y: number;
  life: number;
  size: number;
}

/** Sound and picture for what the server says the viewer perceived. */
export class CueEffects {
  private readonly flashes: Flash[] = [];
  private readonly tracers: Tracer[] = [];

  constructor(private readonly fx: Particles, private readonly mood: Mood, private readonly camera: CameraRig, private readonly labels: Labels, private readonly audio: AudioDirector) {}

  private goldRain(a: Actor): void {
    for (let i = 0; i < 34; i++) {
      this.fx.spawn({
        frame: 'coin', layer: 'world', depth: a.x + a.y + rand(-0.4, 0.4), x: a.sx + rand(-52, 52), y: a.sy - rand(170, 330), vx: rand(-14, 14), vy: rand(20, 90), gravity: 420,
        floor: a.sy + rand(-14, 18), life: rand(1.4, 2.4), size: rand(7, 11), alpha: 1, tint: 0xffd45e, spin: rand(-9, 9), rotation: rand(0, 6), fadeIn: 0,
      });
    }
  }

  play(c: WorldCue, actor: Actor | null, viewer: WorldPos, view: ViewTransform): void {
    if (c.kind === 'emote') {
      if (actor) this.labels.emote(actor.id, c.ref);
      if (actor && c.ref?.includes('gold_rain')) this.goldRain(actor);
      this.audio.play('emote', { at: c, gain: c.loudness, muffled: c.muffled });
      return;
    }
    this.audio.play(c.kind, { at: { x: c.x, y: c.y, level: c.level }, gain: c.loudness, muffled: c.muffled });
    const p = worldToScreen(c.x, c.y, c.level * STOREY);
    const depth = c.x + c.y;
    const near = Math.max(0, 1 - Math.hypot(c.x - viewer.x, c.y - viewer.y) / 26);
    // Muffled means behind walls: the viewer hears it, so only the direction is drawn, never the scene.
    const seen = !c.muffled && c.level === viewer.level;

    switch (c.kind) {
      case 'gunshot':
        this.camera.shake(0.25 + 0.5 * near);
        this.ripple(p.sx, p.sy, view, 0xffd9a0, 1);
        if (!seen) return;
        this.flashes.push({ x: p.sx, y: p.sy - 48, life: 1, size: 420 });
        this.fx.spawn({ frame: 'flash', layer: 'glow', x: p.sx, y: p.sy - 48, life: 0.13, size: 120, grow: 1.5, alpha: 1, tint: 0xffd08a, rotation: rand(0, 6), fadeIn: 0 });
        this.puffs(p.sx, p.sy - 48, depth, 7, 0xd8d0c8, 34, 0.5);
        if (c.to) {
          const e = worldToScreen(c.to.x, c.to.y, c.level * STOREY);
          this.tracers.push({ x0: p.sx, y0: p.sy - 40, x1: e.sx, y1: e.sy - 40, life: 1 });
          this.puffs(e.sx, e.sy - 40, c.to.x + c.to.y, c.hit ? 9 : 4, c.hit ? 0xffd9a0 : 0xd9b48a, c.hit ? 34 : 20, 0.45);
          if (c.hit) this.fx.spawn({ frame: 'flash', layer: 'glow', x: e.sx, y: e.sy - 40, life: 0.2, size: 80, grow: 1.6, alpha: 1, tint: 0xff8a5a, rotation: rand(0, 6), fadeIn: 0 });
        }
        break;
      case 'struggle':
        this.camera.shake(0.12 * near);
        this.ripple(p.sx, p.sy, view, 0xff9a7a, 0.7);
        if (seen) this.puffs(p.sx, p.sy - 24, depth, 8, 0xd9b48a, 40, 0.5);
        break;
      case 'scream':
        this.ripple(p.sx, p.sy, view, 0xff7a6a, 1);
        break;
      case 'bell':
        for (let i = 0; i < 3; i++) this.ripple(p.sx, p.sy, view, 0xffdf9a, 0.8, i * 0.24);
        break;
      case 'glass':
        this.ripple(p.sx, p.sy, view, 0xcfeaf2, 0.6);
        if (seen) for (let i = 0; i < 14; i++) {
          this.fx.spawn({
            frame: 'shard', layer: 'world', depth: depth + 0.1, x: p.sx, y: p.sy - 70, vx: rand(-110, 110), vy: rand(-150, 10), gravity: 620, floor: p.sy + rand(-6, 14),
            life: rand(0.8, 1.6), size: rand(4, 9), alpha: 1, tint: 0xffffff, spin: rand(-12, 12), rotation: rand(0, 6), fadeIn: 0,
          });
        }
        break;
      case 'train':
        this.camera.shake(0.3 * near);
        this.ripple(p.sx, p.sy, view, 0xf0e6da, 1);
        break;
      case 'piano':
        if (seen) for (let i = 0; i < 6; i++) {
          this.fx.spawn({
            frame: 'note', layer: 'air', x: p.sx + rand(-26, 26), y: p.sy - 60 - i * 6, vx: rand(-8, 14), vy: rand(-40, -24), life: 1.4 + i * 0.25, size: 13, alpha: 0.95,
            tint: 0xffe3a0, sway: 9, fadeIn: 0.05 + i * 0.09,
          });
        }
        else this.ripple(p.sx, p.sy, view, 0xffe3a0, 0.5);
        break;
      case 'coins':
        if (seen) for (let i = 0; i < 9; i++) {
          this.fx.spawn({
            frame: 'coin', layer: 'world', depth: depth + 0.1, x: p.sx, y: p.sy - 50, vx: rand(-70, 70), vy: rand(-220, -110), gravity: 700, floor: p.sy + rand(-4, 12), life: rand(0.7, 1.2),
            size: 8, alpha: 1, tint: 0xffffff, spin: rand(-9, 9), fadeIn: 0,
          });
        }
        break;
      case 'smoke':
        this.puffs(p.sx, p.sy - 30, depth, 22, 0xc9c2bd, 90, 2.4);
        break;
      case 'trap':
        this.camera.shake(0.18 * near);
        this.ripple(p.sx, p.sy, view, 0xd8dde6, 0.7);
        if (seen) this.puffs(p.sx, p.sy - 6, depth, 6, 0xd9b48a, 26, 0.5);
        break;
      case 'splash':
        if (!seen) return;
        for (let i = 0; i < 16; i++) {
          this.fx.spawn({
            frame: 'core', layer: 'world', depth: depth + 0.15, x: p.sx, y: p.sy - 40, vx: rand(-130, 130), vy: rand(-210, -60), gravity: 640, floor: p.sy + rand(-8, 16), life: rand(0.4, 0.9),
            size: rand(6, 13), alpha: 0.9, tint: 0x9fd2f0, fadeIn: 0,
          });
        }
        this.puffs(p.sx, p.sy - 50, depth, 7, 0xe8eef2, 46, 1);
        break;
      case 'explosion':
        this.camera.shake(1);
        this.ripple(p.sx, p.sy, view, 0xffb060, 1);
        this.flashes.push({ x: p.sx, y: p.sy - 40, life: 1.6, size: 1500 });
        for (let i = 0; i < 46; i++) {
          const a = rand(0, 6.283);
          const v = rand(80, 460);
          this.fx.spawn({
            frame: (['puff0', 'puff1', 'puff2'] as const)[i % 3]!, layer: 'glow', x: p.sx, y: p.sy - 40, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - 120, drag: 2.2, life: rand(0.5, 1.3),
            size: rand(70, 170), grow: 1.7, alpha: 0.9, tint: [0xff7a2a, 0xffb03c, 0xffe08a][i % 3]!, fadeIn: 0.03, additive: true,
          });
        }
        this.puffs(p.sx, p.sy - 60, depth, 26, 0x4a3d34, 170, 3);
        break;
      case 'thunder':
        this.mood.flash = Math.max(this.mood.flash, 0.5 + 0.5 * c.loudness);
        this.camera.shake(0.2);
        break;
      case 'door_open':
      case 'door_close':
        if (seen) this.puffs(p.sx, p.sy - 6, depth, 3, 0xd9b48a, 18, 0.35);
        else this.ripple(p.sx, p.sy, view, 0xe8d8b8, 0.4);
        break;
    }
  }

  private puffs(x: number, y: number, depth: number, n: number, tint: number, size: number, life: number): void {
    for (let i = 0; i < n; i++) {
      this.fx.spawn({
        frame: (['puff0', 'puff1', 'puff2'] as const)[i % 3]!, layer: 'world', depth: depth + 0.15, x: x + rand(-8, 8), y: y + rand(-6, 6), vx: rand(-60, 60), vy: rand(-45, 8), drag: 2,
        life: life * rand(0.8, 1.6), size: size * rand(0.6, 1.1), grow: 2.2, alpha: 0.55, tint, spin: rand(-1, 1), fadeIn: 0.05,
      });
    }
  }

  /** A wave on the ground where the sound came from; off-screen sounds show at the edge of the screen. */
  private ripple(x: number, y: number, view: ViewTransform, tint: number, strength: number, wait = 0): void {
    const m = 46 / view.zoom * view.dpr;
    const cx = Math.max(view.left + m, Math.min(view.right - m, x));
    const cy = Math.max(view.top + m, Math.min(view.bottom - m, y));
    this.fx.spawn({ frame: 'ringSoft', layer: 'glow', x: cx, y: cy, life: 0.85 + wait, size: 46, grow: 4.2, squash: 1, alpha: 0.62 * strength, tint, fadeIn: 0.1 + wait * 0.5 });
  }

  drawTracers(pen: Phaser.GameObjects.Graphics, view: ViewTransform, dtMs: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i]!;
      pen.lineStyle(3 * view.dpr * t.life, 0xffe9b0, 0.9 * t.life);
      pen.lineBetween(view.toDeviceX(t.x0), view.toDeviceY(t.y0), view.toDeviceX(t.x1), view.toDeviceY(t.y1));
      t.life -= dtMs / 170;
      if (t.life <= 0) this.tracers.splice(i, 1);
    }
  }

  light(lights: LightBuffers): void {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      lights.addBlob(f.x, f.y, f.size, f.size * 0.62, 1.7 * f.life, 1.2 * f.life, 0.65 * f.life);
      f.life -= 0.13;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
  }
}
