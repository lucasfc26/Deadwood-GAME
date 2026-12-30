import { STOREY, type Level } from '@deadwood/shared';
import type { SightField } from '../sim/sight-field';

export type Eyes = 'first' | 'third';
/** Vertical field of view, radians. */
export const FOV = { first: 1.18, third: 1.02 } as const;
/** Free distance kept between the camera and a wall. */
const GAP = 0.22;

/** Where the camera hangs. Walls push it towards the player, so nobody looks through them. */
export class Boom {
  readonly eye: [number, number, number] = [0, 0, 0];
  /** Direction of the look: map x, map y, height. */
  readonly dir = { x: 0, y: 1, z: 0 };
  private length = 3;
  private side = 0;
  private bob = 0;
  private sway = 0;
  constructor(private readonly field: Pick<SightField, 'free'>) {}
  jump(): void { this.length = 0.6; }

  /** `head`: height of the eyes above the feet; `z`: height of the feet. */
  update(dtMs: number, mode: Eyes, at: { x: number; y: number; z: number; level: Level; head: number; indoors: boolean; stride: number; reach?: number }, yaw: number, pitch: number, calm: boolean): void {
    const { dir, eye } = this, cp = Math.cos(pitch), s = Math.sin(yaw), c = Math.cos(yaw);
    dir.x = s * cp; dir.y = c * cp; dir.z = Math.sin(pitch);
    if (mode === 'first') {
      this.sway += (Math.min(1, at.stride) - this.sway) * Math.min(1, dtMs / 120); this.bob += (dtMs / 1000) * 11 * this.sway;
      const k = calm ? 0 : this.sway;
      eye[0] = at.x - c * Math.sin(this.bob / 2) * 0.018 * k; eye[2] = at.y + s * Math.sin(this.bob / 2) * 0.018 * k; eye[1] = at.z + at.head + Math.abs(Math.sin(this.bob / 2)) * 0.03 * k;
      return;
    }
    const { level, x, y } = at, want = at.reach ?? (at.indoors ? 2.3 : 3.6), top = at.indoors ? level * STOREY + STOREY - 0.22 : Infinity;
    // Over the shoulder, unless a wall stands there.
    const side = Math.min(0.42, Math.max(0, this.field.free(level, x, y, -c, s, 0.42 + GAP) - GAP)); this.side += (side - this.side) * Math.min(1, dtMs / 90);
    const px = x - c * Math.min(this.side, side), py = y + s * Math.min(this.side, side), pz = at.z + at.head + 0.12;
    const flat = Math.max(0.05, cp), free = (this.field.free(level, px, py, -s, -c, want * flat + GAP) - GAP) / flat;
    let len = Math.min(want, Math.max(0.25, free));
    // Neither through the floor nor through the ceiling.
    if (dir.z > 0.01) len = Math.min(len, Math.max(0.25, (pz - level * STOREY - 0.18) / dir.z));
    if (dir.z < -0.01 && top < Infinity) len = Math.min(len, Math.max(0.25, (top - pz) / -dir.z));
    // In at once, out gently.
    this.length = len < this.length ? len : this.length + (len - this.length) * Math.min(1, dtMs / 220);
    this.cramped = this.length < (this.cramped ? 1.3 : 1.05);
    eye[0] = px - dir.x * this.length; eye[2] = py - dir.y * this.length; eye[1] = Math.min(top, pz - dir.z * this.length);
  }
  /** Too close to one's own back to show it. */
  cramped = false;
}
