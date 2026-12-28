import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Msg } from '@deadwood/shared';
import { t, tError } from '../../i18n';
import { useUi } from '../../state';
import { Icon } from '../icons/Icon';
import { sfx } from '../services';
import { Button, IconButton } from './controls';
import { useEscape, useOverlay } from './hooks';

const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]';

/** Dialog with focus trap; focus returns to where it was on close. */
export function Modal({ title, onClose, children, className = '', material = 'paper', hideHeader }: {
  title: string; onClose: () => void; children: ReactNode; className?: string; material?: 'paper' | 'leather'; hideHeader?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  useOverlay();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    sfx('ui_open');
    const el = box.current;
    if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[data-autofocus]') ?? el).focus();
    return () => { sfx('ui_close'); before?.focus?.(); };
  }, []);
  return createPortal(
    <div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`modal ${material} ${className}`}
        onKeyDown={(e) => {
          if (e.key !== 'Tab' || !box.current) return;
          const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null && x.tabIndex >= 0);
          const first = items[0];
          const last = items.at(-1);
          if (!first || !last) return;
          if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }}
      >
        {!hideHeader && (
          <header className="modal-head"><h2>{title}</h2><IconButton icon="close" label={t('common.close')} sound={null} tip="left" onClick={onClose} /></header>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ title, text, action, onConfirm, onClose, danger }: {
  title: string; text: string; action: string; onConfirm: () => void; onClose: () => void; danger?: boolean;
}) {
  return (
    <Modal title={title} onClose={onClose} className="modal-sm">
      <p className="lead">{text}</p>
      <div className="row end">
        <Button variant="ink" onClick={onClose} data-autofocus>{t('common.cancel')}</Button>
        <Button variant={danger ? 'primary' : 'brass'} onClick={() => { onClose(); onConfirm(); }}>{action}</Button>
      </div>
    </Modal>
  );
}

export const Loading = ({ label }: { label?: string }) => (
  <div className="state" role="status"><span className="wheel" aria-hidden><Icon name="compass" /></span><p>{label ?? t('common.loading')}</p></div>
);
export const Empty = ({ icon, title, text, children }: { icon: string; title: string; text?: string; children?: ReactNode }) => (
  <div className="state"><span className="state-icon"><Icon name={icon} /></span><h3>{title}</h3>{text ? <p>{text}</p> : null}{children}</div>
);
export const Failure = ({ error, onRetry }: { error: Msg; onRetry: () => void }) => (
  <div className="state" role="alert"><span className="state-icon"><Icon name="warning" /></span><h3>{t('common.failed')}</h3><p>{tError(error)}</p><Button variant="brass" icon="restart" onClick={onRetry}>{t('common.retry')}</Button></div>
);

function FlashItem({ id, tone, text }: { id: number; tone: string; text: Msg }) {
  const dismiss = useUi((s) => s.dismiss);
  useEffect(() => {
    const h = setTimeout(() => dismiss(id), 5000);
    return () => clearTimeout(h);
  }, [id, dismiss]);
  return (
    <button type="button" className={`flash tone-${tone}`} onClick={() => dismiss(id)}>
      <Icon name={tone === 'bad' ? 'warning' : tone === 'good' ? 'check' : 'info'} /><span>{tError(text)}</span>
    </button>
  );
}
/** System messages (errors, copies, saves). In-game news lives in the HUD. */
export function Flashes() {
  const items = useUi((s) => s.flashes);
  return createPortal(<div className="flashes" role="status" aria-live="polite">{items.map((f) => <FlashItem key={f.id} {...f} />)}</div>, document.body);
}
