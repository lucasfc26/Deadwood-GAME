import { glancesFor, withinReach, type World } from '@deadwood/game-core';
import type { ActorView, GameStart, InteractCmd, MoveInput, PhaseInfo, PublicPlayer, SelfState, Snapshot, TrialState, WorldCue } from '@deadwood/protocol';
import { facingFromVector, Rng, SIM, type AnimId, type CrisisKind, type InteractKind, type Facing, type Phase, type TownEventId, type Weather, type WorldPos } from '@deadwood/shared';
import { DEFAULT_MATCH, randomLook } from './samples';
import { Link, type LinkConditions } from '../sim/net-sim';

const COLORS = ['#e05a47', '#4f8fd8', '#e6b23c', '#6fae5a', '#a56bd0', '#e88a3a', '#48b7ae', '#d86a9e', '#b9a07a', '#8bc34a', '#7a86e0', '#c9c2b4'];
const NAMES = ['Tex', 'Ana Prado', 'Coiote Bill', 'Rosa Cardona', 'Doc Farias', 'Zeca Bala', 'Irma Lúcia', 'Mudo Jack', 'Nina Vidal', 'Velho Tião', 'Dakota', 'Pilar'];

interface Walker {
  id: string;
  pos: WorldPos;
  facing: Facing;
  anim: AnimId;
  path: WorldPos[];
  wait: number;
  alive: boolean;
}

/** Authoritative loop for the dev page: the movement rules of the real server, scripted townsfolk and no game. */
export class FakeServer {
  readonly players: PublicPlayer[];
  readonly you = 'p0';
  readonly up: Link<MoveInput>;
  readonly down: Link<Snapshot>;
  readonly open = new Set<string>();
  phase: PhaseInfo;
  frozen = false;
  silhouettes = false;
  ghost = false;
  showBodies = false;
  private readonly rng = new Rng('dev-server');
  private readonly walkers: Walker[] = [];
  private pos: WorldPos;
  private facing: Facing = 0;
  private anim: AnimId = 'idle';
  private latest: MoveInput = { seq: 0, dx: 0, dy: 0 };
  private tick = 0;
  private nextTick: number;
  private busyUntil = 0;
  private prints: { id: number; x: number; y: number; level: 0 | 1; facing: Facing; born: number; sole: number }[] = [];
  private printId = 0;
  private strides = new Map<string, number>();
  /** Server clock minus page clock: deliberately huge, like the real thing. */
  private readonly skew = 1_700_000_000_000;

  /** Set by the views from the street. */
  glances: ReturnType<typeof glancesFor> = null;
  constructor(private readonly world: World, conditions: LinkConditions, count: number, private readonly emit: { phase(p: PhaseInfo): void; cue(c: WorldCue): void; self(s: SelfState): void }) {
    this.up = new Link(conditions, new Rng('up'));
    this.down = new Link(conditions, new Rng('down'));
    const looks = new Rng('dev-looks');
    this.players = Array.from({ length: count }, (_, i) => ({
      id: `p${i}`, name: NAMES[i % NAMES.length]!, appearance: randomLook(looks), color: COLORS[i % COLORS.length]!, alive: true, connected: true, role: null,
    }));
    this.pos = { ...world.map.spawns[0]!, level: 0 };
    for (let i = 1; i < count; i++) {
      const s = world.map.spawns[i % world.map.spawns.length]!;
      this.walkers.push({ id: `p${i}`, pos: { ...s, level: 0 }, facing: 0, anim: 'idle', path: [], wait: i * 9, alive: true });
    }
    this.nextTick = performance.now();
    this.phase = this.makePhase('DAY', 240_000, 0.25);
  }

  now(): number {
    return performance.now() + this.skew;
  }
  private makePhase(phase: Phase, ms: number, at: number, weather: Weather = 'clear', events: TownEventId[] = [], dark: string[] = []): PhaseInfo {
    const now = this.now();
    return { phase, round: 1, startedAt: now - ms * at, endsAt: now + ms * (1 - at), serverNow: now, weather, events: events.map((id) => ({ id, endsAt: now + ms })), darkBuildings: dark,
      clock: phase === 'NIGHT' ? { from: 1140, to: 1800 } : { from: 360, to: 1140 }, missions: { done: 11, total: 32 }, bellReadyAt: 0, crisis: null,
    };
  }
  private snares: NonNullable<Snapshot['traps']> = [];
  snare(): void {
    this.snares = [0, 1].map((k) => ({ id: `t${k}`, ...this.world.nearestFree({ x: this.pos.x + 1.6 + k * 1.4, y: this.pos.y - k, level: 0 }), yours: true, sprung: k === 1 }));
  }
  trouble(kind: CrisisKind, buildingId: string): void {
    const { map } = this.world;
    const now = this.now();
    const site = (item: InteractKind, at: { x: number; y: number }, need: number, done = 0) => ({
      item: { id: `s-${item}-${at.x}`, kind: item, x: at.x, y: at.y, level: 0 as const, radius: 2, buildingId: null, refId: null, durationMs: 600 }, placeName: 'Saloon', done, need, held: 0,
    });
    const near = { x: this.pos.x + 3, y: this.pos.y };
    const lamps = map.lights.filter((l) => l.buildingId === null && l.level === 0).sort((a, b) => Math.hypot(a.x - this.pos.x, a.y - this.pos.y) - Math.hypot(b.x - this.pos.x, b.y - this.pos.y));
    this.phase = {
      ...this.phase, serverNow: now, crisis: {
        id: 'x1', kind, startedAt: now - 20_000, endsAt: now + 40_000, strikesAt: now, buildings: buildingId ? [buildingId] : [],
        sites: kind === 'fire' ? [site('douse', near, 5, 1)] : kind === 'leak' ? [site('valve', near, 1), site('wire', { x: near.x + 2, y: near.y + 6 }, 1)]
          : lamps.slice(0, 3).map((l, i) => site('relight', l, 1, i === 0 ? 1 : 0)),
      },
    };
    this.emit.phase(this.phase);
  }
  setPhase(phase: Phase, at: number, weather: Weather, events: TownEventId[], dark: string[]): void {
    this.phase = this.makePhase(phase, 240_000, at, weather, events, dark);
    this.frozen = phase === 'DISCUSSION' || phase === 'VOTING' || phase === 'RESOLUTION';
    if (this.frozen) this.gather();
    this.emit.phase(this.phase);
  }
  private gather(): void {
    const { seats, stand, center } = this.world.map.trial;
    const face = (p: { x: number; y: number }) => facingFromVector(center.x - p.x, center.y - p.y);
    this.pos = { ...seats[0]!, level: 0 };
    this.facing = face(this.pos);
    this.walkers.forEach((w, i) => {
      const s = i === 0 ? stand : seats[(i + 1) % seats.length]!;
      w.pos = { ...s, level: 0 };
      w.path = [];
      w.wait = 1e9;
      w.facing = i === 0 ? 0 : face(s);
      w.anim = i === 0 ? 'talk' : (['idle', 'suspicious', 'talk', 'idle', 'vote'] as const)[i % 5]!;
    });
  }
  release(): void {
    for (const w of this.walkers) if (w.wait > 1e6) w.wait = 0;
  }
  teleport(pos: WorldPos): void {
    this.pos = this.world.nearestFree(pos);
  }
  /** Places townsfolk around a point, standing. */
  crowd(at: WorldPos, n: number, radius: number): void {
    const anims: AnimId[] = ['idle', 'talk', 'suspicious', 'sit', 'inspect', 'celebrate'];
    this.walkers.slice(0, n).forEach((w, i) => {
      const a = (i / n) * 6.283 + 0.4;
      w.pos = this.world.nearestFree({ x: at.x + Math.cos(a) * radius, y: at.y + Math.sin(a) * radius, level: at.level });
      w.facing = facingFromVector(at.x - w.pos.x, at.y - w.pos.y);
      w.anim = anims[i % anims.length]!;
      w.path = [];
      w.wait = 1e7;
    });
  }
  get position(): WorldPos {
    return this.pos;
  }
  self(): SelfState {
    return {
      role: 'bandit', faction: 'GANG', alive: !this.ghost, allies: [{ id: 'p2', role: 'spy' }], objectives: [], abilities: [], statuses: [], inventory: [], task: null, bells: 1,
    };
  }
  trial(speaker: string | null): TrialState {
    return {
      stage: 'defense', stageEndsAt: this.now() + 30_000, accusations: [], candidates: speaker ? [speaker] : [], speaker, votes: {}, votesCast: 0, votesNeeded: 5, accusationsLeft: 1, verdict: null, ready: [], call: { kind: 'body', by: 'p1' },
    };
  }
  start(): GameStart {
    return { matchId: 'dev', townSeed: this.world.map.seed, settings: DEFAULT_MATCH, players: this.players, you: this.you, phase: this.phase, self: this.self(), evidence: [], chat: [], trial: null };
  }

  interact(cmd: Omit<InteractCmd, 'nonce'>): void {
    const i = this.world.map.interactables.find((x) => x.id === cmd.targetId);
    if (!i || !withinReach(this.world, this.pos, i, this.isOpen)) return;
    if (i.kind === 'door' && i.refId) {
      const open = this.open.has(i.refId);
      if (open) this.open.delete(i.refId);
      else this.open.add(i.refId);
      this.cue(open ? 'door_close' : 'door_open', i);
    } else if (i.kind === 'stairs') {
      const s = this.world.map.stairs.find((x) => x.id === i.refId) ?? this.world.map.stairs.reduce((a, b) => {
        const d = (q: typeof a) => Math.min(Math.hypot(q.bottom.x - i.x, q.bottom.y - i.y), Math.hypot(q.top.x - i.x, q.top.y - i.y));
        return d(a) < d(b) ? a : b;
      });
      this.pos = this.pos.level === 0 ? { ...s.top, level: 1 } : { ...s.bottom, level: 0 };
    } else if (i.durationMs > 0) this.busyUntil = this.now() + i.durationMs;
    else if (i.kind === 'play_piano') this.cue('piano', i);
  }
  cue(kind: WorldCue['kind'], at: WorldPos, extra: Partial<WorldCue> = {}): void {
    this.emit.cue({ kind, x: at.x, y: at.y, level: at.level, loudness: 1, muffled: this.world.wallsBetween(this.pos, at, this.isOpen) > 0, ...extra });
  }

  readonly isOpen = (id: string): boolean => this.open.has(id);

  /** Call as often as possible; runs every due tick at its own instant. */
  update(deliver: (s: Snapshot) => void): void {
    const now = performance.now();
    if (now - this.nextTick > 1000) this.nextTick = now;
    while (this.nextTick <= now) {
      this.up.deliver(this.nextTick, (i) => { if (i.seq > this.latest.seq) this.latest = i; });
      this.down.send(this.nextTick, this.step(this.nextTick));
      this.nextTick += SIM.TICK_MS;
    }
    this.down.deliver(now, deliver);
  }

  private step(at: number): Snapshot {
    this.tick++;
    const i = this.latest;
    const t = at + this.skew;
    this.anim = this.busyUntil > t ? 'interact' : 'idle';
    if (!this.frozen && (i.dx !== 0 || i.dy !== 0)) {
      const next = this.world.move(this.pos, { x: i.dx, y: i.dy }, SIM.WALK_SPEED, SIM.TICK_MS, this.ghost ? () => true : this.isOpen);
      this.facing = facingFromVector(i.dx, i.dy);
      this.anim = 'walk';
      this.track('p0', next, this.pos, this.facing, t, 0);
      this.pos = next;
    }
    this.walkers.forEach((w, k) => this.walk(w, t, k));
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const night = this.phase.phase === 'NIGHT';
    const storm = this.phase.events.some((e) => e.id === 'sandstorm');
    const sight = (night ? SIM.NIGHT_SIGHT : SIM.DAY_SIGHT) * (storm ? 0.45 : 1);
    const trial = this.frozen;
    const actors: ActorView[] = [];
    this.walkers.forEach((w, k) => {
      if (!w.alive) return;
      const d = Math.hypot(w.pos.x - this.pos.x, w.pos.y - this.pos.y);
      const reach = night ? SIM.NIGHT_SILHOUETTE : sight;
      if (!trial && !this.ghost && (this.glances ? !this.glances.sees('p0', w.id, this.pos, w.pos, t) : w.pos.level !== this.pos.level || d > reach || !this.world.lineOfSight(this.pos, w.pos, this.isOpen))) return;
      const dark = !trial && !this.ghost && (this.silhouettes || (night && d > sight && this.world.lightAt(w.pos, new Set(this.phase.darkBuildings)) < 0.5));
      const ghost = this.ghost && k === 3;
      actors.push({
        id: dark ? `shape${k}` : w.id, x: r2(w.pos.x), y: r2(w.pos.y), level: w.pos.level, facing: w.facing, anim: w.anim, seen: dark ? 'silhouette' : ghost ? 'ghost' : 'clear',
        ...(k === 1 ? { carrying: 'parcel' } : k === 4 ? { carrying: 'flowers' } : {}),
      });
    });
    const body = { x: this.position.x + 1.6, y: this.position.y + 1.2 };
    const snap: Snapshot = {
      tick: this.tick, t, ack: i.seq,
      you: { x: r2(this.pos.x), y: r2(this.pos.y), level: this.pos.level, facing: this.facing, anim: this.anim, frozen: this.frozen, busyUntil: this.busyUntil },
      actors, bodies: this.showBodies ? [{ id: 'b1', playerId: 'p5', ...body, level: 0 }, { id: 'b2', playerId: null, x: body.x + 2, y: body.y - 1, level: 0 }] : [],
      openDoors: [...this.open], sight, traps: this.snares,
    };
    if (this.tick % 10 === 0) {
      this.prints = this.prints.filter((p) => t - p.born < 14_000);
      snap.footprints = this.prints.map((p) => ({ id: p.id, x: p.x, y: p.y, level: p.level, facing: p.facing, fresh: 1 - (t - p.born) / 14_000, sole: p.sole }));
    }
    return snap;
  }

  private track(id: string, a: WorldPos, b: WorldPos, facing: Facing, t: number, sole: number): void {
    const d = (this.strides.get(id) ?? 0) + Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 0.55 && !this.world.isIndoors(a) && this.prints.length < 60) {
      this.prints.push({ id: this.printId++, x: a.x, y: a.y, level: a.level, facing, born: t, sole });
      this.strides.set(id, 0);
    } else this.strides.set(id, d);
  }

  private walk(w: Walker, t: number, k: number): void {
    if (w.wait > 0) {
      w.wait--;
      if (w.wait < 1e6 && w.anim !== 'talk' && w.anim !== 'suspicious') w.anim = 'idle';
      return;
    }
    if (w.path.length === 0) {
      const home = this.world.map.spawns[this.rng.int(0, this.world.map.spawns.length - 1)]!;
      const goal = this.world.nearestFree({ x: home.x + this.rng.range(-9, 9), y: home.y + this.rng.range(-9, 9), level: 0 });
      w.path = this.world.findPath(w.pos, goal)?.filter((p) => p.level === 0) ?? [];
      w.wait = this.rng.int(10, 70);
      w.anim = this.rng.chance(0.3) ? 'talk' : 'idle';
      return;
    }
    const to = w.path[0]!;
    const dx = to.x - w.pos.x;
    const dy = to.y - w.pos.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.15) {
      w.path.shift();
      return;
    }
    const next = this.world.move(w.pos, { x: dx / d, y: dy / d }, SIM.WALK_SPEED, SIM.TICK_MS, () => true);
    if (Math.hypot(next.x - w.pos.x, next.y - w.pos.y) < 0.01) w.path = [];
    w.facing = facingFromVector(dx, dy);
    w.anim = 'walk';
    this.track(w.id, next, w.pos, w.facing, t, (k % 5) + 1);
    w.pos = next;
  }
}
