import type { GameResult, TimelineEntry } from '@deadwood/protocol';
import { generateTown } from '@deadwood/game-core';
import type { FactionId, Phase, RoleId, TownMap } from '@deadwood/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatClock, t, tm } from '../../i18n';
import { useMatch, useSettings } from '../../state';
import { factionClass, seatOf } from '../colors';
import { roleDef, roleIcon } from '../content';
import { drawToken, fitTown, project, sizeCanvas, type Projection } from '../hud/mapDraw';
import { PHASE_ICON } from '../hud/TopBar';
import { Brand, Button, Icon, IconButton, Segmented, Toggle, useEscape, useReducedMotion } from '../kit';
import { sfx, useServices } from '../services';
import { deathTime, directorSpeed, focusAt, momentIndex, phaseAt, poseAt, replayDuration, sortTimeline, trailOf } from './replay';
import { drawSurvey } from './survey';

const SPEEDS = ['8', '20', '45'] as const;
type Speed = (typeof SPEEDS)[number];
const TRAIL_MS = 22_000;
/** The town is inked once at this multiple of the fitted size, then only panned and scaled. */
const SHEET = 2;

interface Actor {
  id: string;
  name: string;
  role: RoleId;
  faction: FactionId;
  color: string;
  seat: number;
  track: readonly number[];
  diedAt: number | null;
}
interface Camera { x: number; y: number; z: number }

function useTown(): TownMap | null {
  const { game } = useServices();
  const seed = useMatch((s) => s.townSeed);
  return useMemo(() => game.town.value?.map ?? (seed ? generateTown(seed) : null), [game, seed]);
}

/** Night falls over the paper gradually around each change of phase. */
function nightness(phases: GameResult['replay']['phases'], t: number): number {
  const p = phaseAt(phases, t);
  if (p?.phase !== 'NIGHT') return 0;
  const edge = Math.min(6000, (p.to - p.from) / 4);
  return Math.min(1, (t - p.from) / edge, Math.max(0, (p.to - t) / edge));
}

export function TruthScreen({ result, onClose }: { result: GameResult; onClose: () => void }) {
  const map = useTown();
  const publicPlayers = useMatch((s) => s.players);
  const safe = useSettings((s) => s.safeColors);
  const still = useReducedMotion();
  const { replay } = result;
  const duration = useMemo(() => replayDuration(replay), [replay]);
  const timeline = useMemo(() => sortTimeline(result.timeline), [result]);
  const actors = useMemo<Actor[]>(() => result.players.map((p, i) => {
    const seat = seatOf(publicPlayers, p.id, safe);
    const track = replay.tracks[p.id] ?? [];
    return { id: p.id, name: p.name, role: p.role, faction: p.faction, color: seat?.color ?? '#b88b4a', seat: seat?.index ?? i, track, diedAt: deathTime(track, replay.stepMs) };
  }), [result, replay, publicPlayers, safe]);

  const canvas = useRef<HTMLCanvasElement>(null);
  const time = useRef(0);
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(!still);
  const [speed, setSpeed] = useState<Speed>('20');
  const [director, setDirector] = useState(true);
  const [solo, setSolo] = useState<string | null>(null);
  const [allRoutes, setAllRoutes] = useState(false);
  const camera = useRef<Camera>({ x: 0, y: 0, z: 1 });
  const manual = useRef<Camera | null>(null);
  const live = useRef({ playing, speed, director, solo, allRoutes, still });
  live.current = { playing, speed, director, solo, allRoutes, still };
  useEscape(onClose);

  const seek = useCallback((t: number) => { time.current = Math.min(duration, Math.max(0, t)); setShown(time.current); }, [duration]);
  const jump = useCallback((e: TimelineEntry) => { sfx('ui_click'); seek(e.t - 1800); setPlaying(true); }, [seek]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !map) return;
    let sheet: HTMLCanvasElement | null = null;
    let dusk: HTMLCanvasElement | null = null;
    let sheetFor = '';
    let raf = 0;
    let last = performance.now();
    let pushed = 0;
    let cue = momentIndex(timeline, time.current);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, now - last);
      last = now;
      const o = live.current;
      const focus = focusAt(timeline, time.current);
      if (o.playing) {
        time.current = Math.min(duration, time.current + dt * (o.director ? directorSpeed(Number(o.speed), focus) : Number(o.speed)));
        if (time.current >= duration) setPlaying(false);
      }
      if (now - pushed > 90) { pushed = now; setShown(time.current); }
      const i = momentIndex(timeline, time.current);
      if (i > cue && o.playing) { const e = timeline[i]; if (e && e.importance === 3) sfx('gavel', 0.5); else sfx('paper', 0.35); }
      cue = i;

      const s = sizeCanvas(el);
      if (!s) return;
      const { g, w, h, dpr } = s;
      const base = fitTown(map, w, h, 18);
      const key = `${w}x${h}`;
      if (key !== sheetFor || !sheet) {
        sheet = document.createElement('canvas');
        sheet.width = Math.round(w * SHEET);
        sheet.height = Math.round(h * SHEET);
        const sg = sheet.getContext('2d');
        if (sg) drawSurvey(sg, map, { scale: base.scale * SHEET, ox: base.ox * SHEET, oy: base.oy * SHEET }, true);
        // The same sheet by moonlight, laid over the day one: a tint on the screen canvas would also colour the empty table around it.
        dusk = document.createElement('canvas');
        dusk.width = sheet.width;
        dusk.height = sheet.height;
        const dg = dusk.getContext('2d');
        if (dg) {
          dg.drawImage(sheet, 0, 0);
          dg.globalCompositeOperation = 'multiply';
          dg.fillStyle = '#7f88c4';
          dg.fillRect(0, 0, dusk.width, dusk.height);
          dg.globalCompositeOperation = 'destination-in';
          dg.drawImage(sheet, 0, 0);
        }
        sheetFor = key;
      }
      // Camera: the director pushes in on key moments, a drag or wheel takes over.
      const home: Camera = { x: w / 2, y: h / 2, z: 1 };
      let goal = manual.current ?? home;
      const lead = o.solo ? actors.find((a) => a.id === o.solo) : undefined;
      if (o.director && !manual.current && !(o.allRoutes && !lead)) {
        const pose = lead ? poseAt(lead.track, replay.stepMs, time.current) : null;
        const spot = focus ?? pose;
        if (spot) { const c = project(base, spot.x, spot.y); goal = { x: c.x, y: c.y, z: focus ? 2.3 : 1.7 }; }
      }
      const cam = camera.current;
      if (cam.x === 0 && cam.y === 0) Object.assign(cam, home);
      const ease = o.still ? 1 : 1 - Math.exp(-dt / (manual.current ? 60 : 420));
      cam.x += (goal.x - cam.x) * ease; cam.y += (goal.y - cam.y) * ease; cam.z += (goal.z - cam.z) * ease;
      const halfW = w / 2 / cam.z;
      const halfH = h / 2 / cam.z;
      const cx = Math.min(w - halfW, Math.max(halfW, cam.x));
      const cy = Math.min(h - halfH, Math.max(halfH, cam.y));
      const view: Projection = { scale: base.scale * cam.z, ox: (base.ox - cx) * cam.z + w / 2, oy: (base.oy - cy) * cam.z + h / 2 };

      g.clearRect(0, 0, w, h);
      const paste = (from: HTMLCanvasElement) => g.drawImage(from, (cx - halfW) * SHEET, (cy - halfH) * SHEET, halfW * 2 * SHEET, halfH * 2 * SHEET, 0, 0, w, h);
      if (sheet) paste(sheet);
      const night = nightness(replay.phases, time.current);
      if (dusk && night > 0) { g.globalAlpha = night; paste(dusk); g.globalAlpha = 1; }
      drawPeople(g, view, night, focus);
      void dpr;
    };

    const drawPeople = (g: CanvasRenderingContext2D, view: Projection, night: number, focus: TimelineEntry | null) => {
      const o = live.current;
      const t = time.current;
      const r = Math.max(8, Math.min(17, view.scale * 0.95));
      const lift = (level: number) => (level > 0 ? r * 1.1 : 0);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const a of actors) {
        const faded = o.solo !== null && o.solo !== a.id;
        if (faded) continue;
        const trace = (from: number, to: number, alpha: number, width: number, halo = night > 0.5 ? '#12142a' : '#3a2416') => {
          g.globalAlpha = alpha;
          for (const line of trailOf(a.track, replay.stepMs, from, to)) {
            g.beginPath();
            line.forEach((p, i) => { const c = project(view, p.x, p.y); if (i) g.lineTo(c.x, c.y - lift(p.level)); else g.moveTo(c.x, c.y - lift(p.level)); });
            g.lineWidth = width + 2; g.strokeStyle = halo; g.stroke();
            g.lineWidth = width; g.strokeStyle = a.color; g.stroke();
          }
        };
        if (o.allRoutes || o.solo === a.id) { const span = phaseAt(replay.phases, t); trace(span && !o.allRoutes ? span.from : 0, t, 0.75, 2, '#f6ebcf66'); }
        for (let k = 0; k < 3; k++) trace(t - TRAIL_MS * ((3 - k) / 3), t - TRAIL_MS * ((2 - k) / 3), 0.25 + k * 0.3, 2 + k);
        g.globalAlpha = 1;
      }
      if (focus) {
        const c = project(view, focus.x, focus.y);
        const k = ((performance.now() / 1100) % 1);
        for (const [phase, alpha] of [[k, 1 - k], [(k + 0.5) % 1, 1 - ((k + 0.5) % 1)]] as const) {
          g.globalAlpha = o.still ? 0.8 : alpha;
          g.beginPath(); g.ellipse(c.x, c.y, r * (1.6 + (o.still ? 1 : phase * 3)), r * (0.8 + (o.still ? 0.5 : phase * 1.5)), 0, 0, 7);
          g.lineWidth = 3; g.strokeStyle = focus.importance === 3 ? '#b3261e' : '#8d6a1f'; g.stroke();
        }
        g.globalAlpha = 1;
      }
      const standing = actors.map((a) => ({ a, p: poseAt(a.track, replay.stepMs, t) })).filter((x): x is { a: Actor; p: NonNullable<ReturnType<typeof poseAt>> } => x.p !== null).sort((m, n) => m.p.x + m.p.y - n.p.x - n.p.y);
      for (const { a, p } of standing) {
        const dim = o.solo !== null && o.solo !== a.id;
        if (!p.alive) {
          // The mark stays where the body fell, not where the ghost wandered.
          const at = poseAt(a.track, replay.stepMs, Math.max(0, (a.diedAt ?? 0) - replay.stepMs)) ?? p;
          const c = project(view, at.x, at.y);
          g.globalAlpha = dim ? 0.25 : 0.9;
          for (const [width, color] of [[6, '#fff1d0'], [3, '#9c1f19']] as const) { g.beginPath(); g.moveTo(c.x - r * 0.7, c.y - r * 0.7); g.lineTo(c.x + r * 0.7, c.y + r * 0.7); g.moveTo(c.x + r * 0.7, c.y - r * 0.7); g.lineTo(c.x - r * 0.7, c.y + r * 0.7); g.lineWidth = width; g.strokeStyle = color; g.stroke(); }
          g.globalAlpha = 1;
          continue;
        }
        const c = project(view, p.x, p.y);
        const y = c.y - lift(p.level);
        if (p.level > 0) { g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x, y); g.lineWidth = 2; g.strokeStyle = '#3a2416'; g.stroke(); }
        const gang = a.faction === 'GANG';
        drawToken(g, c.x, y, focus?.actors.includes(a.id) ? r * 1.35 : r, a.color, a.seat, { dim, ring: gang ? '#9c1f19' : a.faction === 'NEUTRAL' ? '#8d6a1f' : '#1d1511' });
        if (!dim && (view.scale > 11 || o.solo === a.id || focus?.actors.includes(a.id))) {
          g.font = `600 ${Math.max(11, r * 0.95)}px Charter, "Sitka Text", Cambria, Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.lineWidth = 3.5; g.strokeStyle = '#f6ebcf'; g.strokeText(a.name, c.x, y + r + 3); g.fillStyle = '#2b1d14'; g.fillText(a.name, c.x, y + r + 3);
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [map, actors, replay, timeline, duration]);

  // Drag and wheel take the camera from the director.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let from: { x: number; y: number } | null = null;
    const take = () => (manual.current ??= { ...camera.current });
    const wheel = (e: WheelEvent) => { e.preventDefault(); const m = take(); m.z = Math.min(5, Math.max(1, m.z * Math.exp(-e.deltaY / 500))); if (m.z <= 1.001) manual.current = null; };
    const down = (e: PointerEvent) => { from = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (!from) return; const m = take(); m.x -= (e.clientX - from.x) / m.z; m.y -= (e.clientY - from.y) / m.z; from = { x: e.clientX, y: e.clientY }; };
    const up = () => { from = null; };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
  }, []);

  const toggle = useCallback(() => { sfx('ui_click'); if (time.current >= duration) seek(0); setPlaying((p) => !p); }, [duration, seek]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const inControl = document.activeElement instanceof HTMLInputElement;
      if (e.key === ' ' && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); toggle(); }
      if (inControl) return;
      if (e.key === 'ArrowRight') seek(time.current + 5000);
      if (e.key === 'ArrowLeft') seek(time.current - 5000);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [toggle, seek]);

  const index = momentIndex(timeline, shown);
  const current = timeline[index];
  const caption = current && shown - current.t < 12_000 ? current : null;
  const phase = phaseAt(replay.phases, shown);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }); }, [index, still]);

  return (
    <main className="truth">
      <header className="truth-head">
        <IconButton icon="left" label={t('truth.back')} tip="right" sound="ui_close" className="ibtn-lg" onClick={onClose} />
        <div><h1>{t('truth.title')}</h1><p>{t('truth.sub')}</p></div>
        {phase ? <span className={`truth-phase phase-${phase.phase.toLowerCase()}`}><Icon name={PHASE_ICON[phase.phase]} /><b>{t(`phase.${phase.phase}`)}</b>{phase.round > 0 ? <small>{t('truth.round', { n: phase.round })}</small> : null}</span> : null}
      </header>
      <ul className="truth-cast" aria-label={t('truth.cast')}>
        {actors.map((a) => {
          const dead = a.diedAt !== null && shown >= a.diedAt;
          return (
            <li key={a.id}><button type="button" aria-pressed={solo === a.id} className={`${factionClass(a.faction)} ${dead ? 'dead' : ''} ${solo && solo !== a.id ? 'dim' : ''}`} style={{ '--seat': a.color } as React.CSSProperties} onClick={() => { sfx('ui_click'); manual.current = null; setSolo(solo === a.id ? null : a.id); }}>
              <span className="cast-brand"><Brand seat={a.seat} /></span><span><b>{a.name}</b><small><Icon name={roleIcon(a.role)} />{t(roleDef(a.role).nameKey)}</small></span></button></li>
          );
        })}
      </ul>
      <div className="truth-map">
        {map ? <canvas ref={canvas} role="img" aria-label={t('truth.mapLabel')} /> : <p>{t('truth.noMap')}</p>}
        {caption ? <p key={caption.t} className={`truth-caption imp-${caption.importance}`} role="status"><time>{caption.clock}</time>{tm(caption.text)}</p> : null}
      </div>
      <section className="truth-moments" aria-label={t('truth.moments')}>
        <h2>{t('truth.moments')}</h2>
        <ol ref={list}>
          {timeline.map((e, i) => {
            const prev = timeline[i - 1];
            const head = !prev || prev.phase !== e.phase || prev.round !== e.round;
            return (
              <li key={i} className={head ? 'has-head' : ''}>{head ? <h3><Icon name={PHASE_ICON[e.phase]} />{t(`phase.${e.phase}`)} {e.round || ''}</h3> : null}
                <button type="button" aria-current={i === index} className={`imp-${e.importance} ${i <= index ? 'past' : ''}`} onClick={() => jump(e)}><time>{e.clock}</time><span>{tm(e.text)}</span></button></li>
            );
          })}
        </ol>
      </section>
      <footer className="truth-deck">
        <IconButton icon={playing ? 'pause' : shown >= duration ? 'restart' : 'play'} label={t(playing ? 'truth.pause' : 'truth.play')} className="ibtn-lg deck-play" sound={null} onClick={toggle} />
        <div className="scrub">
          <div className="scrub-track" aria-hidden>
            {replay.phases.map((p, i) => <span key={i} className={`band band-${bandOf(p.phase)}`} style={{ left: `${(p.from / duration) * 100}%`, width: `${((p.to - p.from) / duration) * 100}%` }} title={`${t(`phase.${p.phase}`)} ${p.round || ''}`} />)}
            {timeline.filter((e) => e.importance > 1).map((e, i) => <i key={i} className={`tick imp-${e.importance}`} style={{ left: `${(e.t / duration) * 100}%` }} />)}
            {actors.map((a) => (a.diedAt === null ? null : <span key={a.id} className="tick-death" style={{ left: `${(a.diedAt / duration) * 100}%` }}><Icon name="skull" /></span>))}
            <span className="scrub-fill" style={{ width: `${(shown / duration) * 100}%` }} />
          </div>
          <input type="range" min={0} max={duration} step={100} value={shown} aria-label={t('truth.scrub')} aria-valuetext={formatClock(shown)} onChange={(e) => seek(Number(e.target.value))} />
        </div>
        <span className="deck-time num">{formatClock(shown)} / {formatClock(duration)}</span>
        <Segmented<Speed> label={t('truth.speed')} value={speed} onChange={setSpeed} options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))} />
        <Toggle label={t('truth.director')} checked={director} onChange={(v) => { manual.current = null; setDirector(v); }} />
        <Toggle label={t('truth.routes')} checked={allRoutes} onChange={setAllRoutes} />
        {solo ? <Button size="sm" variant="dark" icon="users" onClick={() => setSolo(null)}>{t('truth.everyone')}</Button> : null}
      </footer>
    </main>
  );
}
const bandOf = (p: Phase): string => (p === 'NIGHT' ? 'night' : p === 'DAWN' ? 'dawn' : p === 'DAY' || p === 'PREPARATION' ? 'day' : 'trial');
