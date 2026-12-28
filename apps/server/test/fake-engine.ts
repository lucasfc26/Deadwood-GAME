import { createWorld, generateTown, type AuditEntry, type MatchCommand, type MatchEngine, type MatchOptions, type Outbound, type World } from '@deadwood/game-core';
import type { Ack, GameResult, GameStart, MoveInput, PhaseInfo, PublicPlayer, SelfState, Snapshot } from '@deadwood/protocol';
import { SIM, type RoleId } from '@deadwood/shared';
import type { EngineFactory } from '../src/game/engine.js';

/**
 * A few scripted seconds of match, for tests about the server rather than about the rules: public seats, private roles,
 * one piece of evidence, votes, and an end after `ticks` steps.
 */
export class FakeEngine implements MatchEngine {
  finished = false;
  readonly commands: { playerId: string; command: MatchCommand }[] = [];
  readonly connected = new Map<string, boolean>();
  readonly inputs = new Map<string, MoveInput>();
  failing = false;
  private tickCount = 0;
  private out: Outbound[] = [];
  private log: AuditEntry[] = [];

  constructor(readonly opts: MatchOptions, private readonly ticks: number) {}

  private town: World | null = null;
  get world(): World {
    return (this.town ??= createWorld(generateTown(this.opts.townSeed)));
  }
  get id(): string {
    return this.opts.id;
  }
  roleOf(id: string): RoleId {
    return this.opts.players[0]?.id === id ? 'bandit' : 'sheriff';
  }
  input(playerId: string, input: MoveInput): void {
    this.inputs.set(playerId, input);
  }
  command(playerId: string, command: MatchCommand): Ack {
    this.commands.push({ playerId, command });
    this.log.push({ t: this.tickCount * SIM.TICK_MS, round: 1, type: command.type, actor: playerId, target: null, data: {} });
    return { ok: true };
  }
  setConnected(playerId: string, connected: boolean): void {
    this.connected.set(playerId, connected);
  }
  tick(): void {
    if (this.failing) throw new Error('scripted failure');
    this.tickCount += 1;
    if (this.tickCount === 5) {
      const to = this.opts.players.slice(0, 2).map((p) => p.id);
      this.out.push({
        to, event: 'evidence:found',
        payload: { id: 'ev1', type: 'blood', origin: { key: 'o' }, text: { key: 't' }, round: 1, clock: '10:00', placeName: 'Saloon', x: 1, y: 1, reliability: 0.7, sharedBy: null },
      });
    }
    if (this.tickCount >= this.ticks) this.finished = true;
  }
  drain(): Outbound[] {
    const out = this.out;
    this.out = [];
    return out;
  }
  drainAudit(): AuditEntry[] {
    const log = this.log;
    this.log = [];
    return log;
  }
  whereIs(): { x: number; y: number; level: 0 } {
    return { x: 1, y: 1, level: 0 };
  }
  snapshot(playerId: string): Snapshot {
    return {
      tick: this.tickCount, t: this.opts.now + this.tickCount * SIM.TICK_MS, ack: this.inputs.get(playerId)?.seq ?? 0,
      you: { x: 1, y: 1, level: 0, facing: 0, anim: 'idle', frozen: false, busyUntil: 0 }, actors: [], bodies: [], openDoors: [], sight: 17,
    };
  }
  private players(): PublicPlayer[] {
    return this.opts.players.map((p) => ({ ...p, color: '#fff', alive: true, connected: true, role: null }));
  }
  private self(id: string): SelfState {
    return { role: this.roleOf(id), faction: 'TOWN', alive: true, allies: [], objectives: [], abilities: [], statuses: [], inventory: [] };
  }
  startPayload(playerId: string): GameStart {
    return {
      matchId: this.id, townSeed: this.opts.townSeed, settings: this.opts.settings, players: this.players(), you: playerId,
      phase: this.phase(), self: this.self(playerId), evidence: [], chat: [], trial: null,
    };
  }
  phase(): PhaseInfo {
    return { phase: 'DAY', round: 1, startedAt: 0, endsAt: 0, serverNow: 0, weather: 'clear', events: [], darkBuildings: [] };
  }
  result(): GameResult | null {
    if (!this.finished) return null;
    return {
      matchId: this.id, winners: { factions: ['TOWN'], players: this.opts.players.map((p) => p.id), reason: { key: 'win' } },
      players: this.opts.players.map((p) => ({
        id: p.id, name: p.name, role: this.roleOf(p.id), faction: 'TOWN', survived: true, won: true, objectives: [],
        rewards: { dollars: 35, xp: 130, breakdown: [{ text: { key: 'reward.errand', params: { count: 2 } }, dollars: 35, xp: 130 }] },
      })),
      timeline: [{ round: 1, phase: 'DAY', clock: '10:00', t: 100, text: { key: 'x' }, actors: [], x: 1, y: 1, importance: 1 }],
      replay: { stepMs: 500, phases: [], tracks: {} }, secretSeed: this.opts.secretSeed,
    };
  }
}

export interface FakeFactory extends EngineFactory {
  readonly made: FakeEngine[];
}
export function fakeEngine(ticks = 1_000_000): FakeFactory {
  const made: FakeEngine[] = [];
  return {
    made,
    create: (opts) => {
      const engine = new FakeEngine(opts, ticks);
      made.push(engine);
      return engine;
    },
    validate: (settings) => (settings.enabledRoles.length < 2 ? [{ key: 'settings.not_enough_roles' }] : []),
    townName: () => 'Deadwood',
  };
}
