import type { Me } from '@deadwood/protocol';
import type { CosmeticDef } from '@deadwood/game-data';
import type { Appearance } from '@deadwood/shared';
import { useMemo } from 'react';
import { formatNumber, t } from '../../i18n';
import { Icon, Portrait } from '../kit';
import { sfx } from '../services';
import { buyState, isEquip, wear, wornId } from '../wardrobe';
import { EffectLayer } from './Flourish';

/** No renderer draws the horses yet, so they are shown for what is known of them: the coat colours. */
export function HorseSwatch({ def }: { def: CosmeticDef }) {
  return def.colors.length ? <span className="horse-swatch" aria-hidden>{def.colors.map((c) => <i key={c} style={{ background: c }} />)}</span> : <span className="horse-swatch none" aria-hidden><Icon name="close" /></span>;
}
export const HorseTag = ({ def }: { def: CosmeticDef }) => <span className="horse-tag"><HorseSwatch def={def} /><span><small>{t('slot.horse')}</small>{t(def.nameKey)}</span></span>;

/** A cosmetic on the player's own body, cropped to where it is worn. */
export function ItemCard({ def, me, base, selected, onSelect }: { def: CosmeticDef; me: Me; base: Appearance; selected: boolean; onSelect: () => void }) {
  const look = useMemo(() => wear(base, def), [base, def]);
  const state = buyState(me, def);
  const lower = def.slot === 'pants' || def.slot === 'boots';
  const full = lower || def.slot === 'coat' || def.slot === 'accessory' || def.slot === 'gesture' || def.slot === 'victory' || def.slot === 'effect';
  return (
    <button type="button" role="radio" aria-checked={selected} className={`item rarity-${def.rarity} ${selected ? 'on' : ''} ${state === 'owned' ? '' : 'item-locked'}`} onPointerEnter={() => sfx('ui_hover')} onClick={() => { sfx('ui_click'); onSelect(); }}>
      <span className={`item-view crop-${lower ? def.slot : full ? 'full' : 'bust'}`}>
        {def.slot === 'horse' ? <HorseSwatch def={def} /> : <Portrait
          appearance={look} size={full ? 200 : 144} full={full}
          {...(def.slot === 'gesture' ? { anim: def.shape === 'vote' || def.shape === 'suspicious' || def.shape === 'celebrate' ? def.shape : 'talk' } : def.slot === 'victory' ? { anim: 'celebrate' } : {})}
        />}
        {def.slot === 'effect' ? <EffectLayer effect={def.id} /> : null}
      </span>
      <span className="item-name">{t(def.nameKey)}</span>
      <span className="item-foot">
        {state === 'owned' ? (isEquip(def.slot) && wornId(base, def.slot) === def.id ? <><Icon name="check" />{t('item.wearing')}</> : t('item.owned'))
          : state === 'level' ? <><Icon name="lock" />{t('item.level', { n: def.minLevel })}</> : <span className={state === 'money' ? 'short' : ''}><Icon name="dollar" />{formatNumber(def.price)}</span>}
      </span>
    </button>
  );
}
