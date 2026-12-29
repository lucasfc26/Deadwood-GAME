import type { MatchSettings } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import type { Player } from './state.js';
import { accuse, matchWith, meet, nonce, say, touch, vote, type TestMatch } from './testing/fixture.js';

const refused = (key: string) => ({ ok: false, error: expect.objectContaining({ key }) });
const SIX = ['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor'] as const;

function discussion(settings?: (s: MatchSettings) => void): TestMatch {
  const t = matchWith([...SIX], { settings: (s) => {
    // The strictest house rules.
    Object.assign(s.voting, { absoluteMajority: true, mandatory: false });
    settings?.(s);
  } });
  meet(t);
  return t;
}
/** Everybody votes, seat by seat; undefined = says nothing. */
function ballot(t: TestMatch, votes: (number | null | undefined)[]): void {
  t.until('VOTING');
  votes.forEach((v, i) => {
    if (v !== undefined) expect(vote(t, t.p[i]!, v === null ? null : t.p[v]!.id)).toMatchObject({ ok: true });
  });
}
const verdict = (t: TestMatch) => {
  t.until('RESOLUTION');
  return t.m.trial!.verdict!;
};

describe('trial', () => {
  it('gathers everybody at the ring, frozen, and gives the floor to each accused in turn', () => {
    const t = matchWith([...SIX]);
    meet(t, false);
    t.p.forEach((p, i) => expect(Math.hypot(p.pos.x - t.m.map.trial.seats[i]!.x, p.pos.y - t.m.map.trial.seats[i]!.y)).toBeLessThan(0.01));
    const [a, b, c, d] = t.p as [Player, Player, Player, Player];
    expect(accuse(t, a, d.id)).toEqual(refused('error.accuse_later'));
    t.run(7100);
    t.engine.input(a.id, { seq: 1, dx: 1, dy: 0 });
    const before = { ...a.pos };
    t.run(500);
    expect(a.pos).toEqual(before);
    expect(t.engine.snapshot(a.id)).toMatchObject({ you: { frozen: true } });
    expect(accuse(t, a, a.id)).toEqual(refused('error.not_yourself'));
    expect(accuse(t, a, d.id)).toMatchObject({ ok: true });
    expect(accuse(t, a, d.id)).toEqual(refused('error.already_accused'));
    expect(accuse(t, a, c.id)).toEqual(refused('error.no_accusations'));
    accuse(t, b, d.id);
    accuse(t, c, a.id);
    t.run(10000);
    const trial = t.engine.startPayload(b.id).trial!;
    expect(trial).toMatchObject({ stage: 'defense', candidates: [d.id, a.id], speaker: d.id });
    expect(say(t, a, 'trial', 'mentira!')).toEqual(refused('error.chat_defense'));
    expect(say(t, d, 'trial', 'eu estava dormindo')).toMatchObject({ ok: true });
    expect(t.engine.command(a.id, { type: 'rest', data: { nonce: nonce() } })).toEqual(refused('error.not_your_turn'));
    expect(t.engine.command(d.id, { type: 'rest', data: { nonce: nonce() } })).toMatchObject({ ok: true });
    t.run(300);
    expect(t.engine.startPayload(b.id).trial!.speaker).toBe(a.id);
  });

  it('takes at most three candidates, the most accused first', () => {
    const t = discussion((s) => void (s.voting.accusationsPerPlayer = 3));
    const id = (i: number) => t.p[i]!.id;
    for (const [by, target] of [[0, 1], [0, 2], [1, 3], [2, 3], [0, 4], [1, 4], [2, 4]] as const) accuse(t, t.p[by]!, id(target));
    t.until('VOTING');
    expect(t.m.trial!.candidates).toEqual([id(4), id(3), id(1)]);
  });

  it('skips the vote without accusations, unless it is mandatory', () => {
    const t = discussion();
    expect(verdict(t)).toMatchObject({ condemned: null, reason: 'no_accusation' });
    const u = discussion((s) => void (s.voting.mandatory = true));
    u.until('VOTING');
    expect(u.m.trial!.candidates).toHaveLength(6);
  });

  it('condemns with an absolute majority, reveals the role, and the body goes to the cemetery', () => {
    const t = discussion();
    const [a, b, c, d] = t.p as [Player, Player, Player, Player];
    accuse(t, a, d.id);
    ballot(t, [3, 3, 3, 0, 0, 3]
      .map((v) => (v === 0 ? null : v)));
    t.until('RESOLUTION');
    expect(t.m.trial).toMatchObject({ stage: 'last_words', condemned: d.id });
    expect(d.alive).toBe(true);
    expect(say(t, b, 'trial', 'bem feito')).toEqual(refused('error.chat_last_words'));
    expect(say(t, d, 'trial', 'a mula sabia de tudo')).toMatchObject({ ok: true });
    t.run(9000);
    expect(d.alive).toBe(false);
    expect(t.engine.startPayload(c.id).trial!.verdict).toMatchObject({ condemned: d.id, reason: 'majority', role: 'bandit', tally: { [d.id]: 4 } });
    expect(t.engine.startPayload(c.id).players[3]).toMatchObject({ alive: false, role: 'bandit' });
    expect(a.deeds.get('right_vote')).toBe(1);
    expect(a.deeds.get('exposed_outlaw')).toBe(1);
    t.until('DAY');
    // Condemned means locked up: nothing for the cemetery, and everybody can see the prisoner.
    expect(t.m.bodies).toHaveLength(0);
    expect(t.engine.startPayload(c.id).players[3]!.cell).toEqual(t.m.map.trial.cells[0]);
    expect(t.engine.startPayload(c.id).players.filter((p) => p.cell)).toHaveLength(1);
  });

  it('locks the condemned up for good while their ghost walks free', () => {
    const t = matchWith([...SIX]);
    const office = t.m.map.buildings.find((b) => b.kind === 'sheriff_office')!;
    const [cell] = t.m.map.trial.cells;
    // The fixture has no cells: stand one in for the real thing.
    const door = { id: 'd_cell', x: Math.floor(cell!.x), y: Math.floor(cell!.y), level: 0 as const, side: 'N' as const, buildingId: office.id, kind: 'cell' as const, style: 'bars' as const };
    const handle = { id: 'i_cell', kind: 'door' as const, x: door.x + 0.5, y: door.y, level: 0 as const, radius: 1.5, buildingId: office.id, refId: door.id, durationMs: 0 };
    t.m.map.doors.push(door);
    t.m.doors.set(door.id, door);
    t.m.interactables.set(handle.id, handle);
    t.m.openDoors.add(door.id);
    meet(t);
    const [a, , , d] = t.p as [Player, Player, Player, Player];
    accuse(t, a, d.id);
    ballot(t, [3, 3, 3, null, 3, 3]);
    t.until('DAY');
    expect(d).toMatchObject({ alive: false, publiclyDead: true, diedAt: { cause: 'prison' } });
    expect(t.m.openDoors.has(door.id)).toBe(false);
    a.pos = { x: handle.x, y: handle.y - 0.6, level: 0 };
    expect(touch(t, a, handle.id)).toEqual(refused('error.cell_locked'));
    // The ghost starts where the body stood and goes where it likes; the body does not.
    const from = { ...d.pos };
    expect(Math.hypot(from.x - cell!.x, from.y - cell!.y)).toBeGreaterThan(5);
    for (let i = 1; i <= 20; i++) { t.engine.input(d.id, { seq: i, dx: 0, dy: -1 }); t.run(50); }
    expect(d.pos.y).toBeLessThan(from.y - 1);
    expect(d.cell).toEqual(cell);
  });

  it('keeps the player in the cell when the house rules forbid ghosts', () => {
    const t = discussion((s) => void (s.rules.ghosts = false));
    const d = t.p[3]!;
    accuse(t, t.p[0]!, d.id);
    ballot(t, [3, 3, 3, null, 3, 3]);
    t.until('DAY');
    expect(d.pos).toEqual({ ...d.cell, level: 0 });
  });

  it('three of six is not a majority; silence and abstention condemn nobody', () => {
    const t = discussion();
    accuse(t, t.p[0]!, t.p[3]!.id);
    ballot(t, [3, 3, 3, null, undefined, undefined]);
    expect(verdict(t)).toMatchObject({ condemned: null, reason: 'abstain' });
    const u = discussion();
    accuse(u, u.p[0]!, u.p[3]!.id);
    u.until('VOTING');
    expect(verdict(u)).toMatchObject({ condemned: null, reason: 'abstain', tally: {} });
  });

  it('plurality: needs more votes than abstentions and at least two', () => {
    const plural = (s: MatchSettings) => void (s.voting.absoluteMajority = false);
    const run = (votes: (number | null | undefined)[]) => {
      const t = discussion(plural);
      accuse(t, t.p[0]!, t.p[3]!.id);
      ballot(t, votes);
      return verdict(t).condemned === t.p[3]!.id;
    };
    expect(run([3, 3, null, undefined, undefined, undefined])).toBe(true);
    expect(run([3, 3, null, null, undefined, undefined])).toBe(false);
    expect(run([3, undefined, undefined, undefined, undefined, undefined])).toBe(false);
  });

  it('ties: nobody dies, or a single second ballot between the tied', () => {
    for (const tie of ['none', 'revote'] as const) {
      const t = discussion((s) => void Object.assign(s.voting, { tie, absoluteMajority: false }));
      accuse(t, t.p[0]!, t.p[3]!.id);
      accuse(t, t.p[1]!, t.p[4]!.id);
      accuse(t, t.p[2]!, t.p[5]!.id);
      ballot(t, [3, 4, 3, 4, undefined, undefined]);
      if (tie === 'none') {
        expect(verdict(t)).toMatchObject({ condemned: null, reason: 'tie' });
        continue;
      }
      for (let i = 0; i < 80 && !t.m.trial!.revoted; i++) t.run(250);
      expect(t.m.trial).toMatchObject({ revoted: true, stage: 'voting', candidates: [t.p[3]!.id, t.p[4]!.id] });
      expect(vote(t, t.p[0]!, t.p[5]!.id)).toEqual(refused('error.not_candidate'));
      // Tied again: enough is enough.
      vote(t, t.p[0]!, t.p[3]!.id);
      vote(t, t.p[3]!, t.p[4]!.id);
      expect(verdict(t)).toMatchObject({ condemned: null, reason: 'tie' });
    }
  });

  it('votes can change until the ballot closes, which happens early when all are in', () => {
    const t = discussion();
    accuse(t, t.p[0]!, t.p[3]!.id);
    ballot(t, [3, 3, 3, null, null, null]);
    expect(vote(t, t.p[0]!, null)).toMatchObject({ ok: true });
    const left = t.m.trial!.stageEndsAt - t.m.now;
    expect(left).toBeLessThanOrEqual(1500);
    expect(t.engine.startPayload(t.p[0]!.id).trial).toMatchObject({ myVote: null, votesCast: 6 });
    expect(verdict(t).condemned).toBeNull();
  });

  it('refuses the dead, self-votes, late votes and forbidden abstentions', () => {
    const t = discussion((s) => void (s.voting.allowAbstain = false));
    const [a, b, , d] = t.p as [Player, Player, Player, Player];
    accuse(t, a, d.id);
    expect(vote(t, a, d.id)).toEqual(refused('error.vote_closed'));
    t.until('VOTING');
    b.alive = false;
    expect(vote(t, a, null)).toEqual(refused('error.no_abstain'));
    expect(vote(t, b, d.id)).toEqual(refused('error.dead'));
    expect(vote(t, d, d.id)).toEqual(refused('error.not_yourself'));
    expect(vote(t, a, b.id)).toEqual(refused('error.not_candidate'));
    // Five can vote: three are needed.
    expect(t.engine.startPayload(a.id).trial!.votesNeeded).toBe(3);
  });

  it('by default anybody can be voted for without an accusation, but it takes more than half of the living', () => {
    const t = matchWith([...SIX]);
    meet(t);
    t.until('VOTING');
    expect(t.m.trial!.candidates).toHaveLength(6);
    ballot(t, [3, 3, 3, null, undefined, undefined]);
    expect(verdict(t)).toMatchObject({ condemned: null, reason: 'abstain' });

    const u = matchWith([...SIX]);
    meet(u);
    u.until('VOTING');
    ballot(u, [3, 3, 3, 0, 3, undefined]);
    expect(verdict(u)).toMatchObject({ condemned: u.p[3]!.id });
  });

  it('goes straight to the vote once everybody has heard enough', () => {
    const t = matchWith([...SIX]);
    meet(t);
    const enough = (p: Player) => t.engine.command(p.id, { type: 'rest', data: { nonce: nonce() } });
    for (const p of t.p.slice(0, 5)) expect(enough(p)).toMatchObject({ ok: true });
    t.run(2000);
    expect(t.m.trial).toMatchObject({ stage: 'discussion' });
    expect(t.engine.startPayload(t.p[0]!.id).trial!.ready).toHaveLength(5);
    enough(t.p[5]!);
    t.run(1800);
    expect(t.m.phase).toBe('VOTING');
  });

  it('a secret ballot never says who voted for whom, not even in the verdict', () => {
    const t = discussion((s) => void (s.voting.open = false));
    accuse(t, t.p[0]!, t.p[3]!.id);
    t.engine.drain();
    ballot(t, [3, 3, 3, null, null, 3]);
    t.until('RESOLUTION');
    t.run(9000);
    const states = t.engine.drain().flatMap((o) => (o.event === 'trial:state' && o.payload ? [{ to: o.to, s: o.payload }] : []));
    expect(states.length).toBeGreaterThan(20);
    for (const { s } of states) expect(s.votes).toEqual({});
    // Own votes come back only to their owner, one recipient per message.
    for (const { to, s } of states) if (s.myVote !== undefined) expect(to).toHaveLength(1);
    expect(t.m.trial!.verdict!.tally).toEqual({ [t.p[3]!.id]: 4 });
  });
});
