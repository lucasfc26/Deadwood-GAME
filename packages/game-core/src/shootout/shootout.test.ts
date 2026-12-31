import { defaultSettings, randomAppearance } from '@deadwood/game-data';
import { BANDITS, GUN, Rng, SHERIFFS, SIM, funnelAt, spreadAt, type MatchSettings, type ShootoutMode, type WorldPos } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { createBot, createMatch, createWorld, generateTown, validateSettings } from '../index.js';
import { ShootoutMatch } from './engine.js';
import { findHaven, placeHostages } from './setup.js';
import type { Shooter } from './state.js';

const START = 1_000_000;
function setup(mode: ShootoutMode, count: number, patch: Partial<MatchSettings['shootout']> = {}, seats: (number | null)[] = [], seed = 'a') {
  const settings = defaultSettings(mode);
  Object.assign(settings.shootout, patch);
  const rng = new Rng(seed);
  const players = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `P${i}`, appearance: randomAppearance(rng), team: seats[i] ?? null }));
  const m = createMatch({ id: 'm', townSeed: `town-${seed}`, secretSeed: `s-${seed}`, settings, players, now: START }) as ShootoutMatch;
  let now = START;
  const run = (ms: number): void => {
    for (let t = 0; t < ms && !m.finished; t += SIM.TICK_MS) m.tick((now += SIM.TICK_MS));
  };
  const begin = (): void => {
    while (m.phase().phase === 'PREPARATION') run(SIM.TICK_MS);
  };
  let n = 0;
  return { m, run, begin, p: (i: number): Shooter => m.state.byId.get(`p${i}`)!, now: () => now, nonce: () => `n${++n}` };
}
type Game = ReturnType<typeof setup>;

/** Two free spots in the open, `d` tiles apart, that see each other. */
function range(g: Game, d: number): [WorldPos, WorldPos] {
  const { world, map, doorOpen } = g.m.state;
  for (let r = 0; r < 30; r += 0.5) {
    for (let k = 0; k < 16; k++) {
      const a: WorldPos = { x: map.plaza.x + Math.cos(k / 2.55) * r, y: map.plaza.y + Math.sin(k / 2.55) * r, level: 0 };
      const b: WorldPos = { x: a.x + d, y: a.y, level: 0 };
      if (world.isFree(a, doorOpen) && world.isFree(b, doorOpen) && !world.isIndoors(a) && !world.isIndoors(b) && world.lineOfSight(a, b, doorOpen)) return [a, b];
    }
  }
  throw new Error('no open ground');
}
function face(g: Game, d: number): void {
  const [a, b] = range(g, d);
  for (const q of g.m.state.players) if (q.seat > 1) q.pos = { x: 1.5, y: 1.5, level: 0 };
  g.p(0).pos = a;
  g.p(1).pos = b;
  g.run(500);
  g.p(1).shieldUntil = 0;
}
const fire = (g: Game, i = 0, angle = 0): void => g.m.aim(`p${i}`, { angle, state: 'fire', at: g.now() });
const aimFor = (g: Game, ms: number, i = 0, angle = 0): void => {
  g.m.aim(`p${i}`, { angle, state: 'aim', at: g.now() });
  g.run(ms);
};
const shots = (g: Game): number => g.m.drainAudit().filter((a) => a.type === 'shot').length;

describe('the gun', () => {
  it('narrows while held, never to a certainty, and starts wide', () => {
    expect(funnelAt(0)).toBeCloseTo(GUN.WIDE);
    expect(funnelAt(GUN.AIM_MS / 2)).toBeLessThan(GUN.WIDE);
    expect(funnelAt(GUN.AIM_MS)).toBeCloseTo(GUN.NARROW);
    expect(funnelAt(60_000)).toBeCloseTo(GUN.NARROW);
    expect(GUN.NARROW).toBeGreaterThan(0);
    // The same funnel looks narrower on somebody far away, and never closes.
    expect(spreadAt(0, 12)).toBeLessThan(spreadAt(0, 4));
    expect(spreadAt(60_000, 1000)).toBeGreaterThanOrEqual(Math.atan(GUN.DRIFT));
  });

  it('needs one second between shots', () => {
    const g = setup('bang', 2);
    g.begin();
    g.m.drainAudit();
    fire(g);
    g.run(900);
    fire(g);
    expect(shots(g)).toBe(1);
    g.run(100);
    fire(g);
    expect(shots(g)).toBe(1);
  });

  it('empties its magazine and takes four seconds to reload', () => {
    const g = setup('bang', 2, { magazine: 2 });
    g.begin();
    g.p(0).angle = 0;
    fire(g, 0, 2);
    g.run(1000);
    fire(g, 0, 2);
    expect(g.p(0).ammo).toBe(0);
    g.m.drainAudit();
    g.run(3900);
    fire(g);
    expect(shots(g)).toBe(0);
    expect(g.p(0).ammo).toBe(0);
    g.run(100);
    expect(g.p(0).ammo).toBe(2);
    expect(g.m.command('p0', { type: 'reload', data: { nonce: g.nonce() } }).ok).toBe(false);
  });

  it('hits far more often when steadied than with a quick click', { timeout: 30_000 }, () => {
    const hits = (held: number): number => {
      let n = 0;
      for (let k = 0; k < 40; k++) {
        const g = setup('bang', 2, { lives: 20 }, [], `acc${k % 4}`);
        g.begin();
        g.m.state.rng.shots = new Rng(`shot${k}`);
        face(g, 6);
        if (held) aimFor(g, held);
        fire(g);
        n += g.p(1).falls;
      }
      return n;
    };
    const quick = hits(0);
    const steady = hits(1500);
    expect(quick).toBeLessThan(14);
    expect(steady).toBeGreaterThan(30);
  });

  it('is stopped by walls, and cannot be fired before the start', () => {
    const g = setup('bang', 2);
    fire(g);
    expect(shots(g)).toBe(0);
    g.begin();
    const { world, map, doorOpen } = g.m.state;
    const b = map.buildings[0]!.rect;
    const y = b.y + b.h / 2;
    g.p(0).pos = { x: b.x - 1.2, y, level: 0 };
    g.p(1).pos = { x: b.x + b.w + 1.2, y, level: 0 };
    expect(world.lineOfSight(g.p(0).pos, g.p(1).pos, doorOpen)).toBe(false);
    g.p(1).shieldUntil = 0;
    aimFor(g, 1500);
    fire(g);
    expect(g.p(1).falls).toBe(0);
  });

  it('spares friends and whoever has just come back', () => {
    const g = setup('bang', 4, { teams: 2 }, [0, 0, 1, 1]);
    g.begin();
    face(g, 2);
    aimFor(g, 1500);
    fire(g);
    expect(g.p(1).falls).toBe(0);
    const h = setup('bang', 2);
    h.begin();
    face(h, 2);
    h.p(1).shieldUntil = h.now() + 60_000;
    aimFor(h, 1500);
    fire(h);
    expect(h.p(1).falls).toBe(0);
  });
});

describe('Bang Bang', () => {
  it('takes one life per hit, brings people back, and ends with the last one standing', () => {
    const g = setup('bang', 2, { lives: 2 });
    g.begin();
    for (let k = 0; k < 2; k++) {
      face(g, 1.5);
      aimFor(g, 1500);
      fire(g);
      expect(g.p(1).lives).toBe(1 - k);
      g.run(GUN.RESPAWN_MS + 50);
      if (k === 0) {
        expect(g.p(1).downUntil).toBe(0);
        expect(g.p(1).shieldUntil).toBeGreaterThan(g.now());
      }
    }
    const r = g.m.result()!;
    expect(r.winners.players).toEqual(['p0']);
    expect(r.winners.reason.key).toBe('victory.last_standing');
    expect(r.shootout).toMatchObject({ mode: 'bang', teams: 0, winner: g.p(0).team });
  });

  it('is decided by lives when time runs out, and may be a draw', () => {
    const even = setup('bang', 2, { minutes: 2 });
    even.run(140_000);
    expect(even.m.result()!.winners.reason.key).toBe('victory.duel_draw');
    const g = setup('bang', 2, { minutes: 2 });
    g.begin();
    g.p(1).lives = 1;
    g.run(130_000);
    expect(g.m.result()!.winners.players).toEqual(['p0']);
  });

  it('honours chosen sides and balances everybody else', () => {
    for (const teams of [2, 3, 4]) {
      const g = setup('bang', 12, { teams }, [1, 1]);
      expect(g.p(0).team).toBe(1);
      expect(g.p(1).team).toBe(1);
      const sizes = Array.from({ length: teams }, (_, i) => g.m.state.players.filter((p) => p.team === i).length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    }
    const uneven = setup('rescue', 5, {}, [0, 0, 0, 0, 1]);
    expect(uneven.m.state.players.map((p) => p.team)).toEqual([0, 0, 0, 0, 1]);
    const empty = setup('rescue', 4, {}, [0, 0, 0, 0]);
    expect(empty.m.state.players.filter((p) => p.team === 1)).toHaveLength(1);
    expect(validateSettings({ ...defaultSettings('bang'), shootout: { ...defaultSettings('bang').shootout, teams: 4 } }, 3)[0]?.key).toBe('error.too_many_teams');
  });

  it('never tells where an unseen enemy is', () => {
    const g = setup('bang', 6);
    g.begin();
    const { world, doorOpen } = g.m.state;
    for (let k = 0; k < 40; k++) {
      g.run(250);
      const me = g.p(0);
      const s = g.m.snapshot('p0')!;
      expect(s.mates).toEqual([]);
      for (const a of s.actors) expect(world.lineOfSight(me.pos, { x: a.x, y: a.y, level: a.level }, doorOpen) || Math.hypot(a.x - me.pos.x, a.y - me.pos.y) < 1).toBe(true);
    }
  });

  it('gives the match to those who stay when somebody leaves', () => {
    const g = setup('bang', 2);
    g.begin();
    g.m.setConnected('p1', false);
    g.run(g.m.state.settings.rules.reconnectSeconds * 1000 + 200);
    expect(g.m.result()!.winners.players).toEqual(['p0']);
    expect(g.m.result()!.players.find((p) => p.id === 'p1')!.rewards.dollars).toBe(0);
  });
});

describe('Rescue', () => {
  const teams = [SHERIFFS, BANDITS, SHERIFFS, BANDITS];
  const free = (g: Game, i: number, h = 0) => g.m.command(`p${i}`, { type: 'interact', data: { nonce: g.nonce(), targetId: g.m.state.hostages[h]!.id } });
  const beside = (g: Game, i: number, h = 0): void => {
    const host = g.m.state.hostages[h]!;
    g.p(i).pos = { ...host.pos };
  };

  it('holds the hostages in two different houses of every town', () => {
    for (let k = 0; k < 25; k++) {
      const world = createWorld(generateTown(`rescue-${k}`));
      const haven = findHaven(world)!;
      const held = placeHostages(world, haven.building, new Rng(`h${k}`));
      expect(held).toHaveLength(2);
      expect(held[0]!.building.id).not.toBe(held[1]!.building.id);
      for (const h of held) expect(h.building.id).not.toBe(haven.building.id);
    }
  });

  it('is won by bringing one hostage to the sheriff', () => {
    const g = setup('rescue', 4, {}, teams);
    g.begin();
    beside(g, 0);
    expect(free(g, 0).ok).toBe(true);
    g.run(GUN.FREE_HOSTAGE_MS - 200);
    expect(g.m.state.hostages[0]!.state).toBe('held');
    g.run(400);
    expect(g.m.state.hostages[0]!.state).toBe('following');
    const center = g.m.state.map.trial.center;
    g.p(0).pos = { x: center.x, y: center.y, level: 0 };
    g.run(100);
    expect(g.m.finished).toBe(false); // the hostage is still on the way
    g.m.state.hostages[0]!.pos = { x: center.x, y: center.y, level: 0 };
    g.run(100);
    const r = g.m.result()!;
    expect(r.winners).toMatchObject({ factions: ['TOWN'], players: ['p0', 'p2'], reason: { key: 'victory.rescued' } });
    expect(r.players.find((p) => p.id === 'p0')!.rewards.breakdown.some((b) => b.text.key === 'reward.rescue')).toBe(true);
  });

  it('interrupts the untying when the sheriff moves, and leaves the hostage behind when they fall', () => {
    const g = setup('rescue', 4, {}, teams);
    g.begin();
    beside(g, 0);
    free(g, 0);
    g.run(1000);
    g.m.input('p0', { seq: 1, dx: 1, dy: 0 });
    g.run(100);
    g.m.input('p0', { seq: 2, dx: 0, dy: 0 });
    g.run(GUN.FREE_HOSTAGE_MS);
    expect(g.m.state.hostages[0]!.state).toBe('held');
    beside(g, 0);
    free(g, 0);
    g.run(GUN.FREE_HOSTAGE_MS + 100);
    expect(g.m.state.hostages[0]!.state).toBe('following');
    face(g, 1.5);
    aimFor(g, 1500, 1, Math.PI);
    fire(g, 1, Math.PI);
    g.run(100);
    expect(g.p(0).falls).toBe(1);
    expect(g.m.state.hostages[0]!.state).toBe('loose');
    beside(g, 1);
    expect(free(g, 1).ok).toBe(true);
    expect(g.m.state.hostages[0]!.state).toBe('held');
  });

  it('keeps bandits from untying anybody, and is theirs when time runs out', () => {
    const g = setup('rescue', 4, { minutes: 2 }, teams);
    g.begin();
    beside(g, 1);
    expect(free(g, 1)).toMatchObject({ ok: false, error: { key: 'error.only_sheriffs' } });
    g.run(130_000);
    expect(g.m.result()!.winners).toMatchObject({ factions: ['GANG'], reason: { key: 'victory.bandits_time' } });
  });
});

describe('bots', () => {
  const play = (mode: ShootoutMode, count: number, teams: number, seed: string): ShootoutMatch => {
    const g = setup(mode, count, mode === 'bang' ? { teams, lives: 2 } : { lives: 2 }, [], seed);
    const rng = new Rng(seed);
    const bots = g.m.state.players.map((p) => createBot(p.id, g.m.startPayload(p.id), g.m, rng.fork(p.id)));
    for (let step = 0; step < 20 * 60 * 9 && !g.m.finished; step++) {
      g.run(SIM.TICK_MS);
      for (const o of g.m.drain()) for (const b of bots) if (o.to.includes(b.id)) b.receive(o);
      bots.forEach((b, i) => {
        if ((step + i) % 5) return b.steer(g.m.whereIs(b.id)!);
        const s = g.m.snapshot(b.id);
        if (s) b.think(s);
      });
    }
    return g.m;
  };
  it.each([['bang', 5, 0], ['bang', 6, 3], ['rescue', 6, 2]] as const)('finish %s with %i players and %i teams by shooting', (mode, count, teams) => {
    const m = play(mode, count, teams, `bots-${mode}`);
    expect(m.finished).toBe(true);
    expect(m.state.players.reduce((n, p) => n + p.kills, 0)).toBeGreaterThan(0);
  }, 30_000);
});
