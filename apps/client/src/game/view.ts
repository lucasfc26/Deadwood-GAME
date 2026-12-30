import { createWorld, generateTown } from '@deadwood/game-core';
import type { GameStart, PhaseInfo, PublicPlayer, SelfState, ShootoutState, Snapshot, TrialState, WorldCue } from '@deadwood/protocol';
import type { TownMap } from '@deadwood/shared';
import type { ArtBaker, AudioDirector, GameView, GameViewHooks, TownArt } from '../contracts';
import { AtlasTextures } from './gfx/sprite';
import { Stage, type Quality } from './gfx/stage';
import { Controls } from './scene/controls';
import type { Targeting } from './scene/interaction';
import { Session, type LoadedTown, type SessionOptions } from './scene/session';
import { Wardrobe } from './scene/skins';
import { Town } from './scene/town';
import { SightField } from './sim/sight-field';

interface Deps {
  art: ArtBaker;
  audio: AudioDirector;
  hooks: GameViewHooks;
  t: (key: string) => string;
}
interface Ready extends LoadedTown {
  map: TownMap;
  art: TownArt;
  textures: AtlasTextures;
}

/** Lets the browser paint and answer input. Not requestAnimationFrame: that one stops in background tabs. */
const breathe = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/** Lifecycle around a session: boot, load, replace, destroy. Everything per-frame lives in the session. */
export class DeadwoodView implements GameView {
  private stage: Stage | null = null;
  private boot: Promise<Stage | null>;
  private town: Ready | null = null;
  private wardrobe: Wardrobe | null = null;
  private session: Session | null = null;
  private controls: Controls | null = null;
  private run = 0;
  private destroyed = false;
  private lastSnapshot: Snapshot | null = null;
  private targeting: Targeting | null = null;
  private inputEnabled = true;
  private zoom = 1;
  private quality: Quality = 'high';
  private readonly options: SessionOptions = { shadows: true, reducedMotion: false };
  /** Milliseconds spent in each loading stage; development only. */
  readonly timings: Record<string, number> = {};

  /** The match as last described, to rebuild everything after the browser takes the GPU away. */
  private data: GameStart | null = null;

  constructor(private readonly parent: HTMLElement, private readonly deps: Deps) {
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    this.boot = this.open();
  }

  private open(): Promise<Stage | null> {
    return Stage.create(this.parent).then((stage) => {
      if (this.destroyed) {
        stage.destroy();
        return null;
      }
      this.stage = stage;
      stage.setQuality(this.quality);
      stage.onFrame = (dt) => this.session?.frame(dt);
      stage.paintLights = () => this.session?.paint();
      stage.onResize = () => this.session?.resized();
      this.wardrobe = new Wardrobe(stage.game, this.deps.art, breathe);
      this.controls = new Controls(stage.game.canvas, {
        interact: () => this.session?.interactKey(),
        cancel: () => { if (this.targeting) this.setTargeting(null); this.session?.lowerGun(); },
        click: (x, y, button) => this.session?.click(x, y, button),
        letGo: () => this.session?.letGo(),
        reload: () => this.session?.reload(),
        wheel: (dy) => this.session?.wheel(dy),
        released: () => this.session?.releaseInput(),
      });
      this.controls.setEnabled(this.inputEnabled);
      const { canvas } = stage.game;
      canvas.addEventListener('webglcontextlost', () => stage.veil(true));
      // After the frame in which Phaser restores its own resources.
      canvas.addEventListener('webglcontextrestored', () => setTimeout(() => this.recover(stage), 0));
      return stage;
    });
  }

  /** Every texture and program is gone and the pages were released: start over with a new stage. */
  private recover(lost: Stage): void {
    if (this.destroyed || this.stage !== lost) return;
    this.close();
    this.boot = this.open();
    if (this.data) this.start(this.data).catch((e: unknown) => console.error(e));
  }

  async start(data: GameStart): Promise<void> {
    this.data = data;
    const run = ++this.run;
    const alive = () => run === this.run && !this.destroyed;
    const progress = (f: number) => { if (alive()) this.deps.hooks.onLoadProgress(f); };
    const stage = await this.boot;
    const { wardrobe, controls } = this;
    if (!stage || !wardrobe || !controls || !alive()) return;
    stage.veil(true);
    this.session?.destroy();
    this.session = null;
    this.lastSnapshot = null;
    progress(0);

    let town = this.town;
    if (!town || town.map.seed !== data.townSeed) {
      this.dropTown();
      town = await this.build(data.townSeed, stage, alive, progress);
      if (!town) return;
      this.town = town;
    }
    const began = performance.now();
    await wardrobe.load([...data.players, ...(data.shootout?.hostages ?? [])].map((p) => p.appearance), alive, (f) => progress(0.72 + 0.26 * f));
    this.timings.characters = performance.now() - began;
    if (!alive()) return;

    this.session = new Session(stage, town, wardrobe, this.deps.audio, this.deps.hooks, controls, this.options, data);
    this.session.setBaseZoom(this.zoom);
    this.session.setTargeting(this.targeting);
    if (this.lastSnapshot) this.session.applySnapshot(this.lastSnapshot);
    this.deps.hooks.onReady(town.art, town.map);
    progress(1);
    stage.veil(false);
  }

  private async build(seed: string, stage: Stage, alive: () => boolean, progress: (f: number) => void): Promise<Ready | null> {
    const lap = (name: string, from: number) => { this.timings[name] = performance.now() - from; };
    let t = performance.now();
    await breathe();
    const map = generateTown(seed);
    const world = createWorld(map);
    lap('generate', t);
    progress(0.04);
    await breathe();
    if (!alive()) return null;
    t = performance.now();
    const art = await this.deps.art.bakeTown(map, (f) => progress(0.04 + 0.6 * f));
    lap('bake', t);
    if (!alive()) return null;
    t = performance.now();
    const textures = new AtlasTextures(stage.game, art);
    for (let i = 0; i < textures.pageCount; i++) {
      textures.uploadPage(i, false);
      progress(0.64 + (0.06 * (i + 1)) / textures.pageCount);
      await breathe();
      if (!alive()) {
        textures.destroy();
        return null;
      }
    }
    lap('upload', t);
    const wall = stage.fx.region('wall');
    if (!wall) throw new Error('Missing effect frame wall');
    const town = new Town(map, art, textures, wall);
    textures.releasePages();
    return { map, world, art, textures, town, field: new SightField(map) };
  }

  private dropTown(): void {
    this.town?.textures.destroy();
    this.town = null;
  }

  applySnapshot(s: Snapshot): void {
    if (this.session) this.session.applySnapshot(s);
    else this.lastSnapshot = s;
  }
  setPhase(p: PhaseInfo): void {
    if (this.data) this.data = { ...this.data, phase: p };
    this.session?.setPhase(p);
  }
  setPlayers(players: PublicPlayer[]): void {
    if (this.data) this.data = { ...this.data, players: players };
    this.session?.setPlayers(players);
  }
  setSelf(self: SelfState): void {
    if (this.data) this.data = { ...this.data, self: self };
    this.session?.setSelf(self);
  }
  setTrial(t: TrialState | null): void {
    if (this.data) this.data = { ...this.data, trial: t };
    this.session?.setTrial(t);
  }
  setShootout(state: ShootoutState): void {
    if (this.data?.shootout) this.data = { ...this.data, shootout: { ...this.data.shootout, state } };
    this.session?.setShootout(state);
  }
  cue(c: WorldCue): void {
    this.session?.cue(c);
  }
  setTargeting(t: Targeting | null): void {
    this.targeting = t;
    this.session?.setTargeting(t);
  }
  say(playerId: string, text: string): void {
    this.session?.say(playerId, text);
  }
  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    this.controls?.setEnabled(enabled);
  }
  setOptions(o: { zoom: number; look: number; reducedMotion: boolean; shadows: boolean; quality: Quality }): void {
    this.zoom = o.zoom;
    this.quality = o.quality;
    this.options.shadows = o.shadows;
    this.options.reducedMotion = o.reducedMotion;
    this.stage?.setQuality(o.quality);
    this.session?.resized();
    this.session?.setBaseZoom(o.zoom);
  }

  /** Development only. */
  debug(): Record<string, number> {
    return { ...this.timings, ...(this.session?.debug() ?? {}) };
  }

  private close(): void {
    this.run++;
    this.session?.destroy();
    this.session = null;
    this.controls?.destroy();
    this.dropTown();
    this.wardrobe?.destroy();
    this.stage?.destroy();
    this.stage = null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.close();
  }
}
