import * as THREE from 'three';
import { B, restPose, type Pose, type Rest, type Skeleton } from '../rig/skeleton';

const HL = 0, HR = 1, SL = 2, SR = 3, HEAD = 4, AL = 5, AR = 6, FL = 7, FR = 8, COUNT = 9;
const STEP = 1 / 120, PULL = 9.5, REST_AFTER = 1, LONGEST = 4;
const D = 180 / Math.PI, clamp = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), V = new THREE.Vector3();

/**
 * A body with nobody left to hold it up: nine weights tied together, pushed by the shot and dropped on the floor. Units are
 * those of the model, the origin is where the feet stood and the axes are those of the world.
 */
export class Ragdoll {
  private readonly p = new Float64Array(COUNT * 3);
  private readonly q = new Float64Array(COUNT * 3);
  /** i, j, shortest, longest. */
  private readonly ties: [number, number, number, number][];
  private readonly thick: number[];
  private t = 0;
  private left = 0;
  settled = false;

  /** `turn`: yaw of the body when it was hit; `push`: which way it is thrown, tiles per second. */
  constructor(skel: Skeleton, private readonly rest: Rest, turn: number, push: { x: number; y: number }) {
    const W = skel.world, j = rest.joint, spin = new THREE.Matrix4().makeRotationY(turn);
    [B.thighL, B.thighR, B.armL, B.armR, B.head, B.handL, B.handR, B.footL, B.footR].forEach((b, i) => {
      V.setFromMatrixPosition(W[b]!); if (i === HEAD) V.set(0, rest.headY - j.head.y, 0).applyMatrix4(W[b]!);
      V.applyMatrix4(spin); this.p[i * 3] = V.x; this.p[i * 3 + 1] = V.y; this.p[i * 3 + 2] = V.z;
    });
    const hip = rest.build.legX * 2, sh = rest.build.shoulderX * 2, up = j.armL.y - j.thighL.y, slant = Math.hypot(up, (sh - hip) / 2), cross = Math.hypot(up, (sh + hip) / 2);
    const neck = rest.headY - j.armL.y, skull = Math.hypot(neck, sh / 2), arm = rest.upper + rest.fore, leg = rest.thigh + rest.shin, far = rest.headY - j.thighL.y;
    this.ties = [
      [HL, HR, hip, hip], [SL, SR, sh, sh], [HL, SL, slant, slant], [HR, SR, slant, slant], [HL, SR, cross, cross], [HR, SL, cross, cross],
      [HEAD, SL, skull, skull], [HEAD, SR, skull, skull], [HEAD, HL, far * 0.9, far * 1.04], [HEAD, HR, far * 0.9, far * 1.04],
      [SL, AL, arm * 0.45, arm], [SR, AR, arm * 0.45, arm], [HL, FL, leg * 0.5, leg], [HR, FR, leg * 0.5, leg],
      [FL, FR, 0.13, 9], [AL, HR, 0.2, 9], [AR, HL, 0.2, 9], [AL, HEAD, 0.24, 9], [AR, HEAD, 0.24, 9], [FL, SL, 0.3, 9], [FR, SR, 0.3, 9],
    ];
    const body = rest.build.hip[1] + 0.012;
    this.thick = [body, body, body, body, rest.build.head * 0.86, 0.045, 0.045, rest.ankleY * 0.9, rest.ankleY * 0.9];
    // The shoulders take the blow, the feet stay behind: that is what topples it.
    const force = [0.45, 0.5, 1.05, 0.85, 1.1, 1.5, 1.2, 0, 0.12];
    for (let i = 0; i < COUNT; i++) { const f = force[i]! * STEP; this.q[i * 3] = this.p[i * 3]! - push.x * f; this.q[i * 3 + 1] = this.p[i * 3 + 1]! - (i > 6 ? 0 : 0.5 * STEP); this.q[i * 3 + 2] = this.p[i * 3 + 2]! - push.y * f; }
  }

  /** `all`: straight to how it ends up lying. */
  step(dt: number, all = false): void {
    if (this.settled) return;
    this.left += all ? LONGEST : Math.min(dt, 0.1);
    while (this.left >= STEP && !this.settled) { this.left -= STEP; this.tick(); }
  }
  private tick(): void {
    const { p, q } = this; this.t += STEP; let most = 0;
    for (let i = 0; i < COUNT; i++) {
      const o = i * 3, floor = this.thick[i]!, down = p[o + 1]! <= floor + 0.004, grip = down ? 0.8 : 0.997;
      const vx = (p[o]! - q[o]!) * grip, vy = (p[o + 1]! - q[o + 1]!) * 0.997, vz = (p[o + 2]! - q[o + 2]!) * grip;
      most = Math.max(most, Math.hypot(vx, vy, vz) / STEP);
      q[o] = p[o]!; q[o + 1] = p[o + 1]!; q[o + 2] = p[o + 2]!;
      p[o] = p[o]! + vx; p[o + 1] = p[o + 1]! + vy - PULL * STEP * STEP; p[o + 2] = p[o + 2]! + vz;
    }
    for (let n = 0; n < 8; n++) {
      for (const [i, j, lo, hi] of this.ties) {
        const a = i * 3, b = j * 3, dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!, d = Math.hypot(dx, dy, dz) || 1e-6, want = Math.max(lo, Math.min(hi, d));
        if (want === d) continue;
        const k = ((d - want) / d) * 0.5;
        p[a] = p[a]! + dx * k; p[a + 1] = p[a + 1]! + dy * k; p[a + 2] = p[a + 2]! + dz * k; p[b] = p[b]! - dx * k; p[b + 1] = p[b + 1]! - dy * k; p[b + 2] = p[b + 2]! - dz * k;
      }
      for (let i = 0; i < COUNT; i++) { const o = i * 3 + 1, floor = this.thick[i]!; if (p[o]! < floor) { const fall = p[o]! - q[o]!; p[o] = floor; if (fall < 0) q[o] = floor + fall * 0.12; } }
    }
    if ((this.t > REST_AFTER && most < 0.09) || this.t > LONGEST) this.settled = true;
  }
  private get(i: number, out: THREE.Vector3): THREE.Vector3 { return out.set(this.p[i * 3]!, this.p[i * 3 + 1]!, this.p[i * 3 + 2]!); }

  /** The pose, and in `at` how the whole model lies: still without the place and the size of the body. */
  shape(at: THREE.Matrix4): Pose {
    const { rest } = this, j = rest.joint, pose = restPose();
    const hl = this.get(HL, new THREE.Vector3()), hr = this.get(HR, new THREE.Vector3()), sl = this.get(SL, new THREE.Vector3()), sr = this.get(SR, new THREE.Vector3());
    const hips = hl.clone().add(hr).multiplyScalar(0.5), neck = sl.clone().add(sr).multiplyScalar(0.5);
    Y.copy(neck).sub(hips).normalize(); X.copy(sl).sub(sr).add(hl).sub(hr); X.addScaledVector(Y, -X.dot(Y)).normalize(); Z.crossVectors(X, Y);
    at.makeBasis(X, Y, Z).setPosition(hips.addScaledVector(Y, -j.hips.y));
    const inv = at.clone().invert(), local = (i: number): THREE.Vector3 => this.get(i, new THREE.Vector3()).applyMatrix4(inv), L = rest.upper + rest.fore;
    const h = local(HEAD); h.y -= j.armL.y; pose.head.rx = clamp(Math.atan2(h.z, h.y) * D, 42) + 9; pose.head.rz = clamp(-Math.atan2(h.x, h.y) * D, 42);
    for (const [a, s, i, sh] of [[pose.armL, 1, AL, j.armL], [pose.armR, -1, AR, j.armR]] as const) { const v = local(i); Object.assign(a, { x: (s * (v.x - sh.x)) / L, y: (v.y - sh.y) / L, z: v.z / L, ex: 0.8, ey: -0.1, ez: -0.5, fist: 0.3 }); }
    for (const [l, s, i, ft] of [[pose.legL, 1, FL, j.footL], [pose.legR, -1, FR, j.footR]] as const) { const v = local(i); Object.assign(l, { x: s * (v.x - ft.x), y: v.y - rest.ankleY, z: v.z, yaw: 32, pitch: 24, kx: 0.4 }); }
    pose.face.blink = 1; pose.face.open = 0.35; pose.face.browTilt = 6; pose.hat.y = 0.03; pose.hat.rx = -9;
    return pose;
  }
}
