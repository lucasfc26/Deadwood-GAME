import type { InteractKind, PlaceKind } from '@deadwood/shared';

/**
 * Public chores. They give a reason to cross town, a few dollars and, above all, a trail of who was where: every step
 * is written in the logs of the place, and the last one yields a dated receipt that can be shown at the trial.
 */
export interface ErrandStep {
  place: PlaceKind[];
  /** In order of preference; the first kind that exists in the place is used. */
  interact: InteractKind[];
  /** Object visibly carried *after* this step. */
  carry?: string;
}
export interface ErrandDef {
  id: string;
  steps: ErrandStep[];
  dollars: number;
}
export const ERRANDS = [
  { id: 'parcel', dollars: 6, steps: [{ place: ['station'], interact: ['mailbox', 'ticket', 'work', 'search'], carry: 'parcel' }, { place: ['blacksmith'], interact: ['work', 'forge', 'search'] }] },
  { id: 'medicine_run', dollars: 6, steps: [{ place: ['clinic'], interact: ['medicine', 'documents', 'work'], carry: 'parcel' }, { place: ['residence', 'hotel'], interact: ['mailbox', 'documents', 'work', 'search'] }] },
  { id: 'deposit', dollars: 7, steps: [{ place: ['saloon'], interact: ['work', 'drink', 'search'], carry: 'sack' }, { place: ['bank'], interact: ['documents', 'work', 'search'] }] },
  { id: 'love_letter', dollars: 5, steps: [{ place: ['residence', 'hotel'], interact: ['mailbox', 'search', 'documents', 'sit'], carry: 'letter' }, { place: ['church'], interact: ['pray', 'sit', 'work'] }] },
  { id: 'horseshoes', dollars: 6, steps: [{ place: ['blacksmith'], interact: ['forge', 'work', 'search'], carry: 'sack' }, { place: ['station', 'warehouse'], interact: ['work', 'ticket', 'search', 'mailbox'] }] },
  { id: 'inventory', dollars: 5, steps: [{ place: ['warehouse'], interact: ['work', 'documents', 'search'], carry: 'letter' }, { place: ['sheriff_office'], interact: ['archive', 'wanted_board', 'documents'] }] },
  { id: 'flowers', dollars: 5, steps: [{ place: ['warehouse', 'plaza'], interact: ['work', 'search', 'read_notice'], carry: 'flowers' }, { place: ['cemetery'], interact: ['grave', 'work', 'pray'] }] },
  { id: 'whiskey', dollars: 6, steps: [{ place: ['warehouse'], interact: ['work', 'search', 'documents'], carry: 'parcel' }, { place: ['saloon'], interact: ['drink', 'work', 'search'] }] },
  { id: 'telegram', dollars: 5, steps: [{ place: ['station'], interact: ['ticket', 'mailbox', 'work'], carry: 'letter' }, { place: ['sheriff_office', 'bank'], interact: ['documents', 'archive', 'wanted_board', 'work'] }] },
  { id: 'piano_tuning', dollars: 5, steps: [{ place: ['blacksmith'], interact: ['work', 'forge'], carry: 'parcel' }, { place: ['saloon'], interact: ['play_piano', 'work', 'drink'] }] },
  { id: 'laundry', dollars: 5, steps: [{ place: ['hotel'], interact: ['work', 'documents', 'search'], carry: 'sack' }, { place: ['residence', 'clinic'], interact: ['search', 'work', 'documents', 'mailbox'] }] },
  { id: 'census', dollars: 7, steps: [{ place: ['plaza', 'sheriff_office'], interact: ['read_notice', 'wanted_board'], carry: 'letter' }, { place: ['hotel'], interact: ['documents', 'work', 'search'] }, { place: ['church'], interact: ['pray', 'sit', 'work', 'documents'] }] },
] as const satisfies readonly ErrandDef[];
export type ErrandId = (typeof ERRANDS)[number]['id'];
export const ERRAND_DEFS: readonly ErrandDef[] = ERRANDS;
