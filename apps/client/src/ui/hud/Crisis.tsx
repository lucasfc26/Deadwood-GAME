import type { CrisisState } from '@deadwood/protocol';
import type { SabotageId } from '@deadwood/shared';
import { useEffect, useRef, useState } from 'react';
import { formatClock, t, tError } from '../../i18n';
import { useMatch } from '../../state';
import { Button, Icon, useBusy, useEscape, useServerNow, useSignal } from '../kit';
import { sfx, useServices } from '../services';
import { isTyping } from './AbilityBar';

export const TROUBLE_ICON: Record<SabotageId, string> = { fire: 'fire', storm: 'snow', leak: 'bucket', lights: 'lamp_off', trap: 'trap' };

const roaming = (phase: string | undefined): boolean => phase === 'DAY' || phase === 'NIGHT';

/** What is about to destroy the town, how long is left and what is still to be done. */
export function CrisisBanner() {
  const crisis = useMatch((s) => s.phase?.crisis ?? null);
  const now = useServerNow(200);
  const last = useRef(0);
  const warning = crisis?.kind === 'storm' && now < crisis.strikesAt;
  const left = crisis ? Math.max(0, (warning ? crisis.strikesAt : crisis.endsAt) - now) : 0;
  const seconds = Math.ceil(left / 1000);
  const deadly = crisis !== null && crisis.kind !== 'lights';
  useEffect(() => {
    if (deadly && seconds !== last.current && seconds > 0 && seconds <= 12) sfx('heartbeat', 0.7);
    last.current = seconds;
  }, [seconds, deadly]);
  if (!crisis) return null;
  const from = warning ? crisis.startedAt : crisis.kind === 'storm' ? crisis.strikesAt : crisis.startedAt;
  const whole = Math.max(1, (warning ? crisis.strikesAt : crisis.endsAt) - from);
  return (
    <section className={`crisis crisis-${crisis.kind} ${seconds <= 15 && deadly ? 'is-urgent' : ''}`} role="alert">
      <Icon name={TROUBLE_ICON[crisis.kind]} size="2rem" />
      <div className="crisis-text">
        <b>{t(warning ? 'trouble.storm.coming' : `trouble.${crisis.kind}`)}</b>
        <small>{t(warning ? 'trouble.storm.comingHow' : `trouble.${crisis.kind}.how`)}</small>
        <Sites crisis={crisis} />
      </div>
      <time role="timer">{formatClock(left)}</time>
      <span className="crisis-fuse" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, left / whole)})` }} /></span>
    </section>
  );
}
function Sites({ crisis }: { crisis: CrisisState }) {
  if (crisis.sites.length === 0) return null;
  return (
    <ul className="crisis-sites">
      {crisis.sites.map((s) => {
        const done = s.done >= s.need;
        return (
          <li key={s.item.id} className={done ? 'done' : s.held > 0 ? 'held' : ''}>
            <Icon name={done ? 'check' : s.held > 0 ? 'hand' : 'plus'} size="0.9rem" />
            {crisis.kind === 'leak' ? t(`trouble.leak.${s.item.kind === 'wire' ? 'wire' : 'valve'}`) : s.placeName}
            {crisis.kind === 'fire' ? <b className="num">{s.done}/{s.need}</b> : crisis.kind === 'leak' && !done ? <em>{t(s.held > 0 ? 'trouble.held' : 'trouble.empty')}</em> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Red edges for smoke, blue ones for frost: danger that is felt before it is read. */
export function DangerVeil() {
  const kind = useMatch((s) => s.phase?.crisis?.kind);
  const freezing = useMatch((s) => s.self?.statuses.some((x) => x.id === 'freezing') ?? false);
  const veil = freezing ? 'frost' : kind === 'fire' ? 'ember' : kind === 'leak' ? 'water' : kind === 'storm' ? 'cold' : null;
  return veil ? <div className={`veil veil-${veil}`} aria-hidden /> : null;
}

/** R: call the whole town to the body at your feet. */
export function ReportButton() {
  const { game } = useServices();
  const body = useSignal(game.nearBody);
  const [busy, run] = useBusy();
  const act = useRef(() => {});
  act.current = () => { if (body) void run(() => game.command('body:report', { bodyId: body })); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'r' && !e.repeat && !e.ctrlKey && !e.metaKey && !isTyping() && !document.querySelector('.modal')) act.current(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  if (!body) return null;
  return <button type="button" className="report" disabled={busy} onClick={() => act.current()}><Icon name="skull" size="1.8rem" /><span><b>{t('report.do')}</b><small>{t('report.why')}</small></span><kbd>R</kbd></button>;
}

/** Q: the gang's box of matches. */
export function SabotageMenu() {
  const { game } = useServices();
  const list = useMatch((s) => s.self?.sabotage);
  const alive = useMatch((s) => s.self?.alive ?? false);
  const phase = useMatch((s) => s.phase?.phase);
  const now = useServerNow(500);
  const [open, setOpen] = useState(false);
  const [busy, run] = useBusy();
  const usable = alive && list !== undefined && roaming(phase);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'q' && !e.repeat && !e.ctrlKey && !e.metaKey && !isTyping() && !document.querySelector('.modal')) setOpen((v) => !v); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEscape(() => setOpen(false), open && usable);
  if (!usable) return null;
  const ready = list.some((s) => !s.blocked && s.readyAt <= now);
  return (
    <div className="sabotage">
      {open ? (
        <div className="sabotage-menu leather" role="menu" aria-label={t('sabotage.title')}>
          <h3>{t('sabotage.title')}</h3>
          {list.map((s) => {
            const wait = s.readyAt > now;
            const off = busy || wait || s.blocked !== null;
            return (
              <button key={s.id} type="button" role="menuitem" className={`sabotage-${s.id}`} aria-disabled={off} onClick={() => { if (off) return; void run(async () => { if (await game.command('sabotage:start', { kind: s.id })) setOpen(false); }); }}>
                <Icon name={TROUBLE_ICON[s.id]} size="1.7rem" />
                <span><b>{t(`sabotage.${s.id}`)}</b><small>{s.blocked ? tError(s.blocked) : t(`sabotage.${s.id}.what`)}</small></span>
                {wait ? <em className="num">{formatClock(s.readyAt - now)}</em> : null}
              </button>
            );
          })}
        </div>
      ) : null}
      <button type="button" className={`sabotage-open ${ready ? '' : 'is-waiting'} ${open ? 'on' : ''}`} aria-expanded={open} onClick={() => { sfx('ui_click'); setOpen((v) => !v); }}><Icon name="fire" /><span>{t('sabotage.open')}</span><kbd>Q</kbd></button>
    </div>
  );
}

/** Closes the job in hand by hand; walking away does the same. */
export const StopButton = ({ onStop }: { onStop: () => void }) => <Button size="sm" variant="quiet" sound="ui_close" onClick={onStop}>{t('task.stop')} <kbd>Esc</kbd></Button>;
