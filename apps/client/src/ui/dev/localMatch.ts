import type { ServerEvent, ServerEvents, Snapshot } from '@deadwood/protocol';
import { createWorld, generateTown, type MatchCommand, type World } from '@deadwood/game-core';
import { Rng, type MatchSettings, type RoleId } from '@deadwood/shared';
// The Rules team's scripted players: dev only, never reachable from index.html.
import { DeadwoodMatch } from '../../../../../packages/game-core/src/match/engine';
import { Agent } from '../../../../../packages/game-core/src/match/agent';

export type Emit = <E extends ServerEvent>(event: E, payload: ServerEvents[E]) => void;
export interface LocalMatchOptions {
  townSeed: string;
  settings: MatchSettings;
  players: { id: string; name: string; appearance: ConstructorParameters<typeof DeadwoodMatch>[0]['players'][number]['appearance'] }[];
  you: string;
  role?: RoleId | undefined;
  seed: string;
}

/** The real rules engine playing in this tab, with bots in every other seat. */
export class LocalMatch {
  readonly engine: DeadwoodMatch;
  now: number;
  private readonly world: World;
  private readonly agents: Agent[];
  private readonly log: ServerEvents['game:notification'][] = [];
  private lastDawn: ServerEvents['game:dawn'] | null = null;
  private timer = 0;

  constructor(readonly opts: LocalMatchOptions) {
    this.world = createWorld(generateTown(opts.townSeed));
    this.now = Date.now();
    // Roles are dealt from the secret seed, so look for one that deals the wanted card.
    let engine: DeadwoodMatch;
    let n = 0;
    do engine = new DeadwoodMatch({ id: `dev-${opts.seed}`, townSeed: opts.townSeed, secretSeed: `${opts.seed}-${n++}`, settings: opts.settings, players: opts.players, now: this.now }, this.world);
    while (opts.role && n < 600 && engine.startPayload(opts.you).self.role !== opts.role);
    this.engine = engine;
    const rng = new Rng(opts.seed);
    this.agents = opts.players.map((p) => new Agent(p.id, engine.startPayload(p.id), engine, this.world, rng.fork(p.id)));
  }

  get mine(): Agent {
    return this.agents.find((a) => a.id === this.opts.you) as Agent;
  }

  /** Plays without showing anything until the condition holds. */
  skip(done: (m: LocalMatch) => boolean, limitMs = 40 * 60_000): boolean {
    const end = this.now + limitMs;
    while (this.now < end) {
      if (done(this)) return true;
      if (this.engine.finished) return false;
      this.now += 50;
      this.step(true, null);
    }
    return false;
  }

  private step(think: boolean, emit: Emit | null, alsoMe = emit === null): Snapshot | null {
    this.engine.tick(this.now);
    for (const o of this.engine.drain()) {
      for (const a of this.agents) if (o.to.includes(a.id)) a.receive(o);
      if (!o.to.includes(this.opts.you)) continue;
      if (o.event === 'game:notification') this.log.push(o.payload);
      if (o.event === 'game:dawn') this.lastDawn = o.payload;
      emit?.(o.event, o.payload as never);
    }
    let mine: Snapshot | null = null;
    for (const a of this.agents) {
      const me = a.id === this.opts.you;
      if (!me && !think) continue;
      const s = this.engine.snapshot(a.id);
      if (!s) continue;
      if (me) mine = s;
      if (!think || (me && !alsoMe)) continue;
      if (this.now % 250 < 50) a.think(s);
      else a.steer(s.you);
    }
    return mine;
  }

  /** Hands over to the interface: full state first, then live at 20 Hz. */
  go(emit: Emit, opts: { frozen: boolean; auto: boolean }): void {
    const start = this.engine.startPayload(this.opts.you);
    emit('game:start', start);
    this.log.slice(-3).forEach((n) => emit('game:notification', n));
    if (this.lastDawn && start.phase.phase === 'DAWN') emit('game:dawn', this.lastDawn);
    const result = this.engine.result();
    if (result) { emit('game:result', result); return; }
    const first = this.engine.snapshot(this.opts.you);
    if (first) emit('player:state', first);
    if (opts.frozen) {
      this.timer = window.setInterval(() => { const s = this.engine.snapshot(this.opts.you); if (s) emit('player:state', s); }, 50);
      return;
    }
    const base = this.now;
    const t0 = performance.now();
    this.timer = window.setInterval(() => {
      const target = base + Math.min(performance.now() - t0, 3.6e6);
      let s: Snapshot | null = null;
      for (let i = 0; i < 5 && this.now + 50 <= target; i++) { this.now += 50; s = this.step(true, emit, opts.auto) ?? s; }
      if (s) emit('player:state', s);
      if (this.engine.finished) clearInterval(this.timer);
    }, 50);
  }
  stop(): void {
    clearInterval(this.timer);
  }
  command(cmd: MatchCommand) {
    return this.engine.command(this.opts.you, cmd);
  }
}
