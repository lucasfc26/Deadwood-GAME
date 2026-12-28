import type { MatchSettings, RoleId } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import type { Player } from './state.js';
import { accuse, matchWith, midnight, place, scatter, touch, use, vote, type TestMatch } from './testing/fixture.js';
import { kill } from './bodies.js';

const play = (roles: RoleId[], settings?: (s: MatchSettings) => void): TestMatch => {
  const t = matchWith(roles, settings ? { settings } : {});
  midnight(t);
  scatter(t.m);
  return t;
};
const curtain = (t: TestMatch) => {
  t.run(3000);
  return t.engine.result();
};
const won = (t: TestMatch): number[] => t.engine.result()!.players.flatMap((p, i) => (p.won ? [i] : []));

describe('victory', () => {
  it('town: when the last outlaw falls', () => {
    const t = play(['sheriff', 'doctor', 'bandit', 'forger', 'hunter', 'gambler']);
    kill(t.m, t.p[2]!, 'knife', null);
    expect(curtain(t)).toBeNull();
    kill(t.m, t.p[3]!, 'knife', null);
    expect(curtain(t)?.winners).toMatchObject({ factions: ['TOWN'], reason: { key: 'victory.town' } });
    // The gambler was alive, so they share the table.
    expect(won(t)).toEqual([0, 1, 4, 5]);
    expect(t.engine.finished).toBe(true);
    expect(t.engine.phase().phase).toBe('FINISHED');
    expect(t.engine.snapshot(t.p[0]!.id)).toBeNull();
  });

  it('gang: on parity with everybody else, dead members included', () => {
    const t = play(['sheriff', 'doctor', 'bandit', 'forger', 'hunter', 'survivor', 'spy']);
    kill(t.m, t.p[6]!, 'knife', null);
    kill(t.m, t.p[0]!, 'knife', null);
    expect(curtain(t)).toBeNull();
    kill(t.m, t.p[1]!, 'knife', null);
    expect(curtain(t)?.winners.factions).toEqual(['GANG']);
    expect(won(t)).toEqual([2, 3, 5, 6]);
  });

  it('nobody: everyone dead is a draw; only neutrals left is nobody\'s town', () => {
    const t = play(['sheriff', 'doctor', 'bandit', 'hunter']);
    for (const p of t.p) kill(t.m, p, 'knife', null);
    expect(curtain(t)?.winners).toMatchObject({ factions: [], players: [], reason: { key: 'victory.nobody' } });
    const u = play(['sheriff', 'survivor', 'bandit', 'gambler']);
    kill(u.m, u.p[0]!, 'knife', null);
    kill(u.m, u.p[2]!, 'knife', null);
    expect(curtain(u)?.winners).toMatchObject({ factions: [], reason: { key: 'victory.neutrals' } });
    expect(won(u)).toEqual([1, 3]);
  });

  it('round limit: the side that kept the larger share of its people, ties to the law', () => {
    const limit = (s: MatchSettings) => void (s.rules.maxRounds = 3);
    const t = play(['sheriff', 'doctor', 'hunter', 'priest', 'bandit', 'forger', 'spy', 'survivor'], limit);
    t.p.forEach((p) => (p.abilities = []));
    for (let i = 0; i < 600 && !t.m.finished; i++) t.run(1000);
    expect(t.engine.result()?.winners).toMatchObject({ factions: ['TOWN'], reason: { key: 'victory.rounds_town' } });
    const u = play(['sheriff', 'doctor', 'hunter', 'priest', 'bandit', 'forger', 'survivor', 'gambler'], limit);
    kill(u.m, u.p[0]!, 'knife', null);
    for (let i = 0; i < 600 && !u.m.finished; i++) u.run(1000);
    expect(u.engine.result()?.winners.factions).toEqual(['GANG']);
    expect(u.engine.phase().round).toBe(3);
  });

  it('survivor: done after the required rounds, even if killed later', () => {
    const t = play(['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor']);
    t.p.forEach((p) => (p.abilities = []));
    t.until('DAY');
    t.until('NIGHT');
    t.until('DAY');
    t.until('NIGHT');
    expect(t.p[5]!.goal).toMatchObject({ progress: 2, done: false });
    t.until('DAY');
    expect(t.p[5]!.goal.done).toBe(true);
    kill(t.m, t.p[5]!, 'knife', null);
    kill(t.m, t.p[3]!, 'knife', null);
    kill(t.m, t.p[4]!, 'knife', null);
    expect(curtain(t)?.winners.factions).toEqual(['TOWN']);
    expect(won(t)).toEqual([0, 1, 2, 5]);
  });

  it('con artist: two others voting for the mark in one trial, condemned or not', () => {
    const t = matchWith(['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'con_artist']);
    const con = t.p[5]!;
    con.goal.targetId = t.p[2]!.id;
    t.until('DISCUSSION');
    t.run(3500);
    accuse(t, con, t.p[2]!.id);
    t.until('VOTING');
    vote(t, con, t.p[2]!.id);
    vote(t, t.p[0]!, t.p[2]!.id);
    t.until('RESOLUTION');
    expect(con.goal).toMatchObject({ progress: 1, done: false });
    t.until('DISCUSSION');
    t.run(3500);
    accuse(t, con, t.p[2]!.id);
    t.until('VOTING');
    vote(t, t.p[0]!, t.p[2]!.id);
    vote(t, t.p[1]!, t.p[2]!.id);
    t.until('RESOLUTION');
    expect(con.goal.done).toBe(true);
    expect(t.p[2]!.alive).toBe(true);
  });

  it('hired gun and bounty hunter also win by voting for the condemnation', () => {
    const t = matchWith(['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'hired_gun', 'bounty_hunter', 'priest']);
    const [, , , bandit, , gun, bounty] = t.p as Player[];
    gun!.goal.targetId = bandit!.id;
    bounty!.goal.targetId = bandit!.id;
    t.until('DISCUSSION');
    t.run(3500);
    accuse(t, gun!, bandit!.id);
    t.until('VOTING');
    for (const i of [0, 1, 2, 5, 7]) vote(t, t.p[i]!, bandit!.id);
    t.until('RESOLUTION');
    expect(gun!.goal.done).toBe(true);
    // Did not vote: no reward for merely watching.
    expect(bounty!.goal.done).toBe(false);
  });
});

describe('leaving', () => {
  it('a short disconnection keeps everything; a long one is a departure that forfeits the win', () => {
    const t = matchWith(['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor'], { settings: (s) => void (s.rules.reconnectSeconds = 20) });
    t.until('DAY');
    const doctor = t.p[1]!;
    doctor.items.set('vest', 1);
    t.engine.setConnected(doctor.id, false);
    t.run(15000);
    expect(doctor.alive).toBe(true);
    t.engine.setConnected(doctor.id, true);
    t.run(15000);
    expect(doctor.alive).toBe(true);
    const back = t.engine.startPayload(doctor.id);
    expect(back.self).toMatchObject({ role: 'doctor', alive: true });
    expect(back.self.inventory).toContainEqual({ id: 'vest', itemKey: 'item.vest', count: 1 });
    t.engine.setConnected(doctor.id, false);
    t.run(21000);
    expect(doctor).toMatchObject({ alive: false, left: true });
    expect(t.m.bodies).toHaveLength(0);
    kill(t.m, t.p[3]!, 'knife', null);
    kill(t.m, t.p[4]!, 'knife', null);
    const r = curtain(t)!;
    expect(r.winners.factions).toEqual(['TOWN']);
    expect(r.players[1]).toMatchObject({ won: false, rewards: { dollars: 0, xp: 0 } });
  });

  it('an outlaw who leaves counts as removed, and an empty table ends the match', () => {
    const t = matchWith(['sheriff', 'doctor', 'bandit', 'survivor'], { settings: (s) => void (s.rules.reconnectSeconds = 15) });
    t.until('DAY');
    t.engine.setConnected(t.p[2]!.id, false);
    t.run(19000);
    expect(t.engine.result()?.winners.factions).toEqual(['TOWN']);
    const u = matchWith(['sheriff', 'doctor', 'bandit', 'survivor'], { settings: (s) => void (s.rules.reconnectSeconds = 15) });
    u.until('DAY');
    for (const p of u.p) u.engine.setConnected(p.id, false);
    u.run(19000);
    expect(u.engine.result()?.winners).toMatchObject({ factions: [], players: [], reason: { key: 'victory.abandoned' } });
  });

  it('leaving in the middle of one\'s own trial moves it along', () => {
    const t = matchWith(['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor'], { settings: (s) => void (s.rules.reconnectSeconds = 15) });
    t.until('DAWN');
    t.engine.setConnected(t.p[3]!.id, false);
    t.until('DISCUSSION');
    t.run(3500);
    accuse(t, t.p[0]!, t.p[3]!.id);
    t.until('DAY');
    expect(t.p[3]!.left).toBe(true);
    expect(t.m.round).toBe(2);
  });
});

describe('neutral help', () => {
  it('antidotes, medicine and gold do what they promise', () => {
    const t = matchWith(['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor']);
    const p = t.p[0]!;
    t.until('NIGHT');
    p.poison = { by: t.p[3]!.id, dawns: 1, felt: true };
    p.items.set('antidote', 1);
    t.until('DAWN');
    expect(p).toMatchObject({ alive: true, poison: null });
    t.until('DAY');
    p.items.set('gold', 1);
    place(p, 15.2, 5.5);
    touch(t, p, 'i_archive_sheriff_office');
    t.run(1200);
    expect(p.items.has('gold')).toBe(false);
    expect(use(t, p, 'read_suspect').ok).toBe(false);
  });
});
