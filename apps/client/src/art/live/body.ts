import * as THREE from 'three';
import type { AnimId, Appearance } from '@deadwood/shared';
import type { LiveBody } from '../../contracts';
import { CLIPS } from '../anims/anims';
import { boneTexture } from '../rig/bake';
import { Skeleton, type Pose } from '../rig/skeleton';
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
  get height(): number { return this.outfit.height; }

  play(anim: AnimId, rate: number, atEnd = false): void {
    this.rate = rate;
    if (anim === this.anim) return;
    const gait = (a: AnimId): boolean => a === 'walk' || a === 'carry';
    this.before = atEnd ? null : { anim: this.anim, t: this.t };
    if (!(gait(anim) && gait(this.anim))) this.t = atEnd ? 1e4 : 0;
    this.anim = anim; this.fade = 0; this.posed = false;
  }
  private pose(anim: AnimId, t: number): Pose { const c = CLIPS[anim], k = (t * c.fps) / c.frames; return c.pose(c.loop ? k % 1 : Math.min(1, k), this.outfit.rest); }
  step(dt: number): void {
    this.t += dt * this.rate;
    if (this.before) { this.fade += dt / FADE_S; if (this.fade >= 1) this.before = null; }
  }
  /** The mesh to draw, already in its pose. */
  dress(distance: number, lod: boolean): { mesh: THREE.Mesh; tris: number } {
    const coarse = lod && distance > COARSE ? 1 : 0;
    this.frame++;
    if (!this.posed || !lod || distance < LAZY || this.frame % 3 === 0) {
      const p = this.pose(this.anim, this.t);
      if (this.before) { const k = 1 - this.fade; blend(p as unknown as Tree, this.pose(this.before.anim, this.before.t) as unknown as Tree, k * k * (3 - 2 * k)); }
      this.at.makeRotationY(this.yaw).setPosition(this.x, this.z, this.y);
      this.skel.pose(p); this.skel.write(this.tex.image.data as Float32Array, 0, this.at); this.tex.needsUpdate = true; this.posed = true;
    }
    const mesh = this.meshes[coarse], i = this.indoors ? 2 : 0, g = mesh.geometry, clear = this.look === 'clear' && this.alpha > 0.99;
    mesh.material = g.groups.length > 1 ? [this.mats[i]!, this.mats[i + 1]!] : this.mats[i]!;
    // Ghosts and those fading in are seen through; everybody else is solid and hides what is behind.
    const m = this.mats[i]!; if (m.transparent === clear) { m.transparent = !clear; m.depthWrite = true; }
    if (this.look === 'dark') this.tint.set(0.006, 0.007, 0.014, 0.97); else if (this.look === 'ghost') this.tint.set(0.55, 0.8, 1, 0.55); else this.tint.w = 0;
    this.fadeTo.value = this.alpha * (this.look === 'ghost' ? 0.5 : 1);
    return { mesh, tris: this.outfit.tris[coarse] };
  }
  dispose(): void { this.tex.dispose(); for (const m of this.mats) m.dispose(); }
}
