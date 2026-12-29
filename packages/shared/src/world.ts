import type { PlaceKind } from './ids.js';

export interface Vec2 {
  x: number;
  y: number;
}
/** 0 = ground floor / outdoors, 1 = upper floor. */
export type Level = 0 | 1;
export interface WorldPos extends Vec2 {
  level: Level;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const TERRAINS = ['sand', 'dirt', 'road', 'grass', 'rock', 'boardwalk', 'gravel', 'rail', 'mud'] as const;
export type Terrain = (typeof TERRAINS)[number];
export const FLOORS = ['none', 'planks', 'planks_dark', 'stone', 'tile', 'carpet', 'dirt_floor'] as const;
export type FloorKind = (typeof FLOORS)[number];

/**
 * Walls, doors and windows live on tile *edges*.
 * side 'N' is the edge between (x, y-1) and (x, y): the segment (x,y)-(x+1,y).
 * side 'W' is the edge between (x-1, y) and (x, y): the segment (x,y)-(x,y+1).
 */
export type EdgeSide = 'N' | 'W';
export interface Edge {
  x: number;
  y: number;
  level: Level;
  side: EdgeSide;
}
export interface Wall extends Edge {
  buildingId: string;
  /** Exterior walls belong to the building shell; interior ones separate rooms. */
  exterior: boolean;
}
export interface Door extends Edge {
  id: string;
  buildingId: string;
  /** main: front door; back: rear/side entrance; inner: between rooms; cell: jail; vault: bank safe. */
  kind: 'main' | 'back' | 'inner' | 'cell' | 'vault';
  /** saloon batwing doors never block sight. */
  style: 'wood' | 'batwing' | 'bars' | 'metal' | 'double';
}
export interface WindowDef extends Edge {
  id: string;
  buildingId: string;
}

export interface Room extends Rect {
  id: string;
  /** e.g. 'bar', 'guest_room', 'bathroom', 'storage', 'cells', 'archive', 'interrogation', 'vault', 'pharmacy' */
  kind: string;
  level: Level;
}

export interface Building {
  id: string;
  kind: PlaceKind;
  /** Proper name generated for this match, e.g. "Saloon Mula Manca". */
  name: string;
  /** Ground-floor footprint in tiles. */
  rect: Rect;
  /** 1 or 2. */
  storeys: 1 | 2;
  /** Direction the facade looks to. Prefer S and E: those face the camera. */
  front: 'N' | 'S' | 'E' | 'W';
  rooms: Room[];
  /** Index into the art palette variants of this kind. */
  variant: number;
}

export const PROP_KINDS = [
  // outdoors
  'cactus', 'cactus_small', 'bush', 'dead_tree', 'tree', 'rock', 'rock_big', 'wagon', 'cart', 'barrel', 'crate',
  'crate_stack', 'hay', 'trough', 'hitching_post', 'fence', 'fence_post', 'lamp_post', 'well', 'water_tower', 'windmill',
  'bench', 'signpost', 'notice_board', 'gallows', 'fountain', 'statue', 'tombstone', 'tombstone_cross', 'open_grave',
  'coffin', 'locomotive', 'train_car', 'rail_buffer', 'luggage', 'horse', 'skull', 'tumbleweed', 'flowers', 'market_stall',
  // indoors
  'bar_counter', 'bar_shelf', 'table_round', 'table_poker', 'table_square', 'chair', 'stool', 'piano', 'stage', 'bed',
  'wardrobe', 'nightstand', 'toilet', 'bathtub', 'desk', 'filing_cabinet', 'wanted_board', 'cell_bunk', 'gun_rack',
  'bank_counter', 'vault_safe', 'gold_pile', 'bookshelf', 'reception_desk', 'key_rack', 'rug', 'gurney', 'medicine_cabinet',
  'operating_table', 'pew', 'altar', 'candelabra', 'organ', 'confessional', 'shelf_goods', 'sack', 'anvil', 'forge',
  'bellows', 'tool_rack', 'stove', 'kitchen_table', 'fireplace', 'ticket_booth', 'clock', 'lantern', 'chandelier',
  'plant_pot', 'painting', 'stairs',
] as const;
export type PropKind = (typeof PROP_KINDS)[number];

export interface Prop {
  id: string;
  kind: PropKind;
  /** Centre of the prop on the floor. */
  x: number;
  y: number;
  level: Level;
  /** Quarter turns, clockwise seen from above. 0 = its front looks towards +y (screen down-left). */
  rot: 0 | 1 | 2 | 3;
  /** Free variation index (colour, shape); art must accept any non-negative integer. */
  variant: number;
  /** Half-extents of the collision box, after rotation. null = walkable (rugs, chandeliers, paintings). */
  solid: { hx: number; hy: number } | null;
  /** True when the prop is tall enough to block sight. */
  opaque: boolean;
  buildingId: string | null;
}

/** What a generated town offers. */
export const TOWN_INTERACT_KINDS = [
  'door', 'window', 'stairs', 'search', 'sit', 'read_notice', 'drink', 'play_piano', 'gamble', 'pray', 'ring_bell',
  'archive', 'wanted_board', 'vault', 'documents', 'medicine', 'forge', 'grave', 'mailbox', 'ticket', 'hide', 'work', 'water',
] as const;
/** Never part of a map: a crisis or a trap puts these there while it lasts. */
export const INTERACT_KINDS = [...TOWN_INTERACT_KINDS, 'douse', 'valve', 'wire', 'relight', 'untrap'] as const;
export type InteractKind = (typeof INTERACT_KINDS)[number];

export interface Interactable {
  id: string;
  kind: InteractKind;
  x: number;
  y: number;
  level: Level;
  /** Max distance, in tiles, from which it can be used. */
  radius: number;
  buildingId: string | null;
  /** Prop, door or window it is attached to. */
  refId: string | null;
  /** Milliseconds the player stays busy. 0 = instant. */
  durationMs: number;
}

export interface LightSource {
  id: string;
  x: number;
  y: number;
  level: Level;
  /** Height of the flame in world units. */
  z: number;
  radius: number;
  color: number;
  /** 0..1 flicker amount. */
  flicker: number;
  buildingId: string | null;
}

/** Stairs link two positions on different levels; using either end moves the player to the other. */
export interface Stairs {
  id: string;
  buildingId: string;
  bottom: Vec2;
  top: Vec2;
}

/** A named region used for alibis, sounds and the minimap. Checked in order: the first match wins. */
export interface Area extends Rect {
  id: string;
  kind: PlaceKind;
  name: string;
  /** null = every level. */
  level: Level | null;
  buildingId: string | null;
}

/** Procedurally generated flavour of this match's town. */
export interface TownLore {
  townName: string;
  founded: number;
  /** i18n key + params of a one-paragraph story. */
  story: { key: string; params: Record<string, string | number> };
  mayor: string;
  newspaper: string;
}

/** Fully derived from `seed`; server and client both generate it and never transmit it. */
export interface TownMap {
  seed: string;
  width: number;
  height: number;
  /** Row-major (y * width + x) indices into TERRAINS. */
  terrain: Uint8Array;
  /** Row-major indices into FLOORS, one array per level. 0 = 'none' = outdoors / no floor. */
  floors: [Uint8Array, Uint8Array];
  buildings: Building[];
  walls: Wall[];
  doors: Door[];
  windows: WindowDef[];
  props: Prop[];
  interactables: Interactable[];
  lights: LightSource[];
  stairs: Stairs[];
  areas: Area[];
  /** At least 12, outdoors around the plaza. */
  spawns: Vec2[];
  /** Open ground in the middle of the plaza: the reference point for everything that must be reachable. */
  plaza: Vec2;
  /** Where the trial gathers, in the sheriff's hall: 12 seats in a ring, the accused's spot and the places behind bars. */
  trial: { center: Vec2; seats: Vec2[]; stand: Vec2; cells: Vec2[] };
  lore: TownLore;
}
