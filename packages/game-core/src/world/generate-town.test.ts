import { TOWN_INTERACT_KINDS, type Edge, type Rect, type TownMap } from '@deadwood/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { compileWorld } from './create-world.js';
import { generateTown, generateWithReport } from './generate-town.js';
import { LORE_STORY_TEMPLATES } from './lore.js';
import { validateTown } from './validate.js';

const SEEDS = Array.from({ length: 50 }, (_, i) => `town-${i}`);
/** Generated once and shared by every test below. */
const reports = new Map<string, ReturnType<typeof generateWithReport>>();
const town = (seed: string): TownMap => reports.get(seed)!.map;
const edgeKey = (e: Edge) => `${e.level}${e.side}${e.x},${e.y}`;
const touches = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('generateTown', { timeout: 30_000 }, () => {
  beforeAll(() => {
    for (const seed of SEEDS) reports.set(seed, generateWithReport(seed));
  }, 60_000);

  it('is deterministic', () => {
    for (const seed of ['alpha', '', 'ção 🤠', '42']) expect(generateTown(seed)).toEqual(generateTown(seed));
  });

  it('gives every seed its own town', () => {
    const shapes = new Set(SEEDS.map((s) => JSON.stringify(town(s).buildings.map((b) => [b.rect, b.front]))));
    expect(shapes.size).toBe(SEEDS.length);
    const saloons = new Set(SEEDS.map((s) => JSON.stringify(town(s).buildings.find((b) => b.kind === 'saloon')?.rooms.map((r) => [r.kind, r.w, r.h]))));
    expect(saloons.size).toBeGreaterThan(SEEDS.length * 0.8);
  });

  it('only produces valid, fully reachable towns', () => {
    let rerolls = 0;
    for (const seed of SEEDS) {
      rerolls += reports.get(seed)!.rejected.length;
      expect(validateTown(town(seed)), seed).toEqual([]);
    }
    // The layout rules should be right by construction; re-rolling is the safety net, not the method.
    expect(rerolls).toBeLessThan(SEEDS.length * 0.1);
  });

  it('keeps the promised size and orientation', () => {
    for (const seed of SEEDS) {
      const map = town(seed);
      for (const side of [map.width, map.height]) {
        expect(side).toBeGreaterThanOrEqual(70);
        expect(side).toBeLessThanOrEqual(88);
      }
      for (const b of map.buildings) expect(['S', 'E']).toContain(b.front);
      expect(map.terrain).toHaveLength(map.width * map.height);
    }
  });

  it('gives each establishment the rooms and objects of the roadmap', () => {
    const rooms: Record<string, string[]> = {
      saloon: ['bar', 'back_hall', 'bathroom', 'storage', 'private_room'], sheriff_office: ['sheriff_room', 'cells', 'archive', 'interrogation'],
      bank: ['teller_area', 'customer_area', 'vault', 'office', 'documents'], hotel: ['reception', 'corridor', 'guest_room', 'balcony'],
      clinic: ['clinic_reception', 'treatment', 'pharmacy', 'ward'], church: ['nave', 'sacristy', 'bell_tower'], station: ['waiting_room', 'ticket_office'],
    };
    const props: Record<string, string[]> = {
      saloon: ['bar_counter', 'table_poker', 'chair', 'stairs', 'toilet'], sheriff_office: ['desk', 'cell_bunk', 'wanted_board', 'filing_cabinet'],
      bank: ['bank_counter', 'vault_safe', 'desk'], hotel: ['reception_desk', 'bed', 'stairs'], clinic: ['gurney', 'medicine_cabinet', 'reception_desk'],
      church: ['altar', 'pew'], blacksmith: ['forge', 'anvil'],
    };
    for (const seed of SEEDS) {
      const map = town(seed);
      for (const b of map.buildings) {
        const kinds = new Set(b.rooms.map((r) => r.kind));
        for (const kind of rooms[b.kind] ?? []) expect(kinds, `${seed} ${b.id}`).toContain(kind);
        const inside = new Set<string>(map.props.filter((p) => p.buildingId === b.id).map((p) => p.kind));
        for (const kind of props[b.kind] ?? []) expect(inside, `${seed} ${b.id}`).toContain(kind);
        const doors = map.doors.filter((d) => d.buildingId === b.id);
        expect(doors.filter((d) => d.kind === 'main')).toHaveLength(1);
        expect(doors.filter((d) => d.kind === 'back').length, `${seed} ${b.id} needs a second way out`).toBeGreaterThanOrEqual(1);
        expect(b.storeys).toBe(b.kind === 'saloon' || b.kind === 'hotel' ? 2 : 1);
      }
      expect(map.stairs).toHaveLength(2);
      const verbs = new Set(map.interactables.map((i) => i.kind));
      for (const kind of TOWN_INTERACT_KINDS) expect(verbs, seed).toContain(kind);
    }
  });

  it('never overlaps buildings, and tiles each one exactly with its rooms', () => {
    for (const seed of SEEDS) {
      const map = town(seed);
      map.buildings.forEach((a, i) => {
        for (const b of map.buildings.slice(i + 1)) expect(touches(a.rect, b.rect), `${seed}: ${a.id} and ${b.id}`).toBe(false);
        for (let level = 0; level < a.storeys; level++) {
          const area = a.rooms.filter((r) => r.level === level).reduce((s, r) => s + r.w * r.h, 0);
          expect(area).toBe(a.rect.w * a.rect.h);
        }
      });
    }
  });

  it('puts at most one of wall, door or window on an edge, and unique ids everywhere', () => {
    for (const seed of SEEDS) {
      const map = town(seed);
      const edges = [...map.walls, ...map.doors, ...map.windows].map(edgeKey);
      expect(new Set(edges).size).toBe(edges.length);
      for (const list of [map.props, map.doors, map.windows, map.interactables, map.lights, map.areas, map.buildings]) {
        expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
      }
      const known = new Set([...map.props, ...map.doors, ...map.windows, ...map.stairs].map((x) => x.id));
      for (const it of map.interactables) if (it.refId !== null) expect(known, `${seed} ${it.id}`).toContain(it.refId);
    }
  });

  it('leaves both sides of every door clear, and props out of walls and each other', () => {
    for (const seed of SEEDS) {
      const map = town(seed);
      // Millions of pairs: collect the offenders and assert once per town.
      const offenders: string[] = [];
      const solids = map.props.flatMap((p) => (p.solid ? [{ id: `${p.kind} ${p.id}`, level: p.level, x: p.x - p.solid.hx, y: p.y - p.solid.hy, w: p.solid.hx * 2, h: p.solid.hy * 2 }] : []));
      for (const d of map.doors) {
        // A corridor one tile wide straight through the door, half a tile deep on each side.
        const zone = d.side === 'N' ? { x: d.x + 0.05, y: d.y - 0.6, w: 0.9, h: 1.2 } : { x: d.x - 0.6, y: d.y + 0.05, w: 1.2, h: 0.9 };
        for (const p of solids) if (p.level === d.level && touches(p, zone)) offenders.push(`${p.id} blocks ${d.id}`);
      }
      for (const w of map.walls) {
        const line = w.side === 'N' ? { x: w.x + 0.01, y: w.y, w: 0.98, h: 0 } : { x: w.x, y: w.y + 0.01, w: 0, h: 0.98 };
        for (const p of solids) if (p.level === w.level && touches(p, line)) offenders.push(`${p.id} pokes through a wall`);
      }
      solids.forEach((a, k) => {
        const inner = { x: a.x + 0.03, y: a.y + 0.03, w: a.w - 0.06, h: a.h - 0.06 };
        for (let m = k + 1; m < solids.length; m++) if (solids[m]!.level === a.level && touches(inner, solids[m]!)) offenders.push(`${a.id} overlaps ${solids[m]!.id}`);
      });
      expect(offenders, seed).toEqual([]);
    }
  });

  it('spreads the street lamps instead of doubling them at corners', () => {
    let close = 0;
    let total = 0;
    for (const seed of SEEDS) {
      const lamps = town(seed).props.filter((p) => p.kind === 'lamp_post');
      total += lamps.length;
      lamps.forEach((a, k) => lamps.slice(k + 1).forEach((b) => { if (Math.hypot(a.x - b.x, a.y - b.y) < 2.5) close++; }));
    }
    expect(total / SEEDS.length).toBeGreaterThan(12);
    expect(close).toBe(0);
  });

  it('seats the whole town in the hall of the sheriff, in sight of the cells', () => {
    for (const seed of SEEDS) {
      const map = town(seed);
      const office = map.buildings.find((b) => b.kind === 'sheriff_office')!;
      const inside = (p: { x: number; y: number }, kind: string) => office.rooms.some((r) => r.kind === kind && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h);
      const { seats, stand, cells } = map.trial;
      const standing = [...seats, stand];
      for (const p of standing) expect(inside(p, 'sheriff_room'), seed).toBe(true);
      standing.forEach((a, k) => standing.slice(k + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y), seed).toBeGreaterThan(0.9)));
      expect(cells.length, seed).toBeGreaterThanOrEqual(6);
      for (const p of cells) expect(inside(p, 'cells'), seed).toBe(true);
      // Prisoners stay where they are put: no other way out than the barred door.
      for (const it of map.interactables) if (it.kind !== 'door' && it.level === 0) expect(inside(it, 'cells'), `${seed} ${it.kind}`).toBe(false);
    }
  });

  it('leaves three walkable tiles in front of every facade', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const map = town(seed);
      const world = compileWorld(map);
      for (const d of map.doors) {
        if (d.kind !== 'main') continue;
        for (let k = 0; k < 3; k++) {
          const p = d.side === 'N' ? { x: d.x + 0.5, y: d.y + 0.5 + k } : { x: d.x + 0.5 + k, y: d.y + 0.5 };
          expect(world.isFree({ ...p, level: 0 }, () => false), `${seed} ${d.id} +${k}`).toBe(true);
        }
      }
    }
  });

  it('names every place and tells a story that exists', () => {
    for (const seed of SEEDS) {
      const map = town(seed);
      const template = LORE_STORY_TEMPLATES[map.lore.story.key];
      expect(template).toBeDefined();
      for (const [, param] of template!.matchAll(/\{(\w+)\}/g)) expect(map.lore.story.params).toHaveProperty(param!);
      expect(new Set(map.buildings.map((b) => b.name)).size).toBe(map.buildings.length);
      if (Number(seed.slice(5)) % 5 !== 0) continue;
      const world = compileWorld(map);
      for (let y = 0.5; y < map.height; y += 3) for (let x = 0.5; x < map.width; x += 3) expect(world.areaAt({ x, y, level: 0 }), `${seed} ${x},${y}`).not.toBeNull();
      expect(world.areaAt({ ...map.plaza, level: 0 })?.kind).toBe('plaza');
      expect(world.areaAt({ ...map.trial.center, level: 0 })?.kind).toBe('sheriff_office');
    }
    expect(Object.keys(LORE_STORY_TEMPLATES)).toHaveLength(12);
  });
});
