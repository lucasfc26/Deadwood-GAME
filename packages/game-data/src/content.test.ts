import { GAME_MODES, INTERACT_KINDS, PHASES, PLACE_KINDS, ROLE_IDS, TOWN_EVENT_IDS, WEATHERS } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS, CONTENT_PT_BR, COSMETICS, DAILY_CHALLENGES, ERRAND_DEFS, EVIDENCE_TEMPLATES, FACTION_DEFS, METRICS, PLACEHOLDER, REWARD_RULES, ROLES, ROLES_BY_ID,
  TOWN_EVENTS, defaultSettings, formatContent, levelForXp, metricsOf, xpForLevel,
} from './index.js';

const has = (key: string): boolean => (CONTENT_PT_BR[key] ?? '').trim().length > 0;

describe('content dictionary', () => {
  it('has a text for every key the data refers to', () => {
    const keys = [
      ...ROLES.flatMap((r) => [r.nameKey, r.descKey, r.tipKey, ...r.abilities.flatMap((a) => [a.nameKey, a.descKey])]),
      ...Object.values(FACTION_DEFS).flatMap((f) => [f.nameKey, f.descKey]),
      ...COSMETICS.map((c) => c.nameKey),
      ...ACHIEVEMENTS.flatMap((a) => [a.nameKey, a.descKey]),
      ...DAILY_CHALLENGES.map((c) => c.textKey),
      ...Object.values(REWARD_RULES).map((r) => r.textKey),
      ...TOWN_EVENTS.flatMap((e) => [e.nameKey, e.descKey, `news.event_${e.id}`]),
      ...ERRAND_DEFS.map((e) => `errand.${e.id}`),
      ...Object.entries(EVIDENCE_TEMPLATES).flatMap(([id, t]) => [`evidence.${id}`, `origin.${t.origin}`]),
      ...INTERACT_KINDS.map((k) => `interact.${k}`),
      ...PLACE_KINDS.map((k) => `place.${k}`),
      ...WEATHERS.map((w) => `weather.${w}`),
      ...PHASES.map((p) => `phase.${p}`),
      ...Array.from({ length: 12 }, (_, i) => `lore.story.${i + 1}`),
    ];
    expect(keys.filter((k) => !has(k))).toEqual([]);
  });

  it('mentions in each evidence text exactly the traits that a forger would rewrite', () => {
    const param = { name: '{name}', look: '{look}', cloth: '{cloth}', sole: '{sole}' } as const;
    // The body of a tracks report names a sole; stakeouts and rumours carry their people inside {list}.
    for (const [id, t] of Object.entries(EVIDENCE_TEMPLATES)) {
      const text = CONTENT_PT_BR[`evidence.${id}`]!;
      for (const aspect of Object.keys(param) as (keyof typeof param)[]) expect([id, aspect, text.includes(param[aspect])]).toEqual([id, aspect, (t.about as readonly string[]).includes(aspect)]);
    }
  });

  it('has balanced braces and no leftovers', () => {
    for (const [k, v] of Object.entries(CONTENT_PT_BR)) {
      expect([k, v.replace(PLACEHOLDER, '').search(/[{}]/)]).toEqual([k, -1]);
      expect(v).not.toMatch(/\bTODO\b|undefined|\s{2,}/);
    }
    expect(formatContent({ key: 'errand.at', params: { verb: { key: 'interact.pray' }, place: 'Igreja' } })).toBe('Rezar em: Igreja');
  });

  it('contracts prepositions with generated place names and agrees in number', () => {
    const found = (place: string) => formatContent({ key: 'timeline.body_found', params: { name: 'Zeca', victim: 'Dita', place } });
    expect(found('Praça da Forca')).toBe('Zeca encontrou o corpo de Dita na Praça da Forca');
    expect(found('Banco Boa-Fé')).toMatch(/ no Banco Boa-Fé$/);
    expect(found('Arredores do Norte')).toMatch(/ nos Arredores do Norte$/);
    expect(found('Vila Seca')).toMatch(/ em Vila Seca$/);
    expect(formatContent({ key: 'headline.death_3', params: { place: 'Rua do Duelo' } })).toMatch(/^CRIME NAS BANDAS DA Rua do Duelo!/);
    const robbed = (place: string) => formatContent({ key: 'timeline.burgled', params: { name: 'Zeca', place } });
    expect([robbed('Armazém Fino'), robbed('Clínica Boa'), robbed('Vila Seca')]).toEqual(['Zeca arrombou o Armazém Fino', 'Zeca arrombou a Clínica Boa', 'Zeca arrombou Vila Seca']);
    const cash = (dollars: number) => formatContent({ key: 'notify.found_dollars', params: { dollars } });
    expect([cash(1), cash(3)]).toEqual(['Dinheiro esquecido: 1 dólar.', 'Dinheiro esquecido: 3 dólares.']);
  });
});

describe('camera of the room', () => {
  it('is the same distance for everybody unless the host says otherwise', () => {
    for (const mode of GAME_MODES) expect(defaultSettings(mode).camera).toEqual({ view: 'iso', zoom: 1 });
  });
  it('is a fresh copy each time', () => {
    defaultSettings().camera.view = 'first';
    expect(defaultSettings().camera.view).toBe('iso');
  });
});

describe('data', () => {
  it('covers all roles and events', () => {
    expect(ROLES.map((r) => r.id).sort()).toEqual([...ROLE_IDS].sort());
    expect(ROLES_BY_ID.sheriff.faction).toBe('TOWN');
    expect(TOWN_EVENTS.map((e) => e.id).sort()).toEqual([...TOWN_EVENT_IDS].sort());
    const abilities = ROLES.flatMap((r) => r.abilities.map((a) => a.id));
    expect(new Set(abilities).size).toBe(abilities.length);
  });
  it('levels grow monotonically and achievements use known metrics', () => {
    for (let l = 1; l < 60; l++) {
      expect(xpForLevel(l + 1)).toBeGreaterThan(xpForLevel(l));
      expect(levelForXp(xpForLevel(l))).toBe(l);
      expect(levelForXp(xpForLevel(l + 1) - 1)).toBe(l);
    }
    for (const a of [...ACHIEVEMENTS, ...DAILY_CHALLENGES]) expect(METRICS).toContain(a.metric);
  });
  it('turns a match into metric deltas', () => {
    const line = (key: string, count: number) => ({ text: { key, params: { count } } });
    expect(metricsOf({
      role: 'sheriff', faction: 'TOWN', survived: true, won: true, objectives: [{ kind: 'role', done: true }],
      rewards: { dollars: 70, breakdown: [line('reward.errand', 3), line('reward.right_vote', 1)] },
    }, 12)).toMatchObject({ matches: 1, wins: 1, wins_town: 1, wins_gang: 0, errands: 3, right_votes: 1, ability_successes: 0, objectives: 1, full_house: 1, dollars: 70 });
  });
});
