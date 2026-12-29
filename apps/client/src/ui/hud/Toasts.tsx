import { useEffect, useRef, useState } from 'react';
import { tm, t } from '../../i18n';
import { useMatch, type Toast } from '../../state';
import { Icon, IconButton } from '../kit';

const TTL = { public: 7000, private: 14000 };
const TONE_ICON = { info: 'info', good: 'check', bad: 'warning', mystery: 'witness', event: 'bell' } as const;

/** Public news as slim strips; private findings as telegrams that stay longer and can be dismissed. */
export function Toasts() {
  const log = useMatch((s) => s.log);
  // The ballots are being turned over: news of the verdict would spoil the count
  const counting = useMatch((s) => s.trial?.stage === 'verdict');
  const [live, setLive] = useState<Toast[]>([]);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const now = Date.now();
    const fresh = log.filter((n) => !seen.current.has(n.id) && now - n.at < TTL.public);
    log.forEach((n) => seen.current.add(n.id));
    if (fresh.length) setLive((l) => [...l, ...fresh].slice(-5));
  }, [log]);
  useEffect(() => {
    if (live.length === 0) return;
    const id = setInterval(() => {
      const now = Date.now();
      setLive((l) => { const kept = l.filter((n) => now - n.at < (n.private ? TTL.private : TTL.public)); return kept.length === l.length ? l : kept; });
    }, 500);
    return () => clearInterval(id);
  }, [live.length]);
  if (counting) return null;
  return (
    <div className="toasts" role="log" aria-live="polite" aria-label={t('hud.news')}>
      {live.map((n) => n.private ? (
        <article key={n.id} className={`telegram tone-${n.tone}`}>
          <header><Icon name={n.icon ?? 'scroll'} /><b>{t('hud.private')}{n.clock ? <time> · {n.clock}</time> : null}</b><IconButton icon="close" label={t('common.dismiss')} tip="left" sound="ui_close" onClick={() => setLive((l) => l.filter((x) => x.id !== n.id))} /></header>
          <p>{tm(n.text)}</p>
        </article>
      ) : (
        <p key={n.id} className={`toast tone-${n.tone}`}><Icon name={n.icon ?? TONE_ICON[n.tone]} /><span>{tm(n.text)}</span></p>
      ))}
    </div>
  );
}
