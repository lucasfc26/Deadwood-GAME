import type { RoomSummary } from '@deadwood/protocol';
import type { Msg } from '@deadwood/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { t } from '../../i18n';
import { toMsg } from '../../net';
import { useRoom, useSession, useUi } from '../../state';
import { Button, Empty, Failure, Icon, IconButton, Loading, Modal, TextField, Toggle, useBusy } from '../kit';
import { useServices } from '../services';
import { Page } from './Page';

const REFRESH_MS = 5000;

export function PasswordPrompt({ room, onClose }: { room: { code: string; name: string }; onClose: () => void }) {
  const { game } = useServices();
  const [password, setPassword] = useState('');
  const [busy, run] = useBusy();
  return (
    <Modal title={t('rooms.password.title')} onClose={onClose} className="modal-sm">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { if ((await game.join(room.code, password)) === 'ok') onClose(); }); }}>
        <p className="lead">{t('rooms.password.text', { name: room.name })}</p>
        <TextField label={t('rooms.password')} type="password" autoFocus autoComplete="off" value={password} maxLength={32} onChange={(e) => setPassword(e.target.value)} />
        <div className="row end"><Button variant="ink" onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy} disabled={!password}>{t('rooms.join')}</Button></div>
      </form>
    </Modal>
  );
}

export function RoomsScreen() {
  const { rest, game } = useServices();
  const go = useUi((s) => s.go);
  const list = useRoom((s) => s.list);
  const setList = useRoom((s) => s.setList);
  const online = useSession((s) => s.connection === 'online');
  const [error, setError] = useState<Msg | null>(null);
  const [query, setQuery] = useState('');
  const [openOnly, setOpenOnly] = useState(true);
  const [asking, setAsking] = useState<{ code: string; name: string } | null>(null);
  const [code, setCode] = useState('');
  const [codePassword, setCodePassword] = useState('');
  const [busy, run] = useBusy();

  const load = useCallback(async () => {
    try {
      setList(await rest.rooms());
      setError(null);
    } catch (e) {
      setError(toMsg(e));
    }
  }, [rest, setList]);
  useEffect(() => {
    void load();
    const id = setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list ?? []).filter((r) => (!q || r.name.toLowerCase().includes(q)) && (!openOnly || (r.status === 'lobby' && r.players < r.capacity)));
  }, [list, query, openOnly]);
  const enter = (r: { code: string; name: string }, password?: string) => run(async () => { if ((await game.join(r.code, password)) === 'password') setAsking(r); });
  const join = (r: RoomSummary) => { if (r.hasPassword) setAsking(r); else void enter(r); };

  return (
    <Page title={t('rooms.title')} actions={<Button variant="primary" icon="plus" onClick={() => go('create')}>{t('rooms.create')}</Button>}>
      <div className="rooms">
        <section className="paper ledger" aria-label={t('rooms.title')}>
          <div className="ledger-tools">
            <input className="input" type="search" aria-label={t('rooms.search')} placeholder={t('rooms.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            <Toggle label={t('rooms.openOnly')} checked={openOnly} onChange={setOpenOnly} />
            <IconButton icon="restart" label={t('rooms.refresh')} tip="left" className="ibtn-ink" onClick={() => void load()} />
          </div>
          <div className="ledger-body">
            {error && !list ? <Failure error={error} onRetry={() => void load()} />
              : !list ? <Loading />
                : shown.length === 0 ? (
                  <Empty icon="door" title={t(list.length ? 'rooms.noneMatch' : 'rooms.empty.title')} text={t(list.length ? 'rooms.noneMatch.text' : 'rooms.empty.text')}>
                    <Button variant="brass" icon="plus" onClick={() => go('create')}>{t('rooms.create')}</Button>
                  </Empty>
                ) : (
                  <table>
                    <thead><tr><th>{t('rooms.col.name')}</th><th>{t('rooms.col.mode')}</th><th>{t('rooms.col.players')}</th><th>{t('rooms.col.status')}</th><th aria-label={t('rooms.join')} /></tr></thead>
                    <tbody>
                      {shown.map((r) => {
                        const full = r.players >= r.capacity;
                        return (
                          <tr key={r.code}>
                            <td><span className="ledger-name">{r.hasPassword ? <Icon name="lock" label={t('rooms.locked')} /> : null}{r.name}</span><small className="mono">{r.code}</small></td>
                            <td>{t(`mode.${r.mode}`)}</td>
                            <td><span className="heads" aria-label={t('rooms.count', { n: r.players, max: r.capacity })}>{Array.from({ length: r.capacity }, (_, i) => <i key={i} className={i < r.players ? 'on' : ''} />)}</span><b className="num">{r.players}/{r.capacity}</b></td>
                            <td><span className={`stamp stamp-${r.status}`}>{t(`rooms.status.${r.status}`)}</span></td>
                            <td><Button variant="ink" size="sm" disabled={full || r.status === 'playing' || !online || busy} onClick={() => join(r)}>{t(full ? 'rooms.full' : 'rooms.join')}</Button></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
          </div>
        </section>
        <aside className="leather side-card">
          <Icon name="key" size="2.6rem" />
          <h2>{t('rooms.private.title')}</h2>
          <p>{t('rooms.private.text')}</p>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void enter({ code, name: code }, codePassword); }}>
            <TextField
              label={t('rooms.code')} className="input code-input" maxLength={5} autoComplete="off" placeholder="•••••" value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
            <TextField label={t('rooms.passwordOptional')} type="password" autoComplete="off" maxLength={32} value={codePassword} onChange={(e) => setCodePassword(e.target.value)} />
            <Button type="submit" variant="brass" busy={busy} disabled={code.length !== 5 || !online}>{t('rooms.join')}</Button>
          </form>
        </aside>
      </div>
      {asking ? <PasswordPrompt room={asking} onClose={() => setAsking(null)} /> : null}
    </Page>
  );
}
