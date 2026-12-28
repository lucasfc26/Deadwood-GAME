import type { ObjectiveState } from '@deadwood/protocol';
import { ERRAND_DEFS, type ContentKey, type ErrandDef } from '@deadwood/game-data';
import type { InteractKind, Interactable, PlaceKind } from '@deadwood/shared';
import { audit, buildingName, credit, living, msg, notify, pay, placeNameAt } from './core.js';
import { giveEvidence, makeEvidence } from './evidence.js';
import type { Errand, Match, Player } from './state.js';

/** Public chores: a reason to be somewhere, some pay, and a dated paper trail. */

function placesOf(m: Match, kinds: readonly PlaceKind[]): { id: string; name: string; items: Interactable[] }[] {
  const out: { id: string; name: string; items: Interactable[] }[] = [];
  for (const b of m.map.buildings) {
    if (kinds.includes(b.kind)) out.push({ id: b.id, name: b.name, items: m.map.interactables.filter((i) => i.buildingId === b.id) });
  }
  for (const a of m.map.areas) {
    if (a.buildingId || !kinds.includes(a.kind)) continue;
    const items = m.map.interactables.filter((i) => !i.buildingId && i.x >= a.x && i.x < a.x + a.w && i.y >= a.y && i.y < a.y + a.h);
    if (items.length > 0) out.push({ id: a.id, name: a.name, items });
  }
  return out;
}
const NOT_WORK = new Set<InteractKind>(['door', 'window', 'stairs', 'hide', 'vault']);

function planStep(m: Match, step: ErrandDef['steps'][number]): Errand['steps'][number] | null {
  const places = m.rng.errands.shuffle(placesOf(m, step.place));
  for (const kind of step.interact) {
    for (const place of places) {
      const items = place.items.filter((i) => i.kind === kind);
      if (items.length > 0) return { item: m.rng.errands.pick(items), placeName: place.name };
    }
  }
  // Generated towns vary; any useful thing in the right place beats having no errand.
  for (const place of places) {
    const items = place.items.filter((i) => !NOT_WORK.has(i.kind));
    if (items.length > 0) return { item: m.rng.errands.pick(items), placeName: place.name };
  }
  return null;
}
function planErrand(m: Match, def: ErrandDef): Errand | null {
  const steps = def.steps.map((s) => planStep(m, s));
  if (steps.some((s) => s === null)) return null;
  return {
    def, title: msg(`errand.${def.id}` as ContentKey), steps: steps as Errand['steps'], progress: 0, done: false, dollars: def.dollars, eventId: null,
  };
}

export function assignErrands(m: Match): void {
  let deck = m.rng.errands.shuffle(ERRAND_DEFS);
  for (const p of living(m)) {
    p.errand = null;
    for (let tries = 0; tries < ERRAND_DEFS.length && !p.errand; tries++) {
      if (deck.length === 0) deck = m.rng.errands.shuffle(ERRAND_DEFS);
      p.errand = planErrand(m, deck.pop() as ErrandDef);
    }
    p.selfDirty = true;
  }
}

/** The race of the 'wanted' event: read the poster, then follow it. */
export function assignManhunt(m: Match, eventId: string, dollars: number): boolean {
  const def: ErrandDef = {
    id: 'manhunt', dollars,
    steps: [{ place: ['sheriff_office'], interact: ['wanted_board', 'archive', 'documents'] },
      { place: [m.rng.events.pick(['cemetery', 'station', 'warehouse', 'hotel', 'church'] as const)], interact: ['search', 'work', 'grave', 'documents'] }],
  };
  const plan = planErrand(m, def);
  if (!plan) return false;
  for (const p of living(m)) {
    p.extraErrand = { ...plan, eventId };
    p.selfDirty = true;
  }
  return true;
}
export function clearManhunt(m: Match): void {
  for (const p of m.players) {
    if (!p.extraErrand) continue;
    p.extraErrand = null;
    p.selfDirty = true;
  }
}

/** Called for every completed interaction. Returns true when it moved some errand forward. */
export function progressErrands(m: Match, p: Player, item: Interactable, onManhunt: () => void): boolean {
  let used = false;
  for (const errand of [p.errand, p.extraErrand]) {
    const step = errand?.steps[errand.progress];
    if (!errand || errand.done || !step || step.item.id !== item.id) continue;
    used = true;
    errand.progress++;
    p.selfDirty = true;
    const carry = errand.def.steps[errand.progress - 1]?.carry;
    if (carry && errand.progress < errand.steps.length) p.carrying = { item: carry, until: m.now + 60000 };
    if (errand.progress < errand.steps.length) {
      notify(m, p, 'info', msg('notify.errand_step', { step: stepText(errand) }), { icon: 'parcel' });
      continue;
    }
    errand.done = true;
    p.carrying = null;
    pay(p, errand.dollars);
    credit(p, 'errand');
    audit(m, 'errand', p.id, null, { errand: errand.def.id });
    notify(m, p, 'good', msg('notify.errand_done', { errand: errand.title, dollars: errand.dollars }), { icon: 'coins' });
    // The receipt is what makes a chore an alibi.
    giveEvidence(m, p, makeEvidence(m, 'receipt', p.pos, { subject: p, params: { errand: errand.title }, placeName: step.placeName }));
    if (errand.eventId) onManhunt();
  }
  return used;
}

const stepText = (e: Errand): ReturnType<typeof msg> => {
  const step = e.steps[Math.min(e.progress, e.steps.length - 1)] as Errand['steps'][number];
  return msg('errand.at', { verb: msg(`interact.${step.item.kind}`), place: step.placeName });
};
const whereNext = (e: Errand): Pick<ObjectiveState, 'at'> => {
  const item = e.done ? undefined : e.steps[e.progress]?.item;
  return item ? { at: { itemId: item.id, x: item.x, y: item.y, level: item.level, buildingId: item.buildingId } } : {};
};
export function errandObjectives(p: Player): ObjectiveState[] {
  return [p.errand, p.extraErrand].filter((e): e is Errand => e !== null).map((e) => ({
    id: `errand_${e.def.id}`, kind: 'errand' as const, text: msg('errand.step', { title: e.title, step: stepText(e) }),
    progress: e.progress, goal: e.steps.length, done: e.done, ...whereNext(e),
  }));
}
export const placeOf = (m: Match, item: Interactable): string =>
  item.buildingId ? buildingName(m, item.buildingId) : placeNameAt(m, { x: item.x, y: item.y, level: item.level });
