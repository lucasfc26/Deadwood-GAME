import * as THREE from 'three';
import type { AnimId, Appearance } from '@deadwood/shared';
import { CLIPS } from '../anims/anims';
import type { Engine } from '../engine/engine';
import { boneTexture } from '../rig/bake';
import { Skeleton, type Pose } from '../rig/skeleton';
import { buildCharacter, type CharacterModel } from '../wardrobe/character';
import type { LiveRig } from './rig';

type Tree = { [k: string]: number | Tree };
/** Blends every number of a pose towards another one, in place. */
function blend(a: Tree, b: Tree, k: number): void {
  for (const key of Object.keys(a)) {
    const x = a[key], y = b[key];
    if (typeof x === 'number' && typeof y === 'number') a[key] = x + (y - x) * k;
    else if (typeof x === 'object' && typeof y === 'object') blend(x, y, k);
  }
}
const FADE_S = 0.28;
/** Pause before a one-shot animation plays again; the dead stay down. */
const REPLAY_S = 1.6;

/** A character evaluated and skinned every frame, with cross-fades between animations. */
export class Actor {
  readonly model: CharacterModel;
  readonly mesh: THREE.Mesh;
  /** Where it stands; goes into the bones, so the mesh itself stays at the origin. */
  readonly spot = new THREE.Matrix4();
  /** Head turn added on top of the animation, degrees. */
  look = 0;
  /** 1 right after a change of clothes; decays into a little bounce. */
  pop = 0;
  private readonly skel: Skeleton;
  private readonly tex: THREE.DataTexture;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private anim: AnimId;
  private before: { anim: AnimId; t: number } | null = null;
  private t: number;
  private fade = 1;

  constructor(engine: Engine, rig: LiveRig, readonly key: string, app: Appearance, anim: AnimId, phase: number) {
    this.model = buildCharacter(app);
    this.skel = new Skeleton(this.model.rest);
    this.tex = boneTexture(1);
    this.geometry = this.model.builder.build();
    this.mesh = engine.mesh(this.geometry);
    this.mesh.material = this.geometry.groups.length > 1 ? [rig.skin, rig.skinDecal] : rig.skin;
    // The bone texture is a shared uniform: each actor binds its own just before it is drawn.
    this.mesh.onBeforeRender = (_r, _s, _c, _g, material) => { engine.bones.value = this.tex; (material as THREE.RawShaderMaterial).uniformsNeedUpdate = true; };
    this.anim = anim;
    this.t = phase;
  }

  play(anim: AnimId): void {
    if (anim === this.anim) return;
    this.before = { anim: this.anim, t: this.t };
    this.anim = anim; this.t = 0; this.fade = 0;
  }

  private at(anim: AnimId, t: number): Pose {
    const c = CLIPS[anim], len = c.frames / c.fps;
    if (c.loop) return c.pose((t / len) % 1, this.model.rest);
    const span = len + REPLAY_S;
    return c.pose(Math.min(1, (anim === 'death' ? t : t % span) / len), this.model.rest);
  }

  update(dt: number): void {
    this.t += dt;
    const p = this.at(this.anim, this.t);
    if (this.before) {
      this.fade += dt / FADE_S; this.before.t += dt;
      if (this.fade >= 1) this.before = null;
      else { const k = 1 - this.fade; blend(p as unknown as Tree, this.at(this.before.anim, this.before.t) as unknown as Tree, k * k * (3 - 2 * k)); }
    }
    p.head.ry += this.look; p.chest.ry += this.look * 0.25; p.face.lookX += this.look * 0.012;
    if (this.pop > 0) {
      const k = this.pop, w = Math.sin((1 - k) * 15) * k * k;
      p.root.sy *= 1 + 0.09 * w; p.root.sx *= 1 - 0.05 * w; p.hat.y += Math.max(0, w) * 0.05;
      this.pop = Math.max(0, k - dt * 1.7);
    }
    this.skel.pose(p);
    this.skel.write(this.tex.image.data as Float32Array, 0, this.spot);
    this.tex.needsUpdate = true;
  }
  /** Top of the outfit, in world units. */
  get height(): number { const r = this.model.rest; return r.headY + r.build.head * (this.model.hasHat ? 1.62 : 1.12); }
  dispose(): void { this.geometry.dispose(); this.tex.dispose(); }
}
