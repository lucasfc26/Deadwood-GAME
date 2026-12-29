import { COMPOSITION_TABLE, ROLES, ROLES_BY_ID, defaultSettings } from '@deadwood/game-data';
import { GAME_MODES, Rng, type RoleId } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { assignRoles, checkSettings, validateSettings } from './roster.js';

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);

describe('role distribution', () => {
  it.each([4, 5, 6, 7, 8, 9, 10, 11, 12])('follows the table for %i players over 240 seeds', (n) => {
    const settings = defaultSettings('story');
    const seats = new Set<string>();
    for (let s = 0; s < 240; s++) {
      const dealt = assignRoles(settings, ids(n), new Rng(`seed-${s}`));
      const roles = [...dealt.values()].map((id) => ROLES_BY_ID[id]);
      expect(dealt.size).toBe(n);
      const c = COMPOSITION_TABLE[n]!;
      expect(roles.filter((r) => r.faction === 'TOWN')).toHaveLength(c.town);
      expect(roles.filter((r) => r.faction === 'GANG')).toHaveLength(c.gang);
      expect(roles.filter((r) => r.faction === 'NEUTRAL')).toHaveLength(c.neutral);
      expect(roles.some((r) => r.faction === 'GANG' && r.tags.includes('killing'))).toBe(true);
      const unique = roles.filter((r) => r.unique).map((r) => r.id);
      expect(new Set(unique).size).toBe(unique.length);
      for (const r of roles) expect(n).toBeGreaterThanOrEqual(r.win.params?.['minPlayers'] ?? 0);
      seats.add([...dealt].find(([, id]) => ROLES_BY_ID[id].faction === 'GANG')![0]);
    }
    // No seat is safe from being an outlaw.
    expect(seats.size).toBe(n);
  });

  it('deals every role sooner or later, in every mode', () => {
    for (const mode of GAME_MODES) {
      const settings = defaultSettings(mode);
      const seen = new Set<RoleId>();
      for (let s = 0; s < 400; s++) for (const r of assignRoles(settings, ids(12), new Rng(`${mode}${s}`)).values()) seen.add(r);
      expect([...seen].sort()).toEqual([...settings.enabledRoles].sort());
    }
    expect(ROLES).toHaveLength(23);
  });

  it('is deterministic', () => {
    const s = defaultSettings();
    expect([...assignRoles(s, ids(9), new Rng('x'))]).toEqual([...assignRoles(s, ids(9), new Rng('x'))]);
    expect([...assignRoles(s, ids(9), new Rng('x'))]).not.toEqual([...assignRoles(s, ids(9), new Rng('y'))]);
  });

  it('plays with only the first six roles', () => {
    const s = defaultSettings();
    s.enabledRoles = ['sheriff', 'doctor', 'detective', 'bandit', 'forger', 'survivor'];
    for (let n = 4; n <= 9; n++) expect([...assignRoles(s, ids(n), new Rng('six')).values()]).toHaveLength(n);
    // Three outlaws do not fit in two unique roles.
    expect(validateSettings(s, 10).map((e) => e.key)).toEqual(['settings.few_roles_GANG']);
  });
});

describe('roles chosen by hand', () => {
  it('always deals what the host asked for, and draws the rest', () => {
    const s = { ...defaultSettings('custom'), composition: { town: 5, gang: 2, neutral: 1 }, certainRoles: { gunslinger: 1, doctor: 1, sheriff: 1 } as const };
    expect(validateSettings(s, 8)).toEqual([]);
    const others = new Set<RoleId>();
    for (let k = 0; k < 100; k++) {
      const roles = [...assignRoles(s, ids(8), new Rng(`c${k}`)).values()];
      for (const r of ['gunslinger', 'doctor', 'sheriff'] as const) expect(roles.filter((x) => x === r)).toHaveLength(1);
      expect(roles.filter((r) => ROLES_BY_ID[r].faction === 'GANG')).toHaveLength(2);
      expect(roles.filter((r) => ROLES_BY_ID[r].faction === 'NEUTRAL')).toHaveLength(1);
      for (const r of roles) others.add(r);
    }
    expect(others.size).toBeGreaterThan(8);
  });
  it('lets the town absorb whoever joins or leaves', () => {
    const s = { ...defaultSettings('custom'), composition: { town: 5, gang: 2, neutral: 1 } };
    for (const n of [6, 8, 12]) {
      const roles = [...assignRoles(s, ids(n), new Rng('j')).values()].map((r) => ROLES_BY_ID[r].faction);
      expect(roles.filter((f) => f === 'TOWN')).toHaveLength(n - 3);
    }
  });
});

describe('settings validation', () => {
  it('accepts every preset for every size', () => {
    for (const mode of GAME_MODES) for (let n = 4; n <= 12; n++) expect(validateSettings(defaultSettings(mode), n)).toEqual([]);
  });
  it.each([
    ['settings.players', 3, {}],
    ['settings.many_certain_GANG', 6, { composition: { town: 4, gang: 1, neutral: 1 }, certainRoles: { bandit: 1, forger: 1 } }],
    ['settings.certain_disabled', 6, { enabledRoles: ROLES.map((r) => r.id).filter((r) => r !== 'doctor'), certainRoles: { doctor: 1 } }],
    ['settings.no_killer', 6, { certainRoles: { forger: 1 } }],
    ['settings.no_town', 4, { composition: { town: 1, gang: 1, neutral: 3 } }],
    ['settings.gang_parity', 6, { composition: { town: 2, gang: 3, neutral: 1 } }],
    ['settings.no_killer', 5, { enabledRoles: ['sheriff', 'doctor', 'detective', 'forger', 'survivor'] as RoleId[] }],
    ['settings.few_roles_NEUTRAL', 5, { enabledRoles: ['sheriff', 'doctor', 'detective', 'bandit', 'grave_robber'] as RoleId[] }],
    ['settings.capacity', 8, { maxPlayers: 6 }],
  ])('reports %s', (key, players, change) => {
    const s = { ...defaultSettings(), ...change };
    expect(checkSettings(s, players).map((e) => e.key)).toContain(key);
    if (key !== 'settings.players') expect(() => assignRoles(s, ids(players), new Rng('z'))).toThrow();
  });
});
