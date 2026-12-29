import { t, tm } from '../../i18n';
import { useMatch } from '../../state';
import { factionClass, useSeats } from '../colors';
import { roleDef, roleIcon } from '../content';
import { Button, Icon, Modal, Portrait } from '../kit';
import { cutFor, Vignette } from './Vignette';

type Death = NonNullable<ReturnType<typeof useMatch.getState>['news']>['deaths'][number];
/** Where and between which hours, as far as anybody can tell. */
const whenOf = (d: Death): string => (!d.placeName ? t('news.notFound') : d.from ? t('news.foundWhen', { place: d.placeName, from: d.from, to: d.to }) : t('news.foundAt', { place: d.placeName }));

function Dead({ d }: { d: Death }) {
  const s = useSeats()(d.playerId);
  if (!s) return null;
  return (
    <div className="dead-card"><Portrait appearance={s.player.appearance} size={128} />
      <p><b>{s.player.name}</b><small>{whenOf(d)}</small>{d.role ? <small className={`role-tag ${factionClass(roleDef(d.role).faction)}`}><Icon name={roleIcon(d.role)} />{t(roleDef(d.role).nameKey)}</small> : null}</p>
    </div>
  );
}

/** Extra edition printed for every meeting. Written by the server; the press, the woodcuts and the layout are ours. */
export function NewsPaper() {
  const news = useMatch((s) => s.news);
  const open = useMatch((s) => s.newsOpen);
  const setOpen = useMatch((s) => s.openNews);
  if (!news || !open) return null;
  const [lead, ...rest] = news.articles;
  // The shop owns each woodcut once: a second story on the same subject runs as plain text.
  const cuts = news.articles.map((a) => cutFor(a.illustration, a.tone));
  return (
    <Modal title={news.paperName} onClose={() => setOpen(false)} className="gazette" hideHeader>
      <header className="gazette-head">
        <small>{t('news.edition', { n: news.round, clock: news.clock })}</small><h2>{news.paperName}</h2><small>{t('news.price')}</small>
      </header>
      <h3 className="headline">{tm(news.headline)}</h3>
      <div className="gazette-body">
        {lead ? <article className="lead-story"><Vignette illustration={lead.illustration} tone={lead.tone} /><p>{tm(lead.text)}</p></article> : null}
        {rest.map((a, i) => <article key={i}>{cuts.indexOf(cuts[i + 1] ?? '') === i + 1 ? <Vignette illustration={a.illustration} tone={a.tone} /> : null}<p>{tm(a.text)}</p></article>)}
        {news.deaths.length > 0 ? <section className="obituary"><h4>{t('news.obituary')}</h4>{news.deaths.map((d) => <Dead key={d.playerId} d={d} />)}</section> : null}
      </div>
      <div className="row center"><Button variant="ink" onClick={() => setOpen(false)} data-autofocus>{t('news.close')}</Button></div>
    </Modal>
  );
}

const CALL_ICON = { body: 'skull', bell: 'bell', exposed: 'wanted' } as const;

/** Who called the town together and why, while everybody walks into the sheriff's office. It leaves before accusations open. */
export function MeetingSplash() {
  const trial = useMatch((s) => s.trial);
  const news = useMatch((s) => s.news);
  const seat = useSeats();
  if (trial?.stage !== 'gathering') return null;
  const { kind, by } = trial.call;
  const caller = seat(by);
  const deaths = news?.deaths ?? [];
  const named = news?.outlaws ?? [];
  return (
    <section className={`meeting meeting-${kind}`} role="alert">
      <Icon name={CALL_ICON[kind]} size="3.4rem" />
      <h2>{t(`meeting.${kind}`)}</h2>
      <p>{caller ? t(`meeting.${kind}.by`, { name: caller.player.name }) : t(`meeting.${kind}.why`)}</p>
      {named.length > 0 ? <ul className="meeting-named">{named.map((id) => { const s = seat(id); return s ? <li key={id}><Portrait appearance={s.player.appearance} size={128} /><b>{s.player.name}</b></li> : null; })}</ul> : null}
      {deaths.length > 0 ? <div className="meeting-dead">{deaths.map((d) => <Dead key={d.playerId} d={d} />)}</div> : kind === 'bell' ? <p className="muted">{t('meeting.nobodyDead')}</p> : null}
    </section>
  );
}
