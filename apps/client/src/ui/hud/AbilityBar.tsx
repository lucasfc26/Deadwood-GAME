import type { AbilityCmd, AbilityState } from '@deadwood/protocol';
import type { AbilityDef } from '@deadwood/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatClock, t, tError, tm } from '../../i18n';
import { serverClock } from '../../net';
import { useMatch } from '../../state';
import { useSeats } from '../colors';
import { abilityDef } from '../content';
import { Brand, Button, Icon, Modal, Portrait, useBusy, useReducedMotion, useServerNow, useSignal } from '../kit';
import { sfx, useServices } from '../services';

export interface AbilitySlot {
  state: AbilityState;
  def: AbilityDef;
}
export function useAbilitySlots(): AbilitySlot[] {
  const abilities = useMatch((s) => s.self?.abilities);
  return (abilities ?? []).flatMap((state) => { const def = abilityDef(state.abilityId); return def ? [{ state, def }] : []; });
}
/** Why an ability cannot be used right now; null = ready. */
export function blockedReason(slot: AbilitySlot, now: number): string | null {
  const { state } = slot;
  if (state.blocked) return tError(state.blocked);
  if (state.usesLeftMatch === 0) return t('ability.why.match');
  if (state.usesLeftPhase === 0) return t('ability.why.phase');
  if (state.readyAt > now) return t('ability.why.cooldown', { time: formatClock(state.readyAt - now) });
  return null;
}

function usePicker() {
  const { game, audio } = useServices();
  const [picking, setPicking] = useState<AbilityDef | null>(null);
  const activate = useCallback((slot: AbilitySlot) => {
    const why = blockedReason(slot, serverClock.now());
    if (why) { game.fail({ key: 'ability.blocked', params: { why } }); return; }
    const { def } = slot;
    if (useMatch.getState().targeting?.abilityId === def.id) { game.setTargeting(null); return; }
    audio.play('ui_open');
    if (def.target === 'none') { void game.command('ability:use', { abilityId: def.id, target: {} }); return; }
    const inWorld = def.targetRules.range !== null && (def.target === 'player' || def.target === 'body' || def.target === 'place');
    if (inWorld) game.setTargeting({ abilityId: def.id, target: def.target as 'player' | 'body' | 'place', range: def.targetRules.range });
    else { game.setTargeting(null); setPicking(def); }
  }, [game, audio]);
  return { picking, close: () => setPicking(null), activate };
}

export function AbilityBar() {
  const slots = useAbilitySlots();
  const targeting = useMatch((s) => s.targeting);
  const alive = useMatch((s) => s.self?.alive ?? false);
  const now = useServerNow(250);
  const { picking, close, activate } = usePicker();
  const live = useRef(slots);
  live.current = slots;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^[1-4]$/.test(e.key) || isTyping() || document.querySelector('.modal')) return;
      const slot = live.current[Number(e.key) - 1];
      if (slot) activate(slot);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [activate]);
  if (!alive || slots.length === 0) return null;
  return (
    <div className="abilities" role="toolbar" aria-label={t('hud.abilities')}>
      {slots.map((slot, i) => {
        const { def, state } = slot;
        const why = blockedReason(slot, now);
        const cooling = state.readyAt > now && def.cooldownMs > 0;
        const left = state.usesLeftPhase ?? state.usesLeftMatch;
        return (
          <button
            key={def.id} type="button" className={`ability ${why ? 'is-blocked' : ''} ${targeting?.abilityId === def.id ? 'is-aiming' : ''}`} aria-disabled={why !== null} aria-describedby={`ab-${def.id}`} aria-keyshortcuts={String(i + 1)}
            style={cooling ? ({ '--cool': Math.min(1, (state.readyAt - now) / def.cooldownMs) } as React.CSSProperties) : undefined}
            onPointerEnter={() => sfx('ui_hover')} onClick={() => activate(slot)}
          >
            <span className="ability-face"><Icon name={def.icon} />{cooling ? <span className="ability-cool"><b>{Math.ceil((state.readyAt - now) / 1000)}</b></span> : why ? <span className="ability-lock"><Icon name={state.blocked || left !== 0 ? 'lock' : 'hourglass'} /></span> : null}</span>
            <kbd>{i + 1}</kbd>
            {left !== null && left > 0 ? <span className="ability-uses" aria-hidden>{left > 5 ? left : Array.from({ length: left }, (_, k) => <i key={k} />)}</span> : null}
            <span className="ability-name">{t(def.nameKey)}</span>
            <span className="ability-card" role="tooltip" id={`ab-${def.id}`}>
              <b>{t(def.nameKey)}</b><span>{t(def.descKey)}</span>
              <small>{def.phases.map((p) => t(`phase.${p}`)).join(' · ')}{state.usesLeftMatch !== null ? ` · ${t('ability.leftMatch', { n: state.usesLeftMatch })}` : ''}</small>
              {why ? <em><Icon name="lock" />{why}</em> : <em className="ready">{t(`ability.how.${def.target}`)}</em>}
            </span>
          </button>
        );
      })}
      {picking ? <TargetPicker def={picking} onClose={close} /> : null}
    </div>
  );
}

export const isTyping = (): boolean => {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['range', 'checkbox', 'button', 'radio'].includes(el.type));
};

export function TargetingBanner() {
  const { game } = useServices();
  const targeting = useMatch((s) => s.targeting);
  const you = useMatch((s) => s.you);
  if (!targeting) return null;
  const def = abilityDef(targeting.abilityId);
  if (!def) return null;
  return (
    <div className="targeting" role="status">
      <Icon name={def.icon} /><span><b>{t(def.nameKey)}</b>{t(`ability.aim.${targeting.target}`)}</span>
      {def.targetRules.allowSelf && you && def.target === 'player' ? <Button size="sm" variant="brass" onClick={() => { game.setTargeting(null); void game.command('ability:use', { abilityId: def.id, target: { playerId: you } }); }}>{t('ability.onMe')}</Button> : null}
      <Button size="sm" variant="quiet" sound="ui_close" onClick={() => game.setTargeting(null)}>{t('common.cancel')} <kbd>Esc</kbd></Button>
    </div>
  );
}

/** Targets that are not something to click in the world: distant people, places by name, papers, two people, a letter. */
function TargetPicker({ def, onClose }: { def: AbilityDef; onClose: () => void }) {
  const { game } = useServices();
  const players = useMatch((s) => s.players);
  const evidence = useMatch((s) => s.evidence);
  const allies = useMatch((s) => s.self?.allies);
  const you = useMatch((s) => s.you);
  const town = useSignal(game.town);
  const seat = useSeats();
  const [first, setFirst] = useState<string | null>(null);
  const [second, setSecond] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, run] = useBusy();
  const isPlayers = def.target === 'player' || def.target === 'player_text' || def.target === 'two_players';
  // A forger may choose whose name goes in the document; without a choice the engine picks someone.
  const tampering = def.target === 'evidence' && def.effects.some((e) => e.type === 'tamper_evidence');
  // What has already been read aloud at a trial can no longer be rewritten.
  const papers = tampering ? evidence.filter((e) => e.sharedBy === null) : evidence;
  const people = players.filter((p) => p.alive && (def.targetRules.allowSelf || p.id !== you) && (def.targetRules.allowAllies || !allies?.some((a) => a.id === p.id)));
  const ready = first !== null && (def.target !== 'two_players' || second !== null) && (def.target !== 'player_text' || text.trim().length > 0);
  const target: AbilityCmd['target'] = def.target === 'evidence' ? { evidenceId: first ?? '', ...(second ? { playerId: second } : {}) } : def.target === 'place' ? { placeId: first ?? '' }
    : { playerId: first ?? '', ...(second ? { secondPlayerId: second } : {}), ...(def.target === 'player_text' ? { text: text.trim() } : {}) };
  const grid = (value: string | null, set: (id: string) => void, label: string, exclude?: string | null, list = people) => (
    <div className="pick-people" role="radiogroup" aria-label={label}>
      {list.filter((p) => p.id !== exclude).map((p) => {
        const s = seat(p.id);
        return <button key={p.id} type="button" role="radio" aria-checked={value === p.id} className={value === p.id ? 'on' : ''} style={{ '--seat': s?.color } as React.CSSProperties} onClick={() => { sfx('ui_click'); set(p.id); }}><Portrait appearance={p.appearance} size={96} /><span><Brand seat={s?.index ?? 0} />{p.name}</span></button>;
      })}
    </div>
  );
  return (
    <Modal title={t(def.nameKey)} onClose={onClose} className="modal-md">
      <form className="stack picker" onSubmit={(e) => { e.preventDefault(); if (ready) void run(async () => { if (await game.command('ability:use', { abilityId: def.id, target })) onClose(); }); }}>
        <p className="lead">{t(def.descKey)}</p>
        {isPlayers ? <><h3>{t(def.target === 'two_players' ? 'pick.listener' : def.target === 'player_text' ? 'pick.recipient' : 'pick.player')}</h3>{grid(first, setFirst, t('pick.player'), second)}</> : null}
        {def.target === 'two_players' ? <><h3>{t('pick.about')}</h3>{grid(second, setSecond, t('pick.about'), first, players.filter((p) => p.alive && p.id !== you))}</> : null}
        {def.target === 'player_text' ? <label className="field"><span className="label">{t('pick.letter')}</span><textarea className="input letter" rows={3} maxLength={140} value={text} onChange={(e) => setText(e.target.value)} /><small className="field-note">{140 - text.length}</small></label> : null}
        {def.target === 'place' ? (
          <div className="pick-places" role="radiogroup" aria-label={t('pick.place')}>
            {(town?.map.buildings ?? []).map((b) => <button key={b.id} type="button" role="radio" aria-checked={first === b.id} className={`chip ${first === b.id ? 'on' : ''}`} onClick={() => { sfx('ui_click'); setFirst(b.id); }}>{b.name}</button>)}
          </div>
        ) : null}
        {def.target === 'evidence' ? (papers.length === 0 ? <p className="note">{t('pick.noEvidence')}</p> : (
          <div className="pick-evidence" role="radiogroup" aria-label={t('pick.evidence')}>
            {papers.map((e) => <button key={e.id} type="button" role="radio" aria-checked={first === e.id} className={first === e.id ? 'on' : ''} onClick={() => { sfx('paper'); setFirst(e.id); }}><Icon name={e.type} /><span>{tm(e.text)}<small>{t('note.when', { round: e.round, clock: e.clock, place: e.placeName })}</small></span></button>)}
          </div>
        )) : null}
        {tampering && papers.length > 0 ? <><h3>{t('pick.framed')}</h3>{grid(second, setSecond, t('pick.framed'), null, people)}</> : null}
        <div className="row end"><Button variant="ink" onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" icon={def.icon} disabled={!ready} busy={busy}>{t('pick.go')}</Button></div>
      </form>
    </Modal>
  );
}

/** Wind-up / interaction progress. Driven by a signal and a CSS animation: no React render per frame. */
export function BusyRing() {
  const { game } = useServices();
  const still = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const show = (until: number) => {
      const el = ref.current;
      if (!el) return;
      const ms = until - serverClock.now();
      el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
      el.hidden = ms < 120;
      if (ms < 120) return;
      const bar = el.firstElementChild as HTMLElement;
      bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: ms, easing: still ? 'steps(4)' : 'linear', fill: 'forwards' }).onfinish = () => { el.hidden = true; };
    };
    show(game.busyUntil.value);
    return game.busyUntil.subscribe(show);
  }, [game, still]);
  return <div ref={ref} className="busy-bar" role="progressbar" aria-label={t('hud.busy')} hidden><i /></div>;
}
