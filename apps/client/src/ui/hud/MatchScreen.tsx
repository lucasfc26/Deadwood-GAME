import { COSMETICS_BY_ID } from '@deadwood/game-data';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { useMatch, useSession, useSettings, useUi } from '../../state';
import { useSeats } from '../colors';
import { Button, Confirm, Icon, Modal, useEscape, useSignal, overlayDepth } from '../kit';
import { HowToPanel } from '../screens/HowTo';
import { SettingsPanel } from '../screens/Settings';
import { sfx, useServices } from '../services';
import { ownedOf } from '../wardrobe';
import { AbilityBar, BusyRing, isTyping, TargetingBanner } from './AbilityBar';
import { Chat } from './Chat';
import { Coach, GuideArrow } from './Coach';
import { CrisisBanner, DangerVeil, ReportButton, SabotageMenu } from './Crisis';
import { MapPanel, Minimap } from './Minimap';
import { AbilitiesPanel, Dock, InfoPanel, InventoryPanel, NotebookPanel } from './Panels';
import { MeetingSplash, NewsPaper } from './News';
import { RolePanel } from './RolePanel';
import { RoleReveal } from './RoleReveal';
import { Countdown, DuelCoach, GunHud, KillFeed, ScorePanel, useDuel } from './Shootout';
import { TaskOverlay } from './Task';
import { Toasts } from './Toasts';
import { PhasePlate } from './TopBar';
import { TrialPanel, Verdict } from './Trial';
import '../styles/hud.css';
import '../styles/drama.css';

function HoverPrompt() {
  const hover = useMatch((s) => s.hover);
  const targeting = useMatch((s) => s.targeting);
  const seat = useSeats();
  const { game } = useServices();
  const bells = useMatch((s) => s.self?.bells ?? null);
  const box = useRef<HTMLDivElement>(null);
  const shown = hover !== null && targeting === null;
  // The camera moves on every frame and so must the prompt: React only decides what it says.
  useLayoutEffect(() => {
    if (!shown) return;
    const move = ({ x, y }: { x: number; y: number }) => { if (box.current) box.current.style.transform = `translate(${x}px, ${y}px)`; };
    move(game.hoverAt.value);
    return game.hoverAt.subscribe(move);
  }, [game, shown]);
  if (!hover || targeting) return null;
  const who = hover.kind === 'player' ? seat(hover.id) : null;
  return (
    <div ref={box} className={`prompt ${hover.inRange ? '' : 'is-far'}`} role="status">
      <span className="prompt-box">{hover.inRange ? <kbd>E</kbd> : <Icon name="footprint" />}<span>{who ? <b>{who.player.name}</b> : null}{t(hover.labelKey)}{hover.inRange ? null : <small>{t('hud.closer')}</small>}{hover.inRange && hover.labelKey === 'interact.ring_bell' ? <small>{t(bells === null ? 'hud.bell' : bells > 0 ? 'hud.bell.left' : 'hud.bell.none', { n: bells ?? 0 })}</small> : null}</span></span>
    </div>
  );
}

function Emotes({ onClose }: { onClose: () => void }) {
  const { game } = useServices();
  const me = useSession((s) => s.me);
  useEscape(onClose);
  if (!me) return null;
  return (
    <div className="emotes leather" role="menu" aria-label={t('hud.emotes')}>
      {ownedOf(me, 'gesture').map((d, i) => <button key={d.id} type="button" role="menuitem" autoFocus={i === 0} onClick={() => { sfx('ui_click'); void game.command('player:emote', { cosmeticId: d.id }); onClose(); }}><Icon name={d.shape === 'talk' ? 'hat' : d.shape === 'suspicious' ? 'witness' : d.shape === 'celebrate' ? 'victory' : 'hand'} />{t(COSMETICS_BY_ID.get(d.id)?.nameKey ?? d.id)}</button>)}
    </div>
  );
}

function LoadingTown() {
  const loading = useMatch((s) => s.loading);
  const matchId = useMatch((s) => s.matchId);
  if (loading === null) return null;
  const tip = 1 + ([...(matchId ?? '')].reduce((n, c) => n + c.charCodeAt(0), 0) % 6);
  return (
    <div className="town-loading" role="status">
      <Icon name="compass" size="5rem" /><h2>{t('load.title')}</h2>
      <span className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(loading * 100)} aria-label={t('load.title')}><i style={{ width: `${Math.max(4, loading * 100)}%` }} /></span>
      <p>{t(`load.tip.${tip}`)}</p>
    </div>
  );
}

export default function MatchScreen() {
  const { game } = useServices();
  const world = useRef<HTMLDivElement>(null);
  const chatInput = useRef<HTMLInputElement>(null);
  const panel = useUi((s) => s.panel);
  const openPanel = useUi((s) => s.openPanel);
  const targeting = useMatch((s) => s.targeting);
  const trial = useMatch((s) => s.trial);
  const alive = useMatch((s) => s.self?.alive ?? true);
  const jailed = useMatch((s) => s.players.some((p) => p.id === s.you && p.cell !== undefined));
  const finished = useMatch((s) => s.phase?.phase === 'FINISHED');
  const duel = useDuel();
  const depth = useSignal(overlayDepth);
  const [typing, setTyping] = useState(false);
  const [emotes, setEmotes] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const close = () => openPanel(null);

  useEffect(() => (world.current ? game.attachView(world.current) : undefined), [game]);
  useEffect(() => {
    const check = () => setTimeout(() => setTyping(isTyping()));
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', check);
    return () => { document.removeEventListener('focusin', check); document.removeEventListener('focusout', check); };
  }, []);
  const inputEnabled = !typing && depth === 0;
  useEffect(() => { game.setInputEnabled(inputEnabled); }, [game, inputEnabled]);

  // Lowest layer of Esc: first drop the aim, then open the pause panel.
  useEscape(() => { if (useMatch.getState().targeting) game.setTargeting(null); else openPanel('settings'); });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping()) return;
      const ui = useUi.getState();
      const busyElsewhere = overlayDepth.value > (ui.panel ? 1 : 0);
      if (busyElsewhere) return;
      const panels: Record<string, 'info' | 'map' | 'notebook' | 'inventory' | 'abilities'> = { Tab: 'info', m: 'map', j: 'notebook', i: 'inventory', k: 'abilities' };
      if (useMatch.getState().shootout && e.key !== 'm' && e.key !== 'M' && (e.key === 'Tab' || /^[jik]$/i.test(e.key))) { if (e.key === 'Tab' && !ui.panel) e.preventDefault(); return; }
      const target = panels[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (target) {
        // Inside a dialog Tab must keep moving the focus; only the panel it opened may be closed with it.
        if (e.key === 'Tab' && ui.panel && ui.panel !== 'info') return;
        e.preventDefault();
        if (!e.repeat) ui.togglePanel(target);
        return;
      }
      if (ui.panel) return;
      const onButton = document.activeElement instanceof HTMLButtonElement;
      if (e.key.toLowerCase() === 'c' || (e.key === 'Enter' && !onButton)) {
        e.preventDefault();
        useSettings.getState().update({ chatOpen: true });
        requestAnimationFrame(() => chatInput.current?.focus());
      }
      if (e.key.toLowerCase() === 'g') setEmotes((v) => !v);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <main className={`match ${trial ? 'in-trial' : ''} ${alive ? '' : 'is-ghost'} ${targeting ? 'is-aiming' : ''}`}>
      <div ref={world} className="world" />
      {duel ? null : <DangerVeil />}
      <GuideArrow />
      <HoverPrompt />
      <div className="hud">
        <div className="hud-tl">{duel ? <ScorePanel /> : <RolePanel />}</div>
        <div className="hud-top"><PhasePlate />{duel ? <DuelCoach /> : <><CrisisBanner /><Coach /></>}{alive || finished ? null : <p className="ghost-note"><Icon name={jailed ? 'handcuffs' : 'skull'} />{t(duel ? 'duel.ghost' : jailed ? 'hud.jailNote' : 'hud.ghostNote')}</p>}</div>
        <div className="hud-tr">{trial ? <TrialPanel /> : <Minimap />}{duel ? <KillFeed /> : null}<Toasts /></div>
        <div className="hud-bl"><Chat inputRef={chatInput} docked={trial !== null} /></div>
        <div className="hud-bottom"><TargetingBanner /><BusyRing />{duel ? <GunHud /> : trial ? null : <><TaskOverlay /><ReportButton /><div className="row tools"><AbilityBar /><SabotageMenu /></div></>}</div>
        <div className="hud-br">
          {emotes ? <Emotes onClose={() => setEmotes(false)} /> : null}
          {alive ? <button type="button" className="ibtn" aria-label={`${t('hud.emotes')} (G)`} data-tip={`${t('hud.emotes')} (G)`} data-tip-at="left" aria-expanded={emotes} onClick={() => setEmotes((v) => !v)}><Icon name="hand" /></button> : null}
          <Dock />
        </div>
      </div>
      {duel ? <Countdown /> : <><Verdict /><MeetingSplash /><NewsPaper /></>}
      <LoadingTown />
      {duel ? null : <RoleReveal />}
      {panel === 'info' ? <InfoPanel onClose={close} /> : panel === 'map' ? <MapPanel onClose={close} /> : panel === 'notebook' ? <NotebookPanel onClose={close} /> : panel === 'inventory' ? <InventoryPanel onClose={close} />
        : panel === 'abilities' ? <AbilitiesPanel onClose={close} /> : panel === 'howto' ? <Modal title={t('menu.howto')} onClose={close} className="modal-lg"><HowToPanel /></Modal>
          : panel === 'settings' ? (
            <Modal title={t('menu.settings')} onClose={close} className="modal-lg">
              <SettingsPanel />
              <div className="row end"><Button variant="ink" icon="help" onClick={() => openPanel('howto')}>{t('menu.howto')}</Button><Button variant="ink" icon="exit" onClick={() => setLeaving(true)}>{t('hud.leave')}</Button><Button variant="primary" onClick={close}>{t('hud.resume')}</Button></div>
            </Modal>
          ) : null}
      {leaving ? <Confirm title={t('hud.leave')} text={t('hud.leave.text')} action={t('hud.leave')} danger onClose={() => setLeaving(false)} onConfirm={() => void game.leaveRoom()} /> : null}
    </main>
  );
}
