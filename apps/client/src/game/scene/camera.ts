import { screenToWorld, worldToScreen } from '@deadwood/shared';
import type { ViewTransform } from '../gfx/view';

/** How far beyond the last tile the view may reach; the haze hides it. */
const OVERSCAN = 5;
export const ZOOM_MIN = 0.62;
export const ZOOM_MAX = 1.7;

export interface CameraFocus {
  /** Projected pixels. */
  x: number;
  y: number;
  /** Overrides the player's zoom, in CSS pixels per projected pixel. */
  zoom: number;
}

export class CameraRig {
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  private aheadX = 0;
  private aheadY = 0;
  private zoom = 1;
  private wheel = 1;
  private focus = 0;
  private lastFocus: CameraFocus = { x: 0, y: 0, zoom: 1 };
  private trauma = 0;
  private cut = true;
  baseZoom = 1;
  /** Set by the host for everybody: neither the wheel nor the personal setting changes it. */
  fixed: number | null = null;
  reducedMotion = false;

  constructor(private readonly view: ViewTransform, private mapWidth: number, private mapHeight: number) {}

  setMap(width: number, height: number): void {
    this.mapWidth = width;
    this.mapHeight = height;
    this.cut = true;
  }
  /** The next update jumps to its target (start, stairs, teleport). */
  jump(): void {
    this.cut = true;
  }
  shake(amount: number): void {
    if (!this.reducedMotion) this.trauma = Math.min(1, this.trauma + amount);
  }
  onWheel(deltaY: number): void {
    this.wheel = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.wheel * Math.exp(-deltaY * 0.0011)));
  }

  /** @param targetX projected position of the player; velocity in projected px/s */
  update(dtMs: number, targetX: number, targetY: number, velX: number, velY: number, focus: CameraFocus | null, time: number): void {
    const dt = Math.min(0.05, dtMs / 1000);
    const v = this.view;
    const cssHeight = v.height / v.dpr;
    const screenFit = Math.max(0.7, Math.min(1.5, cssHeight / 960));
    const own = Math.max(ZOOM_MIN * 0.8, Math.min(2.2, this.fixed ?? this.baseZoom * this.wheel)) * screenFit;

    if (focus) this.lastFocus = focus;
    const f = this.lastFocus;
    const want = focus ? 1 : 0;
    this.focus = this.cut ? want : this.focus + (want - this.focus) * (1 - Math.exp(-dt / 0.55));
    const k = this.focus * this.focus * (3 - 2 * this.focus);

    const lead = this.reducedMotion ? 0 : 0.26;
    const ease = 1 - Math.exp(-dt / 0.35);
    this.aheadX += (velX * lead - this.aheadX) * ease;
    this.aheadY += (velY * lead - this.aheadY) * ease;
    const gx = (targetX + this.aheadX) * (1 - k) + f.x * k;
    // The head is above the feet: centre the body, not the boots.
    const gy = (targetY - 42 + this.aheadY) * (1 - k) + f.y * k;
    const gz = own * (1 - k) + f.zoom * k;

    if (this.cut) {
      this.x = gx;
      this.y = gy;
      this.vx = this.vy = this.aheadX = this.aheadY = 0;
      this.zoom = gz;
      this.cut = false;
    } else {
      // Critically damped spring: no overshoot, no lag that grows with speed changes.
      const w = 9.5;
      const step = (pos: number, vel: number, goal: number): [number, number] => {
        const d = pos - goal;
        const t = (vel + w * d) * dt;
        const e = Math.exp(-w * dt);
        return [goal + (d + t) * e, (vel - w * t) * e];
      };
      [this.x, this.vx] = step(this.x, this.vx, gx);
      [this.y, this.vy] = step(this.y, this.vy, gy);
      this.zoom += (gz - this.zoom) * (1 - Math.exp(-dt / 0.13));
    }

    const z = this.zoom * v.dpr;
    // Extent of the view in tiles along either axis; see worldToScreen.
    const reach = (v.width / 2 / z / 64 + v.height / 2 / z / 32) / 2 - OVERSCAN;
    const c = screenToWorld(this.x, this.y);
    const p = worldToScreen(limit(c.x, reach, this.mapWidth), limit(c.y, reach, this.mapHeight));

    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const s = this.trauma * this.trauma * 15;
    v.update(p.sx + Math.sin(time * 71) * s + Math.sin(time * 37) * s * 0.5, p.sy + Math.cos(time * 63) * s * 0.8, z);
  }
}

const limit = (v: number, reach: number, size: number): number =>
  reach * 2 >= size ? size / 2 : Math.max(reach, Math.min(size - reach, v));
