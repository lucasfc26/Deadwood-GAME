/**
 * Seams between the client subsystems. Each folder implements the interface named after it and imports nothing
 * from its siblings except through this file.
 *
 *   art/    procedural 3D models baked to isometric sprites with Three.js  -> ArtBaker      (art/index.ts: createArtBaker)
 *   game/   Phaser world: camera, prediction, interpolation, lighting      -> GameView      (game/index.ts: createGameView)
 *   audio/  procedural music and effects with WebAudio                     -> AudioDirector (audio/index.ts: createAudioDirector)
 *   net/    REST + Socket.IO                                               -> net/index.ts
 *   state/  Zustand stores                                                 -> state/index.ts
 *   ui/     React screens and HUD
 */
import type {
  AbilityCmd, AimInput, GameStart, InteractCmd, MoveInput, PhaseInfo, PublicPlayer, SelfState, ShootoutState, Snapshot, TrialState, WorldCue,
} from '@deadwood/protocol';
import type { AnimId, Appearance, Facing, Level, TownMap } from '@deadwood/shared';

// ---------------------------------------------------------------- art

export interface BakedFrame {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Pixel inside the frame that corresponds to the object's world anchor point at floor height. */
  ax: number;
  ay: number;
}
export interface BakedAtlas {
  /** Independent canvases (safe to upload as textures), each at most 4096x4096. */
  pages: HTMLCanvasElement[];
  frames: Record<string, BakedFrame>;
  /** Baked pixels per screen pixel at zoom 1. Draw at 1/scale. */
  scale: number;
}
export interface CharacterSheet extends BakedAtlas {
  anims: Record<AnimId, { frames: number; fps: number; loop: boolean }>;
  /** Approximate height in px at zoom 1, for name tags. */
  heightPx: number;
  /** `mirrored`: draw with flipX (the anchor is then w - ax). */
  frame(anim: AnimId, facing: Facing, index: number): { key: string; mirrored: boolean };
}

/**
 * - ground: flat, below everything (terrain chunks, floors, rugs). Drawn in array order.
 * - object: y-sorted with the actors by `depth` (interior walls, props, and exteriors cut in vertical strips).
 * - overhead: always above actors on its level (chandeliers, beams, signs).
 */
export type PieceLayer = 'ground' | 'object' | 'overhead';
/**
 * When a piece is shown:
 * - always: outdoors scenery.
 * - shell: the building seen from outside (facade, roof, all storeys). Hidden while the viewer is inside it.
 * - interior: rooms of `level`; shown only while the viewer is inside that building on that level. Walls nearest the
 *   camera (south and east) are cut low so the room stays readable.
 */
export type PieceVisibility = 'always' | 'shell' | 'interior';
export interface ArtPiece {
  frame: string;
  /** World anchor; the renderer places the frame's (ax, ay) on worldToScreen(x, y, z). */
  x: number;
  y: number;
  z: number;
  level: Level;
  layer: PieceLayer;
  visibility: PieceVisibility;
  buildingId: string | null;
  /** Sort value comparable with an actor's x + y. */
  depth: number;
  /** Set on door leaves: two pieces exist per door, one per state. */
  door?: { id: string; open: boolean };
  /** Night-only additive glow (lit windows, lamps). */
  glow?: boolean;
  /** Sways or spins; the renderer applies a cheap transform. */
  motion?: 'sway' | 'none';
  /** Animated sprites (windmill, forge, fountain): extra frames cycled at `fps`. */
  cycle?: { frames: string[]; fps: number };
}
export interface TownArt extends BakedAtlas {
  pieces: ArtPiece[];
  /** Top-down painted map for the minimap and the M screen. px = world * mapScale. */
  minimap: HTMLCanvasElement;
  mapScale: number;
}
export interface ArtBaker {
  bakeCharacter(appearance: Appearance): Promise<CharacterSheet>;
  /** Bust for the UI, transparent background. */
  bakePortrait(appearance: Appearance, size: number, opts?: { anim?: AnimId; full?: boolean }): Promise<HTMLCanvasElement>;
  bakeTown(map: TownMap, onProgress?: (fraction: number) => void): Promise<TownArt>;
  /**
   * Live turntable for menus and the customisation screen (rendered in 3D, not from sprites).
   * `scene: 'menu'` stages a cinematic street at sunset behind the characters.
   */
  mountStage(canvas: HTMLCanvasElement, opts: { scene: 'menu' | 'closeup' }): ArtStage;
  /** The whole town as geometry, drawn on every frame: for the views from the street. */
  mountTown(canvas: HTMLCanvasElement, map: TownMap, onProgress?: (fraction: number) => void): Promise<LiveTown>;
  dispose(): void;
}

/** Shapes a `LiveSprites` batch can draw. */
export type LiveShape = 'dot' | 'puff' | 'flame' | 'spark' | 'ring' | 'sole' | 'flake' | 'dash';
/** Camera-facing pictures, all in one draw call; the list is refilled on every frame. Heights (`z`) are in world units. */
export interface LiveSprites {
  /** `flat`: lying on the floor, turned by `spin` radians. */
  add(shape: LiveShape, x: number, y: number, z: number, size: number, color: number, alpha: number, o?: { glow?: boolean; flat?: boolean; spin?: number }): void;
  line(a: readonly [number, number, number], b: readonly [number, number, number], width: number, color: number, alpha: number, glow?: boolean): void;
}
/** Somebody standing in a live town. */
/** Where a wrist wants to be, in the world; `weight` 0 leaves it to the clip. */
export interface Reach { x: number; y: number; z: number; weight: number; fist: number }
/** The body as its owner sees it: without a head, turned with the look, with hands that hold what they should. */
export interface OwnBody {
  yaw: number;
  /** How far the body stands behind the eyes. */
  back: number;
  /** 0 looking ahead, 1 looking at one's boots. */
  down: number;
  /** Turn of the legs against the chest, radians. */
  legs: number;
  backwards: boolean;
  left: Reach;
  right: Reach;
  gun: { x: number; y: number; z: number; yaw: number; pitch: number; scale: number } | null;
}
export interface LiveBody {
  x: number;
  y: number;
  z: number;
  /** Radians; 0 looks towards +y, a quarter turn towards +x. */
  yaw: number;
  alpha: number;
  look: 'clear' | 'dark' | 'ghost';
  indoors: boolean;
  /** The one whose eyes the camera is in. */
  hidden: boolean;
  /** Top of the head, in world units. */
  readonly height: number;
  /** Height of the eyes. */
  readonly eyes: number;
  own: OwnBody | null;
  /** Hands that hold something out there instead of following the clip. */
  arms: { left: Reach; right: Reach } | null;
  /** Turn of the legs against the chest, radians: walking one way while aiming another. */
  legs: number;
  /** Which way the next fall goes, in tiles per second. */
  push: { x: number; y: number } | null;
  /** `rate`: speed of the clip. `atEnd` skips to its last frame. */
  play(anim: AnimId, rate: number, atEnd?: boolean): void;
}
export type LiveItem = 'bucket' | 'sack' | 'letter' | 'crate' | 'bottle' | 'bundle' | 'flowers' | 'revolver' | 'trap' | 'trapShut';
export interface LiveFrame {
  /** World x, height, world y. */
  eye: readonly [number, number, number];
  /** Radians, as in `LiveBody`; `pitch` is positive upwards. */
  yaw: number;
  pitch: number;
  /** Vertical field of view, radians. */
  fov: number;
  time: number;
  dtMs: number;
  /** Where the player stands: darkness is measured from here. */
  x: number;
  y: number;
  level: Level;
  buildingId: string | null;
  sight: number;
  ambient: readonly [number, number, number];
  haze: readonly [number, number, number];
  hazeAmount: number;
  /** 0 = lamps off, 1 = full night. */
  night: number;
  sun: number;
  /** Lightning, 0..1. */
  flash: number;
  /** Snow lying on the ground, 0..1. */
  snow: number;
  /** Light the player carries. */
  lantern: boolean;
  dark: ReadonlySet<string>;
  /** Street lamps put out by somebody. */
  lampLit: (x: number, y: number) => boolean;
  /** More light than the lamps give: x, height, y, radius, colour. */
  lights: readonly { x: number; z: number; y: number; r: number; color: number; power: number; indoors: boolean }[];
  /** Things to outline in yellow. */
  mark: { x: number; y: number; level: Level; refId: string | null } | null;
}
export interface LiveStats {
  calls: number;
  triangles: number;
  /** Models with something in view, and those skipped because they were behind, too far or behind closed doors. */
  drawn: number;
  skipped: number;
  /** Render pixels per CSS pixel right now. */
  resolution: number;
  fps: number;
}
export interface LiveTown {
  readonly minimap: HTMLCanvasElement;
  readonly mapScale: number;
  readonly sprites: LiveSprites;
  readonly stats: LiveStats;
  resize(width: number, height: number, dpr: number): void;
  setQuality(q: 'low' | 'medium' | 'high'): void;
  setDoor(id: string, open: boolean): void;
  addBody(a: Appearance): LiveBody;
  removeBody(b: LiveBody): void;
  /** Something held or lying around, for this frame only. */
  item(kind: LiveItem, x: number, y: number, z: number, yaw: number, scale?: number): void;
  render(f: LiveFrame): void;
  /** Point of the canvas in CSS pixels; false when it is behind the camera. */
  project(x: number, y: number, z: number, out: { x: number; y: number }): boolean;
  /** Development: turns the optimisations off to compare. */
  tune(o: { cull?: boolean; lod?: boolean }): void;
  dispose(): void;
}
export interface ArtStage {
  setCharacters(list: { appearance: Appearance; anim: AnimId }[]): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- audio

export type MusicMood = 'menu' | 'lobby' | 'day' | 'night' | 'dawn' | 'trial' | 'win_town' | 'win_gang' | 'win_neutral' | 'silence';
export type SfxId =
  | WorldCue['kind']
  | 'step_sand' | 'step_wood' | 'step_stone' | 'step_grass' | 'ui_hover' | 'ui_click' | 'ui_open' | 'ui_close' | 'ui_error'
  | 'evidence' | 'paper' | 'notify' | 'private_info' | 'vote' | 'gavel' | 'heartbeat' | 'death' | 'phase_day' | 'phase_night' | 'role_reveal' | 'window' | 'alarm' | 'task_done' | 'hit_marker';
export interface AudioDirector {
  /** Must be called from a user gesture. Idempotent. */
  unlock(): void;
  setVolumes(v: { master: number; music: number; sfx: number; ambience: number }): void;
  setMood(mood: MusicMood): void;
  /** Wind, crickets, saloon murmur... */
  setAmbience(a: { night: boolean; indoors: boolean; weather: PhaseInfo['weather']; storm: boolean; nearSaloon: number }): void;
  setListener(x: number, y: number, level: Level): void;
  /** Without `at` the sound is not spatial (UI). */
  play(id: SfxId, opts?: { at?: { x: number; y: number; level: Level }; gain?: number; muffled?: boolean }): void;
  dispose(): void;
}

// ---------------------------------------------------------------- game view

/** What the pointer or the E key would act on right now. */
export interface HoverTarget {
  kind: 'interactable' | 'player' | 'body';
  id: string;
  /** i18n key of the verb, e.g. 'interact.door'. */
  labelKey: string;
  inRange: boolean;
}
/** The yellow arrow that leads to the current errand. CSS pixels relative to the game canvas. */
export interface GuideMark {
  x: number;
  y: number;
  /** Direction on screen in radians (0 = right, clockwise) when the target is out of view; null = it hangs above the target. */
  turn: number | null;
  /** Distance left to walk, in tiles. */
  distance: number;
  /** What it points at right now: the thing itself, or the way there. */
  via: 'item' | 'door' | 'exit' | 'stairs';
  /** Interactable at the end of the way. */
  goal: string;
}
export interface GameViewHooks {
  sendMove(input: MoveInput): void;
  /** Shootouts only. */
  sendAim(input: AimInput): void;
  reload(): void;
  interact(cmd: Omit<InteractCmd, 'nonce'>): void;
  /** Calls the town to the body. */
  report(bodyId: string): void;
  useAbility(cmd: Omit<AbilityCmd, 'nonce'>): void;
  onHover(target: HoverTarget | null): void;
  /** Where the prompt of the current target hangs. Called on every frame, so it must not go through React. */
  onHoverMove(x: number, y: number): void;
  /** Called on every frame while there is an errand to point at, then once with null. */
  onGuide(mark: GuideMark | null): void;
  /** The local player changed place; drives "Você está em: ..." and ambience. */
  onPlaceChanged(area: { id: string; kind: string; name: string } | null): void;
  /** Dots the viewer may legitimately see. Called at ~10 Hz. */
  onMinimap(data: { you: { x: number; y: number; facing: Facing }; others: { id: string; x: number; y: number; silhouette: boolean }[] }): void;
  onLoadProgress(fraction: number): void;
  onReady(art: TownArt, map: TownMap): void;
}
export interface GameView {
  /** Generates the town from the seed, bakes the art and starts rendering. Safe to call again on reconnection. */
  start(data: GameStart): Promise<void>;
  applySnapshot(s: Snapshot): void;
  setPhase(p: PhaseInfo): void;
  setPlayers(players: PublicPlayer[]): void;
  setSelf(self: SelfState): void;
  setTrial(t: TrialState | null): void;
  setShootout(s: ShootoutState): void;
  cue(c: WorldCue): void;
  /** While targeting, eligible things are highlighted and a click resolves the ability. null = cancel. */
  setTargeting(t: { abilityId: string; target: 'player' | 'body' | 'place'; range: number | null } | null): void;
  /** Speech bubble above a visible player. */
  say(playerId: string, text: string): void;
  /** False while a text field has focus or a modal is open. */
  setInputEnabled(enabled: boolean): void;
  setOptions(o: { zoom: number; look: number; reducedMotion: boolean; shadows: boolean; quality: 'low' | 'medium' | 'high' }): void;
  destroy(): void;
}
export type CreateArtBaker = () => ArtBaker;
export type CreateAudioDirector = () => AudioDirector;
export type CreateGameView = (parent: HTMLElement, deps: { art: ArtBaker; audio: AudioDirector; hooks: GameViewHooks; t: (key: string) => string }) => GameView;
