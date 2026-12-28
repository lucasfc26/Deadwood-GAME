import type { Actor } from './actors';
import type { Particles } from './particles';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Particle effects that players wear. Only on people seen clearly: on a silhouette they would give the wearer away. */
export function emitAura(fx: Particles, a: Actor, dt: number): void {
  const effect = a.player?.appearance.effect;
  if (!effect || a.seen !== 'clear' || a.veiled || a.alpha < 0.9) return;
  if (effect === 'effect_dust') {
    if (Math.random() > dt * (a.speed > 0.5 ? 16 : 5)) return;
    const angle = rand(0, 6.28);
    fx.spawn({
      frame: 'puff0', layer: 'world', depth: a.x + a.y + (Math.sin(angle) > 0 ? 0.06 : -0.06), x: a.sx + Math.cos(angle) * 24, y: a.sy + Math.sin(angle) * 10,
      vx: -Math.sin(angle) * 40, vy: Math.cos(angle) * 14 - 9, life: rand(0.7, 1.2), size: 15, grow: 1.9, alpha: 0.34, tint: 0xe6c08c, squash: 0.8, drag: 0.8,
    });
  } else if (effect === 'effect_fireflies') {
    if (Math.random() > dt * 3.2) return;
    fx.spawn({
      frame: 'dot', layer: 'glow', x: a.sx + rand(-30, 30), y: a.sy - rand(8, a.heightPx + 8), vx: rand(-9, 9), vy: rand(-16, -4), life: rand(1.6, 2.8), size: rand(7, 11),
      alpha: 0.95, tint: 0xffdf7a, sway: 12, fadeIn: 0.3,
    });
  }
}
