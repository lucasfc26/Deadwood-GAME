import type { ActorView, BodyView, FootprintView, PublicPlayer, Snapshot } from '@deadwood/protocol';
import { PERSON, STOREY, VAULT, vaultAt, vectorFromFacing, type AnimId, type Appearance, type Facing, type Level, type Vault } from '@deadwood/shared';
import type { LiveBody, LiveItem, LiveTown, OwnBody, Reach } from '../../contracts';
import { CARRY_CLIP, HELD, PACE, STRANGER, WALK_CLIP } from '../scene/looks';
import { ActorTrack, newPose, type ServerClock } from '../sim/interpolation';
import type { Seats } from '../sim/stance';
import { wrap } from './controls';

export const yawOf = (dx: number, dy: number): number => Math.atan2(dx, dy);
export const yawFrom = (f: Facing): number => { const v = vectorFromFacing(f); return yawOf(v.dx, v.dy); };
const FADE_MS = 180;
/** Somebody back from the dead takes this long to appear. */
const REBIRTH_MS = 650;
/** Height at which a gun is aimed, and how far in front of the chest. */
export const AIM_Z = 0.6;
const AIM_AHEAD = 0.36, GUN_SIZE = 1.05;
const reach = (): Reach => ({ x: 0, y: 0, z: 0, weight: 0, fist: 0.8 });

/** One body in the town, whoever it belongs to. */
export class Person {
  body: LiveBody | null = null;
  readonly track = new ActorTrack();
  readonly pose = newPose();
  player: PublicPlayer | null = null;
  seen: ActorView['seen'] = 'clear';
  ally = false;
  x = 0; y = 0;
  level: Level = 0;
  /** Where it is turning to. */
  yaw = 0;
  rise = 0;
  tuck = 0;
  speed = 0;
  stride = 0;
  alpha = 0;
  anim: AnimId = 'idle';
  carrying: string | undefined;
  rest: ActorView['rest'];
  aim: number | undefined;
  shield = false;
  /** On the way through a window, on the clock of whoever draws it. */
  vault: Vault | null = null;
  /** The gun jumps after a shot. */
  kick = 0;
  /** 0 = arms at the side, 1 = both on the gun. */
  private raise = 0;
  private raisedFor = 0;
  private pointing = 0;
  private legs = 0;
  private readonly arms = { left: reach(), right: reach() };
  /** 0..1 since coming back to life. */
  born = 1;
  /** Set while the camera looks through this person's eyes. */
  own: OwnBody | null = null;
  targetable = false;
  hovered = false;
  private dressed = '';
  private turned = false;
  constructor(readonly id: string, readonly local = false) {}

  wear(town: LiveTown, look: Appearance): void {
    const k = JSON.stringify(look);
    if (k === this.dressed) return;
    this.undress(town); this.dressed = k; this.body = town.addBody(look); this.turned = false;
  }
  /** Falls as the very body that was standing there, whatever it was doing. */
  bequeath(to: Person): void { to.body = this.body; to.dressed = this.dressed; to.turned = this.turned; this.body = null; this.dressed = ''; }
  undress(town: LiveTown): void { if (this.body) town.removeBody(this.body); this.body = null; this.dressed = ''; }
  get z(): number { return this.level * STOREY + this.rise; }
  get top(): number { return this.z + (this.body?.height ?? 1.5); }

  place(town: LiveTown, dtMs: number, time: number, indoors: boolean, hidden: boolean): void {
    const b = this.body; if (!b) return;
    const ghost = this.seen === 'ghost', dark = this.seen === 'silhouette', { own } = this, lift = ghost && !own ? 0.12 + 0.05 * Math.sin(time * 1.9 + this.x) : 0;
    b.x = this.x; b.y = this.y; b.z = this.z + lift; b.look = ghost ? 'ghost' : dark ? 'dark' : 'clear'; b.indoors = indoors; b.hidden = hidden;
    // People turn round; they do not snap from one of eight directions to the next.
    const armed = this.aim !== undefined && !ghost && this.anim !== 'death' && this.anim !== 'vault';
    if (armed) { this.pointing = yawOf(Math.cos(this.aim!), Math.sin(this.aim!)); this.raisedFor = 320; } else this.raisedFor -= dtMs;
    // The arms stay up for a moment after the shot.
    const up = this.raisedFor > 0 && this.anim !== 'death' && this.anim !== 'vault'; this.raise += ((up ? 1 : 0) - this.raise) * (1 - Math.exp(-dtMs / (up ? 70 : 110))); if (this.raise < 0.01) this.raise = 0;
    this.kick *= Math.exp(-dtMs / 90);
    const to = up ? this.pointing : this.yaw;
    b.yaw = this.turned ? wrap(b.yaw + wrap(to - b.yaw) * (1 - Math.exp(-dtMs / 70))) : to; this.turned = true;
    b.own = own; if (own) b.yaw = own.yaw;
    this.born = Math.min(1, this.born + dtMs / REBIRTH_MS);
    b.alpha = this.alpha * this.born * (1 - this.tuck) * (this.shield && !ghost ? 0.55 + 0.3 * Math.sin(time * 14) : 1);
    const rate = this.anim === 'walk' ? Math.max(0.5, Math.min(1.6, this.speed / WALK_CLIP)) : this.anim === 'carry' ? (this.speed > 0.4 ? this.speed / CARRY_CLIP : 0) : 1;
    // Walking one way and aiming another: the legs go where the feet do, backwards if need be.
    let twist = up && !own && this.anim === 'walk' ? wrap(this.yaw - b.yaw) : 0; const backwards = own ? own.backwards : Math.abs(twist) > 1.75;
    if (!own && backwards) twist = wrap(twist - Math.PI);
    this.legs += (Math.max(-1.1, Math.min(1.1, twist)) - this.legs) * (1 - Math.exp(-dtMs / 90)); if (Math.abs(this.legs) < 0.01) this.legs = 0; b.legs = this.legs;
    b.play(this.anim, backwards && this.anim !== 'idle' ? -rate : rate);
    b.arms = own ? null : this.handle(town, b, dark || ghost);
    if (b.alpha < 0.05 || hidden) return;
    if (!this.rest && !this.vault && this.anim !== 'death') town.sprites.add('dot', this.x, this.y, this.z + 0.02, 0.62 * PERSON, 0x140c0a, 0.85 * b.alpha * (ghost ? 0.25 : 1), { flat: true });
    const mark = this.targetable ? 0xff6a4a : this.hovered ? 0xffe9b0 : this.ally ? 0xd8483c : 0;
    if (mark) town.sprites.add('ring', this.x, this.y, this.z + 0.03, this.targetable || this.hovered ? 0.6 : 0.45, mark, 0.9 * this.alpha, { flat: true, glow: true });
    if (own) return;
    if (this.carrying && !dark) {
      const k: LiveItem = HELD[this.carrying] ?? 'sack', big = k === 'bundle', s = Math.sin(b.yaw) * PERSON, c = Math.cos(b.yaw) * PERSON;
      town.item(k, this.x + s * (big ? 0.05 : 0.34), this.y + c * (big ? 0.05 : 0.34), b.z + (big ? 1.02 : 0.5) * PERSON, b.yaw, PERSON);
    }
  }
  /** Both hands on the gun, or one on the window sill. */
  private handle(town: LiveTown, b: LiveBody, plain: boolean): LiveBody['arms'] {
    const { left, right } = this.arms, v = this.vault, s = Math.sin(b.yaw), c = Math.cos(b.yaw);
    left.weight = right.weight = 0;
    if (v) {
      const k = this.vaulted, w = Math.max(0, Math.min(1, (k - VAULT.GRAB) / 0.12, (VAULT.FREE - k) / 0.1));
      if (w === 0) return null;
      [right.x, right.z, right.y] = sillGrip(v); right.weight = w; right.fist = 0.2;
      return this.arms;
    }
    if (this.raise === 0) return null;
    const r = this.raise, gx = this.x + s * (AIM_AHEAD - 0.07 * this.kick) - c * 0.05, gy = this.y + c * (AIM_AHEAD - 0.07 * this.kick) + s * 0.05, gz = b.z + AIM_Z + 0.05 * this.kick - 0.12 * (1 - r);
    // As far from the gun as in first person, where one can see it from close by.
    const put = (h: Reach, side: number, up: number, ahead: number): void => { const k = GUN_SIZE / 1.3; h.x = gx + (c * side + s * ahead) * k; h.y = gy + (-s * side + c * ahead) * k; h.z = gz + up * k; h.weight = r; h.fist = 0.9; };
    put(right, -0.05, -0.05, -0.125); put(left, 0.055, -0.085, -0.13);
    if (r > 0.35 && b.alpha > 0.05 && !b.hidden && !plain) town.item('revolver', gx, gy, gz, b.yaw, GUN_SIZE);
    return this.arms;
  }
  /** The last jump taken over from the server. */
  leapt = -1;
  /** How far through the window, 0..1. */
  vaulted = 0;
  /** Follows the jump while it lasts. True while in it. */
  leap(now: number): boolean {
    const v = this.vault; if (!v) return false;
    if (now >= v.startedAt + VAULT.MS) { this.vault = null; return false; }
    if (now < v.startedAt) return false;
    const p = vaultAt(v, now); this.vaulted = p.k; this.x = p.x; this.y = p.y; this.level = p.level; this.rise = p.z - p.level * STOREY; this.yaw = yawOf(v.way.x, v.way.y); this.rest = undefined; this.speed = 0; this.anim = 'vault';
    return true;
  }
}
/** Where the right hand takes the sill: map x, height, map y. */
export function sillGrip(v: Vault): [number, number, number] { return [v.sill.x - v.way.y * 0.15, v.from.level * STOREY + VAULT.SILL + 0.035, v.sill.y + v.way.x * 0.15]; }

export interface Corpse { view: BodyView; body: Person; stamp: number; fresh: boolean }

/** Everybody but the player: who is where, dressed as what, between one snapshot and the next. */
export class People {
  readonly local: Person;
  private readonly remote = new Map<string, Person>();
  readonly corpses = new Map<string, Corpse>();
  private readonly prisoners = new Map<string, Person>();
  private players = new Map<string, PublicPlayer>();
  private allies = new Set<string>();
  private prints: readonly FootprintView[] = [];
  private printsAt = -Infinity;
  private stamp = 0;
  constructor(you: string, private readonly town: LiveTown, private readonly seats: Seats, private readonly hall: { x: number; y: number }) { this.local = new Person(you, true); this.local.alpha = 1; }

  setPlayers(list: readonly PublicPlayer[]): void {
    this.players = new Map(list.map((p) => [p.id, p]));
    this.dress(this.local); for (const a of this.remote.values()) this.dress(a); for (const c of this.corpses.values()) this.shroud(c);
    for (const p of list) {
      if (!p.cell) continue;
      let a = this.prisoners.get(p.id); if (!a) { a = new Person(`cell:${p.id}`); this.prisoners.set(p.id, a); }
      a.x = p.cell.x; a.y = p.cell.y; a.yaw = yawOf(this.hall.x - a.x, this.hall.y - a.y); a.player = p; a.wear(this.town, p.appearance);
    }
    for (const [id, a] of this.prisoners) if (!this.players.get(id)?.cell) { a.undress(this.town); this.prisoners.delete(id); }
  }
  setAllies(ids: readonly string[]): void { this.allies = new Set(ids); for (const a of this.remote.values()) a.ally = this.allies.has(a.id); }
  private dress(a: Person): void { a.player = a.seen === 'silhouette' ? null : this.players.get(a.id) ?? null; a.wear(this.town, a.player?.appearance ?? STRANGER); }
  private shroud(c: Corpse): void { const p = c.view.playerId ? this.players.get(c.view.playerId) : undefined; c.body.seen = p ? 'clear' : 'silhouette'; c.body.wear(this.town, p?.appearance ?? STRANGER); }

  apply(s: Snapshot): void {
    this.stamp++;
    for (const v of s.actors) {
      let a = this.remote.get(v.id);
      if (!a) { a = new Person(v.id); a.seen = v.seen; a.ally = this.allies.has(v.id); a.x = v.x; a.y = v.y; this.dress(a); this.remote.set(v.id, a); }
      a.track.push(s.t, v); a.aim = v.aim; a.shield = v.shield === true; if (v.vault && a.leapt !== v.vault.startedAt) { a.vault = v.vault; a.leapt = v.vault.startedAt; } else if (v.anim === 'death') a.vault = null;
    }
    for (const a of this.remote.values()) if (a.track.lastT < s.t) a.track.absent(s.t);
    for (const v of s.bodies) {
      let c = this.corpses.get(v.id);
      if (!c) {
        const who = v.playerId === this.local.id ? this.local : v.playerId ? this.remote.get(v.playerId) : undefined, fresh = who !== undefined && who.alpha > 0.4 && Math.hypot(who.x - v.x, who.y - v.y) < 1.5;
        let h = 0; for (const ch of v.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
        c = { view: v, body: new Person(v.id), stamp: 0, fresh }; c.body.yaw = fresh ? who.yaw : (Math.abs(h) % 8) * 0.785; c.body.anim = 'death'; this.corpses.set(v.id, c);
        if (fresh && who.body) { who.bequeath(c.body); c.body.alpha = 1; this.dress(who); }
      }
      c.view = v; c.stamp = this.stamp; this.shroud(c);
    }
    if (s.footprints) { this.prints = s.footprints; this.printsAt = s.t; }
  }

  update(dtMs: number, now: number, clock: ServerClock, time: number, indoors: (a: Person) => boolean, sees: (a: Person) => boolean, onStep: (a: Person) => void, hideLocal: boolean, eye: readonly number[] | null, own: boolean, onRise: (a: Person) => void): void {
    // Nobody ever vanishes for being close. Only whoever has the lens inside them is seen through: people walk through each other.
    const least = own ? 0.12 : 0.35, inner = own ? 0.26 : 0.4, ring = own ? 0.14 : 0.35;
    const clear = (a: Person): number => (eye === null || Math.abs(a.z + 0.55 - eye[1]!) > 0.9 ? 1 : least + (1 - least) * Math.max(0, Math.min(1, (Math.hypot(a.x - eye[0]!, a.y - eye[2]!) - inner) / ring)));
    const t = clock.renderTime(now), fade = dtMs / FADE_MS, { town } = this;
    for (const [id, a] of this.remote) {
      const p = a.track.sample(t, a.pose);
      a.alpha = p.present ? Math.min(1, a.alpha + fade) : Math.max(0, a.alpha - fade);
      if (!p.present && a.alpha === 0) { if (a.body) a.body.alpha = 0; if (t - a.track.lastT > 4000) { a.undress(town); this.remote.delete(id); } continue; }
      if (p.present) {
        const d = Math.hypot(p.x - a.x, p.y - a.y); a.stride += d < 1 ? d : 0;
        a.yaw = d > 0.004 && d < 1 && p.speed > 0.6 && !p.rest ? yawOf(p.x - a.x, p.y - a.y) : p.speed > 0.6 ? a.yaw : yawFrom(p.facing);
        a.x = p.x; a.y = p.y; a.level = p.level; a.speed = p.speed; a.carrying = p.carrying; a.rest = p.rest; a.rise = p.rest === 'seat' ? this.seats.rise(p.x, p.y, p.level) : 0;
        if (a.seen !== p.seen) { a.seen = p.seen; this.dress(a); }
      }
      a.tuck += ((a.rest === 'hide' ? 0.6 : 0) - a.tuck) * Math.min(1, dtMs / 90);
      if (!a.leap(t)) {
        // Up again, somewhere else.
        if (a.anim === 'death' && p.anim !== 'death' && p.present && a.seen === 'clear') { a.born = 0; onRise(a); }
        a.anim = p.anim === 'vault' ? 'idle' : p.anim;
      }
      const full = a.alpha; a.alpha *= clear(a); this.put(a, dtMs, time, indoors, onStep, false); a.alpha = full;
    }
    this.put(this.local, dtMs, time, indoors, onStep, hideLocal);
    for (const a of this.prisoners.values()) { a.alpha = Math.max(0, Math.min(1, a.alpha + (sees(a) ? fade : -fade))); a.place(town, dtMs, time, true, false); }
    for (const [id, c] of this.corpses) {
      const here = c.stamp === this.stamp, b = c.body;
      b.alpha = here ? Math.min(1, b.alpha + fade) : b.alpha - fade;
      if (b.alpha <= 0 && !here) { b.undress(town); this.corpses.delete(id); continue; }
      b.x = c.view.x; b.y = c.view.y; b.level = c.view.level;
      if (!c.fresh) b.body?.play('death', 1, true);
      b.place(town, dtMs, time, indoors(b), false);
    }
    if (t - this.printsAt < 4000) for (const f of this.prints) { const a = yawFrom(f.facing), side = f.id % 2 === 0 ? 0.07 : -0.07; town.sprites.add('sole', f.x + Math.cos(a) * side, f.y - Math.sin(a) * side, f.level * STOREY + 0.025, 0.15, 0x3a2216, 0.6 * Math.min(1, f.fresh * 1.15), { flat: true, spin: a + Math.PI }); }
  }
  private put(a: Person, dtMs: number, time: number, indoors: (a: Person) => boolean, onStep: (a: Person) => void, hidden: boolean): void {
    a.place(this.town, dtMs, time, indoors(a), hidden);
    if (a.stride > PACE) { a.stride = 0; if (a.seen !== 'ghost') onStep(a); }
  }

  *visible(): Iterable<Person> { for (const a of this.remote.values()) if (a.alpha > 0.02) yield a; }
  *named(): Iterable<Person> { yield* this.visible(); for (const a of this.prisoners.values()) if (a.alpha > 0.02) yield a; }
  find(id: string): Person | null { if (id === this.local.id) return this.local; const a = this.remote.get(id); return a && a.alpha > 0.02 ? a : null; }
  destroy(): void { this.local.undress(this.town); for (const m of [this.remote, this.prisoners]) for (const a of m.values()) a.undress(this.town); for (const c of this.corpses.values()) c.body.undress(this.town); }
}
