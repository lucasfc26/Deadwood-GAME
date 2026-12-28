import { STOREY, type LightSource, type Prop, type TownMap } from '@deadwood/shared';
import type { ArtKind } from '../props/types';
import type { ArtPiece } from '../../contracts';
import type { PageSet } from '../atlas/pages';
import type { BuildingPlan } from '../buildings/plan';
import type { Engine } from '../engine/engine';
import { DAY, INTERIOR } from '../engine/light';
import { css } from '../materials/palette';
import { propModel, type PropLibrary } from '../props';
import { bakeProp, type PropSprite } from './props';
import type { SpriteBatch } from './sprites';

/** How far things that hang on a wall come down when that wall is cut low: they end up standing on its cap. */
const LOWERED: Partial<Record<ArtKind, number>> = { painting: 0.6, key_rack: 0.52, wanted_board: 0.28 };

export type ArtProp = Omit<Prop, 'kind'> & { kind: ArtKind };

export class Furnisher {
  private readonly mailboxes: ReadonlySet<string | null>;
  private readonly sprites = new Map<string, PropSprite>();
  constructor(private readonly engine: Engine, private readonly batch: SpriteBatch, private readonly lib: PropLibrary, private readonly pages: PageSet, map: TownMap, private readonly plans: ReadonlyMap<string, BuildingPlan>) {
    this.mailboxes = new Set(map.interactables.filter((i) => i.kind === 'mailbox').map((i) => i.refId));
  }

  /** The building a prop is seen from the inside of, or null for the street. */
  indoors(q: ArtProp): BuildingPlan | null {
    const p = q.buildingId ? this.plans.get(q.buildingId) : undefined;
    return p && q.x > p.x0 && q.x < p.x1 && q.y > p.y0 && q.y < p.y1 ? p : null;
  }
  look(q: ArtProp, plan: BuildingPlan | null): number {
    if (q.kind === 'lantern') return plan && !this.onBackWall(q, plan) ? 1 : 0;
    if (q.kind === 'fence_post') return this.mailboxes.has(q.id) ? 4 : q.variant % 4;
    return this.lib.lookFor(q);
  }
  private onBackWall(q: ArtProp, p: BuildingPlan): boolean { return (q.rot === 0 && q.y < p.y0 + 0.6) || (q.rot === 3 && q.x < p.x0 + 0.6); }

  /** Just behind the low front walls in these columns: furniture that touches them must not stick out in front. */
  private frontWall(p: BuildingPlan, d0: number, d1: number): number {
    const corner = p.x1 - p.y1;
    return Math.min(d0 < corner ? 2 * p.y1 + Math.floor(d0 * 2) / 2 : Infinity, d1 > corner ? 2 * p.x1 - Math.ceil(d1 * 2) / 2 : Infinity) - 0.03;
  }

  place(q: ArtProp, out: ArtPiece[], light: LightSource | null): void {
    const plan = this.indoors(q), model = propModel(q.kind), hung = LOWERED[q.kind];
    let z = q.level * STOREY;
    if (hung !== undefined && plan && !this.onBackWall(q, plan)) {
      if (q.rot === 1 || q.rot === 2) return; // only its back would show
      z -= hung;
    }
    const look = this.look(q, plan), key = `${plan ? 'i' : 'o'}.${q.kind}.${look}.${q.rot}`;
    let s = this.sprites.get(key);
    if (!s) { s = bakeProp(this.engine, this.batch, this.lib, q.kind, look, q.rot, plan ? INTERIOR : DAY, plan ? 'i.' : 'o.'); this.sprites.set(key, s); }
    const layer = model.layer === 'ground' ? 'ground' as const : model.layer === 'overhead' ? 'overhead' as const : 'object' as const;
    const base = { x: q.x, y: q.y, z, level: q.level, visibility: plan ? 'interior' as const : 'always' as const, buildingId: plan ? plan.building.id : null };
    for (const p of s.pieces) {
      out.push({ ...base, layer, frame: p.frames[0] as string, depth: Math.min(q.x + q.y + p.depth, plan ? this.frontWall(plan, q.x - q.y + p.d0, q.x - q.y + p.d1) : Infinity), ...(model.motion ? { motion: model.motion } : {}), ...(model.cycle ? { cycle: { frames: p.frames, fps: model.cycle.fps } } : {}) });
    }
    for (const h of model.halo ?? []) {
      const c = [1, 0, -1, 0][q.rot] as number, n = [0, -1, 0, 1][q.rot] as number, hx = c * h.x + n * h.z, hy = -n * h.x + c * h.z;
      const color = light?.color ?? h.color;
      out.push({ ...base, x: q.x + hx, y: q.y + hy, z: z + h.y, layer: 'object', frame: this.halo(h.r, color), depth: q.x + q.y + 0.35, glow: true, buildingId: plan ? plan.building.id : light?.buildingId ?? null });
    }
  }

  /** Halo of a lantern fixed to a facade; `hidden` leaves only the light that spills around the canopy. */
  facadeHalo(q: ArtProp, buildingId: string, color: number | undefined, hidden: boolean, out: ArtPiece[]): void {
    for (const h of propModel(q.kind).halo ?? []) {
      const c = [1, 0, -1, 0][q.rot] as number, n = [0, -1, 0, 1][q.rot] as number, x = q.x + c * h.x + n * h.z, y = q.y - n * h.x + c * h.z;
      out.push({ frame: this.halo(h.r, color ?? h.color, hidden), x, y, z: h.y - (hidden ? 0.3 : 0), level: 0, layer: 'object', visibility: 'shell', buildingId, depth: q.x + q.y + 0.35, glow: true });
    }
  }

  /** Soft ground shadow for things that stand on the shared desert picture; falls the same way as the baked ones. */
  shadow(r: number): string {
    const key = `shadow.${r}`;
    if (this.pages.frames[key]) return key;
    const s = this.batch.scale, W = Math.ceil(r * 330 * s), H = Math.ceil(r * 130 * s), at = this.pages.alloc(W, H), g = at.ctx;
    g.save(); g.beginPath(); g.rect(at.x, at.y, W, H); g.clip(); g.translate(at.x + W * 0.36, at.y + H / 2); g.scale(s * r, s * r);
    // long penumbra first, then the dark contact under the thing itself
    for (const [x, y, rx, ry, a] of [[56, -5, 118, 50, 0.34], [4, 2, 66, 32, 0.42]] as const) {
      g.save(); g.translate(x, y); g.scale(rx, ry);
      const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, css(0x3a1e16, a)); q.addColorStop(0.45, css(0x3a1e16, a * 0.72)); q.addColorStop(0.75, css(0x3a1e16, a * 0.24)); q.addColorStop(1, css(0x3a1e16, 0));
      g.fillStyle = q; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
    }
    g.restore();
    this.pages.frames[key] = { page: at.page, x: at.x, y: at.y, w: W, h: H, ax: W * 0.36, ay: H / 2 };
    return key;
  }

  /** Round additive bloom. */
  private halo(r: number, color: number, soft = false): string {
    const key = `halo.${r}.${color}${soft ? '.s' : ''}`;
    if (this.pages.frames[key]) return key;
    const s = this.batch.scale, R = Math.ceil(r * 90 * s), at = this.pages.alloc(R * 2, R * 2), g = at.ctx.createRadialGradient(at.x + R, at.y + R, 0, at.x + R, at.y + R, R);
    if (soft) g.addColorStop(0, css(color, 0.24)); else { g.addColorStop(0, css(0xfff0c8, 0.85)); g.addColorStop(0.08, css(color, 0.62)); } g.addColorStop(0.3, css(color, soft ? 0.17 : 0.24)); g.addColorStop(0.65, css(color, 0.06)); g.addColorStop(1, css(color, 0));
    at.ctx.fillStyle = g; at.ctx.fillRect(at.x, at.y, R * 2, R * 2);
    this.pages.frames[key] = { page: at.page, x: at.x, y: at.y, w: R * 2, h: R * 2, ax: R, ay: R };
    return key;
  }
}
