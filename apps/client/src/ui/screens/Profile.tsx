import type { ProfileResponse } from '@deadwood/protocol';
import { FACTIONS, isShootout, type Msg } from '@deadwood/shared';
import { useCallback, useEffect, useState } from 'react';
import { formatDate, formatDay, formatNumber, t, tm } from '../../i18n';
import { toMsg } from '../../net';
import { useSession, useUi } from '../../state';
import { factionClass, FACTION_ICON } from '../colors';
import { allRoles, roleDef, roleIcon } from '../content';
import { Button, Empty, Failure, Icon, Loading, Portrait, Segmented } from '../kit';
import { useServices } from '../services';
import { MODE_ICON } from './CreateRoom';
import { Page, Wallet } from './Page';

function useProfile() {
  const { rest } = useServices();
  const setMe = useSession((s) => s.setMe);
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const p = await rest.profile();
      setData(p);
      setMe(p.me);
    } catch (e) {
      setError(toMsg(e));
    }
  }, [rest, setMe]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, load };
}
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

export function Meter({ value, goal, label }: { value: number; goal: number; label: string }) {
  return <span className="meter" role="progressbar" aria-label={label} aria-valuenow={Math.min(value, goal)} aria-valuemin={0} aria-valuemax={goal}><i style={{ width: `${Math.min(100, pct(value, goal))}%` }} /></span>;
}

export function ProfileScreen() {
  const { data, error, load } = useProfile();
  const go = useUi((s) => s.go);
  const [tab, setTab] = useState<'achievements' | 'history'>('achievements');
  return (
    <Page title={t('profile.title')} actions={<Wallet big />}>
      {error && !data ? <div className="paper"><Failure error={error} onRetry={() => void load()} /></div> : !data ? <div className="paper"><Loading /></div> : (
        <div className="profile">
          <aside className="paper dossier">
            <Portrait appearance={data.me.appearance} size={360} full className="dossier-photo" alt={data.me.displayName} />
            <h2>{data.me.displayName}</h2>
            <p className="muted">{data.me.isGuest ? t('profile.guest') : `@${data.me.username ?? ''}`}</p>
            <div className="xp"><b>{t('profile.level', { n: data.me.level })}</b><small>{t('profile.xp', { n: formatNumber(data.me.xp), max: formatNumber(data.me.xpForNext) })}</small><Meter value={data.me.xp} goal={data.me.xpForNext} label={t('profile.xpLabel')} /></div>
            <Button variant="ink" icon="hat" onClick={() => go('customize')}>{t('menu.customize')}</Button>
          </aside>
          <div className="profile-main">
            <section className="tallies">
              {([['matches', data.totals.matches], ['wins', data.totals.wins], ['losses', data.totals.losses], ['days', data.totals.daysSurvived]] as const).map(([k, n]) => (
                <div key={k} className="leather tally"><b>{formatNumber(n)}</b><span>{t(`profile.${k}`)}</span></div>
              ))}
              <button type="button" className="leather tally tally-link" onClick={() => go('stats')}><b><Icon name="chart" /></b><span>{t('profile.seeStats')}</span></button>
            </section>
            <section className="paper challenges">
              <h2>{t('profile.challenges')}</h2>
              {data.challenges.length === 0 ? <p className="muted">{t('profile.noChallenges')}</p> : (
                <ul>{data.challenges.map((c) => (
                  <li key={c.id} className={c.done ? 'done' : ''}><span>{tm(c.text)}</span><Meter value={c.progress} goal={c.goal} label={tm(c.text)} /><b className="num">{c.done ? <Icon name="check" label={t('profile.done')} /> : `${c.progress}/${c.goal}`}</b><span className="wallet"><Icon name="dollar" />{c.rewardDollars}</span></li>
                ))}</ul>
              )}
            </section>
            <section className="paper profile-tabs">
              <Segmented tabs label={t('profile.title')} value={tab} onChange={setTab} options={[{ value: 'achievements', label: t('profile.achievements') }, { value: 'history', label: t('profile.history') }]} />
              {tab === 'achievements' ? (
                <ul className="medals">{data.achievements.map((a) => (
                  <li key={a.id} className={a.unlockedAt ? 'got' : ''}><span className="medal"><Icon name={a.icon} fallback="medal" /></span><div><b>{t(a.nameKey)}</b><small>{t(a.descKey)}</small>{a.unlockedAt ? null : <Meter value={a.progress} goal={a.goal} label={t(a.nameKey)} />}</div><small className="num">{a.unlockedAt ? formatDay(a.unlockedAt) : `${formatNumber(a.progress)}/${formatNumber(a.goal)}`}</small></li>
                ))}</ul>
              ) : data.history.length === 0 ? <Empty icon="scroll" title={t('profile.noHistory')} text={t('profile.noHistory.text')} /> : (
                <ul className="history">{data.history.map((h) => (
                  <li key={h.matchId} className={isShootout(h.mode) ? '' : factionClass(roleDef(h.role).faction)}><Icon name={isShootout(h.mode) ? MODE_ICON[h.mode] : roleIcon(h.role)} size="1.8rem" /><div><b>{h.townName}</b><small>{t('profile.historyLine', { role: t(isShootout(h.mode) ? `mode.${h.mode}` : roleDef(h.role).nameKey), n: h.players })} · {t(h.survived ? 'profile.survived' : 'profile.died')}</small></div><span className={`stamp ${h.won ? 'stamp-won' : 'stamp-lost'}`}>{t(h.won ? 'profile.won' : 'profile.lost')}</span><small>{formatDate(h.playedAt)}</small></li>
                ))}</ul>
              )}
            </section>
          </div>
        </div>
      )}
    </Page>
  );
}

export function StatsScreen() {
  const { data, error, load } = useProfile();
  const played = new Map(data?.byRole.map((r) => [r.role, r]));
  const most = Math.max(1, ...(data?.byRole.map((r) => r.matches) ?? []));
  return (
    <Page title={t('stats.title')} back="profile">
      {error && !data ? <div className="paper"><Failure error={error} onRetry={() => void load()} /></div> : !data ? <div className="paper"><Loading /></div> : data.totals.matches === 0 ? (
        <div className="paper"><Empty icon="chart" title={t('stats.empty')} text={t('stats.empty.text')} /></div>
      ) : (
        <div className="stats">
          <section className="stat-factions">
            {FACTIONS.map((f) => {
              const row = data.byFaction.find((x) => x.faction === f) ?? { matches: 0, wins: 0 };
              const rate = pct(row.wins, row.matches);
              return (
                <article key={f} className={`paper stat-faction ${factionClass(f)}`}>
                  <Icon name={FACTION_ICON[f]} size="2.4rem" /><h2>{t(`faction.${f}.name`)}</h2>
                  <b className="stat-rate">{row.matches ? `${rate}%` : '–'}</b><small>{t('stats.record', { wins: row.wins, matches: row.matches })}</small>
                  <Meter value={row.wins} goal={Math.max(1, row.matches)} label={t('stats.rate')} />
                </article>
              );
            })}
          </section>
          <section className="paper stat-roles">
            <header><h2>{t('stats.byRole')}</h2><p className="legend"><i className="lg-win" />{t('profile.wins')}<i className="lg-loss" />{t('profile.losses')}</p></header>
            <ul>
              {[...allRoles()].sort((a, b) => (played.get(b.id)?.matches ?? 0) - (played.get(a.id)?.matches ?? 0)).map((r) => {
                const row = played.get(r.id);
                const m = row?.matches ?? 0;
                const w = row?.wins ?? 0;
                return (
                  <li key={r.id} className={`${factionClass(r.faction)} ${m ? '' : 'never'}`}>
                    <Icon name={roleIcon(r.id)} /><span className="stat-name">{t(r.nameKey)}</span>
                    <span className="stat-bar" role="img" aria-label={t('stats.record', { wins: w, matches: m })}><i className="win" style={{ width: `${(w / most) * 100}%` }} /><i className="loss" style={{ width: `${((m - w) / most) * 100}%` }} /></span>
                    <span className="num">{m ? t('stats.short', { wins: w, matches: m, pct: pct(w, m) }) : t('stats.never')}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </Page>
  );
}
