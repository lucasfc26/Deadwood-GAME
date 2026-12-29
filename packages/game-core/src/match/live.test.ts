import type { NewsReport } from '@deadwood/protocol';
import type { SabotageId } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import type { Outbound } from '../contracts.js';
import { kill } from './bodies.js';
import { heldBy } from './evidence.js';
import type { Player } from './state.js';
import { finishJob, matchWith, meet, midnight, nonce, place, rested, scatter, touch, use, type TestMatch } from './testing/fixture.js';

/** What makes the town restless: reports, the bell, missions, crises and traps. */

const refused = (key: string) => ({ ok: false, error: expect.objectContaining({ key }) });
const ok = { ok: true };
const SIX = ['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor'] as const;
const report = (t: TestMatch, p: Player, bodyId: string) => t.engine.command(p.id, { type: 'report', data: { nonce: nonce(), bodyId } });
const wreck = (t: TestMatch, p: Player, kind: SabotageId) => t.engine.command(p.id, { type: 'sabotage', data: { nonce: nonce(), kind } });
const news = (out: Outbound[]): NewsReport => out.find((o) => o.event === 'game:news')!.payload as NewsReport;

function town(): TestMatch {
  const t = matchWith([...SIX], { settings: (s) => void Object.assign(s.durations, { day: 200, night: 200 }) });
  t.until('DAY');
  scatter(t.m);
  t.m.sabotageReadyAt = 0;
  t.p.forEach((p) => (p.trapReadyAt = 0));
  t.m.bellReadyAt = 0;
  rested(t);
  t.engine.drain();
  return t;
}
const items = (t: TestMatch) => t.engine.phase().crisis!.sites.map((s) => s.item);

describe('meetings', () => {
  it('a body seen from close by brings everybody to the court, with the hour on the front page', () => {
    const t = town();
    const [sheriff, doctor, hunter, bandit] = t.p as [Player, Player, Player, Player];
    place(bandit, 20, 14);
    place(sheriff, 21, 14);
    expect(use(t, bandit, 'murder', { playerId: sheriff.id })).toMatchObject(ok);
    t.run(1500);
    const body = t.m.bodies[0]!;
    expect(report(t, doctor, body.id)).toEqual(refused('error.body_not_seen'));
    expect(report(t, sheriff, body.id)).toEqual(refused('error.dead'));
    place(hunter, 21, 15);
    t.run(300);
    t.engine.drain();
    expect(report(t, hunter, body.id)).toMatchObject(ok);
    expect(t.m.phase).toBe('DISCUSSION');
    expect(t.engine.startPayload(doctor.id)).toMatchObject({ trial: { stage: 'gathering', call: { kind: 'body', by: hunter.id } } });
    expect(t.engine.startPayload(doctor.id).players[0]!.alive).toBe(false);
    const paper = news(t.engine.drain());
    expect(paper).toMatchObject({ cause: 'body', outlaws: [], deaths: [{ playerId: sheriff.id, placeName: 'Praça' }] });
    const [death] = paper.deaths;
    expect(death!.from < body.clock && body.clock < death!.to).toBe(true);
    expect(JSON.stringify(paper)).not.toContain(bandit.id);
    expect(report(t, hunter, body.id)).toEqual(refused('error.not_now'));
  });

  it('the bell can be rung once each, not at once, not during a disaster', () => {
    const t = town();
    const [sheriff, doctor, , bandit] = t.p as [Player, Player, Player, Player];
    const bell = t.m.interactables.get('i_ring_bell_church')!;
    t.m.bellReadyAt = t.m.now + 5000;
    place(sheriff, bell.x, bell.y + 0.5);
    expect(touch(t, sheriff, bell.id)).toEqual(refused('error.bell_rests'));
    t.run(5000);
    wreck(t, bandit, 'leak');
    expect(touch(t, sheriff, bell.id)).toEqual(refused('error.bell_crisis'));
    t.m.crisis = null;
    expect(touch(t, sheriff, bell.id)).toMatchObject(ok);
    t.run(1200);
    expect(t.m.trial!.call).toEqual({ kind: 'bell', by: sheriff.id });
    t.until('DAY');
    expect(t.engine.startPayload(sheriff.id).self.bells).toBe(0);
    t.m.bellReadyAt = 0;
    place(sheriff, bell.x, bell.y + 0.5);
    expect(touch(t, sheriff, bell.id)).toEqual(refused('error.no_bells'));
    place(doctor, bell.x, bell.y + 0.6);
    expect(touch(t, doctor, bell.id)).toMatchObject(ok);
  });

  it('stops every clock, and afterwards the day goes on from the same minute', () => {
    const t = town();
    const [sheriff, doctor, , bandit] = t.p as [Player, Player, Player, Player];
    t.run(50000);
    const left = t.m.phaseEndsAt - t.m.now;
    sheriff.poison = { by: bandit.id, diesAt: t.m.now + 9000 };
    bandit.abilities[0]!.readyAt = t.m.now + 30000;
    const clock = () => t.engine.phase().clock;
    expect(clock()).toEqual({ from: 360, to: 1080 });
    meet(t, false);
    const noon = clock();
    expect(noon.from).toBe(noon.to);
    expect(noon.from).toBeCloseTo(360 + 720 * 0.25, -1);
    t.run(3000);
    expect(clock()).toEqual(noon);
    t.until('DAY');
    expect(Math.abs(t.m.phaseEndsAt - t.m.now - left)).toBeLessThan(300);
    expect(t.m.round).toBe(1);
    expect(sheriff.alive).toBe(true);
    expect(Math.abs(bandit.abilities[0]!.readyAt - t.m.now - 30000)).toBeLessThan(300);
    // Nobody strikes on the steps of the court.
    expect(doctor.frozen).toBe(false);
    t.run(9500);
    expect(sheriff.alive).toBe(false);
  });
});

describe('missions', () => {
  const work = (t: TestMatch, p: Player): void => {
    for (const e of p.errands) {
      e.progress = e.steps.length;
      e.done = true;
    }
    void t;
  };

  it('only the town counts, ghosts included, and the paper names the gang when all is done', () => {
    const t = town();
    const [sheriff, doctor, hunter, bandit, forger, survivor] = t.p as [Player, Player, Player, Player, Player, Player];
    expect(t.engine.phase().missions).toEqual({ done: 0, total: 24 });
    [bandit, forger, survivor, sheriff, doctor].forEach((p) => work(t, p));
    kill(t.m, hunter, 'knife', null);
    t.run(500);
    expect(t.m.phase).toBe('DAY');
    hunter.errands = hunter.errands.filter((e) => e.steps.length === 1).slice(0, 1);
    const [last] = hunter.errands;
    const { item } = last!.steps[0]!;
    // Through walls, but only for one's own unfinished business.
    place(hunter, item.x, item.y + 0.4);
    expect(touch(t, hunter, item.id)).toMatchObject(ok);
    t.engine.drain();
    expect(finishJob(t, hunter, item.id)).toMatchObject(ok);
    t.run(200);
    expect(t.m.trial!.call.kind).toBe('exposed');
    const paper = news(t.engine.drain());
    expect(paper.outlaws).toEqual([bandit.id, forger.id]);
    expect(t.engine.startPayload(doctor.id).players.map((p) => p.role)).toEqual([null, null, expect.anything(), 'bandit', 'forger', null]);
    t.until('VOTING');
    expect(t.m.trial!.candidates).toEqual([bandit.id, forger.id]);
    t.until('DAY');
    expect(t.engine.startPayload(doctor.id).self.bells).toBeNull();
    // Once is enough.
    t.run(1000);
    expect(t.m.phase).toBe('DAY');
  });

  it('a job can be given up, and nobody finishes somebody else\'s', () => {
    const t = town();
    const [a, b] = t.p as [Player, Player];
    a.errands = a.errands.slice(0, 1);
    b.errands = [];
    const { item } = a.errands[0]!.steps[0]!;
    place(a, item.x, item.y + 0.4);
    place(b, item.x + 0.2, item.y + 0.4);
    touch(t, a, item.id);
    expect(t.engine.startPayload(a.id).self.task).toMatchObject({ itemId: item.id });
    expect(finishJob(t, b, item.id)).toEqual(refused('error.not_now'));
    expect(t.engine.command(a.id, { type: 'interact', data: { nonce: nonce(), targetId: item.id, option: 'stop' } })).toMatchObject(ok);
    expect(t.engine.startPayload(a.id).self.task).toBeNull();
    expect(a.errands[0]!.progress).toBe(0);
  });
});

describe('sabotage', () => {
  it('is for the gang, one crisis at a time, with a pause in between', () => {
    const t = town();
    const [sheriff, , , bandit, forger] = t.p as [Player, Player, Player, Player, Player];
    expect(wreck(t, sheriff, 'storm')).toEqual(refused('error.no_ability'));
    expect(t.engine.startPayload(sheriff.id).self.sabotage).toBeUndefined();
    expect(wreck(t, bandit, 'lights')).toEqual(refused('error.only_night'));
    place(bandit, 28, 20);
    expect(wreck(t, bandit, 'fire')).toEqual(refused('error.nothing_to_burn'));
    expect(wreck(t, bandit, 'leak')).toMatchObject(ok);
    expect(wreck(t, forger, 'storm')).toEqual(refused('error.crisis_already'));
    meet(t);
    expect(t.engine.phase().crisis).toBeNull();
    t.until('DAY');
    expect(wreck(t, forger, 'storm')).toEqual(refused('error.cooldown'));
    // Nothing public says who did it.
    expect(JSON.stringify(t.engine.phase())).not.toContain(bandit.id);
  });

  it('fire: starts after the arsonist has left, spreads, and bucket after bucket puts it out', () => {
    const t = town();
    const [sheriff, , , bandit] = t.p as [Player, Player, Player, Player];
    place(bandit, 27.5, 10);
    expect(wreck(t, bandit, 'fire')).toMatchObject(ok);
    expect(t.engine.phase().crisis).toBeNull();
    t.run(5200);
    expect(t.engine.phase().crisis).toMatchObject({ kind: 'fire', buildings: ['b_bank'], sites: [{ done: 0, need: 4 }] });
    const [door] = items(t);
    place(sheriff, door!.x, door!.y);
    t.run(300);
    expect(heldBy(t.m, sheriff).some((e) => e.template === 'scene_fuel' && e.params['clock'])).toBe(true);
    expect(touch(t, sheriff, door!.id)).toEqual(refused('error.no_bucket'));
    t.run(36000);
    expect(t.engine.phase().crisis!.buildings).toHaveLength(2);
    for (let i = 0; i < 12 && t.m.crisis; i++) {
      const site = t.engine.phase().crisis!.sites.find((s) => s.done < s.need)!.item;
      place(sheriff, 24, 23);
      expect(touch(t, sheriff, 'i_well')).toMatchObject(ok);
      t.run(600);
      expect(sheriff.carrying?.item).toBe('bucket');
      place(sheriff, site.x, site.y);
      expect(touch(t, sheriff, site.id)).toMatchObject(ok);
      t.run(700);
    }
    expect(t.m.crisis).toBeNull();
    expect(t.m.news.crises).toMatchObject([{ kind: 'fire', helpers: [sheriff.name] }]);
    t.run(80000);
    expect(t.m.finished).toBe(false);
  });

  it('a fire that nobody puts out is the end of the town, and nobody can say that they survived it', () => {
    const t = town();
    const bandit = t.p[3]!;
    place(bandit, 27.5, 10);
    wreck(t, bandit, 'fire');
    t.run(5200 + 75000 + 4500);
    expect(t.engine.result()!.winners).toMatchObject({ factions: ['GANG'], reason: { key: 'victory.fire' } });
    expect(t.engine.result()!.players[5]!.won).toBe(false);
  });

  it('storm: a warning, then the cold takes whoever stays outside', () => {
    const t = town();
    const [sheriff, doctor, ...rest] = t.p as [Player, Player, ...Player[]];
    rest.forEach((p) => place(p, 7, 6));
    place(doctor, 27, 6);
    expect(wreck(t, t.p[3]!, 'storm')).toMatchObject(ok);
    expect(t.engine.phase().weather).toBe('snow');
    t.run(17000);
    expect(sheriff.chill).toBe(0);
    t.run(9000);
    expect(t.engine.startPayload(sheriff.id).self.statuses.map((s) => s.id)).toEqual(['freezing']);
    expect(t.engine.startPayload(doctor.id).self.statuses).toEqual([]);
    t.run(9000);
    expect(sheriff.diedAt).toMatchObject({ cause: 'storm', by: null });
    expect(doctor.alive).toBe(true);
    t.run(25000);
    expect(t.engine.phase()).toMatchObject({ crisis: null, weather: 'clear' });
  });

  it('leak: two people at the same time, or everything blows up', () => {
    const t = town();
    const [sheriff, doctor, , bandit] = t.p as [Player, Player, Player, Player];
    wreck(t, bandit, 'leak');
    const [valve, wire] = items(t) as [ReturnType<typeof items>[number], ReturnType<typeof items>[number]];
    expect([valve.kind, wire.kind]).toEqual(['valve', 'wire']);
    place(sheriff, valve.x, valve.y + 1);
    expect(touch(t, sheriff, valve.id)).toMatchObject(ok);
    t.run(5000);
    expect(t.engine.phase().crisis!.sites.map((s) => s.held)).toEqual([1, 0]);
    place(doctor, wire.x, wire.y);
    expect(touch(t, doctor, wire.id)).toMatchObject(ok);
    t.run(1700);
    expect(t.m.crisis).toBeNull();
    expect(sheriff.interacting).toBeNull();
    t.m.sabotageReadyAt = 0;
    wreck(t, bandit, 'leak');
    t.run(75000 + 4500);
    expect(t.engine.result()!.winners.reason.key).toBe('victory.explosion');
  });

  it('lights: the town goes half blind, the gang does not, until every lamp burns again', () => {
    const t = matchWith([...SIX], { settings: (s) => void (s.durations.night = 200) });
    midnight(t);
    scatter(t.m);
    const [sheriff, , , bandit] = t.p as [Player, Player, Player, Player];
    t.m.sabotageReadyAt = 0;
    const sight = (p: Player) => t.engine.snapshot(p.id)!.sight;
    const before = sight(sheriff);
    expect(wreck(t, bandit, 'lights')).toMatchObject(ok);
    expect(sight(sheriff)).toBeLessThan(before * 0.6);
    expect(sight(bandit)).toBe(before);
    expect(items(t)).toHaveLength(3);
    for (const lamp of items(t)) {
      place(sheriff, lamp.x, lamp.y + 0.8);
      expect(touch(t, sheriff, lamp.id)).toMatchObject(ok);
      t.run(2100);
    }
    expect(t.engine.phase().crisis).toBeNull();
    expect(sight(sheriff)).toBe(before);
  });
});

describe('traps', () => {
  const step = (t: TestMatch, p: Player): void => {
    t.engine.input(p.id, { seq: p.input.seq + 1, dx: 1, dy: 0 });
    t.run(700);
    t.engine.input(p.id, { seq: p.input.seq + 1, dx: 0, dy: 0 });
  };

  it('hold whoever steps on them, except the gang, until somebody opens them', () => {
    const t = town();
    const [sheriff, doctor, , bandit, forger] = t.p as [Player, Player, Player, Player, Player];
    place(bandit, 20, 14);
    expect(wreck(t, bandit, 'trap')).toMatchObject(ok);
    const [trap] = t.m.traps;
    t.run(2100);
    place(forger, 18.5, 14);
    step(t, forger);
    expect(trap!.victim).toBeNull();
    place(doctor, 26, 14);
    expect(t.engine.snapshot(doctor.id)!.traps).toBeUndefined();
    expect(t.engine.snapshot(bandit.id)!.traps).toMatchObject([{ yours: true, sprung: false }]);
    place(sheriff, 18.5, 14);
    step(t, sheriff);
    expect(trap!.victim).toBe(sheriff.id);
    const { x } = sheriff.pos;
    step(t, sheriff);
    expect(sheriff.pos.x).toBe(x);
    expect(t.engine.startPayload(sheriff.id).self.statuses.map((s) => s.id)).toEqual(['trapped']);
    expect(touch(t, sheriff, trap!.id)).toEqual(refused('error.trapped'));
    expect(heldBy(t.m, sheriff).find((e) => e.template === 'trap_scrap')).toMatchObject({ subject: bandit.id });
    place(doctor, sheriff.pos.x + 1, 14);
    expect(touch(t, doctor, trap!.id)).toMatchObject(ok);
    t.run(1900);
    expect(sheriff.trappedUntil).toBe(0);
    expect(t.m.traps).toHaveLength(0);
    step(t, sheriff);
    expect(sheriff.pos.x).toBeGreaterThan(x);
  });

  it('let go by themselves, and are limited', () => {
    const t = town();
    const [sheriff, , , bandit] = t.p as [Player, Player, Player, Player];
    place(bandit, 20, 14);
    wreck(t, bandit, 'trap');
    expect(wreck(t, bandit, 'trap')).toEqual(refused('error.trap_too_close'));
    place(bandit, 40, 14);
    expect(wreck(t, bandit, 'trap')).toEqual(refused('error.cooldown'));
    t.run(2100);
    place(sheriff, 18.5, 14);
    step(t, sheriff);
    expect(sheriff.trappedUntil).toBeGreaterThan(t.m.now);
    t.run(13500);
    expect(sheriff.trappedUntil).toBe(0);
    bandit.trapsLeft = 0;
    bandit.trapReadyAt = 0;
    expect(wreck(t, bandit, 'trap')).toEqual(refused('error.no_uses_match'));
  });
});
