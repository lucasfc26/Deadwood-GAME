import { GAME_MODES, type GameMode } from '@deadwood/shared';
import { useState } from 'react';
import { t } from '../../i18n';
import { useSession } from '../../state';
import { Button, Icon, TextField, Toggle, useBusy } from '../kit';
import { sfx, useServices } from '../services';
import { Page } from './Page';

export const MODE_ICON: Record<GameMode, string> = { story: 'scroll', hunt: 'wanted', chaos: 'sandstorm', bang: 'crosshair', rescue: 'lasso', custom: 'gear' };

export function ModeCards({ value, onChange, disabled }: { value: GameMode; onChange: (m: GameMode) => void; disabled?: boolean }) {
  return (
    <div className="mode-cards" role="radiogroup" aria-label={t('create.mode')}>
      {GAME_MODES.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={m === value} disabled={disabled} className={`mode-card ${m === value ? 'on' : ''}`} onClick={() => { sfx('ui_click'); onChange(m); }}>
          <Icon name={MODE_ICON[m]} /><b>{t(`mode.${m}`)}</b><small>{t(`mode.${m}.desc`)}</small>
        </button>
      ))}
    </div>
  );
}

export function CreateRoomScreen() {
  const { game } = useServices();
  const me = useSession((s) => s.me);
  const online = useSession((s) => s.connection === 'online');
  const [name, setName] = useState(() => t('create.defaultName', { name: me?.displayName ?? '' }).slice(0, 32));
  const [mode, setMode] = useState<GameMode>('story');
  const [isPublic, setPublic] = useState(true);
  const [password, setPassword] = useState('');
  const [busy, run] = useBusy();
  return (
    <Page title={t('create.title')} back="rooms">
      <form className="paper create" onSubmit={(e) => { e.preventDefault(); void run(() => game.command('room:create', { name: name.trim(), mode, isPublic, ...(password ? { password } : {}) })); }}>
        <TextField label={t('create.name')} value={name} maxLength={32} autoFocus onChange={(e) => setName(e.target.value)} />
        <fieldset><legend>{t('create.mode')}</legend><ModeCards value={mode} onChange={setMode} /></fieldset>
        <div className="create-access">
          <Toggle label={t('create.public')} hint={t(isPublic ? 'create.public.on' : 'create.public.off')} checked={isPublic} onChange={setPublic} />
          <TextField label={t('rooms.passwordOptional')} type="password" autoComplete="new-password" hint={t('create.passwordHint')} maxLength={32} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="row end"><Button type="submit" size="lg" variant="primary" busy={busy} disabled={!name.trim() || !online}>{t('create.go')}</Button></div>
      </form>
    </Page>
  );
}
