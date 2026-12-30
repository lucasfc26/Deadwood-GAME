import { createWorld, generateTown, type World } from '@deadwood/game-core';
import type { GameStart, PhaseInfo, PublicPlayer, SelfState, ShootoutState, Snapshot, TrialState, WorldCue } from '@deadwood/protocol';
import type { ArtBaker, AudioDirector, GameView, GameViewHooks, LiveTown } from '../../contracts';
import type { Targeting } from '../scene/interaction';
import { LookControls } from './controls';
import { LiveSession, type LiveOptions } from './session';

interface Deps { art: ArtBaker; audio: AudioDirector; hooks: GameViewHooks; t: (key: string) => string }
const breathe = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/** The town seen from the street, over the shoulder or through one's own eyes. Lifecycle only: every frame belongs to the session. */
export class LiveView implements GameView {
  private readonly canvas = document.createElement('canvas');
  private readonly abort = new AbortController();
  private readonly watch: ResizeObserver;
  private readonly controls: LookControls;
  private loaded: { seed: string; world: World; town: LiveTown } | null = null;
  private session: LiveSession | null = null;
  private data: GameStart | null = null;
  private lastSnapshot: Snapshot | null = null;
  private targeting: Targeting | null = null;
  private readonly options: LiveOptions = { reducedMotion: false, quality: 'high' };
  private enabled = true;
  private run = 0;
  private raf = 0;
  private last = 0;
  private cpu = 0;
  private destroyed = false;
  readonly timings: Record<string, number> = {};

  constructor(private readonly parent: HTMLElement, private readonly deps: Deps) {
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none' });
    this.canvas.tabIndex = -1; parent.append(this.canvas);
    const o = { signal: this.abort.signal };
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.pause(); }, o);
    // The programs, pictures and shapes are gone: build the town again.
    this.canvas.addEventListener('webglcontextrestored', () => { this.drop(); if (this.data) this.start(this.data).catch((e: unknown) => console.error(e)); }, o);
    this.watch = new ResizeObserver(() => this.fit()); this.watch.observe(parent);
    this.controls = new LookControls(this.canvas, {
      interact: () => this.session?.interactKey(), cancel: () => { if (this.targeting) this.setTargeting(null); this.session?.lowerGun(); },
      click: (x, _y, button) => this.session?.click(x, button), letGo: () => this.session?.letGo(), reload: () => this.session?.reload(), wheel: () => undefined, released: () => this.session?.releaseInput(),
    }, () => this.hint());
  }
  private hint(): void { this.session?.hint(!this.controls.engaged && this.enabled && !this.controls.lending ? 'live.capture' : null); }
  private fit(): void {
    const w = Math.max(1, this.parent.clientWidth), h = Math.max(1, this.parent.clientHeight);
    this.loaded?.town.resize(w, h, window.devicePixelRatio || 1); this.session?.resize(w, h);
  }

  async start(data: GameStart): Promise<void> {
    this.data = data;
    const run = ++this.run, alive = (): boolean => run === this.run && !this.destroyed, progress = (f: number): void => { if (alive()) this.deps.hooks.onLoadProgress(f); };
    this.pause(); this.session?.destroy(); this.session = null; this.lastSnapshot = null; progress(0);
    if (this.loaded?.seed !== data.townSeed) {
      this.drop(); await breathe();
      const began = performance.now(), world = createWorld(generateTown(data.townSeed)); progress(0.04); await breathe();
      if (!alive()) return;
      const town = await this.deps.art.mountTown(this.canvas, world.map, (f) => progress(0.04 + 0.92 * f));
      if (!alive()) { town.dispose(); return; }
      this.loaded = { seed: data.townSeed, world, town }; this.timings.build = performance.now() - began;
      town.setQuality(this.options.quality);
    }
    const { town, world } = this.loaded!;
    const session = (this.session = new LiveSession(this.parent, town, world, this.deps.audio, this.deps.hooks, this.controls, this.options, data));
    session.setTargeting(this.targeting);
    if (this.lastSnapshot) session.applySnapshot(this.lastSnapshot);
    this.fit();
    // Pages of sprites belong to the other view; here only the map is wanted.
    this.deps.hooks.onReady({ pages: [], frames: {}, scale: 1, pieces: [], minimap: town.minimap, mapScale: town.mapScale }, world.map);
    // The first picture sends everything to the card: it belongs to the loading, not to the game.
    session.frame(16); progress(1); this.last = performance.now(); this.raf = requestAnimationFrame(this.tick);
  }
  private readonly tick = (): void => {
    this.raf = requestAnimationFrame(this.tick);
    const now = performance.now(), dt = now - this.last; this.last = now;
    this.session?.frame(dt); this.hint();
    this.cpu += (performance.now() - now - this.cpu) * 0.05;
  };
  private pause(): void { cancelAnimationFrame(this.raf); this.raf = 0; }
  private drop(): void { this.pause(); this.session?.destroy(); this.session = null; this.loaded?.town.dispose(); this.loaded = null; }

  applySnapshot(s: Snapshot): void { if (this.session) this.session.applySnapshot(s); else this.lastSnapshot = s; }
  private note(change: Partial<GameStart>): void { if (this.data) this.data = { ...this.data, ...change }; }
  setPhase(p: PhaseInfo): void { this.note({ phase: p }); this.session?.setPhase(p); }
  setPlayers(players: PublicPlayer[]): void { this.note({ players }); this.session?.setPlayers(players); }
  setSelf(self: SelfState): void { this.note({ self }); this.session?.setSelf(self); }
  setTrial(trial: TrialState | null): void { this.note({ trial }); this.session?.setTrial(trial); }
  setShootout(state: ShootoutState): void { if (this.data?.shootout) this.note({ shootout: { ...this.data.shootout, state } }); this.session?.setShootout(state); }
  cue(c: WorldCue): void { this.session?.cue(c); }
  setTargeting(t: Targeting | null): void { this.targeting = t; this.session?.setTargeting(t); }
  say(id: string, text: string): void { this.session?.say(id, text); }
  setInputEnabled(on: boolean): void { this.enabled = on; this.controls.setEnabled(on); this.hint(); }
  setOptions(o: { zoom: number; look: number; reducedMotion: boolean; shadows: boolean; quality: 'low' | 'medium' | 'high' }): void {
    this.controls.sensitivity = o.look; this.options.reducedMotion = o.reducedMotion; this.options.quality = o.quality; this.loaded?.town.setQuality(o.quality);
  }
  /** Development only. */
  get town(): LiveTown | null { return this.loaded?.town ?? null; }
  look(yaw: number, pitch: number): void { this.controls.yaw = yaw; this.controls.pitch = pitch; }
  debug(): Record<string, number> { return { ...this.timings, cpu: this.cpu, ...(this.loaded?.town.stats ?? {}), ...(this.session?.debug() ?? {}) }; }

  destroy(): void { if (this.destroyed) return; this.destroyed = true; this.run++; this.drop(); this.controls.destroy(); this.watch.disconnect(); this.abort.abort(); this.canvas.remove(); }
}
