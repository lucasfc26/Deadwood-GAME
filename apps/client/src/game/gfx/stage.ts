import Phaser from 'phaser';
import { Mood } from '../scene/mood';
import { bakeFxAtlas, createNoiseTexture } from './fx-atlas';
import { COMPOSITE_PIPELINE, CompositePipeline, type CompositeState } from './composite';
import { LightBuffers } from './lightmap';
import { AtlasTextures } from './sprite';
import { ViewTransform } from './view';
import { WorldBatch, type Cutout } from './world-batch';
import { WORLD_PIPELINE, WorldPipeline } from './world-pipeline';

export type Quality = 'low' | 'medium' | 'high';
export const QUALITY: Record<Quality, { dpr: number; light: number; mask: number; particles: number; density: number; composite: number }> = {
  low: { dpr: 1, light: 4, mask: 6, particles: 160, density: 0.3, composite: 0 },
  medium: { dpr: 1.5, light: 3, mask: 4, particles: 380, density: 0.65, composite: 1 },
  high: { dpr: 2, light: 2, mask: 3, particles: 640, density: 1, composite: 2 },
};

/**
 * Owns Phaser: one scene, a world camera that goes through the composite and an overlay camera that does not
 * (labels and halos must not be darkened by the night).
 */
export class Stage {
  readonly view = new ViewTransform();
  readonly mood = new Mood();
  readonly cutout: Cutout = { x: 0, y: 0, rx: 0, ry: 0, alpha: 0.14 };
  readonly ground: WorldBatch;
  readonly decals: WorldBatch;
  readonly objects: WorldBatch;
  readonly above: WorldBatch;
  readonly glow: WorldBatch;
  readonly labels: WorldBatch;
  readonly pen: Phaser.GameObjects.Graphics;
  readonly fx: AtlasTextures;
  readonly lights: LightBuffers;
  readonly state: CompositeState;
  quality: Quality = 'high';
  private readonly overlay: Phaser.Cameras.Scene2D.Camera;
  private readonly resize: ResizeObserver;
  private readonly curtain: HTMLDivElement;
  /** Draws lights and masks; set by the running session. */
  paintLights: (() => void) | null = null;
  onFrame: ((dtMs: number) => void) | null = null;
  onResize: (() => void) | null = null;
  private last = 0;
  readonly frameTimes = new Float32Array(240);
  frames = 0;

  static async create(parent: HTMLElement): Promise<Stage> {
    const rect = parent.getBoundingClientRect();
    return new Promise((resolve, reject) => {
      const scene = new Phaser.Scene('town');
      let stage: Stage | null = null;
      const game = new Phaser.Game({
        type: Phaser.WEBGL,
        parent,
        width: Math.max(2, Math.round(rect.width)),
        height: Math.max(2, Math.round(rect.height)),
        backgroundColor: '#120d14',
        banner: false,
        disableContextMenu: true,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: false, touch: false, gamepad: false },
        scale: { mode: Phaser.Scale.NONE },
        render: { antialias: true, powerPreference: 'high-performance', maxTextures: 12, roundPixels: false },
        fps: { smoothStep: false },
        // Phaser forwards itself as the only argument; the names double as registry keys.
        pipeline: { [COMPOSITE_PIPELINE]: CompositePipeline } as unknown as Phaser.Types.Core.PipelineConfig,
        scene: Object.assign(scene, {
          create: () => {
            try {
              stage = new Stage(parent, game, scene);
              resolve(stage);
            } catch (e) {
              reject(e instanceof Error ? e : new Error(String(e)));
            }
          },
          update: () => stage?.tick(),
        }),
      });
    });
  }

  private constructor(private readonly parent: HTMLElement, readonly game: Phaser.Game, scene: Phaser.Scene) {
    const renderer = game.renderer;
    if (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)) throw new Error('WebGL is required');
    renderer.pipelines.add(WORLD_PIPELINE, new WorldPipeline(game));

    this.fx = new AtlasTextures(game, bakeFxAtlas());
    this.fx.uploadPage(0);
    this.lights = new LightBuffers(renderer, this.view);
    this.state = {
      view: this.view, mood: this.mood, lights: this.lights, time: 0, playerX: 0, playerY: 0, floorPx: 0, sight: 17, indoors: 0,
      spot: 0, spotX: 0, spotY: 0, spotR: 1, mapWidth: 1, mapHeight: 1, los: 0, noise: createNoiseTexture(renderer.gl), quality: 2,
    };
    CompositePipeline.state = this.state;

    this.ground = new WorldBatch(scene, this.view, null);
    this.decals = new WorldBatch(scene, this.view, null);
    this.objects = new WorldBatch(scene, this.view, this.cutout);
    this.above = new WorldBatch(scene, this.view, this.cutout);
    this.glow = new WorldBatch(scene, this.view, null, true);
    this.labels = new WorldBatch(scene, this.view, null);
    this.pen = scene.make.graphics({}, false);
    const world = [this.ground, this.decals, this.objects, this.above];
    const overlay = [this.glow, this.pen, this.labels];
    for (const o of [...world, ...overlay]) scene.sys.displayList.add(o);

    const main = scene.cameras.main;
    main.setPostPipeline(COMPOSITE_PIPELINE);
    main.ignore(overlay);
    this.overlay = scene.cameras.add(0, 0, 2, 2, false, 'overlay');
    this.overlay.ignore(world);

    scene.sys.events.on(Phaser.Scenes.Events.PRE_RENDER, () => this.paintLights?.());

    this.curtain = document.createElement('div');
    Object.assign(this.curtain.style, { position: 'absolute', inset: '0', background: '#120d14', transition: 'opacity .7s ease', pointerEvents: 'none' });
    parent.append(this.curtain);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(parent);
    this.fit();
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const o = QUALITY[q];
    this.lights.setQuality(o.light, o.mask);
    this.state.quality = o.composite;
    this.fit();
  }

  private fit(): void {
    const css = this.parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].dpr);
    const width = Math.max(2, Math.round(css.width * dpr));
    const height = Math.max(2, Math.round(css.height * dpr));
    const v = this.view;
    if (v.width === width && v.height === height && v.dpr === dpr) return;
    v.width = width;
    v.height = height;
    v.dpr = dpr;
    this.game.scale.setZoom(1 / dpr);
    this.game.scale.resize(width, height);
    this.overlay.setSize(width, height);
    const canvas = this.game.canvas;
    Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block' });
    this.onResize?.();
  }

  /** Hides the canvas while a town is being replaced. */
  veil(covered: boolean): void {
    this.curtain.style.opacity = covered ? '1' : '0';
  }

  private tick(): void {
    const now = performance.now();
    const dt = this.last === 0 ? 16 : now - this.last;
    this.last = now;
    this.frameTimes[this.frames++ % this.frameTimes.length] = dt;
    this.onFrame?.(dt);
  }

  destroy(): void {
    this.paintLights = null;
    this.onFrame = null;
    this.onResize = null;
    this.resize.disconnect();
    this.curtain.remove();
    this.lights.destroy();
    this.fx.destroy();
    if (CompositePipeline.state === this.state) CompositePipeline.state = null;
    this.game.destroy(true, false);
  }
}
