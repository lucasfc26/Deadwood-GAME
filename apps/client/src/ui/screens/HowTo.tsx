import { FACTIONS, type FactionId, type RoleId } from '@deadwood/shared';
import { useState } from 'react';
import { t } from '../../i18n';
import { factionClass, FACTION_ICON } from '../colors';
import { allRoles, roleDef, roleIcon } from '../content';
import { Icon, Segmented } from '../kit';
import { sfx } from '../services';
import { Page } from './Page';

const CYCLE = [['sun', 'day'], ['moon', 'night'], ['sunrise', 'dawn'], ['gavel', 'trial']] as const;
const TIPS = ['alibi', 'evidence', 'bodies', 'lies', 'dead'] as const;
const TIP_ICON: Record<(typeof TIPS)[number], string> = { alibi: 'footprint', evidence: 'investigation', bodies: 'skull', lies: 'con_artist', dead: 'chat' };

export function HowToPanel() {
  const [tab, setTab] = useState<'basics' | 'roles' | 'duel'>('basics');
  const [faction, setFaction] = useState<FactionId>('TOWN');
  const [picked, setPicked] = useState<RoleId>('sheriff');
  const roles = allRoles().filter((r) => r.faction === faction);
  const role = roles.find((r) => r.id === picked) ?? roles[0] ?? roleDef('sheriff');
  return (
    <div className="howto">
      <Segmented tabs label={t('menu.howto')} value={tab} onChange={setTab} options={[{ value: 'basics', label: t('how.basics') }, { value: 'roles', label: t('how.roles') }, { value: 'duel', label: t('how.duel') }]} />
      {tab === 'duel' ? (
        <>
          <p className="lead">{t('how.duel.intro')}</p>
          <div className="how-factions two">{(['bang', 'rescue'] as const).map((m) => <article key={m}><Icon name={m === 'bang' ? 'crosshair' : 'lasso'} size="2rem" /><h3>{t(`mode.${m}`)}</h3><p>{t(`how.duel.${m}`)}</p></article>)}</div>
          <ul className="how-tips">{(['move', 'aim', 'click', 'reload', 'hide', 'lives'] as const).map((k) => <li key={k}><Icon name={{ move: 'boot', aim: 'crosshair', click: 'warning', reload: 'casing', hide: 'eye', lives: 'heart' }[k]} /><div><b>{t(`how.duel.${k}`)}</b><p>{t(`how.duel.${k}.text`)}</p></div></li>)}</ul>
        </>
      ) : tab === 'basics' ? (
        <>
          <p className="lead">{t('how.intro')}</p>
          <ul className="how-tips how-first">{(['goal', 'arrow'] as const).map((k) => <li key={k}><Icon name={k === 'goal' ? 'flag' : 'parcel'} /><div><b>{t(`how.${k}`)}</b><p>{t(`how.${k}.text`)}</p></div></li>)}</ul>
          <ol className="cycle">{CYCLE.map(([icon, k]) => <li key={k} className={`cycle-${k}`}><Icon name={icon} size="2.4rem" /><h3>{t(`how.${k}`)}</h3><p>{t(`how.${k}.text`)}</p></li>)}</ol>
          <div className="how-factions">{FACTIONS.map((f) => <article key={f} className={factionClass(f)}><Icon name={FACTION_ICON[f]} size="2rem" /><h3>{t(`faction.${f}.name`)}</h3><p>{t(`faction.${f}.desc`)}</p></article>)}</div>
          <ul className="how-tips">{TIPS.map((k) => <li key={k}><Icon name={TIP_ICON[k]} /><div><b>{t(`how.tip.${k}`)}</b><p>{t(`how.tip.${k}.text`)}</p></div></li>)}</ul>
        </>
      ) : (
        <>
          <Segmented label={t('how.roles')} value={faction} onChange={setFaction} options={FACTIONS.map((f) => ({ value: f, label: t(`faction.${f}.name`), icon: FACTION_ICON[f] }))} />
          <div className="how-roles">
            <div className="role-list" role="listbox" aria-label={t(`faction.${faction}.name`)}>
              {roles.map((r) => <button key={r.id} type="button" role="option" aria-selected={r.id === role.id} className={`${factionClass(faction)} ${r.id === role.id ? 'on' : ''}`} onClick={() => { sfx('ui_click'); setPicked(r.id); }}><Icon name={roleIcon(r.id)} />{t(r.nameKey)}</button>)}
            </div>
            <article className={`role-page ${factionClass(role.faction)}`}>
              <header><Icon name={roleIcon(role.id)} size="4rem" /><div><h2>{t(role.nameKey)}</h2><small>{t(`faction.${role.faction}.name`)}</small></div></header>
              <p className="lead">{t(role.descKey)}</p>
              {role.abilities.map((a) => <div key={a.id} className="how-ability"><Icon name={a.icon} /><div><b>{t(a.nameKey)}</b><small>{a.phases.map((p) => t(`phase.${p}`)).join(' · ')}</small><p>{t(a.descKey)}</p></div></div>)}
              <p className="tip"><b>{t('how.tipLabel')}</b> {t(role.tipKey)}</p>
            </article>
          </div>
        </>
      )}
    </div>
  );
}
export const HowToScreen = () => <Page title={t('menu.howto')}><div className="paper"><HowToPanel /></div></Page>;
