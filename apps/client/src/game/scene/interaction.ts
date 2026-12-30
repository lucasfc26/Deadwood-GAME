import { withinReach, type DoorOpen, type World } from '@deadwood/game-core';
import { SIM, STOREY, worldToScreen, type Interactable, type InteractKind, type WorldPos } from '@deadwood/shared';
import type { HoverTarget } from '../../contracts';
import type { Sprite } from '../gfx/sprite';
import type { ViewTransform } from '../gfx/view';
import type { Actors } from './actors';

export interface Targeting {
  abilityId: string;
  target: 'player' | 'body' | 'place';
  range: number | null;
}

/** Where the prompt points, in world units above the floor. */
const HEIGHT: Partial<Record<InteractKind, number>> = { door: 1.3, window: 1.6, wanted_board: 1.7, read_notice: 1.6, archive: 1.5, ring_bell: 1.4, grave: 0.6, sit: 0.7 };
export const promptHeight = (kind: InteractKind): number => HEIGHT[kind] ?? 1.1;
/** Things that live on a wall: the wall itself must not count as an obstacle. */
const ON_WALL: ReadonlySet<InteractKind> = new Set(['door', 'window', 'wanted_board', 'archive', 'read_notice', 'mailbox']);
/** The pointer keeps priority over the nearest object for this long after its last movement. */
const POINTER_MS = 2500;
/** From how far away a body can be reported. */
export const REPORT_REACH = 3.3;
/** How much closer, in tiles, another object must be to take the prompt away from the current one. */
export const STICKY = 0.35;

/** What shootouts leave to be done with the furniture. */
export const IN_A_FIGHT: ReadonlySet<InteractKind> = new Set(['door', 'window', 'hide', 'sit', 'pray', 'drink', 'ring_bell']);

/** Somebody to use rather than something: the hostages of a rescue. */
export interface Extra {
  id: string;
  x: number;
  y: number;
  level: WorldPos['level'];
  labelKey: string;
}

interface Candidate {
  kind: HoverTarget['kind'];
  id: string;
  labelKey: string;
  inRange: boolean;
  /** Projected position of the prompt and of the floor mark. */
  sx: number;
  sy: number;
  floorX: number;
  floorY: number;
  x: number;
  y: number;
  reach: number;
}

/** Finds what the pointer or E would act on. It only suggests: the server decides whether anything happens. */
export class Interaction {
  private readonly byCell = new Map<number, Interactable[]>();
  current: Candidate | null = null;
  targeting: Targeting | null = null;
  hoverPlace: { id: string; rect: { x: number; y: number; w: number; h: number } } | null = null;
  /** What the player is doing with their body: it changes what E means. */
  resting: 'seat' | 'hide' | null = null;
  /** Object of the current errand: it wins over its neighbours. */
  wanted: string | null = null;
  /** Things that come and go: what a crisis asks for, traps. */
  extras: readonly Interactable[] = [];
  /** The dead see everything but only have their own unfinished missions. null = alive. */
  unfinished: ReadonlySet<string> | null = null;
  /** Whether a body on the ground can be reported now. */
  reports = false;
  /** Shootouts: only doors and these people answer to E, and the pointer is busy aiming. */
  people: readonly Extra[] | null = null;
  private emitted = '';

  constructor(private readonly world: World, private readonly doorOpen: DoorOpen, private readonly emit: (t: HoverTarget | null) => void, private readonly moveTo: (x: number, y: number) => void) {
    for (const i of world.map.interactables) {
      const key = this.cell(i.x, i.y);
      const list = this.byCell.get(key);
      if (list) list.push(i);
      else this.byCell.set(key, [i]);
    }
  }
  private cell(x: number, y: number): number {
    return Math.floor(y / 4) * 1024 + Math.floor(x / 4);
  }

  private *near(x: number, y: number): Iterable<Interactable> {
    for (let dy = -4; dy <= 4; dy += 4) {
      for (let dx = -4; dx <= 4; dx += 4) yield* this.byCell.get(this.cell(x + dx, y + dy)) ?? [];
    }
    for (const i of this.extras) if (Math.abs(i.x - x) < 8 && Math.abs(i.y - y) < 8) yield i;
  }

  private reachable(i: Interactable, pos: WorldPos): boolean {
    if (this.unfinished) return this.unfinished.has(i.id) && Math.hypot(i.x - pos.x, i.y - pos.y) <= i.radius;
    return withinReach(this.world, pos, i, this.doorOpen);
  }

  update(pos: WorldPos, facing: { dx: number; dy: number }, actors: Actors, view: ViewTransform, pointer: { x: number; y: number; at: number }, now: number, busy: boolean): void {
    const t = this.targeting;
    const pointing = pointer.x >= 0;
    let found: Candidate | null = null;
    this.hoverPlace = null;
    if (t) {
      if (pointing) {
        if (t.target === 'place') this.pickPlace(pos, view, pointer);
        else found = this.pickBeing(pos, actors, view, pointer, t);
      }
    } else if (this.people) {
      if (!busy) found = this.someone(pos, this.people) ?? this.nearest(pos, facing);
    } else if (!busy) {
      if (pointing && now - pointer.at < POINTER_MS) found = this.pickThing(pos, view, pointer) ?? this.pickBeing(pos, actors, view, pointer, null);
      if (!found || (found.kind === 'interactable' && !found.inRange)) {
        const near = this.nearest(pos, facing);
        if (near && !found) found = near;
        found ??= this.fallen(pos, actors);
      }
    }
    this.current = found;
  }

  /**
   * Tells the interface what the prompt says, only when that changes, and where it hangs, on every frame: the camera
   * moves on every frame too, and a prompt that follows it any less often trembles.
   */
  publish(view: ViewTransform, actors: Actors): void {
    const c = this.current;
    if (!c) {
      if (this.emitted !== '') this.emit(null);
      this.emitted = '';
      return;
    }
    if (c.kind === 'player') {
      const a = actors.find(c.id);
      if (a) {
        c.sx = a.sx;
        c.sy = a.sy - a.heightPx;
      }
    }
    // Scenery moves by whole device pixels; so must whatever hangs from it. People do not.
    const snap = c.kind === 'player' ? (v: number) => v : Math.round;
    this.moveTo(snap(view.toDeviceX(c.sx)) / view.dpr, snap(view.toDeviceY(c.sy)) / view.dpr);
    const key = `${c.kind}|${c.id}|${c.inRange ? 1 : 0}|${c.labelKey}`;
    if (key === this.emitted) return;
    this.emitted = key;
    this.emit({ kind: c.kind, id: c.id, labelKey: c.labelKey, inRange: c.inRange });
  }

  private candidate(i: Interactable, inRange: boolean): Candidate {
    const z = i.level * STOREY;
    const p = worldToScreen(i.x, i.y, z + (HEIGHT[i.kind] ?? 1.1));
    const f = worldToScreen(i.x, i.y, z);
    const labelKey = i.kind === 'hide' && this.resting === 'hide' ? 'hud.leaveHideout' : `interact.${i.kind}`;
    return { kind: 'interactable', id: i.id, labelKey, inRange, sx: p.sx, sy: p.sy, floorX: f.sx, floorY: f.sy, x: i.x, y: i.y, reach: i.radius };
  }

  /** The body at one's feet. */
  private fallen(pos: WorldPos, actors: Actors): Candidate | null {
    if (!this.reports) return null;
    for (const b of actors.bodies()) {
      const { id, x, y, level } = b.view;
      if (level !== pos.level || Math.hypot(x - pos.x, y - pos.y) > 1.8) continue;
      return { kind: 'body', id, labelKey: 'interact.report', inRange: true, sx: b.sx, sy: b.sy - 50, floorX: b.sx, floorY: b.sy, x, y, reach: 1.8 };
    }
    return null;
  }
  private someone(pos: WorldPos, people: readonly Extra[]): Candidate | null {
    for (const e of people) {
      if (e.level !== pos.level || Math.hypot(e.x - pos.x, e.y - pos.y) > 1.7) continue;
      if (!this.world.lineOfSight(pos, { x: e.x, y: e.y, level: e.level }, this.doorOpen)) continue;
      const p = worldToScreen(e.x, e.y, e.level * STOREY + 1.35);
      const f = worldToScreen(e.x, e.y, e.level * STOREY);
      return { kind: 'interactable', id: e.id, labelKey: e.labelKey, inRange: true, sx: p.sx, sy: p.sy, floorX: f.sx, floorY: f.sy, x: e.x, y: e.y, reach: 1.7 };
    }
    return null;
  }

  private nearest(pos: WorldPos, facing: { dx: number; dy: number }): Candidate | null {
    let best: Interactable | null = null;
    let min = Infinity;
    for (const i of this.near(pos.x, pos.y)) {
      // Stairs are climbed by walking into them.
      if (i.level !== pos.level || (this.people && !IN_A_FIGHT.has(i.kind)) || i.kind === 'stairs' || (i.kind === 'sit' && this.resting === 'seat') || (i.kind !== 'hide' && this.resting === 'hide')) continue;
      const dx = i.x - pos.x;
      const dy = i.y - pos.y;
      const d = Math.hypot(dx, dy);
      // What the errand asks for always wins; then what is in front and, between equals, what was already chosen.
      const score = d - (d > 0.05 ? ((dx * facing.dx + dy * facing.dy) / d) * 0.45 : 0)
        - (i.id === this.current?.id ? STICKY : 0) - (i.id === this.wanted ? 10 : 0) - (this.extras.includes(i) ? 5 : 0);
      if (score >= min || !this.reachable(i, pos)) continue;
      min = score;
      best = i;
    }
    return best ? this.candidate(best, true) : null;
  }

  private pickThing(pos: WorldPos, view: ViewTransform, pointer: { x: number; y: number }): Candidate | null {
    let best: Interactable | null = null;
    let min = 46;
    const w = view.cssToWorld(pointer.x, pointer.y, pos.level * STOREY);
    const px = pointer.x * view.dpr;
    const py = pointer.y * view.dpr;
    // The pointer usually rests on the object, above the floor point it stands on.
    for (let k = 0; k < 3; k++) {
      for (const i of this.near(w.x + k, w.y + k)) {
        if (i.level !== pos.level || (this.unfinished && !this.unfinished.has(i.id))) continue;
        const p = worldToScreen(i.x, i.y, i.level * STOREY + (HEIGHT[i.kind] ?? 1.1) * 0.6);
        const d = Math.hypot(view.toDeviceX(p.sx) - px, (view.toDeviceY(p.sy) - py) * 0.75) / view.zoom;
        if (d < min) {
          min = d;
          best = i;
        }
      }
    }
    // Nothing is offered through walls or from the other side of the town.
    if (!best || Math.hypot(best.x - pos.x, best.y - pos.y) > 14) return null;
    if (this.world.isIndoors({ x: best.x, y: best.y, level: best.level }) && !ON_WALL.has(best.kind)
      && this.world.buildingAt({ x: best.x, y: best.y, level: best.level }) !== this.world.buildingAt(pos)) return null;
    return this.candidate(best, this.reachable(best, pos));
  }

  private pickBeing(pos: WorldPos, actors: Actors, view: ViewTransform, pointer: { x: number; y: number }, t: Targeting | null): Candidate | null {
    const px = pointer.x * view.dpr;
    const py = pointer.y * view.dpr;
    let best: Candidate | null = null;
    let min = 1;
    const reach = t ? (t.range ?? Infinity) : REPORT_REACH;
    const test = (kind: 'player' | 'body', id: string, sx: number, sy: number, x: number, y: number, w: number, h: number, head: number) => {
      const dx = Math.abs(view.toDeviceX(sx) - px) / view.zoom / w;
      const dy = Math.abs(view.toDeviceY(sy - h / 2) - py) / view.zoom / (h / 2);
      const d = Math.max(dx, dy);
      if (d >= min) return;
      min = d;
      best = {
        kind, id, labelKey: kind === 'body' && !t && this.reports ? 'interact.report' : `interact.${kind}`, inRange: Math.hypot(x - pos.x, y - pos.y) <= reach,
        sx, sy: sy - head, floorX: sx, floorY: sy, x, y, reach: SIM.INTERACT_RADIUS,
      };
    };
    if (!t || t.target === 'body') for (const b of actors.bodies()) test('body', b.view.id, b.sx, b.sy, b.view.x, b.view.y, 48, 56, 50);
    if (!t || t.target === 'player') {
      for (const a of actors.visible()) {
        if (a.level !== pos.level || a.seen === 'ghost') continue;
        test('player', a.id, a.sx, a.sy, a.x, a.y, 30, a.heightPx + 10, a.heightPx);
      }
    }
    return best;
  }

  private pickPlace(pos: WorldPos, view: ViewTransform, pointer: { x: number; y: number }): void {
    const map = this.world.map;
    // Facades rise above their floor: try the ground point first, then lower ones as if the wall had been hit.
    for (let z = 0; z <= 5; z += 1.25) {
      const w = view.cssToWorld(pointer.x, pointer.y, z);
      const b = map.buildings.find((r) => w.x >= r.rect.x && w.y >= r.rect.y && w.x < r.rect.x + r.rect.w && w.y < r.rect.y + r.rect.h);
      if (b) {
        this.hoverPlace = { id: b.id, rect: b.rect };
        return;
      }
    }
    const w = view.cssToWorld(pointer.x, pointer.y, 0);
    const a = this.world.areaAt({ x: w.x, y: w.y, level: 0 });
    if (a && a.kind !== 'outskirts' && a.kind !== 'street') this.hoverPlace = { id: a.id, rect: a };
    void pos;
  }

  /** Marks what the current ability could reach. */
  mark(pos: WorldPos, actors: Actors): void {
    const t = this.targeting;
    const c = this.current;
    for (const a of actors.visible()) {
      a.targetable = t?.target === 'player' && a.seen !== 'ghost' && a.level === pos.level && Math.hypot(a.x - pos.x, a.y - pos.y) <= (t.range ?? Infinity);
      a.hovered = c?.kind === 'player' && c.id === a.id;
    }
    for (const b of actors.bodies()) {
      b.targetable = t?.target === 'body' && b.view.level === pos.level && Math.hypot(b.view.x - pos.x, b.view.y - pos.y) <= (t.range ?? Infinity);
      b.hovered = c?.kind === 'body' && c.id === b.view.id;
    }
  }

  /** Lays the marker on the floor under the current object. */
  layMarker(s: Sprite, time: number): boolean {
    const c = this.current;
    if (!c || c.kind !== 'interactable') return false;
    s.x = c.floorX;
    s.y = c.floorY;
    const pulse = 1 + 0.07 * Math.sin(time * 5);
    s.scaleX = s.scaleY = (c.inRange ? 0.42 : 0.36) * pulse;
    s.tint = c.inRange ? 0xffd77a : 0xd8cbb8;
    s.alpha = c.inRange ? 0.9 : 0.4;
    return true;
  }

  dispose(): void {
    if (this.emitted !== '') this.emit(null);
    this.emitted = '';
  }
}
