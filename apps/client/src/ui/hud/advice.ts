import type { ObjectiveState, TrialState } from '@deadwood/protocol';
import type { FactionId, Msg, Phase } from '@deadwood/shared';
import type { GuideMark } from '../../contracts';

export interface CoachInput {
  phase: Phase;
  alive: boolean;
  jailed: boolean;
  faction: FactionId;
  you: string | null;
  /** Has this person ever walked? */
  walked: boolean;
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
  if (c.jailed) return say('handcuffs', 'jailed');
  if (!c.alive) return say('skull', 'ghost');
  if (c.trial) return atTrial(c, c.trial);
  if (c.phase === 'DAWN') return say('sunrise', 'dawn');
  if (c.phase !== 'PREPARATION' && c.phase !== 'DAY' && c.phase !== 'NIGHT') return null;
  if (!c.walked) return say('footprint', 'move');
  if (c.hidden) return say('witness', 'hidden');
  if (c.detained) return say('handcuffs', 'detained');
  if (c.phase === 'NIGHT' && c.ability) return say('moon', 'ability', { ability: { key: c.ability.nameKey }, n: c.ability.key });
  const step = c.errand && !c.errand.done ? c.errand.text.params?.['step'] : undefined;
  if (step !== undefined) {
    if (c.atErrand) return say('parcel', 'errandHere', { step });
    return { icon: 'parcel', title: { key: 'coach.errand', params: { step } }, detail: { key: `coach.errand.${c.via ?? 'item'}` } };
  }
  if (c.phase === 'NIGHT') return say('moon', c.faction === 'GANG' ? 'nightGang' : 'night');
  return say('chat', 'free');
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
