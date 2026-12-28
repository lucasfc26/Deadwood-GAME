import type { ReactNode } from 'react';
import { formatNumber, t } from '../../i18n';
import { useSession, useUi, type Screen } from '../../state';
import { Icon, IconButton, Portrait, useEscape } from '../kit';
import { Backdrop } from './Backdrop';

export function Wallet({ big }: { big?: boolean }) {
  const dollars = useSession((s) => s.me?.dollars ?? 0);
  return <span className={`wallet ${big ? 'wallet-big' : ''}`} aria-label={t('profile.dollars', { n: formatNumber(dollars) })}><Icon name="dollar" />{formatNumber(dollars)}</span>;
}
export function AccountChip() {
  const me = useSession((s) => s.me);
  const go = useUi((s) => s.go);
  if (!me) return null;
  return (
    <button type="button" className="account" onClick={() => go('profile')} aria-label={t('profile.open')}>
      <Portrait appearance={me.appearance} size={96} />
      <span className="account-text"><b>{me.displayName}</b><small>{t('profile.level', { n: me.level })}</small></span>
      <Wallet />
    </button>
  );
}

/** Frame shared by every menu screen: painted backdrop, title bar with a way back, scrollable content. */
export function Page({ title, back = 'menu', onBack, actions, children, className = '', wide }: {
  title: string; back?: Screen; onBack?: () => void; actions?: ReactNode; children: ReactNode; className?: string; wide?: boolean;
}) {
  const go = useUi((s) => s.go);
  const leave = onBack ?? (() => go(back));
  useEscape(leave);
  return (
    <>
      <Backdrop />
      <main className={`page ${wide ? 'page-wide' : ''} ${className}`}>
        <header className="page-head">
          <IconButton icon="left" label={t('common.back')} tip="right" sound="ui_close" className="ibtn-lg" onClick={leave} />
          <h1>{title}</h1>
          <div className="page-actions">{actions}</div>
        </header>
        <div className="page-body">{children}</div>
      </main>
    </>
  );
}
