import type { ObjectiveState } from '@deadwood/protocol';
import type { PlayerId } from '@deadwood/shared';
import { audit, credit, living, msg, notify, placeNameAt, record } from './core.js';
import { errandObjectives } from './errands.js';
import { giveEvidence, makeEvidence } from './evidence.js';
import type { GameMsg, Match, Player, RoleGoal } from './state.js';

/**
 * Win conditions as a registry keyed by RoleDef.win.type. Faction ones are settled by victory.ts; the individual ones
 * live here. An individual goal, once done, is a win no matter who takes the town or whether its owner dies later.
 */
interface GoalRule {
  init?(m: Match, p: Player): Partial<RoleGoal>;
  /** Living people this goal may point at. */
  candidates?(m: Match, p: Player): Player[];
  text(m: Match, p: Player): GameMsg;
  onDeath?(m: Match, p: Player, victim: Player, by: Player | null): void;
  onVerdict?(m: Match, p: Player, condemned: Player | null, votes: ReadonlyMap<PlayerId, PlayerId | null>): void;
  onRoundEnd?(m: Match, p: Player): void;
  onFinish?(m: Match, p: Player): void;
}

const others = (m: Match, p: Player): Player[] => living(m).filter((q) => q !== p);
const nameOf = (m: Match, id: PlayerId | null): string => (id ? (m.byId.get(id)?.name ?? '') : '');

const votedFor = (votes: ReadonlyMap<PlayerId, PlayerId | null>, p: Player, target: Player): boolean => votes.get(p.id) === target.id;

const RULES: Record<string, GoalRule> = {
  faction: { text: (_m, p) => msg(p.faction === 'GANG' ? 'objective.gang' : 'objective.town') },
  survive_to_end: {
    text: () => msg('objective.survive_to_end'),
    onFinish: (m, p) => {
      if (p.alive) completeGoal(m, p);
    },
  },
  survive_rounds: {
    init: (m, p) => ({ goal: (m.players.length <= 6 ? p.role.win.params?.['roundsSmall'] : p.role.win.params?.['rounds']) ?? 4 }),
    text: (_m, p) => msg('objective.survive_rounds', { rounds: p.goal.goal }),
    onRoundEnd: (m, p) => {
      if (p.alive) advance(m, p, 1);
    },
    // A town at peace earlier than expected is no reason to rob a survivor of the win.
    onFinish: (m, p) => {
      if (p.alive) completeGoal(m, p);
    },
  },
  kill_target: {
    candidates: others,
    text: (m, p) => (p.goal.targetId ? msg('objective.kill_target', { name: nameOf(m, p.goal.targetId) }) : msg('objective.no_target')),
    onDeath: (m, p, victim, by) => {
      if (victim.id === p.goal.targetId && by === p) completeGoal(m, p);
    },
    onVerdict: (m, p, condemned, votes) => {
      if (condemned && condemned.id === p.goal.targetId && votedFor(votes, p, condemned)) completeGoal(m, p);
    },
  },
  capture_target: {
    candidates: (m, p) => others(m, p).filter((q) => q.faction === 'GANG'),
    text: (_m, p) => msg(p.goal.targetId || p.goal.done ? 'objective.capture_target' : 'objective.no_target'),
    onVerdict: (m, p, condemned, votes) => {
      if (condemned && condemned.id === p.goal.targetId && votedFor(votes, p, condemned)) completeGoal(m, p);
    },
  },
  fool_voters: {
    init: (_m, p) => ({ goal: p.role.win.params?.['votes'] ?? 2 }),
    candidates: others,
    text: (m, p) =>
      p.goal.targetId ? msg('objective.fool_voters', { votes: p.goal.goal, name: nameOf(m, p.goal.targetId) }) : msg('objective.no_target'),
    onVerdict: (m, p, _condemned, votes) => {
      if (!p.goal.targetId || p.goal.done || !p.alive) return;
      const fooled = [...votes].filter(([voter, target]) => voter !== p.id && target === p.goal.targetId).length;
      p.goal.progress = Math.max(p.goal.progress, Math.min(fooled, p.goal.goal));
      p.selfDirty = true;
      if (fooled >= p.goal.goal) completeGoal(m, p);
    },
  },
  collect_relics: {
    init: (_m, p) => ({ goal: p.role.win.params?.['count'] ?? 2 }),
    text: (_m, p) => msg('objective.collect_relics', { count: p.goal.goal }),
  },
};
const ruleOf = (p: Player): GoalRule => RULES[p.role.win.type] ?? (RULES['faction'] as GoalRule);
export const isIndividual = (p: Player): boolean => p.role.win.type !== 'faction';
export const KNOWN_WIN_TYPES: readonly string[] = Object.keys(RULES);

export function initGoals(m: Match): void {
  for (const p of m.players) {
    Object.assign(p.goal, ruleOf(p).init?.(m, p));
    chooseTarget(m, p);
  }
}
function chooseTarget(m: Match, p: Player): void {
  const list = ruleOf(p).candidates?.(m, p);
  if (!list) return;
  p.goal.targetId = list.length > 0 ? m.rng.misc.pick(list).id : null;
  p.selfDirty = true;
}

export function completeGoal(m: Match, p: Player): void {
  if (p.goal.done) return;
  p.goal.done = true;
  p.goal.progress = p.goal.goal;
  p.selfDirty = true;
  credit(p, 'objective');
  audit(m, 'goal', p.id, p.goal.targetId, { type: p.role.win.type });
  notify(m, p, 'good', msg('notify.goal_done'), { private: true, icon: 'medal' });
  record(m, 3, msg('timeline.goal', { name: p.name, role: msg(`role.${p.role.id}.name`) }), [p.id], p.pos);
}
export function advance(m: Match, p: Player, amount: number): void {
  if (p.goal.done) return;
  p.goal.progress = Math.min(p.goal.goal, p.goal.progress + amount);
  p.selfDirty = true;
  if (p.goal.progress >= p.goal.goal) completeGoal(m, p);
}

export function onDeathForGoals(m: Match, victim: Player, by: Player | null): void {
  for (const p of m.players) ruleOf(p).onDeath?.(m, p, victim, by);
}
export function onVerdict(m: Match, condemned: Player | null, votes: ReadonlyMap<PlayerId, PlayerId | null>): void {
  for (const p of m.players) if (!p.left) ruleOf(p).onVerdict?.(m, p, condemned, votes);
}
export function onRoundEnd(m: Match): void {
  for (const p of m.players) if (!p.left) ruleOf(p).onRoundEnd?.(m, p);
}
export function onFinish(m: Match): void {
  for (const p of m.players) if (!p.left) ruleOf(p).onFinish?.(m, p);
}

/**
 * Goals pointing at somebody who died of other causes move on to a new target, so bad luck alone never loses a game.
 * Runs only once deaths are public: retargeting at the moment of the murder would announce it.
 */
export function refreshTargets(m: Match): void {
  for (const p of living(m)) {
    if (p.goal.done || !p.goal.targetId || m.byId.get(p.goal.targetId)?.alive) continue;
    const before = p.goal.targetId;
    chooseTarget(m, p);
    audit(m, 'retarget', p.id, p.goal.targetId, { before });
    notify(m, p, 'info', msg(p.goal.targetId ? 'notify.new_target' : 'notify.no_target'), { private: true, icon: 'poster' });
    if (p.role.win.type === 'capture_target') bountyClue(m, p, 0);
  }
}

/** Clues for whoever must *find* somebody: a feature, a sole, a place. One more each morning. */
export function bountyClue(m: Match, p: Player, index: number): boolean {
  const target = p.goal.targetId ? m.byId.get(p.goal.targetId) : undefined;
  if (!target || p.goal.done || !p.alive) return false;
  if (index % 3 === 2) {
    const last = [...m.placeLog].reverse().find((e) => e.playerId === target.id);
    const place = last ? (m.map.buildings.find((b) => b.id === last.buildingId)?.name ?? placeNameAt(m, target.pos)) : placeNameAt(m, target.pos);
    giveEvidence(m, p, makeEvidence(m, 'bounty_place', p.pos, { params: { place } }));
  } else giveEvidence(m, p, makeEvidence(m, index % 3 === 0 ? 'bounty_look' : 'bounty_sole', p.pos, { subject: target }));
  return true;
}

export function objectivesOf(m: Match, p: Player): ObjectiveState[] {
  return [
    {
      id: `role_${p.role.win.type}`, kind: 'role', text: ruleOf(p).text(m, p), progress: p.goal.progress, goal: p.goal.goal, done: p.goal.done,
    },
    ...errandObjectives(p),
  ];
}
