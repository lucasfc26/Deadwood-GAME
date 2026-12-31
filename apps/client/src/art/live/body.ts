import * as THREE from 'three';
import { PERSON, type AnimId, type Appearance } from '@deadwood/shared';
import type { LiveBody, OwnBody, Reach } from '../../contracts';
import { CLIPS } from '../anims/anims';
import { boneTexture } from '../rig/bake';
import { Ragdoll } from './ragdoll';
import { B, Skeleton, type ArmPose, type Pose } from '../rig/skeleton';
import { buildCharacter } from '../wardrobe/character';
import { simplify, triangles } from './simplify';

type Tree = { [k: string]: number | Tree };
function blend(a: Tree, b: Tree, k: number): void {
  for (const key of Object.keys(a)) {
    const x = a[key], y = b[key];
    if (typeof x === 'number' && typeof y === 'number') a[key] = x + (y - x) * k;
    else if (typeof x === 'object' && typeof y === 'object') blend(x, y, k);
  }
}
const CHEST = new THREE.Matrix4(), SIZE = new THREE.Matrix4(), WRIST = new THREE.Vector3(), V = new THREE.Vector3();
const FADE_S = 0.16;
/** Beyond this the coarse mesh serves, and beyond the next the pose is only worked out every third frame. */
const COARSE = 11, LAZY = 18;

export interface Outfit { fine: THREE.InstancedBufferGeometry; coarse: THREE.InstancedBufferGeometry; rest: ReturnType<typeof buildCharacter>['rest']; height: number; tris: [number, number] }
export function tailor(a: Appearance): Outfit {
  const m = buildCharacter(a), fine = m.builder.build(), coarse = simplify(fine, 0.035), r = m.rest;
  return { fine, coarse, rest: r, height: r.headY + r.build.head * (m.hasHat ? 1.45 : 1.1), tris: [triangles(fine), triangles(coarse)] };
}

export class Body implements LiveBody {
  x = 0; y = 0; z = 0; yaw = 0; alpha = 1; indoors = false; hidden = false;
  look: LiveBody['look'] = 'clear';
  own: OwnBody | null = null;
  arms: LiveBody['arms'] = null;
  legs = 0;
  push: LiveBody['push'] = null;
  private fall: Ragdoll | null = null;
  /** The skeleton stands somewhere already. */
  private alive = false;
  private readonly tex = boneTexture(1);
  private readonly skel: Skeleton;
  private readonly at = new THREE.Matrix4();
  private readonly meshes: [THREE.Mesh, THREE.Mesh];
  private readonly mats: THREE.RawShaderMaterial[];
  private anim: AnimId = 'idle';
  private t = Math.random() * 3;
  private rate = 1;
  private before: { anim: AnimId; t: number } | null = null;
  private fade = 1;
  private frame = Math.floor(Math.random() * 3);
  private posed = false;

  constructor(readonly outfit: Outfit, make: (indoors: boolean, decal: boolean, own: Record<string, { value: unknown }>) => THREE.RawShaderMaterial) {
    this.skel = new Skeleton(outfit.rest);
    const own = { uBones: { value: this.tex }, uTint: { value: new THREE.Vector4() }, uAlpha: { value: 1 } };
    this.mats = [make(false, false, own), make(false, true, own), make(true, false, own), make(true, true, own)];
    this.tint = own.uTint.value; this.fadeTo = own.uAlpha;
    this.meshes = [outfit.fine, outfit.coarse].map((g) => { const m = new THREE.Mesh(g, this.mats[0]); m.frustumCulled = false; m.matrixAutoUpdate = false; return m; }) as unknown as [THREE.Mesh, THREE.Mesh];
  }
  private readonly tint: THREE.Vector4;
  private readonly fadeTo: { value: number };
  get eyes(): number { return this.outfit.rest.joint.eyeL.y * PERSON; }
  get height(): number { return this.outfit.height * PERSON; }

  play(anim: AnimId, rate: number, atEnd = false): void {
    this.rate = rate;
    if (anim === this.anim) return;
    if (this.fall) { this.fall = null; this.before = null; this.anim = 'idle'; this.fade = 1; this.t = 0; if (anim === 'idle') { this.posed = false; return; } }
    const gait = (a: AnimId): boolean => a === 'walk' || a === 'carry';
    this.before = atEnd ? null : { anim: this.anim, t: this.t };
    if (!(gait(anim) && gait(this.anim))) this.t = atEnd ? 1e4 : 0;
    this.anim = anim; this.fade = 0; this.posed = false;
    if (anim === 'death') this.drop(atEnd);
  }
  /** From here on it is only weight. */
  private drop(atEnd: boolean): void {
    if (!this.alive || atEnd) this.skel.pose(this.pose('idle', 0));
    const to = this.push ?? { x: -Math.sin(this.yaw + 0.5) * 1.7, y: -Math.cos(this.yaw + 0.5) * 1.7 }; this.push = null; this.before = null;
    this.fall = new Ragdoll(this.skel, this.outfit.rest, this.yaw, to); if (atEnd) this.fall.step(0, true);
  }
  private pose(anim: AnimId, t: number): Pose { const c = CLIPS[anim], k = (t * c.fps) / c.frames; return c.pose(c.loop ? k % 1 : Math.min(1, k), this.outfit.rest); }
  step(dt: number): void {
    this.t += dt * this.rate; if (this.fall && !this.fall.settled) { this.fall.step(dt); this.posed = false; }
    if (this.before) { this.fade += dt / FADE_S; if (this.fade >= 1) this.before = null; }
  }
  /** The mesh to draw, already in its pose. */
  dress(distance: number, lod: boolean): { mesh: THREE.Mesh; tris: number } {
    const coarse = lod && distance > COARSE ? 1 : 0;
    this.frame++;
    if (!this.posed || !lod || distance < LAZY || this.frame % 3 === 0) {
      const p = this.fall ? this.fall.shape(this.at) : this.pose(this.anim, this.t);
      if (this.before) { const k = 1 - this.fade; blend(p as unknown as Tree, this.pose(this.before.anim, this.before.t) as unknown as Tree, k * k * (3 - 2 * k)); }
      const o = this.own;
      if (this.fall) { this.at.premultiply(SIZE.makeScale(PERSON, PERSON, PERSON).setPosition(this.x, this.z, this.y)); this.skel.armStretch = 1.1; this.skel.pose(p); }
      else if (o) this.asOwner(p, o); else this.asSeen(p);
      this.alive = true;
      this.skel.write(this.tex.image.data as Float32Array, 0, this.at, o !== null); this.tex.needsUpdate = true; this.posed = true;
    }
    const mesh = this.meshes[coarse], i = this.indoors ? 2 : 0, g = mesh.geometry, clear = this.look === 'clear' && this.alpha > 0.99;
    mesh.material = g.groups.length > 1 ? [this.mats[i]!, this.mats[i + 1]!] : this.mats[i]!;
    // Ghosts and those fading in are seen through; everybody else is solid and hides what is behind.
    const m = this.mats[i]!; if (m.transparent === clear) { m.transparent = !clear; m.depthWrite = true; }
    if (this.look === 'dark') this.tint.set(0.006, 0.007, 0.014, 0.97); else if (this.look === 'ghost') this.tint.set(0.55, 0.8, 1, 0.55); else this.tint.w = 0;
    this.fadeTo.value = this.alpha * (this.look === 'ghost' ? 0.5 : 1);
    return { mesh, tris: this.outfit.tris[coarse] };
  }
  /** As everybody else sees it. */
  private asSeen(p: Pose): void {
    const { arms } = this;
    if (this.legs !== 0) { const turn = this.legs * (180 / Math.PI); p.root.ry += turn; p.hips.ry *= 0.6; p.spine.ry -= turn * 0.5; p.chest.ry = p.chest.ry * 0.3 - turn * 0.5; }
    this.at.makeRotationY(this.yaw).scale(V.set(PERSON, PERSON, PERSON)).setPosition(this.x, this.z, this.y);
    const most = arms ? Math.max(arms.left.weight, arms.right.weight) : 0;
    p.chest.ry *= 1 - 0.7 * most * (this.anim === 'walk' && this.legs === 0 ? 1 : 0);
    this.skel.armStretch = 1.1 + 0.3 * most; this.skel.pose(p);
    if (arms && most > 0.01) this.hold(p, arms.left, arms.right);
  }
  private hold(p: Pose, left: Reach, right: Reach): void {
    CHEST.multiplyMatrices(this.at, this.skel.world[B.chest]!).invert();
    this.reach(p.armL, left, 1); this.reach(p.armR, right, -1);
    this.skel.pose(p);
  }
  /** Seen through its own eyes: the chest stays under the look, the legs turn below it and the hands go where they are wanted. */
  private asOwner(p: Pose, o: OwnBody): void {
    const D = 180 / Math.PI, turn = o.legs * D;
    p.root.ry += turn; p.hips.ry *= 0.6; p.spine.ry -= turn * 0.5; p.chest.ry = p.chest.ry * 0.4 - turn * 0.5; p.chest.rx = p.chest.rx * 0.5 - 12 * o.down; p.spine.rx -= 6 * o.down; p.chest.s *= 1 - 0.12 * o.down;
    // Somebody with so large a head would never see the boots: they come forward a little to meet the look.
    p.legL.z += 0.13 * o.down; p.legR.z += 0.13 * o.down;
    this.at.makeRotationY(o.yaw).scale(V.set(PERSON, PERSON, PERSON)).setPosition(this.x - Math.sin(o.yaw) * o.back * PERSON, this.z, this.y - Math.cos(o.yaw) * o.back * PERSON);
    this.skel.armStretch = 1.1 + 0.7 * Math.max(o.left.weight, o.right.weight);
    this.skel.pose(p);
    if (o.left.weight < 0.01 && o.right.weight < 0.01) return;
    this.hold(p, o.left, o.right);
  }
  private reach(a: ArmPose, r: Reach, side: 1 | -1): void {
    const rest = this.outfit.rest, L = rest.upper + rest.fore, sh = side > 0 ? rest.joint.armL : rest.joint.armR, ch = rest.joint.chest, v = WRIST.set(r.x, r.z, r.y).applyMatrix4(CHEST), k = r.weight;
    const to = { x: (side * (v.x - sh.x + ch.x)) / L, y: (v.y - sh.y + ch.y) / L, z: v.z / L, ex: 0.45, ey: -1, ez: -0.1, rx: 0, ry: 0, rz: 0, fist: r.fist, lift: 0 };
    for (const key of Object.keys(to) as (keyof ArmPose)[]) a[key] += (to[key] - a[key]) * k;
  }
  dispose(): void { this.tex.dispose(); for (const m of this.mats) m.dispose(); }
}
