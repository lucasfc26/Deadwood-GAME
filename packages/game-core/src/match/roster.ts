import { ABILITIES_BY_ID, FACTION_DEFS, ROLES, ROLES_BY_ID, compositionFor, type ContentKey } from '@deadwood/game-data';
import {
  FACTIONS, Rng, SIM, type AbilityDef, type Composition, type FactionId, type MatchSettings, type PlayerId, type RoleDef, type RoleId,
} from '@deadwood/shared';
import type { ValidateSettings } from '../contracts.js';
import { audit, living, msg, notify } from './core.js';
import type { AbilityRuntime, Match } from './state.js';

/** Who gets which role, and whether the host's settings can produce a playable match at all. */

type Problem = { key: ContentKey; params?: Record<string, string | number> };

const minPlayers = (r: RoleDef): number => r.win.params?.['minPlayers'] ?? 0;
const pool = (settings: MatchSettings, faction: FactionId, players: number): RoleDef[] =>
  ROLES.filter((r) => r.faction === faction && settings.enabledRoles.includes(r.id) && players >= minPlayers(r));

/** How many seats a set of roles can fill: unique ones count once, any repeatable one fills the rest. */
const capacity = (roles: RoleDef[]): number => (roles.some((r) => !r.unique) ? Infinity : roles.length);

const COUNT_OF: Record<FactionId, keyof Composition> = { TOWN: 'town', GANG: 'gang', NEUTRAL: 'neutral' };

export function checkSettings(settings: MatchSettings, players: number): Problem[] {
  const out: Problem[] = [];
  if (players < SIM.MIN_PLAYERS || players > SIM.MAX_PLAYERS) {
    return [{ key: 'settings.players', params: { min: SIM.MIN_PLAYERS, max: SIM.MAX_PLAYERS } }];
  }
  if (players > settings.maxPlayers) out.push({ key: 'settings.capacity', params: { max: settings.maxPlayers } });
  const c = compositionFor(settings, players);
  if (!c) return [...out, { key: 'settings.composition_missing', params: { players } }];
  const total = c.town + c.gang + c.neutral;
  if (total !== players) out.push({ key: 'settings.composition_total', params: { total, players } });
  if (c.gang < 1) out.push({ key: 'settings.no_gang' });
  if (c.town < 1) out.push({ key: 'settings.no_town' });
  // With parity on the first morning the gang would win before anyone could act.
  if (c.gang >= c.town + c.neutral) out.push({ key: 'settings.gang_parity' });
  for (const f of FACTIONS) {
    const need = c[COUNT_OF[f]];
    const roles = pool(settings, f, players);
    const have = capacity(roles);
    if (need > have) out.push({ key: `settings.few_roles_${f}`, params: { need, have } });
  }
  if (c.gang >= 1 && !pool(settings, 'GANG', players).some((r) => r.tags.includes('killing'))) out.push({ key: 'settings.no_killer' });
  if (settings.events.frequency < 0 || settings.events.frequency > 1) out.push({ key: 'settings.frequency' });
  if (Object.values(settings.durations).some((s) => !Number.isFinite(s) || s <= 0)) out.push({ key: 'settings.durations' });
  if (settings.rules.maxRounds < 3) out.push({ key: 'settings.max_rounds' });
  return out;
}
export const validateSettings: ValidateSettings = (settings, playerCount) => checkSettings(settings, playerCount);

/** Below this many outlaws a second killer would empty a small town before its second trial. */
const TWO_KILLERS_FROM = 3;

function draw(rng: Rng, roles: RoleDef[], count: number, flat: boolean, first: RoleDef | null): RoleDef[] {
  const out: RoleDef[] = first ? [first] : [];
  while (out.length < count) {
    // Variety first: a repeatable role only comes back when every other option is taken.
    const unused = roles.filter((r) => !out.includes(r));
    const options = unused.length > 0 ? unused : roles.filter((r) => !r.unique);
    if (options.length === 0) throw new Error('assignRoles: impossible composition');
    out.push(rng.weighted(options, (r) => (flat ? 1 : r.weight)));
  }
  return out;
}

/** Deterministic for a given rng. Throws when the settings cannot be satisfied (see validateSettings). */
export function assignRoles(settings: MatchSettings, players: readonly PlayerId[], rng: Rng): Map<PlayerId, RoleId> {
  const c = compositionFor(settings, players.length);
  const problems = checkSettings(settings, players.length);
  if (!c || problems.length > 0) throw new Error(`Impossible match settings: ${problems.map((p) => p.key).join(', ')}`);
  const flat = settings.mode === 'chaos';
  const gang = pool(settings, 'GANG', players.length);
  const killer = rng.weighted(gang.filter((r) => r.tags.includes('killing')), (r) => (flat ? 1 : r.weight));
  const calm = gang.filter((r) => !r.tags.includes('killing'));
  const accomplices = !flat && c.gang < TWO_KILLERS_FROM && capacity(calm) >= c.gang - 1 ? calm : gang;
  const roles = [
    ...draw(rng, pool(settings, 'TOWN', players.length), c.town, flat, null),
    ...draw(rng, accomplices, c.gang, flat, killer),
    ...draw(rng, pool(settings, 'NEUTRAL', players.length), c.neutral, flat, null),
  ];
  const seats = rng.shuffle(players);
  return new Map(seats.map((id, i) => [id, (roles[i] as RoleDef).id]));
}

export const runtimeOf = (def: AbilityDef): AbilityRuntime => ({ def, readyAt: 0, usedPhase: 0, usedMatch: 0 });

/** The gang's knife always has an owner: when its bearer dies, another member finds it under the pillow. */
export function ensureHeirloom(m: Match): void {
  for (const f of FACTIONS) {
    const id = FACTION_DEFS[f].heirloomAbility;
    const def = id ? ABILITIES_BY_ID.get(id) : undefined;
    if (!def) continue;
    const members = living(m).filter((p) => p.faction === f);
    if (members.length === 0 || members.some((p) => p.abilities.some((a) => a.def.id === def.id))) continue;
    const heir = [...members].sort((a, b) => Number(b.role.tags.includes('killing')) - Number(a.role.tags.includes('killing')) || a.seat - b.seat)[0];
    if (!heir) continue;
    const rt = runtimeOf(def);
    // It cannot strike twice in the same night just because it changed hands.
    if (m.phase === 'NIGHT') rt.readyAt = Math.max(m.now + 15000, m.players.reduce((t, p) => Math.max(t, p.abilities.find((a) => a.def.id === def.id && a.usedPhase > 0) ? m.phaseEndsAt : 0), 0));
    heir.abilities.push(rt);
    heir.selfDirty = true;
    audit(m, 'heirloom', heir.id, null, { ability: def.id });
    if (m.phase !== 'LOBBY') notify(m, heir, 'mystery', msg('notify.heirloom'), { private: true, icon: 'knife' });
  }
}
