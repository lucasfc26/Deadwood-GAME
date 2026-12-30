import type { ActorView, BodyView, FootprintView, PublicPlayer, Snapshot } from '@deadwood/protocol';
import { STOREY, vectorFromFacing, type AnimId, type Appearance, type Facing, type Level } from '@deadwood/shared';
import type { LiveBody, LiveItem, LiveTown, OwnBody } from '../../contracts';
import { CARRY_CLIP, GUN_Z, HELD, PACE, STRANGER, WALK_CLIP } from '../scene/looks';
import { ActorTrack, newPose, type ServerClock } from '../sim/interpolation';
import type { Seats } from '../sim/stance';
import { wrap } from './controls';

export const yawOf = (dx: number, dy: number): number => Math.atan2(dx, dy);
export const yawFrom = (f: Facing): number => { const v = vectorFromFacing(f); return yawOf(v.dx, v.dy); };
const FADE_MS = 180;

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
  undress(town: LiveTown): void { if (this.body) town.removeBody(this.body); this.body = null; this.dressed = ''; }
  get z(): number { return this.level * STOREY + this.rise; }
  get top(): number { return this.z + (this.body?.height ?? 1.5); }

  place(town: LiveTown, dtMs: number, time: number, indoors: boolean, hidden: boolean): void {
    const b = this.body; if (!b) return;
    const ghost = this.seen === 'ghost', dark = this.seen === 'silhouette', { own } = this, lift = ghost && !own ? 0.12 + 0.05 * Math.sin(time * 1.9 + this.x) : 0;
    b.x = this.x; b.y = this.y; b.z = this.z + lift; b.look = ghost ? 'ghost' : dark ? 'dark' : 'clear'; b.indoors = indoors; b.hidden = hidden;
    // People turn round; they do not snap from one of eight directions to the next.
    const to = this.aim === undefined ? this.yaw : yawOf(Math.cos(this.aim), Math.sin(this.aim));
    b.yaw = this.turned ? wrap(b.yaw + wrap(to - b.yaw) * (1 - Math.exp(-dtMs / 70))) : to; this.turned = true;
    b.own = own; if (own) b.yaw = own.yaw;
    b.alpha = this.alpha * (1 - this.tuck) * (this.shield && !ghost ? 0.55 + 0.3 * Math.sin(time * 14) : 1);
    const rate = this.anim === 'walk' ? Math.max(0.5, Math.min(1.6, this.speed / WALK_CLIP)) : this.anim === 'carry' ? (this.speed > 0.4 ? this.speed / CARRY_CLIP : 0) : 1;
    b.play(this.anim, own?.backwards && this.anim !== 'idle' ? -rate : rate);
    if (b.alpha < 0.05 || hidden) return;
    if (!this.rest) town.sprites.add('dot', this.x, this.y, this.z + 0.02, 0.62, 0x140c0a, 0.85 * b.alpha * (ghost ? 0.25 : 1), { flat: true });
    const mark = this.targetable ? 0xff6a4a : this.hovered ? 0xffe9b0 : this.ally ? 0xd8483c : 0;
    if (mark) town.sprites.add('ring', this.x, this.y, this.z + 0.03, this.targetable || this.hovered ? 0.6 : 0.45, mark, 0.9 * this.alpha, { flat: true, glow: true });
    if (own) return;
    if (this.carrying && !dark) {
      const k: LiveItem = HELD[this.carrying] ?? 'sack', big = k === 'bundle', s = Math.sin(b.yaw), c = Math.cos(b.yaw);
      town.item(k, this.x + s * (big ? 0.05 : 0.34), this.y + c * (big ? 0.05 : 0.34), b.z + (big ? 1.02 : 0.5), b.yaw, 1);
    }
    if (this.aim !== undefined && !ghost && this.anim !== 'death') { const s = Math.sin(b.yaw), c = Math.cos(b.yaw); town.item('revolver', this.x + s * 0.5 - c * 0.12, this.y + c * 0.5 + s * 0.12, b.z + GUN_Z * 1.65, b.yaw, 1.1); }
  }
}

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
      a.track.push(s.t, v); a.aim = v.aim; a.shield = v.shield === true;
    }
    for (const a of this.remote.values()) if (a.track.lastT < s.t) a.track.absent(s.t);
    for (const v of s.bodies) {
      let c = this.corpses.get(v.id);
      if (!c) {
        const who = v.playerId ? this.remote.get(v.playerId) : undefined, fresh = who !== undefined && who.alpha > 0.4 && Math.hypot(who.x - v.x, who.y - v.y) < 1.5;
        let h = 0; for (const ch of v.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
        c = { view: v, body: new Person(v.id), stamp: 0, fresh }; c.body.yaw = fresh ? who.yaw : (Math.abs(h) % 8) * 0.785; c.body.anim = 'death'; this.corpses.set(v.id, c);
      }
      c.view = v; c.stamp = this.stamp; this.shroud(c);
    }
    if (s.footprints) { this.prints = s.footprints; this.printsAt = s.t; }
  }

  update(dtMs: number, now: number, clock: ServerClock, time: number, indoors: (a: Person) => boolean, sees: (a: Person) => boolean, onStep: (a: Person) => void, hideLocal: boolean, eye: readonly number[] | null): void {
    // Whoever stands between the camera and the player would fill the screen with a hat.
    const inTheWay = (a: Person): boolean => eye !== null && Math.hypot(a.x - eye[0]!, a.y - eye[2]!) < 1.1 && Math.abs(a.level * STOREY + 0.9 - eye[1]!) < 1.6;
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
      a.anim = a.aim !== undefined && p.anim === 'idle' ? 'vote' : p.anim;
      this.put(a, dtMs, time, indoors, onStep, inTheWay(a));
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
