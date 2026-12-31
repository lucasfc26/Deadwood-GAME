import type { ActorView, GameStart, ShootoutState, Snapshot } from '@deadwood/protocol';
import { GUN, SHERIFFS, SIM, type PlayerId, type Rng, type WorldPos } from '@deadwood/shared';
import type { BotMind, MatchEngine, Outbound } from '../contracts.js';

/**
 * A gunslinger run by the server. Like the other bots it only knows what its player is sent. It reacts late and its
 * hand shakes, so that somebody who aims with care wins the duel.
 */
export class ShootoutBot implements BotMind {
  private path: WorldPos[] = [];
  private seq = 0;
  private nonce = 0;
  private stuck = 0;
  private last = { x: 0, y: 0 };
  private going = false;
  private state: ShootoutState;
  private fighting = false;
  /** Since when the current enemy is in view, and how long to aim at them. */
  private target: { id: PlayerId; since: number; hold: number; aiming: boolean } | null = null;
  private strafe = { x: 0, y: 0, until: 0 };
  /** Last place worth a look: a shot heard, an enemy lost. */
  private lead: WorldPos | null = null;
  private alive = true;
  private nextAntic = 0;
  private pauseUntil = 0;
  private readonly friends: ReadonlySet<string>;
  private readonly magazine: number;
  private readonly lawful: boolean;
  private readonly haven: string | null;
  private readonly rescue: boolean;
  /** Which of the two houses this one cares about first. */
  private readonly favourite: number;

  constructor(readonly id: PlayerId, start: GameStart, private readonly engine: MatchEngine, private readonly rng: Rng) {
    this.state = start.shootout!.state;
    this.rescue = start.settings.mode === 'rescue';
    this.haven = start.shootout!.haven?.buildingId ?? null;
    const team = this.state.scores.find((s) => s.id === id)?.team ?? 0;
    this.lawful = this.rescue && team === SHERIFFS;
    this.friends = new Set([...this.state.scores.filter((s) => s.team === team).map((s) => s.id), ...this.state.hostages.map((h) => h.id)]);
    this.magazine = start.settings.shootout.magazine;
    this.favourite = rng.int(0, 1);
  }

  receive(o: Outbound): void {
    if (o.event === 'shootout:state') {
      this.state = o.payload;
      // The hostages moved on: so must the plan.
      if (this.rescue && !this.fighting) this.path = [];
    } else if (o.event === 'game:self') this.alive = o.payload.alive;
    else if (o.event === 'game:cue' && o.payload.kind === 'gunshot' && o.payload.actorId !== this.id && this.rng.chance(this.rescue ? 0.15 : 0.45)) {
      this.lead = this.engine.world.nearestFree({ x: o.payload.x, y: o.payload.y, level: o.payload.level });
      if (!this.rescue) this.path = [];
    }
  }

  /** Sitting down, a dive into the hay, a jump through a window: only when nothing presses. */
  private idle(s: Snapshot): boolean {
    if (s.t < this.pauseUntil) return true;
    if (this.rescue || s.t < this.nextAntic || this.lead) return false;
    const thing = this.engine.world.map.interactables.find((i) => ['window', 'hide', 'sit', 'pray', 'drink'].includes(i.kind) && i.level === s.you.level && Math.hypot(i.x - s.you.x, i.y - s.you.y) < i.radius);
    if (!thing) return false;
    this.nextAntic = s.t + this.rng.range(12_000, 30_000);
    if (!this.engine.command(this.id, { type: 'interact', data: { nonce: this.next(), targetId: thing.id } }).ok) return false;
    this.stop();
    this.path = [];
    if (thing.kind !== 'window') this.pauseUntil = s.t + this.rng.range(2000, 5000);
    return true;
  }

  think(all: Snapshot): void {
    // However far a screen shows people, a bot only minds those close enough to matter.
    const s: Snapshot = { ...all, actors: all.actors.filter((a) => a.level === all.you.level && Math.hypot(a.x - all.you.x, a.y - all.you.y) <= SIM.DAY_SIGHT) };
    if (!this.alive || s.you.frozen || !s.gun) {
      this.target = null;
      this.path = [];
      return this.stop();
    }
    if (s.you.busyUntil > s.t) return;
    const foe = this.pickFoe(s);
    this.fighting = foe !== null;
    if (foe) {
      this.pauseUntil = 0;
      this.fight(s, foe);
    }
    else {
      if (this.target) {
        if (this.target.aiming) this.gun(s, 0, 'rest');
        this.target = null;
        this.path = [];
      }
      if (s.gun.ammo <= Math.ceil(this.magazine / 3) && s.gun.reloadUntil === 0 && s.gun.ammo < this.magazine) this.engine.command(this.id, { type: 'reload', data: { nonce: this.next() } });
      if (!this.idle(s)) this.travel(s);
    }
  }

  // ---------------------------------------------------------------- fighting

  private pickFoe(s: Snapshot): ActorView | null {
    let best: ActorView | null = null;
    let min: number = GUN.RANGE - 3;
    for (const a of s.actors) {
      if (this.friends.has(a.id) || a.seen !== 'clear' || a.anim === 'death' || a.shield) continue;
      const d = Math.hypot(a.x - s.you.x, a.y - s.you.y) - (a.id === this.target?.id ? 2 : 0)
        // Whoever leads a hostage matters more than whoever is closest.
        - (this.rescue && this.state.hostages.some((h) => h.by === a.id) ? 8 : 0);
      // From the street one sees over barrels and carts, but a bullet does not get past them.
      if (d >= min || !this.engine.world.lineOfSight(s.you, a, (id) => s.openDoors.includes(id))) continue;
      min = d;
      best = a;
    }
    return best;
  }

  private fight(s: Snapshot, foe: ActorView): void {
    const gun = s.gun!;
    const dx = foe.x - s.you.x;
    const dy = foe.y - s.you.y;
    const d = Math.hypot(dx, dy) || 1;
    this.lead = { x: foe.x, y: foe.y, level: foe.level };
    if (this.target?.id !== foe.id) this.target = { id: foe.id, since: s.t + this.rng.range(250, 700), hold: this.rng.range(500, 1300) + d * 25, aiming: false };
    const t = this.target;
    const angle = Math.atan2(dy, dx) + this.rng.range(-1, 1) * 0.06;
    if (gun.reloadUntil === 0 && s.t >= t.since) {
      if (!t.aiming) {
        t.aiming = true;
        t.since = s.t;
      }
      const ripe = s.t - t.since >= t.hold && s.t >= gun.nextShotAt;
      this.gun(s, angle, ripe ? 'fire' : 'aim');
      if (ripe) this.target = { id: foe.id, since: s.t + this.rng.range(50, 350), hold: this.rng.range(500, 1200) + d * 25, aiming: false };
    }
    // Never stands still in the open; a rescuer keeps heading home.
    if (this.lawful && this.state.hostages.some((h) => h.by === this.id)) return this.travel(s);
    if (s.t >= this.strafe.until) {
      const side = this.rng.chance(0.5) ? 1 : -1;
      const push = d > 11 ? 0.7 : d < 4 ? -0.8 : this.rng.range(-0.4, 0.4);
      const x = (-dy / d) * side + (dx / d) * push;
      const y = (dx / d) * side + (dy / d) * push;
      const len = Math.hypot(x, y) || 1;
      const rest = this.rng.chance(0.25) ? 0 : 1;
      this.strafe = { x: (x / len) * rest, y: (y / len) * rest, until: s.t + this.rng.range(450, 1300) };
    }
    this.going = false;
    this.path = [];
    this.push(this.strafe.x, this.strafe.y);
  }
  private gun(s: Snapshot, angle: number, state: 'aim' | 'fire' | 'rest'): void {
    this.engine.aim?.(this.id, { angle, state, at: s.t });
  }

  // ---------------------------------------------------------------- getting around

  private travel(s: Snapshot): void {
    const w = this.engine.world;
    if (this.rescue && this.handle(s)) return;
    if (this.path.length === 0) {
      const to = this.destination();
      this.path = to ? (w.findPath(s.you, to) ?? []) : [];
      if (this.path.length === 0) return this.stop();
    }
    this.walk(s);
  }

  /** Hostages within reach. True when there is nothing else to do right now. */
  private handle(s: Snapshot): boolean {
    for (const h of this.state.hostages) {
      const seen = s.actors.find((a) => a.id === h.id);
      if (!seen || seen.level !== s.you.level || Math.hypot(seen.x - s.you.x, seen.y - s.you.y) > 1.6) continue;
      const wanted = this.lawful ? (h.state === 'held' || h.state === 'loose') && !this.state.hostages.some((x) => x.by === this.id) : h.state === 'loose';
      if (!wanted) continue;
      this.stop();
      this.path = [];
      return this.engine.command(this.id, { type: 'interact', data: { nonce: this.next(), targetId: h.id } }).ok;
    }
    return false;
  }

  private destination(): WorldPos | null {
    const w = this.engine.world;
    const { rng } = this;
    const free = (x: number, y: number, level: 0 | 1 = 0): WorldPos => w.nearestFree({ x, y, level });
    if (this.rescue) {
      const mine = this.state.hostages.find((h) => h.by === this.id);
      if (mine) return free(w.map.trial.center.x, w.map.trial.center.y);
      const loose = this.state.hostages.find((h) => h.state === 'loose');
      if (loose && rng.chance(0.75)) return free(loose.x, loose.y, loose.level);
      const taken = this.state.hostages.find((h) => h.state === 'following');
      if (this.lawful) {
        const next = this.state.hostages[this.favourite]?.state === 'held' ? this.state.hostages[this.favourite] : this.state.hostages.find((h) => h.state === 'held');
        if (next) return free(next.x, next.y, next.level);
      } else if (taken) {
        // Cut them off on the way to the sheriff's.
        const b = w.map.buildings.find((x) => x.id === this.haven);
        const k = rng.range(0.35, 0.9);
        if (b) return free(taken.x + (b.rect.x + b.rect.w / 2 - taken.x) * k + rng.range(-3, 3), taken.y + (b.rect.y + b.rect.h / 2 - taken.y) * k + rng.range(-3, 3));
      } else {
        const alarm = this.state.hostages.find((h) => h.alarm);
        if (alarm) return free(alarm.x, alarm.y);
        const post = this.state.hostages[this.favourite] ?? this.state.hostages[0];
        if (post) return rng.chance(0.85) ? free(post.x, post.y) : free(post.x + rng.range(-7, 7), post.y + rng.range(-7, 7));
      }
    }
    if (this.lead) {
      const to = this.lead;
      this.lead = null;
      return to;
    }
    const { plaza, width, height } = w.map;
    return free(plaza.x + rng.range(-0.38, 0.38) * width, plaza.y + rng.range(-0.38, 0.38) * height);
  }

  private walk(s: Snapshot): void {
    if (Math.hypot(this.last.x - s.you.x, this.last.y - s.you.y) < 0.05) this.stuck++;
    else this.stuck = 0;
    this.last = { x: s.you.x, y: s.you.y };
    const next = this.path[0];
    if (next && next.level !== s.you.level) {
      const resume = this.path.findIndex((q) => q.level === s.you.level);
      if (resume > 0 && Math.hypot(this.path[resume]!.x - s.you.x, this.path[resume]!.y - s.you.y) < 1.5) this.path.splice(0, resume);
      else if (this.stuck > 4) this.path = [];
    }
    if (this.stuck >= 1) {
      const door = this.engine.world.map.interactables.find((i) => i.kind === 'door' && i.refId && !s.openDoors.includes(i.refId) && i.level === s.you.level && Math.hypot(i.x - s.you.x, i.y - s.you.y) <= i.radius);
      if (door) this.engine.command(this.id, { type: 'interact', data: { nonce: this.next(), targetId: door.id } });
      else if (this.stuck > 6) {
        this.path = [];
        this.stuck = 0;
      }
    }
    this.going = true;
    this.steer(s.you);
  }

  steer(pos: WorldPos): void {
    if (!this.going) return;
    while (this.path.length > 0 && this.path[0]!.level === pos.level && Math.hypot(this.path[0]!.x - pos.x, this.path[0]!.y - pos.y) < 0.24) this.path.shift();
    const next = this.path[0];
    if (!next) return this.stop();
    if (next.level !== pos.level) return this.climb(pos);
    const d = Math.hypot(next.x - pos.x, next.y - pos.y) || 1;
    this.push((next.x - pos.x) / d, (next.y - pos.y) / d);
  }
  /** Into the steps: walking is all it takes. */
  private climb(pos: WorldPos): void {
    const s = this.engine.world.map.stairs.find((x) => {
      const here = pos.level === 0 ? x.bottom : x.top;
      return Math.hypot(here.x - pos.x, here.y - pos.y) < 1.5;
    });
    if (!s) return;
    const [a, b] = pos.level === 0 ? [s.bottom, s.top] : [s.top, s.bottom];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    this.push((b.x - a.x) / d, (b.y - a.y) / d);
  }
  private push(dx: number, dy: number): void {
    this.engine.input(this.id, { seq: ++this.seq, dx, dy });
  }
  private stop(): void {
    this.going = false;
    this.push(0, 0);
  }
  private next(): string {
    return `${this.id}-${++this.nonce}`;
  }
}
