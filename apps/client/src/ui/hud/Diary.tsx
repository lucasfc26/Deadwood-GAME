import { useMemo, useState } from 'react';
import { t } from '../../i18n';
import { useMatch } from '../../state';
import { useSeats } from '../colors';
import { Brand, Empty } from '../kit';

/** Everything your eyes have caught, with the hour: what alibis are checked against. */
export function Diary() {
  const diary = useMatch((s) => s.diary);
  const players = useMatch((s) => s.players);
  const you = useMatch((s) => s.you);
  const seat = useSeats();
  const [who, setWho] = useState<string | null>(null);
  const days = useMemo(() => {
    const out = new Map<number, typeof diary[number][]>();
    for (const s of [...diary].reverse()) if (who === null || s.playerId === who) out.set(s.round, [...(out.get(s.round) ?? []), s]);
    return [...out];
  }, [diary, who]);
  if (diary.length === 0) return <Empty icon="witness" title={t('diary.empty')} text={t('diary.empty.text')} />;
  return (
    <>
      <p className="note">{t('diary.note')}</p>
      <div className="chips" role="radiogroup" aria-label={t('diary.filter')}>
        <button type="button" role="radio" aria-checked={who === null} className={`chip ${who === null ? 'on' : ''}`} onClick={() => setWho(null)}>{t('diary.everyone')}</button>
        {players.filter((p) => p.id !== you && diary.some((s) => s.playerId === p.id)).map((p) => <button key={p.id} type="button" role="radio" aria-checked={who === p.id} className={`chip ${who === p.id ? 'on' : ''}`} style={{ '--seat': seat(p.id)?.color } as React.CSSProperties} onClick={() => setWho(p.id)}><Brand seat={seat(p.id)?.index ?? 0} />{p.name}</button>)}
      </div>
      <div className="note-list diary">
        {days.map(([round, list]) => (
          <section key={round}><h3>{t('diary.day', { n: round })}</h3>
            <ul>{list.map((s, i) => { const x = seat(s.playerId); return <li key={i}><time>{s.from === s.to ? s.from : `${s.from}–${s.to}`}</time><b style={{ '--seat': x?.color } as React.CSSProperties}><Brand seat={x?.index ?? 0} />{x?.player.name ?? '?'}</b><span>{s.place ?? t('hud.streets')}</span></li>; })}</ul>
          </section>
        ))}
      </div>
    </>
  );
}
