import type { ObjectiveState } from '@deadwood/protocol';
import { ERRAND_DEFS, type ContentKey, type ErrandDef } from '@deadwood/game-data';
import type { InteractKind, Interactable, PlaceKind, TaskKind } from '@deadwood/shared';
import { audit, buildingName, credit, living, msg, notify, pay, placeNameAt } from './core.js';
import { giveEvidence, makeEvidence } from './evidence.js';
import type { Errand, Match, Player } from './state.js';

/** The missions: a reason to be somewhere, some pay, and a dated paper trail. */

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
const NOT_WORK = new Set<InteractKind>(['door', 'window', 'stairs', 'hide', 'vault', 'ring_bell']);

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

/** Everybody's list for the whole match, no mission twice in the same one. The gang gets one too: it needs the alibi. */
export function assignErrands(m: Match): void {
  for (const p of m.players) {
    p.errands = [];
    for (const def of m.rng.errands.shuffle(ERRAND_DEFS)) {
      if (p.errands.length >= m.settings.missions.perPlayer) break;
      const plan = planErrand(m, def);
      if (plan) p.errands.push(plan);
    }
    p.selfDirty = true;
  }
}

/** Only what the town does brings the match closer to its end. The dead go on working, where the rules allow ghosts. */
export const countsForTown = (m: Match, p: Player): boolean => p.faction === 'TOWN' && !p.left && (!p.publiclyDead || m.settings.rules.ghosts);
export function missionProgress(m: Match): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const p of m.players) {
    if (!countsForTown(m, p)) continue;
    total += p.errands.length;
    done += p.errands.filter((e) => e.done).length;
  }
  return { done, total };
}
export function missionsComplete(m: Match): boolean {
  const { done, total } = missionProgress(m);
  return total > 0 && done === total;
}

/** The mission that is waiting for this very thing, if any. */
export function jobAt(p: Player, item: Interactable): { errand: Errand; task: TaskKind } | null {
  for (const errand of [...p.errands, ...(p.extraErrand ? [p.extraErrand] : [])]) {
    const step = errand.steps[errand.progress];
    const task = errand.def.steps[errand.progress]?.task;
    if (!errand.done && task && step?.item.id === item.id) return { errand, task };
  }
  return null;
}

/** The race of the 'wanted' event: read the poster, then follow it. */
export function assignManhunt(m: Match, eventId: string, dollars: number): boolean {
  const def: ErrandDef = {
    id: 'manhunt', dollars,
    steps: [{ place: ['sheriff_office'], interact: ['wanted_board', 'archive', 'documents'], task: 'sort' },
      { place: [m.rng.events.pick(['cemetery', 'station', 'warehouse', 'hotel', 'church'] as const)], interact: ['search', 'work', 'grave', 'documents'], task: 'dial' }],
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

/** The job at hand is finished: on to the next stop, or to the pay. */
export function progressErrand(m: Match, p: Player, errand: Errand, onManhunt: () => void): void {
  const step = errand.steps[errand.progress] as Errand['steps'][number];
  const carry = errand.def.steps[errand.progress]?.carry;
  errand.progress++;
  p.selfDirty = true;
  if (p.alive) p.carrying = carry && errand.progress < errand.steps.length ? { item: carry, until: m.now + 60000 } : null;
  if (errand.progress < errand.steps.length) return notify(m, p, 'info', msg('notify.errand_step', { step: stepText(errand) }), { icon: 'parcel' });
  errand.done = true;
  pay(p, errand.dollars);
  credit(p, 'errand');
  audit(m, 'errand', p.id, null, { errand: errand.def.id });
  notify(m, p, 'good', msg('notify.errand_done', { errand: errand.title, dollars: errand.dollars }), { icon: 'coins' });
  // The receipt is what makes a chore an alibi.
  if (p.alive && (errand.def.receipt || errand.eventId)) giveEvidence(m, p, makeEvidence(m, 'receipt', p.pos, { subject: p, params: { errand: errand.title }, placeName: step.placeName }));
  if (errand.eventId) onManhunt();
  else if (countsForTown(m, p)) m.phaseDirty = true;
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
  return [...(p.extraErrand ? [p.extraErrand] : []), ...p.errands].map((e) => ({
    id: `errand_${e.def.id}`, kind: 'errand' as const, text: msg('errand.step', { title: e.title, step: stepText(e) }),
    progress: e.progress, goal: e.steps.length, done: e.done, ...whereNext(e),
  }));
}
export const placeOf = (m: Match, item: Interactable): string =>
  item.buildingId ? buildingName(m, item.buildingId) : placeNameAt(m, { x: item.x, y: item.y, level: item.level });
