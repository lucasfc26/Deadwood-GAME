import { GuestBody, LoginBody, RegisterBody, type AuthResponse } from '@deadwood/protocol';
import type { Msg } from '@deadwood/shared';
import { useEffect, useState } from 'react';
import { t, tError } from '../../i18n';
import { toMsg } from '../../net';
import { useRoom } from '../../state';
import { accept, parkInvite } from '../account';
import { Button, Segmented, TextField, useBusy } from '../kit';
import { useServices } from '../services';

type Mode = 'guest' | 'login' | 'register';
type FieldName = 'displayName' | 'username' | 'password';
const FIELDS: Record<Mode, FieldName[]> = { guest: ['displayName'], login: ['username', 'password'], register: ['displayName', 'username', 'password'] };

/** The server says who may enter: anybody, or only people who come from the store. */
export function AuthCard() {
  const { rest } = useServices();
  const [storeUrl, setStoreUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // Without an answer the form is still a fair guess: the server refuses what it must.
    rest.entry().then((e) => e.storeUrl, () => null).then((url) => { if (alive) setStoreUrl(url); });
    return () => { alive = false; };
  }, [rest]);
  if (storeUrl === undefined) return null;
  return storeUrl ? <StoreCard url={storeUrl} /> : <AccountCard />;
}

function StoreCard({ url }: { url: string }) {
  const invite = useRoom((s) => s.pendingInvite);
  return (
    <section className="paper menu-card auth" aria-label={t('auth.store.title')}>
      <h2>{t('auth.store.title')}</h2>
      {invite ? <p className="auth-invite">{t('auth.invite', { code: invite })}</p> : null}
      <p>{t('auth.store.text')}</p>
      <Button variant="primary" size="lg" onClick={() => { if (invite) parkInvite(invite); window.location.assign(url); }}>{t('auth.store.go')}</Button>
    </section>
  );
}

function AccountCard() {
  const services = useServices();
  const invite = useRoom((s) => s.pendingInvite);
  const [mode, setMode] = useState<Mode>('guest');
  const [values, setValues] = useState<Record<FieldName, string>>({ displayName: '', username: '', password: '' });
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<Msg | null>(null);
  const [busy, run] = useBusy();

  const submit = () => run(async () => {
    setError(null);
    // The same schemas the server enforces, so the messages can point at the right field.
    const parsed = mode === 'guest' ? GuestBody.safeParse(values) : mode === 'login' ? LoginBody.safeParse(values) : RegisterBody.safeParse(values);
    if (!parsed.success) {
      setBad(new Set(parsed.error.issues.map((i) => String(i.path[0]))));
      services.audio.play('ui_error');
      return;
    }
    setBad(new Set());
    const call: () => Promise<AuthResponse> = () =>
      mode === 'guest' ? services.rest.guest(GuestBody.parse(values)) : mode === 'login' ? services.rest.login(LoginBody.parse(values)) : services.rest.register(RegisterBody.parse(values));
    try {
      accept(services, await call());
    } catch (e) {
      setError(toMsg(e));
      services.audio.play('ui_error');
    }
  });

  return (
    <section className="paper menu-card auth" aria-label={t('auth.title')}>
      <h2>{t('auth.title')}</h2>
      {invite ? <p className="auth-invite">{t('auth.invite', { code: invite })}</p> : null}
      <Segmented
        tabs label={t('auth.title')} value={mode} onChange={(m) => { setMode(m); setBad(new Set()); setError(null); }}
        options={[{ value: 'guest', label: t('auth.guest') }, { value: 'login', label: t('auth.login') }, { value: 'register', label: t('auth.register') }]}
      />
      <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {FIELDS[mode].map((f, i) => (
          <TextField
            key={`${mode}-${f}`} label={t(`auth.${f}`)} type={f === 'password' ? 'password' : 'text'} value={values[f]} autoFocus={i === 0} maxLength={f === 'password' ? 100 : 20}
            autoComplete={f === 'password' ? (mode === 'login' ? 'current-password' : 'new-password') : f === 'username' ? 'username' : 'nickname'}
            hint={mode === 'login' ? undefined : t(`auth.hint.${f}`)} error={bad.has(f) ? t(mode === 'login' ? 'auth.bad.login' : `auth.hint.${f}`) : null}
            onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
          />
        ))}
        {error ? <p className="form-error" role="alert">{tError(error)}</p> : null}
        <Button type="submit" variant="primary" size="lg" busy={busy}>{t(`auth.go.${mode}`)}</Button>
        <p className="auth-foot">{t(`auth.foot.${mode}`)}</p>
      </form>
    </section>
  );
}
