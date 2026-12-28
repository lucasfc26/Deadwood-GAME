import * as THREE from 'three';
import type { AnimId, Appearance } from '@deadwood/shared';
import type { ArtStage } from '../../contracts';
import { Engine } from '../engine/engine';
import { STUDIO } from '../engine/light';
import { Slicer } from '../engine/scheduler';
import { Builder, surf } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { brass, wood } from '../props/kit';
import { Actor } from './actor';
import { LiveRig, shadowTarget } from './rig';
import { CAST_LIGHT, SET, STREET_LIGHT, SUN, buildSet, type StreetSet } from './set';
import { makeDust, makeSky } from './sky';

type Cast = { appearance: Appearance; anim: AnimId }[];
/** Where the cast stands in the street: x from its middle, z, turn in degrees. The first one is the player. */
const MARKS: readonly [number, number, number][] = [[1.0, 32.9, 4], [2.25, 31.3, -20], [-0.25, 30.6, 24], [3.35, 30.2, -30], [-1.75, 29.0, 34], [1.5, 28.2, 0], [-3, 31.8, 60]];
const PIXELS_MAX = 2_700_000;
const DEG = Math.PI / 180;

interface World { draw(dt: number, time: number, aspect: number): void; dispose(): void }

abstract class Live implements World {
  protected readonly actors: Actor[] = [];
  protected readonly rig: LiveRig;
  protected readonly cam = new THREE.PerspectiveCamera(30, 1, 0.2, 120);
  constructor(protected readonly engine: Engine) { this.rig = new LiveRig(engine); }
  /** Rebuilds only the characters whose clothes changed. */
  setCast(list: Cast): void {
    const old = this.actors.splice(0);
    list.forEach((c, i) => {
      const key = JSON.stringify(c.appearance), at = old.findIndex((a) => a.key === key), prev = old[at];
      let a = prev;
      if (a) { old.splice(at, 1); a.play(c.anim); } else { a = new Actor(this.engine, this.rig, key, c.appearance, c.anim, i * 0.83); if (this.running) a.pop = 1; }
      this.actors.push(a);
      this.place(a, i);
    });
    for (const a of old) a.dispose();
    this.running = true;
  }
  private running = false;
  protected abstract place(a: Actor, i: number): void;
  abstract draw(dt: number, time: number, aspect: number): void;
  protected put(a: Actor, x: number, z: number, turn: number, y = 0): void { a.spot.makeRotationY(turn).setPosition(x, y, z); }
  protected useCamera(): void {
    this.cam.updateMatrixWorld(); this.cam.updateProjectionMatrix();
    this.engine.vp.value.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse);
    const p = this.cam.position; this.engine.eye.value.set(p.x, p.y, p.z, 1);
  }
  protected present(list: THREE.Object3D[]): void { const r = this.engine.renderer; r.setRenderTarget(null); r.clear(true, true, false); this.engine.drawLive(list); }
  dispose(): void { for (const a of this.actors) a.dispose(); this.rig.dispose(); }
}

/** Sunset street with the cast in front of it. */
class Street extends Live {
  private readonly base = shadowTarget();
  private readonly sky: ReturnType<typeof makeSky>;
  private readonly dust: ReturnType<typeof makeDust>;
  private readonly aim = { x: 0, y: 0 };
  private readonly now = { x: 0, y: 0 };
  private readonly onMove = (e: PointerEvent): void => { this.aim.x = (e.clientX / window.innerWidth) * 2 - 1; this.aim.y = (e.clientY / window.innerHeight) * 2 - 1; };
  constructor(engine: Engine, private readonly set: StreetSet, private readonly still: boolean) {
    super(engine);
    this.sky = makeSky(engine, SUN);
    this.dust = makeDust(engine, new THREE.Box3(new THREE.Vector3(SET.mid - 5, 0.05, 20), new THREE.Vector3(SET.mid + 6, 3, 36.4)));
    engine.fog.value.set(0.016, 0.1, 0.5, 0); engine.fogCol.value.set(0.98, 0.46, 0.21);
    // The street itself never moves: its shadow maps are drawn once and copied back under the actors every frame.
    engine.lightStatic(set.box, set.solid, STREET_LIGHT);
    engine.renderer.initRenderTarget(this.base);
    engine.renderer.copyTextureToTexture(engine.shadow.depthTexture as THREE.DepthTexture, this.base.depthTexture as THREE.DepthTexture);
    this.rig.fit(new THREE.Box3(new THREE.Vector3(SET.mid - 3.4, -0.05, 27.6), new THREE.Vector3(SET.mid + 4.2, 2.1, 33.8)), CAST_LIGHT);
    window.addEventListener('pointermove', this.onMove, { passive: true });
  }
  protected place(a: Actor, i: number): void { const m = MARKS[i % MARKS.length] as [number, number, number]; this.put(a, SET.mid + m[0], m[1], m[2] * DEG); }
  draw(dt: number, time: number, aspect: number): void {
    const { engine: e, set } = this, t = this.still ? 0 : time;
    this.sky.time.value = t; this.dust.time.value = t;
    this.actors.forEach((a, i) => { a.look = this.still ? 0 : 13 * Math.sin(t * 0.23 + i * 2.1) * Math.max(0, Math.sin(t * 0.37 + i * 1.3)); a.update(dt); });
    for (const s of set.swingers) {
      const gust = 0.55 + 0.45 * Math.sin(t * 0.31 + s.x), q = s.amp * DEG * gust * Math.sin(t * s.speed + s.phase);
      s.mesh.matrixWorld.copy(s.axis === 'x' ? new THREE.Matrix4().makeRotationX(q) : new THREE.Matrix4().makeRotationZ(q)).setPosition(s.x, s.y, s.z);
    }
    // a tumbleweed crosses the street now and then
    const u = ((t + 9) % 26) / 9, tx = SET.mid - 9 + u * 18;
    set.tumbleweed.matrixWorld.makeTranslation(0, -0.3, 0).premultiply(new THREE.Matrix4().makeRotationZ(-u * 26)).premultiply(new THREE.Matrix4().makeTranslation(tx, 0.3 + Math.abs(Math.sin(u * 13)) * 0.28, 25.6 + Math.sin(u * 4)));
    const loose = [...set.swingers.map((s) => s.mesh), ...(u < 1 ? [set.tumbleweed] : [])], cast = this.actors.map((a) => a.mesh);

    e.renderer.copyTextureToTexture(this.base.depthTexture as THREE.DepthTexture, e.shadow.depthTexture as THREE.DepthTexture);
    e.drawDepth(e.shadow, loose, e.litDepth, 1, false);
    e.drawDepth(e.shadow, cast, e.skinLiveDepth, e.staticRig.views, false);
    this.rig.shadows([], cast);

    const k = this.still ? 0 : 1 - Math.exp(-dt * 2.2);
    this.now.x += (this.aim.x - this.now.x) * k; this.now.y += (this.aim.y - this.now.y) * k;
    // On wide screens the menu covers the left side, so the player stands right of the middle.
    const wide = THREE.MathUtils.smoothstep(aspect, 0.9, 1.6), px = SET.mid + 1.0, sway = Math.sin(t * 0.11) * 0.16;
    this.cam.fov = 33; this.cam.aspect = aspect;
    this.cam.position.set(px - 0.95 * wide + sway + this.now.x * 0.3, 1.32 + Math.sin(t * 0.17) * 0.05 - this.now.y * 0.12, 37.9 + (1 - wide) * 0.6);
    this.cam.lookAt(px - 0.72 * wide + sway * 0.4 + this.now.x * 0.08, 1.12, 32);
    this.useCamera();
    this.present([this.sky.mesh, set.ground.plane, ...set.solid, ...loose, ...cast, set.glows, this.dust.mesh]);
  }
  override dispose(): void {
    window.removeEventListener('pointermove', this.onMove);
    this.sky.dispose(); this.dust.dispose(); this.base.depthTexture?.dispose(); this.base.dispose(); this.set.dispose(); super.dispose();
  }
}

const BASE_H = 0.17;
/** Turned oak stand with a brass rim. */
function pedestal(): THREE.InstancedBufferGeometry {
  const b = new Builder(false, 12), R = 0.5, rim = surf(0x6f3f28, TEX.flat, { spec: 0.5, gloss: 0.62 });
  b.lathe([[R + 0.09, 0], [R + 0.1, 0.03], [R + 0.05, 0.065], [R + 0.055, 0.1], [R + 0.03, BASE_H - 0.02], [R + 0.012, BASE_H - 0.004], [R - 0.02, BASE_H - 0.004]], 56, rim, { smooth: true });
  b.lathe([[R + 0.05, 0.068], [R + 0.072, 0.075], [R + 0.072, 0.092], [R + 0.05, 0.1]], 56, brass, { smooth: true });
  const n = 6, w = (2 * R) / n, r = R - 0.012;
  for (let i = 0; i < n; i++) {
    // boards clipped to the circle; steps follow the arc so that the outer ones stay round
    const a0 = Math.asin(Math.max(-1, (-R + i * w + 0.005) / r)), a1 = Math.asin(Math.min(1, (-R + (i + 1) * w - 0.005) / r));
    b.sheet(12, 10, (u, v) => { const a = a0 + (a1 - a0) * u; return [Math.sin(a) * r, BASE_H, Math.cos(a) * r * (1 - 2 * v)]; }, surf(0xb98a5c, TEX.wood, { jit: 0.09, spec: 0.3, gloss: 0.5 }), { uv: [w, 2 * R] });
  }
  b.cyl(0, 0, 0, R, R, BASE_H - 0.012, 48, wood(0x3a2418), 0.002);
  return b.build();
}

/** One character on a small stand; drag to turn it. */
class CloseUp extends Live {
  private readonly stand: THREE.InstancedBufferGeometry;
  private readonly standMesh: THREE.Mesh;
  private yaw = -0.32;
  private speed = 0;
  private held: { id: number; x: number } | null = null;
  private idle = 9;
  private frame = 1.9;
  private readonly down = (e: PointerEvent): void => { if (e.button !== 0) return; this.held = { id: e.pointerId, x: e.clientX }; this.canvas.setPointerCapture(e.pointerId); this.canvas.style.cursor = 'grabbing'; };
  private readonly move = (e: PointerEvent): void => { if (this.held?.id !== e.pointerId) return; const d = (e.clientX - this.held.x) * 0.011; this.held.x = e.clientX; this.yaw += d; this.speed = d * 60; this.idle = 0; };
  private readonly up = (e: PointerEvent): void => { if (this.held?.id !== e.pointerId) return; this.held = null; this.canvas.style.cursor = 'grab'; };
  constructor(engine: Engine, private readonly canvas: HTMLCanvasElement, private readonly still: boolean) {
    super(engine);
    this.stand = pedestal(); this.standMesh = this.rig.mesh(this.stand);
    this.rig.fit(new THREE.Box3(new THREE.Vector3(-0.95, -0.02, -0.95), new THREE.Vector3(0.95, 2.35, 0.95)), STUDIO);
    canvas.style.cursor = 'grab'; canvas.style.touchAction = 'pan-y';
    canvas.addEventListener('pointerdown', this.down); canvas.addEventListener('pointermove', this.move); canvas.addEventListener('pointerup', this.up); canvas.addEventListener('pointercancel', this.up);
  }
  protected place(): void { /* placed every frame */ }
  draw(dt: number, time: number, aspect: number): void {
    this.idle += dt;
    if (!this.held) {
      this.yaw += this.speed * dt; this.speed *= Math.exp(-dt * 3.2);
      // left alone, it slowly comes back to face the player
      if (this.idle > 3.5) { const home = -0.32 + (this.still ? 0 : Math.sin(time * 0.35) * 0.3), full = Math.PI * 2, d = ((((home - this.yaw + Math.PI) % full) + full) % full) - Math.PI; this.yaw += d * (1 - Math.exp(-dt * 1.4)); }
    } else this.speed *= Math.exp(-dt * 12);
    const a = this.actors[0];
    if (a) { this.put(a, 0, 0, this.yaw, BASE_H); a.update(dt); }
    this.standMesh.matrixWorld.makeRotationY(this.yaw);
    const cast = a ? [a.mesh] : [];
    this.rig.shadows([this.standMesh], cast);
    // The figure fills the space between 5% and 84% of the height; the buttons sit below.
    this.frame += ((a?.height ?? 1.6) + BASE_H + 0.12 - this.frame) * (1 - Math.exp(-dt * 5));
    const need = Math.max(this.frame / 0.79, 1.5 / aspect), dist = need / (2 * Math.tan(12 * DEG)), mid = -0.05 + need * (0.5 - 0.16);
    this.cam.fov = 24; this.cam.aspect = aspect;
    this.cam.position.set(0, mid + dist * 0.16, dist); this.cam.lookAt(0, mid, 0);
    this.useCamera();
    this.present([this.standMesh, ...cast]);
  }
  override dispose(): void {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.down); c.removeEventListener('pointermove', this.move); c.removeEventListener('pointerup', this.up); c.removeEventListener('pointercancel', this.up);
    this.stand.dispose(); super.dispose();
  }
}

export function mountArtStage(canvas: HTMLCanvasElement, opts: { scene: 'menu' | 'closeup' }): ArtStage {
  // Creating the context here lets the caller notice at once when WebGL is missing.
  const engine = new Engine({ canvas, bake: false, antialias: true });
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let world: Live | null = null, cast: Cast = [], dead = false, raf = 0, last = 0, time = 0;
  let width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight), quality = 1, slow = 0, frames = 0;
  const size = (): void => {
    const want = Math.min(window.devicePixelRatio || 1, 2), cap = Math.sqrt(PIXELS_MAX / (width * height)), k = Math.min(want, cap) * quality;
    engine.renderer.setSize(Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)), false);
  };
  const loop = (now: number): void => {
    if (dead || !world) return;
    raf = requestAnimationFrame(loop);
    const gap = last ? now - last : 16; last = now;
    const dt = Math.min(0.05, gap / 1000);
    // Weak GPUs get fewer pixels rather than a slideshow.
    if (gap < 250 && ++frames > 30) { slow = slow * 0.96 + gap * 0.04; if (slow > 27 && quality > 0.5) { quality *= 0.8; slow = 16; frames = 0; size(); } }
    time += dt;
    world.draw(dt, time, width / height);
  };
  const start = async (): Promise<void> => {
    const slicer = new Slicer();
    await engine.warmUp('live');
    if (dead) return;
    let next: Live;
    if (opts.scene === 'menu') {
      const set = await buildSet(engine, slicer);
      if (dead) { set.dispose(); return; }
      await set.ground.warmUp();
      if (dead) { set.dispose(); return; }
      next = new Street(engine, set, still);
    } else next = new CloseUp(engine, canvas, still);
    next.setCast(cast);
    world = next;
    size();
    raf = requestAnimationFrame(loop);
  };
  start().catch((e: unknown) => { if (!dead) console.error('[art] stage failed', e); });
  return {
    setCharacters(list) { cast = list; world?.setCast(list); },
    resize(w, h) { width = Math.max(1, w); height = Math.max(1, h); size(); },
    dispose() {
      if (dead) return;
      dead = true; cancelAnimationFrame(raf);
      world?.dispose(); world = null; engine.dispose();
    },
  };
}
