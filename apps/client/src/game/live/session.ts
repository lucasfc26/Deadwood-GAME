import { bulletReach, walk, type World } from '@deadwood/game-core';
import type { GameStart, PhaseInfo, PublicPlayer, SelfState, ShootoutState, Snapshot, TrialState, WorldCue } from '@deadwood/protocol';
import { facingFromVector, FLOORS, funnelAt, GUN, PERSON, VAULT, SHERIFFS, SIM, spreadAt, STOREY, TERRAINS, type Facing, type Interactable, type WorldPos } from '@deadwood/shared';
import type { AudioDirector, GameViewHooks, HoverTarget, LiveFrame, LiveTown, SfxId } from '../../contracts';
import { promptHeight, type Extra, type Targeting } from '../scene/interaction';
import { Mood } from '../scene/mood';
import { aim, Guide, Route, type GuideStep } from '../sim/guide';
import { ServerClock } from '../sim/interpolation';
import { Predictor, type Steering } from '../sim/predictor';
import { SightField } from '../sim/sight-field';
import { Passage } from '../sim/passage';
import { Seats, Stance } from '../sim/stance';
import { Boom, FOV, type Eyes } from './camera';
import type { LookControls } from './controls';
import { Effects } from './effects';
import { Overlay } from './overlay';
import { Hands, LOAD_SCALE } from './hands';
import { People, Person, sillGrip, yawFrom, yawOf } from './people';
import { Reach } from './reach';

export interface LiveOptions { reducedMotion: boolean; quality: 'low' | 'medium' | 'high' }
const ERRAND_PHASES: ReadonlySet<PhaseInfo['phase']> = new Set(['PREPARATION', 'DAY', 'NIGHT']);
const TRIAL_PHASES: ReadonlySet<PhaseInfo['phase']> = new Set(['DISCUSSION', 'VOTING', 'RESOLUTION']);
const YELLOW = 0xffd21f;
/** How long one watches one's own body lie there, and oneself come back. */
const MOURN_MS = 2800, BACK_MS = 1300;

/** One player's eyes in one match: reads snapshots and input, fills the frames of the live town. No game rules here. */
export class LiveSession {
  readonly predictor: Predictor;
  readonly people: People;
  private readonly clock = new ServerClock();
  private readonly mood = new Mood();
  private readonly stance = new Stance();
  private readonly seats: Seats;
  private readonly guide: Guide;
  private readonly route = new Route();
  private readonly boom: Boom;
  private readonly field: SightField;
  private readonly reach: Reach;
  private readonly effects: Effects;
  private readonly overlay: Overlay;
  private readonly eyes: Eyes;
  private readonly passage = new Passage();
  /** Dead or just back: seen from outside, whatever the view of the room. */
  private outside = false;
  /** 0..1: the camera has walked around the fallen body and looks down on it. */
  private orbit = 0;
  private mourning: { until: number; x: number; y: number; level: WorldPos['level'] } | null = null;
  private backAt = -Infinity;
  /** Distance of what the crosshair covers. */
  private range = 8;
  private readonly rules: GameStart['settings']['rules'];
  private readonly arena: GameStart['shootout'];
  private readonly openDoors = new Set<string>();
  private readonly doorOpen = (id: string): boolean => this.isGhost || this.openDoors.has(id);

  private phase: PhaseInfo | null = null;
  private self: SelfState | null = null;
  private trial: TrialState | null = null;
  private shootout: ShootoutState | null = null;
  private dark: ReadonlySet<string> = new Set();
  private phaseClock = 0;
  private lead: GuideStep | null = null;
  private errandItem: string | null = null;
  private guiding = false;
  private routeTo = '';
  private routeIn = 0;

  private gun: Snapshot['gun'];
  private aimFrom: number | null = null;
  private fireSoon = false;
  private aimSentAt = 0;
  private aimAngle = 0;
  private kick = 0;
  private lawful = false;

  private readonly pos: WorldPos = { x: 0, y: 0, level: 0 };
  private buildingId: string | null = null;
  private areaId: string | null | undefined = undefined;
  private serverFacing: Facing = 0;
  private serverAnim: Snapshot['you']['anim'] = 'idle';
  private rest: Snapshot['you']['rest'];
  private carrying: string | undefined;
  private traps: NonNullable<Snapshot['traps']> = [];
  private mates: NonNullable<Snapshot['mates']> = [];
  private busyUntil = 0;
  private busyFrom = 0;
  private stoppedFor = 0;
  private sight: number = SIM.DAY_SIGHT;
  private wantedSight: number = SIM.DAY_SIGHT;
  private started = false;
  private placed = false;
  private time = 0;
  private hoverIn = 0;
  private minimapIn = 0;
  private hovered = '';
  private spot = { x: 0, y: 0 };
  private width = 1;
  private height = 1;

  constructor(
    parent: HTMLElement, private readonly town: LiveTown, private readonly world: World, private readonly audio: AudioDirector,
    private readonly hooks: GameViewHooks, private readonly controls: LookControls, private readonly options: LiveOptions, start: GameStart,
  ) {
    const { map } = world;
    this.eyes = start.settings.camera.view === 'first' ? 'first' : 'third';
    this.rules = start.settings.rules; this.arena = start.shootout;
    this.field = new SightField(map); this.boom = new Boom(this.field);
    this.predictor = new Predictor((pos, dir, speed, dt) => walk(world, pos, dir, speed, dt, this.doorOpen), { ...(map.spawns[0] ?? map.trial.center), level: 0 }, () => (this.isHeld ? 0 : SIM.WALK_SPEED * (this.gun?.pace ?? 1)));
    this.seats = new Seats(map); this.guide = new Guide(world);
    this.people = new People(start.you, town, this.seats, map.trial.center);
    this.reach = new Reach(world, this.doorOpen);
    this.effects = new Effects(world, town, audio, this.mood);
    this.overlay = new Overlay(parent);
    this.mood.cut();
    this.setPlayers(start.players); this.setSelf(start.self); this.setPhase(start.phase); this.setTrial(start.trial);
    if (start.shootout) this.setShootout(start.shootout.state);
  }

  // ---------------------------------------------------------------- inputs from the server

  private get isGhost(): boolean { return this.self !== null && !this.self.alive; }
  private get isHeld(): boolean { const now = this.serverNow(); return this.busyUntil > now && now - this.busyFrom < 250; }
  private get inTrial(): boolean { return this.phase !== null && TRIAL_PHASES.has(this.phase.phase); }
  private serverNow(): number { return this.started ? this.clock.now(performance.now()) : performance.now() + this.phaseClock; }

  setPhase(p: PhaseInfo): void {
    this.phaseClock = p.serverNow - performance.now();
    const before = this.phase;
    this.phase = p; this.dark = new Set(p.darkBuildings); this.effects.crisis = p.crisis;
    this.layExtras(); this.pickErrand();
    // Everybody has just been seated: look at the middle of the court.
    if (this.inTrial && !(before && TRIAL_PHASES.has(before.phase))) this.faceCourt = true;
  }
  private faceCourt = false;
  setPlayers(players: readonly PublicPlayer[]): void {
    const guests = (this.arena?.hostages ?? []).map((h): PublicPlayer => ({ ...h, color: '#ffd21f', alive: true, connected: true, role: null }));
    this.people.setPlayers(guests.length > 0 ? [...players, ...guests] : players);
  }
  setSelf(self: SelfState): void {
    // The end is seen from outside: the body falls, and only then one goes on as a ghost.
    if (this.self?.alive && !self.alive && !this.arena && !this.inTrial && this.placed) this.mourning = { until: performance.now() + MOURN_MS, x: this.pos.x, y: this.pos.y, level: this.pos.level };
    this.self = self; this.pickErrand(); this.people.setAllies(self.allies.map((a) => a.id)); this.people.local.seen = self.alive ? 'clear' : 'ghost';
  }
  setTrial(t: TrialState | null): void { this.trial = t; }
  setTargeting(t: Targeting | null): void { this.reach.targeting = t; this.hoverIn = 0; }
  setShootout(s: ShootoutState): void { this.shootout = s; this.lawful = this.arena?.haven != null && s.scores.find((x) => x.id === this.people.local.id)?.team === SHERIFFS; }
  say(id: string, text: string): void { if (this.people.find(id)) this.overlay.say(id, text); }
  cue(c: WorldCue): void { this.effects.cue(c, this.pos); if (c.kind === 'gunshot') this.shot(c); }
  private shot(c: WorldCue): void {
    const own = c.actorId === this.people.local.id, who = c.actorId ? this.people.find(c.actorId) : null;
    if (who) who.kick = 1;
    if (own) this.kick = 1;
    if (!c.hit || !c.to) return;
    if (own) { this.overlay.hit(); this.audio.play('hit_marker'); }
    // Whoever was hit is thrown the way the bullet went.
    const l = Math.hypot(c.to.x - c.x, c.to.y - c.y) || 1;
    for (const p of [this.people.local, ...this.people.visible()]) if (p !== who && p.body && p.level === c.level && Math.hypot(p.x - c.to.x, p.y - c.to.y) < 0.9) p.body.push = { x: ((c.to.x - c.x) / l) * 2.3, y: ((c.to.y - c.y) / l) * 2.3 };
  }

  private layExtras(): void {
    const sites = (this.phase?.crisis?.sites ?? []).filter((s) => s.done < s.need).map((s) => s.item);
    const snares = this.traps.filter((t) => t.sprung).map((t): Interactable => ({ id: t.id, kind: 'untrap', x: t.x, y: t.y, level: t.level, radius: 1.6, buildingId: null, refId: null, durationMs: 1500 }));
    this.reach.extras = this.guide.extras = [...sites, ...snares];
  }
  private emergency(): string | null {
    const c = this.phase?.crisis;
    if (!c || this.isGhost) return null;
    if (c.kind === 'storm') return this.buildingId === null ? (this.guide.nearestDoor(this.pos)?.id ?? null) : null;
    if (c.kind === 'fire' && this.carrying !== 'bucket') return this.guide.nearestOf(this.pos, 'water')?.id ?? null;
    let best: string | null = null, min = Infinity;
    for (const s of c.sites) {
      if (s.done >= s.need) continue;
      const d = Math.hypot(s.item.x - this.pos.x, s.item.y - this.pos.y) + (s.held > 0 ? 100 : 0) - (s.item.id === this.errandItem ? 3 : 0);
      if (d < min) { min = d; best = s.item.id; }
    }
    return best;
  }
  private pickErrand(): void {
    let best = Infinity, item: string | null = null;
    for (const o of this.self?.objectives ?? []) {
      if (o.kind !== 'errand' || o.done || !o.at) continue;
      const d = Math.hypot(o.at.x - this.pos.x, o.at.y - this.pos.y) - (o.at.itemId === this.errandItem ? 3 : 0);
      if (d < best) { best = d; item = o.at.itemId; }
    }
    this.errandItem = this.emergency() ?? item;
  }
  private *hostagesAtHand(): Iterable<Extra> {
    const all = this.shootout?.hostages ?? [], leading = all.some((h) => h.by === this.people.local.id);
    for (const h of all) {
      const wanted = this.lawful ? !leading && (h.state === 'held' || h.state === 'loose') : h.state === 'loose', seen = wanted ? this.people.find(h.id) : null;
      if (seen) yield { id: h.id, x: seen.x, y: seen.y, level: seen.level, labelKey: this.lawful ? 'interact.free_hostage' : 'interact.grab_hostage' };
    }
  }

  applySnapshot(s: Snapshot): void {
    this.clock.observe(s.t, performance.now());
    for (const id of s.openDoors) if (!this.openDoors.has(id)) this.turnDoor(id, true);
    if (this.openDoors.size !== s.openDoors.length) for (const id of [...this.openDoors]) if (!s.openDoors.includes(id)) this.turnDoor(id, false);
    const you = s.you;
    if (!this.started) { this.started = true; this.predictor.reset(you, s.ack); this.boom.jump(); this.serverFacing = you.facing; if (!this.inTrial) this.controls.yaw = yawFrom(you.facing); this.people.local.yaw = yawFrom(you.facing); this.sight = s.sight; }
    if (!this.predictor.reconcile(s)) return;
    if (this.serverAnim === 'death' && you.anim !== 'death' && !this.isGhost) { this.backAt = performance.now(); this.people.local.born = 0; this.effects.rebirth(you.x, you.y, you.level * STOREY); }
    this.serverFacing = you.facing; this.serverAnim = you.anim; if (you.anim === 'death') this.passage.stop(); else this.passage.tell(you.vault, this.serverNow()); this.rest = you.rest; this.carrying = you.carrying;
    const traps = s.traps ?? [], sprung = (l: typeof traps): string => l.filter((t) => t.sprung).map((t) => t.id).join(), changed = sprung(traps) !== sprung(this.traps);
    this.traps = this.effects.traps = traps; if (changed) this.layExtras();
    this.reach.resting = you.rest?.kind ?? null;
    if (you.busyUntil !== this.busyUntil) { this.busyFrom = this.serverNow(); this.busyUntil = you.busyUntil; }
    this.wantedSight = s.sight; this.gun = s.gun; this.people.local.shield = (s.gun?.shieldUntil ?? 0) > s.t; this.mates = s.mates ?? [];
    this.people.apply(s);
  }
  private turnDoor(id: string, open: boolean): void { if (open) this.openDoors.add(id); else this.openDoors.delete(id); this.town.setDoor(id, open); this.field.setDoor(id, open); }

  // ---------------------------------------------------------------- the gun

  private get armed(): boolean { return this.arena !== undefined && this.phase?.phase === 'DAY' && !this.isGhost && !this.predictor.isFrozen && this.gun !== undefined && this.busyUntil <= this.serverNow(); }
  private raiseGun(): void { if (!this.armed) return; this.aimFrom = Math.max(this.serverNow(), this.gun!.reloadUntil); this.fireSoon = false; this.aimSentAt = 0; this.follow(); }
  lowerGun(): void { if (this.aimFrom === null) return; this.aimFrom = null; this.fireSoon = false; this.people.local.aim = undefined; this.hooks.sendAim({ angle: this.aimAngle, state: 'rest', at: this.serverNow() }); }
  letGo(): void {
    if (this.aimFrom === null || !this.gun) return;
    this.follow();
    const wait = Math.max(this.gun.nextShotAt, this.gun.reloadUntil) - this.serverNow();
    if (wait <= 0) this.fire(); else if (wait < 260) this.fireSoon = true; else this.lowerGun();
  }
  private fire(): void { this.aimFrom = null; this.fireSoon = false; this.people.local.aim = undefined; this.hooks.sendAim({ angle: this.aimAngle, state: 'fire', at: this.clock.renderTime(performance.now()) }); }
  reload(): void { if (this.arena && !this.isGhost) this.hooks.reload(); }

  /** From the chest of the player to what the crosshair covers: the camera does not stand where the gun is. */
  private follow(): void {
    const { eye, dir } = this.boom, flat = Math.hypot(dir.x, dir.y) || 1, dx = dir.x / flat, dy = dir.y / flat;
    this.aimAngle = Math.atan2(dy, dx);
    let far = bulletReach(this.world, this.doorOpen, this.pos, this.aimAngle, 24);
    for (const p of this.people.visible()) {
      if (p.level !== this.pos.level || p.seen === 'ghost') continue;
      const rx = p.x - eye[0], ry = p.y - eye[2], along = rx * dx + ry * dy;
      if (along > 1 && along < far + 3 && Math.abs(rx * dy - ry * dx) < 0.45) far = Math.min(far, along - ((this.pos.x - eye[0]) * dx + (this.pos.y - eye[2]) * dy));
    }
    this.range = Math.min(GUN.RANGE, Math.max(1.5, far)); if (this.first) return;
    const back = (this.pos.x - eye[0]) * dx + (this.pos.y - eye[2]) * dy, d = back + Math.max(2.5, far);
    this.aimAngle = Math.atan2(eye[2] + dy * d - this.pos.y, eye[0] + dx * d - this.pos.x);
  }
  private get first(): boolean { return this.eyes === 'first' && !this.outside; }
  private stepGun(): void {
    if (this.aimFrom === null) return;
    if (!this.armed) return this.lowerGun();
    this.follow(); this.people.local.aim = this.aimAngle;
    const now = this.serverNow();
    if (this.fireSoon && now >= Math.max(this.gun!.nextShotAt, this.gun!.reloadUntil)) return this.fire();
    const local = performance.now(); if (local - this.aimSentAt < SIM.TICK_MS) return;
    this.aimSentAt = local; this.hooks.sendAim({ angle: this.aimAngle, state: 'aim', at: now });
  }

  // ---------------------------------------------------------------- player intentions

  /** The server sends whoever the camera could see from around the player; a name over a wall would tell where the others are. */
  private readonly glanced = new Map<string, { until: number; seen: boolean }>();
  private readonly nameInSight = (a: Person): boolean => {
    const now = performance.now(); let g = this.glanced.get(a.id);
    if (!g) this.glanced.set(a.id, (g = { until: 0, seen: false }));
    if (now >= g.until) {
      const { eye } = this.boom, level: WorldPos['level'] = a.level === this.pos.level ? a.level : 1;
      g.until = now + 90; g.seen = this.world.wallsBetween({ x: eye[0], y: eye[2], level }, { x: a.x, y: a.y, level }, this.doorOpen) === 0;
    }
    return g.seen;
  };
  private readonly steer = (out: Steering): void => { if (this.mourning || (this.isGhost && !this.rules.ghosts) || this.phase?.phase === 'FINISHED') return; this.controls.steer(out); };
  interactKey(): void {
    const c = this.reach.current;
    if (this.reach.targeting || !c || !c.inRange) return;
    if (c.kind === 'body') { if (this.reach.reports) this.hooks.report(c.id); return; }
    if (c.kind !== 'interactable' || this.self?.task) return;
    const item = this.guide.item(c.id);
    if (!item || item.durationMs > 0 || item.kind === 'valve' || item.kind === 'wire' || c.id === this.errandItem) this.controls.muteHeld();
    this.lowerGun(); this.hooks.interact({ targetId: c.id });
  }
  /** `x` below zero: the click that captures the pointer, which must not do anything else. */
  click(x: number, button: number): void {
    if (x < 0) return;
    if (this.arena) { if (button === 0) this.raiseGun(); else this.lowerGun(); return; }
    const t = this.reach.targeting;
    if (button !== 0) return;
    if (!t) return this.interactKey();
    this.pick();
    const c = this.reach.current;
    if (t.target === 'place') { if (this.reach.place) this.hooks.useAbility({ abilityId: t.abilityId, target: { placeId: this.reach.place.id } }); }
    else if (c?.inRange) this.hooks.useAbility({ abilityId: t.abilityId, target: c.kind === 'body' ? { bodyId: c.id } : { playerId: c.id } });
  }
  releaseInput(): void { this.lowerGun(); }
  resize(w: number, h: number): void { this.width = w; this.height = h; }

  // ---------------------------------------------------------------- frame

  frame(rawDt: number): void {
    const now = performance.now(), dt = Math.min(rawDt, 100), { predictor, controls, people, options } = this, me = people.local;
    this.time += dt / 1000;
    controls.lend(this.self?.task != null || (this.inTrial && !this.isGhost) || this.phase?.phase === 'FINISHED');
    controls.step(dt);
    if (this.started) predictor.advance(rawDt, this.steer, this.hooks.sendMove);
    const lastX = this.pos.x, lastY = this.pos.y, last = this.pos.level;
    predictor.render(this.pos);
    const hop = this.passage.at(this.serverNow()); this.hop = hop; if (hop) { this.pos.x = hop.x; this.pos.y = hop.y; this.pos.level = hop.level; }
    if (this.mourning && now >= this.mourning.until) this.mourning = null;
    if (this.mourning) { this.pos.x = this.mourning.x; this.pos.y = this.mourning.y; this.pos.level = this.mourning.level; }
    this.outside = this.serverAnim === 'death' || this.mourning !== null || now - this.backAt < BACK_MS;
    const leap = Math.hypot(this.pos.x - lastX, this.pos.y - lastY), climbed = !hop && this.placed && last !== this.pos.level && leap < 6;
    if (climbed) this.stance.climb(lastX + this.stance.x - this.pos.x, lastY + this.stance.y - this.pos.y, last, this.pos.level);
    if (leap > 3 && !climbed) this.boom.jump();
    this.stance.update(dt, this.pos, predictor.moving ? null : (this.rest ?? null), this.rest ? this.seats.rise(this.rest.x, this.rest.y, this.pos.level) : 0);
    this.updatePlace();
    if (this.faceCourt && this.started) {
      const c = this.world.map.trial.center;
      if (Math.hypot(c.x - this.pos.x, c.y - this.pos.y) < 14) { this.faceCourt = false; controls.yaw = yawOf(c.x - this.pos.x, c.y - this.pos.y); controls.pitch = -0.12; this.boom.jump(); }
    }
    if (!this.inTrial) this.faceCourt = false;
    this.mood.update(dt, this.phase, this.serverNow());
    this.sight += (this.wantedSight - this.sight) * (1 - Math.exp(-dt / 500));

    // Whoever is far from the court watches it from above its floor.
    const { center } = this.world.map.trial, court = this.inTrial && this.isGhost ? this.world.buildingAt({ ...center, level: 0 }) : null, away = court !== null && court !== this.buildingId;
    const indoors = this.buildingId !== null, seat = this.rest?.kind === 'seat' && !predictor.moving, first = this.first && !away, down = this.serverAnim === 'death' || this.mourning !== null, tall = me.body?.height ?? 1.55, sight = me.body?.eyes ?? 1;
    const view = away ? { ...center, level: 0 as const, buildingId: court } : { ...this.pos, buildingId: this.buildingId };
    this.orbit = down && !away ? this.orbit + (1 - this.orbit) * (1 - Math.exp(-dt / 420)) : 0;
    const round = this.orbit, yaw = controls.yaw + round * 1.15, pitch = controls.pitch + (Math.min(controls.pitch, -0.5) - controls.pitch) * round;
    this.boom.update(dt, first ? 'first' : 'third', away
      ? { x: center.x, y: center.y, z: 0, level: 0, head: 1.3 * PERSON, indoors: true, stride: 0, reach: 4 }
      : { x: this.pos.x + this.stance.x, y: this.pos.y + this.stance.y, z: hop ? hop.z : this.pos.level * STOREY + this.stance.rise, level: this.pos.level, head: first && this.rest?.kind !== 'hide' ? sight - (seat ? 0.14 * PERSON : 0) : tall * (down ? 0.45 : seat ? 0.68 : this.rest?.kind === 'hide' ? 0.6 : 0.9), indoors, stride: predictor.moving ? me.speed / SIM.WALK_SPEED : 0 }, yaw, pitch, options.reducedMotion);
    this.stepGun(); this.moveLocal(dt, lastX, lastY);
    const { eye, dir } = this.boom;

    const own = first; if (own) this.showSelf(dt); else me.own = null;
    const inside = (a: Person): boolean => this.world.isIndoors(a);
    people.update(dt, now, this.clock, this.time, inside, this.inPlainView, this.onStep, this.mourning !== null || (!away && !own && !down && this.boom.cramped), away ? null : this.boom.eye, own, this.onRise);
    this.effects.amount = { low: 0.4, medium: 0.7, high: 1 }[options.quality] * (options.reducedMotion ? 0.5 : 1);
    const lights = this.effects.update(dt, this.time, this.serverNow(), view, eye, dir);
    for (const a of [me, ...people.visible()]) this.aura(a, dt / 1000);

    this.hoverIn -= dt; if (this.hoverIn <= 0) { this.hoverIn = 60; this.pick(); this.lookAhead(); }
    for (const a of people.visible()) { a.targetable = this.reach.targeting?.target === 'player' && a.seen !== 'ghost' && Math.hypot(a.x - this.pos.x, a.y - this.pos.y) <= (this.reach.targeting.range ?? Infinity); a.hovered = this.reach.current?.kind === 'player' && this.reach.current.id === a.id; }
    this.marks();

    const g = this.mood.grade, aiming = this.aimFrom !== null, held = aiming ? this.serverNow() - this.aimFrom! : 0, half = aiming ? spreadAt(held, this.range) : 0, steady = aiming ? 1 - (funnelAt(held) - GUN.NARROW) / (GUN.WIDE - GUN.NARROW) : 0, zoom = 1 - 0.16 * steady;
    this.fov += ((first ? FOV.first : FOV.third) * zoom - this.fov) * Math.min(1, dt / 110);
    this.kick *= Math.exp(-dt / 90);
    const shake = options.reducedMotion ? 0 : this.effects.shake * 0.035, open = this.isGhost || this.inTrial || this.phase?.phase === 'FINISHED';
    const mark = this.lead ? this.guide.item(this.lead.itemId) : null;
    const frame: LiveFrame = {
      eye, yaw: yaw + shake * Math.sin(this.time * 61), pitch: pitch + shake * Math.sin(this.time * 47) + this.kick * 0.02, fov: this.fov, time: this.time, dtMs: rawDt, x: view.x, y: view.y, level: view.level, buildingId: view.buildingId,
      sight: open ? 90 : this.sight, ambient: g.ambient, haze: g.haze, hazeAmount: Math.min(1, (g.hazeAmount + 0.3 * this.mood.snow + 0.12 * this.mood.dust) * (view.buildingId ? 0.35 : 1)), snow: this.mood.snow, night: g.night, sun: g.sunAlpha, flash: this.mood.flash, lantern: !this.isGhost && !away, dark: this.dark,
      lampLit: this.lampLit, lights, mark: mark ? { x: mark.x, y: mark.y, level: mark.level, refId: mark.refId } : null,
    };
    this.town.render(frame);
    this.overlay.update(this.town, people.named(), me, eye, this.nameInSight);
    this.publish(); this.pointTheWay();
    const ready = this.serverNow() >= Math.max(this.gun?.nextShotAt ?? 0, this.gun?.reloadUntil ?? 0);
    this.overlay.crosshair(aiming ? Math.max(5, (Math.tan(half) / Math.tan(this.fov / 2)) * this.height * 0.5) : null, !ready && aiming ? '#b0a596' : steady > 0.97 ? '#ffd21f' : this.reach.targeting ? '#ff9a7a' : '#fff3dc', (controls.engaged || this.reach.targeting !== null) && !down);
    const total = this.busyUntil - this.busyFrom, t = this.serverNow(); this.overlay.progress(t < this.busyUntil && total > 80 ? Math.min(1, (t - this.busyFrom) / total) : null);
    this.report(dt);
  }
  private fov: number = FOV.third;
  private readonly lampLit = (x: number, y: number): boolean => { const c = this.phase?.crisis; return c?.kind !== 'lights' || c.sites.some((s) => s.done >= s.need && Math.hypot(s.item.x - x, s.item.y - y) < 0.6); };

  /** What one sees of oneself: legs, chest, arms, and what they hold. */
  private readonly hands = new Hands();
  private hop: ReturnType<Passage['at']> = null;
  private readonly onRise = (a: Person): void => this.effects.rebirth(a.x, a.y, a.z);
  private showSelf(dt: number): void {
    const me = this.people.local, { controls, predictor: p } = this, now = this.serverNow(), armed = this.arena !== undefined && !this.isGhost && this.gun !== undefined, a = me.anim;
    const item = this.carrying ? (this.carrying === 'body' ? 'bundle' as const : HANDS[this.carrying] ?? 'sack') : null;
    me.own = this.hands.update(dt, {
      eye: this.boom.eye, yaw: controls.yaw, pitch: controls.pitch, heading: p.moving && me.speed > 0.35 ? yawOf(p.steering.dx, p.steering.dy) : null, pace: me.speed / SIM.WALK_SPEED,
      seated: me.rest === 'seat' && this.rest ? yawFrom(this.rest.facing) : null, item, armed, aiming: this.aimFrom !== null, reloading: Math.max(0, (this.gun?.reloadUntil ?? 0) - now),
      busy: !p.moving && (a === 'interact' || a === 'open_door' || a === 'inspect' || this.busyUntil > now || this.self?.task != null), acting: a === 'celebrate' || a === 'hit' || a === 'death', gesture: a === 'vote' ? 'point' : a === 'talk' ? 'talk' : null, sill: this.hop && this.hop.k > VAULT.GRAB && this.hop.k < VAULT.FREE - 0.12 ? sillGrip(this.hop.vault) : null, kick: this.kick, calm: this.options.reducedMotion,
    });
    if (item && !armed) this.town.item(item, this.hands.load.x, this.hands.load.y, this.hands.load.z, controls.yaw, LOAD_SCALE);
  }

  private moveLocal(dt: number, lastX: number, lastY: number): void {
    const a = this.people.local, p = this.predictor, moved = Math.hypot(this.pos.x - lastX, this.pos.y - lastY), speed = dt > 0 && moved < 1 ? (moved / dt) * 1000 : 0;
    a.speed += (speed - a.speed) * Math.min(1, dt / 60); a.stride += moved < 1 ? moved : 0;
    a.x = this.pos.x + this.stance.x; a.y = this.pos.y + this.stance.y; a.rise = this.stance.rise; a.tuck = this.stance.tuck; a.rest = p.moving ? undefined : this.rest?.kind; a.level = this.pos.level; a.carrying = this.carrying;
    const carry = this.serverAnim === 'carry', s = p.steering;
    if (p.moving) { a.yaw = yawOf(s.dx, s.dy); this.stoppedFor = 0; } else { this.stoppedFor += dt; if (this.rest) a.yaw = yawFrom(this.rest.facing); else if (this.stoppedFor > 450) a.yaw = yawFrom(this.serverFacing); }
    if (this.hop) { a.vault = this.hop.vault; a.leap(this.serverNow()); this.stoppedFor = 0; return; }
    a.vault = null;
    if (this.stance.riding) { a.speed = SIM.WALK_SPEED; a.anim = carry ? 'carry' : 'walk'; return; }
    const still = this.aimFrom !== null || this.serverAnim === 'walk' || this.serverAnim === 'vault' ? 'idle' : this.serverAnim;
    a.anim = p.moving && a.speed > 0.35 ? (carry ? 'carry' : 'walk') : still;
  }
  private updatePlace(): void {
    const { world } = this; this.buildingId = world.isIndoors(this.pos) ? world.buildingAt(this.pos) : null; this.placed = true;
    const area = world.areaAt(this.pos);
    if ((area?.id ?? null) !== this.areaId) { this.areaId = area?.id ?? null; this.hooks.onPlaceChanged(area ? { id: area.id, kind: area.kind, name: area.name } : null); }
  }
  /** Prisoners come from public knowledge, so the client itself must respect walls and darkness. */
  private readonly inPlainView = (a: Person): boolean => {
    if (this.isGhost || this.inTrial || this.phase?.phase === 'FINISHED') return true;
    if (this.pos.level !== a.level ) return false;
    return this.world.wallsBetween(this.pos, { x: a.x, y: a.y, level: a.level }, this.doorOpen) === 0;
  };
  private readonly onStep = (a: Person): void => {
    const { map } = this.world, tile = Math.floor(a.y) * map.width + Math.floor(a.x), floor = FLOORS[map.floors[a.level][tile] ?? 0] ?? 'none', ground = TERRAINS[map.terrain[tile] ?? 0] ?? 'sand';
    let id: SfxId = 'step_sand', dust = false;
    if (floor !== 'none') id = floor === 'stone' || floor === 'tile' ? 'step_stone' : floor === 'carpet' ? 'step_grass' : floor === 'dirt_floor' ? 'step_sand' : 'step_wood';
    else if (ground === 'grass') id = 'step_grass'; else if (ground === 'boardwalk') id = 'step_wood'; else if (ground === 'rock' || ground === 'gravel' || ground === 'rail') id = 'step_stone'; else dust = true;
    this.audio.play(id, { at: { x: a.x, y: a.y, level: a.level }, gain: 0.42 * (a.local ? 0.8 : 1), muffled: !a.local && this.world.wallsBetween(this.pos, a, this.doorOpen) > 0 });
    if (dust && this.mood.rain < 0.5) this.effects.puffs(a.x, a.y, a.z + 0.05, 2, 0xe2b987, 0.25 * PERSON, 0.7, 0.14);
  };
  /** Particles that players wear; on a silhouette they would give the wearer away. */
  private aura(a: Person, dt: number): void {
    const effect = a.player?.appearance.effect; if (!effect || a.seen !== 'clear' || a.alpha < 0.9 || a.tuck > 0) return;
    const r = (): number => (Math.random() - 0.5) * 0.9;
    if (effect === 'effect_dust' && Math.random() < dt * (a.speed > 0.5 ? 16 : 5)) this.effects.puffs(a.x + r(), a.y + r(), a.z + 0.1, 1, 0xe6c08c, 0.4, 1, 0.16);
    if (effect === 'effect_fireflies' && Math.random() < dt * 3.2) this.effects.spawn({ shape: 'spark', x: a.x + r(), y: a.y + r(), z: a.z + Math.random() * 1.7, vz: 0.12, vx: r() * 0.2, vy: r() * 0.2, life: 2.2, size: 0.035, color: 0xffdf7a, alpha: 0.95, glow: true });
  }

  private pick(): void {
    if (this.arena) this.reach.people = [...this.hostagesAtHand()];
    const roaming = this.phase?.phase === 'DAY' || this.phase?.phase === 'NIGHT', { eye, dir } = this.boom;
    this.reach.reports = roaming && !this.arena && !this.isGhost;
    this.reach.unfinished = this.isGhost ? new Set((this.self?.objectives ?? []).flatMap((o) => (o.kind === 'errand' && !o.done && o.at ? [o.at.itemId] : []))) : null;
    this.reach.update(this.pos, { x: eye[0], y: eye[2], z: eye[1] }, dir, this.predictor.isFrozen || (this.isGhost && (!this.rules.ghosts || !roaming)) || this.busyUntil > this.serverNow() || this.self?.task != null, this.people.visible(), this.people.corpses.values());
  }
  private publish(): void {
    const c = this.reach.current, k = c ? `${c.kind}|${c.id}|${c.labelKey}|${c.inRange}` : '';
    if (k !== this.hovered) { this.hovered = k; this.hooks.onHover(c ? ({ kind: c.kind, id: c.id, labelKey: c.labelKey, inRange: c.inRange } satisfies HoverTarget) : null); }
    if (!c) return;
    // A prompt that is out of the picture still has to be read.
    const ok = this.town.project(c.x, c.y, c.z, this.spot), { width: w, height: h } = this;
    this.hooks.onHoverMove(ok ? Math.max(w * 0.12, Math.min(w * 0.88, this.spot.x)) : w / 2, ok ? Math.max(h * 0.3, Math.min(h * 0.74, this.spot.y)) : h * 0.7);
  }

  private lookAhead(): void {
    this.pickErrand();
    const wanted = this.phase && ERRAND_PHASES.has(this.phase.phase) && (!this.isGhost || this.rules.ghosts) ? this.errandItem : null;
    this.lead = wanted ? this.guide.next(this.pos, wanted) : null; this.reach.wanted = this.lead?.itemId ?? null;
    const { lead, world } = this;
    if (!lead) { this.routeTo = ''; this.route.set([]); return; }
    if (lead.itemId === this.routeTo && --this.routeIn > 0) return;
    this.routeTo = lead.itemId; this.routeIn = 8;
    this.route.set(world.findPath(world.nearestFree(this.pos), world.nearestFree({ x: lead.x, y: lead.y, level: lead.level })) ?? []);
  }
  /** Signs on the floor: the way to the errand, the reach of a power, the plot being chosen. */
  private marks(): void {
    const S = this.town.sprites, t = this.reach.targeting, z = this.pos.level * STOREY + 0.035;
    if (this.lead) {
      const flow = (this.time * 1.2) % 1, lz = this.lead.level * STOREY;
      S.add('ring', this.lead.x, this.lead.y, lz + 0.04, 0.55 + 0.07 * Math.sin(this.time * 5), YELLOW, 0.9, { flat: true, glow: true });
      this.route.ahead(this.pos, 1, 11).forEach((q, i, all) => { const n = all[i + 1] ?? q, u = i + flow; S.add('dot', q.x + (n.x - q.x) * flow, q.y + (n.y - q.y) * flow, lz + 0.04, 0.13, YELLOW, 0.95 * Math.min(1, u * 1.2, (1 - u / 11) * 3), { flat: true }); });
    }
    if (t && t.range !== null && t.range < 14) for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2 + this.time * 0.15; S.add('dot', this.pos.x + Math.cos(a) * t.range, this.pos.y + Math.sin(a) * t.range, z, 0.09, 0xffd77a, 0.8, { flat: true }); }
    const plot = this.reach.place?.rect;
    if (plot) { const { x, y, w, h } = plot, c: [number, number][] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; c.forEach(([ax, ay], i) => { const [bx, by] = c[(i + 1) % 4]!; S.line([ax, 0.12, ay], [bx, 0.12, by], 0.05, 0xffd77a, 0.9, true); S.line([ax, 0.1, ay], [ax, 3, ay], 0.04, 0xffd77a, 0.7, true); }); }
  }
  private pointTheWay(): void {
    const { lead, width: w, height: h } = this;
    if (!lead) { if (this.guiding) this.hooks.onGuide(null); this.guiding = false; return; }
    this.guiding = true;
    const kind = this.guide.item(lead.itemId)?.kind, top = this.phase?.crisis ? 0.4 : 0.27, front = this.town.project(lead.x, lead.y, lead.level * STOREY + (kind ? promptHeight(kind) : 1.1), this.spot);
    const distance = lead.distance < 2 ? lead.distance : Math.max(lead.distance, this.route.length), more = { distance, via: lead.via, goal: this.errandItem ?? '' };
    const seen = front ? aim(this.spot.x, this.spot.y, w, h, top) : null;
    if (seen && seen.turn === null) return this.hooks.onGuide({ ...seen, ...more });
    // Out of view: which way to turn, along the street and not through the houses.
    const to = this.route.ahead(this.pos, 1, 7).at(-1) ?? lead, dx = to.x - this.pos.x, dy = to.y - this.pos.y, s = Math.sin(this.controls.yaw), c = Math.cos(this.controls.yaw), n = 1e4 / Math.max(0.1, Math.hypot(dx, dy));
    this.hooks.onGuide({ ...aim(w / 2 + (-c * dx + s * dy) * n, h / 2 - (s * dx + c * dy) * n, w, h, top), ...more });
  }
  private report(dt: number): void {
    this.minimapIn -= dt; if (this.minimapIn > 0) return; this.minimapIn = 100;
    this.audio.setListener(this.pos.x, this.pos.y, this.pos.level);
    const others: { id: string; x: number; y: number; silhouette: boolean }[] = [];
    for (const o of this.people.visible()) if (o.pose.present) others.push({ id: o.id, x: o.x, y: o.y, silhouette: o.seen === 'silhouette' });
    for (const m of this.mates) if (!others.some((o) => o.id === m.id)) others.push({ id: m.id, x: m.x, y: m.y, silhouette: false });
    // The dial shows where one looks, not where the feet point.
    const { yaw } = this.controls;
    this.hooks.onMinimap({ you: { x: this.pos.x, y: this.pos.y, facing: facingFromVector(Math.sin(yaw), Math.cos(yaw)) }, others });
  }
  /** Tells how to look around while the pointer is free. */
  hint(key: string | null): void { this.overlay.tell(this.inTrial ? null : key); }
  debug(): Record<string, number> { const s = this.predictor.stats; return { x: this.pos.x, y: this.pos.y, level: this.pos.level, yaw: this.controls.yaw, corrections: s.corrections, snaps: s.snaps, trial: this.trial ? 1 : 0 }; }
  destroy(): void { if (this.guiding) this.hooks.onGuide(null); if (this.hovered) this.hooks.onHover(null); this.controls.lend(false); this.people.destroy(); this.overlay.destroy(); for (const id of [...this.openDoors]) this.town.setDoor(id, false); }
}
const HANDS: Record<string, 'bucket' | 'letter' | 'crate' | 'sack' | 'flowers' | 'bottle'> = { bucket: 'bucket', letter: 'letter', parcel: 'crate', crate: 'crate', flowers: 'flowers', bottle: 'bottle' };
