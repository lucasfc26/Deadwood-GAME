import type { ActorView, BodyView, FootprintView, PublicPlayer, Snapshot } from '@deadwood/protocol';
import { PERSON, PX_PER_Z, SIM, STOREY, VAULT, facingFromVector, vaultAt, vectorFromFacing, worldToScreen, type AnimId, type Facing, type Level, type Vault } from '@deadwood/shared';
import { Sprite } from '../gfx/sprite';
import { Effect } from '../gfx/world-pipeline';
import { ActorTrack, newPose, type ActorPose, type ServerClock } from '../sim/interpolation';
import type { Seats } from '../sim/stance';
import type { Grade } from './mood';
import { CARRY_CLIP, GUN_Z, HELD, PACE, WALK_CLIP } from './looks';
import type { Particles } from './particles';
import type { Skin, Wardrobe } from './skins';

const SHADE = 0x0b0d1c;
const SUN_SHADE = 0x24141c;
const FADE_MS = 180;

/** Something with a body in the world: the local player, another player, a shape in the dark or a ghost. */
export class Actor {
  readonly body: Sprite;
  readonly contact: Sprite;
  readonly cast: Sprite;
  readonly ring: Sprite;
  readonly held: Sprite;
  readonly track = new ActorTrack();
  readonly pose: ActorPose = newPose();
  skin: Skin | null = null;
  player: PublicPlayer | null = null;
  seen: ActorView['seen'] = 'clear';
  local = false;
  ally = false;
  x = 0;
  y = 0;
  level: Level = 0;
  facing: Facing = 0;
  anim: AnimId = 'idle';
  private animTime = 0;
  carrying: string | undefined;
  /** On a seat or inside a hideout. */
  rest: ActorView['rest'];
  /** World units above the floor: seats, steps. */
  rise = 0;
  /** 0..1, how much of the body a hideout has swallowed. */
  tuck = 0;
  speed = 0;
  alpha = 0;
  /** Projected position of the feet. */
  sx = 0;
  sy = 0;
  /** Distance walked since the last footstep. */
  stride = 0;
  /** Inside a building whose shell is standing between them and the viewer. */
  veiled = false;
  hovered = false;
  targetable = false;
  /** Shootouts: side, where the gun points (radians in the world) and whether bullets still go through them. */
  paint: number | null = null;
  aim: number | undefined;
  shield = false;
  /** On the way through a window, on the clock of whoever draws it. */
  vault: Vault | null = null;
  /** The last jump taken over from the server. */
  leapt = -1;
  /** 0..1 since coming back to life. */
  born = 1;
  readonly gun: Sprite;

  constructor(readonly id: string, fx: Particles) {
    this.body = new Sprite(fx.region('dot'));
    this.contact = new Sprite(fx.region('shadow'));
    this.cast = new Sprite(fx.region('dot'));
    this.ring = new Sprite(fx.region('ring'));
    this.held = new Sprite(fx.region('sack'));
    this.gun = new Sprite(fx.region('revolver'));
    this.contact.tint = 0x1c1018;
    this.cast.effect = Effect.fill;
    this.cast.tint = SUN_SHADE;
    this.contact.scaleX = 0.86 * PERSON;
    this.contact.scaleY = 0.78 * PERSON;
    this.body.scaleX = this.body.scaleY = this.cast.scaleX = PERSON;
  }

  get heightPx(): number {
    return (this.skin?.heightPx ?? 96) * PERSON;
  }

  /** Follows the jump through the window while it lasts. True while in it. */
  leap(now: number, dtMs: number): boolean {
    const v = this.vault;
    if (!v || now < v.startedAt) return false;
    if (now >= v.startedAt + VAULT.MS) {
      this.vault = null;
      return false;
    }
    const p = vaultAt(v, now);
    this.x = p.x;
    this.y = p.y;
    this.level = p.level;
    this.rise = p.z - p.level * STOREY;
    this.facing = facingFromVector(v.way.x, v.way.y);
    this.rest = undefined;
    this.speed = 0;
    this.play('vault', dtMs);
    return true;
  }

  /** Restarts the clip only when the animation really changes. */
  play(anim: AnimId, dtMs: number): void {
    if (anim !== this.anim) {
      const gait = (a: AnimId) => a === 'walk' || a === 'carry';
      if (!(gait(anim) && gait(this.anim))) this.animTime = 0;
      this.anim = anim;
    }
    let rate = 1;
    // Feet match the ground speed, so nobody skates while being interpolated or corrected.
    if (anim === 'walk') rate = Math.max(0.5, Math.min(1.6, this.speed / WALK_CLIP));
    if (anim === 'carry') rate = this.speed > 0.4 ? this.speed / CARRY_CLIP : 0;
    this.animTime += (dtMs / 1000) * rate;
  }

  layout(grade: Grade, shadows: boolean, time: number): void {
    const z = this.level * STOREY + this.rise;
    const p = worldToScreen(this.x, this.y, z);
    this.sx = p.sx;
    this.sy = p.sy;
    const ghost = this.seen === 'ghost';
    const dark = this.seen === 'silhouette';
    const lift = ghost ? 9 + Math.sin(time * 1.9 + this.sx * 0.01) * 3 : 0;
    const f = vectorFromFacing(this.facing);
    // Whoever sits is in front of the back of the seat, or behind it when it is turned away.
    const seated = this.rest === 'seat' ? (f.dx + f.dy > 0 ? 0.3 : -0.3) : 0;
    const depth = this.x + this.y + seated + (this.veiled ? 6 : 0);
    const frame = this.skin?.frame(this.anim, this.facing, this.animTime);
    const b = this.body;
    if (frame) {
      b.region = frame.region;
      b.flip = frame.flip;
    }
    b.x = p.sx;
    b.y = p.sy - lift;
    b.depth = depth;
    b.effect = dark ? Effect.fill : Effect.normal;
    b.tint = dark ? SHADE : ghost ? 0xa9d4ff : 0xffffff;
    const shown = 1 - this.tuck;
    b.alpha = this.alpha * this.born * (ghost ? 0.5 : dark ? 0.94 : this.veiled ? 0.5 : 1) * shown;

    const c = this.contact;
    c.x = p.sx;
    c.y = p.sy;
    c.alpha = this.alpha * (this.rest ? 0 : ghost ? 0.12 : this.veiled ? 0 : dark ? 0.34 : 0.5);

    const s = this.cast;
    s.region = b.region;
    s.flip = b.flip;
    s.x = p.sx;
    s.y = p.sy;
    const h = b.region.ay * PERSON;
    s.scaleY = grade.sunLength * PERSON;
    s.skew = h * grade.sunSlant;
    s.alpha = shadows && !this.rest && !ghost && !dark && !this.veiled ? this.alpha * grade.sunAlpha : 0;

    const r = this.ring;
    r.x = p.sx;
    r.y = p.sy;
    const pulse = 1 + Math.sin(time * 4) * 0.04;
    const mark = this.targetable || this.hovered;
    r.scaleX = r.scaleY = (mark ? 0.62 : 0.5) * PERSON * pulse;
    r.tint = this.targetable ? 0xff6a4a : this.hovered ? 0xffe9b0 : this.paint !== null ? this.paint : this.ally ? 0xd8483c : 0xffd98a;
    r.alpha = this.alpha * (mark ? 0.95 : this.rest ? 0 : this.paint !== null && !ghost ? 0.85 : this.ally ? 0.62 : this.local ? 0.34 : 0);

    if (this.shield && !ghost) b.alpha *= 0.55 + 0.3 * Math.sin(time * 14);
    const w = this.gun;
    w.alpha = this.aim !== undefined && !ghost && this.anim !== 'death' ? b.alpha : 0;
    if (this.aim !== undefined) {
      const dx = Math.cos(this.aim);
      const dy = Math.sin(this.aim);
      const turn = Math.atan2((dx + dy) / 2, dx - dy);
      w.x = p.sx + Math.cos(turn) * 27 * PERSON;
      w.y = p.sy - GUN_Z * PX_PER_Z + Math.sin(turn) * 17 * PERSON;
      w.rotation = turn;
      w.scaleX = 0.85 * PERSON;
      // Never upside down.
      w.scaleY = Math.cos(turn) < 0 ? -0.85 * PERSON : 0.85 * PERSON;
      w.depth = depth + (dx + dy > 0 ? 0.03 : -0.03);
    }

    const o = this.held;
    o.alpha = this.carrying && !dark ? b.alpha : 0;
    if (o.alpha > 0) {
      // In front of the chest, or behind the back when facing away.
      const away = this.facing >= 3 && this.facing <= 5;
      const side = this.facing === 6 || this.facing === 7 || this.facing === 5 ? 1 : this.facing === 2 || this.facing === 1 || this.facing === 3 ? -1 : 0;
      const bob = Math.abs(Math.sin(this.animTime * 7)) * (this.speed > 0.4 ? 2.5 : 0);
      const big = this.carrying === 'body';
      o.x = p.sx + side * 13 * PERSON;
      o.y = p.sy - lift - (big ? 62 : 40) * PERSON - bob;
      o.depth = depth + (away && !big ? -0.02 : 0.02);
      o.scaleX = o.scaleY = (big ? 1.05 : 0.8) * PERSON;
    }
  }
}


interface Corpse {
  sprite: Sprite;
  contact: Sprite;
  view: BodyView;
  alpha: number;
  stamp: number;
  facing: Facing;
  sx: number;
  sy: number;
  hovered: boolean;
  targetable: boolean;
  /** Seconds since the fall; a body that was already there starts at the end of the clip. */
  age: number;
}

export class Actors {
  readonly local: Actor;
  private readonly remote = new Map<string, Actor>();
  private readonly corpses = new Map<string, Corpse>();
  /** Bodies of the condemned, behind bars. The snapshot never mentions them: everybody knows where they are. */
  private readonly prisoners = new Map<string, Actor>();
  /** What prisoners look at: the middle of the courtroom. */
  hall = { x: 0, y: 0 };
  private players = new Map<string, PublicPlayer>();
  private allies = new Set<string>();
  private readonly prints: Sprite[] = [];
  private readonly printAt = new Map<number, number>();
  private printCount = 0;
  private stamp = 0;
  private lastPrints = 0;
  /** Sprites under the actors, in the order they must be drawn. */
  readonly floor: Sprite[] = [];
  /** Sprites sorted with the scenery. */
  readonly standing: Sprite[] = [];

  constructor(you: string, private readonly fx: Particles, private readonly wardrobe: Wardrobe, private readonly seats: Seats) {
    this.local = new Actor(you, fx);
    this.local.local = true;
    this.local.alpha = 1;
  }

  setPlayers(players: readonly PublicPlayer[]): void {
    this.players = new Map(players.map((p) => [p.id, p]));
    this.dress(this.local);
    for (const a of this.remote.values()) this.dress(a);
    for (const c of this.corpses.values()) this.dressCorpse(c);
    this.lockUp(players);
  }
  setAllies(ids: readonly string[]): void {
    this.allies = new Set(ids);
    for (const a of this.remote.values()) a.ally = this.allies.has(a.id);
  }
  playerOf(id: string): PublicPlayer | undefined {
    return this.players.get(id);
  }

  private lockUp(players: readonly PublicPlayer[]): void {
    for (const p of players) {
      if (!p.cell) continue;
      let a = this.prisoners.get(p.id);
      if (!a) {
        a = new Actor(`cell:${p.id}`, this.fx);
        this.prisoners.set(p.id, a);
      }
      a.x = p.cell.x;
      a.y = p.cell.y;
      a.facing = facingFromVector(this.hall.x - a.x, this.hall.y - a.y);
      a.player = p;
      a.skin = this.wardrobe.of(p.appearance) ?? this.wardrobe.stranger;
    }
    for (const id of this.prisoners.keys()) if (!players.some((p) => p.id === id && p.cell)) this.prisoners.delete(id);
  }

  /** Shootouts: everybody wears the colour of their side, and hostages stand out. */
  sides = false;

  private dress(a: Actor): void {
    const player = a.seen === 'silhouette' ? null : (this.players.get(a.id) ?? null);
    a.player = player;
    a.paint = this.sides && player ? Number.parseInt(player.color.slice(1), 16) : null;
    a.skin = (player && this.wardrobe.of(player.appearance)) ?? this.wardrobe.stranger;
  }

  applySnapshot(s: Snapshot): void {
    const stamp = ++this.stamp;
    for (const view of s.actors) {
      let a = this.remote.get(view.id);
      if (!a) {
        a = new Actor(view.id, this.fx);
        a.seen = view.seen;
        a.ally = this.allies.has(view.id);
        this.dress(a);
        this.remote.set(view.id, a);
      }
      a.track.push(s.t, view);
      a.aim = view.aim;
      a.shield = view.shield === true;
      if (view.vault && view.vault.startedAt !== a.leapt) {
        a.vault = view.vault;
        a.leapt = view.vault.startedAt;
      } else if (view.anim === 'death') a.vault = null;
    }
    for (const a of this.remote.values()) if (a.track.lastT < s.t) a.track.absent(s.t);

    for (const view of s.bodies) {
      let c = this.corpses.get(view.id);
      if (!c) {
        // Any stable facing will do; it says nothing about how it happened.
        let hash = 0;
        for (const ch of view.id) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
        const fallen = view.playerId ? this.remote.get(view.playerId) : undefined;
        const witnessed = fallen !== undefined && fallen.alpha > 0.4 && Math.hypot(fallen.x - view.x, fallen.y - view.y) < 1.5;
        c = {
          age: witnessed ? 0 : 1e4,
          sprite: new Sprite(this.fx.region('dot')), contact: new Sprite(this.fx.region('shadow')), view, alpha: 0, stamp, sx: 0, sy: 0,
          facing: witnessed ? fallen.facing : (Math.abs(hash) % 8) as Facing, hovered: false, targetable: false,
        };
        c.contact.tint = 0x1c1018;
        c.sprite.scaleX = c.sprite.scaleY = PERSON;
        this.corpses.set(view.id, c);
      }
      c.view = view;
      c.stamp = stamp;
      this.dressCorpse(c);
    }
    if (s.footprints) this.setFootprints(s.footprints, s.t);
  }

  private dressCorpse(c: Corpse): void {
    const known = c.view.playerId ? this.players.get(c.view.playerId) : undefined;
    const skin = (known && this.wardrobe.of(known.appearance)) ?? this.wardrobe.stranger;
    const frame = skin?.frame('death', c.facing, c.age);
    if (frame) {
      c.sprite.region = frame.region;
      c.sprite.flip = frame.flip;
    }
    c.sprite.effect = known ? Effect.normal : Effect.fill;
    c.sprite.tint = known ? 0xe6dad6 : SHADE;
  }

  private setFootprints(list: readonly FootprintView[], t: number): void {
    this.lastPrints = t;
    const next = new Map<number, number>();
    let n = 0;
    for (const f of list) {
      let s = this.prints[n];
      if (!s) {
        s = new Sprite(this.fx.region('sole0'));
        this.prints.push(s);
      }
      const p = worldToScreen(f.x, f.y, f.level * STOREY);
      s.region = this.fx.region(`sole${Math.max(0, Math.min(5, f.sole)) as 0 | 1 | 2 | 3 | 4 | 5}`);
      // Left and right foot alternate.
      const side = f.id % 2 === 0 ? 4 : -4;
      const angle = f.facing * (Math.PI / 4) + Math.PI;
      s.x = p.sx + Math.cos(angle) * side;
      s.y = p.sy + Math.sin(angle) * side * 0.5;
      s.rotation = angle;
      s.scaleX = 0.5;
      s.scaleY = 0.5 * (0.62 + 0.38 * Math.abs(Math.sin(angle)));
      s.tint = 0x3a2216;
      s.alpha = 0.55 * Math.min(1, f.fresh * 1.15) * (this.printAt.has(f.id) ? 1 : 0.8);
      next.set(f.id, n);
      n++;
    }
    this.printAt.clear();
    for (const [id, i] of next) this.printAt.set(id, i);
    this.printCount = n;
  }

  /**
   * @param veiled is the actor behind the shell of a building the viewer is not in (seen through a window)?
   * @param sees is this spot on the ground floor in plain view? Only asked about prisoners: the server settles the rest
   * @param extra other things that stand among the actors
   */
  update(
    dtMs: number, localNow: number, clock: ServerClock, grade: Grade, shadows: boolean, time: number,
    veiled: (a: Actor) => boolean, sees: (a: Actor) => boolean, onStep: (a: Actor) => void, extra: readonly Sprite[],
  ): void {
    const t = clock.renderTime(localNow);
    const fade = dtMs / FADE_MS;
    this.floor.length = this.standing.length = 0;
    if (t - this.lastPrints < 4000) for (let i = 0; i < this.printCount; i++) this.floor.push(this.prints[i]!);

    for (const [id, a] of this.remote) {
      const p = a.track.sample(t, a.pose);
      a.alpha = p.present ? Math.min(1, a.alpha + fade) : Math.max(0, a.alpha - fade);
      if (!p.present && a.alpha === 0) {
        if (t - a.track.lastT > 4000) this.remote.delete(id);
        continue;
      }
      if (p.present) {
        const moved = Math.hypot(p.x - a.x, p.y - a.y);
        a.stride += moved < 1 ? moved : 0;
        a.x = p.x;
        a.y = p.y;
        a.level = p.level;
        a.facing = p.facing;
        a.speed = p.speed;
        a.carrying = p.carrying;
        a.rest = p.rest;
        a.rise = p.rest === 'seat' ? this.seats.rise(p.x, p.y, p.level) : 0;
        if (a.seen !== p.seen) {
          a.seen = p.seen;
          this.dress(a);
        }
      }
      // Close enough to notice somebody in a hideout: a shape among the straw, not a person standing outside it.
      a.tuck += ((a.rest === 'hide' ? 0.6 : 0) - a.tuck) * Math.min(1, dtMs / 90);
      // The outstretched arm of a voter also points a gun.
      if (!a.leap(t, dtMs)) {
        if (a.anim === 'death' && p.anim !== 'death' && a.seen === 'clear') a.born = 0;
        a.play(a.aim !== undefined && p.anim === 'idle' ? 'vote' : p.anim === 'vault' ? 'idle' : p.anim, dtMs);
      }
      this.place(a, dtMs, grade, shadows, time, veiled, onStep);
    }
    if (this.local.skin) this.place(this.local, dtMs, grade, shadows, time, veiled, onStep);
    for (const a of this.prisoners.values()) {
      a.alpha = Math.max(0, Math.min(1, a.alpha + (sees(a) ? fade : -fade)));
      if (a.alpha === 0) continue;
      a.play('idle', dtMs);
      this.place(a, dtMs, grade, shadows, time, veiled, onStep);
    }

    for (const [id, c] of this.corpses) {
      const present = c.stamp === this.stamp;
      c.alpha = present ? Math.min(1, c.alpha + fade) : c.alpha - fade;
      if (c.alpha <= 0 && !present) {
        this.corpses.delete(id);
        continue;
      }
      if (c.age < 5) {
        c.age += dtMs / 1000;
        this.dressCorpse(c);
      }
      const p = worldToScreen(c.view.x, c.view.y, c.view.level * STOREY);
      c.sx = c.sprite.x = c.contact.x = p.sx;
      c.sy = c.sprite.y = c.contact.y = p.sy;
      c.sprite.depth = c.view.x + c.view.y - 0.25;
      c.sprite.alpha = c.alpha;
      c.contact.scaleX = c.hovered || c.targetable ? 1.7 * PERSON : 1.5 * PERSON;
      c.contact.scaleY = 1.2 * PERSON;
      c.contact.tint = c.targetable ? 0xff6a4a : c.hovered ? 0xffe9b0 : 0x1c1018;
      c.contact.alpha = c.alpha * 0.5;
      this.floor.push(c.contact);
      this.standing.push(c.sprite);
    }
    for (const s of extra) this.standing.push(s);
    if (this.fx.world.length > 0) for (const s of this.fx.world) this.standing.push(s);
    sortByDepth(this.standing);
  }

  private place(a: Actor, dtMs: number, grade: Grade, shadows: boolean, time: number, veiled: (a: Actor) => boolean, onStep: (a: Actor) => void): void {
    a.veiled = veiled(a);
    a.born = Math.min(1, a.born + dtMs / 650);
    if (a.carrying) a.held.region = this.fx.region(HELD[a.carrying] ?? 'sack');
    a.layout(grade, shadows, time);
    if (a.stride > PACE) {
      a.stride = 0;
      if (a.seen !== 'ghost') onStep(a);
    }
    if (a.cast.alpha > 0) this.floor.push(a.cast);
    this.floor.push(a.contact);
    if (a.ring.alpha > 0) this.floor.push(a.ring);
    this.standing.push(a.body);
    if (a.held.alpha > 0) this.standing.push(a.held);
    if (a.gun.alpha > 0) this.standing.push(a.gun);
  }

  *visible(): Iterable<Actor> {
    for (const a of this.remote.values()) if (a.alpha > 0.02) yield a;
  }
  *inCells(): Iterable<Actor> {
    for (const a of this.prisoners.values()) if (a.alpha > 0.02) yield a;
  }
  /** Everybody with a name over their head. */
  *named(): Iterable<Actor> {
    yield* this.visible();
    yield* this.inCells();
  }
  *bodies(): Iterable<Corpse> {
    yield* this.corpses.values();
  }
  find(id: string): Actor | null {
    if (id === this.local.id) return this.local;
    const a = this.remote.get(id);
    return a && a.alpha > 0.02 ? a : null;
  }
}

/** Insertion sort: the list is short and nearly ordered from one frame to the next. */
export function sortByDepth(list: Sprite[]): void {
  for (let i = 1; i < list.length; i++) {
    const s = list[i]!;
    let j = i - 1;
    while (j >= 0 && list[j]!.depth > s.depth) {
      list[j + 1] = list[j]!;
      j--;
    }
    list[j + 1] = s;
  }
}
