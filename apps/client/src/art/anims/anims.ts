import type { AnimId } from '@deadwood/shared';
import { restPose, type ArmPose, type LegPose, type Pose, type Rest } from '../rig/skeleton';

export interface Clip {
  frames: number;
  fps: number;
  loop: boolean;
  /** `t` is the phase in [0, 1); one-shots reach 1 on their last frame. */
  pose(t: number, r: Rest): Pose;
}

const TAU = Math.PI * 2;
const sin = (t: number): number => Math.sin(t * TAU);
const cos = (t: number): number => Math.cos(t * TAU);
const cl = (x: number): number => Math.max(0, Math.min(1, x));
/** Keyframes with smooth in-betweens: [time, value]. */
function K(t: number, ...k: readonly (readonly [number, number])[]): number {
  const first = k[0]!, last = k[k.length - 1]!;
  if (t <= first[0]) return first[1];
  for (let i = 1; i < k.length; i++) {
    const a = k[i - 1]!, b = k[i]!;
    if (t <= b[0]) { const f = (t - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * f * f * (3 - 2 * f); }
  }
  return last[1];
}
const arm = (a: ArmPose, o: Partial<ArmPose>): void => { Object.assign(a, o); };
const leg = (a: LegPose, o: Partial<LegPose>): void => { Object.assign(a, o); };

/** Shared locomotion cycle; `lift`, `stride` etc. give each gait its personality. */
function gait(p: Pose, t: number, r: Rest, o: { stride: number; lift: number; bob: number; lean: number; sway: number; air: number }): void {
  const S = o.stride * (r.build.hipY / 0.4);
  const foot = (l: LegPose, ph: number): void => {
    const f = ((ph % 1) + 1) % 1, st = 0.5 - o.air;
    if (f < st) { // planted, travelling backwards at constant speed
      const k = f / st;
      l.z = S * (1 - 2 * k);
      const heel = cl((k - 0.55) / 0.45), strike = cl(1 - k / 0.22);
      l.pitch = heel * heel * 42 - strike * 24;
      l.y = heel * heel * 0.06 + strike * 0.008;
    } else {
      const k = (f - st) / (1 - st), e = k * k * (3 - 2 * k);
      l.z = -S + 2 * S * e;
      l.y = 0.06 * (1 - k) * (1 - k) + Math.sin(k * Math.PI) * o.lift;
      l.pitch = K(k, [0, 42], [0.4, 30], [0.8, -18], [1, -24]);
    }
  };
  foot(p.legL, t);
  foot(p.legR, t + 0.5);
  const two = cos(t * 2 - 0.08);
  p.hips.y = -o.bob * 0.9 - two * o.bob - 0.012;
  p.hips.x = sin(t + 0.06) * o.sway * 0.35;
  p.hips.ry = cos(t) * -11;
  p.hips.rz = sin(t) * o.sway * 90;
  p.spine.rx = o.lean * 0.4;
  p.chest.rx = o.lean * 0.6 + two * 2;
  p.chest.ry = cos(t) * 20;
  p.chest.rz = -sin(t) * o.sway * 70;
  p.head.ry = cos(t) * -8;
  p.head.rx = -o.lean * 0.75 - cos(t * 2 - 0.22) * 3;
  p.head.rz = sin(t) * -o.sway * 40;
  p.hat.y = Math.max(0, cos(t * 2 - 0.36)) * o.bob * 0.55;
  p.hat.rx = -cos(t * 2 - 0.3) * 3;
  p.root.sy = 1 - two * 0.022;
  p.root.sx = 1 + two * 0.014;
  p.drag.rx = 9 + o.lean + cos(t * 2 - 0.35) * 6;
  p.drag.rz = sin(t - 0.12) * 7;
}

const clips: Record<AnimId, Clip> = {
  idle: {
    frames: 5, fps: 4, loop: true,
    pose(t) {
      const p = restPose(), b = sin(t);
      p.chest.s = 1 + b * 0.018;
      p.chest.rx = -b * 1.6;
      p.hips.y = -0.006 - (0.5 + 0.5 * cos(t)) * 0.007;
      p.hips.x = 0.012; p.hips.rz = 3; p.chest.rz = -3; // weight on one leg
      p.head.y = b * 0.004; p.head.rx = -2 + sin(t - 0.12) * 1.6; p.head.ry = 5 * sin(t * 1);
      p.hat.y = Math.max(0, sin(t - 0.2)) * 0.003;
      // Both arms hang straight at the sides
      for (const a of [p.armL, p.armR]) arm(a, { x: 0.23, y: -0.965 + b * 0.008, z: 0.05, fist: 0.3 });
      leg(p.legL, { x: 0.03, yaw: 20, z: 0.02 }); leg(p.legR, { x: 0.012, yaw: 12, z: -0.012 });
      p.face.blink = Math.abs(t - 0.6) < 0.01 ? 1 : 0;
      p.drag.rx = 1.5 * b;
      return p;
    },
  },
  walk: {
    frames: 8, fps: 14, loop: true,
    pose(t, r) {
      const p = restPose();
      gait(p, t, r, { stride: 0.225, lift: 0.09, bob: 0.024, lean: 7, sway: 0.055, air: 0 });
      const s = cos(t);
      arm(p.armL, { x: 0.24, y: -0.86, z: -s * 0.55 + 0.1, ex: 0.7, rx: s * 12, fist: 0.6 });
      arm(p.armR, { x: 0.24, y: -0.86, z: s * 0.55 + 0.1, ex: 0.7, rx: -s * 12, fist: 0.6 });
      return p;
    },
  },
  interact: {
    frames: 4, fps: 8, loop: false,
    pose(t) { // wind-up, reach, fiddle, settle
      const p = restPose(), g = K(t, [0, 0], [0.22, -0.25], [0.5, 1], [0.78, 0.92], [1, 0.3]);
      p.chest.rx = 9 * g; p.spine.rx = 4 * g; p.hips.z = 0.035 * g; p.hips.y = -0.035 * Math.abs(g); p.chest.ry = 14 * g; p.head.rx = -7 * g; p.head.ry = -6 * g;
      arm(p.armR, { x: 0.02 + 0.1 * (1 - cl(g)), y: -0.8 + 0.62 * cl(g), z: 0.18 + 0.72 * cl(g) - 0.3 * cl(-g), ex: 1, ez: -0.4, rx: -20 * g + 14 * sin(t * 2), fist: 0.25 + 0.4 * cl(1 - g) });
      arm(p.armL, { x: 0.12, y: -0.62, z: 0.3 + 0.25 * g, ex: 1, ez: -0.6, fist: 0.4 });
      leg(p.legL, { z: 0.05 * cl(g), yaw: 10 }); leg(p.legR, { z: -0.05 * cl(g), yaw: 18 });
      p.face.lookY = -0.5 * g; p.face.brow = 0.3 * g; p.hat.y = 0.01 * cl(g); p.drag.rx = 6 * g;
      return p;
    },
  },
  open_door: {
    frames: 4, fps: 9, loop: false,
    pose(t) { // grab, pull weight back, swing across
      const p = restPose(), push = K(t, [0, 0.15], [0.25, 1], [0.6, 0.55], [1, 0]), pull = K(t, [0, 0], [0.3, 0], [0.65, 1], [1, 0.1]);
      p.chest.ry = 16 * push - 30 * pull; p.hips.ry = -10 * pull; p.chest.rx = 7 * push - 9 * pull; p.hips.z = 0.03 * push - 0.045 * pull; p.hips.y = -0.02 * pull; p.head.ry = -10 * push + 20 * pull;
      arm(p.armR, { x: 0.05 + 0.75 * pull, y: -0.75 + 0.55 * Math.max(push, pull), z: 0.2 + 0.75 * push * (1 - pull * 0.6), ex: 1, ey: -0.5, ez: -0.3, rz: 30 * pull, fist: 0.95 });
      arm(p.armL, { x: 0.35, y: -0.82, z: 0.05 - 0.2 * pull });
      leg(p.legR, { z: 0.045 * push - 0.03 * pull }); leg(p.legL, { z: -0.07 * pull, x: 0.03 });
      p.face.browTilt = -5 * pull; p.hat.rx = -3 * pull; p.drag.rx = 5 * pull; p.drag.rz = -7 * pull;
      return p;
    },
  },
  sit: {
    frames: 2, fps: 1.5, loop: true,
    pose(t, r) {
      const p = restPose(), b = sin(t);
      const drop = r.build.hipY - 0.27; // seat height of chairs and benches
      p.hips.y = -Math.max(0.03, drop); p.hips.z = -0.06; p.hips.rx = -7; p.spine.rx = 3; p.chest.rx = 2 - b * 1.3; p.chest.s = 1 + b * 0.016; p.head.rx = -2 + sin(t - 0.15) * 1.6; p.head.ry = 5 * b;
      const f = r.thigh * 0.9;
      leg(p.legL, { z: f + 0.02, x: 0.035, yaw: 14, kx: 0.3 }); leg(p.legR, { z: f + 0.045, x: 0.03, yaw: 12, kx: 0.3, pitch: -6 });
      arm(p.armL, { x: -0.02, y: -0.76, z: 0.52, ex: 1, ey: 0, ez: -0.5, rx: -35, fist: 0.3 }); arm(p.armR, { x: -0.02, y: -0.76, z: 0.52, ex: 1, ey: 0, ez: -0.5, rx: -35, fist: 0.3 });
      p.drag.rx = -4;
      return p;
    },
  },
  talk: {
    frames: 5, fps: 8, loop: true,
    pose(t) {
      const p = restPose(), a = sin(t), c = cos(t);
      p.chest.ry = a * 9; p.chest.rx = 3 + c * 3; p.hips.y = -0.008 - Math.abs(a) * 0.01; p.head.rx = -4 + sin(t * 2) * 5; p.head.ry = a * 8; p.head.rz = c * 5; p.head.y = Math.abs(sin(t)) * 0.006;
      arm(p.armR, { x: 0.32 + 0.28 * cl(a), y: -0.36 + 0.22 * a, z: 0.6 + 0.08 * c, ex: 0.9, ey: -0.5, ez: -0.5, rx: -40, ry: -46, rz: -12 + 24 * a, fist: 0.08 });
      arm(p.armL, { x: 0.3 + 0.2 * cl(-a), y: -0.52 - 0.16 * a, z: 0.52, ex: 0.9, ey: -0.5, ez: -0.5, rx: -30, ry: -40, fist: 0.15 });
      const m = [0.75, 0.2, 0.95, 0.4, 0.1][Math.round(t * 5) % 5] ?? 0;
      p.face.open = m; p.face.wide = 1.1 - m * 0.3; p.face.brow = 0.35 + 0.5 * cl(a); p.hat.y = Math.max(0, sin(t * 2 - 0.2)) * 0.006; p.drag.rz = a * 4;
      return p;
    },
  },
  inspect: {
    frames: 4, fps: 4, loop: true,
    pose(t) { // crouched over a clue, chin in hand
      const p = restPose(), a = sin(t);
      p.hips.y = -0.125; p.hips.z = -0.02; p.spine.rx = 9; p.chest.rx = 12 + a * 2; p.chest.ry = a * 9; p.head.rx = -13 + a * 3; p.head.ry = a * 16; p.head.rz = 7;
      leg(p.legL, { z: 0.12, x: 0.03, yaw: 16, kx: 0.35 }); leg(p.legR, { z: -0.1, x: 0.02, yaw: 20, pitch: 34, y: 0.05, kx: 0.4 });
      arm(p.armR, { x: -0.28, y: 0.02, z: 0.56, ex: 0.5, ey: -1, ez: 0.1, rx: -30, fist: 0.8 });
      arm(p.armL, { x: 0.05, y: -0.62, z: 0.6 + 0.08 * a, ex: 1, ez: -0.3, rx: -18, rz: 14 * a, fist: 0.35 });
      p.face.lookX = a * 0.8; p.face.lookY = -0.8; p.face.browTilt = -9; p.face.brow = -0.15; p.hat.rx = 2; p.drag.rx = -8;
      return p;
    },
  },
  carry: {
    frames: 8, fps: 11, loop: true,
    pose(t, r) { // arms loaded, leaning back against the weight
      const p = restPose();
      gait(p, t, r, { stride: 0.13, lift: 0.055, bob: 0.02, lean: -9, sway: 0.075, air: 0 });
      const bob = cos(t * 2 - 0.1) * 0.03;
      p.chest.ry *= 0.35; p.hips.y -= 0.02;
      for (const a of [p.armL, p.armR]) arm(a, { x: -0.04, y: -0.5 + bob, z: 0.74, ex: 1, ey: -0.6, ez: -0.2, rx: -52, ry: -30, fist: 0.28, lift: -0.008 });
      p.head.rx = 2; p.face.browTilt = 7; p.face.brow = 0.25; p.face.open = 0.16; p.drag.rx = -2 + cos(t * 2) * 4;
      return p;
    },
  },
  hit: {
    frames: 3, fps: 11, loop: false,
    pose(t) { // sharp recoil, overshoot, recover
      const p = restPose(), g = K(t, [0, 1], [0.5, 0.6], [1, 0.12]);
      p.chest.rx = -26 * g; p.chest.ry = -24 * g; p.spine.rx = -10 * g; p.hips.z = -0.07 * g; p.hips.y = -0.03 * g; p.head.rx = 16 * g; p.head.ry = 22 * g; p.head.rz = 12 * g;
      p.root.sy = 1 - 0.05 * g; p.root.sx = 1 + 0.04 * g;
      arm(p.armL, { x: 0.22 + 0.62 * g, y: -0.9 + 0.75 * g, z: 0.08 + 0.35 * g, ex: 0.6, fist: 0.1 }); arm(p.armR, { x: 0.22 + 0.42 * g, y: -0.9 + 0.55 * g, z: 0.08 + 0.55 * g, ex: 0.8, fist: 0.1 });
      leg(p.legR, { z: -0.13 * g, pitch: 12 * g }); leg(p.legL, { z: 0.08 * g, pitch: -22 * g, y: 0.02 * g });
      p.hat.y = 0.055 * g; p.hat.rx = -13 * g; p.face.blink = g > 0.4 ? 0.85 : 0; p.face.open = 0.9 * g; p.face.browTilt = 14 * g; p.drag.rx = -20 * g;
      return p;
    },
  },
  death: {
    frames: 8, fps: 10, loop: false,
    pose(t, r) { // clutch, stagger, knees give, topple backwards, bounce, rest
      const p = restPose();
      const clutch = K(t, [0, 0.4], [0.14, 1], [0.45, 0.9], [0.62, 0]), knees = K(t, [0.14, 0], [0.42, 1], [0.6, 0.55], [0.72, 0]);
      const fall = K(t, [0.3, 0], [0.42, 0.1], [0.7, 1]), bounce = K(t, [0.7, 0], [0.78, 1], [0.88, 0]);
      const lie = cl((t - 0.62) / 0.12);
      const thick = r.build.hip[1] + r.build.belly * 0.4 + 0.035;
      p.root.rx = -90 * fall + 7 * bounce;
      p.root.y = thick * fall + 0.035 * bounce - 0.0;
      p.root.z = -0.18 * K(t, [0, 0], [0.3, 0.3], [0.7, 1]) + 0.42 * r.build.hipY * 2 * fall;
      p.hips.y = -0.17 * knees * (r.build.hipY / 0.4); p.hips.z = 0.04 * knees;
      p.chest.rx = 10 * clutch * (1 - fall) - 8 * fall + 6 * bounce; p.spine.rx = 5 * clutch * (1 - fall); p.chest.ry = 10 * clutch;
      p.head.rx = -9 * clutch + 13 * lie; p.head.ry = -6 * clutch + 38 * lie; p.head.rz = 12 * lie;
      const L = p.armL, R = p.armR;
      arm(L, { x: K(t, [0, 0.1], [0.14, -0.34], [0.45, -0.3], [0.7, 0.92]), y: K(t, [0, -0.7], [0.14, -0.3], [0.45, -0.32], [0.7, 0.25]), z: K(t, [0, 0.3], [0.14, 0.52], [0.45, 0.5], [0.7, 0.1], [0.78, 0.22], [0.9, -0.1]), ex: 0.7, ey: -0.3, ez: -0.4, fist: 0.35, ry: 40 * lie });
      arm(R, { x: K(t, [0, 0.2], [0.14, -0.22], [0.45, -0.2], [0.7, 0.8]), y: K(t, [0, -0.8], [0.14, -0.42], [0.45, -0.42], [0.7, -0.62]), z: K(t, [0, 0.2], [0.14, 0.52], [0.45, 0.5], [0.7, 0.14], [0.78, 0.25], [0.9, -0.1]), ex: 0.9, ey: -0.2, ez: -0.4, fist: 0.35, ry: 40 * lie });
      // Lying down, one knee stays up a little and the toes fall outwards.
      leg(p.legL, { z: 0.07 * knees + 0.1 * lie, x: 0.03 + 0.07 * lie, y: 0.2 * lie * r.build.hipY, yaw: 16 + 20 * lie, pitch: -14 * lie, kx: 0.5 });
      leg(p.legR, { z: -0.08 * knees, x: 0.02 + 0.05 * lie, yaw: 16 + 34 * lie, pitch: 30 * knees * (1 - fall) - 8 * lie, y: 0.04 * knees });
      p.hat.y = K(t, [0.3, 0], [0.55, 0.1], [0.72, 0.12], [0.88, 0.09]) * 0.55; p.hat.rx = K(t, [0.3, 0], [0.6, -14], [0.8, -24]);
      p.face.blink = K(t, [0, 0.2], [0.14, 0.9], [0.4, 0.35], [0.7, 1]); p.face.open = K(t, [0, 0.4], [0.14, 0.9], [0.6, 0.7], [1, 0.28]); p.face.browTilt = K(t, [0, 10], [0.6, 14], [1, 5]); p.face.lookY = 0.5;
      p.drag.rx = K(t, [0, 0], [0.5, 22], [0.7, 4], [1, 0]);
      p.root.sy = 1 - 0.05 * bounce;
      return p;
    },
  },
  vote: {
    frames: 4, fps: 10, loop: false,
    pose(t) { // coil, snap the arm out, overshoot, hold the accusation
      const p = restPose(), g = K(t, [0, -0.32], [0.34, 0.75], [0.67, 1.12], [1, 1]), u = cl(g);
      p.chest.ry = 26 * g; p.hips.ry = 8 * g; p.chest.rx = 5 * g; p.hips.z = 0.035 * g; p.hips.y = -0.022 * Math.abs(g); p.head.ry = -20 * g; p.head.rx = -2 + 3 * g;
      arm(p.armR, { x: 0.22 - 0.3 * u + 0.4 * cl(-g), y: -0.9 + 1.3 * u + 0.4 * cl(-g), z: 0.08 + 0.86 * u - 0.5 * cl(-g), ex: 1, ey: -0.4, ez: -0.2, fist: 0.04, rx: 2 });
      arm(p.armL, { x: 0.3, y: -0.62, z: 0.2, ex: 1, ey: 0.1, ez: -0.6, rz: -30, fist: 0.9 });
      leg(p.legR, { z: 0.08 * u, yaw: 6 }); leg(p.legL, { z: -0.08 * u, yaw: 22, x: 0.02 });
      p.face.browTilt = -13 * u; p.face.brow = -0.3 * u; p.face.open = 0.6 * K(t, [0.3, 0], [0.55, 1], [1, 0.5]); p.hat.rx = -4 * K(t, [0.4, 0], [0.6, 1], [1, 0]); p.hat.y = 0.012 * K(t, [0.4, 0], [0.6, 1], [0.9, 0]); p.drag.rx = 8 * g; p.drag.rz = 6 * g;
      return p;
    },
  },
  celebrate: {
    frames: 6, fps: 10, loop: true,
    pose(t) { // squash, jump with both fists up, land
      const p = restPose(), air = Math.max(0, Math.sin((t - 0.2) / 0.62 * Math.PI)) * (t > 0.2 && t < 0.82 ? 1 : 0), sq = t < 0.2 ? Math.sin((t / 0.2) * Math.PI) : t > 0.82 ? Math.sin(((t - 0.82) / 0.18) * Math.PI) : 0;
      p.root.y = air * 0.2; p.hips.y = -0.075 * sq; p.root.sy = 1 - 0.07 * sq + 0.05 * air; p.root.sx = 1 + 0.05 * sq - 0.025 * air;
      p.chest.rx = 9 * sq - 11 * air; p.head.rx = -10 * air + 4 * sq; p.head.rz = 5 * sin(t);
      const up = 0.35 + 0.65 * Math.max(air, 1 - sq);
      arm(p.armL, { x: 0.42, y: -0.6 + 1.42 * up, z: 0.22, ex: 1, ey: -0.2, ez: 0, fist: 1 }); arm(p.armR, { x: 0.36, y: -0.6 + 1.5 * up, z: 0.26, ex: 1, ey: -0.2, ez: 0, fist: 1 });
      leg(p.legL, { y: 0.05 * air, z: -0.09 * air, pitch: 28 * air, x: 0.03 }); leg(p.legR, { y: 0.09 * air, z: 0.05 * air, pitch: 18 * air, x: 0.03 });
      p.face.open = 0.85; p.face.wide = 1.2; p.face.brow = 0.8; p.face.blink = air > 0.5 ? 0.55 : 0; p.hat.y = 0.05 * K(t, [0.25, 0], [0.6, 1], [0.9, 0]); p.hat.rx = -6 * air; p.drag.rx = 10 * sq - 16 * air;
      return p;
    },
  },
  suspicious: {
    frames: 5, fps: 4, loop: true,
    pose(t) { // hunched, hands together, eyes darting before the head follows
      const p = restPose(), a = sin(t), e = sin(t + 0.12);
      p.hips.y = -0.035; p.spine.rx = 6; p.chest.rx = 9; p.chest.ry = a * 9; p.head.rx = -13; p.head.ry = a * 30; p.head.y = -0.02; p.hat.rx = 4; p.hat.y = -0.004;
      const rub = sin(t * 2) * 0.05;
      arm(p.armL, { x: -0.38, y: -0.42 + rub, z: 0.56, ex: 1, ey: -0.3, ez: -0.3, rx: -20, fist: 0.55, lift: 0.024 }); arm(p.armR, { x: -0.38, y: -0.42 - rub, z: 0.6, ex: 1, ey: -0.3, ez: -0.3, rx: -20, fist: 0.55, lift: 0.024 });
      leg(p.legL, { z: 0.03, kx: 0.05, yaw: 2 }); leg(p.legR, { z: -0.03, kx: 0.05, yaw: 2 });
      p.face.lookX = -e * 1.0; p.face.blink = 0.26; p.face.browTilt = -8; p.face.brow = -0.3; p.drag.rz = -a * 3;
      return p;
    },
  },
  vault: {
    frames: 6, fps: 7, loop: false,
    pose(t) { // a hand on the sill, the legs swing over it together, down on both feet
      const p = restPose(), up = K(t, [0.12, 0], [0.4, 1], [0.66, 1], [0.92, 0]), land = K(t, [0.8, 0], [0.92, 1], [1, 0.2]), dip = K(t, [0, 0], [0.12, 1], [0.26, 0]);
      p.hips.y = -0.05 * dip - 0.09 * land; p.hips.rz = -13 * up; p.spine.rx = 9 * dip + 7 * land; p.chest.rx = 12 * dip + 13 * up + 9 * land; p.chest.rz = 9 * up; p.head.rx = -9 * up; p.head.rz = 6 * up;
      arm(p.armR, { x: 0.3, y: -0.9 + 0.5 * dip - 0.02 * up, z: 0.1 + 0.6 * dip + 0.3 * up, ex: 0.8, ez: -0.7, fist: 0.2 });
      arm(p.armL, { x: 0.3 + 0.55 * up, y: -0.86 + 0.75 * up, z: 0.1 + 0.25 * up, ex: 0.7, ey: -0.3, fist: 0.35 });
      leg(p.legL, { y: 0.2 * up, z: 0.17 * up, x: 0.02 + 0.09 * up, pitch: -12 * up, kx: 0.35 }); leg(p.legR, { y: 0.17 * up, z: 0.09 * up, x: -0.05 * up, pitch: 14 * up, kx: 0.2 });
      p.face.brow = 0.4 * up; p.hat.y = 0.03 * K(t, [0.5, 0], [0.75, 1], [0.95, 0]); p.drag.rx = -14 * up + 9 * land;
      return p;
    },
  },
};

export const CLIPS: Readonly<Record<AnimId, Clip>> = clips;
export const clipPhase = (c: Clip, i: number): number => (c.loop ? i / c.frames : c.frames > 1 ? i / (c.frames - 1) : 1);
