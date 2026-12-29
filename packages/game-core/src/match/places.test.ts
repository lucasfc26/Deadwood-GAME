import { SIM } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { createWorld, generateTown } from '../world/index.js';
import { finishJob, matchWith, place, touch } from './testing/fixture.js';
import type { Player } from './state.js';
import { standingSpot } from './interact.js';

const SIX = ['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor'] as const;
const world = createWorld(generateTown('deadwood'));
const propOf = (refId: string | null) => world.map.props.find((p) => p.id === refId);

function day() {
  const t = matchWith([...SIX], { world, settings: (s) => void (s.durations.day = 600) });
  t.until('DAY');
  return t;
}
type Match = ReturnType<typeof day>;
const seatsOf = (kind: string) => world.map.interactables.filter((i) => i.kind === 'sit' && propOf(i.refId)?.kind === kind);
function goTo(p: Player, itemId: string): void {
  const spot = standingSpot(world, world.map.interactables.find((i) => i.id === itemId)!);
  place(p, spot.x, spot.y, spot.level);
}
const you = (t: Match, p: Player) => t.engine.snapshot(p.id)!.you;

describe('seats', () => {
  it('put the body on the bench, seen so by everybody, while the feet stay on free ground', () => {
    const t = day();
    const [a, b] = t.p as [Player, Player];
    const bench = seatsOf('bench')[0]!;
    const prop = propOf(bench.refId)!;
    goTo(a, bench.id);
    goTo(b, bench.id);
    const feet = { ...a.pos };
    expect(touch(t, a, bench.id).ok).toBe(true);
    t.run(100);
    const mine = you(t, a);
    expect(mine.anim).toBe('sit');
    expect(mine.x).toBeCloseTo(feet.x, 1);
    expect(mine.y).toBeCloseTo(feet.y, 1);
    expect(Math.hypot(mine.rest!.x - prop.x, mine.rest!.y - prop.y)).toBeLessThan(0.4);
    const seen = t.engine.snapshot(b.id)!.actors.find((x) => x.id === a.id)!;
    expect(seen).toMatchObject({ rest: 'seat', x: mine.rest!.x, y: mine.rest!.y, facing: mine.rest!.facing });
  });

  it('hold one person per place and refuse the rest', () => {
    const t = day();
    const bench = seatsOf('bench')[0]!;
    const [a, b, c] = t.p as [Player, Player, Player];
    for (const p of [a, b, c]) goTo(p, bench.id);
    expect(touch(t, a, bench.id).ok).toBe(true);
    expect(touch(t, b, bench.id).ok).toBe(true);
    expect(Math.hypot(a.rest!.x - b.rest!.x, a.rest!.y - b.rest!.y)).toBeGreaterThan(0.5);
    expect(touch(t, c, bench.id)).toEqual({ ok: false, error: { key: 'error.seat_taken' } });
    expect(c.sitting).toBe(false);
  });

  it('are left by walking', () => {
    const t = day();
    const p = t.p[0]!;
    const chair = seatsOf('chair')[0]!;
    goTo(p, chair.id);
    touch(t, p, chair.id);
    t.run(100);
    expect(you(t, p).rest?.kind).toBe('seat');
    for (const [k, [dx, dy]] of ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).entries()) {
      t.engine.input(p.id, { seq: k + 1, dx, dy });
      t.run(SIM.TICK_MS * 4);
    }
    expect(you(t, p).rest).toBeUndefined();
  });
});

describe('hideouts', () => {
  it('take the body in, and only who comes very close notices', () => {
    const t = day();
    const [a, b] = t.p as [Player, Player];
    const hay = world.map.interactables.find((i) => i.kind === 'hide' && propOf(i.refId)?.kind === 'hay')!;
    const prop = propOf(hay.refId)!;
    goTo(a, hay.id);
    goTo(b, hay.id);
    expect(touch(t, a, hay.id).ok).toBe(true);
    expect(you(t, a).rest).toBeUndefined();
    t.run(hay.durationMs + 100);
    expect(you(t, a).rest).toMatchObject({ kind: 'hide', x: prop.x, y: prop.y });
    expect(t.engine.snapshot(b.id)!.actors.find((x) => x.id === a.id)).toMatchObject({ rest: 'hide', x: prop.x, y: prop.y });
    place(b, prop.x + 3, prop.y);
    t.run(100);
    expect(t.engine.snapshot(b.id)!.actors.some((x) => x.id === a.id)).toBe(false);
    // Using it again is the way out.
    expect(touch(t, a, hay.id).ok).toBe(true);
    expect(you(t, a).rest).toBeUndefined();
  });
});

describe('errands', () => {
  it('say where the next step is, and only until it is done', () => {
    const t = day();
    const p = t.p[0]!;
    const errand = () => t.engine.startPayload(p.id).self.objectives.find((o) => o.kind === 'errand')!;
    const total = errand().goal;
    for (let k = 0; k < total; k++) {
      const { at, progress } = errand();
      expect(progress).toBe(k);
      const item = world.map.interactables.find((i) => i.id === at!.itemId)!;
      expect(at).toEqual({ itemId: item.id, x: item.x, y: item.y, level: item.level, buildingId: item.buildingId });
      goTo(p, item.id);
      p.dollars = 20;
      p.errands = p.errands.slice(0, 1);
      expect(touch(t, p, item.id).ok).toBe(true);
      expect(t.engine.startPayload(p.id).self.task).toMatchObject({ itemId: item.id });
      expect(finishJob(t, p, item.id).ok).toBe(true);
    }
    expect(errand()).toMatchObject({ done: true });
    expect(errand().at).toBeUndefined();
    expect(t.engine.startPayload(p.id).self.objectives.find((o) => o.kind === 'role')!.at).toBeUndefined();
  });
});
