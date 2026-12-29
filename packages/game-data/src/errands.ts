import type { InteractKind, PlaceKind, TaskKind } from '@deadwood/shared';

/**
 * The missions. They keep the town moving, finish the match when everybody does their share, and leave a trail of who was
 * where: every step is written in the logs of the place, and some of them yield a dated receipt.
 */
export interface ErrandStep {
  place: PlaceKind[];
  /** In order of preference; the first kind that exists in the place is used. */
  interact: InteractKind[];
  /** The little job to do there. */
  task: TaskKind;
  /** Object visibly carried *after* this step. */
  carry?: string;
}
export interface ErrandDef {
  id: string;
  steps: ErrandStep[];
  dollars: number;
  /** Signed for on delivery: an alibi with the hour on it. */
  receipt?: boolean;
}
const at = (place: PlaceKind[], interact: InteractKind[], task: TaskKind, carry?: string): ErrandStep => ({ place, interact, task, ...(carry ? { carry } : {}) });

export const ERRANDS = [
  { id: 'parcel', dollars: 3, receipt: true, steps: [at(['station'], ['mailbox', 'ticket', 'work', 'search'], 'sort', 'parcel'), at(['blacksmith'], ['work', 'forge', 'search'], 'hammer')] },
  { id: 'medicine_run', dollars: 3, receipt: true, steps: [at(['clinic'], ['medicine', 'documents', 'work'], 'sort', 'parcel'), at(['residence', 'hotel'], ['mailbox', 'documents', 'work', 'search'], 'dial')] },
  { id: 'deposit', dollars: 3, receipt: true, steps: [at(['saloon'], ['work', 'drink', 'search'], 'sort', 'sack'), at(['bank'], ['documents', 'work', 'search'], 'dial')] },
  { id: 'love_letter', dollars: 3, steps: [at(['residence', 'hotel'], ['mailbox', 'search', 'documents', 'sit'], 'sort', 'letter'), at(['church'], ['pray', 'sit', 'work'], 'morse')] },
  { id: 'horseshoes', dollars: 3, receipt: true, steps: [at(['blacksmith'], ['forge', 'work', 'search'], 'hammer', 'sack'), at(['station', 'warehouse'], ['work', 'ticket', 'search', 'mailbox'], 'sort')] },
  { id: 'inventory', dollars: 3, receipt: true, steps: [at(['warehouse'], ['work', 'documents', 'search'], 'sort', 'letter'), at(['sheriff_office'], ['archive', 'wanted_board', 'documents'], 'dial')] },
  { id: 'flowers', dollars: 3, steps: [at(['warehouse', 'plaza'], ['work', 'search', 'read_notice'], 'sort', 'flowers'), at(['cemetery'], ['grave', 'work', 'pray'], 'sweep')] },
  { id: 'whiskey', dollars: 3, receipt: true, steps: [at(['warehouse'], ['work', 'search', 'documents'], 'sort', 'parcel'), at(['saloon'], ['drink', 'work', 'search'], 'pump')] },
  { id: 'telegram', dollars: 3, steps: [at(['station'], ['ticket', 'mailbox', 'work'], 'morse', 'letter'), at(['sheriff_office', 'bank'], ['documents', 'archive', 'wanted_board', 'work'], 'dial')] },
  { id: 'piano_tuning', dollars: 3, steps: [at(['blacksmith'], ['work', 'forge'], 'hammer', 'parcel'), at(['saloon'], ['play_piano', 'work', 'drink'], 'morse')] },
  { id: 'laundry', dollars: 3, steps: [at(['hotel'], ['work', 'documents', 'search'], 'sort', 'sack'), at(['residence', 'clinic'], ['search', 'work', 'documents', 'mailbox'], 'sweep')] },
  { id: 'census', dollars: 4, receipt: true, steps: [at(['plaza', 'sheriff_office'], ['read_notice', 'wanted_board'], 'sort', 'letter'), at(['hotel'], ['documents', 'work', 'search'], 'dial'), at(['church'], ['pray', 'sit', 'work', 'documents'], 'morse')] },
  { id: 'well_water', dollars: 3, steps: [at(['plaza', 'street', 'outskirts', 'alley'], ['water', 'read_notice'], 'pump', 'bucket'), at(['hotel', 'residence'], ['work', 'search', 'documents'], 'sweep')] },
  { id: 'telegraph', dollars: 2, steps: [at(['station'], ['ticket', 'work', 'mailbox'], 'morse')] },
  { id: 'clean_cells', dollars: 2, steps: [at(['sheriff_office'], ['search', 'documents', 'archive'], 'sweep')] },
  { id: 'safe_check', dollars: 2, receipt: true, steps: [at(['bank'], ['documents', 'work', 'search'], 'dial')] },
  { id: 'nails', dollars: 2, steps: [at(['blacksmith'], ['work', 'forge', 'search'], 'hammer')] },
  { id: 'church_floor', dollars: 2, steps: [at(['church'], ['pray', 'sit', 'work'], 'sweep')] },
  { id: 'file_papers', dollars: 2, steps: [at(['sheriff_office'], ['archive', 'documents', 'wanted_board'], 'sort')] },
  { id: 'barrels', dollars: 2, steps: [at(['saloon'], ['drink', 'work', 'search'], 'pump')] },
  { id: 'fix_shelf', dollars: 3, steps: [at(['warehouse'], ['work', 'search', 'documents'], 'sort', 'parcel'), at(['clinic'], ['work', 'documents', 'search'], 'hammer')] },
  { id: 'tombstones', dollars: 2, steps: [at(['cemetery'], ['grave', 'work', 'pray'], 'sweep')] },
  { id: 'ration', dollars: 4, steps: [at(['warehouse'], ['work', 'search', 'documents'], 'sort', 'sack'), at(['clinic'], ['documents', 'work', 'search'], 'sort'), at(['residence'], ['mailbox', 'search', 'sit'], 'sort')] },
  { id: 'doctor_files', dollars: 2, steps: [at(['clinic'], ['documents', 'medicine', 'work'], 'sort')] },
  { id: 'trough', dollars: 2, steps: [at(['street', 'plaza', 'outskirts', 'alley'], ['water', 'read_notice'], 'pump')] },
  { id: 'posters', dollars: 3, steps: [at(['sheriff_office'], ['wanted_board', 'archive', 'documents'], 'sort', 'letter'), at(['plaza'], ['read_notice', 'water'], 'hammer')] },
] as const satisfies readonly ErrandDef[];
export type ErrandId = (typeof ERRANDS)[number]['id'];
export const ERRAND_DEFS: readonly ErrandDef[] = ERRANDS;
