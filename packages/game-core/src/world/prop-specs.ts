import type { InteractKind, PropKind } from '@deadwood/shared';

/**
 * Physical size of every prop at rotation 0 (front towards +y). Single source for collision, tile reservation and sight.
 * `solid: null` = walk-through. Solids always fit inside their tiles, so "the tiles around it are free" implies
 * "a player fits around it".
 */
export interface PropSpec {
  /** Whole tiles reserved, across (x) and deep (y). */
  tw: number;
  td: number;
  solid: { hx: number; hy: number } | null;
  opaque: boolean;
}

const s = (hx: number, hy: number, tw = 1, td = 1): PropSpec => ({ tw, td, solid: { hx, hy }, opaque: false });
/** Taller than a hat: blocks sight. */
const tall = (hx: number, hy: number, tw = 1, td = 1): PropSpec => ({ tw, td, solid: { hx, hy }, opaque: true });
const flat = (tw = 1, td = 1): PropSpec => ({ tw, td, solid: null, opaque: false });

export const PROP_SPECS: Record<PropKind, PropSpec> = {
  cactus: s(0.28, 0.28), cactus_small: s(0.2, 0.2), bush: s(0.36, 0.36), dead_tree: s(0.27, 0.27), tree: s(0.3, 0.3),
  rock: s(0.44, 0.44), rock_big: tall(0.96, 0.96, 2, 2), wagon: tall(0.8, 1.4, 2, 3), cart: s(0.45, 0.85, 1, 2),
  barrel: s(0.3, 0.3), crate: s(0.38, 0.38), crate_stack: tall(0.42, 0.42), hay: s(0.45, 0.4), trough: s(0.8, 0.3, 2, 1),
  hitching_post: s(0.85, 0.1, 2, 1), fence: s(0.5, 0.08), fence_post: s(0.1, 0.1), lamp_post: s(0.12, 0.12),
  well: s(0.72, 0.72, 2, 2), water_tower: s(0.9, 0.9, 2, 2), windmill: s(0.8, 0.8, 2, 2), bench: s(0.75, 0.24, 2, 1),
  signpost: s(0.1, 0.1), notice_board: s(0.8, 0.12, 2, 1), gallows: s(1.35, 0.9, 3, 2), fountain: s(1.35, 1.35, 3, 3),
  statue: tall(0.7, 0.7, 2, 2), tombstone: s(0.3, 0.14), tombstone_cross: s(0.25, 0.12), open_grave: s(0.4, 0.85, 1, 2),
  coffin: s(0.35, 0.85, 1, 2), locomotive: tall(0.9, 2.9, 3, 6), train_car: tall(0.9, 2.4, 3, 5), rail_buffer: s(0.8, 0.3, 3, 1),
  luggage: s(0.34, 0.28), horse: s(0.3, 0.8, 1, 2), skull: flat(), tumbleweed: flat(), flowers: flat(), market_stall: s(0.95, 0.45, 2, 1),

  bar_counter: s(0.5, 0.3), bar_shelf: s(0.5, 0.14), table_round: s(0.42, 0.42), table_poker: s(0.45, 0.45),
  table_square: s(0.42, 0.42), chair: s(0.2, 0.2), stool: s(0.16, 0.16), piano: s(0.72, 0.34, 2, 1), stage: s(1.4, 0.9, 3, 2),
  bed: s(0.44, 0.92, 1, 2), wardrobe: tall(0.45, 0.28), nightstand: s(0.24, 0.22), toilet: s(0.24, 0.3), bathtub: s(0.38, 0.8, 1, 2),
  desk: s(0.8, 0.34, 2, 1), filing_cabinet: s(0.32, 0.28), wanted_board: flat(2, 1), cell_bunk: s(0.36, 0.88, 1, 2),
  gun_rack: s(0.46, 0.15), bank_counter: s(0.5, 0.3), vault_safe: tall(0.44, 0.4), gold_pile: s(0.32, 0.32),
  bookshelf: tall(0.48, 0.2), reception_desk: s(0.95, 0.32, 2, 1), key_rack: flat(), rug: flat(2, 2), gurney: s(0.34, 0.88, 1, 2),
  medicine_cabinet: tall(0.42, 0.2), operating_table: s(0.4, 0.88, 1, 2), pew: s(0.95, 0.22, 2, 1), altar: s(0.8, 0.35, 2, 1),
  candelabra: s(0.14, 0.14), organ: tall(0.85, 0.38, 2, 1), confessional: tall(0.85, 0.4, 2, 1), shelf_goods: tall(0.48, 0.25),
  sack: s(0.3, 0.28), anvil: s(0.3, 0.2), forge: s(0.85, 0.42, 2, 1), bellows: s(0.28, 0.38), tool_rack: s(0.48, 0.12),
  stove: s(0.38, 0.34), kitchen_table: s(0.8, 0.4, 2, 1), fireplace: s(0.7, 0.25, 2, 1), ticket_booth: s(0.85, 0.36, 2, 1),
  clock: s(0.22, 0.18), lantern: flat(), chandelier: flat(), plant_pot: s(0.22, 0.22), painting: flat(),
  stairs: tall(0.48, 1.45, 1, 3),
};

/** What using a prop does by default, and for how long it keeps the player busy. Templates may override the verb. */
export const PROP_VERBS: Partial<Record<PropKind, { kind: InteractKind; ms: number }>> = {
  chair: { kind: 'sit', ms: 0 }, stool: { kind: 'sit', ms: 0 }, bench: { kind: 'sit', ms: 0 }, pew: { kind: 'pray', ms: 4000 },
  altar: { kind: 'pray', ms: 4000 }, piano: { kind: 'play_piano', ms: 5000 }, organ: { kind: 'play_piano', ms: 5000 },
  bar_counter: { kind: 'drink', ms: 2500 }, well: { kind: 'water', ms: 900 }, trough: { kind: 'water', ms: 900 }, water_tower: { kind: 'water', ms: 900 }, table_poker: { kind: 'gamble', ms: 5000 },
  filing_cabinet: { kind: 'search', ms: 3000 }, bookshelf: { kind: 'search', ms: 3000 }, nightstand: { kind: 'search', ms: 2500 },
  shelf_goods: { kind: 'search', ms: 3000 }, crate: { kind: 'search', ms: 3000 }, luggage: { kind: 'search', ms: 2500 },
  sack: { kind: 'search', ms: 2500 }, wardrobe: { kind: 'hide', ms: 800 }, confessional: { kind: 'hide', ms: 800 },
  hay: { kind: 'hide', ms: 800 }, wanted_board: { kind: 'wanted_board', ms: 1500 }, vault_safe: { kind: 'vault', ms: 6000 },
  medicine_cabinet: { kind: 'medicine', ms: 3000 }, forge: { kind: 'forge', ms: 5000 }, anvil: { kind: 'work', ms: 4000 },
  stove: { kind: 'work', ms: 4000 }, tool_rack: { kind: 'work', ms: 3000 }, desk: { kind: 'documents', ms: 3000 },
  ticket_booth: { kind: 'ticket', ms: 2000 }, notice_board: { kind: 'read_notice', ms: 1500 }, tombstone: { kind: 'grave', ms: 3000 },
  tombstone_cross: { kind: 'grave', ms: 3000 }, open_grave: { kind: 'hide', ms: 1200 }, kitchen_table: { kind: 'work', ms: 3000 },
  operating_table: { kind: 'work', ms: 4000 },
};
