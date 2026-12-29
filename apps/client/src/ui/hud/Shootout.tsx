import { BANDITS, GUN, SHERIFFS, isShootout, type GameMode } from '@deadwood/shared';
import { useEffect, useState } from 'react';
import { t, tm } from '../../i18n';
import { useMatch, useSettings } from '../../state';
import { useSeats } from '../colors';
import { Brand, Icon, useServerNow, useSignal } from '../kit';
import { useServices } from '../services';

export const teamName = (mode: GameMode, team: number): string =>
  mode === 'rescue' ? t(team === SHERIFFS ? 'team.sheriffs' : 'team.bandits') : t(`team.${team}`);
export const useDuel = (): boolean => useMatch((s) => s.settings !== null && isShootout(s.settings.mode));

function Lives({ n }: { n: number }) {
  return <span className="lives" aria-label={t('duel.lives', { n })}>{n > 5 ? <><Icon name="heart" /><b className="num">{n}</b></> : Array.from({ length: n }, (_, i) => <Icon key={i} name="heart" />)}{n === 0 ? <Icon name="skull" /> : null}</span>;
}

/** Bullets, reload and lives: everything the trigger finger needs to know. */
export function GunHud() {
  const { game } = useServices();
  const gun = useSignal(game.gun);
  const magazine = useMatch((s) => s.settings?.shootout.magazine ?? 6);
  const alive = useMatch((s) => s.self?.alive ?? false);
  const phase = useMatch((s) => s.phase?.phase);
  const lives = useMatch((s) => s.shootout?.state.scores.find((x) => x.id === s.you)?.lives ?? 0);
  const now = useServerNow(50);
  if (!gun || !alive || phase === 'FINISHED') return null;
  const reloading = gun.reloadUntil > now;
  const cooling = !reloading && gun.nextShotAt > now;
  const progress = reloading ? 1 - (gun.reloadUntil - now) / GUN.RELOAD_MS : cooling ? 1 - (gun.nextShotAt - now) / GUN.COOLDOWN_MS : 1;
  const state = reloading ? t('duel.reloading', { s: Math.ceil((gun.reloadUntil - now) / 1000) }) : cooling ? t('duel.cooling') : t('duel.ready');
  return (
    <section className={`gun ${reloading ? 'is-reloading' : cooling ? 'is-cooling' : 'is-ready'}`} aria-label={t('duel.gun')}>
      <Lives n={lives} />
      <span className="bullets" role="img" aria-label={t('duel.ammo', { n: gun.ammo, max: magazine })}>{Array.from({ length: magazine }, (_, i) => <i key={i} className={i < gun.ammo ? 'on' : ''} />)}</span>
      <span className="gun-state"><b>{state}</b><span className="gun-bar" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, progress))})` }} /></span></span>
      <span className="gun-keys"><kbd>R</kbd>{t('duel.reload')}</span>
    </section>
  );
}

/** Seconds until you are back on your feet, or the count before the first shot. */
export function Countdown() {
  const { game } = useServices();
  const gun = useSignal(game.gun);
  const phase = useMatch((s) => s.phase);
  const loading = useMatch((s) => s.loading);
  const alive = useMatch((s) => s.self?.alive ?? false);
  const lives = useMatch((s) => s.shootout?.state.scores.find((x) => x.id === s.you)?.lives ?? 0);
  const by = useMatch((s) => s.falls.findLast((f) => f.target === s.you)?.by ?? null);
  const seat = useSeats();
  const now = useServerNow(100);
  if (loading !== null || !alive || !phase) return null;
  if (phase.phase === 'PREPARATION') return <p className="countdown" role="status"><b>{Math.max(1, Math.ceil((phase.endsAt - now) / 1000))}</b><span>{t('duel.getReady')}</span></p>;
  if (!gun || gun.downUntil <= now) return null;
  const who = seat(by)?.player.name;
  return (
    <p className="countdown is-down" role="status">
      <b>{lives > 0 ? Math.ceil((gun.downUntil - now) / 1000) : <Icon name="skull" />}</b>
      <span>{who ? t('duel.shotBy', { name: who }) : t('duel.down')}<small>{lives > 0 ? t('duel.livesLeft', { n: lives }) : t('duel.noLives')}</small></span>
    </p>
  );
}

/** Goal, hostages and who is still standing. */
export function ScorePanel() {
  const shootout = useMatch((s) => s.shootout);
  const settings = useMatch((s) => s.settings);
  const players = useMatch((s) => s.players);
  const you = useMatch((s) => s.you);
  const objectives = useMatch((s) => s.self?.objectives);
  const seat = useSeats();
  if (!shootout || !settings) return null;
  const { scores, hostages } = shootout.state;
  const solo = settings.mode === 'bang' && settings.shootout.teams === 0;
  const mine = scores.find((s) => s.id === you)?.team;
  const teams = [...new Set(scores.map((s) => s.team))].sort((a, b) => Number(b === mine) - Number(a === mine) || a - b);
  const row = (id: string) => {
    const s = scores.find((x) => x.id === id)!;
    const p = seat(id);
    if (!p) return null;
    return (
      <li key={id} className={`${s.lives === 0 ? 'out' : ''} ${id === you ? 'you' : ''}`} style={{ '--seat': p.color } as React.CSSProperties}>
        <Brand seat={p.index} /><span className="score-name">{p.player.name}</span><Lives n={s.lives} /><b className="num" title={t('duel.kills')}>{s.kills}</b>
      </li>
    );
  };
  const best = (a: string, b: string) => { const x = scores.find((s) => s.id === a)!; const y = scores.find((s) => s.id === b)!; return Number(y.lives > 0) - Number(x.lives > 0) || y.kills - x.kills || y.lives - x.lives; };
  return (
    <section className="score" aria-label={t('duel.score')}>
      {objectives?.[0] ? <p className="score-goal"><Icon name="flag" />{objectives.length > 1 ? t('duel.eitherHostage') : tm(objectives[0].text)}</p> : null}
      {hostages.length > 0 ? (
        <ul className="hostages">{hostages.map((h) => <li key={h.id} className={`is-${h.alarm ? 'alarm' : h.state}`}><Icon name={h.state === 'safe' ? 'check' : h.state === 'held' && !h.alarm ? 'lock' : 'boot'} /><b>{shootout.hostages.find((x) => x.id === h.id)?.name}</b><small>{t(h.alarm ? 'duel.hostage.alarm' : `duel.hostage.${h.state}`)}</small></li>)}</ul>
      ) : null}
      {solo ? <ul className="score-list">{players.map((p) => p.id).sort(best).map(row)}</ul> : teams.map((team) => (
        <div key={team} className="score-team">
          <h3>{teamName(settings.mode, team)}{team === mine ? <small>{t('duel.yours')}</small> : null}</h3>
          <ul className="score-list">{scores.filter((s) => s.team === team).map((s) => s.id).sort(best).map(row)}</ul>
        </div>
      ))}
    </section>
  );
}

const FEED_MS = 6000;
export function KillFeed() {
  const falls = useMatch((s) => s.falls);
  const seat = useSeats();
  const [, tick] = useState(0);
  useEffect(() => {
    if (falls.length === 0) return;
    const id = setTimeout(() => tick((n) => n + 1), FEED_MS + 50);
    return () => clearTimeout(id);
  }, [falls]);
  const recent = falls.filter((f) => Date.now() - f.at < FEED_MS).slice(-5);
  return (
    <ul className="feed" role="log" aria-label={t('duel.feed')}>
      {recent.map((f) => {
        const a = seat(f.by);
        const b = seat(f.target);
        return b ? <li key={f.id}>{a ? <b style={{ color: a.color }}>{a.player.name}</b> : null}<Icon name={f.livesLeft === 0 ? 'skull' : 'crosshair'} label={t(f.livesLeft === 0 ? 'duel.eliminated' : 'duel.hit')} /><b style={{ color: b.color }}>{b.player.name}</b></li> : null;
      })}
    </ul>
  );
}

/** What to do right now, in one line. */
export function DuelCoach() {
  const on = useSettings((s) => s.tips);
  const phase = useMatch((s) => s.phase);
  const settings = useMatch((s) => s.settings);
  const you = useMatch((s) => s.you);
  const alive = useMatch((s) => s.self?.alive ?? false);
  const team = useMatch((s) => s.shootout?.state.scores.find((x) => x.id === s.you)?.team);
  const leading = useMatch((s) => s.shootout?.state.hostages.some((h) => h.by === s.you) ?? false);
  const now = useServerNow(500);
  if (!on || !alive || !phase || !settings || !you || phase.phase === 'FINISHED') return null;
  const early = phase.phase === 'PREPARATION' || now - phase.startedAt < 20_000;
  const key = leading ? 'escort' : early ? 'aim' : settings.mode !== 'rescue' ? null : team === BANDITS ? 'guard' : 'rescue';
  if (!key) return null;
  return <aside className="coach" role="status" aria-label={t('coach.label')}><Icon name={key === 'aim' ? 'crosshair' : key === 'guard' ? 'shield' : 'boot'} /><p><b>{t(`duel.tip.${key}`)}</b><small>{t(`duel.tip.${key}.why`)}</small></p></aside>;
}
