import * as THREE from 'three';
import { type TownMap } from '@deadwood/shared';
import type { ArtPiece } from '../../contracts';
import type { Engine } from '../engine/engine';
import { DAY } from '../engine/light';
import type { Cut, SpriteBatch } from '../town/sprites';
import { paintTraces } from './paint';
import { buildScatter, railOf } from './scatter';
import { groundFragment, groundVertex } from './shader';

/** A ground picture is 16 x 16 units along the screen axes, twice the period of the desert around the town. */
const BW = 1024, BH = 512, QW = BW / 2, QH = BH / 2, HALF = 8;
/** Distance beyond the edge of the map at which the ground has become plain desert. */
const FADE = 2.4;
/** How far the desert goes on, in screen pixels at zoom 1: more than half a wide screen at the smallest zoom. */
const REACH_X = 1500, REACH_Y = 900;

/** Smallest distance beyond the map inside a screen-aligned cell; s = x + y, d = x - y. */
function farthestIn(s0: number, s1: number, d0: number, d1: number, W: number, H: number): number {
  let best = Infinity;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const s = s0 + ((s1 - s0) * i) / 8, d = d0 + ((d1 - d0) * j) / 8, x = (s + d) / 2, y = (s - d) / 2; best = Math.min(best, Math.max(-x, -y, x - W, y - H)); }
  return best;
}

export interface Caster { mesh: THREE.Object3D; x0: number; y0: number; x1: number; y1: number }

/** The painted ground as one endless plane; the baker cuts pictures out of it and the menu street stands on it. */
export class GroundPlane {
  protected readonly material: THREE.RawShaderMaterial;
  readonly plane: THREE.Mesh;
  private readonly ids: THREE.DataTexture;
  private readonly paint: THREE.CanvasTexture;
  readonly traces: HTMLCanvasElement;
  constructor(protected readonly engine: Engine, protected readonly map: TownMap) {
    const { width: W, height: H } = map;
    this.ids = new THREE.DataTexture(new Uint8Array(map.terrain), W, H, THREE.RedFormat);
    this.ids.unpackAlignment = 1; this.ids.needsUpdate = true;
    this.traces = paintTraces(map, 24);
    this.paint = new THREE.CanvasTexture(this.traces);
    this.paint.flipY = false; this.paint.anisotropy = 4; this.paint.generateMipmaps = true; this.paint.minFilter = THREE.LinearMipmapLinearFilter;
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: groundVertex, fragmentShader: groundFragment, side: THREE.DoubleSide, blending: THREE.NoBlending,
      uniforms: { ...(engine.staticRig.uniforms as unknown as Record<string, { value: unknown }>), uVP: engine.vp, uEye: engine.eye, uFog: engine.fog, uFogCol: engine.fogCol, uTex: { value: engine.layers.texture }, uMap: { value: this.ids }, uPaint: { value: this.paint }, uSize: { value: new THREE.Vector2(W, H) } },
    });
    const g = new THREE.BufferGeometry(), R = 90;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-R, 0, -R, W + R, 0, -R, W + R, 0, H + R, -R, 0, H + R]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.plane = new THREE.Mesh(g, this.material); this.plane.frustumCulled = false; this.plane.matrixAutoUpdate = false;
  }
  /** Compiles the ground shader off the main thread where the driver can. */
  async warmUp(): Promise<void> {
    const s = new THREE.Scene(); s.add(this.plane);
    this.engine.renderer.setRenderTarget(this.engine.target);
    const done = this.engine.renderer.compileAsync(s, new THREE.Camera());
    this.engine.renderer.setRenderTarget(null);
    await done; s.remove(this.plane);
  }

  dispose(): void { this.material.dispose(); this.plane.geometry.dispose(); this.ids.dispose(); this.paint.dispose(); this.traces.width = this.traces.height = 1; }
}

export class Ground extends GroundPlane {
  constructor(engine: Engine, private readonly batch: SpriteBatch, map: TownMap) { super(engine, map); }

  /** Paints every block; yields between them. */
  *bake(casters: readonly Caster[], out: ArtPiece[], progress: (f: number) => void): Generator<void> {
    const { map, engine, batch } = this, { width: W, height: H } = map, rail = railOf(map), made = new Set<string>();
    const bx0 = Math.floor((-H * 64 - REACH_X) / BW), bx1 = Math.ceil((W * 64 + REACH_X) / BW), by0 = Math.floor(-REACH_Y / BH), by1 = Math.ceil(((W + H) * 32 + REACH_Y) / BH);
    const total = (bx1 - bx0) * (by1 - by0); let done = 0;
    for (let by = by0; by < by1; by++) for (let bx = bx0; bx < bx1; bx++) {
      progress(done++ / total);
      const X0 = (by + bx) * HALF, Y0 = (by - bx - 1) * HALF, X1 = X0 + 2 * HALF, Y1 = Y0 + 2 * HALF;
      const sx = bx * BW, sy = by * BH;
      // Quarters are classified on their own: whatever lies wholly in the desert shares one picture.
      const cuts: Cut[] = [];
      for (let k = 0; k < 4; k++) {
        const qx = sx + (k & 1) * QW, qy = sy + (k >> 1) * QH, d0 = qx / 64, s0 = qy / 32, d1 = d0 + QW / 64, s1 = s0 + QH / 32;
        const u0 = (s0 + d0) / 2, u1 = (s1 + d1) / 2, v0 = (s0 - d1) / 2, v1 = (s1 - d0) / 2;
        const wild = farthestIn(s0, s1, d0, d1, W, H) < FADE;
        const onRail = rail !== null && (rail.axis === 'y' ? rail.at > u0 - 2 && rail.at < u1 + 2 : rail.at > v0 - 2 && rail.at < v1 + 2);
        const key = wild ? `g.${bx}.${by}.${k}` : onRail ? `g.r${rail.axis === 'y' ? bx + by : by - bx}.${k}` : `g.desert.${k}`;
        out.push({ frame: key, x: (s0 + d0) / 2, y: (s0 - d0) / 2, z: 0, level: 0, layer: 'ground', visibility: 'always', buildingId: null, depth: 0 });
        if (made.has(key)) continue;
        made.add(key);
        // desert and track pictures are taken where the block has nothing else in it
        cuts.push({ key, x0: qx - 1, y0: qy - 1, x1: qx + QW + 1, y1: qy + QH + 1, ax: qx, ay: qy });
      }
      if (cuts.length === 0) continue;
      const scatter = buildScatter(map, rail, X0 - 1, Y0 - 1, X1 + 1, Y1 + 1, (x, y) => Math.abs((x - y) * 64 - sx - BW / 2) < BW / 2 + 80 && Math.abs((x + y) * 32 - sy - BH / 2) < BH / 2 + 60);
      yield;
      const near = casters.filter((c) => c.x1 > X0 - 6 && c.x0 < X1 + 2 && c.y1 > Y0 - 2 && c.y0 < Y1 + 7 && Math.max(-X1, -Y1, X0 - W, Y0 - H) < FADE).map((c) => c.mesh);
      const mesh = scatter ? engine.mesh(scatter) : null, all = mesh ? [...near, mesh] : near;
      engine.lightStatic(new THREE.Box3(new THREE.Vector3(X0, -0.1, Y0), new THREE.Vector3(X1, 0.6, Y1)), all, DAY);
      batch.render({ x0: sx - 1, y0: sy - 1, x1: sx + BW + 1, y1: sy + BH + 1 }, cuts, (first) => { engine.isoDepthCentre({ x: X0 + HALF, y: 0, z: Y0 + HALF }); engine.drawToTarget(mesh ? [this.plane, mesh] : [this.plane], 1, first); });
      scatter?.dispose();
      yield;
    }
  }
}
