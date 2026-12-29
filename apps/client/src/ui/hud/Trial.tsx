import type { TrialState } from '@deadwood/protocol';
import { useEffect, useMemo, useState } from 'react';
import { formatClock, t } from '../../i18n';
import { useMatch, useUi } from '../../state';
import { factionClass, useSeats, type Seat } from '../colors';
import { roleDef, roleIcon } from '../content';
import { Brand, Button, Icon, Portrait, useBusy, useReducedMotion, useServerNow } from '../kit';
import { sfx, useServices } from '../services';

const STEPS: TrialState['stage'][] = ['gathering', 'discussion', 'defense', 'voting', 'verdict'];
const stepOf = (s: TrialState['stage']) => (s === 'last_words' ? 4 : STEPS.indexOf(s));

function VoterRow({ ids, label }: { ids: string[]; label: string }) {
  const seat = useSeats();
  if (ids.length === 0) return null;
  return <span className="voters" aria-label={label}>{ids.map((id) => { const s = seat(id); return s ? <span key={id} className="voter" title={s.player.name} style={{ '--seat': s.color } as React.CSSProperties}><Brand seat={s.index} /></span> : null; })}</span>;
}

/** The docket on the right: who is accused, who has the floor, where to vote. The plaza stays visible. */
export function TrialPanel() {
  const { game } = useServices();
  const trial = useMatch((s) => s.trial);
  const players = useMatch((s) => s.players);
  const you = useMatch((s) => s.you);
  const alive = useMatch((s) => s.self?.alive ?? false);
  const rules = useMatch((s) => s.settings?.voting);
  const evidence = useMatch((s) => s.evidence);
  const openPanel = useUi((s) => s.openPanel);
  const news = useMatch((s) => s.news);
  const openNews = useMatch((s) => s.openNews);
  const seat = useSeats();
  const now = useServerNow(250);
  const [busy, run] = useBusy();
  if (!trial || trial.stage === 'verdict') return null;
  const accusing = trial.stage === 'discussion' || trial.stage === 'gathering';
  const voting = trial.stage === 'voting';
  const speaking = trial.speaker === you && (trial.stage === 'defense' || trial.stage === 'last_words');
  const speaker = seat(trial.speaker);
  const accusers = (id: string) => trial.accusations.filter((a) => a.target === id).map((a) => a.by);
  const votersOf = (id: string | null) => Object.entries(trial.votes).filter(([, v]) => v === id).map(([k]) => k);
  const mine = new Set(trial.accusations.filter((a) => a.by === you).map((a) => a.target));
  const list = accusing ? players.filter((p) => p.alive) : trial.candidates.map((id) => players.find((p) => p.id === id)).filter((p) => p !== undefined);
  const vote = (id: string | null) => void run(async () => { if (await game.command('vote:cast', { targetId: id })) sfx('vote'); });
  const shared = evidence.filter((e) => e.sharedBy).length;
  return (
    <section className="trial leather" aria-label={t('trial.title')}>
      <header>
        <h2>{t('trial.title')}</h2>
        <ol className="trial-steps">{STEPS.map((s, i) => <li key={s} className={i === stepOf(trial.stage) ? 'on' : i < stepOf(trial.stage) ? 'past' : ''} aria-current={i === stepOf(trial.stage) ? 'step' : undefined}><span>{t(`trial.step.${s}`)}</span></li>)}</ol>
      </header>
      <p className="trial-lead">
        {trial.stage === 'defense' && speaker ? t(speaking ? 'trial.lead.yourDefense' : 'trial.lead.defense', { name: speaker.player.name })
          : trial.stage === 'last_words' && speaker ? t(speaking ? 'trial.lead.yourLast' : 'trial.lead.last_words', { name: speaker.player.name })
            : t(!alive ? 'trial.lead.dead' : trial.stage === 'gathering' ? `meeting.${trial.call.kind}` : `trial.lead.${trial.stage}`, { n: trial.accusationsLeft })}
      </p>
      <ul className={`docket ${accusing ? 'compact' : ''}`}>
        {list.map((p) => {
          const s = seat(p.id);
          const by = accusers(p.id);
          const votes = votersOf(p.id);
          return (
            <li key={p.id} className={`${trial.speaker === p.id ? 'speaking' : ''} ${voting && trial.myVote === p.id ? 'voted' : ''} ${by.length ? 'accused' : ''}`} style={{ '--seat': s?.color } as React.CSSProperties}>
              <Portrait appearance={p.appearance} size={128} />
              <div className="docket-text"><b><Brand seat={s?.index ?? 0} />{p.name}{p.id === you ? <em>{t('info.you')}</em> : null}</b>
                {by.length ? <small>{t('trial.accusedBy')}<VoterRow ids={by} label={t('trial.accusedBy')} /></small> : null}
                {votes.length ? <small>{t('trial.votes', { n: votes.length })}<VoterRow ids={votes} label={t('trial.votes', { n: votes.length })} /></small> : null}
              </div>
              {accusing && trial.stage === 'discussion' && alive && p.id !== you ? (
                mine.has(p.id) ? <span className="stamp stamp-lost">{t('trial.youAccused')}</span> : <Button size="sm" variant="primary" disabled={busy || trial.accusationsLeft <= 0} onClick={() => void run(() => game.command('trial:accuse', { targetId: p.id }))}>{t('trial.accuse')}</Button>
              ) : null}
              {voting && alive ? <Button size="sm" variant={trial.myVote === p.id ? 'brass' : 'primary'} sound={null} icon={trial.myVote === p.id ? 'check' : 'ballot'} disabled={busy || p.id === you} aria-pressed={trial.myVote === p.id} onClick={() => vote(p.id)}>{t(trial.myVote === p.id ? 'trial.voted' : 'trial.vote')}</Button> : null}
            </li>
          );
        })}
      </ul>
      {voting ? (
        <div className="trial-foot">
          <span className="urn"><Icon name="ballot" />{t('trial.cast', { n: trial.votesCast })}</span>
          {rules?.allowAbstain && alive ? <Button size="sm" variant={trial.myVote === null ? 'brass' : 'dark'} sound={null} aria-pressed={trial.myVote === null} disabled={busy} onClick={() => vote(null)}>{t(trial.myVote === null ? 'trial.abstained' : 'trial.abstain')}</Button> : null}
          <small>{t('trial.needed', { n: trial.votesNeeded })} {t(rules?.open ? 'trial.openVote' : 'trial.secretVote')}</small>
        </div>
      ) : (
        <div className="trial-foot">
          <Button size="sm" variant="dark" icon="notebook" onClick={() => openPanel('notebook')}>{t(shared ? 'trial.evidenceN' : alive ? 'trial.evidence' : 'trial.evidenceDead', { n: shared })}</Button>
          {news ? <Button size="sm" variant="dark" icon="paper" onClick={() => openNews(true)}>{t('trial.paper')}</Button> : null}
          {trial.stage === 'discussion' && alive ? <Button size="sm" variant={you !== null && trial.ready.includes(you) ? 'brass' : 'primary'} icon="check" busy={busy} disabled={you !== null && trial.ready.includes(you)} onClick={() => void run(() => game.command('trial:rest', {}))}>{t('trial.ready', { n: trial.ready.length, max: players.filter((p) => p.alive && p.connected).length })}</Button> : null}
          {speaking ? <Button size="sm" variant="brass" busy={busy} onClick={() => void run(() => game.command('trial:rest', {}))}>{t('trial.rest')}</Button> : null}
          <time>{formatClock(trial.stageEndsAt - now)}</time>
        </div>
      )}
    </section>
  );
}

/** Ballots are turned one by one, then the gavel falls. */
export function Verdict() {
  const trial = useMatch((s) => s.trial);
  const players = useMatch((s) => s.players);
  const seat = useSeats();
  const still = useReducedMotion();
  const verdict = trial?.stage === 'verdict' ? trial.verdict : null;
  const ballots = useMemo(() => {
    if (!verdict) return [];
    const named = Object.entries(trial?.votes ?? {});
    // With a secret ballot only the totals are known.
    if (named.length) return named.map(([by, to]) => ({ by: seat(by), to }));
    return Object.entries(verdict.tally).flatMap(([to, n]) => Array.from({ length: n }, () => ({ by: null as Seat | null, to: players.some((p) => p.id === to) ? to : null })));
  }, [verdict]); // eslint-disable-line react-hooks/exhaustive-deps -- a verdict never changes once announced
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!verdict) return;
    if (still) { setShown(ballots.length + 1); return; }
    setShown(0);
    const step = Math.min(420, 3000 / Math.max(1, ballots.length));
    const id = setInterval(() => setShown((n) => { if (n > ballots.length) { clearInterval(id); return n; } sfx(n === ballots.length ? 'gavel' : 'vote', 0.7); return n + 1; }), step);
    return () => clearInterval(id);
  }, [verdict, ballots, still]);
  if (!verdict || !trial) return null;
  const done = shown > ballots.length;
  const condemned = seat(verdict.condemned);
  const rows = [...new Set([...trial.candidates, ...ballots.map((b) => b.to).filter((x) => x !== null)])];
  const count = (id: string | null) => ballots.slice(0, shown).filter((b) => b.to === id);
  return (
    <div className="verdict-wrap" role="status" aria-live="assertive">
      <section className={`verdict paper ${done ? 'is-done' : ''} ${verdict.condemned ? 'guilty' : 'free'}`}>
        <h2>{t('trial.tally')}</h2>
        {ballots.length ? (
          <ul className="tally-rows">
            {[...rows, null].map((id) => {
              const s = seat(id);
              const got = count(id);
              if (id === null && !ballots.some((b) => b.to === null)) return null;
              return <li key={id ?? 'none'} className={done && id !== null && id === verdict.condemned ? 'worst' : ''}><span className="tally-name">{s ? <><Portrait appearance={s.player.appearance} size={96} />{s.player.name}</> : t('trial.abstentions')}</span><span className="tally-ballots">{got.map((b, i) => <i key={i} style={{ '--seat': b.by?.color ?? '#8a7354' } as React.CSSProperties} title={b.by?.player.name}>{b.by ? <Brand seat={b.by.index} /> : null}</i>)}</span><b>{got.length}</b></li>;
            })}
          </ul>
        ) : null}
        <div className="sentence" aria-hidden={!done}>
          <span className="stamp-big">{t(verdict.condemned ? 'trial.guilty' : 'trial.free')}</span>
          <p>{condemned ? t('trial.condemned', { name: condemned.player.name }) : t(`trial.reason.${verdict.reason}`)}</p>
          {verdict.role ? <p className={`sentence-role ${factionClass(roleDef(verdict.role).faction)}`}><Icon name={roleIcon(verdict.role)} />{t('trial.was', { role: t(roleDef(verdict.role).nameKey), faction: t(`faction.${roleDef(verdict.role).faction}.name`) })}</p> : verdict.condemned ? <p>{t('trial.noReveal')}</p> : null}
        </div>
      </section>
    </div>
  );
}
