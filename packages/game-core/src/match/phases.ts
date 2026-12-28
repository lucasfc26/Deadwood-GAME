import { WEATHERS, type Phase } from '@deadwood/shared';
import { allIds, credit, giveItem, living, msg, notify, record, send } from './core.js';
import { resolveQueue } from './abilities.js';
import { advanceFunerals, cancelActivity, dropBody, kill } from './bodies.js';
import { reportTails } from './effects/info.js';
import { assignErrands } from './errands.js';
import { closeEvents, forecastEvent, scheduleEvent } from './events.js';
import { bountyClue, onFinish, onRoundEnd, refreshTargets } from './goals.js';
import { doorwayBusy } from './interact.js';
import { publishNews } from './newspaper.js';
import { phaseInfo, publicPlayers } from './payloads.js';
import { buildResult } from './rewards.js';
import type { Match, NightFacts } from './state.js';
import {
  GATHERING_MS, broadcastTrial, closeTrial, countVotes, executeSentence, noTrialNeeded, openTrial, openVoting, pickCandidates,
} from './trial.js';
import { checkVictory, decideByRounds } from './victory.js';

/** The state machine. Every transition of the match goes through here. */

export const emptyNight = (): NightFacts => ({ shots: [], struggles: [], burgled: [], bells: 0, deaths: [], windows: [], poisoned: 0 });

export const broadcastPhase = (m: Match): void => send(m, allIds(m), 'game:phase', phaseInfo(m));
export const broadcastPlayers = (m: Match): void => send(m, allIds(m), 'game:players', publicPlayers(m));

function enter(m: Match, phase: Phase, ms: number): void {
  const t = m.now - m.start;
  const open = m.phasesLog.at(-1);
  if (open) open.to = t;
  m.phase = phase;
  m.phaseStartedAt = m.now;
  m.phaseEndsAt = m.now + ms;
  m.phasesLog.push({ phase, round: m.round, from: t, to: t + ms });
  for (const p of m.players) {
    p.selfDirty = true;
    p.witnessed = 0;
    if (phase === 'DAY' || phase === 'NIGHT') for (const a of p.abilities) a.usedPhase = 0;
  }
}
const seconds = (s: number): number => s * 1000;

export function startPreparation(m: Match): void {
  enter(m, 'PREPARATION', seconds(m.settings.durations.preparation));
}

function rollForecast(m: Match, phase: 'DAY' | 'NIGHT', round: number): void {
  m.forecast = { weather: m.rng.events.weighted(WEATHERS, (w) => (w === 'clear' ? 5 : w === 'windy' ? 3 : 2)), event: forecastEvent(m, phase, round) };
}

function startDay(m: Match): void {
  m.round++;
  if (m.trial) closeTrial(m);
  enter(m, 'DAY', seconds(m.settings.durations.day));
  m.dayStartedAt = m.now - m.start;
  m.weather = m.forecast.weather;
  m.medicineStock = 1 + Math.floor(m.players.length / 6);
  for (const [id, until] of m.burgled) if (until < m.round) m.burgled.delete(id);
  assignErrands(m);
  scheduleEvent(m, m.forecast.event);
  rollForecast(m, 'NIGHT', m.round);
  broadcastPhase(m);
  if (m.round === 1) for (const p of m.players) if (p.role.win.type === 'capture_target') bountyClue(m, p, 0);
}

function startNight(m: Match): void {
  closeEvents(m);
  enter(m, 'NIGHT', seconds(m.settings.durations.night));
  m.shapeIds.clear();
  m.night = { ...emptyNight() };
  // The town shuts itself in, which makes every open door of the night a small clue.
  for (const id of [...m.openDoors]) if (!doorwayBusy(m, id)) m.openDoors.delete(id);
  const span = m.phaseEndsAt - m.now;
  for (const p of m.players) {
    for (const a of p.abilities) {
      const grace = Math.max(0, ...a.def.effects.map((e) => Number(e.params?.['graceMs'] ?? 0)));
      // The crowd gets a moment to disperse before the first blow.
      if (grace > 0) a.readyAt = Math.max(a.readyAt, m.now + Math.min(grace, span * 0.2));
    }
  }
  scheduleEvent(m, m.forecast.event);
  rollForecast(m, 'DAY', m.round + 1);
  broadcastPhase(m);
}

/** Night's end: old poison, queued effects by priority, reports, and only then the public account of it all. */
function startDawn(m: Match): void {
  closeEvents(m);
  for (const p of living(m)) {
    p.casting = null;
    p.interacting = null;
  }
  enter(m, 'DAWN', seconds(m.settings.durations.dawn));
  runPoison(m);
  resolveQueue(m);
  reportTails(m);
  for (const p of living(m)) {
    if (p.blessedBy && p.blessingTriggered) {
      const priest = m.byId.get(p.blessedBy);
      if (priest) credit(priest, 'ability_success');
      if (priest?.alive) notify(m, priest, 'mystery', msg('notify.blessing_held', { name: p.name }), { private: true, icon: 'cross' });
    }
    if (p.role.win.type === 'capture_target') bountyClue(m, p, m.round);
  }
  for (const p of m.players) {
    p.protections = [];
    p.blessedBy = null;
    p.blessingTriggered = false;
    p.framed = 0;
    p.detainedUntil = 0;
    p.tailing = null;
    if ((p.items.get('lantern') ?? 0) > 0) giveItem(p, 'lantern', -1);
  }
  flushThefts(m, true);
  for (const b of m.night.deaths) {
    const victim = m.byId.get(b.playerId);
    if (!victim) continue;
    victim.publiclyDead = true;
    victim.publicRole ||= m.settings.rules.revealRoleOnDeath;
  }
  refreshTargets(m);
  broadcastPlayers(m);
  broadcastPhase(m);
  publishNews(m);
}

function runPoison(m: Match): void {
  for (const p of living(m)) {
    if (!p.poison) continue;
    if ((p.items.get('antidote') ?? 0) > 0) {
      giveItem(p, 'antidote', -1);
      p.poison = null;
      notify(m, p, 'good', msg('notify.antidote_used'), { private: true, icon: 'bottle' });
      continue;
    }
    p.poison.dawns--;
    if (p.poison.dawns > 0) continue;
    const by = m.byId.get(p.poison.by) ?? null;
    record(m, 3, msg('timeline.kill_poison', { name: by?.name ?? '', target: p.name }), [p.id, ...(by ? [by.id] : [])], p.pos);
    kill(m, p, 'poison', by);
  }
}

/** Victims of pickpockets notice after a while, and in any case at breakfast. */
export function flushThefts(m: Match, all = false): void {
  if (m.thefts.length === 0) return;
  const due = m.thefts.filter((t) => all || t.noticeAt <= m.now);
  if (due.length === 0) return;
  m.thefts = m.thefts.filter((t) => !due.includes(t));
  for (const t of due) {
    const p = m.byId.get(t.victim);
    // It may have come back meanwhile, e.g. when the thief shows it at the trial.
    if (p && t.evidenceId && !p.evidence.has(t.evidenceId)) send(m, [p.id], 'evidence:lost', { id: t.evidenceId });
    if (p?.alive) notify(m, p, 'bad', msg('notify.robbed'), { private: true, icon: 'hand' });
  }
}

function startDiscussion(m: Match): void {
  enter(m, 'DISCUSSION', GATHERING_MS + seconds(m.settings.durations.discussion));
  openTrial(m);
  broadcastPhase(m);
  broadcastTrial(m);
}

/** Ends of a trial stage. The phase clock always shows the end of the current stage. */
function nextTrialStage(m: Match): void {
  const t = m.trial;
  if (!t) return;
  const d = m.settings.durations;
  const stage = (name: typeof t.stage, ms: number): void => {
    t.stage = name;
    t.stageEndsAt = m.now + ms;
    m.phaseEndsAt = t.stageEndsAt;
  };
  switch (t.stage) {
    case 'gathering':
      stage('discussion', seconds(d.discussion));
      break;
    case 'discussion':
      pickCandidates(m);
      if (t.candidates.length > 0) stage('defense', seconds(d.defense));
      else if (m.settings.voting.mandatory) return startVoting(m, seconds(d.voting));
      else {
        noTrialNeeded(m);
        return startResolution(m);
      }
      break;
    case 'defense':
      t.speakerIndex++;
      while (t.speakerIndex < t.candidates.length && !m.byId.get(t.candidates[t.speakerIndex] ?? '')?.alive) t.speakerIndex++;
      if (t.speakerIndex >= t.candidates.length) {
        t.candidates = t.candidates.filter((id) => m.byId.get(id)?.alive);
        if (t.candidates.length > 0) return startVoting(m, seconds(d.voting));
        noTrialNeeded(m);
        return startResolution(m);
      }
      stage('defense', seconds(d.defense));
      break;
    case 'voting':
      if (countVotes(m) === 'revote') {
        notify(m, m.players, 'event', msg('notify.revote'), { icon: 'gavel' });
        return startVoting(m, Math.max(10000, seconds(d.voting) / 2));
      }
      return startResolution(m);
    case 'last_words':
      executeSentence(m);
      stage('verdict', seconds(d.resolution));
      broadcastPlayers(m);
      break;
    case 'verdict':
      return endRound(m);
  }
  broadcastPhase(m);
  broadcastTrial(m);
}
function startVoting(m: Match, ms: number): void {
  enter(m, 'VOTING', ms);
  openVoting(m);
  if (m.trial) m.trial.stageEndsAt = m.phaseEndsAt;
  broadcastPhase(m);
  broadcastTrial(m);
}
function startResolution(m: Match): void {
  const t = m.trial;
  if (!t) return;
  const d = m.settings.durations;
  const words = t.condemned !== null && m.settings.voting.lastWords;
  // An uneventful trial needs only a moment to disperse.
  const ms = seconds(t.condemned !== null ? (words ? Math.max(8, Math.min(20, d.defense)) : d.resolution) : Math.min(6, d.resolution));
  enter(m, 'RESOLUTION', ms);
  t.stageEndsAt = m.phaseEndsAt;
  if (words) t.stage = 'last_words';
  else {
    executeSentence(m);
    broadcastPlayers(m);
  }
  broadcastPhase(m);
  broadcastTrial(m);
}

function endRound(m: Match): void {
  refreshTargets(m);
  onRoundEnd(m);
  advanceFunerals(m);
  const winners = checkVictory(m) ?? (m.round >= m.settings.rules.maxRounds ? decideByRounds(m) : null);
  if (winners) return finish(m, winners);
  startDay(m);
}

/** Called every tick. */
export function stepPhase(m: Match): void {
  if (m.finished) return;
  const trialClock = m.trial?.stageEndsAt;
  if (m.now < (trialClock ?? m.phaseEndsAt)) return;
  switch (m.phase) {
    case 'PREPARATION':
      return startDay(m);
    case 'DAY':
      return startNight(m);
    case 'NIGHT':
      return startDawn(m);
    case 'DAWN': {
      // The town gets to read the paper before the curtain falls.
      const winners = checkVictory(m);
      return winners ? finish(m, winners) : startDiscussion(m);
    }
    default:
      return nextTrialStage(m);
  }
}

const CURTAIN_MS = 2500;
/** Deaths and departures while the town is loose end the match at once, after a beat to take it in. */
export function stepVictory(m: Match): void {
  if (m.finished || (m.phase !== 'DAY' && m.phase !== 'NIGHT' && m.phase !== 'PREPARATION')) return;
  if (!m.winners) {
    m.winners = checkVictory(m);
    if (m.winners) m.curtainAt = m.now + CURTAIN_MS;
  }
  if (m.winners && m.now >= m.curtainAt) finish(m, m.winners);
}

export function finish(m: Match, winners: NonNullable<Match['winners']>): void {
  if (m.finished) return;
  m.winners = winners;
  closeEvents(m);
  if (m.trial) closeTrial(m);
  onFinish(m);
  for (const p of m.players) {
    cancelActivity(p);
    dropBody(m, p);
    p.publiclyDead = !p.alive;
    p.publicRole = true;
    p.frozen = true;
  }
  record(m, 3, winners.reason, [], m.map.trial.center);
  enter(m, 'FINISHED', 0);
  m.finished = true;
  m.result = buildResult(m);
  broadcastPlayers(m);
  broadcastPhase(m);
  send(m, allIds(m), 'game:result', m.result);
}
