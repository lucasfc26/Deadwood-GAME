import type { Phase } from '@deadwood/shared';
import { useEffect, useRef } from 'react';
import { formatClock, t } from '../../i18n';
import { townClock, useMatch, useUi } from '../../state';
import { useSeats } from '../colors';
import { eventIcon } from '../content';
import { Brand, Icon, useServerNow } from '../kit';
import { sfx } from '../services';
import { useDuel } from './Shootout';

export const PHASE_ICON: Record<Phase, string> = {
  LOBBY: 'door', PREPARATION: 'scroll', DAY: 'sun', NIGHT: 'moon', DISCUSSION: 'chat', VOTING: 'ballot', RESOLUTION: 'gavel', FINISHED: 'flag',
};

export function PhasePlate() {
  const phase = useMatch((s) => s.phase);
  const trial = useMatch((s) => s.trial);
  const maxRounds = useMatch((s) => s.settings?.rules.maxRounds);
  const mode = useMatch((s) => s.settings?.mode);
  const duel = useDuel();
  const now = useServerNow(200);
  const ends = trial?.stageEndsAt ?? phase?.endsAt ?? 0;
  const left = Math.max(0, ends - now);
  const seconds = Math.ceil(left / 1000);
  const urgent = seconds <= 10 && (duel || (phase?.phase !== 'DAY' && phase?.phase !== 'NIGHT')) && phase?.phase !== 'FINISHED' && phase?.phase !== 'RESOLUTION';
  const last = useRef(seconds);
  useEffect(() => {
    if (urgent && seconds < last.current && seconds > 0 && seconds <= 5) sfx('heartbeat', 0.6);
    last.current = seconds;
  }, [seconds, urgent]);
  if (!phase) return null;
  // Day and night flow into each other: what matters is the hour, not a countdown.
  const roaming = !duel && (phase.phase === 'DAY' || phase.phase === 'NIGHT');
  const start = trial ? null : phase.startedAt;
  const progress = start === null ? null : Math.min(1, Math.max(0, (now - start) / Math.max(1, phase.endsAt - start)));
  return (
    <header className={`phase-plate phase-${phase.phase.toLowerCase()} ${urgent ? 'is-urgent' : ''}`}>
      <div className="phase-main">
        <span className="phase-icon"><Icon name={duel ? 'crosshair' : trial ? 'gavel' : PHASE_ICON[phase.phase]} /></span>
        <span className="phase-text"><b>{duel ? t(`mode.${mode}`) : trial ? t(`trial.stage.${trial.stage}`) : t(`phase.${phase.phase}`)}</b><small>{duel ? t(phase.phase === 'PREPARATION' ? 'duel.getReady' : 'duel.fight') : t('hud.round', { n: phase.round, max: maxRounds ?? '–' })}</small></span>
        {roaming ? <time className="phase-time town-clock" aria-label={t('hud.townClock', { time: townClock(phase, now) })}>{townClock(phase, now)}</time>
          : <time className="phase-time" role="timer" aria-label={t('hud.timeLeft', { time: formatClock(left) })}>{formatClock(left)}</time>}
      </div>
      {progress === null ? null : <span className="phase-progress" aria-hidden><i style={{ transform: `scaleX(${1 - progress})` }} /></span>}
      {duel || phase.missions.total === 0 ? null : <TownWork {...phase.missions} />}
      {duel ? null : <Heads />}
      {phase.events.length > 0 ? <div className="phase-events">{phase.events.map((e) => <span key={e.id} className="event-tag" title={t(`event.${e.id}.desc`)}><Icon name={eventIcon(e.id)} />{t(`event.${e.id}.name`)}<small>{formatClock(e.endsAt - now)}</small></span>)}</div> : null}
    </header>
  );
}

/** The whole town's missions: full, and the paper names the outlaws. */
function TownWork({ done, total }: { done: number; total: number }) {
  const reveal = useMatch((s) => s.settings?.missions.reveal);
  return (
    <div className="town-work" title={t(reveal ? 'hud.missions.reveal' : 'hud.missions.plain')}>
      <span className="meter" role="meter" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t('hud.missions')}><i style={{ width: `${(done / total) * 100}%` }} /></span>
      <small>{t('hud.missions')}<b className="num">{done}/{total}</b></small>
    </div>
  );
}

/** One brand per seat: who still breathes, at a glance. */
function Heads() {
  const players = useMatch((s) => s.players);
  const you = useMatch((s) => s.you);
  const seat = useSeats();
  const open = useUi((s) => s.togglePanel);
  const alive = players.filter((p) => p.alive).length;
  return (
    <button type="button" className="heads-row" onClick={() => open('info')} aria-label={t('hud.alive', { n: alive, max: players.length })}>
      {players.map((p) => {
        const s = seat(p.id);
        return <span key={p.id} className={`head ${p.alive ? '' : 'dead'} ${p.connected ? '' : 'off'} ${p.id === you ? 'you' : ''}`} style={{ '--seat': s?.color } as React.CSSProperties} title={p.name}>{p.alive ? <Brand seat={s?.index ?? 0} /> : <Icon name={p.cell ? 'handcuffs' : 'skull'} />}</span>;
      })}
    </button>
  );
}
