import { withinReach, type DoorOpen, type World } from '@deadwood/game-core';
import { PERSON, STOREY, type Interactable, type WorldPos } from '@deadwood/shared';
import type { HoverTarget } from '../../contracts';
import { IN_A_FIGHT, promptHeight, REPORT_REACH, STICKY, type Extra, type Targeting } from '../scene/interaction';
import type { Corpse, Person } from './people';

export interface Pick extends HoverTarget { x: number; y: number; z: number }
const key = (x: number, y: number): number => Math.floor(y / 4) * 1024 + Math.floor(x / 4);

/** What E and the crosshair would act on, for somebody who looks along the street instead of down at it. Only a suggestion: the server decides. */
export class Reach {
  private readonly byCell = new Map<number, Interactable[]>();
  current: Pick | null = null;
  place: { id: string; rect: { x: number; y: number; w: number; h: number } } | null = null;
  targeting: Targeting | null = null;
  resting: 'seat' | 'hide' | null = null;
  wanted: string | null = null;
  extras: readonly Interactable[] = [];
  unfinished: ReadonlySet<string> | null = null;
  reports = false;
  people: readonly Extra[] | null = null;
  constructor(private readonly world: World, private readonly doorOpen: DoorOpen) {
    for (const i of world.map.interactables) { const k = key(i.x, i.y), l = this.byCell.get(k); if (l) l.push(i); else this.byCell.set(k, [i]); }
  }

  update(pos: WorldPos, eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, busy: boolean, persons: Iterable<Person>, bodies: Iterable<Corpse>): void {
    const t = this.targeting;
    this.place = null;
    if (t) {
      this.current = t.target === 'place' ? null : this.being(pos, eye, dir, persons, bodies, t);
      if (t.target === 'place') this.place = this.lookedAt(eye, dir);
      return;
    }
    if (busy) { this.current = null; return; }
    this.current = (this.people ? this.someone(pos) : null) ?? this.nearest(pos, dir) ?? this.fallen(pos, bodies);
  }

  private thing(i: Interactable): Pick {
    return { kind: 'interactable', id: i.id, labelKey: i.kind === 'hide' && this.resting === 'hide' ? 'hud.leaveHideout' : `interact.${i.kind}`, inRange: true, x: i.x, y: i.y, z: i.level * STOREY + promptHeight(i.kind) };
  }
  private nearest(pos: WorldPos, dir: { x: number; y: number }): Pick | null {
    let best: Interactable | null = null, min = Infinity;
    const flat = Math.max(0.2, Math.hypot(dir.x, dir.y));
    const test = (i: Interactable): void => {
      if (i.level !== pos.level || (this.people && !IN_A_FIGHT.has(i.kind)) || i.kind === 'stairs' || (i.kind === 'sit' && this.resting === 'seat') || (i.kind !== 'hide' && this.resting === 'hide')) return;
      const dx = i.x - pos.x, dy = i.y - pos.y, d = Math.hypot(dx, dy);
      // Looking at something counts for more here than being next to it.
      const score = d - (d > 0.05 ? ((dx * dir.x + dy * dir.y) / d / flat) * 1.1 : 0) - (i.id === this.current?.id ? STICKY : 0) - (i.id === this.wanted ? 10 : 0) - (this.extras.includes(i) ? 5 : 0);
      if (score >= min || !(this.unfinished ? this.unfinished.has(i.id) && d <= i.radius : withinReach(this.world, pos, i, this.doorOpen))) return;
      min = score; best = i;
    };
    for (let y = -4; y <= 4; y += 4) for (let x = -4; x <= 4; x += 4) this.byCell.get(key(pos.x + x, pos.y + y))?.forEach(test);
    this.extras.forEach(test);
    return best ? this.thing(best) : null;
  }
  private someone(pos: WorldPos): Pick | null {
    for (const e of this.people ?? []) if (e.level === pos.level && Math.hypot(e.x - pos.x, e.y - pos.y) <= 1.7 && this.world.lineOfSight(pos, { x: e.x, y: e.y, level: e.level }, this.doorOpen)) return { kind: 'interactable', id: e.id, labelKey: e.labelKey, inRange: true, x: e.x, y: e.y, z: e.level * STOREY + 1.35 * PERSON };
    return null;
  }
  private fallen(pos: WorldPos, bodies: Iterable<Corpse>): Pick | null {
    if (this.reports) for (const b of bodies) if (b.view.level === pos.level && Math.hypot(b.view.x - pos.x, b.view.y - pos.y) <= REPORT_REACH) return { kind: 'body', id: b.view.id, labelKey: 'interact.report', inRange: true, x: b.view.x, y: b.view.y, z: b.view.level * STOREY + 0.5 };
    return null;
  }

  /** Whoever stands closest to the crosshair, within a narrow cone. */
  private being(pos: WorldPos, eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, persons: Iterable<Person>, bodies: Iterable<Corpse>, t: Targeting): Pick | null {
    let best: Pick | null = null, min = 1;
    const test = (kind: 'player' | 'body', id: string, x: number, y: number, z: number, half: number): void => {
      const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, along = dx * dir.x + dy * dir.y + dz * dir.z;
      if (along < 0.2) return;
      const off = Math.hypot(dx - dir.x * along, dy - dir.y * along, dz - dir.z * along) / (half + along * 0.05);
      if (off >= min) return;
      min = off; best = { kind, id, labelKey: `interact.${kind}`, inRange: Math.hypot(x - pos.x, y - pos.y) <= (t.range ?? Infinity), x, y, z: z + half };
    };
    if (t.target === 'body') for (const b of bodies) test('body', b.view.id, b.view.x, b.view.y, b.view.level * STOREY + 0.25, 0.7);
    else for (const p of persons) if (p.level === pos.level && p.seen !== 'ghost') test('player', p.id, p.x, p.y, p.level * STOREY + 0.8, 0.8);
    return best;
  }
  /** The first house, or named piece of ground, that the line of sight runs into. */
  private lookedAt(eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }): { id: string; rect: { x: number; y: number; w: number; h: number } } | null {
    const { map } = this.world;
    for (let d = 1; d < 70; d += 0.5) {
      const x = eye.x + dir.x * d, y = eye.y + dir.y * d, z = eye.z + dir.z * d, b = map.buildings.find((r) => x >= r.rect.x && y >= r.rect.y && x < r.rect.x + r.rect.w && y < r.rect.y + r.rect.h && z < r.storeys * STOREY + 1.5);
      if (b) return { id: b.id, rect: b.rect };
      if (z > 0) continue;
      const a = this.world.areaAt({ x, y, level: 0 });
      return a && a.kind !== 'outskirts' && a.kind !== 'street' ? { id: a.id, rect: a } : null;
    }
    return null;
  }
}
