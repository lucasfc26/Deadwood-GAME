import { ROLES, defaultSettings, randomAppearance } from '@deadwood/game-data';
import { Rng, type GameMode } from '@deadwood/shared';
import type { World } from '../../contracts.js';
import { createWorld, generateTown } from '../../world/index.js';
import { DeadwoodMatch } from '../engine.js';
import { playOut, type SimHooks } from './agents.js';
import { FAST, T0, fixtureWorld } from './fixture.js';

/**
 * Balance simulation, run by hand after `tsc -b packages/game-core`:
 *   node packages/game-core/dist/match/testing/balance.js [matches per size] [mode] [fixture]
 * The agents are nearly random, so this only catches gross imbalance, roles that never win and matches that never end.
 */
declare const console: { log(...args: unknown[]): void };
declare const process: { argv: string[] };

type Hooks = Omit<SimHooks, 'onTick'> & { onStart?(e: DeadwoodMatch): void; onTick?(e: DeadwoodMatch, now: number): void };
export function simulate(seed: string, players: number, mode: GameMode, hooks: Hooks = {}, frequency?: number, world: World = fixtureWorld()): { engine: DeadwoodMatch; agents: ReturnType<typeof playOut> } {
  const settings = defaultSettings(mode);
  settings.durations = { ...FAST };
  if (frequency !== undefined) settings.events.frequency = frequency;
  const rng = new Rng(seed);
  const people = Array.from({ length: players }, (_, i) => ({ id: `pid${i}x${rng.int(1000, 9999)}`, name: `Fulano${i}`, appearance: randomAppearance(rng) }));
  const engine = new DeadwoodMatch({ id: seed, townSeed: 'town', secretSeed: `s3cr3t-${seed}`, settings, players: people, now: T0 }, world);
  hooks.onStart?.(engine);
  return { engine, agents: playOut(engine, world, people.map((p) => p.id), rng, T0, { ...hooks, onTick: (now) => hooks.onTick?.(engine, now) }) };
}

function main(): void {
  const matches = Number(process.argv[2] ?? 30);
  const mode = (process.argv[3] ?? 'story') as GameMode;
  // Six generated towns by default; "fixture" plays on the small test map.
  const worlds = process.argv[4] === 'fixture' ? [fixtureWorld()] : Array.from({ length: 6 }, (_, i) => createWorld(generateTown(`balance-${i}`)));
  const roles = new Map(ROLES.map((r) => [r.id as string, { played: 0, won: 0, deeds: 0 }]));
  const errors = new Map<string, number>();
  const totals = { TOWN: 0, GANG: 0, none: 0, neutral: 0, neutralSeats: 0 };
  console.log('players  town%  gang%  none%  neutral seats won%  rounds  kills/match  condemned  outlaws condemned%');
  for (let n = 4; n <= 12; n++) {
    const row = { TOWN: 0, GANG: 0, none: 0, neutral: 0, neutralSeats: 0, rounds: 0, kills: 0, condemned: 0, right: 0 };
    for (let i = 0; i < matches; i++) {
      const { engine, agents } = simulate(`${mode}-${n}-${i}`, n, mode, {}, undefined, worlds[i % worlds.length]);
      const r = engine.result();
      if (!r) throw new Error(`Match ${n}-${i} never finished`);
      const f = r.winners.factions[0];
      if (f === 'TOWN' || f === 'GANG') row[f]++;
      else row.none++;
      row.rounds += engine.phase().round;
      for (const e of r.timeline) {
        if (/^timeline\.kill_/.test(e.text.key)) row.kills++;
        if (e.text.key === 'timeline.condemned') {
          row.condemned++;
          if (r.players.find((p) => p.id === e.actors[0])?.faction === 'GANG') row.right++;
        }
      }
      for (const p of r.players) {
        const s = roles.get(p.role)!;
        s.played++;
        if (p.won) s.won++;
        s.deeds += engine.state.byId.get(p.id)?.deeds.get('ability_success') ?? 0;
        if (p.faction === 'NEUTRAL') {
          row.neutralSeats++;
          if (p.won) row.neutral++;
        }
      }
      for (const a of agents) for (const e of a.errors) errors.set(e, (errors.get(e) ?? 0) + 1);
    }
    const pct = (v: number, of: number): string => `${((100 * v) / Math.max(1, of)).toFixed(0)}`.padStart(5);
    console.log(`${String(n).padStart(7)} ${pct(row.TOWN, matches)}  ${pct(row.GANG, matches)}  ${pct(row.none, matches)}  ${pct(row.neutral, row.neutralSeats).padStart(18)}  ${(row.rounds / matches).toFixed(1).padStart(6)}  ${(row.kills / matches).toFixed(1).padStart(11)}  ${(row.condemned / matches).toFixed(1).padStart(9)}  ${pct(row.right, row.condemned)}`);
    for (const k of ['TOWN', 'GANG', 'none', 'neutral', 'neutralSeats'] as const) totals[k] += row[k];
  }
  const all = matches * 9;
  console.log(`total: town ${((100 * totals.TOWN) / all).toFixed(1)}%  gang ${((100 * totals.GANG) / all).toFixed(1)}%  none ${((100 * totals.none) / all).toFixed(1)}%  neutral seats ${((100 * totals.neutral) / Math.max(1, totals.neutralSeats)).toFixed(1)}%`);
  console.log([...roles].map(([id, s]) => `${id}: played ${s.played}, won ${((100 * s.won) / Math.max(1, s.played)).toFixed(0)}%, deeds/match ${(s.deeds / Math.max(1, s.played)).toFixed(1)}`).join('\n'));
  console.log('refusals:', [...errors].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' '));
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('match/testing/balance.js')) main();
