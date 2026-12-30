import type { ObjectiveState, TrialState } from '@deadwood/protocol';
import type { CrisisKind, FactionId, Msg, Phase } from '@deadwood/shared';
import type { GuideMark } from '../../contracts';

export interface CoachInput {
  phase: Phase;
  alive: boolean;
  jailed: boolean;
  faction: FactionId;
  you: string | null;
  /** What the town has to deal with. `warning`: the storm has not arrived yet. */
  crisis: { kind: CrisisKind; warning: boolean } | null;
  indoors: boolean;
  /** Carrying water. */
  bucket: boolean;
  /** A job is on the screen. */
  task: boolean;
  /** A body within reach of a report. */
  body: boolean;
  trapped: boolean;
  /** Has this person ever walked? */
  walked: boolean;
  /** Seen from the street, where the mouse looks around. */
  street?: boolean;
  hidden: boolean;
  detained: boolean;
  aiming: boolean;
  errand: ObjectiveState | undefined;
  via: GuideMark['via'] | null;
  /** The thing of the errand is within reach. */
  atErrand: boolean;
  /** First ability that can be used right now, with the number of its key. */
  ability: { nameKey: string; key: number } | null;
  trial: TrialState | null;
}
export interface Advice {
  icon: string;
  title: Msg;
  detail: Msg;
}

const say = (icon: string, key: string, params?: Msg['params']): Advice => ({
  icon, title: { key: `coach.${key}`, ...(params ? { params } : {}) }, detail: { key: `coach.${key}.why`, ...(params ? { params } : {}) },
});

/** What to do right now, in one sentence. Only from what the player already knows; null = nothing worth saying. */
export function advise(c: CoachInput): Advice | null {
  if (c.phase === 'LOBBY' || c.phase === 'FINISHED' || c.aiming) return null;
  if (!c.alive) {
    // The dead go on working for the town, where the rules allow it: the arrow only leads them when it does.
    if (c.errand && !c.errand.done && !c.trial && !c.task) return atWork(c, 'ghostErrand') ?? say('skull', 'ghost');
    return c.task ? null : c.jailed ? say('handcuffs', 'jailed') : say('skull', 'ghost');
  }
  if (c.trial) return atTrial(c, c.trial);
  if (c.phase !== 'PREPARATION' && c.phase !== 'DAY' && c.phase !== 'NIGHT') return null;
  if (c.trapped) return say('trap', 'trapped');
  if (c.crisis) {
    const urgent = inCrisis(c, c.crisis);
    if (urgent) return urgent;
  }
  if (c.body) return say('skull', c.faction === 'GANG' ? 'bodyGang' : 'body');
  // The job explains itself.
  if (c.task) return null;
  if (!c.walked) return say('footprint', c.street ? 'moveStreet' : 'move');
  if (c.hidden) return say('witness', 'hidden');
  if (c.detained) return say('handcuffs', 'detained');
  if (c.faction === 'GANG' && c.ability) return say('knife', 'ability', { ability: { key: c.ability.nameKey }, n: c.ability.key });
  return atWork(c, 'errand') ?? say('chat', 'free');
}

function atWork(c: CoachInput, key: 'errand' | 'ghostErrand'): Advice | null {
  const step = c.errand && !c.errand.done ? c.errand.text.params?.['step'] : undefined;
  if (step === undefined) return null;
  if (c.atErrand) return say('parcel', 'errandHere', { step });
  return { icon: 'parcel', title: { key: `coach.${key}`, params: { step } }, detail: { key: `coach.errand.${c.via ?? 'item'}` } };
}

function inCrisis(c: CoachInput, crisis: NonNullable<CoachInput['crisis']>): Advice | null {
  switch (crisis.kind) {
    case 'fire': return say(c.bucket ? 'bucket' : 'fire', c.bucket ? 'fireThrow' : 'fire');
    case 'storm': return c.indoors ? say('snow', 'stormInside') : say('snow', crisis.warning ? 'stormComing' : 'storm');
    case 'leak': return say('bucket', 'leak');
    // Annoying, not deadly: missions go on.
    case 'lights': return c.task ? null : say('lamp_off', 'lights');
  }
}

function atTrial(c: CoachInput, t: TrialState): Advice | null {
  switch (t.stage) {
    case 'gathering': return say('bell', 'trialGather');
    case 'discussion': return t.accusationsLeft > 0 ? say('chat', 'trialAccuse') : say('chat', 'trialTalk');
    case 'defense': case 'last_words': return t.speaker === c.you ? say('chat', 'trialSpeak') : say('chat', 'trialListen');
    case 'voting': return t.myVote === undefined ? say('ballot', 'trialVote') : say('check', 'trialVoted');
    case 'verdict': return null;
  }
}
