import { defaultSettings, randomAppearance } from '@deadwood/game-data';
import { GUN, Rng, SHERIFFS, SIM, VAULT, type Interactable, type InteractKind, type ShootoutMode } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { createMatch } from '../index.js';
import { standingSpot } from '../match/interact.js';
import type { ShootoutMatch } from './engine.js';

/** Windows, hay and benches in the middle of a shootout. */
function setup(mode: ShootoutMode = 'bang', teams = 0) {
  const settings = defaultSettings(mode);
  settings.shootout.teams = teams;
  const rng = new Rng('x');
  const players = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}`, appearance: randomAppearance(rng), team: teams || mode === 'rescue' ? i % 2 : null }));
  const m = createMatch({ id: 'm', townSeed: 'antics', secretSeed: 's', settings, players, now: 1000 }) as ShootoutMatch;
  let now = 1000;
  let n = 0;
  const run = (ms: number): void => { for (let t = 0; t < ms; t += SIM.TICK_MS) m.tick((now += SIM.TICK_MS)); };
  while (m.phase().phase === 'PREPARATION') run(SIM.TICK_MS);
  const s = m.state;
  const p = (i: number) => s.byId.get(`p${i}`)!;
  /** Takes the player to a thing. */
  const go = (i: number, item: Interactable): void => { p(i).pos = standingSpot(s.world, item); };
  const use = (i: number, item: Interactable) => m.command(`p${i}`, { type: 'interact', data: { nonce: `n${++n}`, targetId: item.id } });
  const things = (kind: InteractKind, level = 0): Interactable[] => s.map.interactables.filter((x) => x.kind === kind && x.level === level);
  const sees = (viewer: number, target: number) => m.snapshot(`p${viewer}`).actors.find((a) => a.id === `p${target}`);
  return { m, s, p, go, use, things, sees, run, now: () => now };
}
/** Leaves the others far away, so that nobody interferes. */
const alone = (g: ReturnType<typeof setup>): void => { for (const q of g.s.players) if (q.seat > 1) q.pos = { x: 1.5, y: 1.5, level: 0 }; };

describe('antics in a shootout', () => {
  it('jumps through windows, in and out', () => {
    const g = setup();
    let jumped = 0;
    for (const w of g.things('window')) {
      g.go(0, w);
      const before = g.s.world.buildingAt(g.p(0).pos);
      if (!g.use(0, w).ok) continue;
      g.run(VAULT.MS + 50);
      expect(g.s.world.buildingAt(g.p(0).pos), w.id).not.toBe(before);
      expect(g.s.world.isFree(g.p(0).pos, g.s.doorOpen)).toBe(true);
      jumped++;
      g.run(500);
    }
    expect(jumped).toBeGreaterThan(g.things('window').length * 0.8);
  });

  it('climbs over the sill instead of jumping from one side to the other', () => {
    const g = setup();
    alone(g);
    const w = g.things('window').find((x) => { g.go(0, x); return g.use(0, x).ok; })!;
    const { from, to, sill } = g.p(0).vault!;
    let last = { ...from }, close = Infinity;
    while (g.p(0).vault) {
      g.run(SIM.TICK_MS);
      const { pos } = g.p(0);
      // Everybody who can see it sees every part of the way.
      expect(Math.hypot(pos.x - last.x, pos.y - last.y), w.id).toBeLessThan(0.45);
      close = Math.min(close, Math.hypot(pos.x - sill.x, pos.y - sill.y));
      last = { ...pos };
      if (g.p(0).vault) {
        expect(g.m.snapshot('p0').you).toMatchObject({ anim: 'vault', frozen: true });
        expect(g.use(0, w).ok).toBe(false);
      }
    }
    expect(close).toBeLessThan(0.15);
    expect(last).toEqual(to);
    expect(g.m.snapshot('p0').you.frozen).toBe(false);
  });

  it('lands on the street when jumping from upstairs', () => {
    const g = setup();
    let jumped = 0;
    for (const w of g.things('window', 1)) {
      g.go(0, w);
      if (!g.use(0, w).ok) continue;
      g.run(VAULT.MS + 50);
      expect(g.p(0).pos.level).toBe(0);
      expect(g.s.world.isIndoors(g.p(0).pos)).toBe(false);
      jumped++;
      g.run(500);
    }
    expect(jumped).toBeGreaterThan(0);
  });

  it('hides from enemies but not from friends, and not for ever', () => {
    const g = setup('bang', 2);
    const hay = g.things('hide')[0]!;
    for (const i of [0, 1, 2]) g.go(i, hay);
    expect(g.sees(1, 0)).toBeDefined();
    expect(g.use(0, hay).ok).toBe(true);
    expect(g.m.snapshot('p0').you.rest?.kind).toBe('hide');
    expect(g.sees(1, 0)).toBeUndefined();
    expect(g.sees(2, 0)?.rest).toBe('hide');
    expect(g.use(1, hay).ok).toBe(false);
    g.run(GUN.HIDE_MS + 100);
    expect(g.sees(1, 0)).toBeDefined();
    expect(g.use(0, hay).ok).toBe(false);
    g.run(GUN.HIDE_AGAIN_MS);
    expect(g.use(0, hay).ok).toBe(true);
  });

  it('gives the hidden away as soon as they walk or aim', () => {
    const g = setup();
    alone(g);
    const [hay, other] = g.things('hide');
    for (const [thing, leave] of [
      [hay!, () => { g.m.input('p0', { seq: 1, dx: 0, dy: 1 }); g.m.input('p0', { seq: 2, dx: 1, dy: 0 }); }],
      [other!, () => g.m.aim('p0', { angle: 0, state: 'aim', at: g.now() })],
    ] as const) {
      g.m.input('p0', { seq: 0, dx: 0, dy: 0 });
      g.run(GUN.HIDE_AGAIN_MS + 100);
      g.go(0, thing);
      expect(g.use(0, thing).ok).toBe(true);
      leave();
      g.run(400);
      expect(g.p(0).rest).toBeNull();
    }
  });

  it('straw stops no bullet', () => {
    const g = setup();
    alone(g);
    const hay = g.things('hide').find((h) => {
      g.go(0, h);
      return g.use(0, h).ok || (g.run(GUN.HIDE_AGAIN_MS + 100), false);
    })!;
    g.p(0).shieldUntil = 0;
    g.p(1).pos = { ...standingSpot(g.s.world, hay) };
    g.run(500);
    g.p(0).shieldUntil = 0;
    const r = g.p(0).rest!;
    const angle = Math.atan2(r.y - g.p(1).pos.y, r.x - g.p(1).pos.x);
    g.m.aim('p1', { angle, state: 'aim', at: g.now() });
    g.run(GUN.AIM_MS + 100);
    g.m.aim('p1', { angle, state: 'fire', at: g.now() });
    expect(g.p(0).falls).toBe(1);
    expect(g.p(0).rest).toBeNull();
  });

  it('sits on the seat, one person each, and stands up to walk', () => {
    const g = setup();
    alone(g);
    const chair = g.things('sit').find((c) => ['chair', 'stool'].includes(g.s.map.props.find((q) => q.id === c.refId)?.kind ?? ''))!;
    g.go(0, chair);
    g.go(1, chair);
    expect(g.use(0, chair).ok).toBe(true);
    expect(g.m.snapshot('p0').you).toMatchObject({ anim: 'sit', rest: { kind: 'seat' } });
    expect(g.use(1, chair).ok).toBe(false);
    for (let k = 0; k < 4 && g.p(0).rest; k++) {
      g.m.input('p0', { seq: k + 1, dx: [1, 0, -1, 0][k]!, dy: [0, 1, 0, -1][k]! });
      g.run(200);
    }
    expect(g.p(0).rest).toBeNull();
  });

  it('keeps whoever leads a hostage on the ground', () => {
    const g = setup('rescue');
    const law = g.s.players.find((q) => q.team === SHERIFFS)!;
    const h = g.s.hostages[0]!;
    h.state = 'following';
    h.by = law;
    const i = law.seat;
    for (const kind of ['window', 'hide'] as const) {
      const thing = g.things(kind)[0]!;
      g.go(i, thing);
      expect(g.use(i, thing).ok).toBe(false);
    }
  });

  it('rings the bell for the whole town, but not all the time', () => {
    const g = setup();
    const bell = g.s.map.interactables.find((x) => x.kind === 'ring_bell')!;
    g.go(0, bell);
    g.m.drain();
    expect(g.use(0, bell).ok).toBe(true);
    expect(g.m.drain().filter((o) => o.event === 'game:cue')).toHaveLength(4);
    expect(g.use(0, bell).ok).toBe(false);
  });
});
