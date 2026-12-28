/** Room dressing by purpose. Each entry asks for more than may fit; Blueprint refuses what would clog the room. */
import type { PropKind } from '@deadwood/shared';
import { Blueprint, FIRE, type LocalRoom, type PlaceOptions, type Rot } from './blueprint.js';

const area = (r: LocalRoom) => r.w * r.h;

function several(bp: Blueprint, room: LocalRoom, kinds: readonly PropKind[], count: number, opts: PlaceOptions = {}): void {
  for (let i = 0; i < count; i++) bp.against(bp.rng.pick(kinds), room, opts);
}
function fireplace(bp: Blueprint, room: LocalRoom): void {
  const p = bp.against('fireplace', room, { rots: [0, 3, 1] });
  if (p) bp.light(room.level, p.x, p.y, 0.5, 4, FIRE, 0.5);
}
function deskWithChair(bp: Blueprint, room: LocalRoom, opts: PlaceOptions = {}): void {
  // Half of the desks face the visitor, with the owner's chair behind; the rest are pushed against a wall.
  if (area(room) >= 12 && bp.rng.chance(0.6)) {
    for (const rot of [0, 3, 1] as Rot[]) {
      const x = rot === 0 ? room.x + bp.rng.int(0, room.w - 2) : rot === 3 ? room.x + 1 : room.x + room.w - 2;
      const y = rot === 0 ? room.y + 1 : room.y + bp.rng.int(0, room.h - 2);
      if (!bp.place('desk', room, x, y, rot, opts)) continue;
      if (rot === 0) bp.place('chair', room, x + bp.rng.int(0, 1), y - 1, 0);
      else bp.place('chair', room, rot === 3 ? x - 1 : x + 1, y + bp.rng.int(0, 1), rot);
      return;
    }
  }
  const desk = bp.against('desk', room, opts);
  if (!desk) return;
  // The desk looks into the room, so its chair stands in front of it and looks back.
  const back = ((desk.rot + 2) % 4) as Rot;
  const dx = desk.rot === 1 ? -1 : desk.rot === 3 ? 1 : 0;
  const dy = desk.rot === 0 ? 1 : desk.rot === 2 ? -1 : 0;
  const tx = dx !== 0 ? Math.floor(desk.x) + dx : Math.floor(desk.x - 0.5);
  const ty = dy !== 0 ? Math.floor(desk.y) + dy : Math.floor(desk.y - 0.5);
  bp.place('chair', room, tx, ty, back);
}

export function bedroom(bp: Blueprint, room: LocalRoom): void {
  const { rng } = bp;
  bp.against('bed', room, { corner: true });
  if (area(room) >= 16 && rng.chance(0.4)) bp.against('bed', room, { corner: true });
  bp.against('nightstand', room);
  bp.against('wardrobe', room);
  if (area(room) >= 12) several(bp, room, ['chair', 'plant_pot', 'luggage'], 1);
  bp.against('painting', room);
  if (rng.chance(0.5)) bp.floating('rug', room, 0);
}

export const FURNISH: Record<string, (bp: Blueprint, room: LocalRoom) => void> = {
  private_room: bedroom,
  guest_room: bedroom,
  bedroom,

  bathroom(bp, room) {
    bp.against('toilet', room, { corner: true });
    if (area(room) >= 6) bp.against('bathtub', room);
  },
  storage(bp, room) {
    several(bp, room, ['shelf_goods', 'barrel', 'crate', 'sack', 'crate_stack'], Math.floor(area(room) / 2.6));
  },
  back_hall(bp, room) {
    several(bp, room, ['barrel', 'crate', 'plant_pot'], 1);
  },
  kitchen(bp, room) {
    const stove = bp.against('stove', room);
    if (stove) bp.light(room.level, stove.x, stove.y, 0.8, 2.5, FIRE, 0.3);
    if (area(room) >= 9) bp.against('kitchen_table', room);
    several(bp, room, ['shelf_goods', 'sack', 'barrel'], 2);
  },
  corridor(bp, room) {
    several(bp, room, ['painting', 'plant_pot', 'painting', 'clock'], 3);
  },
  gambling_den(bp, room) {
    bp.tableSet('table_poker', room, 3);
    several(bp, room, ['painting', 'plant_pot', 'wardrobe'], 2);
  },

  // --- sheriff
  office(bp, room) {
    deskWithChair(bp, room);
    several(bp, room, ['filing_cabinet', 'bookshelf'], area(room) >= 12 ? 2 : 1, { verb: 'documents' });
    several(bp, room, ['plant_pot', 'painting', 'clock'], 2);
  },
  sheriff_room(bp, room) {
    // The middle stays clear: the whole town stands here during the trial.
    for (let y = room.y + 1; y < room.y + room.h - 1; y++) for (let x = room.x + 1; x < room.x + room.w - 1; x++) bp.keep(room.level, x, y);
    bp.against('wanted_board', room, { rots: [0, 3, 1] });
    bp.against('desk', room);
    bp.against('gun_rack', room);
    bp.against('bench', room);
    several(bp, room, ['stove', 'plant_pot', 'painting', 'clock'], 2, { mute: true });
  },
  cells(bp, room) {
    bp.against('cell_bunk', room, { corner: true });
  },
  archive(bp, room) {
    for (let i = 0; i < Math.max(2, Math.floor(area(room) / 4)); i++) bp.against('filing_cabinet', room, { verb: 'archive', ms: 4000 });
    bp.against('bookshelf', room);
    if (area(room) >= 12) bp.against('desk', room);
  },
  interrogation(bp, room) {
    bp.tableSet('table_square', room, 2);
    several(bp, room, ['filing_cabinet', 'plant_pot'], 1);
  },

  // --- bank
  vault(bp, room) {
    bp.against('vault_safe', room, { rots: [0] });
    bp.against('vault_safe', room);
    several(bp, room, ['gold_pile', 'gold_pile', 'crate'], 3, { mute: true });
  },
  documents(bp, room) {
    for (let i = 0; i < 2; i++) bp.against('filing_cabinet', room, { verb: 'documents' });
    bp.against('bookshelf', room, { verb: 'documents' });
    bp.against('desk', room);
  },
  teller_area(bp, room) {
    bp.against('filing_cabinet', room, { verb: 'documents' });
  },
  customer_area(bp, room) {
    several(bp, room, ['bench', 'plant_pot', 'bench', 'clock', 'painting'], 4);
    bp.floating('rug', room, 1);
  },

  // --- hotel
  reception(bp, room) {
    // Reception desk facing the entrance, with room behind it for the clerk.
    const y = room.y + 1;
    const x = room.x + bp.rng.int(1, Math.max(1, room.w - 3));
    if (!bp.place('reception_desk', room, x, y, 0, { verb: 'documents' })) bp.against('reception_desk', room, { verb: 'documents' });
    bp.against('key_rack', room, { rots: [0] });
    several(bp, room, ['bench', 'plant_pot', 'luggage', 'clock', 'painting'], 4);
    if (area(room) >= 20) bp.floating('rug', room, 1);
  },
  dining(bp, room) {
    fireplace(bp, room);
    for (let i = 0; i < 2; i++) bp.tableSet('table_round', room, bp.rng.int(2, 4));
    several(bp, room, ['plant_pot', 'painting', 'shelf_goods'], 2);
  },
  balcony(bp, room) {
    bp.against('bench', room, { rots: [2, 0] });
    bp.against('bench', room);
    several(bp, room, ['plant_pot', 'plant_pot', 'flowers'], 3);
  },

  // --- clinic
  clinic_reception(bp, room) {
    bp.against('reception_desk', room, { verb: 'documents' });
    bp.against('filing_cabinet', room, { verb: 'documents' });
    several(bp, room, ['bench', 'plant_pot', 'clock', 'painting'], 3);
  },
  treatment(bp, room) {
    if (!bp.floating('operating_table', room, 1)) bp.against('operating_table', room);
    bp.against('medicine_cabinet', room);
    bp.against('gurney', room);
    bp.against('candelabra', room);
  },
  ward(bp, room) {
    for (let i = 0; i < Math.max(2, Math.floor(area(room) / 7)); i++) bp.against('gurney', room);
    bp.against('nightstand', room);
    bp.against('wardrobe', room);
  },
  pharmacy(bp, room) {
    for (let i = 0; i < 2; i++) bp.against('medicine_cabinet', room);
    bp.against('shelf_goods', room, { verb: 'medicine', ms: 3000 });
    bp.against('table_square', room, { verb: 'work' });
  },

  // --- church
  sacristy(bp, room) {
    bp.against('wardrobe', room);
    bp.against('bookshelf', room);
    bp.against('table_square', room, { verb: 'pray' });
    bp.against('candelabra', room);
  },

  // --- trades
  smith_storage(bp, room) {
    several(bp, room, ['crate', 'barrel', 'tool_rack', 'sack', 'crate_stack'], Math.floor(area(room) / 2.6));
  },
  loading_office(bp, room) {
    bp.against('desk', room, { corner: true });
    bp.against('filing_cabinet', room);
  },

  // --- station
  waiting_room(bp, room) {
    several(bp, room, ['bench'], 3);
    bp.against('clock', room);
    several(bp, room, ['plant_pot', 'painting', 'luggage'], 3);
  },
  ticket_office(bp, room) {
    bp.against('desk', room, { corner: true });
    bp.against('filing_cabinet', room);
  },
  luggage_room(bp, room) {
    several(bp, room, ['luggage', 'crate', 'luggage', 'shelf_goods', 'barrel'], Math.floor(area(room) / 2.6));
  },

  // --- homes
  living(bp, room) {
    fireplace(bp, room);
    bp.tableSet(bp.rng.pick(['table_round', 'table_square']), room, bp.rng.int(2, 3));
    several(bp, room, ['bookshelf', 'plant_pot', 'painting', 'chair', 'gun_rack', 'clock', 'shelf_goods'], Math.max(2, Math.floor(area(room) / 6)));
    if (bp.rng.chance(0.6)) bp.floating('rug', room, 0);
  },
};
