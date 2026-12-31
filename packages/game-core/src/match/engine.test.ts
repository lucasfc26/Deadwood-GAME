import { describe, expect, it } from 'vitest';
import type { Outbound } from '../contracts.js';
import { heldBy, makeEvidence, giveEvidence } from './evidence.js';
import type { Player } from './state.js';
import { finishJob, matchWith, meet, midnight, place, say, scatter, touch, use, type TestMatch } from './testing/fixture.js';
import { kill } from './bodies.js';
import { scheduleEvent } from './events.js';
import { TOWN_EVENTS_BY_ID } from '@deadwood/game-data';
import { SIM, type TownEventId } from '@deadwood/shared';

const SIX = ['sheriff', 'doctor', 'hunter', 'bandit', 'forger', 'survivor'] as const;
const six = () => matchWith([...SIX]);
const refused = (key: string) => ({ ok: false, error: expect.objectContaining({ key }) });
const chats = (out: Outbound[]) => out.flatMap((o) => (o.event === 'chat:message' ? [{ to: o.to, ...o.payload }] : []));

describe('phases', () => {
  it('day and night follow each other without a pause and keep people where they are', () => {
    const t = six();
    const seen: string[] = [];
    t.p.forEach((p) => (p.abilities = []));
    t.until('DAY');
    place(t.p[0]!, 40, 14);
    for (let i = 0; i < 600 && t.m.round < 3; i++) {
      if (seen.at(-1) !== t.m.phase) seen.push(t.m.phase);
      if (t.m.phase === 'NIGHT') expect(t.p[0]!.pos).toMatchObject({ x: 40, y: 14 });
      t.run(250);
    }
    expect(seen).toEqual(['DAY', 'NIGHT', 'DAY', 'NIGHT']);
  });

  it('keeps announced deadlines true after a stall and never runs more than five steps per call', () => {
    const t = six();
    t.until('DAY');
    const { tickNo } = t.m;
    const end = t.m.phaseEndsAt;
    t.engine.tick(t.m.now + 20000);
    expect(t.m.tickNo - tickNo).toBe(5);
    t.engine.tick(end + 50);
    expect(t.m.phase).toBe('NIGHT');
  });
});

describe('commands', () => {
  it('answers a repeated nonce from memory and limits the rate', () => {
    const t = six();
    t.until('DAY');
    const p = t.p[0]!;
    place(p, 28, 16.5);
    const cmd = { type: 'interact', data: { nonce: 'same-nonce', targetId: 'i_notice' } } as const;
    t.engine.drain();
    const first = t.engine.command(p.id, cmd);
    expect(first.ok).toBe(true);
    const count = t.engine.drain().length;
    expect(t.engine.command(p.id, cmd)).toBe(first);
    expect(t.engine.drain()).toHaveLength(0);
    expect(count).toBeGreaterThan(0);
    const acks = Array.from({ length: 40 }, () => touch(t, p, 'i_notice'));
    expect(acks.filter((a) => !a.ok)).not.toHaveLength(0);
    expect(acks.at(-1)).toEqual(refused('error.rate_limited'));
    t.run(3000);
    expect(touch(t, p, 'i_notice').ok).toBe(true);
    expect(t.engine.command('stranger', cmd)).toEqual(refused('error.not_in_match'));
  });

  it('ignores stale and malformed movement', () => {
    const t = six();
    t.until('DAY');
    const p = t.p[0]!;
    t.engine.input(p.id, { seq: 5, dx: 1, dy: 0 });
    t.engine.input(p.id, { seq: 4, dx: 0, dy: 1 });
    t.engine.input(p.id, { seq: 6, dx: Number.NaN, dy: 0 });
    expect(p.input).toMatchObject({ seq: 5, dx: 1 });
    // A longer vector does not make anybody faster, and asking to run is no longer a thing.
    place(p, 20, 14);
    t.engine.input(p.id, { seq: 7, dx: 1, dy: 1, run: true } as Parameters<typeof t.engine.input>[1]);
    t.run(1000);
    expect(Math.hypot(p.pos.x - 20, p.pos.y - 14)).toBeCloseTo(SIM.WALK_SPEED, 1);
  });
});

describe('perception', () => {
  it('walls hide people, open doors and windows do not, and the hidden need a close look', () => {
    const t = six();
    t.until('DAY');
    scatter(t.m);
    const [a, b] = t.p as [Player, Player];
    place(a, 7.5, 6);
    place(b, 7.5, 12);
    t.run(50);
    const sees = (x: Player, y: Player) => t.engine.snapshot(x.id)!.actors.some((k) => k.id === y.id);
    expect(sees(b, a)).toBe(false);
    place(b, 7.5, 9.8);
    expect(touch(t, b, 'i_door_saloon')).toMatchObject({ ok: true });
    place(b, 7.5, 12);
    t.run(250);
    expect(sees(b, a)).toBe(true);
    expect(t.engine.snapshot(b.id)!.openDoors).toEqual(['d_saloon']);
    // From the far side of town nobody can tell that the door is open.
    expect(t.engine.snapshot(t.p[3]!.id)!.openDoors).toEqual([]);
    a.hidden = true;
    expect(sees(b, a)).toBe(false);
  });

  it('lamplight gives faces back to distant shapes, and a blackout takes them away', () => {
    const t = six();
    midnight(t);
    scatter(t.m);
    const [a, b] = t.p as [Player, Player];
    place(b, 28, 22);
    place(a, 37, 22);
    t.run(50);
    expect(t.engine.snapshot(a.id)!.actors[0]!.seen).toBe('clear');
    place(a, 10, 14);
    place(b, 19, 14);
    t.run(50);
    expect(t.engine.snapshot(a.id)!.actors[0]!.seen).toBe('silhouette');
  });

  it('ghosts see everything and nobody alive sees or hears them; without the option they only watch', () => {
    const t = six();
    midnight(t);
    scatter(t.m);
    const [dead, alive] = t.p as [Player, Player];
    kill(t.m, dead, 'knife', null);
    t.run(50);
    expect(t.engine.snapshot(dead.id)!.actors).toHaveLength(5);
    t.engine.input(dead.id, { seq: 1, dx: 1, dy: 0 });
    const x = dead.pos.x;
    t.run(1000);
    expect(dead.pos.x).toBeGreaterThan(x + 3);
    place(dead, alive.pos.x + 1, alive.pos.y);
    t.run(50);
    expect(t.engine.snapshot(alive.id)!.actors).toEqual([]);
    t.engine.drain();
    expect(say(t, dead, 'near', 'foi o bandido!')).toEqual(refused('error.chat_dead'));
    expect(say(t, dead, 'trial', 'foi o bandido!')).toEqual(refused('error.chat_dead'));
    expect(say(t, dead, 'dead', 'alguém aí?')).toMatchObject({ ok: true });
    expect(chats(t.engine.drain()).map((c) => c.to)).toEqual([[dead.id]]);
    expect(use(t, dead, 'read_suspect', { playerId: alive.id })).toEqual(refused('error.dead'));
    expect(touch(t, dead, 'i_notice')).toEqual(refused('error.dead'));
    t.m.settings.rules.ghosts = false;
    expect(t.engine.snapshot(dead.id)!).toMatchObject({ you: { frozen: true } });
    expect(t.engine.snapshot(dead.id)!.actors.length).toBeLessThan(5);
  });
});

describe('chat', () => {
  it('near: named when seen, anonymous in the dark, unheard far away', () => {
    const t = six();
    midnight(t);
    scatter(t.m);
    const [a, b, c] = t.p as [Player, Player, Player];
    place(a, 10, 14);
    place(b, 12, 14);
    t.m.sightFactor = 0.6;
    place(c, 15.5, 14);
    t.run(50);
    t.engine.drain();
    say(t, a, 'near', 'psst\u202e  você\nviu isso?');
    const out = chats(t.engine.drain());
    const named = out.find((x) => x.fromId === a.id)!;
    expect(named.to.sort()).toEqual([a.id, b.id]);
    expect(named.text).toBe('psst você viu isso?');
    expect(out.find((x) => x.fromId === null)).toMatchObject({ to: [c.id], fromName: null });
    expect(JSON.stringify(out.find((x) => x.fromId === null))).not.toContain(a.id);
  });

  it('gang: only outlaws, only when they know each other; trial: only during the trial', () => {
    const t = six();
    t.until('DAY');
    t.engine.drain();
    expect(say(t, t.p[3]!, 'gang', 'hoje, o xerife')).toMatchObject({ ok: true });
    expect(chats(t.engine.drain())[0]!.to.sort()).toEqual([t.p[3]!.id, t.p[4]!.id]);
    expect(say(t, t.p[0]!, 'gang', 'oi')).toEqual(refused('error.chat_no_gang'));
    expect(say(t, t.p[0]!, 'trial', 'oi')).toEqual(refused('error.chat_no_trial'));
    t.m.settings.rules.gangKnowsAllies = false;
    expect(say(t, t.p[3]!, 'gang', 'oi')).toEqual(refused('error.chat_no_gang'));
    expect(t.engine.startPayload(t.p[3]!.id).self.allies).toEqual([]);
  });
});

describe('reconnection', () => {
  it('restores exactly what the player may know, and nothing about others', () => {
    const t = six();
    midnight(t);
    scatter(t.m);
    const [sheriff, , , bandit] = t.p as [Player, Player, Player, Player];
    giveEvidence(t.m, sheriff, makeEvidence(t.m, 'rumor_shady', sheriff.pos, { subject: bandit }));
    giveEvidence(t.m, bandit, makeEvidence(t.m, 'witness_noise', bandit.pos));
    say(t, bandit, 'gang', 'segredo do bando');
    t.engine.setConnected(sheriff.id, false);
    t.run(5000);
    expect(t.engine.startPayload(bandit.id).players[0]!.connected).toBe(false);
    t.engine.setConnected(sheriff.id, true);
    const s = t.engine.startPayload(sheriff.id);
    expect(s).toMatchObject({ townSeed: 'public-town', you: sheriff.id, phase: { phase: 'NIGHT' }, self: { role: 'sheriff', allies: [] }, trial: null });
    expect(s.evidence.map((e) => e.text.key)).toEqual(['evidence.rumor_shady']);
    expect(JSON.stringify(s)).not.toContain('segredo do bando');
    expect(JSON.stringify(s)).not.toContain('SECRET-SEED');
    expect(s.players.every((p) => p.role === null)).toBe(true);
    // A fresh client starts counting its inputs again.
    t.engine.input(sheriff.id, { seq: 0, dx: 1, dy: 0 });
    expect(sheriff.input.dx).toBe(1);
    meet(t, false);
    expect(t.engine.startPayload(sheriff.id).trial).toMatchObject({ stage: 'gathering', accusationsLeft: 1 });
  });
});

describe('town life', () => {
  it('errands: each step is logged and the last one pays and yields a receipt', () => {
    const t = six();
    t.m.settings.missions.reveal = false;
    t.until('DAY');
    for (const p of t.p) {
      expect(p.errands).toHaveLength(8);
      const errand = p.errands.find((e) => e.def.receipt)!;
      for (const step of errand.steps) {
        // Whatever else waits at the same spot comes first in line.
        p.errands = [errand];
        place(p, step.item.x, step.item.y + 0.3);
        expect(touch(t, p, step.item.id)).toMatchObject({ ok: true });
        const early = t.engine.command(p.id, { type: 'interact', data: { nonce: `early-${p.id}-${step.item.id}`, targetId: step.item.id, option: 'done' } });
        expect(early).toEqual(refused('error.too_fast'));
        expect(finishJob(t, p, step.item.id), `${errand.def.id} ${step.item.id}`).toEqual({ ok: true });
      }
      expect(errand).toMatchObject({ done: true, progress: errand.steps.length });
      expect(p.dollars).toBeGreaterThanOrEqual(5 + errand.dollars);
      const receipt = heldBy(t.m, p).find((e) => e.template === 'receipt' && e.subject === p.id)!;
      expect(receipt.params['clock']).toMatch(/^\d\d:\d\d$/);
    }
  });

  it('every kind of interactable answers', () => {
    const t = matchWith([...SIX], { settings: (s) => void (s.durations.day = 600) });
    t.until('DAY');
    const p = t.p[0]!;
    p.errands = [];
    p.dollars = 50;
    const silent: string[] = [];
    for (const i of t.m.map.interactables) {
      // It stops everything else: see live.test.ts.
      if (i.kind === 'ring_bell') continue;
      const spot = t.m.world.nearestFree(i.kind === 'window' || i.kind === 'door' ? { x: i.x, y: i.y + 0.5, level: i.level } : i);
      place(p, spot.x, spot.y, spot.level);
      p.interacting = null;
      t.run(400);
      t.engine.drain();
      const before = JSON.stringify([p.pos, p.sitting, p.hidden, [...t.m.openDoors]]);
      const ack = touch(t, p, i.id);
      t.run(i.kind === 'window' ? 1600 : i.durationMs + 100);
      const out = t.engine.drain();
      if (i.kind === 'vault') {
        expect(ack).toEqual(refused('error.vault_locked'));
        continue;
      }
      expect(ack, i.id).toMatchObject({ ok: true });
      if (out.length === 0 && before === JSON.stringify([p.pos, p.sitting, p.hidden, [...t.m.openDoors]])) silent.push(i.id);
      p.hidden = false;
      p.items.clear();
    }
    expect(silent).toEqual([]);
  });

  it('nothing is used through a wall', () => {
    const t = six();
    t.until('DAY');
    const p = t.p[0]!;
    const inside = t.m.interactables.get('i_drink_saloon')!;
    // Just outside the saloon's west wall, and closer to the bar than its radius.
    const wall = t.m.map.buildings.find((b) => b.id === 'b_saloon')!.rect;
    place(p, wall.x - 0.4, inside.y);
    inside.x = wall.x + 0.6;
    expect(touch(t, p, inside.id)).toEqual(refused('error.no_line'));
    place(p, wall.x + 0.8, inside.y);
    expect(touch(t, p, inside.id)).toMatchObject({ ok: true });
  });

  it('interactions take time, and walking away cancels them', () => {
    const t = six();
    t.until('DAY');
    const p = t.p[0]!;
    place(p, 5, 5.5);
    touch(t, p, 'i_drink_saloon');
    expect(t.engine.snapshot(p.id)!.you.busyUntil).toBeGreaterThan(t.m.now);
    t.run(300);
    t.engine.input(p.id, { seq: 1, dx: 1, dy: 0 });
    t.run(100);
    expect(p.interacting).toBeNull();
  });
});

describe('town events', () => {
  const stage = (id: TownEventId, phase: 'DAY' | 'NIGHT'): TestMatch => {
    const t = six();
    t.m.settings.events.enabled = [id];
    t.until('DAY');
    t.m.round = 2;
    if (phase === 'NIGHT') t.until('NIGHT');
    scheduleEvent(t.m, TOWN_EVENTS_BY_ID.get(id)!);
    expect(t.m.events).toHaveLength(1);
    for (let i = 0; i < 100 && !t.m.events[0]!.started; i++) t.run(250);
    expect(t.engine.phase().events.map((e) => e.id)).toEqual([id]);
    return t;
  };
  const over = (t: TestMatch): void => {
    for (let i = 0; i < 400 && t.m.events.length > 0; i++) t.run(250);
    expect(t.engine.phase().events).toEqual([]);
  };

  it('sandstorm shortens sight and wipes tracks, then clears', () => {
    const t = stage('sandstorm', 'NIGHT');
    const p = t.p[0]!;
    // Past dusk.
    t.run(8000);
    expect(t.engine.snapshot(p.id)!.sight).toBeLessThan(4);
    expect(t.engine.phase().weather).toBe('dusty');
    over(t);
    expect(t.m.sightFactor).toBe(1);
  });
  it('blackout darkens some buildings', () => {
    const t = stage('blackout', 'NIGHT');
    const dark = t.engine.phase().darkBuildings;
    expect(dark.length).toBeGreaterThanOrEqual(2);
    expect(t.m.world.lightAt({ x: t.m.map.buildings.find((b) => b.id === dark[0])!.rect.x + 3.5, y: t.m.map.buildings.find((b) => b.id === dark[0])!.rect.y + 2.5, level: 0 }, t.m.darkBuildings)).toBe(0);
    over(t);
    expect(t.engine.phase().darkBuildings).toEqual([]);
  });
  it('bank heist: gold can be taken and returned for a receipt', () => {
    const t = stage('bank_heist', 'DAY');
    const p = t.p[0]!;
    place(p, 26.2, 5.5);
    expect(touch(t, p, 'i_vault_bank')).toMatchObject({ ok: true });
    t.run(1200);
    expect(p.items.get('gold')).toBe(1);
    expect(t.engine.startPayload(p.id).self.inventory).toContainEqual({ id: 'gold', itemKey: 'item.gold', count: 1 });
    place(p, 15.2, 5.5);
    touch(t, p, 'i_archive_sheriff_office');
    t.run(1200);
    expect(p.items.has('gold')).toBe(false);
    expect(heldBy(t.m, p).some((e) => e.template === 'gold_receipt')).toBe(true);
    over(t);
  });
  it('train: the first ones at the station find freight, once each', () => {
    const t = stage('train_arrival', 'DAY');
    const p = t.p[0]!;
    p.errands = [];
    const worth = () => p.dollars + [...p.items.values()].reduce((a, b) => a + b, 0);
    place(p, 38.6, 32.9);
    const before = worth();
    touch(t, p, 'i_search_station');
    t.run(1200);
    expect(worth()).toBeGreaterThan(before);
    expect(t.m.events[0]!.data.parcels).toBe(2);
  });
  it('wanted: a race with one winner', () => {
    const t = stage('wanted', 'DAY');
    const p = t.p[0]!;
    p.errands = [];
    expect(t.p.every((q) => q.extraErrand)).toBe(true);
    for (const step of [...p.extraErrand!.steps]) {
      place(p, step.item.x, step.item.y + 0.3);
      touch(t, p, step.item.id);
      finishJob(t, p, step.item.id);
    }
    expect(heldBy(t.m, p).some((e) => e.template === 'poster')).toBe(true);
    expect(t.p.every((q) => q.extraErrand === null)).toBe(true);
  });
});

it('the newspaper lists the dead, not the killers, and calls the unfound missing', () => {
  const t = six();
  midnight(t);
  scatter(t.m);
  const [sheriff, , , bandit] = t.p as [Player, Player, Player, Player];
  place(bandit, 10, 14);
  place(sheriff, 11, 14);
  use(t, bandit, 'murder', { playerId: sheriff.id });
  t.run(1500);
  t.engine.drain();
  meet(t);
  const news = t.engine.drain().find((o) => o.event === 'game:news')!;
  expect(news.to).toHaveLength(6);
  expect(news.payload).toMatchObject({ headline: { key: 'headline.missing' }, deaths: [{ playerId: sheriff.id, role: 'sheriff', placeName: '' }] });
  expect((news.payload as { articles: { text: { key: string } }[] }).articles[0]!.text.key).toBe('news.missing');
  // The bandit may turn up in the harmless "a reader saw" or filler columns, never next to the crime.
  expect(JSON.stringify((news.payload as { articles: unknown[] }).articles[0])).not.toContain(bandit.name);
});
