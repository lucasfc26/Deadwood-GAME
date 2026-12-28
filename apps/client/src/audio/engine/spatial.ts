import type { Level } from '@deadwood/shared';

export interface Place {
  x: number;
  y: number;
  level: Level;
}
export interface Placement {
  /** -1..1 */
  pan: number;
  gain: number;
  /** Low-pass, Hz. */
  cutoff: number;
  /** Multiplies the reverb send: far sounds are mostly reflections. */
  wet: number;
}
/** Half the width of the view, in world units along the screen's horizontal axis. */
const HALF_VIEW = 11;
export const OPEN = 18000;

/**
 * The listener is the character but the ears belong to the player at the screen, so left and right follow the
 * screen axis (x - y), not the character's facing.
 */
export function place(ear: Place, at: Place, near: number, far: number, muffled: boolean): Placement {
  const dx = at.x - ear.x;
  const dy = at.y - ear.y;
  const d = Math.hypot(dx, dy);
  // tanh: the pan moves gently at the centre and never reaches one ear only.
  const pan = 0.85 * Math.tanh((dx - dy) / HALF_VIEW);
  let gain = 1;
  let cutoff = OPEN;
  let wet = 1;
  if (d > near) {
    const x = Math.min(1, (d - near) / (far - near));
    gain = (near / d) ** 0.7 * (1 - x * x) ** 1.2;
    cutoff = OPEN * (1500 / OPEN) ** x;
    wet = 1 + 1.4 * x;
  }
  if (at.level !== ear.level) {
    gain *= 0.42;
    cutoff = Math.min(cutoff, 1100);
  }
  if (muffled) {
    gain *= 0.68;
    cutoff = Math.min(cutoff, 620);
  }
  return { pan, gain, cutoff, wet };
}
/** Sliders are linear to the ear: half way is about half as loud (-12 dB), not half the voltage. */
export const sliderToGain = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)) ** 2;
