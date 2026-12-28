import { cosmeticsFor, type CosmeticDef, type CosmeticSlot } from '@deadwood/game-data';
import type { AnimId } from '@deadwood/shared';
import { useMemo, useState } from 'react';
import { formatNumber, t } from '../../i18n';
import { toMsg } from '../../net';
import { useSession, useUi } from '../../state';
import { Button, Confirm, Icon, Segmented, Stage, Toggle, useBusy } from '../kit';
import { sfx, useServices } from '../services';
import { useFreshMe } from '../useFreshMe';
import { buyState, isEquip, SHOP_SLOTS, wear, wornId } from '../wardrobe';
import { EffectLayer, VictoryLayer } from './Flourish';
import { HorseTag, ItemCard } from './ItemCard';
import { Page, Wallet } from './Page';

const POSE: Record<string, AnimId> = { talk: 'talk', vote: 'vote', suspicious: 'suspicious', celebrate: 'celebrate', gold_rain: 'celebrate' };

export function ShopScreen() {
  useFreshMe();
  const { rest, game } = useServices();
  const me = useSession((s) => s.me);
  const setMe = useSession((s) => s.setMe);
  const flash = useUi((s) => s.flash);
  const [slot, setSlot] = useState<CosmeticSlot>('hat');
  const [hideOwned, setHideOwned] = useState(false);
  const [picked, setPicked] = useState<CosmeticDef | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, run] = useBusy();
  const goods = cosmeticsFor(slot).filter((d) => d.price > 0 && me !== null && (!hideOwned || buyState(me, d) !== 'owned'));
  const pick = picked?.slot === slot ? picked : (goods[0] ?? null);
  const look = me && pick ? wear(me.appearance, pick) : me?.appearance;
  const cast = useMemo(() => (look ? [{ appearance: look, anim: pick && (pick.slot === 'gesture' || pick.slot === 'victory') ? (POSE[pick.shape] ?? 'idle') : ('idle' as AnimId) }] : []), [look, pick]);
  if (!me) return <></>;
  const state = pick ? buyState(me, pick) : 'owned';

  const buy = (d: CosmeticDef) => run(async () => {
    try {
      setMe(await rest.buy({ cosmeticId: d.id }));
      sfx('coins');
      flash({ key: 'shop.bought', params: { item: { key: d.nameKey } } }, 'good');
    } catch (e) {
      game.fail(toMsg(e));
    }
  });
  const use = (d: CosmeticDef) => run(async () => {
    try { setMe(await rest.saveAppearance(wear(me.appearance, d))); } catch (e) { game.fail(toMsg(e)); return; }
    flash({ key: 'look.saved' }, 'good');
  });
  const inUse = pick !== null && isEquip(pick.slot) && wornId(me.appearance, pick.slot) === pick.id;

  return (
    <Page title={t('shop.title')} wide actions={<Wallet big />}>
      <div className="shop">
        <section className="paper shop-list">
          <Segmented tabs label={t('shop.title')} value={slot} onChange={(s) => { setSlot(s); setPicked(null); }} options={SHOP_SLOTS.map((s) => ({ value: s, label: t(`slot.${s}`), icon: s }))} className="shop-tabs" />
          <div className="shop-tools"><p>{t(`shop.pitch.${slot}`)}</p><Toggle label={t('shop.hideOwned')} checked={hideOwned} onChange={setHideOwned} /></div>
          <div className="look-scroll">
            {goods.length === 0 ? <p className="note">{t('shop.nothingLeft')}</p> : (
              <div className="items" role="radiogroup" aria-label={t(`slot.${slot}`)}>
                {goods.map((d) => <ItemCard key={d.id} def={d} me={me} base={me.appearance} selected={pick?.id === d.id} onSelect={() => setPicked(d)} />)}
              </div>
            )}
          </div>
        </section>
        <section className="look-stage">
          <Stage scene="closeup" characters={cast} />
          {pick?.slot === 'effect' ? <EffectLayer effect={pick.id} /> : null}
          {pick?.slot === 'victory' ? <VictoryLayer key={pick.id} victory={pick.id} /> : null}
          {pick?.slot === 'horse' ? <HorseTag def={pick} /> : null}
          {pick ? (
            <div className={`price-tag paper rarity-${pick.rarity}`}>
              <small className="rarity">{t(`rarity.${pick.rarity}`)}</small>
              <h2>{t(pick.nameKey)}</h2>
              {pick.slot === 'gesture' ? <p>{t('shop.gestureNote')}</p> : pick.slot === 'horse' ? <p>{t('look.horseNote')}</p> : null}
              {state === 'owned' ? (
                pick.slot === 'gesture' ? <p className="good"><Icon name="check" />{t('item.owned')}</p>
                  : <Button variant="brass" busy={busy} disabled={inUse} onClick={() => void use(pick)}>{t(inUse ? 'item.wearing' : 'shop.use')}</Button>
              ) : (
                <>
                  <Button variant="primary" size="lg" icon="dollar" busy={busy} disabled={state !== 'ok'} onClick={() => setAsking(true)}>{t('shop.buyFor', { n: formatNumber(pick.price) })}</Button>
                  {state === 'level' ? <p className="look-why">{t('look.needLevel', { item: t(pick.nameKey), n: pick.minLevel })}</p> : state === 'money' ? <p className="look-why">{t('look.needMoney', { n: formatNumber(pick.price - me.dollars) })}</p> : null}
                </>
              )}
            </div>
          ) : null}
        </section>
      </div>
      {asking && pick ? <Confirm title={t('shop.confirm.title')} text={t('shop.confirm.text', { item: t(pick.nameKey), n: formatNumber(pick.price), left: formatNumber(me.dollars - pick.price) })} action={t('shop.buy')} onClose={() => setAsking(false)} onConfirm={() => void buy(pick)} /> : null}
    </Page>
  );
}
