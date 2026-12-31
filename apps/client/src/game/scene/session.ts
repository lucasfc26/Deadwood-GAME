import { besideTheGun, bulletReach, walk, type World } from '@deadwood/game-core';
import type { GameStart, PhaseInfo, PublicPlayer, SelfState, ShootoutState, Snapshot, TrialState, WorldCue } from '@deadwood/protocol';
import {
  facingFromVector, FLOORS, GUN, SHERIFFS, SIM, funnelAt, STOREY, TERRAINS, vectorFromFacing, worldToScreen, type Facing, type Interactable, type Level, type WorldPos,
} from '@deadwood/shared';
import type { AudioDirector, GameViewHooks, SfxId } from '../../contracts';
import { QUALITY, type Stage } from '../gfx/stage';
import { Sprite } from '../gfx/sprite';
import type { LightMesh } from '../gfx/lightmap';
import { ServerClock } from '../sim/interpolation';
import { aim, Guide, Route, type GuideStep } from '../sim/guide';
import { Predictor, type Steering } from '../sim/predictor';
import { Geometry, type SightField } from '../sim/sight-field';
import { HitMarker } from '../sim/hit-marker';
import { Passage } from '../sim/passage';
import { Seats, Stance } from '../sim/stance';
import { Actors, sortByDepth, type Actor } from './actors';
import { GUN_Z } from './looks';
import { emitAura } from './auras';
import { Ambience } from './ambience';
import { Autopilot } from './autopilot';
import { CameraRig, type CameraFocus } from './camera';
import type { Controls } from './controls';
import { CueEffects } from './cues';
import { Highlight } from './highlight';
import { Interaction, promptHeight, type Extra, type Targeting } from './interaction';
import { Labels } from './labels';
import { Lamps, type LightScene } from './lights';
import { Particles } from './particles';
import type { Wardrobe } from './skins';
import { Troubles } from './troubles';
import type { Town, ViewerPlace } from './town';

export interface SessionOptions {
  shadows: boolean;
  reducedMotion: boolean;
}

/** Everything of the town that outlives a reconnection. */
export interface LoadedTown {
  world: World;
  town: Town;
  field: SightField;
}

/** While these last there is time for errands. */
const ERRAND_PHASES: ReadonlySet<PhaseInfo['phase']> = new Set(['PREPARATION', 'DAY', 'NIGHT']);
const TRIAL_PHASES: ReadonlySet<PhaseInfo['phase']> = new Set(['DISCUSSION', 'VOTING', 'RESOLUTION']);
/** Radius of the player's shape against which cutaways open, in projected pixels. */
const CUT_OUTDOORS = { rx: 150, ry: 138, alpha: 0.13 };
const CUT_INDOORS = { rx: 470, ry: 330, alpha: 0.08 };

/** One player's view of one match: reads snapshots and input, writes sprites and lights. No game rules here. */
export class Session {
  readonly predictor: Predictor;
  readonly clock = new ServerClock();
  readonly actors: Actors;
  private readonly fx: Particles;
  private readonly lamps: Lamps;
  private readonly labels: Labels;
  private readonly ambience: Ambience;
  private readonly camera: CameraRig;
  private readonly interaction: Interaction;
  private readonly autopilot: Autopilot;
  private readonly cues: CueEffects;
  private readonly troubles: Troubles;
  private readonly stance = new Stance();
  private readonly seats: Seats;
  private readonly guide: Guide;
  private readonly highlight: Highlight;
  private readonly beacon: Sprite;
  /** Next landmark on the way to the errand. */
  private lead: GuideStep | null = null;
  private readonly route = new Route();
  private routeIn = 0;
  private routeTo = '';
  private readonly trail: Sprite[] = [];
  private errandItem: string | null = null;
  private guiding = false;

  private readonly openDoors = new Set<string>();
  private readonly doorAt = new Map<string, { x: number; y: number }>();
  private readonly doorOpen = (id: string): boolean => this.isGhost || this.openDoors.has(id);
  private dark: ReadonlySet<string> = new Set();
  private phase: PhaseInfo | null = null;
  private self: SelfState | null = null;
  private trial: TrialState | null = null;
  private readonly rules: GameStart['settings']['rules'];
  private phaseClock = 0;

  /** Shootouts only: the gun, and who is where. */
  private readonly arena: GameStart['shootout'];
  private shootout: ShootoutState | null = null;
  private gun: Snapshot['gun'];
  /** Server time from which the cone narrows; null = gun lowered. */
  private aimFrom: number | null = null;
  /** The trigger was let go a moment before the gun was ready. */
  private fireSoon = false;
  private aimSentAt = 0;
  private aimAngle = 0;
  private lawful = false;
  private readonly hits: HitMarker;
  private readonly passage = new Passage();
  private hop: ReturnType<Passage['at']> = null;
  private readonly cone: { x: number; y: number }[] = [];

  private readonly pos: WorldPos = { x: 0, y: 0, level: 0 };
  private place: ViewerPlace = { buildingId: null, level: 0 };
  private areaId: string | null | undefined = undefined;
  private serverFacing: Facing = 0;
  private serverAnim: Snapshot['you']['anim'] = 'idle';
  private rest: Snapshot['you']['rest'];
  private busyUntil = 0;
  private busyFrom = 0;
  private stoppedFor = 0;
  private sight: number = SIM.DAY_SIGHT;
  private wantedSight: number = SIM.DAY_SIGHT;
  private started = false;

  private readonly vision = new Geometry();
  private readonly visionMesh: LightMesh;
  private readonly lanternMesh: LightMesh;
  private readonly peopleMesh: LightMesh;
  private readonly roomMesh: LightMesh;
  private readonly people = new Geometry();
  private visionX = NaN;
  private visionY = NaN;
  private visionLevel: Level = 0;
  private visionReach = 0;
  private visionDirty = true;
  private indoors = 0;
  private cut = 0;
  private readonly marker: Sprite;
  private readonly waypoint: Sprite;
  private readonly range: Sprite;
  private readonly plot: Sprite[] = [];
  private time = 0;
  private now = 0;
  private hoverIn = 0;
  private minimapIn = 0;
  private readonly merged: Sprite[] = [];
  private trainUntil = 0;
  /** CPU time of the last updates, in ms. */
  readonly cpu = new Float32Array(240);
  private cpuAt = 0;

  constructor(
    private readonly stage: Stage, private readonly loaded: LoadedTown, wardrobe: Wardrobe, private readonly audio: AudioDirector,
    private readonly hooks: GameViewHooks, private readonly controls: Controls, private readonly options: SessionOptions, start: GameStart,
  ) {
    const { world, field } = loaded;
    const map = world.map;
    for (const d of map.doors) this.doorAt.set(d.id, { x: d.x + (d.side === 'N' ? 0.5 : 0), y: d.y + (d.side === 'N' ? 0 : 0.5) });
    this.rules = start.settings.rules;
    this.fx = new Particles(stage.fx, QUALITY[stage.quality].particles);
    this.predictor = new Predictor(
      (pos, dir, speed, dt) => walk(world, pos, dir, speed, dt, this.doorOpen),
      { ...(map.spawns[0] ?? map.trial.center), level: 0 },
      () => (this.isHeld ? 0 : SIM.WALK_SPEED * (this.gun?.pace ?? 1)),
    );
    this.seats = new Seats(map);
    this.guide = new Guide(world);
    this.highlight = new Highlight(loaded.town, map);
    this.actors = new Actors(start.you, this.fx, wardrobe, this.seats);
    this.actors.hall = world.map.trial.center;
    this.arena = start.shootout;
    this.actors.sides = this.arena !== undefined;
    this.troubles = new Troubles(map, this.fx);
    this.lamps = new Lamps(map, world, field, stage.lights, this.fx.region('dot'));
    this.lightScene = {
      time: 0, dtMs: 16, view: this.stage.view, mood: this.stage.mood, place: this.place, dark: this.dark, ambient: this.ambient, cut: this.stage.cutout,
      shell: this.loaded.town.shellAlpha, lit: this.troubles.lampLit, x: 0, y: 0, viewer: () => this.lantern(),
    };
    this.labels = new Labels(stage.game);
    this.hits = new HitMarker(stage.game.canvas.parentElement ?? document.body);
    this.ambience = new Ambience(map, world, this.fx);
    this.camera = new CameraRig(stage.view, map.width, map.height);
    this.camera.fixed = start.settings.camera.zoom;
    this.interaction = new Interaction(world, this.doorOpen, (t) => hooks.onHover(t), (x, y) => hooks.onHoverMove(x, y));
    this.autopilot = new Autopilot(world, (id) => this.use(id), (id) => this.openDoors.has(id));
    this.cues = new CueEffects(this.fx, stage.mood, this.camera, this.labels, audio);
    this.marker = new Sprite(this.fx.region('marker'));
    this.waypoint = new Sprite(this.fx.region('marker'));
    this.beacon = new Sprite(this.fx.region('marker'));
    this.beacon.tint = 0xffd21f;
    this.range = new Sprite(this.fx.region('dash'));
    this.range.tint = 0xffd77a;
    for (let i = 0; i < 4; i++) {
      const s = new Sprite(this.fx.region('core'));
      s.tint = 0xffd77a;
      this.plot.push(s);
    }
    this.visionMesh = stage.lights.createMesh();
    this.lanternMesh = stage.lights.createMesh();
    this.peopleMesh = stage.lights.createMesh();
    this.roomMesh = stage.lights.createMesh();
    stage.labels.view = this.labels.view;
    stage.state.mapWidth = map.width;
    stage.state.mapHeight = map.height;
    stage.mood.cut();
    this.resized();
    this.setPlayers(start.players);
    this.setSelf(start.self);
    this.setPhase(start.phase);
    this.setTrial(start.trial);
    if (start.shootout) this.setShootout(start.shootout.state);
  }

  // ---------------------------------------------------------------- inputs from the server

  private get isGhost(): boolean {
    return this.self !== null && !this.self.alive;
  }
  /** The server overlooks movement right after an action starts; later it cancels the action. */
  private get isHeld(): boolean {
    const now = this.serverNow();
    return this.busyUntil > now && now - this.busyFrom < 250;
  }
  serverNow(): number {
    return this.started ? this.clock.now(performance.now()) : performance.now() + this.phaseClock;
  }

  setPhase(p: PhaseInfo): void {
    this.phaseClock = p.serverNow - performance.now();
    const before = this.phase;
    this.phase = p;
    this.dark = new Set(p.darkBuildings);
    this.troubles.crisis = p.crisis;
    this.layExtras();
    this.pickErrand();
    if (before?.phase !== p.phase) this.autopilot.cancel();
    const trial = TRIAL_PHASES.has(p.phase);
    if (!before || trial !== TRIAL_PHASES.has(before.phase)) {
      const { seats, stand } = this.loaded.world.map.trial;
      this.loaded.town.stageAt(trial ? [...seats, stand] : null);
    }
    if (p.events.some((e) => e.id === 'train_arrival')) this.trainUntil = Math.max(this.trainUntil, performance.now() + 12_000);
  }
  setPlayers(players: readonly PublicPlayer[]): void {
    const guests = (this.arena?.hostages ?? []).map((h): PublicPlayer => ({ ...h, color: '#ffd21f', alive: true, connected: true, role: null }));
    this.actors.setPlayers(guests.length > 0 ? [...players, ...guests] : players);
  }
  setSelf(self: SelfState): void {
    this.self = self;
    this.pickErrand();
    this.actors.setAllies(self.allies.map((a) => a.id));
    this.actors.local.seen = self.alive ? 'clear' : 'ghost';
    this.visionDirty = true;
  }
  /** What a crisis asks for and the traps in sight can be used like the furniture. */
  private layExtras(): void {
    const sites = (this.phase?.crisis?.sites ?? []).filter((s) => s.done < s.need).map((s) => s.item);
    const snares = this.traps.filter((t) => t.sprung).map((t): Interactable => ({ id: t.id, kind: 'untrap', x: t.x, y: t.y, level: t.level, radius: 1.6, buildingId: null, refId: null, durationMs: 1500 }));
    this.interaction.extras = this.guide.extras = [...sites, ...snares];
  }
  /** What the town needs right now, wherever this player stands. null = go on with the missions. */
  private emergency(): string | null {
    const c = this.phase?.crisis;
    if (!c || this.isGhost) return null;
    if (c.kind === 'storm') return this.place.buildingId === null ? (this.guide.nearestDoor(this.pos)?.id ?? null) : null;
    if (c.kind === 'fire' && this.carrying !== 'bucket') return this.guide.nearestOf(this.pos, 'water')?.id ?? null;
    let best: string | null = null;
    let min = Infinity;
    for (const s of c.sites) {
      if (s.done >= s.need) continue;
      // Whoever arrives second goes to the other end.
      const d = Math.hypot(s.item.x - this.pos.x, s.item.y - this.pos.y) + (s.held > 0 ? 100 : 0) - (s.item.id === this.errandItem ? 3 : 0);
      if (d < min) { min = d; best = s.item.id; }
    }
    return best;
  }
  /** With several places to choose from, the closest; the current one is kept until another is clearly nearer. */
  private pickErrand(): void {
    let best = Infinity;
    let item: string | null = null;
    for (const o of this.self?.objectives ?? []) {
      if (o.kind !== 'errand' || o.done || !o.at) continue;
      const d = Math.hypot(o.at.x - this.pos.x, o.at.y - this.pos.y) - (o.at.itemId === this.errandItem ? 3 : 0);
      if (d < best) { best = d; item = o.at.itemId; }
    }
    this.errandItem = this.emergency() ?? item;
  }
  setTrial(t: TrialState | null): void {
    this.trial = t;
  }
  setTargeting(t: Targeting | null): void {
    this.interaction.targeting = t;
    this.hoverIn = 0;
    this.stage.game.canvas.style.cursor = t || this.arena ? 'crosshair' : 'default';
  }
  setShootout(s: ShootoutState): void {
    this.shootout = s;
    this.lawful = this.arena?.haven != null && s.scores.find((x) => x.id === this.actors.local.id)?.team === SHERIFFS;
  }
  /** Hostages this player could do something about, where they are seen to be. */
  private *hostagesAtHand(): Iterable<Extra> {
    const all = this.shootout?.hostages ?? [];
    const leading = all.some((h) => h.by === this.actors.local.id);
    for (const h of all) {
      const wanted = this.lawful ? !leading && (h.state === 'held' || h.state === 'loose') : h.state === 'loose';
      const seen = wanted ? this.actors.find(h.id) : null;
      if (seen) yield { id: h.id, x: seen.x, y: seen.y, level: seen.level, labelKey: this.lawful ? 'interact.free_hostage' : 'interact.grab_hostage' };
    }
  }

  // ---------------------------------------------------------------- the gun

  private get armed(): boolean {
    return this.arena !== undefined && this.phase?.phase === 'DAY' && !this.isGhost && !this.predictor.isFrozen && this.gun !== undefined && this.busyUntil <= this.serverNow();
  }
  private raiseGun(): void {
    if (!this.armed) return;
    this.aimFrom = Math.max(this.serverNow(), this.gun!.reloadUntil);
    this.fireSoon = false;
    this.aimSentAt = 0;
    this.follow();
  }
  /** Puts the gun away without shooting. */
  lowerGun(): void {
    if (this.aimFrom === null) return;
    this.aimFrom = null;
    this.fireSoon = false;
    this.actors.local.aim = undefined;
    this.hooks.sendAim({ angle: this.aimAngle, state: 'rest', at: this.serverNow() });
  }
  letGo(): void {
    if (this.aimFrom === null || !this.gun) return;
    this.follow();
    const wait = Math.max(this.gun.nextShotAt, this.gun.reloadUntil) - this.serverNow();
    if (wait <= 0) this.fire();
    // Almost ready: shoot as soon as it is. Otherwise nothing happens, and nothing is wasted.
    else if (wait < 260) this.fireSoon = true;
    else this.lowerGun();
  }
  private fire(): void {
    this.aimFrom = null;
    this.fireSoon = false;
    this.actors.local.aim = undefined;
    // Others are drawn a little in the past; the server checks the shot against what was on this screen.
    this.hooks.sendAim({ angle: this.aimAngle, state: 'fire', at: this.clock.renderTime(performance.now()) });
  }
  reload(): void {
    if (this.arena && !this.isGhost) this.hooks.reload();
  }
  /** Turns the gun towards the pointer, at the height of a chest: people are aimed at where they are drawn. */
  private follow(): void {
    if (this.controls.pointerX < 0) return;
    const w = this.stage.view.cssToWorld(this.controls.pointerX, this.controls.pointerY, this.pos.level * STOREY + GUN_Z);
    const dx = w.x - this.pos.x;
    const dy = w.y - this.pos.y;
    if (Math.hypot(dx, dy) > 0.15) this.aimAngle = Math.atan2(dy, dx);
  }
  private stepGun(): void {
    if (this.aimFrom === null) return;
    if (!this.armed) return this.lowerGun();
    this.follow();
    this.actors.local.aim = this.aimAngle;
    const now = this.serverNow();
    if (this.fireSoon && now >= Math.max(this.gun!.nextShotAt, this.gun!.reloadUntil)) return this.fire();
    const local = performance.now();
    if (local - this.aimSentAt < SIM.TICK_MS) return;
    this.aimSentAt = local;
    this.hooks.sendAim({ angle: this.aimAngle, state: 'aim', at: now });
  }
  /** Where the next bullet may go, cut by walls. */
  private drawCone(): void {
    if (this.aimFrom === null) return;
    const { pen, view: v } = this.stage;
    const z = this.pos.level * STOREY + GUN_Z;
    const now = this.serverNow();
    const half = funnelAt(now - this.aimFrom);
    const ready = now >= Math.max(this.gun?.nextShotAt ?? 0, this.gun?.reloadUntil ?? 0);
    const rays = 18;
    const at = (x: number, y: number, out: { x: number; y: number }): void => {
      const p = worldToScreen(x, y, z);
      out.x = v.toDeviceX(p.sx);
      out.y = v.toDeviceY(p.sy);
    };
    for (let i = 0; i < (rays + 1) * 2; i++) this.cone[i] ??= { x: 0, y: 0 };
    // The very paths the server may give the bullet: across the gun first, then along each of them to the wall it meets.
    for (let i = 0; i <= rays; i++) {
      const off = (i / rays) * 2 - 1;
      const a = this.aimAngle + off * GUN.DRIFT;
      const from = besideTheGun(this.loaded.world, this.doorOpen, this.pos, this.aimAngle, off * half);
      const d = bulletReach(this.loaded.world, this.doorOpen, from, a, 6);
      at(from.x, from.y, this.cone[i]!);
      at(from.x + Math.cos(a) * d, from.y + Math.sin(a) * d, this.cone[rays * 2 + 1 - i]!);
    }
    const steady = 1 - (half - GUN.NARROW) / (GUN.WIDE - GUN.NARROW);
    const tint = !ready ? 0xb0a596 : steady > 0.97 ? 0xff6a4a : 0xffd77a;
    pen.fillStyle(tint, ready ? 0.3 + 0.12 * steady : 0.2);
    pen.fillPoints(this.cone, true);
    // A dark edge under the bright one, to be seen on sand and at night alike.
    pen.lineStyle(4 * v.dpr, 0x2b1d14, 0.45);
    pen.strokePoints(this.cone, true);
    pen.lineStyle(1.8 * v.dpr, tint, ready ? 0.95 : 0.6);
    pen.strokePoints(this.cone, true);
  }

  say(id: string, text: string): void {
    if (this.actors.find(id)) this.labels.say(id, text);
  }
  cue(c: WorldCue): void {
    if (c.kind === 'train') this.trainUntil = performance.now() + 14_000;
    const actor = c.actorId ? this.actors.find(c.actorId) : null;
    this.cues.play(c, actor, this.pos, this.stage.view);
    if (c.kind === 'gunshot' && c.hit && c.to && c.actorId === this.actors.local.id) {
      const v = this.stage.view;
      const p = worldToScreen(c.to.x, c.to.y, c.level * STOREY + GUN_Z);
      this.hits.show(`${v.toDeviceX(p.sx) / v.dpr}px`, `${v.toDeviceY(p.sy) / v.dpr}px`);
      this.audio.play('hit_marker');
    }
  }

  applySnapshot(s: Snapshot): void {
    const now = performance.now();
    this.clock.observe(s.t, now);
    this.syncDoors(s.openDoors);
    const you = s.you;
    if (!this.started) {
      this.started = true;
      this.predictor.reset(you, s.ack);
      this.camera.jump();
      this.serverFacing = you.facing;
      this.actors.local.facing = you.facing;
      this.sight = s.sight;
    }
    if (!this.predictor.reconcile(s)) return;
    if (this.serverAnim === 'death' && you.anim !== 'death' && !this.isGhost) this.actors.local.born = 0;
    this.serverFacing = you.facing;
    this.serverAnim = you.anim;
    if (you.anim === 'death') this.passage.stop();
    else this.passage.tell(you.vault, this.serverNow());
    this.rest = you.rest;
    this.carrying = you.carrying;
    const traps = s.traps ?? [];
    this.troubles.setTraps(traps);
    if (traps.filter((t) => t.sprung).map((t) => t.id).join() !== this.traps.filter((t) => t.sprung).map((t) => t.id).join()) {
      this.traps = traps;
      this.layExtras();
    }
    this.interaction.resting = you.rest?.kind ?? null;
    if (you.busyUntil !== this.busyUntil) {
      this.busyFrom = this.serverNow();
      this.busyUntil = you.busyUntil;
    }
    this.wantedSight = s.sight;
    this.gun = s.gun;
    this.actors.local.shield = (s.gun?.shieldUntil ?? 0) > s.t;
    this.mates = s.mates ?? [];
    this.actors.applySnapshot(s);
  }

  private carrying: string | undefined;
  private traps: NonNullable<Snapshot['traps']> = [];
  private mates: NonNullable<Snapshot['mates']> = [];

  private syncDoors(open: readonly string[]): void {
    for (const id of open) if (!this.openDoors.has(id)) this.turnDoor(id, true);
    if (this.openDoors.size === open.length) return;
    for (const id of this.openDoors) if (!open.includes(id)) this.turnDoor(id, false);
  }
  private turnDoor(id: string, open: boolean): void {
    if (open) this.openDoors.add(id);
    else this.openDoors.delete(id);
    this.loaded.town.setDoor(id, open);
    const at = this.doorAt.get(id);
    if (this.loaded.field.setDoor(id, open)) {
      this.visionDirty = true;
      if (at) this.lamps.doorMoved(id, open, at.x, at.y);
    }
  }

  // ---------------------------------------------------------------- player intentions

  private readonly steer = (out: Steering): void => {
    // Once the match is over the server simulates nothing more.
    if ((this.isGhost && !this.rules.ghosts) || this.phase?.phase === 'FINISHED') return;
    if (this.controls.steer(out)) {
      this.autopilot.cancel();
      return;
    }
    if (this.predictor.isFrozen) this.autopilot.cancel();
    else this.autopilot.steer(this.predictor.position, out);
  };

  private use(id: string): void {
    // The job is on the screen: starting it again would throw away what is already done.
    if (this.self?.task) return;
    const item = this.guide.item(id);
    // Stairs are climbed on foot.
    if (item?.kind === 'stairs') return this.walkTo(id);
    // Holding a movement key would cancel a slow action right after it started.
    if (!item || item.durationMs > 0 || item.kind === 'valve' || item.kind === 'wire' || id === this.errandItem) this.controls.muteHeld();
    this.lowerGun();
    this.hooks.interact({ targetId: id });
  }

  interactKey(): void {
    const c = this.interaction.current;
    if (this.interaction.targeting || !c) return;
    if (c.kind === 'body') return this.reportBody(c.id, c.inRange);
    if (c.kind !== 'interactable') return;
    if (c.inRange) {
      this.autopilot.cancel();
      this.use(c.id);
    } else this.walkTo(c.id);
  }

  private reportBody(id: string, inRange: boolean): void {
    if (this.interaction.reports && inRange) this.hooks.report(id);
  }

  private walkTo(id: string): void {
    const item = this.guide.item(id);
    if (item) this.autopilot.goUse(this.predictor.position, item);
  }

  click(x: number, y: number, button: number): void {
    // The mouse aims; walking is for the keys.
    if (this.arena) {
      if (button === 0) this.raiseGun();
      else this.lowerGun();
      return;
    }
    const t = this.interaction.targeting;
    this.hoverIn = 0;
    this.pick();
    const c = this.interaction.current;
    if (t) {
      if (button !== 0) return;
      if (t.target === 'place') {
        const place = this.interaction.hoverPlace;
        if (place) this.hooks.useAbility({ abilityId: t.abilityId, target: { placeId: place.id } });
      } else if (c && c.inRange) {
        this.hooks.useAbility({ abilityId: t.abilityId, target: c.kind === 'body' ? { bodyId: c.id } : { playerId: c.id } });
      }
      return;
    }
    if (button === 0 && c?.kind === 'interactable' && this.controls.pointerX >= 0) {
      const p = this.stage.view.worldToCss(c.x, c.y, this.pos.level * STOREY);
      if (Math.hypot(p.x - x, p.y - y) < 90) {
        if (c.inRange) this.use(c.id);
        else this.walkTo(c.id);
        return;
      }
    }
    if (button === 0 && c?.kind === 'body' && c.inRange && this.controls.pointerX >= 0) return this.reportBody(c.id, true);
    if (this.predictor.isFrozen || (this.isGhost && !this.rules.ghosts)) return;
    const stairs = this.stairsUnder(x, y);
    if (stairs) return this.walkTo(stairs);
    const w = this.stage.view.cssToWorld(x, y, this.pos.level * STOREY);
    const map = this.loaded.world.map;
    if (w.x < 0 || w.y < 0 || w.x >= map.width || w.y >= map.height) return;
    this.autopilot.go(this.predictor.position, { x: w.x, y: w.y, level: this.pos.level });
  }
  /** The flight of steps drawn at this point of the screen, seen from either floor. */
  private stairsUnder(x: number, y: number): string | null {
    const { map } = this.loaded.world;
    for (const s of map.stairs) {
      if (Math.hypot(s.bottom.x - this.pos.x, s.bottom.y - this.pos.y) > 14) continue;
      const dx = s.top.x - s.bottom.x;
      const dy = s.top.y - s.bottom.y;
      const length = Math.hypot(dx, dy);
      for (let k = 1; k <= 8; k++) {
        // From below one sees the steps rise; from above, the hole in the floor.
        const along = k / 9;
        const w = this.stage.view.cssToWorld(x, y, (this.pos.level === 0 ? along : 1) * STOREY);
        const t = ((w.x - s.bottom.x) * dx + (w.y - s.bottom.y) * dy) / (length * length);
        const off = Math.abs((w.x - s.bottom.x) * dy - (w.y - s.bottom.y) * dx) / length;
        if (off > 0.75 || t < 0.05 || t > 0.95 || (this.pos.level === 0 && Math.abs(t - along) > 0.09)) continue;
        return map.interactables.find((i) => i.kind === 'stairs' && i.refId === s.id && i.level === this.pos.level)?.id ?? null;
      }
    }
    return null;
  }
  wheel(deltaY: number): void {
    this.camera.onWheel(deltaY);
  }
  releaseInput(): void {
    this.lowerGun();
    this.autopilot.cancel();
  }
  setBaseZoom(zoom: number): void {
    this.camera.baseZoom = zoom;
    this.camera.reducedMotion = this.options.reducedMotion;
  }

  // ---------------------------------------------------------------- frame

  resized(): void {
    const v = this.stage.view;
    this.labels.resize(v.width, v.height, v.dpr);
    this.fx.setCapacity(QUALITY[this.stage.quality].particles);
  }

  frame(rawDt: number): void {
    const begin = performance.now();
    this.now = begin;
    // The simulation needs the real elapsed time; animations must not jump after a pause.
    const dt = Math.min(rawDt, 100);
    this.frameMs = dt;
    this.time += dt / 1000;
    const { stage, predictor } = this;
    const { view, mood } = stage;
    const { town, world } = this.loaded;
    const local = this.actors.local;

    if (this.started) predictor.advance(rawDt, this.steer, this.hooks.sendMove);
    const lastX = this.pos.x;
    const lastY = this.pos.y;
    const lastLevel = this.pos.level;
    predictor.render(this.pos);
    this.hop = this.passage.at(this.serverNow());
    if (this.hop) {
      this.pos.x = this.hop.x;
      this.pos.y = this.hop.y;
      this.pos.level = this.hop.level;
      this.visionDirty = true;
    }
    const leap = Math.hypot(this.pos.x - lastX, this.pos.y - lastY);
    const climbed = !this.hop && this.placed && lastLevel !== this.pos.level && leap < 6;
    if (climbed) this.stance.climb(lastX + this.stance.x - this.pos.x, lastY + this.stance.y - this.pos.y, lastLevel, this.pos.level);
    if (predictor.snapped || climbed) {
      if (leap > 3 && !climbed) this.camera.jump();
      this.visionDirty = true;
    }
    this.stance.update(dt, this.pos, predictor.moving ? null : (this.rest ?? null), this.rest ? this.seats.rise(this.rest.x, this.rest.y, this.pos.level) : 0);
    this.stepGun();
    this.moveLocal(dt, lastX, lastY);
    this.updatePlace(!this.placed);

    mood.update(dt, this.phase, this.serverNow());
    this.sight += (this.wantedSight - this.sight) * (1 - Math.exp(-dt / 500));

    const feet = worldToScreen(local.x, local.y, this.hop ? this.hop.z : this.pos.level * STOREY + this.stance.rise);
    const speed = predictor.moving ? local.speed : 0;
    const dir = vectorFromFacing(local.facing);
    this.camera.update(dt, feet.sx, feet.sy, (dir.dx - dir.dy) * 64 * speed, (dir.dx + dir.dy) * 32 * speed, this.trialFocus(), this.time);

    const inside = this.place.buildingId !== null;
    this.indoors += ((inside ? 1 : 0) - this.indoors) * (1 - Math.exp(-dt / 170));
    const density = QUALITY[stage.quality].density * (this.options.reducedMotion ? 0.5 : 1);
    this.ambience.update(dt, this.time, view, mood, this.place, density, begin < this.trainUntil);
    this.fx.update(dt, this.time);
    this.actors.update(dt, begin, this.clock, mood.grade, this.options.shadows && !inside, this.time, this.isVeiled, this.inPlainView, this.onStep, this.ambience.standing);

    this.troubles.update(dt, this.time, this.serverNow(), view, this.place, mood.wind);

    emitAura(this.fx, local, dt / 1000);
    for (const a of this.actors.visible()) emitAura(this.fx, a, dt / 1000);

    const target = inside ? CUT_INDOORS : CUT_OUTDOORS;
    const c = stage.cutout;
    c.x = feet.sx;
    c.y = feet.sy - 48;
    const covered = town.update(
      view, dt, this.time, mood.grade.night, mood.wind, this.dark, local.x + local.y, c.x, c.y,
      Math.max(c.rx, 1), Math.max(c.ry, 1), feet.sx, feet.sy,
    );
    this.cut += ((covered || inside ? 1 : 0) - this.cut) * (1 - Math.exp(-dt / 130));
    c.rx += (target.rx * this.cut - c.rx) * (1 - Math.exp(-dt / 90));
    c.ry += (target.ry * this.cut - c.ry) * (1 - Math.exp(-dt / 90));
    // A closed cutout still needs a sliver of radius, or nothing would ever be tested against it.
    c.alpha = 1 + (target.alpha - 1) * Math.min(1, this.cut * 1.25);

    this.hoverIn -= dt;
    if (this.hoverIn <= 0) {
      this.hoverIn = 60;
      this.pick();
      this.lookAhead();
    }
    this.interaction.publish(view, this.actors);
    this.pointTheWay();
    this.labels.update(dt, view, this.actors.named(), local, this.trial !== null || this.isGhost);
    this.compose();
    this.drawPen();
    this.report(dt);
    this.fillState();
    this.cpu[this.cpuAt++ % this.cpu.length] = performance.now() - begin;
  }
  private placed = false;

  private moveLocal(dt: number, lastX: number, lastY: number): void {
    const a = this.actors.local;
    const p = this.predictor;
    const moved = Math.hypot(this.pos.x - lastX, this.pos.y - lastY);
    const speed = dt > 0 && moved < 1 ? (moved / dt) * 1000 : 0;
    a.speed += (speed - a.speed) * Math.min(1, dt / 60);
    a.stride += moved < 1 ? moved : 0;
    a.x = this.pos.x + this.stance.x;
    a.y = this.pos.y + this.stance.y;
    a.rise = this.stance.rise;
    a.tuck = this.stance.tuck;
    a.rest = p.moving ? undefined : this.rest?.kind;
    a.level = this.pos.level;
    a.vault = this.hop?.vault ?? null;
    if (a.leap(this.serverNow(), dt)) {
      this.stoppedFor = 0;
      return;
    }
    if (this.stance.riding) {
      a.speed = SIM.WALK_SPEED;
      if (p.moving) a.facing = facingFromVector(this.lastSteer.dx, this.lastSteer.dy);
      a.play(this.serverAnim === 'carry' ? 'carry' : 'walk', dt);
      return;
    }
    const walking = p.moving && a.speed > 0.35;
    if (p.moving) {
      const s = this.lastSteer;
      a.facing = facingFromVector(s.dx, s.dy);
      this.stoppedFor = 0;
    } else {
      this.stoppedFor += dt;
      // Snapshots are a round trip old: right after stopping they may still describe the previous turn.
      if (this.rest) a.facing = this.rest.facing;
      else if (this.stoppedFor > 450) a.facing = this.serverFacing;
    }
    if (this.aimFrom !== null) a.facing = facingFromVector(Math.cos(this.aimAngle), Math.sin(this.aimAngle));
    const server = this.serverAnim;
    const carrying = server === 'carry';
    a.carrying = this.carrying;
    const still = this.aimFrom !== null ? 'vote' : server === 'walk' || server === 'vault' ? 'idle' : server;
    a.play(walking ? (carrying ? 'carry' : 'walk') : still, dt);
  }
  private get lastSteer(): Steering {
    return this.predictor.steering;
  }

  private updatePlace(instant: boolean): void {
    const { world, town } = this.loaded;
    // During the trial everybody looks into the courtroom, ghosts at the other end of town included.
    const court = this.phase !== null && TRIAL_PHASES.has(this.phase.phase);
    const at: WorldPos = court ? { ...world.map.trial.center, level: 0 } : this.pos;
    const id = world.isIndoors(at) ? world.buildingAt(at) : null;
    if (id !== this.place.buildingId || at.level !== this.place.level || instant) {
      this.place = { buildingId: id, level: at.level };
      town.setPlace(this.place, instant);
      this.visionDirty = true;
      this.placed = true;
    }
    const area = world.areaAt(this.pos);
    if ((area?.id ?? null) !== this.areaId) {
      this.areaId = area?.id ?? null;
      this.hooks.onPlaceChanged(area ? { id: area.id, kind: area.kind, name: area.name } : null);
    }
  }

  private readonly isVeiled = (a: Actor): boolean => {
    if (a.level !== this.place.level) return true;
    const at: WorldPos = a;
    const { world } = this.loaded;
    if (!world.isIndoors(at)) return false;
    return world.buildingAt(at) !== this.place.buildingId;
  };

  /** Prisoners are drawn from public knowledge, so the client itself must respect walls and darkness. */
  private readonly inPlainView = (a: Actor): boolean => {
    if (this.isGhost || (this.phase !== null && (TRIAL_PHASES.has(this.phase.phase) || this.phase.phase === 'FINISHED'))) return true;
    if (this.pos.level !== a.level || Math.hypot(a.x - this.pos.x, a.y - this.pos.y) > this.sight) return false;
    return this.loaded.world.lineOfSight(this.pos, { x: a.x, y: a.y, level: a.level }, this.doorOpen);
  };

  private readonly onStep = (a: Actor): void => {
    const { world } = this.loaded;
    const map = world.map;
    const tile = Math.floor(a.y) * map.width + Math.floor(a.x);
    const floor = FLOORS[map.floors[a.level][tile] ?? 0] ?? 'none';
    const ground = TERRAINS[map.terrain[tile] ?? 0] ?? 'sand';
    let id: SfxId = 'step_sand';
    let dust = false;
    if (floor !== 'none') id = floor === 'stone' || floor === 'tile' ? 'step_stone' : floor === 'carpet' ? 'step_grass' : floor === 'dirt_floor' ? 'step_sand' : 'step_wood';
    else if (ground === 'grass') id = 'step_grass';
    else if (ground === 'boardwalk') id = 'step_wood';
    else if (ground === 'rock' || ground === 'gravel' || ground === 'rail') id = 'step_stone';
    else dust = true;
    const muffled = !a.local && world.wallsBetween(this.pos, a, this.doorOpen) > 0;
    this.audio.play(id, { at: { x: a.x, y: a.y, level: a.level }, gain: 0.42 * (a.local ? 0.8 : 1), muffled });
    if (!dust || a.veiled) return;
    const wet = this.stage.mood.rain > 0.5;
    for (let i = 0; i < 2; i++) {
      this.fx.spawn(wet
        ? { frame: 'splash', layer: 'world', depth: -999, x: a.sx + (Math.random() - 0.5) * 12, y: a.sy, life: 0.4, size: 16, grow: 2, alpha: 0.4, tint: 0xb9cbe0 }
        : {
          frame: 'puff1', layer: 'world', depth: a.x + a.y - 0.05, x: a.sx + (Math.random() - 0.5) * 14, y: a.sy - 3, vx: (Math.random() - 0.5) * 26, vy: -8 - Math.random() * 12,
          drag: 1.6, life: 0.55 + Math.random() * 0.35, size: 15, grow: 2.1, alpha: 0.3, tint: 0xe2b987, squash: 0.75,
        });
    }
  };

  private trialFocus(): CameraFocus | null {
    if (!this.phase || !TRIAL_PHASES.has(this.phase.phase)) return null;
    const { center, seats, cells } = this.loaded.world.map.trial;
    const p = worldToScreen(center.x, center.y);
    // Looks a little higher, or the cells would hide under the clock, and to the right, where the panel covers the view.
    const up = cells.reduce((s, c) => s + worldToScreen(c.x, c.y).sy - p.sy, 0) / Math.max(1, cells.length);
    // Wide enough to keep the cells in the picture.
    let radius = 3.4;
    for (const s of seats) radius = Math.max(radius, Math.hypot(s.x - center.x, s.y - center.y));
    const v = this.stage.view;
    const zoom = Math.min((v.width / v.dpr) * 0.5 / (radius * 181), (v.height / v.dpr) * 0.56 / (radius * 90 + 110));
    return { x: p.sx + 45, y: p.sy - 40 + Math.min(0, up) * 0.3, zoom: Math.max(0.6, Math.min(1.9, zoom)) };
  }

  private pick(): void {
    if (this.arena) this.interaction.people = [...this.hostagesAtHand()];
    const roaming = this.phase?.phase === 'DAY' || this.phase?.phase === 'NIGHT';
    this.interaction.reports = roaming && !this.arena && !this.isGhost;
    this.interaction.unfinished = this.isGhost ? new Set((this.self?.objectives ?? []).flatMap((o) => (o.kind === 'errand' && !o.done && o.at ? [o.at.itemId] : []))) : null;
    this.interaction.update(
      this.pos, vectorFromFacing(this.actors.local.facing), this.actors, this.stage.view,
      { x: this.controls.pointerX, y: this.controls.pointerY, at: this.controls.pointerAt }, performance.now(),
      this.predictor.isFrozen || (this.isGhost && (!this.rules.ghosts || !roaming)) || this.busyUntil > this.serverNow() || this.self?.task != null,
    );
    this.interaction.mark(this.pos, this.actors);
  }

  /** Chooses the landmark to point at. The arrow follows it on every frame; the choice can wait a few. */
  private lookAhead(): void {
    this.pickErrand();
    const wanted = this.phase && ERRAND_PHASES.has(this.phase.phase) && (!this.isGhost || this.rules.ghosts) ? this.errandItem : null;
    this.lead = wanted ? this.guide.next(this.pos, wanted) : null;
    this.plotRoute();
    this.interaction.wanted = this.lead?.itemId ?? null;
    this.highlight.set(this.lead ? (this.guide.item(this.lead.itemId) ?? null) : null);
  }
  private plotRoute(): void {
    const { lead } = this;
    if (!lead) {
      this.routeTo = '';
      this.route.set([]);
      return;
    }
    // Every 60 ms; the way itself only has to be right again now and then.
    if (lead.itemId === this.routeTo && --this.routeIn > 0) return;
    this.routeTo = lead.itemId;
    this.routeIn = 8;
    const { world } = this.loaded;
    this.route.set(world.findPath(world.nearestFree(this.pos), world.nearestFree({ x: lead.x, y: lead.y, level: lead.level })) ?? []);
  }
  private pointTheWay(): void {
    const { lead } = this;
    if (!lead) {
      if (this.guiding) this.hooks.onGuide(null);
      this.guiding = false;
      return;
    }
    this.guiding = true;
    const v = this.stage.view;
    const kind = this.guide.item(lead.itemId)?.kind;
    const p = worldToScreen(lead.x, lead.y, lead.level * STOREY + (kind ? promptHeight(kind) : 1.1));
    const w = v.width / v.dpr;
    const h = v.height / v.dpr;
    const top = this.phase?.crisis ? 0.4 : 0.27;
    const seen = aim(Math.round(v.toDeviceX(p.sx)) / v.dpr, Math.round(v.toDeviceY(p.sy)) / v.dpr, w, h, top);
    // Within reach, the way round to the other side of the counter no longer matters.
    const distance = lead.distance < 2 ? lead.distance : Math.max(lead.distance, this.route.length);
    // Out of view: point along the street, not through the houses.
    const bend = seen.turn === null ? undefined : this.route.ahead(this.pos, 1, 7).at(-1);
    if (bend) {
      const b = worldToScreen(bend.x, bend.y, lead.level * STOREY);
      const f = worldToScreen(this.pos.x, this.pos.y, lead.level * STOREY);
      const far = 1e4 / Math.max(1, Math.hypot(b.sx - f.sx, b.sy - f.sy));
      this.hooks.onGuide({ ...aim(w / 2 + (b.sx - f.sx) * far, h / 2 + (b.sy - f.sy) * far, w, h, top), distance, via: lead.via, goal: this.errandItem ?? '' });
    } else this.hooks.onGuide({ ...seen, distance, via: lead.via, goal: this.errandItem ?? '' });
  }

  private readonly lifted: Sprite[] = [];

  /** Fills the batches in drawing order. */
  private compose(): void {
    const { stage, actors, ambience, fx } = this;
    const { town } = this.loaded;
    stage.ground.items = town.ground;
    stage.ground.count = town.ground.length;

    const decals = stage.decals.items;
    decals.length = 0;
    for (const s of ambience.shadows) decals.push(s);
    for (const s of this.troubles.floor) decals.push(s);
    const t = this.interaction.targeting;
    if (t && t.range !== null && t.range < 14) {
      const a = actors.local;
      this.range.x = a.sx;
      this.range.y = a.sy;
      this.range.scaleX = this.range.scaleY = (t.range * 90.5) / 124;
      this.range.alpha = 0.55 + 0.2 * Math.sin(this.time * 4);
      decals.push(this.range);
    }
    if (this.troubles.blaze.length > 0) {
      for (const s of this.troubles.blaze) actors.standing.push(s);
      sortByDepth(actors.standing);
    }
    if (this.interaction.layMarker(this.marker, this.time)) decals.push(this.marker);
    if (this.lead) {
      const p = worldToScreen(this.lead.x, this.lead.y, this.lead.level * STOREY);
      this.beacon.x = p.sx;
      this.beacon.y = p.sy;
      this.beacon.scaleX = this.beacon.scaleY = 0.8 + 0.12 * Math.sin(this.time * 5);
      this.beacon.alpha = 0.85;
      decals.push(this.beacon);
      // Dots along the way on foot, running towards the target.
      const flow = (this.time * 1.2) % 1;
      this.route.ahead(this.pos, 1, 9).forEach((q, i, all) => {
        const next = all[i + 1] ?? q;
        const s = (this.trail[i] ??= new Sprite(this.fx.region('step')));
        const d = worldToScreen(q.x + (next.x - q.x) * flow, q.y + (next.y - q.y) * flow, this.lead!.level * STOREY);
        s.x = d.sx;
        s.y = d.sy;
        s.tint = 0xffd21f;
        s.scaleX = s.scaleY = 1;
        const along = (i + flow) / 9;
        s.alpha = 0.95 * Math.min(1, (i + flow) * 1.2, (1 - along) * 3);
        if (s.alpha > 0.02) decals.push(s);
      });
      this.highlight.lay(actors.standing, this.time, this.stage.view.zoom);
      sortByDepth(actors.standing);
    }
    const to = this.autopilot.destination;
    if (to && to.level === this.pos.level) {
      const p = worldToScreen(to.x, to.y, to.level * STOREY);
      this.waypoint.x = p.sx;
      this.waypoint.y = p.sy;
      this.waypoint.scaleX = this.waypoint.scaleY = 0.34 + 0.05 * Math.sin(this.time * 6);
      this.waypoint.tint = 0xfff0cc;
      this.waypoint.alpha = 0.7;
      decals.push(this.waypoint);
    }
    for (const s of actors.floor) decals.push(s);
    let moving = actors.standing;
    const floor = town.floorDepth;
    if (floor !== null) {
      // Upstairs the floor itself is painted among the objects, so its shadows and marks have to join them.
      moving = this.lifted;
      moving.length = 0;
      for (const s of decals) {
        s.depth = floor;
        moving.push(s);
      }
      for (const s of actors.standing) moving.push(s);
      sortByDepth(moving);
      decals.length = 0;
    }
    stage.decals.count = decals.length;

    // Merge two sorted lists.
    const out = this.merged;
    const fixed = town.objects;
    let n = 0;
    let i = 0;
    let j = 0;
    while (i < fixed.length || j < moving.length) {
      const a = fixed[i];
      const b = moving[j];
      if (a && (!b || a.depth <= b.depth)) {
        out[n++] = a;
        i++;
      } else if (b) {
        out[n++] = b;
        j++;
      }
    }
    stage.objects.items = out;
    stage.objects.count = n;

    const above = stage.above.items;
    above.length = 0;
    for (const s of town.overhead) above.push(s);
    for (const s of ambience.sky) above.push(s);
    for (const s of fx.air) above.push(s);
    stage.above.count = above.length;

    const glow = stage.glow.items;
    glow.length = 0;
    for (const s of this.lamps.halos) glow.push(s);
    for (const f of ambience.glowing) glow.push(f.sprite);
    for (const s of this.troubles.rooftops) glow.push(s);
    for (const s of fx.glow) glow.push(s);
    if (t && t.range !== null && t.range < 14) glow.push(this.range);
    const plot = this.interaction.hoverPlace;
    if (plot) {
      const { x, y, w, h } = plot.rect;
      [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].forEach(([cx, cy], k) => {
        const s = this.plot[k]!;
        const p = worldToScreen(cx!, cy!);
        s.x = p.sx;
        s.y = p.sy;
        s.scaleX = 1.6;
        s.scaleY = 0.9;
        s.alpha = 0.9;
        glow.push(s);
      });
    }
    stage.glow.count = glow.length;
    stage.labels.items = this.labels.items;
    stage.labels.count = this.labels.items.length;
  }

  /** Vector overlays: plot outline while choosing a place and the progress arc of the current action. */
  private drawPen(): void {
    const pen = this.stage.pen;
    const v = this.stage.view;
    pen.clear();
    this.drawCone();
    this.cues.drawTracers(pen, v, this.frameMs);
    const plot = this.interaction.hoverPlace;
    if (plot) {
      const { x, y, w, h } = plot.rect;
      pen.lineStyle(3 * v.dpr, 0xffd77a, 0.85);
      pen.beginPath();
      [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].forEach(([cx, cy], i) => {
        const p = worldToScreen(cx!, cy!);
        const px = v.toDeviceX(p.sx);
        const py = v.toDeviceY(p.sy);
        if (i === 0) pen.moveTo(px, py);
        else pen.lineTo(px, py);
      });
      pen.closePath();
      pen.strokePath();
    }
    const now = this.serverNow();
    const total = this.busyUntil - this.busyFrom;
    if (now < this.busyUntil && total > 80) {
      const a = this.actors.local;
      const k = Math.min(1, (now - this.busyFrom) / total);
      const x = v.toDeviceX(a.sx);
      const y = v.toDeviceY(a.sy - a.heightPx) - 20 * v.dpr;
      const r = 13 * v.dpr;
      pen.fillStyle(0x1e1410, 0.72);
      pen.fillCircle(x, y, r + 3 * v.dpr);
      pen.lineStyle(4.5 * v.dpr, 0x5b4030, 0.9);
      pen.strokeCircle(x, y, r);
      pen.lineStyle(4.5 * v.dpr, 0xffcf6b, 1);
      pen.beginPath();
      pen.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2, false, 0.05);
      pen.strokePath();
    }
  }

  private report(dt: number): void {
    this.minimapIn -= dt;
    if (this.minimapIn > 0) return;
    this.minimapIn = 100;
    const a = this.actors.local;
    this.audio.setListener(this.pos.x, this.pos.y, this.pos.level);
    const others: { id: string; x: number; y: number; silhouette: boolean }[] = [];
    for (const o of this.actors.visible()) if (o.pose.present) others.push({ id: o.id, x: o.x, y: o.y, silhouette: o.seen === 'silhouette' });
    for (const m of this.mates) if (!others.some((o) => o.id === m.id)) others.push({ id: m.id, x: m.x, y: m.y, silhouette: false });
    this.hooks.onMinimap({ you: { x: this.pos.x, y: this.pos.y, facing: a.facing }, others });
  }

  private fillState(): void {
    const s = this.stage.state;
    s.time = this.time;
    s.playerX = this.pos.x;
    s.playerY = this.pos.y;
    s.floorPx = worldToScreen(0, 0, 0).sy - worldToScreen(0, 0, this.pos.level * STOREY).sy;
    s.sight = this.sight;
    s.indoors = this.indoors;
    const trial = this.phase !== null && TRIAL_PHASES.has(this.phase.phase);
    const los = this.isGhost || trial || this.phase?.phase === 'FINISHED' ? 0 : 1;
    s.los += (los - s.los) * 0.06;
    const speaker = trial && this.trial?.speaker ? this.actors.find(this.trial.speaker) : null;
    s.spot += ((speaker ? 1 : 0) - s.spot) * 0.05;
    if (speaker) {
      const k = s.spot < 0.05 ? 1 : 0.08;
      s.spotX += (speaker.sx - s.spotX) * k;
      s.spotY += (speaker.sy - 40 - s.spotY) * k;
      s.spotR = 150;
    }
  }

  // ---------------------------------------------------------------- lights (runs right before Phaser renders)

  private readonly ambient: [number, number, number] = [1, 1, 1];
  private frameMs = 16;
  private visionLit = false;
  private readonly lightScene: LightScene;

  /** The lantern in the viewer's hand, exactly as far as the server lets them see, and moonlight beyond it. */
  private lantern(): void {
    const night = this.stage.mood.grade.night;
    if (night <= 0.05 || this.isGhost) return;
    const flame = 0.94 + 0.04 * Math.sin(this.time * 8.3) + 0.02 * Math.sin(this.time * 19.7);
    const k = night * flame;
    this.stage.lights.drawLight(this.lanternMesh, 0.62 * k, 0.45 * k, 0.26 * k, this.sight * 1.12, 0.45);
    // Enough for shapes, not for faces.
    this.stage.lights.drawLight(this.lanternMesh, 0.05 * night, 0.07 * night, 0.12 * night, this.visionReach * 1.25, 0);
  }

  paint(): void {
    const { stage, visionMesh, peopleMesh, roomMesh } = this;
    const { lights, view, mood } = stage;
    const { field, world } = this.loaded;
    const g = mood.grade;
    lights.begin();

    const night = g.night;
    const wantReach = this.phase?.phase === 'NIGHT' ? Math.max(this.sight, SIM.NIGHT_SILHOUETTE) + 1 : this.sight + 1;
    const { x, y, level } = this.pos;
    if (this.visionDirty || (night > 0.05) !== this.visionLit || level !== this.visionLevel || Math.abs(wantReach - this.visionReach) > 0.3 || Math.hypot(x - this.visionX, y - this.visionY) > 0.02) {
      this.visionDirty = false;
      this.visionLit = night > 0.05;
      this.visionX = x;
      this.visionY = y;
      this.visionLevel = level;
      this.visionReach = wantReach;
      field.visible(level, x, y, level * STOREY + 0.9, wantReach, this.place.buildingId === null, this.vision);
      lights.updateMesh(visionMesh, this.vision, true);
      if (night > 0.05) {
        field.visible(level, x, y, level * STOREY + 0.9, wantReach, this.place.buildingId === null, this.vision, false);
        lights.updateMesh(this.lanternMesh, this.vision, true);
      }
    }
    const people = this.people;
    people.clear();
    for (const a of this.actors.named()) if (a.level === level) people.rect(a.sx - 26, a.sy - a.heightPx - 8, a.sx + 26, a.sy + 10);
    const me = this.actors.local;
    people.rect(me.sx - 34, me.sy - me.heightPx - 16, me.sx + 34, me.sy + 14);
    lights.updateMesh(peopleMesh, people, true);

    const ambient = g.ambient;
    const inside = this.indoors;
    // Rooms keep a little warmth of their own by day and lose some moonlight by night.
    const dim = 1 - inside * (0.16 + 0.12 * night);
    const base = this.ambient;
    base[0] = ambient[0] * dim * (1 + 0.04 * inside);
    base[1] = ambient[1] * dim;
    base[2] = ambient[2] * dim * (1 - 0.06 * inside);
    lights.beginLight(base);
    const scene = this.lightScene;
    scene.time = this.time;
    scene.dtMs = this.frameMs;
    scene.place = this.place;
    scene.dark = this.dark;
    scene.x = x;
    scene.y = y;
    this.lamps.draw(scene);
    if (this.place.buildingId) this.lamps.drawSun(this.place.buildingId, this.place.level, mood);
    if (this.lead) {
      const p = worldToScreen(this.lead.x, this.lead.y, this.lead.level * STOREY);
      lights.addBlob(p.sx, p.sy - 34, 120, 100, 0.42 * night, 0.34 * night, 0.12 * night);
    }
    if (this.isGhost) lights.addBlob(me.sx, me.sy - 40, 260, 170, 0.16, 0.26, 0.4);
    // Marks must be readable at midnight.
    for (const a of this.actors.visible()) if (a.targetable) lights.addBlob(a.sx, a.sy - 30, 95, 80, 0.5, 0.2, 0.14);
    for (const f of this.ambience.glowing) lights.addBlob(f.sprite.x, f.sprite.y + 4, 24, 15, 0.3 * f.sprite.alpha, 0.34 * f.sprite.alpha, 0.1 * f.sprite.alpha);
    this.loaded.town.eachGlow((gx, gy, w, h, a) => lights.addBlob(gx, gy, w * 0.8, h * 0.8, 0.3 * a, 0.19 * a, 0.08 * a));
    this.troubles.light(lights, this.time, this.place);
    this.cues.light(lights);
    lights.flushBlobs();
    lights.endLight();

    lights.beginMask();
    lights.drawMask(visionMesh, 1, 0);
    this.lamps.drawSeen(view, this.loaded.town.shellAlpha, stage.cutout);
    lights.drawMask(peopleMesh, 1, 0);
    if (this.place.buildingId) {
      const b = world.map.buildings.find((r) => r.id === this.place.buildingId);
      if (b) this.layRoom(b.rect, level);
    }
    if (inside > 0.01) lights.drawMask(roomMesh, 0, 1);
    lights.end();
  }

  /** Outline of the building on screen: its floor plus the back walls standing on it. */
  private layRoom(r: { x: number; y: number; w: number; h: number }, level: Level): void {
    const z = level * STOREY;
    const top = z + STOREY;
    const g = this.people;
    g.clear();
    const at = (x: number, y: number, h: number) => {
      const p = worldToScreen(x, y, h);
      return [p.sx, p.sy] as const;
    };
    const ring = [
      at(r.x, r.y + r.h, z), at(r.x + r.w, r.y + r.h, z), at(r.x + r.w, r.y, z), at(r.x + r.w, r.y, top), at(r.x, r.y, top), at(r.x, r.y + r.h, top),
    ];
    const first = ring[0]!;
    for (let i = 1; i < ring.length - 1; i++) {
      g.flat(...first);
      g.flat(...ring[i]!);
      g.flat(...ring[i + 1]!);
    }
    this.stage.lights.updateMesh(this.roomMesh, g, true);
  }

  // ---------------------------------------------------------------- diagnostics and disposal

  /** Development numbers; nothing in the game reads them. */
  debug(): Record<string, number> {
    const p = this.predictor.stats;
    const mean = (a: Float32Array, n: number) => { let s = 0; for (let i = 0; i < n; i++) s += a[i]!; return n > 0 ? s / n : 0; };
    const max = (a: Float32Array, n: number) => { let s = 0; for (let i = 0; i < n; i++) s = Math.max(s, a[i]!); return s; };
    const nCpu = Math.min(this.cpuAt, this.cpu.length);
    const nFrame = Math.min(this.stage.frames, this.stage.frameTimes.length);
    const town = this.loaded.town.stats;
    return {
      cpuMean: mean(this.cpu, nCpu), cpuMax: max(this.cpu, nCpu), frameMean: mean(this.stage.frameTimes, nFrame), frameMax: max(this.stage.frameTimes, nFrame),
      predictionMean: p.errorSum / Math.max(1, p.snapshots), predictionMax: p.errorMax, corrections: p.corrections, snaps: p.snaps, snapshots: p.snapshots, tickOffset: p.offset,
      interpolationDelay: this.clock.delayMs, pieces: town.pieces, drawnPieces: town.drawn, rebuilds: town.rebuilds, particles: this.fx.count,
      lightCalls: this.stage.lights.drawCalls, x: this.pos.x, y: this.pos.y, level: this.pos.level,
    };
  }

  destroy(): void {
    if (this.guiding) this.hooks.onGuide(null);
    this.interaction.dispose();
    this.hits.destroy();
    this.labels.destroy();
    this.lamps.destroy();
    for (const m of [this.visionMesh, this.lanternMesh, this.peopleMesh, this.roomMesh]) this.stage.lights.deleteMesh(m);
    for (const b of [this.stage.ground, this.stage.decals, this.stage.objects, this.stage.above, this.stage.glow, this.stage.labels]) {
      b.items = [];
      b.count = 0;
    }
    this.stage.pen.clear();
    // Doors belong to the town, which survives a reconnection: leave it as a stranger would find it.
    for (const id of [...this.openDoors]) this.turnDoor(id, false);
  }
}
