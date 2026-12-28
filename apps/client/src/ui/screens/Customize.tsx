import { COSMETICS_BY_ID, cosmeticsFor, randomAppearance } from '@deadwood/game-data';
import { BEARD_STYLES, BODY_TYPES, FACE_STYLES, HAIR_COLORS, HAIR_STYLES, Rng, SKIN_TONES, type AnimId, type Appearance } from '@deadwood/shared';
import { useEffect, useMemo, useState } from 'react';
import { formatNumber, t } from '../../i18n';
import { toMsg } from '../../net';
import { useRoom, useSession, useUi } from '../../state';
import { Button, Confirm, Icon, Stage, useBusy } from '../kit';
import { sfx, useServices } from '../services';
import { useFreshMe } from '../useFreshMe';
import { EXTRAS, unpaid, WEARABLE, wear, wornId, type EquipSlot } from '../wardrobe';
import { EffectLayer, VictoryLayer } from './Flourish';
import { HorseTag, ItemCard } from './ItemCard';
import { Page, Wallet } from './Page';

type Tab = 'body' | 'face' | 'hair' | 'beard' | EquipSlot;
const TABS: { id: Tab; icon: string }[] = [
  { id: 'body', icon: 'body' }, { id: 'face', icon: 'face' }, { id: 'hair', icon: 'hair' }, { id: 'beard', icon: 'beard' },
  { id: 'hat', icon: 'hat' }, { id: 'shirt', icon: 'shirt' }, { id: 'coat', icon: 'coat' }, { id: 'pants', icon: 'pants' }, { id: 'boots', icon: 'boots' },
  { id: 'bandana', icon: 'bandana' }, { id: 'glasses', icon: 'glasses' }, { id: 'accessory', icon: 'accessory' }, { id: 'victory', icon: 'victory' }, { id: 'effect', icon: 'effect' }, { id: 'horse', icon: 'horse' },
];

function Choices<T extends string>({ label, kind, options, value, onChange }: { label: string; kind: string; options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset className="choices"><legend>{label}</legend>
      <div role="radiogroup" aria-label={label}>
        {options.map((o) => <button key={o} type="button" role="radio" aria-checked={o === value} className={`chip ${o === value ? 'on' : ''}`} onClick={() => { sfx('ui_click'); onChange(o); }}>{t(`look.${kind}.${o}`)}</button>)}
      </div>
    </fieldset>
  );
}
function Swatches({ label, colors, value, onChange }: { label: string; colors: readonly string[]; value: number; onChange: (i: number) => void }) {
  return (
    <fieldset className="choices"><legend>{label}</legend>
      <div role="radiogroup" aria-label={label} className="swatches">
        {colors.map((c, i) => <button key={c} type="button" role="radio" aria-checked={i === value} aria-label={`${label} ${i + 1}`} className={i === value ? 'on' : ''} style={{ background: c }} onClick={() => { sfx('ui_click'); onChange(i); }} />)}
      </div>
    </fieldset>
  );
}

export function CustomizeScreen() {
  useFreshMe();
  const { rest, game } = useServices();
  const me = useSession((s) => s.me);
  const setMe = useSession((s) => s.setMe);
  const inRoom = useRoom((s) => s.room !== null);
  const go = useUi((s) => s.go);
  const flash = useUi((s) => s.flash);
  const [draft, setDraft] = useState<Appearance | null>(null);
  const [tab, setTab] = useState<Tab>('body');
  const [ask, setAsk] = useState<'buy' | 'leave' | null>(null);
  const [busy, run] = useBusy();
  const look = draft ?? me?.appearance ?? null;
  const cast = useMemo(() => (look ? [{ appearance: look, anim: (tab === 'victory' ? 'celebrate' : 'idle') as AnimId }] : []), [look, tab]);
  useEffect(() => { setDraft(null); }, [me?.id]);
  if (!me || !look) return <></>;

  const set = (patch: Partial<Appearance>) => setDraft({ ...look, ...patch });
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(me.appearance);
  const missing = unpaid(me, look);
  const cost = missing.reduce((s, d) => s + d.price, 0);
  const tooLow = missing.find((d) => d.minLevel > me.level);
  const leave = () => { setDraft(null); go('menu'); };

  const save = () => run(async () => {
    try {
      let owner = me;
      for (const d of missing) { owner = await rest.buy({ cosmeticId: d.id }); setMe(owner); }
      const saved = await rest.saveAppearance(look);
      setMe(saved);
      if (inRoom) await game.command('room:appearance', { appearance: look });
      setDraft(null);
      flash({ key: 'look.saved' }, 'good');
      sfx(missing.length ? 'coins' : 'ui_open');
    } catch (e) {
      game.fail(toMsg(e));
    }
  });

  // The dice deals clothes; an aura or a horse already chosen stays.
  const dice = () => setDraft({ ...look, ...randomAppearance(new Rng(`dice-${Date.now()}-${Math.random()}`), new Set(me.owned)) });
  const slot = [...WEARABLE, ...EXTRAS].find((s) => s === tab);
  const horse = COSMETICS_BY_ID.get(wornId(look, 'horse'));
  return (
    <Page title={t('look.title')} wide className="customize-page" onBack={() => (dirty ? setAsk('leave') : leave())} actions={<Wallet big />}>
      <div className="customize">
        <nav className="slot-rail leather" role="tablist" aria-label={t('look.title')} aria-orientation="vertical">
          {TABS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'on' : ''} onClick={() => { sfx('ui_click'); setTab(x.id); }}><Icon name={x.icon} /><span>{t(`slot.${x.id}`)}</span></button>
          ))}
        </nav>
        <section className="paper look-panel" role="tabpanel" aria-label={t(`slot.${tab}`)}>
          <h2>{t(`slot.${tab}`)}</h2>
          <div className="look-scroll">
            {tab === 'body' && <><Choices label={t('look.build')} kind="body" options={BODY_TYPES} value={look.body} onChange={(body) => set({ body })} /><Swatches label={t('look.skin')} colors={SKIN_TONES} value={look.skin} onChange={(skin) => set({ skin })} /></>}
            {tab === 'face' && <Choices label={t('look.expression')} kind="face" options={FACE_STYLES} value={look.face} onChange={(face) => set({ face })} />}
            {tab === 'hair' && <><Choices label={t('look.cut')} kind="hair" options={HAIR_STYLES} value={look.hair} onChange={(hair) => set({ hair })} /><Swatches label={t('look.hairColor')} colors={HAIR_COLORS} value={look.hairColor} onChange={(hairColor) => set({ hairColor })} /></>}
            {tab === 'beard' && <><Choices label={t('look.beard')} kind="beard" options={BEARD_STYLES} value={look.beard} onChange={(beard) => set({ beard })} /><Swatches label={t('look.hairColor')} colors={HAIR_COLORS} value={look.hairColor} onChange={(hairColor) => set({ hairColor })} /></>}
            {tab === 'horse' ? <p className="note">{t('look.horseNote')}</p> : null}
            {slot ? (
              <div className="items" role="radiogroup" aria-label={t(`slot.${slot}`)}>
                {cosmeticsFor(slot).map((d) => <ItemCard key={d.id} def={d} me={me} base={me.appearance} selected={wornId(look, slot) === d.id} onSelect={() => setDraft(wear(look, d))} />)}
              </div>
            ) : null}
          </div>
        </section>
        <section className="look-stage">
          <Stage scene="closeup" characters={cast} />
          <EffectLayer effect={wornId(look, 'effect')} />
          {tab === 'victory' ? <VictoryLayer key={wornId(look, 'victory')} victory={wornId(look, 'victory')} /> : null}
          {horse && horse.colors.length > 0 ? <HorseTag def={horse} /> : null}
          <div className="look-actions">
            <Button variant="dark" icon="dice" onClick={dice}>{t('look.dice')}</Button>
            {dirty ? <Button variant="dark" icon="restart" onClick={() => setDraft(null)}>{t('look.undo')}</Button> : null}
            <Button variant="primary" size="lg" busy={busy} disabled={!dirty || tooLow !== undefined || cost > me.dollars} onClick={() => (missing.length ? setAsk('buy') : void save())}>
              {missing.length ? t('look.buySave', { n: formatNumber(cost) }) : t('look.save')}
            </Button>
            {tooLow ? <p className="look-why">{t('look.needLevel', { item: t(tooLow.nameKey), n: tooLow.minLevel })}</p> : cost > me.dollars ? <p className="look-why">{t('look.needMoney', { n: formatNumber(cost - me.dollars) })}</p> : null}
          </div>
        </section>
      </div>
      {ask === 'buy' ? <Confirm title={t('shop.confirm.title')} text={t('look.confirmBuy', { items: missing.map((d) => t(d.nameKey)).join(', '), n: formatNumber(cost) })} action={t('shop.buy')} onClose={() => setAsk(null)} onConfirm={() => void save()} /> : null}
      {ask === 'leave' ? <Confirm title={t('look.leave.title')} text={t('look.leave.text')} action={t('look.leave.go')} danger onClose={() => setAsk(null)} onConfirm={leave} /> : null}
    </Page>
  );
}
