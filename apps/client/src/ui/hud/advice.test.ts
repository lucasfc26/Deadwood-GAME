import { describe, expect, it } from 'vitest';
import { has, t, tm } from '../../i18n';
import { advise, type CoachInput } from './advice';

const step = { key: 'errand.at', params: { verb: { key: 'interact.drink' }, place: 'Saloon' } };
const errand = { id: 'errand_x', kind: 'errand' as const, text: { key: 'errand.step', params: { title: 'x', step } }, progress: 0, goal: 1, done: false };
const base: CoachInput = {
  phase: 'DAY', alive: true, jailed: false, faction: 'TOWN', you: 'me', walked: true, hidden: false, detained: false, aiming: false, errand, via: 'item', atErrand: false, ability: null, trial: null,
};
const trial = (o: object) => ({ stage: 'discussion', accusationsLeft: 1, speaker: null, ...o }) as unknown as NonNullable<CoachInput['trial']>;

describe('advice', () => {
  const cases: [string, Partial<CoachInput>, string | null][] = [
    ['somebody new', { walked: false }, 'coach.move'],
    ['with an errand to do', {}, 'coach.errand'],
    ['in front of its object', { atErrand: true }, 'coach.errandHere'],
    ['with the errand done', { errand: { ...errand, done: true } }, 'coach.free'],
    ['at night with an ability', { phase: 'NIGHT', ability: { nameKey: 'ability.murder.name', key: 1 } }, 'coach.ability'],
    ['at night without anything to do', { phase: 'NIGHT', errand: undefined }, 'coach.night'],
    ['in the gang at night', { phase: 'NIGHT', errand: undefined, faction: 'GANG' }, 'coach.nightGang'],
    ['hidden', { hidden: true }, 'coach.hidden'],
    ['in handcuffs', { detained: true }, 'coach.detained'],
    ['at dawn', { phase: 'DAWN' }, 'coach.dawn'],
    ['free to accuse', { phase: 'DISCUSSION', trial: trial({}) }, 'coach.trialAccuse'],
    ['without accusations left', { phase: 'DISCUSSION', trial: trial({ accusationsLeft: 0 }) }, 'coach.trialTalk'],
    ['accused and speaking', { phase: 'DISCUSSION', trial: trial({ stage: 'defense', speaker: 'me' }) }, 'coach.trialSpeak'],
    ['listening', { phase: 'DISCUSSION', trial: trial({ stage: 'defense', speaker: 'other' }) }, 'coach.trialListen'],
    ['voting', { phase: 'VOTING', trial: trial({ stage: 'voting' }) }, 'coach.trialVote'],
    ['having abstained', { phase: 'VOTING', trial: trial({ stage: 'voting', myVote: null }) }, 'coach.trialVoted'],
    ['dead, even during a trial', { alive: false, trial: trial({}) }, 'coach.ghost'],
    ['condemned', { alive: false, jailed: true, trial: trial({}) }, 'coach.jailed'],
    ['choosing a target', { aiming: true }, null],
    ['after the end', { phase: 'FINISHED' }, null],
  ];
  it.each(cases)('for somebody %s', (_, input, key) => {
    const a = advise({ ...base, ...input });
    expect(a?.title.key ?? null).toBe(key);
    if (!a) return;
    for (const m of [a.title, a.detail]) {
      expect(has(m.key), m.key).toBe(true);
      expect(tm(m)).not.toMatch(/[{}]|coach\./);
    }
  });
  it('explains each kind of landmark', () => {
    const lines = (['item', 'door', 'exit', 'stairs'] as const).map((via) => tm(advise({ ...base, via })!.detail));
    expect(new Set(lines).size).toBe(4);
    expect(tm(advise(base)!.title)).toContain(t('interact.drink'));
  });
});
