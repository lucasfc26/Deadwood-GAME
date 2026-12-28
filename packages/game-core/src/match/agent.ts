import { ABILITIES_BY_ID } from '@deadwood/game-data';
import { standingSpot } from './interact.js';
import type { GameStart, PublicPlayer, SelfState, Snapshot, TrialState } from '@deadwood/protocol';
import type { EvidenceView, Interactable, Phase, PlayerId, Rng, TownMap, WorldPos } from '@deadwood/shared';
import type { MatchEngine, Outbound, World } from '../contracts.js';

/**
 * A scripted player: the mind of the bots in a room (see Bot) and of the tests and the balance simulation. It only knows
 * what the engine sends to that one player, so it cannot cheat, and it doubles as a check that the public payloads are
 * enough to play. It is not meant to be clever.
 */
export class Agent {
  self: SelfState;
  players: PublicPlayer[];
  phase: Phase;
  trial: TrialState | null = null;
  snap: Snapshot | null = null;
  readonly evidence = new Map<string, EvidenceView>();
  readonly names = new Map<string, PlayerId>();
  /** How guilty everyone looks, from evidence naming them. */
  readonly suspicion = new Map<PlayerId, number>();
  readonly errors: string[] = [];
  private path: WorldPos[] = [];
  private goalItem: string | null = null;
  private seq = 0;
  private stuck = 0;
  private going = false;
  private last = { x: 0, y: 0 };
  private nonce = 0;
  private quarry: PlayerId | null = null;

  constructor(
    readonly id: PlayerId, start: GameStart, private readonly engine: MatchEngine, protected readonly world: World, protected readonly rng: Rng,
  ) {
    this.self = start.self;
    this.players = start.players;
    this.phase = start.phase.phase;
    for (const p of start.players) this.names.set(p.name, p.id);
  }

  receive(o: Outbound): void {
    if (o.event === 'game:self') this.self = o.payload;
    else if (o.event === 'game:players') this.players = o.payload;
    else if (o.event === 'trial:state') this.trial = o.payload;
    else if (o.event === 'game:phase') {
      if (o.payload.phase !== this.phase) {
        this.path = [];
        this.goalItem = null;
        this.quarry = null;
      }
      this.phase = o.payload.phase;
    } else if (o.event === 'evidence:found') this.learn(o.payload);
  }
  private learn(e: EvidenceView): void {
    this.evidence.set(e.id, e);
    const id = this.names.get(String(e.text.params?.['name'] ?? ''));
    if (!id || id === this.id) return;
    const weight = /witness_clear|behaviour_suspicious/.test(e.text.key) ? 3 : /whisper|rumor_shady/.test(e.text.key) ? 0.6 : /behaviour_calm|receipt/.test(e.text.key) ? -1.5 : 0.1;
    this.suspicion.set(id, (this.suspicion.get(id) ?? 0) + weight);
  }

  protected send(cmd: Parameters<MatchEngine['command']>[1] extends infer C ? (C extends { type: infer T; data: infer D } ? { type: T; data: Omit<D, 'nonce'> } : never) : never): boolean {
    const full = { type: cmd.type, data: { ...cmd.data, nonce: `${this.id}-${++this.nonce}` } } as Parameters<MatchEngine['command']>[1];
    const ack = this.engine.command(this.id, full);
    if (!ack.ok) this.errors.push(ack.error.key);
    return ack.ok;
  }

  /** Called four times a second with a fresh snapshot. */
  think(snap: Snapshot): void {
    this.snap = snap;
    if (!this.self.alive) return;
    if (this.phase === 'DISCUSSION' || this.phase === 'VOTING') return this.debate();
    if (this.phase !== 'DAY' && this.phase !== 'NIGHT') return this.stop();
    if (snap.you.busyUntil > snap.t) {
      if (snap.you.anim === 'hit') this.follow();
      return;
    }
    if (this.tryAbility()) return;
    if (this.quarry && this.follow()) return;
    this.plan();
    this.wander();
  }

  /** Somebody this mind leaves alone, whatever its role asks for. */
  protected mayTarget(id: PlayerId): boolean {
    void id;
    return true;
  }
  private others(): PublicPlayer[] {
    return this.players.filter((p) => p.alive && p.id !== this.id && !this.self.allies.some((a) => a.id === p.id));
  }
  private mostSuspicious(list: PlayerId[]): PlayerId | null {
    let best: PlayerId | null = null;
    let score = 1;
    for (const id of list) {
      const s = this.suspicion.get(id) ?? 0;
      if (s > score) {
        score = s;
        best = id;
      }
    }
    return best;
  }

  protected debate(): void {
    this.stop();
    const t = this.trial;
    if (!t) return;
    if (t.stage === 'discussion' && this.rng.chance(0.05)) {
      const mine = [...this.evidence.values()].filter((e) => !e.sharedBy && e.text.params?.['name'] && !this.self.allies.some((a) => this.names.get(String(e.text.params?.['name'])) === a.id));
      if (mine.length > 0) this.send({ type: 'share_evidence', data: { evidenceId: this.rng.pick(mine).id } });
      else if (t.accusationsLeft > 0) {
        const target = this.mostSuspicious(this.others().map((p) => p.id)) ?? (this.rng.chance(0.15) ? this.rng.pick(this.others()).id : null);
        if (target) this.send({ type: 'accuse', data: { targetId: target } });
      }
    }
    if (t.stage === 'voting' && t.myVote === undefined && this.rng.chance(0.2)) {
      const options = t.candidates.filter((c) => c !== this.id);
      const enemies = options.filter((c) => !this.self.allies.some((a) => a.id === c));
      const wanted = this.mostSuspicious(enemies) ?? (enemies.length > 0 && this.rng.chance(0.45) ? this.rng.pick(enemies) : null);
      if (!this.send({ type: 'vote', data: { targetId: wanted } }) && options.length > 0) this.send({ type: 'vote', data: { targetId: this.rng.pick(options) } });
    }
  }

  private tryAbility(): boolean {
    const s = this.snap!;
    if (!this.rng.chance(0.5)) return false;
    for (const a of this.rng.shuffle(this.self.abilities)) {
      if (a.blocked || a.readyAt > s.t || a.usesLeftMatch === 0 || a.usesLeftPhase === 0) continue;
      const def = ABILITIES_BY_ID.get(a.abilityId)!;
      // Nobody robs, drags or burns anything in front of an audience, or almost nobody.
      const watched = s.actors.some((x) => !this.self.allies.some((y) => y.id === x.id));
      if (this.self.faction === 'GANG' && def.priority === 20 && def.target !== 'player' && def.target !== 'evidence' && watched && this.rng.chance(0.93)) continue;
      const range = def.targetRules.range ?? Infinity;
      const near = s.actors.filter((x) => x.seen !== 'ghost' && this.mayTarget(x.id) && x.level === s.you.level && !this.self.allies.some((y) => y.id === x.id) && Math.hypot(x.x - s.you.x, x.y - s.you.y) <= range);
      const target: Record<string, string> = {};
      if (def.target === 'player' || def.target === 'two_players') {
        const contract = this.names.get(String(this.self.objectives[0]?.text.params?.['name'] ?? ''));
        const pool = def.id === 'contract' ? near.filter((x) => x.id === contract) : near;
        if (pool.length === 0) {
          // Hunters choose somebody and go after them.
          if (!this.quarry && s.actors.length > 0) this.quarry = def.id === 'contract' ? (contract ?? null) : this.rng.pick(s.actors).id;
          continue;
        }
        // Killers wait until nobody else is watching, most of the time.
        if ((def.priority === 40 || (this.self.faction === 'GANG' && def.priority < 40)) && s.actors.length > 1 && this.rng.chance(0.93)) continue;
        target['playerId'] = this.rng.pick(pool).id;
        if (def.target === 'two_players') {
          const about = contract ?? this.rng.pick(this.others()).id;
          if (about === target['playerId']) continue;
          target['secondPlayerId'] = about;
        }
      } else if (def.target === 'player_text') {
        if (!this.rng.chance(0.05)) continue;
        target['playerId'] = this.rng.pick(this.others()).id;
        target['text'] = 'Eu sei o que você fez no verão passado.';
      } else if (def.target === 'body') {
        const b = s.bodies.find((x) => x.level === s.you.level && Math.hypot(x.x - s.you.x, x.y - s.you.y) <= range);
        if (!b) continue;
        target['bodyId'] = b.id;
      } else if (def.target === 'evidence') {
        const mine = [...this.evidence.values()].filter((e) => !e.sharedBy && ['name', 'look', 'cloth', 'sole'].some((k) => e.text.params?.[k] !== undefined));
        if (mine.length === 0) continue;
        target['evidenceId'] = this.rng.pick(mine).id;
      } else if (def.target === 'place') {
        const b = this.rng.pick(this.world.map.buildings);
        const d = Math.hypot(Math.max(b.rect.x - s.you.x, 0, s.you.x - b.rect.x - b.rect.w), Math.max(b.rect.y - s.you.y, 0, s.you.y - b.rect.y - b.rect.h));
        if (d > range) continue;
        target['placeId'] = b.id;
      } else if (def.id === 'drop_body' && !this.rng.chance(0.02)) continue;
      if (this.send({ type: 'ability', data: { abilityId: a.abilityId, target } })) return true;
    }
    return false;
  }

  private follow(): boolean {
    const s = this.snap!;
    const a = s.actors.find((x) => x.id === this.quarry && x.level === s.you.level);
    if (!a || this.rng.chance(0.02)) {
      this.quarry = null;
      return false;
    }
    this.goalItem = null;
    this.path = this.world.lineOfSight(s.you, a, (d) => s.openDoors.includes(d)) ? [{ x: a.x, y: a.y, level: a.level }] : (this.world.findPath(s.you, a) ?? []);
    return this.walk();
  }

  /** Needs that beat strolling: medicine when poisoned, a body when one's trade calls for it. */
  private plan(): void {
    const s = this.snap!;
    if (this.goalItem === null && this.self.statuses.some((x) => x.id === 'poisoned') && this.rng.chance(0.1)) {
      const cure = this.world.map.interactables.find((i) => i.kind === 'medicine');
      if (cure) {
        this.goalItem = cure.id;
        this.path = this.world.findPath(s.you, standingSpot(this.world, cure)) ?? [];
      }
    }
    const trade = this.self.abilities.some((a) => !a.blocked && ABILITIES_BY_ID.get(a.abilityId)?.target === 'body');
    if (!trade || !this.rng.chance(0.3)) return;
    const wake = this.world.map.areas.find((a) => a.kind === 'cemetery');
    const body = s.bodies.find((b) => b.level === s.you.level);
    if (body) this.path = this.world.findPath(s.you, this.world.nearestFree(body)) ?? [];
    else if (wake && this.path.length === 0 && this.players.some((p) => !p.alive) && this.rng.chance(0.2)) {
      this.path = this.world.findPath(s.you, this.world.nearestFree({ x: wake.x + wake.w / 2, y: wake.y + wake.h / 2, level: 0 })) ?? [];
    }
  }

  private wander(): void {
    const map: TownMap = this.world.map;
    const s = this.snap!;
    if (this.path.length === 0) {
      const item = this.goalItem ? map.interactables.find((i) => i.id === this.goalItem) : undefined;
      this.goalItem = null;
      if (item && item.level === s.you.level && Math.hypot(item.x - s.you.x, item.y - s.you.y) <= item.radius) {
        this.stop();
        this.send({ type: 'interact', data: { targetId: item.id } });
        return;
      }
      if (this.rng.chance(0.25)) return this.stop();
      const next = this.somewhere();
      if (!next) return;
      this.goalItem = next.id;
      this.path = this.world.findPath(s.you, standingSpot(this.world, next)) ?? [];
    }
    this.walk();
  }

  /** Where to go when nothing presses. */
  protected somewhere(): Interactable | undefined {
    return this.rng.pick(this.world.map.interactables.filter((i) => i.kind !== 'door' && i.kind !== 'window'));
  }

  private walk(): boolean {
    const s = this.snap!;
    while (this.path.length > 0 && this.path[0]!.level === s.you.level && Math.hypot(this.path[0]!.x - s.you.x, this.path[0]!.y - s.you.y) < 0.22) this.path.shift();
    const next = this.path[0];
    if (!next) {
      this.stop();
      return false;
    }
    if (next.level !== s.you.level) {
      // Walking into the steps may have climbed them already, a little before the end of the leg.
      const resume = this.path.findIndex((q) => q.level === s.you.level);
      if (resume > 0 && Math.hypot(this.path[resume]!.x - s.you.x, this.path[resume]!.y - s.you.y) < 1.5) {
        this.path.splice(0, resume);
        return this.walk();
      }
      const stairs = this.world.map.interactables.find((i) => i.kind === 'stairs' && i.level === s.you.level && Math.hypot(i.x - s.you.x, i.y - s.you.y) <= i.radius + 0.3);
      if (stairs) this.send({ type: 'interact', data: { targetId: stairs.id } });
      else this.path = [];
      return true;
    }
    if (Math.hypot(this.last.x - s.you.x, this.last.y - s.you.y) < 0.05) this.stuck++;
    else this.stuck = 0;
    this.last = { x: s.you.x, y: s.you.y };
    if (this.stuck >= 2) {
      const doors = this.world.map.interactables.filter((i) => i.kind === 'door' && i.refId && !s.openDoors.includes(i.refId) && i.level === s.you.level && Math.hypot(i.x - s.you.x, i.y - s.you.y) <= i.radius);
      if (doors.length > 0) this.send({ type: 'interact', data: { targetId: doors[0]!.id } });
      else if (this.stuck > 6) {
        this.path = [];
        this.quarry = null;
        this.stuck = 0;
      }
    }
    this.going = true;
    this.steer(s.you);
    return true;
  }
  /**
   * Follows the path. Called on every step of the simulation, unlike `think`: in a quarter of a second one walks past a
   * waypoint, and would turn back to it forever.
   */
  steer(pos: WorldPos): void {
    if (!this.going) return;
    while (this.path.length > 0 && this.path[0]!.level === pos.level && Math.hypot(this.path[0]!.x - pos.x, this.path[0]!.y - pos.y) < 0.22) this.path.shift();
    const next = this.path[0];
    if (!next) return this.stop();
    // Between floors `think` decides.
    if (next.level !== pos.level) return;
    const d = Math.hypot(next.x - pos.x, next.y - pos.y) || 1;
    this.engine.input(this.id, { seq: ++this.seq, dx: (next.x - pos.x) / d, dy: (next.y - pos.y) / d });
  }
  private stop(): void {
    this.going = false;
    this.engine.input(this.id, { seq: ++this.seq, dx: 0, dy: 0 });
  }
}
