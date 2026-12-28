import type { Interactable, TownMap } from '@deadwood/shared';
import { Sprite } from '../gfx/sprite';
import { Effect } from '../gfx/world-pipeline';
import type { Town } from './town';

const YELLOW = 0xffd21f;
const AROUND = Array.from({ length: 8 }, (_, k) => ({ x: Math.cos((k * Math.PI) / 4), y: Math.sin((k * Math.PI) / 4) }));

/** A yellow outline around one object: its own sprites, filled and shifted, standing right behind it. */
export class Highlight {
  private parts: Sprite[] = [];
  private readonly copies: Sprite[] = [];
  private id = '';
  /** Projected centre of the object, or null when it has no sprite of its own. */
  at: { x: number; y: number } | null = null;

  constructor(private readonly town: Town, private readonly map: TownMap) {}

  set(item: Interactable | null): void {
    if ((item?.id ?? '') === this.id) return;
    this.id = item?.id ?? '';
    this.parts = item ? this.find(item) : [];
  }

  private find(item: Interactable): Sprite[] {
    if (item.kind === 'door' && item.refId) return this.town.doorParts(item.refId);
    const near = (reach: number) => {
      let best: TownMap['props'][number] | undefined;
      let min = reach;
      for (const p of this.map.props) {
        const d = p.level === item.level && (item.kind !== 'stairs' || p.kind === 'stairs') ? Math.hypot(p.x - item.x, p.y - item.y) : Infinity;
        if (d < min) {
          min = d;
          best = p;
        }
      }
      return best;
    };
    const prop = this.map.props.find((p) => p.id === item.refId && p.level === item.level) ?? near(item.kind === 'stairs' ? 3 : 0.9);
    return prop ? this.town.partsAt(prop.x, prop.y, prop.level) : [];
  }

  /** Appends the outline to the sprites that are sorted with the scenery. */
  lay(into: Sprite[], time: number, zoom: number): void {
    if (this.parts.length === 0) return;
    let depth = Infinity;
    for (const p of this.parts) depth = Math.min(depth, p.depth);
    const width = (4 + 0.8 * Math.sin(time * 5)) / Math.max(0.5, zoom);
    let n = 0;
    for (const p of this.parts) {
      if (p.alpha <= 0.02) continue;
      for (const o of AROUND) {
        let s = this.copies[n];
        if (!s) {
          s = new Sprite(p.region);
          s.effect = Effect.fill;
          s.tint = YELLOW;
          this.copies.push(s);
        }
        s.region = p.region;
        s.x = p.x + o.x * width;
        s.y = p.y + o.y * width;
        s.scaleX = p.scaleX;
        s.scaleY = p.scaleY;
        s.skew = p.skew;
        s.shear = p.shear;
        s.rotation = p.rotation;
        s.flip = p.flip;
        s.alpha = p.alpha;
        // Behind every part, or the outline of one would run across its neighbour.
        s.depth = depth - 0.001;
        into.push(s);
        n++;
      }
    }
  }
}
