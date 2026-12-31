import { ABILITIES_BY_ID } from '@deadwood/game-data';
import { standingSpot } from './interact.js';
import type { CrisisSite, GameStart, NewsReport, PhaseInfo, PublicPlayer, SelfState, Snapshot, TrialState } from '@deadwood/protocol';
import { SIM } from '@deadwood/shared';
import type { EvidenceView, Interactable, Phase, PlayerId, Rng, SabotageId, TownMap, WorldPos } from '@deadwood/shared';
import type { MatchEngine, Outbound, World } from '../contracts.js';

/**
 * A scripted player: the mind of the bots in a room (see Bot) and of the tests and the balance simulation. It only knows
 * what the engine sends to that one player, so it cannot cheat, and it doubles as a check that the public payloads are
 * enough to play. It is not meant to be clever.
 */
/** Somebody, or oneself, at a place at a time of the town's clock (minutes since midnight). */
export interface Sighting { id: PlayerId; place: string; at: number }
/** What a death and a sighting have in common. */
export interface Lead extends Sighting { victim: string; from: string; to: string }
const DAY_MINUTES = 1440;
const minutesOf = (clock: string): number => { const [h, m] = clock.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };
/** Whether a moment falls within a window of the clock, which may run past midnight. */
export const within = (at: number, from: string, to: string, slack: number): boolean => {
  const start = minutesOf(from) - slack;
  const length = (minutesOf(to) - minutesOf(from) + DAY_MINUTES) % DAY_MINUTES + 2 * slack;
  return (((at - start) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES <= length;
};

export class Agent {
  self: SelfState;
  players: PublicPlayer[];
  phase: Phase;
  info: PhaseInfo;
  trial: TrialState | null = null;
  snap: Snapshot | null = null;
  readonly evidence = new Map<string, EvidenceView>();
  readonly names = new Map<string, PlayerId>();
  /** How guilty everyone looks, from evidence naming them. */
  readonly suspicion = new Map<PlayerId, number>();
  /** Who was seen where a body was found, about when it must have happened. */
  readonly leads = new Map<PlayerId, Lead>();
  /** The last deaths in the paper, to tell where one was at the time. */
  protected deaths: { place: string; from: string; to: string }[] = [];
  protected seen: Sighting[] = [];
  readonly errors: string[] = [];
  private path: WorldPos[] = [];
  private goalItem: string | null = null;
  private seq = 0;
  private stuck = 0;
  private going = false;
  private last = { x: 0, y: 0 };
  private nonce = 0;
  private quarry: PlayerId | null = null;
  /** When the job in hand will be done. */
  private workUntil: { item: string; at: number } | null = null;
  private bucket = false;
  /** Whether this one runs to help this time. Outlaws prefer to be seen helping only now and then. */
  private helping: { crisis: string; yes: boolean } | null = null;
  private readonly ghosts: boolean;

  constructor(
    readonly id: PlayerId, start: GameStart, private readonly engine: MatchEngine, protected readonly world: World, protected readonly rng: Rng,
  ) {
    this.self = start.self;
    this.players = start.players;
    this.phase = start.phase.phase;
    this.info = start.phase;
    this.ghosts = start.settings.rules.ghosts;
    for (const p of start.players) this.names.set(p.name, p.id);
  }

  receive(o: Outbound): void {
    if (o.event === 'game:self') this.self = o.payload;
    else if (o.event === 'game:players') this.players = o.payload;
    else if (o.event === 'game:news') {
      for (const id of o.payload.outlaws) this.suspicion.set(id, 100);
      this.compare(o.payload.deaths);
    }
    else if (o.event === 'trial:state') this.trial = o.payload;
    else if (o.event === 'game:phase') {
      if (o.payload.phase !== this.phase) {
        this.path = [];
        this.goalItem = null;
        this.quarry = null;
      }
      // Back to the street: what matters now is what comes next.
      if (this.phase === 'RESOLUTION') this.seen = [];
      this.phase = o.payload.phase;
      this.info = o.payload;
    } else if (o.event === 'evidence:found') this.learn(o.payload);
  }
  /** Reads the paper against one's own memory: who was there at the time? */
  private compare(deaths: NewsReport['deaths']): void {
    this.deaths = deaths.filter((d) => d.from !== '').map((d) => ({ place: d.placeName, from: d.from, to: d.to }));
    const dead = new Set(deaths.map((d) => d.playerId));
    for (const d of deaths) {
      if (d.from === '') continue;
      const met = new Set<PlayerId>();
      for (const s of this.seen) {
        if (s.place !== d.placeName || s.id === this.id || dead.has(s.id) || met.has(s.id) || !within(s.at, d.from, d.to, 10)) continue;
        met.add(s.id);
        this.leads.set(s.id, { ...s, victim: this.players.find((p) => p.id === d.playerId)?.name ?? '', from: d.from, to: d.to });
        this.suspicion.set(s.id, (this.suspicion.get(s.id) ?? 0) + 1.5);
      }
    }
  }
  /** Minutes since midnight on the town's clock. */
  private townTime(t: number): number {
    const { clock, startedAt, endsAt } = this.info;
    return clock.from + (clock.to - clock.from) * Math.min(1, Math.max(0, (t - startedAt) / Math.max(1, endsAt - startedAt)));
  }
  private remember(s: Snapshot): void {
    const at = this.townTime(s.t);
    const place = (p: WorldPos): string => this.world.areaAt(p)?.name ?? this.world.map.lore.townName;
    const note = (id: PlayerId, p: WorldPos): void => {
      const where = place(p);
      const last = this.seen.findLast((x) => x.id === id);
      if (last?.place !== where || Math.abs(at - last.at) >= 15) this.seen.push({ id, place: where, at });
    };
    note(this.id, s.you);
    for (const a of s.actors) if (a.seen === 'clear') note(a.id, a);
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
  think(all: Snapshot): void {
    // However far a screen shows people, a bot only knows those it could make out from there.
    const snap: Snapshot = { ...all, actors: all.actors.filter((a) => a.seen === 'ghost' || (a.level === all.you.level && Math.hypot(a.x - all.you.x, a.y - all.you.y) <= SIM.DAY_SIGHT)) };
    this.snap = snap;
    const roaming = this.phase === 'DAY' || this.phase === 'NIGHT';
    if (!this.self.alive) {
      // Unfinished business.
      if (!roaming || !this.ghosts || this.self.faction !== 'TOWN' || this.work()) return;
      return this.wander();
    }
    if (roaming) this.remember(snap);
    if (this.phase === 'DISCUSSION' || this.phase === 'VOTING') return this.debate();
    if (!roaming) return this.stop();
    if (this.self.statuses.some((x) => x.id === 'trapped' || x.id === 'detained')) return this.stop();
    if (this.work()) return;
    if (snap.you.busyUntil > snap.t) {
      if (snap.you.anim === 'hit') this.follow();
      return;
    }
    if (this.answerCrisis()) return;
    if (this.mayStrike() && this.sabotage()) return;
    if (this.tryAbility()) return;
    if (this.report()) return;
    if (this.freeFriend()) return;
    if (this.quarry && this.follow()) return;
    this.plan();
    this.wander();
  }

  /** The job in hand. Returns true while there is one. */
  private work(): boolean {
    const task = this.self.task;
    const s = this.snap!;
    if (!task) return false;
    if (this.workUntil?.item !== task.itemId || this.workUntil.at < task.readyAt) this.workUntil = { item: task.itemId, at: Math.max(task.readyAt, s.t) + this.rng.range(500, 4500) };
    // Nobody finishes hammering while the town burns.
    if (this.self.alive && this.info.crisis && this.willHelp()) return false;
    if (s.t < this.workUntil.at) return true;
    this.workUntil = null;
    this.send({ type: 'interact', data: { targetId: task.itemId, option: 'done' } });
    return true;
  }

  private goTo(at: WorldPos): boolean {
    const s = this.snap!;
    if (this.path.length === 0) this.path = this.world.findPath(s.you, at) ?? [];
    return this.walk();
  }
  private near(i: Interactable, slack = 0): boolean {
    const { you } = this.snap!;
    return i.level === you.level && Math.hypot(i.x - you.x, i.y - you.y) <= i.radius + slack;
  }
  private closest<T extends { x: number; y: number }>(list: readonly T[]): T | undefined {
    const { you } = this.snap!;
    return [...list].sort((a, b) => Math.hypot(a.x - you.x, a.y - you.y) - Math.hypot(b.x - you.x, b.y - you.y))[0];
  }
  private willHelp(): boolean {
    const c = this.info.crisis!;
    if (this.helping?.crisis !== c.id) {
      const chance = c.kind === 'storm' ? 1 : this.self.faction === 'GANG' ? 0.2 : c.kind === 'lights' ? 0.6 : 0.9;
      this.helping = { crisis: c.id, yes: this.rng.chance(chance) };
      this.path = [];
      this.goalItem = null;
    }
    return this.helping.yes;
  }
  /** Runs to where the town needs hands, or to the nearest roof. */
  private answerCrisis(): boolean {
    const c = this.info.crisis;
    const s = this.snap!;
    if (!c || !this.willHelp()) return false;
    if (c.kind === 'storm') {
      if (this.world.isIndoors(s.you)) {
        this.stop();
        return true;
      }
      if (this.goalItem !== c.id) {
        this.goalItem = c.id;
        const roof = this.closest(this.world.map.interactables.filter((i) => i.level === 0 && i.kind !== 'door' && i.kind !== 'window' && this.world.isIndoors({ x: i.x, y: i.y, level: 0 })));
        this.path = roof ? (this.world.findPath(s.you, standingSpot(this.world, roof)) ?? []) : [];
      }
      if (!this.walk()) this.goalItem = null;
      return true;
    }
    const open = c.sites.filter((x) => x.done < x.need);
    const mine = open.find((x) => this.near(x.item));
    if (c.kind === 'fire' && !this.bucket) return this.fetchWater();
    if (mine && !(c.kind === 'leak' && mine.held > 0 && open.some((x) => x.held === 0) && s.you.anim !== 'interact')) {
      this.stop();
      this.goalItem = null;
      if (s.you.anim === 'interact') return true;
      const ok = this.send({ type: 'interact', data: { targetId: mine.item.id } });
      if (c.kind === 'fire') this.bucket = false;
      // Behind a fence or a wall: walk on to a better spot.
      if (!ok) this.path = this.world.findPath(s.you, standingSpot(this.world, mine.item)) ?? [];
      return true;
    }
    const wanted = this.pickSite(open);
    if (!wanted) return false;
    if (this.goalItem !== wanted.item.id) {
      this.goalItem = wanted.item.id;
      this.path = this.world.findPath(s.you, standingSpot(this.world, wanted.item)) ?? [];
    }
    if (!this.walk()) this.goalItem = null;
    return true;
  }
  private pickSite(open: CrisisSite[]): CrisisSite | undefined {
    // Everybody at the same valve helps nobody.
    const free = open.filter((x) => x.held === 0);
    const list = free.length > 0 ? free : open;
    const at = this.closest(list.map((x) => ({ x: x.item.x, y: x.item.y, site: x })));
    if (this.goalItem && list.some((x) => x.item.id === this.goalItem)) return list.find((x) => x.item.id === this.goalItem);
    return this.rng.chance(0.65) ? at?.site : this.rng.pick(list);
  }
  private fetchWater(): boolean {
    const s = this.snap!;
    const spring = this.closest(this.world.map.interactables.filter((i) => i.kind === 'water'));
    if (!spring) return false;
    if (this.near(spring)) {
      this.stop();
      this.goalItem = null;
      if (s.you.anim === 'interact') return true;
      if (this.send({ type: 'interact', data: { targetId: spring.id } })) this.bucket = true;
      return true;
    }
    if (this.goalItem !== spring.id) {
      this.goalItem = spring.id;
      this.path = this.world.findPath(s.you, standingSpot(this.world, spring)) ?? [];
    }
    if (!this.walk()) this.goalItem = null;
    return true;
  }

  /** Whether this mind may do harm yet. */
  protected mayStrike(): boolean {
    return true;
  }
  private sabotage(): boolean {
    const s = this.snap!;
    const watched = s.actors.some((a) => a.seen === 'clear' && !this.self.allies.some((y) => y.id === a.id));
    // Oil and iron need privacy; the rest is done from afar.
    const ready = (this.self.sabotage ?? []).filter((x) => !x.blocked && x.readyAt <= s.t && !(watched && (x.id === 'fire' || x.id === 'trap'))).map((x) => x.id);
    if (ready.length === 0 || !this.rng.chance(0.03)) return false;
    // A fire is the gang's favourite: it only takes a moment alone beside a wall.
    const kind: SabotageId = ready.includes('fire') && this.rng.chance(0.4) ? 'fire' : this.rng.pick(ready);
    return this.send({ type: 'sabotage', data: { kind } });
  }

  /** Calls the town when there is something to tell: a body, or a crime seen with one's own eyes. */
  private report(): boolean {
    const s = this.snap!;
    const body = s.bodies.find((b) => b.level === s.you.level && b.playerId !== null && this.players.some((p) => p.id === b.playerId && p.alive));
    if (body && (this.self.faction !== 'GANG' || this.rng.chance(0.01))) {
      if (Math.hypot(body.x - s.you.x, body.y - s.you.y) > 3) {
        this.path = [];
        return this.goTo(this.world.nearestFree(body));
      }
      // Whoever was standing over it has some explaining to do.
      for (const a of s.actors) if (a.seen === 'clear' && Math.hypot(a.x - body.x, a.y - body.y) < 5) this.suspicion.set(a.id, (this.suspicion.get(a.id) ?? 0) + 1.2);
      return this.send({ type: 'report', data: { bodyId: body.id } });
    }
    const sure = this.self.faction === 'TOWN' && this.others().some((p) => (this.suspicion.get(p.id) ?? 0) >= 3);
    const critical = this.info.crisis !== null && this.info.crisis.kind !== 'lights';
    if (!sure || critical || this.self.bells === 0 || this.info.bellReadyAt > s.t) return false;
    const bell = this.world.map.interactables.find((i) => i.kind === 'ring_bell');
    if (!bell) return false;
    if (this.near(bell)) {
      this.stop();
      this.goalItem = null;
      return this.send({ type: 'interact', data: { targetId: bell.id } });
    }
    if (this.goalItem !== bell.id) {
      this.goalItem = bell.id;
      this.path = this.world.findPath(s.you, standingSpot(this.world, bell)) ?? [];
    }
    return this.walk();
  }
  private freeFriend(): boolean {
    const s = this.snap!;
    const trap = s.traps?.find((t) => t.sprung && !t.yours && t.level === s.you.level && Math.hypot(t.x - s.you.x, t.y - s.you.y) < 7);
    if (!trap) return false;
    if (Math.hypot(trap.x - s.you.x, trap.y - s.you.y) < 1.5) {
      this.stop();
      return this.send({ type: 'interact', data: { targetId: trap.id } });
    }
    this.path = [];
    return this.goTo(this.world.nearestFree(trap));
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
    if (t.stage === 'discussion' && !t.ready.includes(this.id) && this.rng.chance(0.012)) this.send({ type: 'rest', data: {} });
    if (t.stage === 'discussion' && this.rng.chance(0.05)) {
      const mine = [...this.evidence.values()].filter((e) => !e.sharedBy && e.text.params?.['name'] && !this.self.allies.some((a) => this.names.get(String(e.text.params?.['name'])) === a.id));
      if (mine.length > 0 && (t.accusationsLeft === 0 || this.rng.chance(0.6))) this.send({ type: 'share_evidence', data: { evidenceId: this.rng.pick(mine).id } });
      else if (t.accusationsLeft > 0) {
        const target = this.mostSuspicious(this.others().map((p) => p.id).filter((id) => !t.accusations.some((a) => a.by === this.id && a.target === id))) ?? this.hunch();
        if (target) this.send({ type: 'accuse', data: { targetId: target } });
      }
    }
    if (t.stage === 'voting' && t.myVote === undefined && this.rng.chance(0.2)) {
      const options = t.candidates.filter((c) => c !== this.id);
      const enemies = options.filter((c) => !this.self.allies.some((a) => a.id === c));
      const wanted = this.mostSuspicious(enemies) ?? this.sway(enemies, t);
      if (!this.send({ type: 'vote', data: { targetId: wanted } }) && options.length > 0) this.send({ type: 'vote', data: { targetId: this.rng.pick(options) } });
    }
  }

  /** An accusation out of thin air. The town keeps quiet instead; an outlaw needs somebody to blame. */
  private hunch(): PlayerId | null {
    if (this.self.faction === 'TOWN' || !this.rng.chance(0.1)) return null;
    const pool = this.others().filter((p) => this.mayTarget(p.id));
    return pool.length > 0 ? this.rng.pick(pool).id : null;
  }
  /** A vote without a suspicion of one's own: the town may follow two or more accusers, an outlaw any wind. */
  private sway(enemies: PlayerId[], t: TrialState): PlayerId | null {
    const pool = enemies.filter((id) => this.mayTarget(id));
    if (pool.length === 0 || t.accusations.length === 0) return null;
    if (this.self.faction !== 'TOWN') return this.rng.chance(0.5) ? this.rng.pick(pool) : null;
    const against = (id: PlayerId): number => t.accusations.filter((a) => a.target === id).length;
    const top = pool.reduce((a, b) => (against(b) > against(a) ? b : a));
    return against(top) >= 2 && this.rng.chance(0.5) ? top : null;
  }

  private tryAbility(): boolean {
    const s = this.snap!;
    if (!this.rng.chance(0.5)) return false;
    for (const a of this.rng.shuffle(this.self.abilities)) {
      if (a.blocked || a.readyAt > s.t || a.usesLeftMatch === 0) continue;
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
        if (d > range || (def.targetRules.range === null && !this.rng.chance(0.2))) continue;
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
      if (item && this.near(item) && item.kind !== 'ring_bell') {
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
    const { map } = this.world;
    if (!this.self.alive || this.rng.chance(0.8)) {
      const jobs = this.self.objectives.flatMap((o) => (o.kind === 'errand' && !o.done && o.at ? [o.at] : []));
      const job = this.closest(jobs);
      if (job) return map.interactables.find((i) => i.id === job.itemId);
      if (!this.self.alive) return undefined;
    }
    return this.rng.pick(map.interactables.filter((i) => i.kind !== 'door' && i.kind !== 'window' && i.kind !== 'ring_bell'));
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
    if (this.stuck >= 2 && !this.self.alive) {
      this.path = [];
      this.stuck = 0;
    }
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
