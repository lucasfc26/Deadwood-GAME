import type { TrialState } from '@deadwood/protocol';
import type { PlayerId } from '@deadwood/shared';
import { facingFromVector } from '@deadwood/shared';
import { audit, credit, cue, dist, isRoaming, living, msg, notify, record, send } from './core.js';
import { cancelActivity, dropBody } from './bodies.js';
import { fail } from './errors.js';
import { onVerdict } from './goals.js';
import { imprison } from './jail.js';
import { bodyVisible } from './visibility.js';
import type { Match, MeetingCall, Player, Trial } from './state.js';

/**
 * The trial spans three phases: DISCUSSION (gathering, discussion, one defence per accused), VOTING (one or two
 * ballots) and RESOLUTION (last words, verdict). phases.ts owns the clock; this module owns what happens in it.
 */
/** Long enough to read who died and where. */
export const GATHERING_MS = 7000;
const MAX_CANDIDATES = 3;
const REPORT_REACH = 3.5;
const ALL_VOTED_GRACE_MS = 1500;

export function openTrial(m: Match, call: MeetingCall): void {
  m.trial = {
    stage: 'gathering', stageEndsAt: m.now + GATHERING_MS, accusations: [], candidates: [], speakerIndex: 0, votes: new Map(), revoted: false,
    verdict: null, condemned: null, closing: false, ready: new Set(), call,
  };
  const { seats, center } = m.map.trial;
  living(m).forEach((p) => {
    cancelActivity(p);
    dropBody(m, p);
    const seat = seats[p.seat % seats.length] ?? center;
    p.pos = { x: seat.x, y: seat.y, level: 0 };
    p.lastStep = { x: seat.x, y: seat.y };
    p.building = m.world.buildingAt(p.pos);
    p.facing = facingFromVector(center.x - seat.x, center.y - seat.y);
    p.frozen = true;
    p.carrying = null;
    p.detainedUntil = 0;
    p.trappedUntil = 0;
    p.selfDirty = true;
  });
  m.traps = m.traps.filter((t) => !t.victim);
  // Without the ghost option the dead watch from the middle of the hall, and prisoners from their cell.
  if (!m.settings.rules.ghosts) for (const p of m.players) if (!p.alive && !p.cell) p.pos = { x: center.x, y: center.y, level: 0 };
  cue(m, 'bell', { x: center.x, y: center.y, level: 0 }, 60, { floor: 0.4 });
}

export const voters = living;
export const votesNeeded = (m: Match): number => {
  const n = voters(m).length;
  return m.settings.voting.absoluteMajority ? Math.floor(n / 2) + 1 : n <= 2 ? 1 : 2;
};

export function trialStateFor(m: Match, viewer: Player): TrialState | null {
  const t = m.trial;
  if (!t) return null;
  const open = m.settings.voting.open;
  const mine = t.votes.get(viewer.id);
  return {
    stage: t.stage, stageEndsAt: t.stageEndsAt, accusations: t.accusations, candidates: t.candidates,
    speaker: t.stage === 'defense' ? (t.candidates[t.speakerIndex] ?? null) : t.stage === 'last_words' ? t.condemned : null,
    votes: open ? Object.fromEntries(t.votes) : {}, votesCast: t.votes.size, votesNeeded: votesNeeded(m),
    ...(mine === undefined ? {} : { myVote: mine }),
    accusationsLeft: viewer.alive ? Math.max(0, m.settings.voting.accusationsPerPlayer - t.accusations.filter((a) => a.by === viewer.id).length) : 0,
    ready: [...t.ready], call: t.call, verdict: t.verdict,
  };
}
export function broadcastTrial(m: Match): void {
  for (const p of m.players) send(m, [p.id], 'trial:state', trialStateFor(m, p));
}

export function accuse(m: Match, p: Player, targetId: PlayerId): void {
  const t = m.trial;
  if (!t || t.stage !== 'discussion') return fail('error.accuse_later');
  if (!p.alive) return fail('error.dead');
  const target = m.byId.get(targetId);
  if (!target?.alive) return fail('error.pick_target');
  if (target === p) return fail('error.not_yourself');
  if (t.accusations.some((a) => a.by === p.id && a.target === targetId)) return fail('error.already_accused');
  if (t.accusations.filter((a) => a.by === p.id).length >= m.settings.voting.accusationsPerPlayer) return fail('error.no_accusations');
  t.accusations.push({ by: p.id, target: targetId });
  p.gesture = { anim: 'vote', until: m.now + 1500 };
  audit(m, 'accuse', p.id, targetId);
  record(m, 1, msg('timeline.accused', { name: p.name, target: target.name }), [p.id, targetId], p.pos);
  notify(m, m.players, 'event', msg('notify.accused', { name: p.name, target: target.name }), { icon: 'gavel' });
  broadcastTrial(m);
}

/** Most accused first; ties go to whoever was accused earlier. */
export function pickCandidates(m: Match): void {
  const t = m.trial as Trial;
  const count = new Map<PlayerId, number>();
  for (const a of t.accusations) if (m.byId.get(a.target)?.alive) count.set(a.target, (count.get(a.target) ?? 0) + 1);
  t.candidates = [...count].sort((a, b) => b[1] - a[1]).slice(0, MAX_CANDIDATES).map(([id]) => id);
  t.speakerIndex = 0;
}

/** The accused gives up the floor; during the discussion, anybody says that they have heard enough. */
export function endDefense(m: Match, p: Player): void {
  const t = m.trial;
  if (t?.stage === 'discussion' && p.alive) {
    t.ready.add(p.id);
    if (living(m).every((q) => t.ready.has(q.id) || !q.connected)) t.stageEndsAt = Math.min(t.stageEndsAt, m.now + ALL_VOTED_GRACE_MS);
    return broadcastTrial(m);
  }
  if (!t || (t.stage !== 'defense' && t.stage !== 'last_words')) return fail('error.not_now');
  const speaker = t.stage === 'defense' ? t.candidates[t.speakerIndex] : t.condemned;
  if (speaker !== p.id) return fail('error.not_your_turn');
  t.stageEndsAt = m.now;
}

export function openVoting(m: Match): void {
  const t = m.trial as Trial;
  if (t.candidates.length === 0) t.candidates = living(m).map((p) => p.id);
  t.stage = 'voting';
  t.votes = new Map();
  t.closing = false;
}

export function castVote(m: Match, p: Player, targetId: PlayerId | null): void {
  const t = m.trial;
  if (!p.alive) return fail('error.dead');
  if (!t || t.stage !== 'voting' || m.phase !== 'VOTING') return fail('error.vote_closed');
  if (targetId === null) {
    if (!m.settings.voting.allowAbstain) return fail('error.no_abstain');
  } else {
    if (targetId === p.id) return fail('error.not_yourself');
    if (!t.candidates.includes(targetId) || !m.byId.get(targetId)?.alive) return fail('error.not_candidate');
  }
  t.votes.set(p.id, targetId);
  p.gesture = { anim: 'vote', until: m.now + 1200 };
  audit(m, 'vote', p.id, targetId);
  if (!t.closing && voters(m).every((v) => t.votes.has(v.id))) {
    // A short grace, so that the last voter does not take away everybody else's chance to reconsider.
    t.closing = true;
    t.stageEndsAt = Math.min(t.stageEndsAt, m.now + ALL_VOTED_GRACE_MS);
  }
  broadcastTrial(m);
}

/** Counts the ballot. Returns 'revote' when the rules call for a second one between the tied. */
export function countVotes(m: Match): 'revote' | 'done' {
  const t = m.trial as Trial;
  const tally: Record<string, number> = {};
  let abstentions = 0;
  for (const [voter, target] of t.votes) {
    const v = m.byId.get(voter);
    if (!v?.alive) continue;
    if (target === null || !m.byId.get(target)?.alive) abstentions++;
    else tally[target] = (tally[target] ?? 0) + 1;
  }
  const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  const needed = votesNeeded(m);
  const tied = first && second && first[1] === second[1];
  if (tied && m.settings.voting.tie === 'revote' && !t.revoted) {
    t.revoted = true;
    t.candidates = ranked.filter(([, n]) => n === first[1]).map(([id]) => id);
    return 'revote';
  }
  const enough = first !== undefined && !tied && first[1] >= needed && (m.settings.voting.absoluteMajority || first[1] > abstentions);
  const condemned = enough ? m.byId.get(first[0]) ?? null : null;
  t.condemned = condemned?.id ?? null;
  t.verdict = { condemned: t.condemned, reason: condemned ? 'majority' : tied ? 'tie' : 'abstain', tally, role: null };
  settleVerdict(m, condemned);
  return 'done';
}

function settleVerdict(m: Match, condemned: Player | null): void {
  const t = m.trial as Trial;
  audit(m, 'verdict', null, condemned?.id ?? null, { reason: t.verdict?.reason, tally: t.verdict?.tally });
  if (condemned?.faction === 'GANG') {
    for (const [voter, target] of t.votes) {
      const v = m.byId.get(voter);
      if (target === condemned.id && v && v.faction !== 'GANG') credit(v, 'right_vote');
    }
    for (const a of t.accusations) {
      const v = m.byId.get(a.by);
      if (a.target === condemned.id && v && v.faction !== 'GANG') credit(v, 'exposed_outlaw');
    }
  }
  onVerdict(m, condemned, t.votes);
}

export function noTrialNeeded(m: Match): void {
  const t = m.trial as Trial;
  t.verdict = { condemned: null, reason: 'no_accusation', tally: {}, role: null };
}

/** Carries out the sentence: a cell for the rest of the match. The role is shown only if the house rules say so. */
export function executeSentence(m: Match): void {
  const t = m.trial as Trial;
  const p = t.condemned ? m.byId.get(t.condemned) : undefined;
  t.stage = 'verdict';
  if (!p?.alive) {
    t.condemned = null;
    if (t.verdict) t.verdict = { ...t.verdict, condemned: null };
    return;
  }
  const reveal = m.settings.voting.revealRole;
  record(m, 3, msg('timeline.condemned', { name: p.name, role: msg(`role.${p.role.id}.name`) }), [p.id], p.pos);
  imprison(m, p);
  p.publiclyDead = true;
  p.publicRole ||= reveal;
  if (t.verdict && reveal) t.verdict = { ...t.verdict, role: p.role.id };
  notify(m, m.players, 'event', reveal ? msg('notify.condemned_role', { name: p.name, role: msg(`role.${p.role.id}.name`) }) : msg('notify.condemned', { name: p.name }), { icon: 'gavel' });
}

/** Somebody stumbled on a body, and says so out loud. */
export function reportable(m: Match, p: Player, bodyId: string): Player {
  if (!p.alive) return fail('error.dead');
  if (!isRoaming(m)) return fail('error.not_now');
  const body = m.bodies.find((b) => b.id === bodyId);
  if (!body || body.stage !== 'scene' || bodyVisible(m, p, body) !== 'known') return fail('error.body_not_seen');
  if (dist(p.pos, body.pos) > REPORT_REACH) return fail('error.too_far');
  const victim = m.byId.get(body.playerId);
  if (!victim) return fail('error.body_not_seen');
  body.found = true;
  body.finders.add(p.id);
  return victim;
}

export function closeTrial(m: Match): void {
  m.trial = null;
  for (const p of m.players) {
    p.frozen = false;
    p.gesture = null;
  }
  broadcastTrial(m);
}

/** Someone vanished from the bench: their accusations and votes go with them. */
export function removeFromTrial(m: Match, p: Player): void {
  const t = m.trial;
  if (!t) return;
  t.votes.delete(p.id);
  t.ready.delete(p.id);
  for (const [voter, target] of t.votes) if (target === p.id) t.votes.delete(voter);
  t.accusations = t.accusations.filter((a) => a.by !== p.id && a.target !== p.id);
  const i = t.candidates.indexOf(p.id);
  if (i < 0) return;
  if (t.stage === 'defense' && i === t.speakerIndex) t.stageEndsAt = m.now;
  else if (t.stage === 'defense' && i < t.speakerIndex) {
    t.candidates.splice(i, 1);
    t.speakerIndex--;
  } else t.candidates.splice(i, 1);
}
