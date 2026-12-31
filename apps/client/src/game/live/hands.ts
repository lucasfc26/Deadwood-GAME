import { PERSON } from '@deadwood/shared';
import type { LiveItem, OwnBody, Reach } from '../../contracts';
import { wrap } from './controls';

type Spot = [number, number, number];
export interface HandsInput {
  eye: readonly number[];
  yaw: number;
  pitch: number;
  /** Direction of the steps, or null when standing. */
  heading: number | null;
  /** 0..1 of the walking speed. */
  pace: number;
  seated: number | null;
  item: LiveItem | null;
  armed: boolean;
  aiming: boolean;
  /** Milliseconds until the gun is loaded again. */
  reloading: number;
  /** Doing something with the hands: a door, a job. */
  busy: boolean;
  /** The clip moves the arms by itself: a cheer, a blow. */
  acting: boolean;
  /** Pointing at somebody, or talking with the hands: in the clip these would fill the eyes. */
  gesture: 'point' | 'talk' | null;
  /** The window sill being climbed over. */
  sill: readonly [number, number, number] | null;
  kick: number;
  calm: boolean;
}
/** Where a load hangs from the eyes and where it is taken. `half`: held from both sides, that far from the middle. */
const LOADS: Partial<Record<LiveItem, { ahead: number; right: number; down: number; up: number; half?: number }>> = {
  bucket: { ahead: 0.5, right: 0.17, down: 0.47, up: 0.27 }, letter: { ahead: 0.38, right: 0.1, down: 0.27, up: 0.05 }, bottle: { ahead: 0.38, right: 0.16, down: 0.32, up: 0.09 },
  flowers: { ahead: 0.38, right: 0.14, down: 0.32, up: 0.05 }, crate: { ahead: 0.52, right: 0, down: 0.44, up: 0.17, half: 0.165 }, sack: { ahead: 0.48, right: 0, down: 0.44, up: 0.17, half: 0.13 }, bundle: { ahead: 0.55, right: 0, down: 0.48, up: 0.08, half: 0.24 },
};
const SCALE = 0.8 * PERSON, GUN = 1.3 * PERSON, SIDEWAYS = 1.75;

/** What one sees of oneself in first person: legs that step where one walks, and hands that come up to work, hold and aim. */
export class Hands {
  readonly own: OwnBody = { yaw: 0, back: 0.1, down: 0, legs: 0, backwards: false, left: reach(), right: reach(), gun: null };
  /** The load, for this frame. */
  readonly load = { x: 0, y: 0, z: 0 };
  private raise = 0;
  private swing = 0;
  private move = 0;
  private work = 0;
  private free = 1;
  private point = 0;
  private talk = 0;
  private t = 0;
  private started = false;

  update(dt: number, i: HandsInput): OwnBody {
    const { own } = this, ease = (from: number, to: number, ms: number): number => from + (to - from) * (1 - Math.exp(-dt / ms));
    this.t += dt / 1000;
    const walking = i.heading !== null;
    this.raise = ease(this.raise, i.aiming ? 1 : 0, 90); this.move = ease(this.move, walking ? Math.min(1, i.pace) : 0, 110); this.work = ease(this.work, i.busy ? 1 : 0, 110);
    this.swing = walking ? this.swing + (dt / 1000) * 1.75 * Math.PI * 2 * Math.max(0.5, i.pace) : ease(this.swing, 0, 150);

    // The feet go where one walks; going back they step backwards instead of turning round.
    let legs = i.heading === null ? 0 : wrap(i.heading - i.yaw);
    if (i.heading !== null) own.backwards = Math.abs(legs) > SIDEWAYS;
    if (own.backwards && i.heading !== null) legs = wrap(legs - Math.PI);
    own.legs = ease(own.legs, Math.max(-1.1, Math.min(1.1, legs)), 90);
    const to = i.seated ?? i.yaw; own.yaw = i.seated === null || !this.started ? to : wrap(own.yaw + wrap(to - own.yaw) * (1 - Math.exp(-dt / 90))); this.started = true;
    // The neck bends forward to look down.
    own.down = Math.max(0, Math.min(1, (-i.pitch - 0.25) / 0.75)); own.back = 0.12 + 0.12 * own.down;

    // The hands follow the look, but nobody lifts them to the hat or presses them into the belly unless aiming.
    const low = Math.max(-0.5, Math.min(0.35, i.pitch)), pitch = low + (i.pitch - low) * this.raise, s = Math.sin(i.yaw), c = Math.cos(i.yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const at = (a: number, r: number, d: number): Spot => { const ahead = a * PERSON, right = r * PERSON, down = d * PERSON; return [i.eye[0]! + s * cp * ahead - c * right + s * sp * down, i.eye[1]! + sp * ahead - cp * down, i.eye[2]! + c * cp * ahead + s * right + c * sp * down]; };
    const step = i.calm ? 0 : this.move, w = Math.sin(this.swing), bob = Math.abs(Math.cos(this.swing)) * 0.012 * step;
    const load = i.item && !i.armed ? LOADS[i.item] : undefined;
    own.gun = null;
    this.free = ease(this.free, (i.seated !== null && !i.gesture) || i.acting ? 0 : 1, 100); this.point = ease(this.point, i.gesture === 'point' ? 1 : 0, 80); this.talk = ease(this.talk, i.gesture === 'talk' ? 1 : 0, 120);

    // Free hands stay with the clip, beside the body, as anybody else sees them. They only come up to do something.
    const show = Math.max(this.work, this.point, this.talk) * this.free, fiddle = Math.sin(this.t * 9) * 0.02 * this.work;
    set(own.left, at(0.39, -0.14, 0.255 - fiddle), Math.max(this.work, this.talk) * this.free, 0.45);
    set(own.right, at(0.46, 0.09, 0.205 + fiddle), show, 0.45);

    const { point, talk, t } = this, both = Math.max(point, talk);
    if (both > 0.01) {
      const wave = Math.sin(t * 6), r = at(0.36 + 0.12 * point + 0.03 * wave * talk, 0.17 - 0.07 * point, 0.23 - 0.08 * point - 0.035 * wave * talk), l = at(0.35 - 0.03 * wave * talk, -0.17, 0.26 + 0.03 * wave * talk);
      set(own.right, r, own.right.weight, 0.45 - 0.3 * both); if (talk > 0.01) set(own.left, l, own.left.weight, 0.45 - 0.15 * talk);
    }

    if (i.armed) {
      const loading = Math.min(1, i.reloading / 250), g = at(0.46 - i.kick * 0.08 - 0.05 * loading, 0.15 - 0.09 * this.raise + w * 0.008 * step, 0.21 - 0.085 * this.raise - i.kick * 0.04 + bob + 0.02 * loading);
      const tip = pitch + i.kick * 0.35 + 0.45 * loading, u = Math.cos(tip), v = Math.sin(tip);
      own.gun = { x: g[0], z: g[1], y: g[2], yaw: i.yaw, pitch: tip, scale: GUN };
      const on = (l: number, a: number, f: number): Spot => { const left = l * PERSON, up = a * PERSON, ahead = f * PERSON; return [g[0] + c * left + s * (u * ahead - v * up), g[1] + v * ahead + u * up, g[2] - s * left + c * (u * ahead - v * up)]; };
      set(own.right, on(-0.05, -0.05, -0.125), 1, 1);
      const join = Math.max(this.raise, loading), k = Math.sin(this.t * 13) * 0.02 * loading, hold = on(0.055, -0.085 + 0.03 * loading + k, -0.13 + 0.14 * loading), l = own.left;
      l.x += (hold[0] - l.x) * join; l.z += (hold[1] - l.z) * join; l.y += (hold[2] - l.y) * join; l.weight = Math.max(l.weight, join); l.fist += (0.75 - l.fist) * join;
    } else if (load) {
      const g = at(load.ahead, load.right + w * 0.01 * step, load.down + bob); this.load.x = g[0]; this.load.z = g[1]; this.load.y = g[2];
      const grip = (right: number): Spot => [g[0] - (c * right + s * 0.09) * PERSON, g[1] + load.up * PERSON, g[2] + (s * right - c * 0.09) * PERSON];
      set(own.right, grip(load.half ?? 0), 1, load.half ? 0.3 : 0.85);
      if (load.half) set(own.left, grip(-load.half), 1, 0.3);
    }
    if (i.sill) { set(own.right, [i.sill[0], i.sill[1], i.sill[2]], 1, 0.2); own.gun = null; }
    return own;
  }
}
export const LOAD_SCALE = SCALE;
function reach(): Reach { return { x: 0, y: 0, z: 0, weight: 0, fist: 0.4 }; }
function set(r: Reach, p: Spot, weight: number, fist: number): void { r.x = p[0]; r.z = p[1]; r.y = p[2]; r.weight = weight; r.fist = fist; }
