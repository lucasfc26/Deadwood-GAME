import { ABILITIES_BY_ID, ROLES } from '@deadwood/game-data';
import type { Outbound } from '../contracts.js';
import { describe, expect, it } from 'vitest';
import { EFFECTS } from './effects/index.js';
import { heldBy, makeEvidence, giveEvidence } from './evidence.js';
import { KNOWN_WIN_TYPES, refreshTargets } from './goals.js';
import type { Player } from './state.js';
import { matchWith, meet, midnight, place, rested, scatter, touch, use, type TestMatch } from './testing/fixture.js';

const ok = { ok: true };
const refused = (key: string) => ({ ok: false, error: expect.objectContaining({ key }) });
const has = (t: TestMatch, p: Player, template: string) => heldBy(t.m, p).filter((e) => e.template === template);
/** Evidence keys delivered to a player since the last drain. */
const told = (out: Outbound[], p: Player) =>
  out.filter((o) => o.to.includes(p.id) && o.event === 'game:notification').map((o) => (o.event === 'game:notification' ? o.payload.text.key : ''));

/** Night, everybody far apart, the first two face to face in a dark street. */
function duel(...roles: Parameters<typeof matchWith>[0]): TestMatch {
  const t = matchWith(roles);
  midnight(t);
  scatter(t.m);
  place(t.p[0]!, 10, 14);
  place(t.p[1]!, 11, 14);
  rested(t);
  t.engine.drain();
  return t;
}
/** Until whatever was on its way has come, one way or another. */
const later = (t: TestMatch, ms: number): Outbound[] => {
  t.run(ms);
  return t.engine.drain();
};

describe('role data', () => {
  it('only names effects, goals and tags that the engine implements', () => {
    for (const r of ROLES) {
      expect(KNOWN_WIN_TYPES).toContain(r.win.type);
      expect(r.abilities.length).toBeGreaterThan(0);
      for (const a of r.abilities) for (const e of a.effects) expect(EFFECTS).toHaveProperty([e.type]);
    }
    const used = new Set([...ABILITIES_BY_ID.values()].flatMap((a) => a.effects.map((e) => e.type)));
    expect(Object.keys(EFFECTS).filter((e) => !used.has(e))).toEqual([]);
  });
});

describe('generic rules', () => {
  it('refuses meetings, the first moments, distance, unseen targets, walls, oneself and foreign abilities', () => {
    const t = matchWith(['bandit', 'sheriff', 'doctor', 'hunter', 'priest']);
    const [bandit, sheriff, doctor] = t.p as [Player, Player, Player];
    t.until('DAY');
    expect(use(t, bandit, 'murder', { playerId: sheriff.id })).toEqual(refused('error.cooldown'));
    meet(t);
    expect(use(t, bandit, 'murder', { playerId: sheriff.id })).toEqual(refused('error.not_now'));
    midnight(t);
    rested(t);
    scatter(t.m);
    expect(use(t, bandit, 'murder', { playerId: doctor.id })).toEqual(refused('error.target_not_seen'));
    place(bandit, 10, 14);
    place(sheriff, 14, 14);
    expect(use(t, bandit, 'murder', { playerId: sheriff.id })).toEqual(refused('error.too_far'));
    expect(use(t, bandit, 'murder', { playerId: bandit.id })).toEqual(refused('error.not_yourself'));
    expect(use(t, bandit, 'antidote', { playerId: sheriff.id })).toEqual(refused('error.no_ability'));
    // Through the saloon's wall.
    place(bandit, 6.5, 9.4);
    place(sheriff, 6.5, 8.6);
    t.run(50);
    expect(use(t, bandit, 'murder', { playerId: sheriff.id })).toEqual(refused('error.target_not_seen'));
  });

  it('shows the wind-up to others and is cancelled when the target walks away', () => {
    const t = duel('bandit', 'sheriff', 'hunter', 'priest', 'doctor');
    const [bandit, sheriff, hunter] = t.p as [Player, Player, Player];
    place(hunter, 10, 17);
    expect(use(t, bandit, 'murder', { playerId: sheriff.id })).toMatchObject(ok);
    t.run(300);
    expect(t.engine.snapshot(hunter.id)?.actors.find((a) => a.id === bandit.id)?.anim).toBe('hit');
    place(sheriff, 20, 14);
    t.run(1500);
    expect(sheriff.alive).toBe(true);
    expect(told(t.engine.drain(), bandit)).toContain('notify.cast_cancelled');
    expect(use(t, bandit, 'murder', { playerId: sheriff.id }).ok).toBe(false);
    // It was not spent.
    t.run(3000);
    place(sheriff, 11, 14);
    expect(use(t, bandit, 'murder', { playerId: sheriff.id })).toMatchObject(ok);
    t.run(1500);
    expect(sheriff.alive).toBe(false);
    place(hunter, 10, 15);
    expect(use(t, bandit, 'murder', { playerId: hunter.id })).toEqual(refused('error.cooldown'));
    t.run(35000);
    place(hunter, 10, 15);
    expect(use(t, bandit, 'murder', { playerId: hunter.id })).toMatchObject(ok);
  });

  it('accepts a silhouette by its opaque id, never by the real one', () => {
    const t = matchWith(['spy', 'sheriff', 'hunter', 'priest']);
    midnight(t);
    scatter(t.m);
    const [spy, sheriff] = t.p as [Player, Player];
    place(spy, 10, 14);
    place(sheriff, 18, 14);
    const shape = t.engine.snapshot(spy.id)!.actors[0]!;
    expect(shape.seen).toBe('silhouette');
    expect(shape.id).not.toBe(sheriff.id);
    expect(use(t, spy, 'tail', { playerId: sheriff.id })).toEqual(refused('error.target_not_seen'));
    expect(use(t, spy, 'tail', { playerId: shape.id })).toMatchObject(ok);
  });

  it('does not betray a secret death through remote abilities', () => {
    const t = duel('bandit', 'sheriff', 'postman', 'priest', 'hunter');
    const [bandit, sheriff, postman] = t.p as [Player, Player, Player];
    use(t, bandit, 'murder', { playerId: sheriff.id });
    t.run(1500);
    expect(sheriff.alive).toBe(false);
    expect(t.engine.startPayload(postman.id).players.find((p) => p.id === sheriff.id)?.alive).toBe(true);
    expect(use(t, postman, 'anonymous_letter', { playerId: sheriff.id, text: 'cuidado' })).toMatchObject(ok);
    meet(t);
    expect(t.engine.startPayload(postman.id).players.find((p) => p.id === sheriff.id)?.alive).toBe(false);
  });
});

describe('town', () => {
  it('sheriff: mostly right about outlaws and townsfolk, never certain, and fooled by frames', () => {
    const readings = (subject: 'bandit' | 'hunter', framed: boolean) => {
      const n = { behaviour_suspicious: 0, behaviour_murky: 0, behaviour_calm: 0 };
      for (let i = 0; i < 120; i++) {
        const t = matchWith(['sheriff', subject, subject === 'bandit' ? 'hunter' : 'bandit', 'priest'], { seed: `r${i}` });
        t.until('DAY');
        rested(t);
        const [sheriff, target] = t.p as [Player, Player];
        place(sheriff, 10, 14);
        place(target, 11, 14);
        if (framed) target.framed = { suspicion: 0.6, until: t.m.now + 60000 };
        use(t, sheriff, 'read_suspect', { playerId: target.id });
        t.run(13000);
        for (const k of Object.keys(n) as (keyof typeof n)[]) n[k] += has(t, sheriff, k).length;
      }
      return n;
    };
    const guilty = readings('bandit', false);
    const innocent = readings('hunter', false);
    const setUp = readings('hunter', true);
    expect(guilty.behaviour_suspicious).toBeGreaterThan(50);
    expect(guilty.behaviour_calm).toBeGreaterThan(2);
    expect(innocent.behaviour_calm).toBeGreaterThan(70);
    expect(innocent.behaviour_suspicious).toBeLessThan(20);
    expect(setUp.behaviour_suspicious).toBeGreaterThan(80);
  });

  it('deputy: handcuffs block abilities, the blacksmith cuts them, lockpicks halve them', () => {
    const t = duel('deputy', 'bandit', 'hunter', 'priest', 'sheriff');
    const [deputy, bandit, hunter] = t.p as [Player, Player, Player];
    expect(use(t, deputy, 'handcuff', { playerId: bandit.id })).toMatchObject(ok);
    t.run(1500);
    place(hunter, 11, 15);
    expect(use(t, bandit, 'murder', { playerId: hunter.id })).toEqual(refused('error.detained'));
    expect(t.engine.startPayload(bandit.id).self.statuses.map((s) => s.id)).toContain('detained');
    place(bandit, 25, 33.2);
    expect(touch(t, bandit, 'i_forge_blacksmith')).toMatchObject(ok);
    t.run(1200);
    expect(bandit.detainedUntil).toBe(0);
    const u = duel('deputy', 'thief', 'hunter', 'priest', 'sheriff');
    use(u, u.p[0]!, 'handcuff', { playerId: u.p[1]!.id });
    u.run(1500);
    expect(u.p[1]!.detainedUntil - u.m.now).toBeLessThan(18000);
  });

  it('doctor: saves once, not the same patient twice in a row, not themselves twice', () => {
    const t = duel('bandit', 'sheriff', 'doctor', 'priest', 'hunter');
    const [bandit, sheriff, doctor] = t.p as [Player, Player, Player];
    place(doctor, 11, 15);
    expect(use(t, doctor, 'night_watch', { playerId: sheriff.id })).toMatchObject(ok);
    t.run(2200);
    use(t, bandit, 'murder', { playerId: sheriff.id });
    t.run(1500);
    expect(sheriff.alive).toBe(true);
    const out = t.engine.drain();
    expect(told(out, sheriff)).toContain('notify.attack_survived_medical');
    expect(told(out, bandit)).toContain('notify.attack_failed');
    expect(told(out, doctor)).toContain('notify.patient_attacked');
    // The survivor saw the attacker's face from a step away.
    expect(has(t, sheriff, 'witness_clear')[0]?.subject).toBe(bandit.id);
    rested(t);
    place(doctor, 10, 14);
    place(sheriff, 11, 14);
    t.run(50);
    expect(use(t, doctor, 'night_watch', { playerId: sheriff.id })).toEqual(refused('error.same_patient'));
    expect(use(t, doctor, 'night_watch', { playerId: doctor.id })).toMatchObject(ok);
    t.run(2200);
    expect(doctor.protections).toHaveLength(1);
    // It does not last forever.
    t.run(46000);
    expect(doctor.protections).toHaveLength(0);
    doctor.lastPatient = null;
    expect(use(t, doctor, 'night_watch', { playerId: doctor.id })).toEqual(refused('error.self_protect_used'));
  });

  it('doctor: the antidote cures, and is wasted on the healthy', () => {
    const t = duel('doctor', 'sheriff', 'bandit', 'priest', 'hunter');
    const [doctor, sheriff] = t.p as [Player, Player];
    sheriff.poison = { by: t.p[2]!.id, diesAt: t.m.now + 20000 };
    use(t, doctor, 'antidote', { playerId: sheriff.id });
    t.run(2700);
    expect(sheriff.poison).toBeNull();
    t.run(20000);
    expect(sheriff.alive).toBe(true);
  });

  it('detective: finds hidden clues that lead to the killer, unless the scene was cleaned', () => {
    for (const cleaned of [false, true]) {
      const t = duel('bandit', 'sheriff', 'detective', 'smuggler', 'priest', 'hunter', 'doctor');
      const [bandit, sheriff, detective, smuggler] = t.p as [Player, Player, Player, Player];
      use(t, bandit, 'murder', { playerId: sheriff.id });
      t.run(1500);
      place(bandit, 40, 42);
      if (cleaned) {
        place(smuggler, 11, 14);
        use(t, smuggler, 'clean_scene');
        t.run(3200);
        place(smuggler, 50, 42);
      }
      place(detective, 11.5, 14.5);
      t.run(300);
      const seen = t.engine.snapshot(detective.id)!.bodies[0]!;
      expect(seen.playerId).toBe(sheriff.id);
      expect(use(t, detective, 'inspect_scene', { bodyId: seen.id })).toMatchObject(ok);
      t.run(4200);
      const clues = heldBy(t.m, detective).filter((e) => e.template.startsWith('scene_'));
      if (cleaned) expect(clues).toHaveLength(0);
      else {
        expect(clues.length).toBeGreaterThanOrEqual(2);
        expect(clues.filter((c) => c.subject !== null).every((c) => c.subject === bandit.id)).toBe(true);
      }
    }
  });

  it('detective: authentication is usually right and refuses papers that point to nobody', () => {
    let right = 0;
    for (let i = 0; i < 60; i++) {
      const t = matchWith(['detective', 'sheriff', 'bandit', 'priest'], { seed: `a${i}` });
      t.until('DAY');
      const [detective, sheriff, bandit] = t.p as [Player, Player, Player];
      const rec = makeEvidence(t.m, 'rumor_shady', detective.pos, { subject: sheriff, ...(i % 2 ? { forgedBy: bandit.id } : {}) });
      giveEvidence(t.m, detective, rec);
      expect(use(t, detective, 'authenticate', { evidenceId: rec.id })).toMatchObject(ok);
      t.run(3200);
      right += has(t, detective, i % 2 ? 'tampered' : 'authentic').length;
    }
    expect(right).toBeGreaterThan(40);
    expect(right).toBeLessThan(60);
  });

  it('undertaker: autopsy gives cause, a time window around the truth and two trades of which one is real', () => {
    const t = duel('bandit', 'sheriff', 'undertaker', 'priest', 'hunter');
    const [bandit, sheriff, undertaker] = t.p as [Player, Player, Player];
    use(t, bandit, 'murder', { playerId: sheriff.id });
    t.run(1500);
    place(undertaker, 11, 14.8);
    t.run(300);
    const body = t.m.bodies[0]!;
    use(t, undertaker, 'autopsy', { bodyId: body.id });
    t.run(4700);
    const e = has(t, undertaker, 'autopsy')[0]!;
    const trades = [e.params['a'], e.params['b']].map((x) => (x as { key: string }).key);
    expect(trades).toContain('role.sheriff.name');
    expect(new Set(trades).size).toBe(2);
    expect(e.params['cause']).toEqual({ key: 'cause.knife' });
    expect(e.params['from']).toMatch(/^\d\d:\d\d$/);
    expect(e.params['last']).toHaveProperty('key');
  });

  it('watchman: describes who came and went, without names', () => {
    const t = matchWith(['watchman', 'bandit', 'sheriff', 'priest', 'hunter'], { settings: (s) => void (s.durations.night = 90) });
    midnight(t);
    scatter(t.m);
    const [watchman, bandit] = t.p as [Player, Player];
    place(watchman, 7, 16);
    expect(use(t, watchman, 'stakeout', { placeId: 'b_saloon' })).toMatchObject(ok);
    t.run(1100);
    t.m.openDoors.add('d_saloon');
    place(bandit, 7.5, 9.6);
    t.engine.input(bandit.id, { seq: 1, dx: 0, dy: -1 });
    t.run(1000);
    t.engine.input(bandit.id, { seq: 2, dx: 0, dy: 0 });
    t.run(41000);
    const e = has(t, watchman, 'stakeout')[0]!;
    expect(e.params['count']).toBe(1);
    expect(JSON.stringify(e.params)).toMatch(/look\./);
    expect(JSON.stringify(e.params)).not.toContain(bandit.name);
  });

  it('hunter: reads the sole of a trail and measures boots; the blacksmith breaks the link', () => {
    const t = duel('hunter', 'bandit', 'sheriff', 'priest', 'doctor');
    const [hunter, bandit] = t.p as [Player, Player];
    place(bandit, 12, 16);
    t.engine.input(bandit.id, { seq: 1, dx: 1, dy: 0 });
    t.run(2000);
    const sole = bandit.sole;
    expect(use(t, hunter, 'read_tracks')).toMatchObject(ok);
    t.engine.input(bandit.id, { seq: 2, dx: 0, dy: 0 });
    t.run(2700);
    expect(has(t, hunter, 'tracks')[0]!.params['sole']).toEqual({ key: `sole.${sole}` });
    // At least one other person wears the same pattern.
    expect(t.m.players.filter((p) => p.sole === sole).length).toBeGreaterThanOrEqual(2);
    place(bandit, 25, 33.2);
    touch(t, bandit, 'i_forge_blacksmith');
    t.run(1200);
    expect(bandit.sole).not.toBe(sole);
    place(bandit, 11, 14);
    expect(use(t, hunter, 'measure_boots', { playerId: bandit.id })).toMatchObject(ok);
    t.run(1700);
    expect(has(t, hunter, 'boots')[0]!.params['sole']).toEqual({ key: `sole.${bandit.sole}` });
  });

  it('bartender: names mostly real patrons of the house', () => {
    let real = 0;
    let total = 0;
    for (let i = 0; i < 30; i++) {
      const t = matchWith(['bartender', 'bandit', 'sheriff', 'priest', 'hunter'], { seed: `b${i}` });
      t.until('DAY');
      const [bartender, bandit] = t.p as [Player, Player];
      t.m.placeLog.push({ buildingId: 'b_saloon', playerId: bandit.id, dir: 'in', t: t.m.now - t.m.start, round: 1, phase: 'DAY', clock: '10:00' });
      expect(use(t, bartender, 'house_rumors', { placeId: 'a_saloon' })).toMatchObject(ok);
      t.run(8000);
      const text = JSON.stringify(has(t, bartender, 'house_rumors')[0]!.params['list']);
      if (text.includes(bandit.name)) real++;
      total += text.split('list.name').length - 1;
    }
    expect(real).toBe(30);
    expect(total).toBeGreaterThan(32);
    expect(total).toBeLessThan(50);
  });

  it('priest: a blessing stops frames, tails and theft, and the priest feels it', () => {
    const t = duel('forger', 'sheriff', 'priest', 'spy', 'hunter', 'thief', 'doctor', 'watchman');
    const [forger, sheriff, priest, spy, , thief] = t.p as [Player, Player, Player, Player, Player, Player];
    place(priest, 11, 15);
    place(spy, 13, 14);
    place(thief, 11, 13);
    use(t, priest, 'blessing', { playerId: sheriff.id });
    t.run(2200);
    use(t, forger, 'frame', { playerId: sheriff.id });
    use(t, spy, 'tail', { playerId: sheriff.id });
    use(t, thief, 'pickpocket', { playerId: sheriff.id });
    t.run(2200);
    expect(sheriff.framed).toBeNull();
    expect(spy.tailing).toBeNull();
    expect(sheriff.dollars).toBe(5);
    expect(told(t.engine.drain(), forger)).toContain('notify.blessed_against');
    expect(told(later(t, 61000), priest)).toContain('notify.blessing_held');
    expect(priest.deeds.get('ability_success')).toBe(1);
  });

  it('postman: letters carry no sender and the doorstep counts heads', () => {
    const t = duel('postman', 'sheriff', 'bandit', 'priest', 'hunter');
    const [postman, sheriff, bandit, priest] = t.p as [Player, Player, Player, Player];
    use(t, postman, 'anonymous_letter', { playerId: sheriff.id, text: 'Confie no padre.' });
    t.run(1400);
    const out = t.engine.drain();
    const letter = out.find((o) => o.event === 'chat:message')!;
    expect(letter.to).toEqual([sheriff.id]);
    expect(JSON.stringify(out.filter((o) => o.to.includes(sheriff.id)))).not.toContain(postman.id);
    place(bandit, 7, 6);
    place(priest, 8, 6);
    place(postman, 7.5, 10);
    use(t, postman, 'doorstep_check', { placeId: 'b_saloon' });
    t.run(1700);
    expect(has(t, postman, 'doorstep')[0]!.params['count']).toBe(2);
  });
});

describe('gang', () => {
  it('bandit: kills, leaves a body, noise and traces; vests hold once', () => {
    const t = duel('bandit', 'sheriff', 'hunter', 'priest', 'doctor');
    const [bandit, sheriff, hunter] = t.p as [Player, Player, Player];
    place(hunter, 10, 18);
    use(t, bandit, 'murder', { playerId: sheriff.id });
    t.run(1500);
    expect(sheriff.alive).toBe(false);
    expect(t.m.bodies).toHaveLength(1);
    expect(t.m.bodies[0]!.clues.length).toBeGreaterThan(0);
    expect(has(t, hunter, 'witness_clear')).toHaveLength(1);
    const u = duel('bandit', 'sheriff', 'hunter', 'priest', 'doctor');
    u.p[1]!.items.set('vest', 1);
    use(u, u.p[0]!, 'murder', { playerId: u.p[1]!.id });
    u.run(1500);
    expect(u.p[1]!.alive).toBe(true);
    expect(u.p[1]!.items.has('vest')).toBe(false);
  });

  it('the knife is inherited, allies are spared only when they know each other', () => {
    const t = duel('bandit', 'forger', 'hunter', 'priest', 'doctor', 'sheriff');
    const [bandit, forger] = t.p as [Player, Player];
    expect(use(t, bandit, 'murder', { playerId: forger.id })).toEqual(refused('error.target_ally'));
    t.m.settings.rules.gangKnowsAllies = false;
    expect(use(t, bandit, 'murder', { playerId: forger.id })).toMatchObject(ok);
    t.run(1500);
    expect(forger.alive).toBe(false);
    const u = matchWith(['spy', 'forger', 'hunter', 'priest', 'doctor', 'sheriff']);
    expect(u.p.filter((p) => p.abilities.some((a) => a.def.id === 'murder'))).toHaveLength(1);
  });

  it('forger: a rewritten piece looks exactly like a genuine one, and public ones cannot be touched', () => {
    const t = matchWith(['forger', 'sheriff', 'hunter', 'priest', 'doctor']);
    t.until('DAY');
    const [forger, sheriff, hunter] = t.p as [Player, Player, Player];
    const rec = makeEvidence(t.m, 'rumor_shady', forger.pos, { subject: sheriff });
    giveEvidence(t.m, forger, rec);
    t.engine.drain();
    expect(use(t, forger, 'tamper', { evidenceId: rec.id, playerId: hunter.id })).toMatchObject(ok);
    t.run(3700);
    const e = heldBy(t.m, forger)[0]!;
    expect(e).toMatchObject({ forged: true, subject: hunter.id, params: { name: hunter.name } });
    const wire = t.engine.drain().find((o) => o.event === 'evidence:found')!;
    expect(Object.keys(wire.payload as object).sort()).toEqual(['clock', 'id', 'origin', 'placeName', 'reliability', 'round', 'sharedBy', 'text', 'type', 'x', 'y']);
    expect(JSON.stringify(wire.payload)).not.toMatch(/forg|tamper/i);
    meet(t);
    expect(t.engine.command(forger.id, { type: 'share_evidence', data: { nonce: 'share-1', evidenceId: e.id } })).toMatchObject(ok);
    expect(heldBy(t.m, hunter).map((x) => x.id)).toContain(e.id);
    t.until('DAY');
    rested(t);
    expect(use(t, forger, 'tamper', { evidenceId: e.id })).toEqual(refused('error.evidence_public'));
  });

  it('thief: steals papers (the victim can no longer show them) and empties registers', () => {
    const t = duel('thief', 'sheriff', 'hunter', 'priest', 'doctor');
    const [thief, sheriff, hunter] = t.p as [Player, Player, Player];
    const rec = makeEvidence(t.m, 'rumor_shady', sheriff.pos, { subject: hunter });
    giveEvidence(t.m, sheriff, rec);
    use(t, thief, 'pickpocket', { playerId: sheriff.id });
    t.run(1500);
    expect(thief.evidence.has(rec.id)).toBe(true);
    expect(sheriff.evidence.has(rec.id)).toBe(false);
    const early = t.engine.drain();
    expect(told(early, sheriff)).not.toContain('notify.robbed');
    expect(early.some((o) => o.event === 'evidence:lost')).toBe(false);
    t.run(21000);
    const late = t.engine.drain();
    expect(told(late, sheriff)).toContain('notify.robbed');
    expect(late.filter((o) => o.event === 'evidence:lost')).toEqual([{ to: [sheriff.id], event: 'evidence:lost', payload: { id: rec.id } }]);
    place(thief, 37, 10);
    place(hunter, 35, 5.5);
    expect(use(t, thief, 'burgle', { placeId: 'b_hotel' })).toMatchObject(ok);
    t.run(4200);
    expect(touch(t, hunter, 'i_documents_hotel')).toEqual(refused('error.papers_missing'));
    // The break-in leaves a print for whoever searches the place.
    place(hunter, 37.4, 5.5);
    touch(t, hunter, 'i_search_hotel');
    t.run(1200);
    expect(has(t, hunter, 'break_in')[0]!.subject).toBe(thief.id);
  });

  it('spy: sees the target through walls and learns the stops', () => {
    const t = duel('spy', 'sheriff', 'hunter', 'priest', 'doctor');
    const [spy, sheriff] = t.p as [Player, Player];
    use(t, spy, 'tail', { playerId: sheriff.id });
    t.run(1100);
    place(sheriff, 7, 6);
    place(spy, 7, 14);
    expect(t.engine.snapshot(spy.id)!.actors.find((a) => a.id === sheriff.id)?.seen).toBe('clear');
    t.m.placeLog.push({ buildingId: 'b_clinic', playerId: sheriff.id, dir: 'in', t: t.m.now - t.m.start, round: 1, phase: 'NIGHT', clock: '22:00' });
    t.run(41000);
    expect(JSON.stringify(has(t, spy, 'tail')[0]!.params['list'])).toContain('clinic');
  });

  it('poisoner: sickness after a moment, death a minute later, medicine in between', () => {
    for (const cured of [true, false]) {
      const t = duel('poisoner', 'sheriff', 'hunter', 'priest', 'doctor', 'watchman');
      const [poisoner, sheriff] = t.p as [Player, Player];
      expect(use(t, poisoner, 'poison', { playerId: sheriff.id })).toMatchObject(ok);
      t.run(1500);
      expect(t.engine.startPayload(sheriff.id).self.statuses).toEqual([]);
      expect(told(later(t, 13000), sheriff)).toContain('notify.poisoned');
      expect(t.engine.startPayload(sheriff.id).self.statuses.map((s) => s.id)).toEqual(['poisoned']);
      if (cured) {
        place(sheriff, 45, 5.5);
        expect(touch(t, sheriff, 'i_medicine_clinic')).toMatchObject(ok);
        t.run(1200);
        expect(sheriff.poison).toBeNull();
      }
      t.run(51000);
      expect(sheriff.alive).toBe(cured);
    }
  });

  it('gunslinger: not in the first minute, loud, and the casing lies where the shot was fired', () => {
    const t = duel('gunslinger', 'sheriff', 'hunter', 'priest', 'doctor', 'watchman');
    const [gun, sheriff, hunter] = t.p as [Player, Player, Player];
    const fresh = matchWith(['gunslinger', 'sheriff', 'hunter', 'priest']);
    fresh.until('DAY');
    expect(use(fresh, fresh.p[0]!, 'long_shot', { playerId: fresh.p[1]!.id })).toEqual(refused('error.cooldown'));
    place(sheriff, 15.5, 14);
    t.engine.drain();
    expect(use(t, gun, 'long_shot', { playerId: sheriff.id })).toMatchObject(ok);
    t.run(1900);
    expect(sheriff.alive).toBe(false);
    const shot = t.engine.drain().filter((o) => o.event === 'game:cue' && o.payload.kind === 'gunshot');
    expect(new Set(shot.flatMap((o) => o.to)).size).toBe(6);
    const casing = t.m.clues.find((c) => c.evidence.template === 'scene_casing')!;
    expect(Math.hypot(casing.pos.x - gun.pos.x, casing.pos.y - gun.pos.y)).toBeLessThan(1.5);
    place(hunter, casing.pos.x, casing.pos.y);
    t.run(300);
    expect(has(t, hunter, 'scene_casing')).toHaveLength(1);
  });

  it('smuggler: hauls a body, hides it, and only a search brings it back', () => {
    const t = duel('bandit', 'sheriff', 'smuggler', 'priest', 'hunter', 'doctor', 'watchman');
    const [bandit, sheriff, smuggler, , hunter] = t.p as [Player, Player, Player, Player, Player];
    use(t, bandit, 'murder', { playerId: sheriff.id });
    t.run(1500);
    const body = t.m.bodies[0]!;
    place(smuggler, body.pos.x + 0.5, body.pos.y);
    expect(use(t, smuggler, 'haul_body', { bodyId: body.id })).toMatchObject(ok);
    t.run(1700);
    expect(body.carriedBy).toBe(smuggler.id);
    place(hunter, smuggler.pos.x, smuggler.pos.y + 3);
    expect(t.engine.snapshot(hunter.id)!.actors.find((a) => a.id === smuggler.id)?.carrying).toBe('body');
    place(hunter, 50, 42);
    place(smuggler, 38, 5.5);
    expect(touch(t, smuggler, 'i_hide_hotel')).toMatchObject(ok);
    expect(body.stashedIn).toBe('i_hide_hotel');
    place(smuggler, 50, 14);
    place(hunter, 38, 5.5);
    t.run(500);
    expect(t.engine.snapshot(hunter.id)!.bodies).toHaveLength(0);
    expect(body.found).toBe(false);
    touch(t, hunter, 'i_search_hotel');
    t.run(1200);
    expect(body.found).toBe(true);
    // Dropping by hand works too, and cuffs make the body fall.
    place(smuggler, body.pos.x, body.pos.y);
    rested(t);
    t.run(50);
    use(t, smuggler, 'haul_body', { bodyId: body.id });
    t.run(1700);
    expect(use(t, smuggler, 'drop_body')).toMatchObject(ok);
    expect(body.carriedBy).toBeNull();
    expect(use(t, smuggler, 'drop_body')).toEqual(refused('error.not_carrying'));
  });
});

describe('neutrals', () => {
  it('gambler: the ace works about six times in ten', () => {
    let saved = 0;
    for (let i = 0; i < 80; i++) {
      const t = matchWith(['bandit', 'gambler', 'hunter', 'priest', 'doctor'], { seed: `g${i}` });
      t.until('DAY');
      rested(t);
      const [bandit, gambler] = t.p as [Player, Player];
      use(t, gambler, 'ace_sleeve');
      t.run(5000);
      place(bandit, 10, 14);
      place(gambler, 11, 14);
      expect(use(t, bandit, 'murder', { playerId: gambler.id })).toMatchObject(ok);
      t.run(1500);
      if (gambler.alive) saved++;
    }
    expect(saved).toBeGreaterThan(32);
    expect(saved).toBeLessThan(64);
  });

  it('hired gun: only the contract, and the kill is the win; other deaths move the contract on', () => {
    const t = duel('hired_gun', 'sheriff', 'hunter', 'priest', 'bandit', 'doctor');
    const [gun, sheriff, hunter] = t.p as [Player, Player, Player];
    gun.goal.targetId = sheriff.id;
    place(hunter, 10, 15);
    t.run(50);
    expect(use(t, gun, 'contract', { playerId: hunter.id })).toEqual(refused('error.not_your_contract'));
    expect(use(t, gun, 'contract', { playerId: sheriff.id })).toMatchObject(ok);
    t.run(1700);
    expect(gun.goal.done).toBe(true);
    const u = matchWith(['hired_gun', 'sheriff', 'hunter', 'priest', 'bandit', 'doctor']);
    u.p[0]!.goal.targetId = u.p[1]!.id;
    u.p[1]!.alive = false;
    refreshTargets(u.m);
    expect(u.p[0]!.goal.targetId).not.toBe(u.p[1]!.id);
    expect(u.p[0]!.goal.targetId).not.toBeNull();
  });

  it('bounty hunter: the right capture wins, a wrong one only makes an enemy', () => {
    const t = duel('bounty_hunter', 'bandit', 'hunter', 'priest', 'doctor');
    const [bounty, bandit, hunter] = t.p as [Player, Player, Player];
    bounty.goal.targetId = bandit.id;
    place(hunter, 10, 15);
    use(t, bounty, 'capture', { playerId: hunter.id });
    t.run(2700);
    expect(bounty.goal.done).toBe(false);
    expect(hunter.detainedUntil).toBeGreaterThan(t.m.now);
    t.until('DAY');
    t.run(31000);
    place(bounty, 10, 14);
    place(bandit, 11, 14);
    expect(use(t, bounty, 'capture', { playerId: bandit.id })).toMatchObject(ok);
    t.run(2700);
    expect(bounty.goal.done).toBe(true);
  });

  it('con artist: whispers a rumour about one person into the ear of another', () => {
    const t = duel('con_artist', 'sheriff', 'hunter', 'priest', 'bandit');
    const [con, sheriff, hunter] = t.p as [Player, Player, Player];
    expect(use(t, con, 'whisper', { playerId: sheriff.id, secondPlayerId: con.id })).toEqual(refused('error.pick_second'));
    expect(use(t, con, 'whisper', { playerId: sheriff.id, secondPlayerId: hunter.id })).toMatchObject(ok);
    t.run(2200);
    const e = heldBy(t.m, sheriff).find((x) => x.template.startsWith('whisper'))!;
    expect(e.params['name']).toBe(hunter.name);
    expect(t.engine.startPayload(sheriff.id).evidence.find((x) => x.id === e.id)?.origin.key).toBe('origin.gossip');
  });

  it('survivor: the reinforced vest holds, twice per match', () => {
    const t = duel('bandit', 'survivor', 'hunter', 'priest', 'doctor');
    const [bandit, survivor] = t.p as [Player, Player];
    use(t, survivor, 'hunker_down');
    t.run(1300);
    expect(t.engine.startPayload(survivor.id).self.statuses.map((s) => s.id)).toContain('protected');
    use(t, bandit, 'murder', { playerId: survivor.id });
    t.run(1500);
    expect(survivor.alive).toBe(true);
    survivor.abilities[0]!.usedMatch = 2;
    survivor.abilities[0]!.readyAt = 0;
    expect(use(t, survivor, 'hunker_down')).toEqual(refused('error.no_uses_match'));
  });

  it('grave robber: one relic per body, two different dead to win', () => {
    const t = duel('bandit', 'sheriff', 'grave_robber', 'priest', 'hunter', 'doctor', 'watchman');
    const [bandit, sheriff, robber] = t.p as [Player, Player, Player];
    use(t, bandit, 'murder', { playerId: sheriff.id });
    t.run(1500);
    const body = t.m.bodies[0]!;
    place(robber, body.pos.x, body.pos.y + 0.5);
    use(t, robber, 'plunder', { bodyId: body.id });
    t.run(3700);
    expect(robber.goal.progress).toBe(1);
    rested(t);
    expect(use(t, robber, 'plunder', { bodyId: body.id })).toEqual(refused('error.nothing_left'));
    // Digging at the cemetery also counts, one grave a round.
    t.m.bodies.push({ ...body, id: 'b_old', relicTaken: false, stage: 'gone' });
    place(robber, 54, 21);
    robber.errands = [];
    touch(t, robber, 'i_grave');
    t.run(1200);
    expect(robber.goal.done).toBe(true);
  });
});
