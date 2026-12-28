/**
 * One template per establishment. A template is a small room grammar: it draws a size, orders and stretches its rooms,
 * connects them and lets FURNISH dress them. stamp.ts then mirrors half of the results, so two towns rarely share a
 * floor plan while every saloon still reads as a saloon.
 */
import { Rng, type FloorKind, type Level, type PlaceKind } from '@deadwood/shared';
import { Blueprint, FIRE, range, splitWidths, type LocalRoom, type Rot } from './blueprint.js';
import { FURNISH } from './furniture.js';
import { WALL_HALF } from './collision.js';

export type BuildingKind = Exclude<PlaceKind, 'cemetery' | 'plaza' | 'alley' | 'street' | 'outskirts'>;

const FLOOR_OF: Record<string, FloorKind> = {
  bathroom: 'tile', kitchen: 'tile', cells: 'stone', vault: 'stone', interrogation: 'stone', treatment: 'tile', pharmacy: 'tile', ward: 'tile',
  storage: 'planks_dark', smith_storage: 'dirt_floor', luggage_room: 'planks_dark', back_hall: 'planks_dark', private_room: 'carpet',
  guest_room: 'carpet', gambling_den: 'carpet', bell_tower: 'stone', sacristy: 'stone', customer_area: 'tile', archive: 'planks_dark',
};
const floorOf = (kind: string): FloorKind => FLOOR_OF[kind] ?? 'planks';

/** A row of rooms side by side. */
function strip(bp: Blueprint, level: Level, y: number, h: number, x: number, w: number, spec: readonly (readonly [kind: string, min: number, max?: number])[], shuffle = true): LocalRoom[] {
  const order = shuffle ? bp.rng.shuffle(spec) : spec;
  const widths = splitWidths(bp.rng, w, order.map((s) => s[1]), order.map((s) => s[2] ?? Infinity));
  let at = x;
  return order.map(([kind], i) => {
    const room = bp.room(kind, floorOf(kind), level, at, y, widths[i] as number, h);
    at += widths[i] as number;
    return room;
  });
}

const byKind = (rooms: readonly LocalRoom[], kind: string): LocalRoom => {
  const room = rooms.find((r) => r.kind === kind);
  if (!room) throw new Error(`missing room ${kind}`);
  return room;
};
function mustLink(ok: boolean, what: string): void {
  if (!ok) throw new Error(`cannot connect ${what}`);
}

/** Default window rhythm: generous facade, sober sides, none where secrets are kept. */
function windows(bp: Blueprint): void {
  bp.addWindows((room, wall) => {
    if (['vault', 'cells', 'archive', 'bell_tower', 'documents'].includes(room.kind)) return 0;
    if (['storage', 'smith_storage', 'back_hall', 'luggage_room', 'interrogation'].includes(room.kind)) return wall === 'F' ? 3 : 0;
    if (room.kind === 'bathroom') return wall === 'B' ? 4 : 0;
    // The bottle shelves cover that wall.
    if (room.kind === 'bar' && wall === 'R') return 0;
    if (room.kind === 'balcony') return wall === 'F' ? 1.6 : 2;
    return wall === 'F' ? 2.4 : 3.2;
  });
}

function furnishAll(bp: Blueprint): void {
  for (const room of bp.rooms) FURNISH[room.kind]?.(bp, room);
  bp.illuminate();
}

/** Every stair position along row y whose three step tiles leave each strip room at least one tile for its door. */
function chooseStairs(bp: Blueprint, y: number, strips: readonly (readonly LocalRoom[])[], xMax: number): void {
  const options = range(0, xMax - 3).flatMap((x) => ([1, -1] as const).map((up) => ({ x, up }))).filter(({ x, up }) => {
    const bottom = up === 1 ? x - 1 : x + 3;
    const top = up === 1 ? x + 3 : x - 1;
    if (Math.min(bottom, top) < 0 || Math.max(bottom, top) >= xMax) return false;
    return strips.every((rooms) => rooms.every((r) => range(r.x, r.x + r.w - 1).some((t) => t < x || t >= x + 3)));
  });
  const pick = bp.rng.pick(options);
  bp.addStairs(pick.x, y, pick.up);
}

function saloon(rng: Rng): Blueprint {
  const w = rng.int(12, 14);
  const d = rng.int(10, 11);
  const back = d === 11 ? rng.int(3, 4) : 3;
  const bp = new Blueprint(w, d, 2, rng);
  const service = strip(bp, 0, 0, back, 0, w, w >= 13 ? [['storage', 3], ['back_hall', 2, 3], ['bathroom', 2, 3], ['kitchen', 3]] : [['storage', 4], ['back_hall', 2, 4], ['bathroom', 2, 3]]);
  const bar = bp.room('bar', 'planks', 0, 0, back, w, d - back);
  const north = strip(bp, 1, 0, back, 0, w, w >= 13 && rng.chance(0.5) ? [['private_room', 3], ['private_room', 3], ['private_room', 3], ['private_room', 3]] : [['private_room', 3], ['private_room', 3], ['private_room', 3]]);
  const hall = bp.room('corridor', 'carpet', 1, 0, back, w, 2);
  const south = strip(bp, 1, back + 2, d - back - 2, 0, w, [['private_room', 3], [rng.pick(['gambling_den', 'office']), 4], ['private_room', 3]]);
  // The bar runs along the right-hand wall, so stairs stay clear of its last three columns.
  chooseStairs(bp, back, [service, north], w - 3);
  for (const r of service) mustLink(bp.link(bar, r, 'inner', 'wood'), r.kind);
  for (const r of [...north, ...south]) mustLink(bp.link(hall, r), r.kind);
  bp.exit(byKind(service, 'back_hall'), 'B', 'back', 'wood');
  bp.exit(bar, 'F', 'main', 'batwing', (w - 3) / 2 + rng.int(-1, 1));
  windows(bp);

  const top = back + 1;
  const last = d - 1 - rng.int(2, 3);
  for (let y = top; y <= last; y++) {
    bp.block(0, w - 2, y);
    // Pushed towards the customers so that the bartender's lane behind it is comfortable.
    bp.exact('bar_counter', 0, w - 1.6, y + 0.5, 1, { mute: (y - top) % 2 === 1 });
    bp.exact('bar_shelf', 0, w - WALL_HALF - 0.16, y + 0.5, 1);
    bp.keep(0, w - 1, y);
    bp.dress(0, w - 1, y, 1);
    if ((y - top) % 2 === 0 || rng.chance(0.3)) bp.place('stool', bar, w - 3, y, 3);
  }
  bp.against(rng.chance(0.75) ? 'piano' : 'stage', bar, { rots: [0, 2, 3] });
  for (let i = 0; i < 2; i++) bp.tableSet('table_poker', bar, rng.int(3, 4));
  for (let i = 0; i < 2; i++) bp.tableSet('table_round', bar, rng.int(2, 3));
  for (const k of ['painting', 'plant_pot', 'painting', 'barrel', 'clock'] as const) bp.against(k, bar);
  furnishAll(bp);
  return bp;
}

function hotel(rng: Rng): Blueprint {
  const w = rng.int(12, 14);
  const d = rng.int(10, 11);
  const back = d === 11 ? rng.int(3, 4) : 3;
  const bp = new Blueprint(w, d, 2, rng);
  const north = strip(bp, 0, 0, back, 0, w, [['guest_room', 3], ['back_hall', 2, 2], ['kitchen', 3, 4], ['guest_room', 3]]);
  const lower = bp.room('corridor', 'carpet', 0, 0, back, w, 2);
  const front = strip(bp, 0, back + 2, d - back - 2, 0, w, [['reception', 5], ['dining', 5]]);
  const upNorth = strip(bp, 1, 0, back, 0, w, w >= 13 && rng.chance(0.6) ? [['guest_room', 3], ['guest_room', 3], ['guest_room', 3], ['guest_room', 3]] : [['guest_room', 3], ['guest_room', 3], ['guest_room', 3]]);
  const upper = bp.room('corridor', 'carpet', 1, 0, back, w, 2);
  const upSouth = strip(bp, 1, back + 2, d - back - 2, 0, w, [['balcony', 4, 6], ['guest_room', 3], ['guest_room', 3]]);
  chooseStairs(bp, back, [north, upNorth], w);
  const reception = byKind(front, 'reception');
  const dining = byKind(front, 'dining');
  bp.open(lower, reception, 2);
  mustLink(bp.link(lower, dining, 'inner', 'double'), 'dining');
  if (rng.chance(0.5)) bp.link(reception, dining, 'inner', 'double');
  for (const r of north) mustLink(bp.link(lower, r), r.kind);
  for (const r of [...upNorth, ...upSouth]) mustLink(bp.link(upper, r), r.kind);
  bp.exit(reception, 'F', 'main', 'double', reception.x + reception.w / 2);
  bp.exit(byKind(north, 'back_hall'), 'B', 'back', 'wood');
  // Second way out at one end of the corridor; the stairwell may already sit on one of them.
  try {
    bp.exit(lower, rng.pick(['L', 'R']), 'back', 'wood', back + 1);
  } catch {
    bp.exit(dining, 'F', 'back', 'wood');
  }
  windows(bp);
  furnishAll(bp);
  return bp;
}

function sheriffOffice(rng: Rng): Blueprint {
  // The hall doubles as the court, so it must hold the whole town.
  const w = rng.int(11, 12);
  const d = 10;
  const bp = new Blueprint(w, d, 1, rng);
  if (rng.chance(0.55)) {
    // Cells along the back wall, in full view of the desk.
    const iw = 3;
    const cellsWide = Math.min(w - iw - 1, rng.int(4, 6));
    const cells = strip(bp, 0, 0, 3, 0, cellsWide, cellsWide >= 6 ? [['cells', 2], ['cells', 2], ['cells', 2]] : [['cells', 2], ['cells', 2]]);
    const archive = bp.room('archive', 'planks_dark', 0, cellsWide, 0, w - cellsWide, 3);
    const main = bp.room('sheriff_room', 'planks', 0, 0, 3, w - iw, d - 3);
    const interrogation = bp.room('interrogation', 'stone', 0, w - iw, 3, iw, d - 3);
    for (const c of cells) mustLink(bp.link(main, c, 'cell', 'bars'), 'cell');
    mustLink(bp.link(main, archive), 'archive');
    mustLink(bp.link(main, interrogation), 'interrogation');
    bp.exit(archive, 'B', 'back', 'wood');
    bp.exit(main, 'F', 'main', 'wood', (w - iw) / 2);
  } else {
    // A jail wing along one side, offices at the back.
    const top = 5;
    const north = strip(bp, 0, 0, 3, 3, w - 3, [['archive', 3], ['interrogation', 3]]);
    const cells = [bp.room('cells', 'stone', 0, 0, 0, 3, top), bp.room('cells', 'stone', 0, 0, top, 3, d - top)];
    const main = bp.room('sheriff_room', 'planks', 0, 3, 3, w - 3, d - 3);
    for (const c of cells) mustLink(bp.link(main, c, 'cell', 'bars'), 'cell');
    for (const r of north) mustLink(bp.link(main, r), r.kind);
    bp.exit(byKind(north, 'archive'), 'B', 'back', 'wood');
    bp.exit(main, 'F', 'main', 'wood', 3 + (w - 3) / 2);
  }
  windows(bp);
  furnishAll(bp);
  return bp;
}

function bank(rng: Rng): Blueprint {
  const w = rng.int(10, 11);
  const d = rng.int(9, 10);
  const bp = new Blueprint(w, d, 1, rng);
  const north = strip(bp, 0, 0, 3, 0, w, [['vault', 3, 4], ['documents', 3], ['office', 3]]);
  const staff = bp.room('teller_area', 'planks', 0, 0, 3, w, 3);
  const lobby = bp.room('customer_area', 'tile', 0, 0, 6, w, d - 6);
  bp.open(staff, lobby);
  mustLink(bp.link(staff, byKind(north, 'vault'), 'vault', 'metal'), 'vault');
  mustLink(bp.link(staff, byKind(north, 'documents')), 'documents');
  mustLink(bp.link(staff, byKind(north, 'office')), 'office');
  bp.exit(lobby, 'F', 'main', 'double', w / 2 + rng.int(-1, 1));
  bp.exit(staff, rng.pick(['L', 'R']), 'back', 'wood', 3);
  windows(bp);
  // The counter closes the room from wall to wall except for the staff gate.
  const gate = rng.pick([0, w - 1]);
  for (let x = 0; x < w; x++) {
    if (x === gate) continue;
    bp.block(0, x, 5);
    bp.exact('bank_counter', 0, x + 0.5, 5.5, 0, (x + gate) % 2 === 1 ? { verb: 'documents', ms: 2500 } : { mute: true });
  }
  bp.keep(0, gate, 5);
  furnishAll(bp);
  return bp;
}

function clinic(rng: Rng): Blueprint {
  const w = rng.int(9, 11);
  const d = rng.int(8, 9);
  const back = rng.int(3, 4);
  const bp = new Blueprint(w, d, 1, rng);
  const north = strip(bp, 0, 0, back, 0, w, [['treatment', 5], ['pharmacy', 3, 4]]);
  const south = strip(bp, 0, back, d - back, 0, w, [['clinic_reception', 4], ['ward', 4]]);
  const reception = byKind(south, 'clinic_reception');
  const ward = byKind(south, 'ward');
  mustLink(bp.link(reception, ward), 'ward');
  for (const r of north) mustLink(bp.link(reception, r) || bp.link(ward, r), r.kind);
  bp.link(ward, byKind(north, 'treatment'));
  bp.exit(byKind(north, 'treatment'), 'B', 'back', 'wood');
  bp.exit(reception, 'F', 'main', 'wood');
  windows(bp);
  furnishAll(bp);
  return bp;
}

function church(rng: Rng): Blueprint {
  const w = rng.int(8, 9);
  const d = rng.int(12, 13);
  const bp = new Blueprint(w, d, 1, rng);
  const [a, b] = strip(bp, 0, 0, 3, 0, w, [['sacristy', 4], ['bell_tower', 3, 4]]) as [LocalRoom, LocalRoom];
  const nave = bp.room('nave', 'stone', 0, 0, 3, w, d - 3);
  mustLink(bp.link(nave, a), a.kind);
  mustLink(bp.link(nave, b), b.kind);
  bp.exit(nave, 'F', 'main', 'double', (w - 1) / 2);
  bp.exit(nave, rng.pick(['L', 'R']), 'back', 'wood', 5);
  if (rng.chance(0.5)) bp.exit(byKind([a, b], 'sacristy'), 'B', 'back', 'wood');
  windows(bp);
  const tower = byKind([a, b], 'bell_tower');
  bp.interacts.push({ kind: 'ring_bell', x: tower.x + tower.w / 2, y: 1.5, level: 0, radius: 1.5, ms: 3000, prop: null });
  bp.against('candelabra', tower, { corner: true });

  const mid = Math.floor((w - 2) / 2);
  bp.exact('rug', 0, mid + 1, 7, 0);
  bp.place('altar', nave, mid, 4, 0);
  for (const [x, y] of [[mid - 1, 4], [mid + 2, 4]] as const) {
    if (bp.place('candelabra', nave, x, y, 0)) bp.light(0, x + 0.5, y + 0.5, 1.4, 3.5, FIRE, 0.4);
  }
  // Pews on both sides of the central aisle, with free side aisles.
  for (let y = 6; y <= d - 2; y += 2) {
    bp.place('pew', nave, 1, y, 2);
    bp.place('pew', nave, w - 3, y, 2);
  }
  bp.against('organ', nave, { rots: [1, 3] });
  bp.against('confessional', nave, { rots: [1, 3] });
  for (const k of ['painting', 'flowers', 'painting'] as const) bp.against(k, nave);
  furnishAll(bp);
  return bp;
}

function warehouse(rng: Rng): Blueprint {
  const w = rng.int(10, 12);
  const d = rng.int(8, 9);
  const bp = new Blueprint(w, d, 1, rng);
  const ow = rng.int(3, 4);
  const office = bp.room('loading_office', 'planks', 0, 0, 0, ow, 3);
  const rear = bp.room('storage', 'planks_dark', 0, ow, 0, w - ow, 3);
  const main = bp.room('warehouse_floor', 'planks', 0, 0, 3, w, d - 3);
  // Either one big L-shaped hall or a separate rear store.
  if (rng.chance(0.5)) bp.open(main, rear);
  else mustLink(bp.link(main, rear, 'inner', 'double'), 'rear');
  mustLink(bp.link(main, office), 'office');
  bp.exit(main, 'F', 'main', 'double', w / 2 + rng.int(-2, 2));
  bp.exit(rear, rng.pick(['B', 'R']), 'back', 'wood');
  windows(bp);
  // Aisles of goods, perpendicular to the facade.
  for (let x = rng.int(1, 2); x < w - 1; x += rng.int(3, 4)) {
    const goods = rng.pick([['shelf_goods'], ['crate', 'crate_stack'], ['barrel', 'sack'], ['shelf_goods', 'crate_stack']] as const);
    const rot = rng.pick([1, 3] as Rot[]);
    for (let y = 4; y < d - 1; y++) if (rng.chance(0.85)) bp.place(rng.pick(goods), main, x, y, rot);
  }
  for (const k of ['cart', 'hay', 'tool_rack', 'crate_stack', 'barrel'] as const) bp.against(k, main);
  furnishAll(bp);
  return bp;
}

function blacksmith(rng: Rng): Blueprint {
  const w = rng.int(8, 9);
  const d = rng.int(7, 8);
  const bp = new Blueprint(w, d, 1, rng);
  const side = rng.chance(0.5);
  const shop = side ? bp.room('forge', 'dirt_floor', 0, 0, 0, w - 3, d) : bp.room('forge', 'dirt_floor', 0, 0, 3, w, d - 3);
  const rooms = side
    ? [bp.room('smith_storage', 'dirt_floor', 0, w - 3, 0, 3, 3), bp.room('bedroom', 'planks', 0, w - 3, 3, 3, d - 3)]
    : strip(bp, 0, 0, 3, 0, w, [['smith_storage', 3], ['bedroom', 3]]);
  for (const r of rooms) mustLink(bp.link(shop, r), r.kind);
  bp.exit(shop, 'F', 'main', 'double', shop.w / 2);
  if (side) bp.exit(shop, 'B', 'back', 'wood');
  else bp.exit(byKind(rooms, 'smith_storage'), 'B', 'back', 'wood');
  windows(bp);
  const fire = bp.against('forge', shop, { rots: [0, 3] });
  if (fire) {
    bp.light(0, fire.x, fire.y, 0.8, 5, FIRE, 0.6);
    // Bellows feed the forge, so they go beside it.
    const next = fire.rot === 0 ? { x: Math.floor(fire.x) + 1, y: Math.floor(fire.y) } : { x: Math.floor(fire.x), y: Math.floor(fire.y) + 1 };
    if (!bp.place('bellows', shop, next.x, next.y, fire.rot)) bp.against('bellows', shop);
  }
  bp.floating('anvil', shop, 1);
  if (rng.chance(0.6)) bp.floating('anvil', shop, 1);
  for (const k of ['tool_rack', 'tool_rack', 'barrel', 'crate', 'sack', 'hay'] as const) bp.against(k, shop);
  furnishAll(bp);
  return bp;
}

function station(rng: Rng): Blueprint {
  const w = rng.int(11, 13);
  const d = 6;
  const bp = new Blueprint(w, d, 1, rng);
  const rooms = strip(bp, 0, 0, d, 0, w, rng.chance(0.5) ? [['ticket_office', 3, 3], ['waiting_room', 5], ['luggage_room', 3, 4]] : [['luggage_room', 3, 4], ['waiting_room', 5], ['ticket_office', 3, 3]], false);
  const hall = byKind(rooms, 'waiting_room');
  const tickets = byKind(rooms, 'ticket_office');
  const luggage = byKind(rooms, 'luggage_room');
  mustLink(bp.link(hall, tickets), 'tickets');
  mustLink(bp.link(hall, luggage), 'luggage');
  bp.exit(hall, 'F', 'main', 'double', hall.x + (hall.w - 1) / 2);
  bp.exit(hall, 'B', 'back', 'double', hall.x + (hall.w - 1) / 2);
  bp.exit(luggage, 'B', 'back', 'wood');
  windows(bp);
  if (!bp.against('ticket_booth', hall, { rots: [tickets.x < hall.x ? 3 : 1] })) bp.against('ticket_booth', hall);
  furnishAll(bp);
  return bp;
}

function residence(rng: Rng): Blueprint {
  const w = rng.int(6, 8);
  const d = rng.int(6, 7);
  const bp = new Blueprint(w, d, 1, rng);
  const style = rng.int(0, 2);
  if (style === 0) {
    // Bedroom and kitchen behind the living room.
    const north = strip(bp, 0, 0, 3, 0, w, [['bedroom', 3], ['kitchen', 3]]);
    const living = bp.room('living', 'planks', 0, 0, 3, w, d - 3);
    for (const r of north) mustLink(bp.link(living, r), r.kind);
    bp.exit(living, 'F', 'main', 'wood');
    bp.exit(byKind(north, 'kitchen'), 'B', 'back', 'wood');
  } else if (style === 1) {
    // Side by side, with the bathroom behind the bedroom.
    const bw = 3;
    const living = bp.room('living', 'planks', 0, 0, 0, w - bw, d);
    const bath = bp.room('bathroom', 'tile', 0, w - bw, 0, bw, 2);
    const bed = bp.room('bedroom', 'carpet', 0, w - bw, 2, bw, d - 2);
    mustLink(bp.link(living, bath), 'bath');
    mustLink(bp.link(living, bed), 'bed');
    bp.exit(living, 'F', 'main', 'wood');
    bp.exit(living, 'B', 'back', 'wood');
  } else {
    // One wide room across the back; bedroom at the front.
    const living = bp.room('living', 'planks', 0, 0, 0, w, 3);
    const front = strip(bp, 0, 3, d - 3, 0, w, [['entry', 3], ['bedroom', 3]]);
    const entry = byKind(front, 'entry');
    bp.open(living, entry);
    mustLink(bp.link(living, byKind(front, 'bedroom')), 'bed');
    bp.exit(entry, 'F', 'main', 'wood');
    bp.exit(living, 'B', 'back', 'wood');
    FURNISH.kitchen?.(bp, entry);
  }
  windows(bp);
  furnishAll(bp);
  return bp;
}

const TEMPLATES: Record<BuildingKind, (rng: Rng) => Blueprint> = {
  saloon, hotel, bank, clinic, church, warehouse, blacksmith, station, residence, sheriff_office: sheriffOffice,
};

/** Interactions a building cannot go without, whatever the furniture lottery decided. */
const ESSENTIAL: Partial<Record<BuildingKind, readonly string[]>> = {
  saloon: ['drink', 'gamble', 'stairs', 'sit'], hotel: ['documents', 'hide', 'stairs', 'search'], bank: ['vault', 'documents'],
  sheriff_office: ['archive', 'wanted_board', 'documents'], clinic: ['medicine', 'documents'], church: ['pray', 'ring_bell', 'hide'],
  warehouse: ['search'], blacksmith: ['forge', 'work'], station: ['ticket', 'sit'], residence: ['search'],
};
const ESSENTIAL_PROPS: Partial<Record<BuildingKind, readonly string[]>> = {
  saloon: ['bar_counter', 'table_round', 'chair', 'toilet'], hotel: ['reception_desk', 'bed'], bank: ['vault_safe', 'bank_counter', 'desk'],
  sheriff_office: ['desk', 'cell_bunk', 'wanted_board', 'table_square'], clinic: ['gurney', 'medicine_cabinet', 'operating_table', 'reception_desk'],
  church: ['altar', 'pew'], blacksmith: ['forge', 'anvil'], residence: ['bed'],
};

/** Draws floor plans until one has everything the establishment promises (nearly always the first). */
export function designBuilding(kind: BuildingKind, rng: Rng): Blueprint {
  let failure = '';
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const bp = TEMPLATES[kind](rng.fork(`try${attempt}`));
      const verbs = new Set<string>(bp.interacts.map((i) => i.kind));
      if (bp.stairs) verbs.add('stairs');
      const props = new Set<string>(bp.props.map((p) => p.kind));
      const missing = [...(ESSENTIAL[kind] ?? []).filter((v) => !verbs.has(v)), ...(ESSENTIAL_PROPS[kind] ?? []).filter((p) => !props.has(p))];
      if (missing.length === 0) return bp;
      failure = `missing ${missing.join(', ')}`;
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`no valid ${kind} for seed ${rng.seed}: ${failure}`);
}
