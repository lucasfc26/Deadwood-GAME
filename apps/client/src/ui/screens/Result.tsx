import { useState } from 'react';
import { formatNumber, t, tm } from '../../i18n';
import { useMatch, useRoom, useUi } from '../../state';
import { factionClass, FACTION_ICON, useSeats } from '../colors';
import { roleDef, roleIcon } from '../content';
import { Brand, Button, Icon, Portrait, useBusy, useCountUp } from '../kit';
import { useServices } from '../services';
import { wornId } from '../wardrobe';
import { TruthScreen } from '../truth/TruthScreen';
import { Backdrop } from './Backdrop';
import { VictoryLayer } from './Flourish';
import '../styles/hud.css';
import '../styles/drama.css';

function Total({ icon, value, label }: { icon: string; value: number; label: string }) {
  const n = useCountUp(value);
  return <span className="total"><Icon name={icon} /><b>+{formatNumber(n)}</b><small>{label}</small></span>;
}

export default function ResultScreen() {
  const { game } = useServices();
  const result = useMatch((s) => s.result);
  const you = useMatch((s) => s.you);
  const room = useRoom((s) => s.room);
  const truth = useUi((s) => s.truth);
  const setTruth = useUi((s) => s.setTruth);
  const seat = useSeats();
  const [busy, run] = useBusy();
  const [open, setOpen] = useState<string | null>(null);
  if (!result) return <Backdrop />;
  if (truth) return <TruthScreen result={result} onClose={() => setTruth(false)} />;
  const mine = result.players.find((p) => p.id === you);
  const host = room?.hostId === you;
  const faction = result.winners.factions[0] ?? 'NEUTRAL';
  const names = result.players.filter((p) => result.winners.players.includes(p.id)).map((p) => p.name);
  const order = [...result.players].sort((a, b) => Number(b.won) - Number(a.won) || Number(b.survived) - Number(a.survived));
  return (
    <>
      <Backdrop time={faction === 'GANG' ? 'night' : 'dusk'} />
      {mine?.won && you ? <VictoryLayer victory={seat(you) ? wornId(seat(you)!.player.appearance, 'victory') : 'victory_cheer'} /> : null}
      <main className={`result ${factionClass(faction)}`}>
        <header className="result-head">
          <Icon name={FACTION_ICON[faction]} size="3.4rem" />
          <h1>{result.winners.factions.length ? t(`result.win.${faction}`) : t('result.win.none')}</h1>
          <p>{tm(result.winners.reason)}</p>
          {faction === 'NEUTRAL' && names.length ? <p className="result-names">{names.join(', ')}</p> : null}
        </header>
        <div className="result-body">
          {mine ? (
            <section className={`paper result-mine ${mine.won ? 'won' : 'lost'}`}>
              <span className="stamp-big">{t(mine.won ? 'result.youWon' : 'result.youLost')}</span>
              <div className="result-role"><Icon name={roleIcon(mine.role)} size="2.6rem" /><div><b>{t(roleDef(mine.role).nameKey)}</b><small>{t(`faction.${mine.faction}.name`)} · {t(mine.survived ? 'profile.survived' : 'profile.died')}</small></div></div>
              <ul className="objectives">{mine.objectives.map((o) => <li key={o.id} className={o.done ? 'done' : 'failed'}><Icon name={o.done ? 'check' : 'close'} /><span>{tm(o.text)}</span></li>)}</ul>
              <h3>{t('result.rewards')}</h3>
              <ul className="receipt">{mine.rewards.breakdown.map((b, i) => <li key={i}><span>{tm(b.text)}</span><i /><b>{b.dollars ? `$${b.dollars}` : ''}</b><b>{b.xp ? t('result.xp', { n: b.xp }) : ''}</b></li>)}</ul>
              <div className="totals"><Total icon="dollar" value={mine.rewards.dollars} label={t('result.dollars')} /><Total icon="sheriff" value={mine.rewards.xp} label={t('result.xpLabel')} /></div>
            </section>
          ) : null}
          <section className="paper result-table">
            <h2>{t('result.everyone')}</h2>
            <ul>
              {order.map((p) => {
                const s = seat(p.id);
                const goals = p.objectives.filter((o) => o.kind === 'role');
                return (
                  <li key={p.id} className={`${factionClass(p.faction)} ${p.won ? 'won' : ''} ${p.id === you ? 'you' : ''}`} style={{ '--seat': s?.color } as React.CSSProperties}>
                    <button type="button" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                      {s ? <Portrait appearance={s.player.appearance} size={128} /> : null}
                      <span className="rt-name"><b>{s ? <Brand seat={s.index} /> : null}{p.name}</b><small>{t(p.survived ? 'profile.survived' : 'profile.died')}</small></span>
                      <span className="role-tag"><Icon name={roleIcon(p.role)} />{t(roleDef(p.role).nameKey)}</span>
                      {p.won ? <span className="stamp stamp-won">{t('profile.won')}</span> : <span className="stamp stamp-lost">{t('profile.lost')}</span>}
                      <Icon name={open === p.id ? 'up' : 'down'} size="1rem" />
                    </button>
                    {open === p.id ? <div className="rt-more"><p>{t(roleDef(p.role).descKey)}</p><ul className="objectives">{goals.map((o) => <li key={o.id} className={o.done ? 'done' : 'failed'}><Icon name={o.done ? 'check' : 'close'} /><span>{tm(o.text)}</span></li>)}</ul></div> : null}
                  </li>
                );
              })}
            </ul>
            <p className="seed" title={t('result.seedHint')}>{t('result.seed')} <code>{result.secretSeed}</code></p>
          </section>
          <aside className="result-side">
            <button type="button" className="truth-door" onClick={() => setTruth(true)}>
              <span className="truth-door-map" aria-hidden><svg viewBox="0 0 220 110"><path d="M110 4 214 55 110 106 6 55Z" /><path className="r1" d="M40 55 80 38l24 12 38-20 32 22" /><path className="r2" d="M60 72l34-14 26 14 30-16" /><path className="r3" d="M100 92l-8-20 34-18-14-18" /><path className="x" d="m120 66 10 6m0-6-10 6" /></svg></span>
              <b>{t('truth.title')}</b><span>{t('truth.teaser')}</span>
            </button>
            {host ? <Button size="lg" variant="brass" busy={busy} onClick={() => void run(() => game.command('room:rematch', {}))}>{t('result.rematch')}</Button> : room ? <p className="leather wait"><Icon name="hourglass" />{t('result.waitHost')}</p> : null}
            <Button variant="dark" icon="exit" onClick={() => void game.leaveRoom()}>{t('hud.leave')}</Button>
          </aside>
        </div>
      </main>
    </>
  );
}
