import * as THREE from 'three';
import type { BodyType } from '@deadwood/shared';

/** Bone order is the row layout of the bone texture. */
export const BONES = [
  'root', 'hips', 'spine', 'chest', 'neck', 'head', 'hat', 'jaw', 'mouth', 'browL', 'browR', 'lidL', 'lidR', 'eyeL', 'eyeR',
  'armL', 'foreL', 'handL', 'fingL', 'armR', 'foreR', 'handR', 'fingR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
  'tailB', 'tailL', 'tailR', 'hair', 'beard', 'capeU', 'capeL', 'bag', 'knot',
] as const;
export type BoneName = (typeof BONES)[number];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i])) as Record<BoneName, number>;
export const BONE_COUNT = BONES.length;

/** Proportions in world units. Heads are about a third of the figure: readable at 100 px. */
export interface Build {
  hipY: number;
  /** Height of the neck joint. */
  neckY: number;
  shoulderX: number;
  /** Half width / half depth of the torso at hip, waist and chest. */
  hip: [number, number];
  waist: [number, number];
  chest: [number, number];
  /** How far the belly pushes forward. */
  belly: number;
  legX: number;
  legR: number;
  armR: number;
  armLen: number;
  head: number;
  headW: number;
  headH: number;
  footLen: number;
}
export const BUILDS: Record<BodyType, Build> = {
  average: { hipY: 0.4, neckY: 0.8, shoulderX: 0.185, hip: [0.142, 0.112], waist: [0.138, 0.108], chest: [0.178, 0.126], belly: 0.012, legX: 0.078, legR: 0.066, armR: 0.052, armLen: 0.36, head: 0.225, headW: 1, headH: 1.03, footLen: 0.2 },
  slim: { hipY: 0.42, neckY: 0.82, shoulderX: 0.158, hip: [0.122, 0.098], waist: [0.105, 0.088], chest: [0.148, 0.106], belly: 0, legX: 0.068, legR: 0.054, armR: 0.043, armLen: 0.37, head: 0.215, headW: 0.93, headH: 1.08, footLen: 0.185 },
  stout: { hipY: 0.33, neckY: 0.76, shoulderX: 0.225, hip: [0.215, 0.185], waist: [0.262, 0.226], chest: [0.212, 0.168], belly: 0.05, legX: 0.1, legR: 0.076, armR: 0.063, armLen: 0.34, head: 0.225, headW: 1.13, headH: 0.96, footLen: 0.2 },
  tall: { hipY: 0.52, neckY: 1.0, shoulderX: 0.2, hip: [0.13, 0.105], waist: [0.124, 0.1], chest: [0.186, 0.122], belly: 0, legX: 0.078, legR: 0.06, armR: 0.05, armLen: 0.45, head: 0.215, headW: 0.9, headH: 1.16, footLen: 0.215 },
  short: { hipY: 0.28, neckY: 0.61, shoulderX: 0.17, hip: [0.15, 0.125], waist: [0.155, 0.13], chest: [0.165, 0.128], belly: 0.025, legX: 0.076, legR: 0.066, armR: 0.052, armLen: 0.29, head: 0.24, headW: 1.08, headH: 0.98, footLen: 0.195 },
};

export interface Rest {
  build: Build;
  /** Joint positions in the rest pose, model space (z forward, +x is the character's left). */
  joint: Record<BoneName, THREE.Vector3>;
  inverse: THREE.Matrix4[];
  thigh: number;
  shin: number;
  upper: number;
  fore: number;
  ankleY: number;
  /** Centre of the head. */
  headY: number;
}

export function makeRest(body: BodyType): Rest {
  const b = BUILDS[body];
  const ankleY = 0.075;
  const kneeY = ankleY + (b.hipY - ankleY) * 0.5;
  const upper = b.armLen * 0.46, fore = b.armLen * 0.4;
  const shY = b.neckY - 0.075;
  const headY = b.neckY + b.head * 0.86;
  const eyeY = headY + 0.012, eyeZ = b.head * 0.74;
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const mid = (t: number): number => b.hipY + (b.neckY - b.hipY) * t;
  const side = (s: 1 | -1) => ({
    arm: v(s * b.shoulderX, shY, 0), fore: v(s * b.shoulderX, shY - upper, 0), hand: v(s * b.shoulderX, shY - upper - fore, 0),
    fing: v(s * b.shoulderX, shY - upper - fore - 0.045, 0.012),
    thigh: v(s * b.legX, b.hipY, 0), shin: v(s * b.legX, kneeY, 0), foot: v(s * b.legX, ankleY, 0),
    brow: v(s * 0.078, eyeY + 0.078, eyeZ + 0.02), lid: v(s * 0.078, eyeY, eyeZ),
  });
  const L = side(1), R = side(-1);
  const joint: Record<BoneName, THREE.Vector3> = {
    root: v(0, 0, 0), hips: v(0, b.hipY, 0), spine: v(0, mid(0.25), 0), chest: v(0, mid(0.55), 0), neck: v(0, b.neckY - 0.03, 0), head: v(0, b.neckY + 0.02, 0),
    hat: v(0, headY + b.head * b.headH * 0.62, -0.02), jaw: v(0, headY - 0.04, 0.02), mouth: v(0, headY - b.head * 0.44, b.head * 0.86),
    browL: L.brow, browR: R.brow, lidL: L.lid, lidR: R.lid, eyeL: L.lid.clone(), eyeR: R.lid.clone(),
    armL: L.arm, foreL: L.fore, handL: L.hand, fingL: L.fing, armR: R.arm, foreR: R.fore, handR: R.hand, fingR: R.fing,
    thighL: L.thigh, shinL: L.shin, footL: L.foot, thighR: R.thigh, shinR: R.shin, footR: R.foot,
    tailB: v(0, b.hipY + 0.03, -b.hip[1]), tailL: v(b.hip[0], b.hipY + 0.03, 0.02), tailR: v(-b.hip[0], b.hipY + 0.03, 0.02),
    hair: v(0, headY + 0.02, -b.head * 0.85), beard: v(0, headY - b.head * 0.62, b.head * 0.6),
    capeU: v(0, b.neckY - 0.05, -b.chest[1]), capeL: v(0, mid(0.35), -b.chest[1] - 0.06), bag: v(b.hip[0] + 0.03, mid(0.75), 0), knot: v(0, b.neckY - 0.03, -b.chest[1] * 0.8),
  };
  return {
    build: b, joint, thigh: b.hipY - kneeY, shin: kneeY - ankleY, upper, fore, ankleY, headY,
    inverse: BONES.map((n) => new THREE.Matrix4().makeTranslation(-joint[n].x, -joint[n].y, -joint[n].z)),
  };
}

// -------------------------------------------------------------------- pose

export interface ArmPose {
  /** Hand target relative to the shoulder, in arm lengths. x is outwards for both arms. */
  x: number; y: number; z: number;
  /** Direction the elbow points to. */
  ex: number; ey: number; ez: number;
  /** Wrist rotation, degrees. */
  rx: number; ry: number; rz: number;
  /** 0 open hand, 1 fist; `point` keeps the index finger out through the finger bone staying straight. */
  fist: number;
  /** Shoulder lift in world units. */
  lift: number;
}
export interface LegPose {
  /** Ankle offset from its rest position, world units, model space (does not follow the hips). */
  x: number; y: number; z: number;
  pitch: number; yaw: number;
  /** Knee direction, x outwards. */
  kx: number;
}
export interface Euler { rx: number; ry: number; rz: number }
export interface Pose {
  root: Euler & { x: number; y: number; z: number; sx: number; sy: number };
  hips: Euler & { x: number; y: number; z: number };
  spine: Euler;
  chest: Euler & { s: number };
  head: Euler & { y: number };
  hat: { y: number; rx: number; rz: number };
  armL: ArmPose; armR: ArmPose; legL: LegPose; legR: LegPose;
  face: { blink: number; brow: number; browTilt: number; open: number; wide: number; lookX: number; lookY: number };
  /** Secondary motion: coat tails, hair, cape. Degrees. */
  drag: { rx: number; rz: number };
}
const arm = (): ArmPose => ({ x: 0.22, y: -0.93, z: 0.08, ex: 0.5, ey: 0, ez: -1, rx: 0, ry: 0, rz: 0, fist: 0.45, lift: 0 });
const leg = (): LegPose => ({ x: 0.012, y: 0, z: 0, pitch: 0, yaw: 9, kx: 0.18 });
export const restPose = (): Pose => ({
  root: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, z: 0, sx: 1, sy: 1 }, hips: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, z: 0 }, spine: { rx: 0, ry: 0, rz: 0 },
  chest: { rx: 0, ry: 0, rz: 0, s: 1 }, head: { rx: 0, ry: 0, rz: 0, y: 0 }, hat: { y: 0, rx: 0, rz: 0 },
  armL: arm(), armR: arm(), legL: leg(), legR: leg(),
  face: { blink: 0, brow: 0, browTilt: 0, open: 0, wide: 1, lookX: 0, lookY: 0 }, drag: { rx: 0, rz: 0 },
});

const D = Math.PI / 180;
/** How far the palms turn from facing forward to facing the thighs, degrees. The fingers close towards the palm. */
export const PALM_TURN = 62;
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
const ZERO = new THREE.Vector3(0, 0, 0);

/** Evaluates poses into bone matrices. Limbs are solved by two-bone IK so feet stay planted and hands reach. */
export class Skeleton {
  readonly world: THREE.Matrix4[] = BONES.map(() => new THREE.Matrix4());
  private readonly tmp = new THREE.Matrix4();
  private readonly tmp2 = new THREE.Matrix4();
  /** How far an arm may be drawn out beyond its length. */
  armStretch = 1.1;
  constructor(readonly rest: Rest) {}

  private child(bone: BoneName, parent: BoneName, e: Euler, dx = 0, dy = 0, dz = 0, s: V3s = ONE): void {
    const j = this.rest.joint, a = j[bone], p = j[parent];
    const m = this.world[B[bone]] as THREE.Matrix4;
    this.tmp.makeRotationFromEuler(new THREE.Euler(e.rx * D, e.ry * D, e.rz * D, 'YXZ'));
    if (s !== ONE) this.tmp.scale(new THREE.Vector3(s[0], s[1], s[2]));
    this.tmp.setPosition(a.x - p.x + dx, a.y - p.y + dy, a.z - p.z + dz);
    m.multiplyMatrices(this.world[B[parent]] as THREE.Matrix4, this.tmp);
  }

  /** Limb from `from` to `to`; bends towards `pole`. `back` = -1 when the joint bends backwards (elbows). */
  private limb(up: BoneName, low: BoneName, from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3, a: number, b: number, back: 1 | -1, most = 1.1): THREE.Vector3 {
    const dir = to.clone().sub(from);
    let d = dir.length();
    dir.divideScalar(d || 1);
    const max = (a + b) * 0.999;
    let k = 1;
    if (d > max) { k = Math.min(most, d / max); d = Math.min(d, max * k); }
    const A = a * k, C = b * k;
    d = Math.max(d, Math.abs(A - C) + 0.005);
    const ca = THREE.MathUtils.clamp((A * A + d * d - C * C) / (2 * A * d), -1, 1);
    const sa = Math.sqrt(1 - ca * ca);
    const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
    if (perp.lengthSq() < 1e-8) perp.set(0, 0, back);
    perp.normalize();
    const mid = from.clone().addScaledVector(dir, A * ca).addScaledVector(perp, A * sa);
    const end = from.clone().addScaledVector(dir, d);
    this.aim(up, from, mid, perp, back, k);
    this.aim(low, mid, end, perp, back, k);
    return end;
  }
  private aim(bone: BoneName, p: THREE.Vector3, q: THREE.Vector3, pole: THREE.Vector3, back: 1 | -1, stretch: number): void {
    Y.copy(p).sub(q).normalize();
    X.crossVectors(Y, Z.copy(pole).multiplyScalar(back)).normalize();
    Z.crossVectors(X, Y);
    const m = this.world[B[bone]] as THREE.Matrix4;
    m.makeBasis(X, Y, Z);
    if (stretch !== 1) m.scale(new THREE.Vector3(1, stretch, 1));
    m.setPosition(p);
  }

  pose(p: Pose): void {
    const r = this.rest, j = r.joint, W = this.world;
    const root = W[0] as THREE.Matrix4;
    root.makeRotationFromEuler(new THREE.Euler(p.root.rx * D, p.root.ry * D, p.root.rz * D, 'YXZ')).scale(new THREE.Vector3(p.root.sx, p.root.sy, p.root.sx));
    root.setPosition(p.root.x, p.root.y, p.root.z);
    this.child('hips', 'root', p.hips, p.hips.x, p.hips.y, p.hips.z);
    this.child('spine', 'hips', p.spine);
    this.child('chest', 'spine', p.chest, 0, 0, 0, [p.chest.s, 1, p.chest.s]);
    this.child('neck', 'chest', { rx: p.head.rx * 0.35, ry: p.head.ry * 0.35, rz: p.head.rz * 0.35 });
    this.child('head', 'neck', { rx: p.head.rx * 0.65 - 9, ry: p.head.ry * 0.65, rz: p.head.rz * 0.65 }, 0, p.head.y);
    this.child('hat', 'head', { rx: p.hat.rx, ry: 0, rz: p.hat.rz }, 0, p.hat.y);
    const f = p.face;
    this.child('jaw', 'head', { rx: f.open * 9, ry: 0, rz: 0 }, 0, -f.open * 0.012);
    this.child('mouth', 'jaw', { rx: 0, ry: 0, rz: 0 }, 0, 0, 0, [Math.max(0.02, f.wide * Math.min(1, f.open * 3)), Math.max(0.02, f.open), Math.min(1, 0.05 + f.open * 3)]);
    for (const [s, brow, lid, eye] of [[1, 'browL', 'lidL', 'eyeL'], [-1, 'browR', 'lidR', 'eyeR']] as const) {
      this.child(brow, 'head', { rx: 0, ry: 0, rz: s * f.browTilt }, 0, f.brow * 0.03);
      this.child(lid, 'head', { rx: f.blink * 105, ry: 0, rz: 0 });
      this.child(eye, 'head', { rx: -f.lookY * 24, ry: f.lookX * 26, rz: 0 });
    }
    for (const [s, a, up, low, hand, fing] of [[1, p.armL, 'armL', 'foreL', 'handL', 'fingL'], [-1, p.armR, 'armR', 'foreR', 'handR', 'fingR']] as const) {
      const chest = W[B.chest] as THREE.Matrix4;
      const sh = new THREE.Vector3(j[up].x - j.chest.x, j[up].y - j.chest.y + a.lift, 0).applyMatrix4(chest);
      const L = r.upper + r.fore;
      const to = new THREE.Vector3(j[up].x - j.chest.x + s * a.x * L, j[up].y - j.chest.y + a.lift + a.y * L, a.z * L).applyMatrix4(chest);
      const pole = new THREE.Vector3(s * a.ex, a.ey, a.ez).transformDirection(chest);
      const end = this.limb(up, low, sh, to, pole, r.upper, r.fore, -1, this.armStretch);
      const h = W[B[hand]] as THREE.Matrix4;
      h.copy(W[B[low]] as THREE.Matrix4).setPosition(ZERO);
      this.tmp.makeRotationFromEuler(new THREE.Euler(a.rx * D, s * a.ry * D, s * a.rz * D, 'YXZ'));
      h.multiply(this.tmp).setPosition(end);
      this.child(fing, hand, { rx: 0, ry: 0, rz: 0 });
      const turn = s * -PALM_TURN * D;
      this.tmp.makeRotationY(turn).multiply(this.tmp2.makeRotationX(a.fist * -78 * D)).multiply(this.tmp2.makeRotationY(-turn));
      (W[B[fing]] as THREE.Matrix4).multiply(this.tmp);
    }
    const rootOnly = root;
    for (const [s, l, th, sh, ft] of [[1, p.legL, 'thighL', 'shinL', 'footL'], [-1, p.legR, 'thighR', 'shinR', 'footR']] as const) {
      const hip = new THREE.Vector3(j[th].x, j[th].y - j.hips.y, 0).applyMatrix4(W[B.hips] as THREE.Matrix4);
      const to = new THREE.Vector3(j[ft].x + s * l.x, r.ankleY + l.y, l.z).applyMatrix4(rootOnly);
      const pole = new THREE.Vector3(s * l.kx, 0, 1).transformDirection(rootOnly);
      const end = this.limb(th, sh, hip, to, pole, r.thigh, r.shin, 1);
      const m = W[B[ft]] as THREE.Matrix4;
      m.copy(rootOnly);
      this.tmp2.makeRotationFromEuler(new THREE.Euler(l.pitch * D, s * l.yaw * D, 0, 'YXZ'));
      m.multiply(this.tmp2).setPosition(end);
    }
    const g = p.drag;
    this.child('tailB', 'hips', { rx: g.rx, ry: 0, rz: g.rz });
    this.child('tailL', 'hips', { rx: g.rx * 0.6, ry: 0, rz: g.rz + Math.abs(g.rx) * 0.12 });
    this.child('tailR', 'hips', { rx: g.rx * 0.6, ry: 0, rz: g.rz - Math.abs(g.rx) * 0.12 });
    this.child('hair', 'head', { rx: g.rx * 0.8, ry: 0, rz: g.rz });
    this.child('beard', 'jaw', { rx: -g.rx * 0.35, ry: 0, rz: g.rz * 0.6 });
    this.child('capeU', 'chest', { rx: g.rx * 0.55, ry: 0, rz: g.rz * 0.5 });
    this.child('capeL', 'capeU', { rx: g.rx * 0.8, ry: 0, rz: g.rz });
    this.child('bag', 'chest', { rx: g.rx * 0.7, ry: 0, rz: g.rz });
    this.child('knot', 'chest', { rx: g.rx, ry: 0, rz: g.rz });
  }

  /** Writes 3x4 row-major skin matrices (world * inverse rest), optionally pre-multiplied, into a float texture row. */
  write(out: Float32Array, row: number, pre: THREE.Matrix4 | null, headless = false): void {
    for (let i = 0; i < BONE_COUNT; i++) {
      this.tmp.multiplyMatrices(this.world[i] as THREE.Matrix4, this.rest.inverse[i] as THREE.Matrix4);
      if (pre) this.tmp.premultiply(pre);
      // The whole head shrinks to a point inside the collar.
      if (headless && HEAD.has(i)) { this.tmp2.copy(this.world[B.neck] as THREE.Matrix4); if (pre) this.tmp2.premultiply(pre); const q = this.tmp2.elements; this.tmp.makeScale(0, 0, 0).setPosition(q[12]!, q[13]! - 0.03, q[14]!); }
      const e = this.tmp.elements;
      const o = (row * BONE_COUNT + i) * 12;
      for (let k = 0; k < 3; k++) for (let c = 0; c < 4; c++) out[o + k * 4 + c] = e[c * 4 + k] as number;
    }
  }
}
const HEAD: ReadonlySet<number> = new Set((['head', 'hat', 'jaw', 'mouth', 'browL', 'browR', 'lidL', 'lidR', 'eyeL', 'eyeR', 'hair', 'beard'] as const).map((n) => B[n]));
type V3s = readonly [number, number, number];
const ONE: V3s = [1, 1, 1];
