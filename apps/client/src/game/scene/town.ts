import { STOREY, worldToScreen, type Building, type Level, type TownMap } from '@deadwood/shared';
import type { ArtPiece, TownArt } from '../../contracts';
import { AlphaMap } from '../gfx/alpha-map';
import { Sprite, type AtlasTextures, type Region } from '../gfx/sprite';
import type { ViewTransform } from '../gfx/view';
import { Effect } from '../gfx/world-pipeline';
import { hides } from '../sim/volumes';

/** Pieces that appear and disappear together. */
interface Group {
  alpha: number;
  target: number;
}
interface DoorState {
  open: boolean;
  /** Progress of the swap, 1 = settled. */
  blend: number;
}
class Piece {
  readonly sprite: Sprite;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  stamp = 0;
  /** Drawn on the ground layer in the current view. */
  flat = false;
  readonly tall: boolean;
  /** Buildings in front of a glow: its light must not reach their roofs. */
  readonly behind: string[] = [];
  /** Regions of an animated piece, or null. */
  readonly cycle: Region[] | null;
  /** De-synchronises swaying and flickering. */
  readonly phase: number;

  constructor(readonly art: ArtPiece, region: Region, readonly group: Group, readonly door: DoorState | null, cycle: Region[] | null, readonly index: number) {
    const p = worldToScreen(art.x, art.y, art.z);
    this.sprite = new Sprite(region);
    this.sprite.x = p.sx;
    this.sprite.y = p.sy;
    this.sprite.depth = art.depth;
    this.sprite.effect = art.glow ? Effect.additive : Effect.normal;
    this.left = p.sx - region.ax;
    this.top = p.sy - region.ay;
    this.right = this.left + region.w;
    this.bottom = this.top + region.h;
    // A person is about 100 px tall; anything clearly higher can hide one.
    this.tall = region.ay > 84;
    this.cycle = cycle && cycle.length > 0 ? cycle : null;
    this.phase = (index * 0.61803) % 1;
  }
}

const CELL = 512;
/** Extra border collected around the screen, so that lists are rebuilt a couple of times per second at most. */
const MARGIN = 360;

export interface ViewerPlace {
  buildingId: string | null;
  level: Level;
}

/**
 * Static scenery: thousands of baked pieces, of which a few hundred are ever near the camera. Lists are rebuilt only
 * when the camera leaves the collected area or something is shown or hidden; between rebuilds nothing is sorted.
 */
export class Town {
  readonly ground: Sprite[] = [];
  readonly objects: Sprite[] = [];
  readonly overhead: Sprite[] = [];
  private readonly visible: Piece[] = [];
  private readonly objectPieces: Piece[] = [];
  private readonly overheadPieces: Piece[] = [];
  private readonly pieces: Piece[] = [];
  private readonly cells: Piece[][] = [];
  private readonly originX: number;
  private readonly originY: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly always: Group = { alpha: 1, target: 1 };
  private readonly shells = new Map<string, Group>();
  private readonly interiors = new Map<string, Group>();
  private readonly aside = new Set<string>();
  private readonly doors = new Map<string, DoorState>();
  private readonly alpha: AlphaMap;
  private readonly buildings = new Map<string, Building>();
  private stamp = 0;
  private dirty = true;
  private cullLeft = 0;
  private cullTop = 0;
  private cullRight = -1;
  private cullBottom = -1;
  private place: ViewerPlace = { buildingId: null, level: 0 };
  private readonly plinth: Sprite[] = [];
  private plinthAlpha = 0;
  rebuilds = 0;
  /** Depth of the floor the viewer stands on when it is painted among the objects (upstairs), or null. */
  floorDepth: number | null = null;

  constructor(private readonly map: TownMap, art: TownArt, textures: AtlasTextures, wall: Region) {
    this.alpha = new AlphaMap(art);
    for (const b of map.buildings) this.buildings.set(b.id, b);
    art.pieces.forEach((p, i) => {
      const region = textures.region(p.frame);
      if (!region) return;
      const cycle = p.cycle ? p.cycle.frames.map((f) => textures.region(f)).filter((r): r is Region => r !== null) : null;
      this.pieces.push(new Piece(p, region, this.groupOf(p), p.door ? this.doorOf(p.door.id) : null, cycle, i));
    });

    for (const p of this.pieces) {
      if (!p.art.glow) continue;
      for (const b of map.buildings) if (b.id !== p.art.buildingId && hides(b, p.art.x, p.art.y, p.art.z)) p.behind.push(b.id);
    }

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const p of this.pieces) {
      left = Math.min(left, p.left);
      top = Math.min(top, p.top);
      right = Math.max(right, p.right);
      bottom = Math.max(bottom, p.bottom);
    }
    if (this.pieces.length === 0) left = top = right = bottom = 0;
    this.originX = left;
    this.originY = top;
    this.columns = Math.max(1, Math.ceil((right - left) / CELL));
    this.rows = Math.max(1, Math.ceil((bottom - top) / CELL));
    this.cells = Array.from({ length: this.columns * this.rows }, () => []);
    for (const p of this.pieces) {
      this.eachCell(p.left, p.top, p.right, p.bottom, (cell) => { cell.push(p); });
    }
    for (let i = 0; i < 2; i++) {
      const s = new Sprite(wall);
      s.tint = i === 0 ? 0x2a1d18 : 0x1d1412;
      this.plinth.push(s);
    }
  }

  private groupOf(p: ArtPiece): Group {
    if (p.visibility === 'always' || !p.buildingId) return this.always;
    const shell = p.visibility === 'shell';
    const store = shell ? this.shells : this.interiors;
    const key = shell ? p.buildingId : `${p.buildingId}:${p.level}`;
    let g = store.get(key);
    if (!g) {
      g = { alpha: shell ? 1 : 0, target: shell ? 1 : 0 };
      store.set(key, g);
    }
    return g;
  }
  private doorOf(id: string): DoorState {
    let d = this.doors.get(id);
    if (!d) {
      d = { open: false, blend: 1 };
      this.doors.set(id, d);
    }
    return d;
  }

  private eachCell(left: number, top: number, right: number, bottom: number, visit: (cell: Piece[]) => void): void {
    const c0 = Math.max(0, Math.floor((left - this.originX) / CELL));
    const c1 = Math.min(this.columns - 1, Math.floor((right - this.originX) / CELL));
    const r0 = Math.max(0, Math.floor((top - this.originY) / CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((bottom - this.originY) / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) visit(this.cells[r * this.columns + c]!);
  }

  setDoor(id: string, open: boolean): void {
    const d = this.doors.get(id);
    if (!d || d.open === open) return;
    d.open = open;
    d.blend = 0;
  }

  /** Where the viewer is decides which shell opens and which rooms appear. */
  setPlace(place: ViewerPlace, instant: boolean): void {
    if (place.buildingId === this.place.buildingId && place.level === this.place.level && !instant) return;
    this.place = { ...place };
    this.openShells();
    const inside = place.buildingId ? `${place.buildingId}:${place.level}` : '';
    for (const [id, g] of this.interiors) g.target = id === inside ? 1 : 0;
    if (instant) {
      for (const g of [...this.shells.values(), ...this.interiors.values()]) g.alpha = g.target;
    }
    this.layPlinth(place);
    this.dirty = true;
  }

  /** Everybody at these spots must be visible (trial seats): buildings that cover them step aside. `null` ends it. */
  stageAt(spots: readonly { x: number; y: number }[] | null): void {
    this.aside.clear();
    for (const { x, y } of spots ?? []) {
      const feet = worldToScreen(x, y);
      for (const p of this.pieces) {
        const id = p.art.buildingId;
        if (!id || p.art.visibility !== 'shell' || p.art.glow || p.art.depth <= x + y || this.aside.has(id)) continue;
        if (feet.sx > p.left && feet.sx < p.right && feet.sy > p.top && feet.sy - 90 < p.bottom && this.hides(p, feet.sx, feet.sy)) this.aside.add(id);
      }
    }
    this.openShells();
    this.dirty = true;
  }
  private openShells(): void {
    const { place } = this;
    for (const [id, g] of this.shells) g.target = id === place.buildingId ? 0 : this.aside.has(id) || this.blocksRoom(id, place) ? 0.07 : 1;
  }

  /** Opacity of a building's outside. */
  readonly shellAlpha = (id: string): number => this.shells.get(id)?.alpha ?? 1;

  /** A neighbour that would cover part of the room the viewer is in. */
  private blocksRoom(id: string, place: ViewerPlace): boolean {
    const room = place.buildingId ? this.buildings.get(place.buildingId)?.rect : undefined;
    const b = this.buildings.get(id);
    if (!room || !b) return false;
    for (let y = room.y + 0.5; y < room.y + room.h; y++) {
      for (let x = room.x + 0.5; x < room.x + room.w; x++) if (hides(b, x, y, place.level * STOREY + 0.4)) return true;
    }
    return false;
  }

  /** On the upper floor the storey below becomes a dark base, so that the rooms do not float over the street. */
  private layPlinth(place: ViewerPlace): void {
    const b = place.buildingId && place.level === 1 ? this.buildings.get(place.buildingId) : undefined;
    if (!b) return;
    const { x, y, w, h } = b.rect;
    const [south, east] = this.plinth;
    if (!south || !east) return;
    const a = worldToScreen(x, y + h, STOREY);
    const c = worldToScreen(x + w, y + h, STOREY);
    const height = worldToScreen(0, 0, 0).sy - worldToScreen(0, 0, STOREY).sy;
    for (const [s, at, tiles, slope] of [[south, a, w, 32], [east, c, h, -32]] as const) {
      const r = s.region;
      s.scaleX = (tiles * 64) / (r.w - r.ax * 2);
      s.scaleY = height / (r.h - r.ay * 2);
      s.x = at.sx;
      s.y = at.sy;
      s.shear = tiles * slope;
      s.depth = x + w + y + h - 0.6;
    }
  }

  private inFront(b: Building, p: ArtPiece): boolean {
    return p.x >= b.rect.x + b.rect.w - 0.01 || p.y >= b.rect.y + b.rect.h - 0.01;
  }

  /** Something on the street in front, tall enough to reach over the front edge of a room drawn one storey up. */
  private pokesInto(b: Building, p: Piece): boolean {
    if (p.art.layer === 'ground' || p.art.buildingId || !this.inFront(b, p.art)) return false;
    const { x, y, w, h } = b.rect;
    const west = worldToScreen(x, y + h, STOREY);
    const south = worldToScreen(x + w, y + h, STOREY);
    const east = worldToScreen(x + w, y, STOREY);
    if (p.right < west.sx || p.left > east.sx) return false;
    // The edge is lowest at the south corner: take the point of the piece closest to it.
    const at = Math.min(Math.max(south.sx, p.left), p.right);
    const end = at < south.sx ? west : east;
    const k = end.sx === south.sx ? 0 : (at - south.sx) / (end.sx - south.sx);
    return p.top < south.sy + (end.sy - south.sy) * k;
  }

  private collect(view: ViewTransform): void {
    this.rebuilds++;
    this.dirty = false;
    this.cullLeft = view.left - MARGIN;
    this.cullTop = view.top - MARGIN;
    this.cullRight = view.right + MARGIN;
    this.cullBottom = view.bottom + MARGIN;
    const upstairs = this.place.level === 1 && this.place.buildingId ? this.buildings.get(this.place.buildingId) : undefined;
    const stamp = ++this.stamp;
    const visible = this.visible;
    visible.length = 0;
    this.eachCell(this.cullLeft, this.cullTop, this.cullRight, this.cullBottom, (cell) => {
      for (const p of cell) {
        if (p.stamp === stamp) continue;
        p.stamp = stamp;
        if (p.right < this.cullLeft || p.left > this.cullRight || p.bottom < this.cullTop || p.top > this.cullBottom) continue;
        if (p.group.alpha === 0 && p.group.target === 0) continue;
        if (upstairs && this.pokesInto(upstairs, p)) continue;
        visible.push(p);
      }
    });

    // Upper floors are lifted off the ground: scenery behind the building must be painted before them.
    const back = upstairs ? upstairs.rect.x + upstairs.rect.y - 2 : 0;
    this.floorDepth = upstairs ? back + 1.5 : null;
    for (const p of visible) {
      const a = p.art;
      const lifted = upstairs && a.buildingId === upstairs.id && a.visibility === 'interior';
      p.flat = a.layer === 'ground' && !lifted;
      let depth = a.depth;
      if (upstairs && a.layer === 'object' && !lifted && !this.inFront(upstairs, a)) depth = Math.min(depth, back + a.depth * 0.001);
      if (lifted && a.layer === 'ground') depth = back + 1;
      // The ground keeps the order in which the art laid it.
      p.sprite.depth = p.flat ? 0 : depth;
    }
    visible.sort((a, b) => a.sprite.depth - b.sprite.depth || a.index - b.index);
    this.ground.length = this.objects.length = this.overhead.length = 0;
    this.objectPieces.length = this.overheadPieces.length = 0;
    for (const p of visible) {
      if (p.flat) this.ground.push(p.sprite);
      else if (p.art.layer === 'overhead') {
        this.overhead.push(p.sprite);
        this.overheadPieces.push(p);
      } else {
        this.objects.push(p.sprite);
        this.objectPieces.push(p);
      }
    }
    if (upstairs) this.insertPlinth();
  }

  private insertPlinth(): void {
    for (const s of this.plinth) {
      let i = this.objects.length;
      while (i > 0 && this.objects[i - 1]!.depth > s.depth) i--;
      this.objects.splice(i, 0, s);
    }
  }

  /**
   * @param night 0..1, drives lit windows and lamps
   * @param cut region around the player that must stay visible, in projected pixels
   * @returns whether scenery covers the player right now
   */
  update(
    view: ViewTransform, dtMs: number, time: number, night: number, wind: number, dark: ReadonlySet<string>,
    playerDepth: number, cutX: number, cutY: number, cutRx: number, cutRy: number, feetX: number, feetY: number,
  ): boolean {
    const fade = dtMs / 230;
    for (const store of [this.shells, this.interiors]) {
      for (const g of store.values()) {
        if (g.alpha === g.target) continue;
        g.alpha = g.alpha < g.target ? Math.min(g.target, g.alpha + fade) : Math.max(g.target, g.alpha - fade);
        if (g.alpha === g.target) this.dirty = true;
      }
    }
    for (const d of this.doors.values()) if (d.blend < 1) d.blend = Math.min(1, d.blend + dtMs / 110);
    this.plinthAlpha += ((this.place.level === 1 && this.place.buildingId ? 1 : 0) - this.plinthAlpha) * Math.min(1, dtMs / 120);
    for (const s of this.plinth) s.alpha = this.plinthAlpha * 0.96;

    if (this.dirty || view.left < this.cullLeft || view.top < this.cullTop || view.right > this.cullRight || view.bottom > this.cullBottom) {
      this.collect(view);
    }

    const visible = this.visible;
    for (let i = 0; i < visible.length; i++) {
      const p = visible[i]!;
      const s = p.sprite;
      let alpha = p.group.alpha;
      const d = p.door;
      if (d && p.art.door) {
        // The new leaf fades in over the old one, which stays until it is covered.
        if (p.art.door.open === d.open) alpha *= d.blend;
        else if (d.blend >= 1) alpha = 0;
      }
      if (p.art.glow) {
        const id = p.art.buildingId;
        const lit = id && dark.has(id) ? 0 : p.art.visibility === 'interior' ? Math.max(0.45, night) : night;
        alpha *= lit * (0.9 + 0.1 * Math.sin(time * 5.1 + p.phase * 40) * Math.sin(time * 2.3 + p.phase * 17));
      }
      if (p.cycle && p.art.cycle) s.region = p.cycle[Math.floor(time * p.art.cycle.fps + p.phase * p.cycle.length) % p.cycle.length]!;
      if (p.art.motion === 'sway') {
        s.skew = (Math.sin(time * (1.1 + wind) + p.phase * 6.28) * (0.8 + 2.2 * wind) + wind * 1.4) * Math.min(1.6, s.region.h / 90);
      }
      s.alpha = alpha;
    }

    let covered = false;
    const objects = this.objectPieces;
    for (let i = 0; i < objects.length; i++) {
      const p = objects[i]!;
      const s = p.sprite;
      const glow = p.art.glow === true;
      let effect: Sprite['effect'] = glow ? Effect.additive : Effect.normal;
      if (p.tall && p.art.depth > playerDepth && p.right > cutX - cutRx && p.left < cutX + cutRx && p.bottom > cutY - cutRy && p.top < cutY + cutRy) {
        if (p.art.visibility !== 'interior') {
          effect = glow ? Effect.additiveCutout : Effect.cutout;
          if (!covered && s.alpha > 0.3 && !glow) covered = this.hides(p, feetX, feetY);
        }
      }
      s.effect = effect;
    }
    const over = this.overheadPieces;
    for (let i = 0; i < over.length; i++) {
      const p = over[i]!;
      const near = p.right > cutX - 60 && p.left < cutX + 60 && p.bottom > cutY - 70 && p.top < cutY + 60;
      p.sprite.effect = p.art.glow ? Effect.additive : near ? Effect.cutout : Effect.normal;
    }
    return covered;
  }

  /** Centre, size and strength of every lit window or lamp in sight. */
  eachGlow(visit: (x: number, y: number, w: number, h: number, strength: number) => void): void {
    for (const p of this.objectPieces) {
      if (!p.art.glow || p.sprite.alpha <= 0.04) continue;
      let k = p.sprite.alpha;
      for (const id of p.behind) k *= 1 - this.shellAlpha(id);
      if (k > 0.02) visit((p.left + p.right) / 2, (p.top + p.bottom) / 2, p.right - p.left, p.bottom - p.top, k);
    }
  }

  /** Samples the body of the player against the real shape of the piece, not its bounding box. */
  private hides(p: Piece, feetX: number, feetY: number): boolean {
    let hits = 0;
    for (let k = 0; k < 5; k++) {
      const dy = -14 - k * 18;
      if (this.alpha.at(p.art.frame, feetX - p.sprite.x, feetY + dy - p.sprite.y) > 120) hits++;
    }
    return hits >= 2;
  }

  /** Live sprites of a prop. Glows are light, not matter. */
  partsAt(x: number, y: number, level: Level): Sprite[] {
    return this.pieces.filter((p) => !p.art.glow && !p.art.door && p.art.level === level && Math.abs(p.art.x - x) < 0.01 && Math.abs(p.art.y - y) < 0.01).map((p) => p.sprite);
  }
  doorParts(doorId: string): Sprite[] {
    return this.pieces.filter((p) => p.art.door?.id === doorId).map((p) => p.sprite);
  }

  get stats(): { pieces: number; drawn: number; rebuilds: number } {
    return { pieces: this.pieces.length, drawn: this.visible.length, rebuilds: this.rebuilds };
  }
  get bounds(): Readonly<{ width: number; height: number }> {
    return this.map;
  }
}
