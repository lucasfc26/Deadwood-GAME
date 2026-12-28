import { t, tm } from '../../i18n';
import { useMatch } from '../../state';
import { factionClass, useSeats } from '../colors';
import { roleDef, roleIcon } from '../content';
import { Button, Icon, Modal, Portrait } from '../kit';
import { cutFor, Vignette } from './Vignette';

/** The morning paper. Written by the server; the press, the woodcuts and the layout are ours. */
export function Dawn() {
  const dawn = useMatch((s) => s.dawn);
  const open = useMatch((s) => s.dawnOpen);
  const setOpen = useMatch((s) => s.openDawn);
  const seat = useSeats();
  if (!dawn || !open) return null;
  const [lead, ...rest] = dawn.articles;
  // The shop owns each woodcut once: a second story on the same subject runs as plain text.
  const cuts = dawn.articles.map((a) => cutFor(a.illustration, a.tone));
  return (
    <Modal title={dawn.paperName} onClose={() => setOpen(false)} className="gazette" hideHeader>
      <header className="gazette-head">
        <small>{t('dawn.edition', { n: dawn.round })}</small><h2>{dawn.paperName}</h2><small>{t('dawn.price')}</small>
      </header>
      <h3 className="headline">{tm(dawn.headline)}</h3>
      <div className="gazette-body">
        {lead ? <article className="lead-story"><Vignette illustration={lead.illustration} tone={lead.tone} /><p>{tm(lead.text)}</p></article> : null}
        {rest.map((a, i) => <article key={i}>{cuts.indexOf(cuts[i + 1] ?? '') === i + 1 ? <Vignette illustration={a.illustration} tone={a.tone} /> : null}<p>{tm(a.text)}</p></article>)}
        {dawn.deaths.length > 0 ? (
          <section className="obituary"><h4>{t('dawn.obituary')}</h4>
            {dawn.deaths.map((d) => { const s = seat(d.playerId); return s ? <div key={d.playerId}><Portrait appearance={s.player.appearance} size={128} /><p><b>{s.player.name}</b><small>{d.placeName ? t('dawn.foundAt', { place: d.placeName }) : t('dawn.notFound')}</small>{d.role ? <small className={`role-tag ${factionClass(roleDef(d.role).faction)}`}><Icon name={roleIcon(d.role)} />{t(roleDef(d.role).nameKey)}</small> : null}</p></div> : null; })}
          </section>
        ) : null}
      </div>
      <div className="row center"><Button variant="ink" onClick={() => setOpen(false)} data-autofocus>{t('dawn.close')}</Button></div>
    </Modal>
  );
}
