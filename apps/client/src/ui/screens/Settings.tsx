import { t } from '../../i18n';
import { useMatch, useSettings, type Settings } from '../../state';
import { Button, Segmented, Slider, Toggle } from '../kit';
import { sfx } from '../services';
import { Page } from './Page';

const percent = (v: number) => t('unit.pct', { n: Math.round(v * 100) });

/** Used both as a full screen and inside the in-match pause panel. */
export function SettingsPanel() {
  const s = useSettings();
  /** The rules of the match being played, if any. */
  const camera = useMatch((m) => (m.matchId ? m.settings?.camera : undefined));
  const zoomNote = !camera ? null : camera.view !== 'iso' ? 'cfg.zoom.none' : camera.zoom !== null ? 'cfg.zoom.fixed' : null;
  return (
    <div className="settings">
      <section>
        <h2>{t('cfg.audio')}</h2>
        {(['master', 'music', 'sfx', 'ambience'] as const).map((c) => (
          <Slider key={c} label={t(`cfg.vol.${c}`)} value={s.volumes[c]} min={0} max={1} step={0.05} format={percent} onChange={(v) => { s.setVolume(c, v); if (c === 'sfx' || c === 'master') sfx('ui_hover'); }} />
        ))}
      </section>
      <section>
        <h2>{t('cfg.video')}</h2>
        <Slider label={t('cfg.zoom')} value={s.zoom} min={0.6} max={1.6} step={0.05} disabled={zoomNote !== null} format={percent} onChange={(zoom) => s.update({ zoom })} />
        {zoomNote ? <small className="muted">{t(zoomNote)}</small> : null}
        <div className="field"><Slider label={t('cfg.look')} value={s.look} min={0.3} max={2.5} step={0.1} format={percent} onChange={(look) => s.update({ look })} /><small className="muted">{t('cfg.look.hint')}</small></div>
        <div className="field"><span className="label">{t('cfg.quality')}</span>
          <Segmented<Settings['quality']> label={t('cfg.quality')} value={s.quality} onChange={(quality) => s.update({ quality })} options={(['low', 'medium', 'high'] as const).map((q) => ({ value: q, label: t(`cfg.quality.${q}`) }))} />
        </div>
        <Toggle label={t('cfg.shadows')} checked={s.shadows} onChange={(shadows) => s.update({ shadows })} />
      </section>
      <section>
        <h2>{t('cfg.access')}</h2>
        <Slider label={t('cfg.text')} value={s.textScale} min={0.85} max={1.4} step={0.05} format={percent} onChange={(textScale) => s.update({ textScale })} />
        <div className="field"><span className="label">{t('cfg.motion')}</span>
          <Segmented<Settings['motion']> label={t('cfg.motion')} value={s.motion} onChange={(motion) => s.update({ motion })} options={(['auto', 'reduced', 'full'] as const).map((m) => ({ value: m, label: t(`cfg.motion.${m}`) }))} />
        </div>
        <Toggle label={t('cfg.tips')} hint={t('cfg.tips.hint')} checked={s.tips} onChange={(tips) => s.update({ tips })} />
        <Toggle label={t('cfg.safeColors')} hint={t('cfg.safeColors.hint')} checked={s.safeColors} onChange={(safeColors) => s.update({ safeColors })} />
        <Toggle label={t('cfg.contrast')} hint={t('cfg.contrast.hint')} checked={s.highContrast} onChange={(highContrast) => s.update({ highContrast })} />
      </section>
      <section>
        <h2>{t('cfg.keys')}</h2>
        <dl className="keys">
          {(['move', 'interact', 'abilities', 'chat', 'info', 'map', 'notebook', 'inventory', 'sheet', 'emote', 'esc'] as const).map((k) => (
            <div key={k}><dt>{t(`key.${k}`).split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{t(`key.${k}.desc`)}</dd></div>
          ))}
        </dl>
        <Button variant="ink" size="sm" icon="restart" onClick={s.reset}>{t('cfg.reset')}</Button>
      </section>
    </div>
  );
}
export const SettingsScreen = () => <Page title={t('menu.settings')}><div className="paper"><SettingsPanel /></div></Page>;
