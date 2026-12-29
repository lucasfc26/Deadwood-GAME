import { WEATHERS, type Phase } from '@deadwood/shared';
import { allIds, credit, giveItem, living, msg, notify, record, send } from './core.js';
import { advanceFunerals, cancelActivity, dropBody, kill } from './bodies.js';
import { endCrisis } from './crisis.js';
import { reportTail } from './effects/info.js';
import { assignErrands, missionsComplete } from './errands.js';
import { closeEvents, forecastEvent, scheduleEvent, shiftEvents } from './events.js';
import { bountyClue, onFinish, onRoundEnd, refreshTargets } from './goals.js';
import { publishNews } from './newspaper.js';
import { phaseInfo, publicPlayers } from './payloads.js';
import { buildResult } from './rewards.js';
import type { Match, MeetingCall, NewsFacts } from './state.js';
import {
  GATHERING_MS, broadcastTrial, closeTrial, countVotes, executeSentence, noTrialNeeded, openTrial, openVoting, pickCandidates,
} from './trial.js';
import { checkVictory, decideByRounds } from './victory.js';

/**
 * The state machine. The town is loose day and night, one after the other without a pause; only a meeting stops the
 * clock, and afterwards everything goes on from the very same moment.
 */

/** Nobody is stabbed on the steps of the court. */
const TRUCE_MS = 12000;

export const noNews = (since: number): NewsFacts => ({ since, shots: [], struggles: [], burgled: [], deaths: [], windows: [], crises: [] });

export const broadcastPhase = (m: Match): void => {
  m.phaseDirty = false;
  send(m, allIds(m), 'game:phase', phaseInfo(m));
};
export const broadcastPlayers = (m: Match): void => send(m, allIds(m), 'game:players', publicPlayers(m));

function enter(m: Match, phase: Phase, ms: number): void {
  const t = m.now - m.start;
  const open = m.phasesLog.at(-1);
  if (open) open.to = t;
  m.phase = phase;
  m.phaseStartedAt = m.now;
  m.phaseEndsAt = m.now + ms;
  m.phasesLog.push({ phase, round: Math.max(1, m.round), from: t, to: t + ms });
  for (const p of m.players) {
    p.selfDirty = true;
    p.witnessed = 0;
  }
}
const seconds = (s: number): number => s * 1000;

export function startPreparation(m: Match): void {
  assignErrands(m);
  enter(m, 'PREPARATION', seconds(m.settings.durations.preparation));
}

function rollForecast(m: Match, phase: 'DAY' | 'NIGHT', round: number): void {
  m.forecast = { weather: m.rng.events.weighted(WEATHERS, (w) => (w === 'clear' ? 5 : w === 'windy' ? 3 : 2)), event: forecastEvent(m, phase, round) };
}
function setWeather(m: Match): void {
  if (m.crisis?.kind === 'storm') m.crisis.weather = m.forecast.weather;
  else m.weather = m.forecast.weather;
}

function startDay(m: Match): void {
  if (m.round > 0) onRoundEnd(m);
  m.round++;
  if (m.round > m.settings.rules.maxRounds) {
    m.round--;
    return finish(m, checkVictory(m) ?? decideByRounds(m));
  }
  closeEvents(m);
  enter(m, 'DAY', seconds(m.settings.durations.day));
  setWeather(m);
  m.medicineStock = 1 + Math.floor(m.players.length / 6);
  for (const [id, until] of m.burgled) if (until < m.round) m.burgled.delete(id);
  for (const p of living(m)) if ((p.items.get('lantern') ?? 0) > 0 && m.round > 1) giveItem(p, 'lantern', -1);
  scheduleEvent(m, m.forecast.event);
  rollForecast(m, 'NIGHT', m.round);
  if (m.round > 1) notify(m, m.players, 'event', msg('notify.sunrise', { day: m.round }), { icon: 'sun' });
  if (m.round === 1) openTown(m);
  for (const p of living(m)) if (p.role.win.type === 'capture_target') bountyClue(m, p, m.round - 1);
}

/** The gang needs a while to sharpen its knives, and the bell-ringer to find the rope. */
const FIRST_SABOTAGE_MS = 25000;
const FIRST_TRAP_MS = 15000;
function openTown(m: Match): void {
  for (const p of m.players) {
    for (const a of p.abilities) a.readyAt = m.now + a.def.warmupMs;
    p.trapReadyAt = m.now + FIRST_TRAP_MS;
    p.selfDirty = true;
  }
  m.sabotageReadyAt = m.now + FIRST_SABOTAGE_MS;
  m.bellReadyAt = m.now + seconds(m.settings.meetings.cooldown);
}

function startNight(m: Match): void {
  closeEvents(m);
  enter(m, 'NIGHT', seconds(m.settings.durations.night));
  m.shapeIds.clear();
  setWeather(m);
  scheduleEvent(m, m.forecast.event);
  rollForecast(m, 'DAY', m.round + 1);
  notify(m, m.players, 'event', msg('notify.sunset'), { icon: 'moon' });
}

/** Once a second: whatever was only meant to last a while. */
export function stepTimers(m: Match): void {
  for (const p of m.players) {
    if (p.poison && m.now >= p.poison.diesAt && p.alive) poisonKills(m, p);
    if (p.protections.some((x) => x.until <= m.now || x.charges <= 0)) {
      p.protections = p.protections.filter((x) => x.until > m.now && x.charges > 0);
      p.selfDirty = true;
    }
    if (p.framed && p.framed.until <= m.now) p.framed = null;
    if (p.blessing && p.blessing.until <= m.now) {
      const { by, triggered } = p.blessing;
      const priest = m.byId.get(by);
      if (triggered && priest) {
        credit(priest, 'ability_success');
        if (priest.alive) notify(m, priest, 'mystery', msg('notify.blessing_held', { name: p.name }), { private: true, icon: 'cross' });
      }
      p.blessing = null;
      p.selfDirty = true;
    }
    if (p.tailing && p.tailing.until <= m.now) reportTail(m, p);
  }
}

function poisonKills(m: Match, p: Match['players'][number]): void {
  const by = p.poison ? (m.byId.get(p.poison.by) ?? null) : null;
  if ((p.items.get('antidote') ?? 0) > 0) {
    giveItem(p, 'antidote', -1);
    p.poison = null;
    return notify(m, p, 'good', msg('notify.antidote_used'), { private: true, icon: 'bottle' });
  }
  record(m, 3, msg('timeline.kill_poison', { name: by?.name ?? '', target: p.name }), [p.id, ...(by ? [by.id] : [])], p.pos);
  kill(m, p, 'poison', by);
}

/** Victims of pickpockets notice after a while, and in any case when they are asked to turn out their pockets. */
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

/** Everybody to the court, now. Whoever has died since the last time is missed at the roll call. */
export function callMeeting(m: Match, call: MeetingCall): void {
  if (m.phase !== 'DAY' && m.phase !== 'NIGHT') return;
  endCrisis(m, 'meeting');
  m.paused = { at: m.now, phase: m.phase, startedAt: m.phaseStartedAt, endsAt: m.phaseEndsAt };
  flushThefts(m, true);
  for (const p of m.players) {
    if (p.alive || p.publiclyDead) continue;
    p.publiclyDead = true;
    p.publicRole ||= m.settings.rules.revealRoleOnDeath;
  }
  enter(m, 'DISCUSSION', GATHERING_MS + seconds(m.settings.durations.discussion));
  openTrial(m, call);
  // The clock shows the end of the current stage.
  m.phaseEndsAt = m.trial?.stageEndsAt ?? m.phaseEndsAt;
  broadcastPlayers(m);
  broadcastPhase(m);
  broadcastTrial(m);
  publishNews(m, call.kind);
  m.news = noNews(m.now - m.start);
}

/** Back to the street. Every clock that was running picks up where it stopped. */
function endMeeting(m: Match): void {
  refreshTargets(m);
  advanceFunerals(m);
  const winners = checkVictory(m);
  if (winners) return finish(m, winners);
  const was = m.paused;
  if (!was) return;
  const ms = m.now - was.at;
  closeTrial(m);
  enter(m, was.phase, was.endsAt - was.at);
  m.paused = null;
  // The phase began that long ago, as far as its clock is concerned.
  m.phaseStartedAt = was.startedAt + ms;
  m.phaseEndsAt = was.endsAt + ms;
  shiftClocks(m, ms);
  m.bellReadyAt = m.now + seconds(m.settings.meetings.cooldown);
  m.sabotageReadyAt = Math.max(m.sabotageReadyAt, m.now + TRUCE_MS);
  broadcastPhase(m);
}
function shiftClocks(m: Match, ms: number): void {
  for (const p of m.players) {
    for (const a of p.abilities) {
      a.readyAt += ms;
      if (a.def.warmupMs > 0) a.readyAt = Math.max(a.readyAt, m.now + TRUCE_MS);
    }
    for (const x of p.protections) x.until += ms;
    if (p.blessing) p.blessing.until += ms;
    if (p.framed) p.framed.until += ms;
    if (p.poison) p.poison.diesAt += ms;
    if (p.tailing) p.tailing.until += ms;
    p.trapReadyAt += ms;
  }
  for (const q of m.queue) q.dueAt += ms;
  for (const t of m.traps) t.armedAt += ms;
  for (const f of m.footprints) f.bornAt += ms;
  m.sabotageReadyAt += ms;
  shiftEvents(m, ms);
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
      // Named by the paper: there is nothing left to discuss.
      if (t.call.kind === 'exposed') {
        t.candidates = living(m).filter((p) => p.faction === 'GANG').map((p) => p.id);
        return startVoting(m, seconds(d.voting));
      }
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
      return endMeeting(m);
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

/** Called every tick. */
export function stepPhase(m: Match): void {
  if (m.finished) return;
  if (!m.trial && !m.exposed && !m.winners && m.settings.missions.reveal && (m.phase === 'DAY' || m.phase === 'NIGHT') && missionsComplete(m)) return expose(m);
  if (m.now < (m.trial?.stageEndsAt ?? m.phaseEndsAt)) return;
  switch (m.phase) {
    case 'PREPARATION':
    case 'NIGHT':
      startDay(m);
      break;
    case 'DAY':
      startNight(m);
      break;
    default:
      return nextTrialStage(m);
  }
  if (!m.finished) broadcastPhase(m);
}

/** The town has done all its work, and somebody at the paper has put two and two together. */
function expose(m: Match): void {
  m.exposed = true;
  const gang = living(m).filter((p) => p.faction === 'GANG');
  if (gang.length === 0) return;
  for (const p of gang) p.publicRole = true;
  record(m, 3, msg('timeline.exposed'), gang.map((p) => p.id), m.map.plaza);
  callMeeting(m, { kind: 'exposed', by: null });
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
  if (!m.ruined) onFinish(m);
  for (const p of m.players) {
    cancelActivity(p);
    dropBody(m, p);
    p.publiclyDead = !p.alive;
    p.publicRole = true;
    p.frozen = true;
  }
  record(m, 3, winners.reason, [], m.map.plaza);
  enter(m, 'FINISHED', 0);
  m.finished = true;
  m.result = buildResult(m);
  broadcastPlayers(m);
  broadcastPhase(m);
  send(m, allIds(m), 'game:result', m.result);
}
