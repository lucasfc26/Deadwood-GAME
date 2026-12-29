import type { GameResult } from '@deadwood/protocol';
import { t, tm } from '../../i18n';
import { useMatch, useRoom } from '../../state';
import { useSeats } from '../colors';
import { teamName } from '../hud/Shootout';
import { Brand, Button, Icon, Portrait, useBusy } from '../kit';
import { useServices } from '../services';
import { wornId } from '../wardrobe';
import { Backdrop } from './Backdrop';
import { VictoryLayer } from './Flourish';
import { MODE_ICON } from './CreateRoom';
import { Total } from './Total';

/** End of a shootout: there are no secrets to reveal, only a board to argue about. */
export function DuelResult({ result, duel }: { result: GameResult; duel: NonNullable<GameResult['shootout']> }) {
  const { game } = useServices();
  const you = useMatch((s) => s.you);
  const room = useRoom((s) => s.room);
  const seat = useSeats();
  const [busy, run] = useBusy();
  const mine = result.players.find((p) => p.id === you);
  const me = seat(you);
  const solo = duel.teams === 0;
  const order = [...duel.scores].sort((a, b) => Number(b.team === duel.winner) - Number(a.team === duel.winner) || a.team - b.team || b.kills - a.kills);
  if (solo) order.sort((a, b) => Number(b.team === duel.winner) - Number(a.team === duel.winner) || b.lives - a.lives || b.kills - a.kills);
  return (
    <>
      <Backdrop time="dusk" />
      {mine?.won && me ? <VictoryLayer victory={wornId(me.player.appearance, 'victory')} /> : null}
      <main className="result f-neutral">
        <header className="result-head">
          <Icon name={MODE_ICON[duel.mode]} size="3.4rem" />
          <h1>{duel.winner === null ? t('duel.draw') : mine?.won ? t('result.youWon') : t('result.youLost')}</h1>
          <p>{tm(result.winners.reason)}</p>
        </header>
        <div className="result-body">
          {mine ? (
            <section className={`paper result-mine ${mine.won ? 'won' : 'lost'}`}>
              <h3>{t('result.rewards')}</h3>
              <ul className="receipt">{mine.rewards.breakdown.map((b, i) => <li key={i}><span>{tm(b.text)}</span><i /><b>{b.dollars ? `$${b.dollars}` : ''}</b><b>{b.xp ? t('result.xp', { n: b.xp }) : ''}</b></li>)}</ul>
              <div className="totals"><Total icon="dollar" value={mine.rewards.dollars} label={t('result.dollars')} /><Total icon="sheriff" value={mine.rewards.xp} label={t('result.xpLabel')} /></div>
              <p className="muted">{t('duel.payNote')}</p>
            </section>
          ) : null}
          <section className="paper result-table">
            <h2>{t('duel.score')}</h2>
            <table className="duel-table">
              <thead><tr><th>{t('rooms.col.players')}</th>{solo ? null : <th>{t('duel.team')}</th>}<th>{t('duel.kills')}</th><th>{t('duel.falls')}</th><th>{t('duel.livesCol')}</th></tr></thead>
              <tbody>
                {order.map((s) => {
                  const p = seat(s.id);
                  const name = result.players.find((x) => x.id === s.id)?.name ?? '';
                  return (
                    <tr key={s.id} className={`${s.team === duel.winner ? 'won' : ''} ${s.id === you ? 'you' : ''}`} style={{ '--seat': p?.color } as React.CSSProperties}>
                      <td><span className="duel-who">{p ? <Portrait appearance={p.player.appearance} size={96} /> : null}{p ? <Brand seat={p.index} /> : null}<b>{name}</b></span></td>
                      {solo ? null : <td>{teamName(duel.mode, s.team)}</td>}<td className="num">{s.kills}</td><td className="num">{s.falls}</td><td className="num">{s.lives}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <aside className="result-side">
            {room?.hostId === you ? <Button size="lg" variant="brass" busy={busy} onClick={() => void run(() => game.command('room:rematch', {}))}>{t('result.rematch')}</Button> : room ? <p className="leather wait"><Icon name="hourglass" />{t('result.waitHost')}</p> : null}
            <Button variant="dark" icon="exit" onClick={() => void game.leaveRoom()}>{t('hud.leave')}</Button>
          </aside>
        </div>
      </main>
    </>
  );
}
