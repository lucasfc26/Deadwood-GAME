import { screenToWorld, worldToScreen } from '@deadwood/shared';

/**
 * The one transform between projected town pixels (zoom 1) and device pixels. Every layer (sprites, lights, masks,
 * labels) uses it, so they can never disagree by a fraction of a pixel.
 */
export class ViewTransform {
  /** Projected point at the centre of the screen. */
  cx = 0;
  cy = 0;
  /** Device pixels per projected pixel. */
  zoom = 1;
  width = 1;
  height = 1;
  dpr = 1;
  left = 0;
  top = 0;
  right = 1;
  bottom = 1;

  update(cx: number, cy: number, zoom: number): void {
    this.zoom = zoom;
    // Whole device pixels: static scenery then stays razor sharp while the camera moves.
    this.cx = Math.round(cx * zoom) / zoom;
    this.cy = Math.round(cy * zoom) / zoom;
    const hw = this.width / 2 / zoom;
    const hh = this.height / 2 / zoom;
    this.left = this.cx - hw;
    this.right = this.cx + hw;
    this.top = this.cy - hh;
    this.bottom = this.cy + hh;
  }
  toDeviceX(x: number): number {
    return (x - this.cx) * this.zoom + this.width / 2;
  }
  toDeviceY(y: number): number {
    return (y - this.cy) * this.zoom + this.height / 2;
  }
  /** CSS pixels -> world, on the floor at height z. */
  cssToWorld(px: number, py: number, z: number): { x: number; y: number } {
    const x = (px * this.dpr - this.width / 2) / this.zoom + this.cx;
    const y = (py * this.dpr - this.height / 2) / this.zoom + this.cy;
    return screenToWorld(x, y, z);
  }
  worldToCss(x: number, y: number, z: number): { x: number; y: number } {
    const p = worldToScreen(x, y, z);
    return { x: this.toDeviceX(p.sx) / this.dpr, y: this.toDeviceY(p.sy) / this.dpr };
  }
}
