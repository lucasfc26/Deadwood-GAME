import Phaser from 'phaser';
import type { Sprite } from './sprite';
import type { ViewTransform } from './view';
import { WORLD_PIPELINE, WorldPipeline } from './world-pipeline';

export interface Cutout {
  /** Projected pixels at zoom 1. */
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
}

/**
 * Draws an already ordered list of sprites. The list is owned and maintained by the scene (static pieces are sorted
 * once and merged with the few moving ones), so there is no per-frame sort of thousands of display objects.
 */
export class WorldBatch extends Phaser.GameObjects.GameObject {
  items: Sprite[] = [];
  count = 0;
  readonly alpha = 1;
  readonly blendMode: number;
  readonly mask = null;

  constructor(scene: Phaser.Scene, public view: ViewTransform, private readonly cutout: Cutout | null, additive = false) {
    super(scene, 'WorldBatch');
    this.blendMode = additive ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL;
  }

  /** Called by the WebGL renderer for each camera that does not ignore this object. */
  renderWebGL(renderer: Phaser.Renderer.WebGL.WebGLRenderer): void {
    if (this.count === 0) return;
    const pipeline = renderer.pipelines.get(WORLD_PIPELINE);
    if (!(pipeline instanceof WorldPipeline)) return;
    renderer.pipelines.set(pipeline);
    const { view, cutout } = this;
    if (cutout) {
      pipeline.setCutout(
        view.toDeviceX(cutout.x), view.height - view.toDeviceY(cutout.y), cutout.rx * view.zoom, cutout.ry * view.zoom, cutout.alpha,
      );
    }
    const zoom = view.zoom;
    const tx = view.width / 2 - view.cx * zoom;
    const ty = view.height / 2 - view.cy * zoom;
    const items = this.items;
    for (let i = 0; i < this.count; i++) {
      const s = items[i]!;
      const alpha = s.alpha;
      if (alpha <= 0.004) continue;
      const r = s.region;
      const left = (s.flip ? r.ax - r.w : -r.ax) * s.scaleX;
      const right = left + r.w * s.scaleX;
      const top = -r.ay * s.scaleY;
      const bottom = top + r.h * s.scaleY;
      const tint = (((alpha > 1 ? 255 : alpha * 255) | 0) << 24 | s.tint) >>> 0;
      const u0 = s.flip ? r.u1 : r.u0;
      const u1 = s.flip ? r.u0 : r.u1;
      const unit = pipeline.setTexture2D(r.texture);
      if (s.rotation === 0) {
        const x0 = (s.x + left) * zoom + tx;
        const x1 = (s.x + right) * zoom + tx;
        const y0 = (s.y + top) * zoom + ty;
        const y1 = (s.y + bottom) * zoom + ty;
        const k = s.skew * zoom;
        const e = s.shear * zoom;
        pipeline.batchQuad(this, x0 + k, y0, x0, y1, x1, y1 + e, x1 + k, y0 + e, u0, r.v0, u1, r.v1, tint, tint, tint, tint, s.effect, r.texture, unit);
      } else {
        const c = Math.cos(s.rotation) * zoom;
        const n = Math.sin(s.rotation) * zoom;
        const ox = s.x * zoom + tx;
        const oy = s.y * zoom + ty;
        const k = s.skew;
        const l = left + k;
        const m = right + k;
        pipeline.batchQuad(
          this,
          ox + l * c - top * n, oy + l * n + top * c,
          ox + left * c - bottom * n, oy + left * n + bottom * c,
          ox + right * c - bottom * n, oy + right * n + bottom * c,
          ox + m * c - top * n, oy + m * n + top * c,
          u0, r.v0, u1, r.v1, tint, tint, tint, tint, s.effect, r.texture, unit,
        );
      }
    }
  }
}
