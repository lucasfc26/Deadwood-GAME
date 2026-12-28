import { DEFAULT_APPEARANCE, randomAppearance } from '@deadwood/game-data';
import { ANIMS, Rng, type AnimId, type Appearance } from '@deadwood/shared';
import { useEffect, useMemo, useState } from 'react';
import { t } from '../../i18n';
import { useMatch, useRoom, useSession, useUi } from '../../state';
import { resume, signOut } from '../account';
import { Button, Confirm, Icon, Stage, useBusy } from '../kit';
import { sfx, useServices } from '../services';
import { AuthCard } from './Auth';
import { Backdrop } from './Backdrop';
import { AccountChip } from './Page';
import { PasswordPrompt } from './Rooms';

export function Logo() {
  return (
    <h1 className="logo" aria-label="Deadwood">
      <span className="logo-rule" aria-hidden><i /><Icon name="sheriff" /><i /></span>
      <span className="logo-word" aria-hidden>Deadwood</span>
      <span className="logo-tag">{t('menu.tagline')}</span>
    </h1>
  );
}

function QuickJoin() {
  const { game } = useServices();
  const invite = useRoom((s) => s.pendingInvite);
  const setInvite = useRoom((s) => s.setInvite);
  const online = useSession((s) => s.connection === 'online');
  const [code, setCode] = useState(invite ?? '');
  const [asking, setAsking] = useState(false);
  const [busy, run] = useBusy();
  const valid = /^[A-Z0-9]{5}$/.test(code);
  useEffect(() => { if (invite) setCode(invite); }, [invite]);
  return (
    <form
      className="quickjoin"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void run(async () => { const r = await game.join(code); if (r === 'password') setAsking(true); setInvite(null); });
      }}
    >
      <label htmlFor="quick-code">{t(invite ? 'menu.invited' : 'menu.haveCode')}</label>
      <input
        id="quick-code" className="input code-input" value={code} maxLength={5} placeholder="•••••" autoComplete="off" spellCheck={false} autoCapitalize="characters"
        onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
      />
      <Button type="submit" variant="brass" disabled={!valid || !online} busy={busy}>{t('rooms.join')}</Button>
      {asking ? <PasswordPrompt room={{ code, name: code }} onClose={() => setAsking(false)} /> : null}
    </form>
  );
}

function Signs() {
  const go = useUi((s) => s.go);
  const services = useServices();
  const [leaving, setLeaving] = useState(false);
  const guest = useSession((s) => s.me?.isGuest ?? false);
  const online = useSession((s) => s.connection === 'online');
  const [busy, run] = useBusy();
  const items = [
    { icon: 'hat', key: 'customize' }, { icon: 'shop', key: 'shop' }, { icon: 'user', key: 'profile' },
    { icon: 'chart', key: 'stats' }, { icon: 'help', key: 'howto' }, { icon: 'gear', key: 'settings' },
  ] as const;
  return (
    <nav className="signs" aria-label={t('menu.nav')}>
      <Button variant="primary" size="lg" className="sign-play" onClick={() => go('rooms')} autoFocus>{t('menu.play')}</Button>
      <Button variant="brass" icon="help" busy={busy} disabled={!online} onClick={() => void run(() => services.game.practice())}>{t('menu.practice')}</Button>
      <p className="sign-hint">{t('menu.practice.hint')}</p>
      <div className="sign-grid">
        {items.map((it) => (
          <button key={it.key} type="button" className="sign" onPointerEnter={() => sfx('ui_hover')} onClick={() => { sfx('ui_click'); go(it.key); }}>
            <Icon name={it.icon} /><span>{t(`menu.${it.key}`)}</span>
          </button>
        ))}
      </div>
      <button type="button" className="textlink" onClick={() => setLeaving(true)}><Icon name="exit" />{t('menu.logout')}</button>
      {leaving && (
        <Confirm title={t('menu.logout')} text={t(guest ? 'menu.logoutGuest' : 'menu.logoutText')} action={t('menu.logout')} danger={guest} onClose={() => setLeaving(false)} onConfirm={() => void signOut(services)} />
      )}
    </nav>
  );
}

const POSES: AnimId[] = ANIMS.filter((a) => a === 'idle' || a === 'talk' || a === 'suspicious');

export function MenuScreen() {
  const status = useSession((s) => s.status);
  const me = useSession((s) => s.me);
  const bootError = useSession((s) => s.bootError);
  const services = useServices();
  const [busy, run] = useBusy();
  // A new posse each visit, with the player in front of it.
  const posse = useMemo(() => {
    const rng = new Rng(`menu-${Date.now()}`);
    return Array.from({ length: 4 }, () => ({ appearance: randomAppearance(rng), anim: rng.pick(POSES) }));
  }, []);
  const mine: Appearance = me?.appearance ?? DEFAULT_APPEARANCE;
  const cast = useMemo(() => [{ appearance: mine, anim: 'idle' as AnimId }, ...posse], [mine, posse]);
  useEffect(() => { if (!useMatch.getState().matchId) services.audio.setMood('menu'); }, [services]);
  return (
    <>
      <Backdrop />
      <Stage scene="menu" characters={cast} className="menu-stage" />
      <div className="menu-veil" />
      <main className="menu">
        <div className="menu-col">
          <Logo />
          {bootError ? (
            <div className="paper menu-card">
              <h2>{t('menu.offline.title')}</h2>
              <p>{t('menu.offline.text')}</p>
              <Button variant="primary" icon="restart" busy={busy} onClick={() => void run(() => resume(services))}>{t('common.retry')}</Button>
            </div>
          ) : status === 'anonymous' ? <AuthCard /> : <><Signs /><QuickJoin /></>}
        </div>
        {status === 'authenticated' ? <AccountChip /> : (
          <div className="menu-corner">
            <Button variant="quiet" icon="help" onClick={() => useUi.getState().go('howto')}>{t('menu.howto')}</Button>
            <Button variant="quiet" icon="gear" onClick={() => useUi.getState().go('settings')}>{t('menu.settings')}</Button>
          </div>
        )}
      </main>
    </>
  );
}
