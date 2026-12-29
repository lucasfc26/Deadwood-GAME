import { vectorFromFacing } from '@deadwood/shared';
import { useEffect, useRef } from 'react';
import { t } from '../../i18n';
import { useMatch, useSettings, useUi } from '../../state';
import { seatOf } from '../colors';
import type { MinimapData, TownView } from '../gameClient';
import { IconButton, Modal, useSignal } from '../kit';
import { useServices } from '../services';
import { drawSurvey } from '../truth/survey';
import { drawLabel, drawToken, fitTown, project, sizeCanvas } from './mapDraw';

const RADIUS_TILES = 15;

interface Spot { itemId: string; x: number; y: number; buildingId: string | null }
/** Every place that still wants something from this player. The one the arrow leads to comes apart from the others. */
function errands(town: TownView, goal: string | null): { main: Spot | null; others: Spot[] } {
  const { self, phase } = useMatch.getState();
  const missions: Spot[] = (self?.objectives ?? []).flatMap((o) => (o.kind === 'errand' && !o.done && o.at ? [o.at] : []));
  const sites: Spot[] = (phase?.crisis?.sites ?? []).filter((s) => s.done < s.need).map((s) => ({ itemId: s.item.id, x: s.item.x, y: s.item.y, buildingId: null }));
  const at = (s: Spot) => s.itemId === goal;
  const main = missions.find(at) ?? sites.find(at) ?? null;
  // During a crisis the arrow may lead to water or to a door, which nobody lists.
  const thing = main ? null : town.map.interactables.find((i) => i.id === goal);
  return { main: main ?? (thing ? { itemId: thing.id, x: thing.x, y: thing.y, buildingId: null } : null), others: [...missions, ...sites].filter((s) => !at(s)) };
}
/** Fires and the water to put them out with, for both maps. `at` turns tiles into pixels. */
function drawTrouble(g: CanvasRenderingContext2D, town: TownView, at: (x: number, y: number) => { x: number; y: number }, r: number): void {
  const crisis = useMatch.getState().phase?.crisis;
  if (!crisis) return;
  for (const id of crisis.buildings) {
    const b = town.map.buildings.find((x) => x.id === id)?.rect;
    if (!b) continue;
    g.beginPath();
    [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].forEach(([x, y], i) => { const c = at(x!, y!); if (i === 0) g.moveTo(c.x, c.y); else g.lineTo(c.x, c.y); });
    g.closePath();
    g.fillStyle = '#ff6a1eb0'; g.fill(); g.strokeStyle = '#fff0c0'; g.lineWidth = 2; g.stroke();
  }
  const dot = (x: number, y: number, fill: string) => { const c = at(x, y); g.beginPath(); g.arc(c.x, c.y, r, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = '#1d1511'; g.lineWidth = 1.6; g.stroke(); };
  if (crisis.kind === 'fire') for (const i of town.map.interactables) if (i.kind === 'water') dot(i.x, i.y, '#5ab4e0');
  for (const s of crisis.sites) if (s.done < s.need) dot(s.item.x, s.item.y, '#ff4a2e');
}

/** Yellow pin with a dark rim, or an arrow when the place lies beyond the edge. */
function drawErrand(g: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number | null): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = '#ffd21f';
  g.strokeStyle = '#1d1511';
  g.lineWidth = 2;
  g.lineJoin = 'round';
  g.beginPath();
  if (turn === null) {
    g.arc(0, -r * 1.5, r * 0.85, Math.PI * 0.8, Math.PI * 2.2);
    g.lineTo(0, 0);
  } else {
    g.rotate(turn);
    g.moveTo(r, 0); g.lineTo(-r * 0.7, -r); g.lineTo(-r * 0.2, 0); g.lineTo(-r * 0.7, r);
  }
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

function paintMinimap(el: HTMLCanvasElement, town: TownView, data: MinimapData & { goal: string | null }): void {
  const s = sizeCanvas(el);
  if (!s) return;
  const { g, w, h } = s;
  const { players } = useMatch.getState();
  const safe = useSettings.getState().safeColors;
  const k = Math.min(w, h) / 2 / RADIUS_TILES;
  g.clearRect(0, 0, w, h);
  g.save();
  g.translate(w / 2, h / 2);
  g.rotate(Math.PI / 4); // screen-up in the game is up here too
  g.scale(k, k);
  g.translate(-data.you.x, -data.you.y);
  g.drawImage(town.art.minimap, 0, 0, town.map.width, town.map.height);
  g.restore();
  const at = (x: number, y: number) => {
    const dx = (x - data.you.x) * k;
    const dy = (y - data.you.y) * k;
    return { x: w / 2 + (dx - dy) * Math.SQRT1_2, y: h / 2 + (dx + dy) * Math.SQRT1_2 };
  };
  for (const o of data.others) {
    const p = at(o.x, o.y);
    if (o.silhouette) {
      g.beginPath(); g.arc(p.x, p.y, 4.5, 0, 7); g.fillStyle = '#1d1511cc'; g.fill(); g.strokeStyle = '#e8d8b899'; g.lineWidth = 1.2; g.stroke();
      continue;
    }
    const seat = seatOf(players, o.id, safe);
    drawToken(g, p.x, p.y, 7.5, seat?.color ?? '#cbb48a', seat?.index ?? 0);
  }
  drawTrouble(g, town, at, 5);
  const { main: goal, others } = errands(town, data.goal);
  for (const o of others) {
    const p = at(o.x, o.y);
    g.beginPath(); g.arc(p.x, p.y, 4, 0, 7); g.fillStyle = '#ffd21f'; g.fill(); g.strokeStyle = '#1d1511'; g.lineWidth = 1.5; g.stroke();
  }
  if (goal) {
    const home = town.map.buildings.find((b) => b.id === goal.buildingId)?.rect;
    if (home) {
      const c = [[home.x, home.y], [home.x + home.w, home.y], [home.x + home.w, home.y + home.h], [home.x, home.y + home.h]].map(([x, y]) => at(x!, y!));
      g.beginPath();
      c.forEach((q, i) => (i === 0 ? g.moveTo(q.x, q.y) : g.lineTo(q.x, q.y)));
      g.closePath();
      g.strokeStyle = '#ffd21f'; g.lineWidth = 2.5; g.stroke();
    }
    const p = at(goal.x, goal.y);
    const dx = p.x - w / 2;
    const dy = p.y - h / 2;
    const reach = Math.min(w, h) / 2 - 14;
    const d = Math.hypot(dx, dy);
    if (d > reach) drawErrand(g, w / 2 + (dx / d) * reach, h / 2 + (dy / d) * reach, 9, Math.atan2(dy, dx));
    else drawErrand(g, p.x, p.y, 8, null);
  }
  const v = vectorFromFacing(data.you.facing);
  g.save();
  g.translate(w / 2, h / 2);
  g.rotate(Math.atan2(v.dx + v.dy, v.dx - v.dy));
  g.beginPath(); g.moveTo(11, 0); g.lineTo(-7, -7); g.lineTo(-3.5, 0); g.lineTo(-7, 7); g.closePath();
  g.fillStyle = '#fff4d6'; g.strokeStyle = '#8d3832'; g.lineWidth = 2.4; g.lineJoin = 'round'; g.stroke(); g.fill();
  g.restore();
}

export function Minimap() {
  const { game } = useServices();
  const open = useSettings((s) => s.minimapOpen);
  const update = useSettings((s) => s.update);
  const place = useMatch((s) => s.place);
  const toggle = useUi((s) => s.togglePanel);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!open) return;
    const draw = () => {
      const town = game.town.value;
      const data = game.minimap.value;
      if (ref.current && town && data) paintMinimap(ref.current, town, { ...data, goal: game.guide.value?.goal ?? null });
    };
    draw();
    const offs = [game.minimap.subscribe(draw), game.town.subscribe(draw)];
    return () => offs.forEach((f) => f());
  }, [game, open]);
  return (
    <section className={`minimap ${open ? '' : 'is-closed'}`} aria-label={t('hud.minimap')}>
      {open ? (
        <button type="button" className="minimap-dial" onClick={() => toggle('map')} aria-label={t('hud.openMap')}>
          <canvas ref={ref} />
          <span className="minimap-n" aria-hidden>N</span>
        </button>
      ) : null}
      <div className="place-plate">
        <span className="place-name" role="status">{place ? <><small>{t('hud.youAreAt')}</small>{place.name}</> : t('hud.streets')}</span>
        <IconButton icon={open ? 'up' : 'map'} label={t(open ? 'hud.hideMinimap' : 'hud.showMinimap')} tip="left" onClick={() => update({ minimapOpen: !open })} />
      </div>
    </section>
  );
}

/** Whole town, with places, visible people and the evidence already in the notebook. */
export function MapPanel({ onClose }: { onClose: () => void }) {
  const { game } = useServices();
  const town = useSignal(game.town);
  const evidence = useMatch((s) => s.evidence);
  const crisis = useMatch((s) => s.phase?.crisis?.kind);
  const players = useMatch((s) => s.players);
  const safe = useSettings((s) => s.safeColors);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !town) return;
    let sheet: HTMLCanvasElement | null = null;
    const draw = () => {
      const s = sizeCanvas(el);
      if (!s) return;
      const { g, w, h, dpr } = s;
      const p = fitTown(town.map, w, h, 28);
      g.clearRect(0, 0, w, h);
      if (!sheet || sheet.width !== el.width || sheet.height !== el.height) {
        sheet = document.createElement('canvas');
        sheet.width = el.width;
        sheet.height = el.height;
        const sg = sheet.getContext('2d');
        if (sg) drawSurvey(sg, town.map, { scale: p.scale * dpr, ox: p.ox * dpr, oy: p.oy * dpr }, true);
      }
      g.drawImage(sheet, 0, 0, w, h);
      const size = Math.max(12, Math.min(20, w / 75));
      for (const e of evidence) {
        const c = project(p, e.x, e.y);
        g.beginPath(); g.moveTo(c.x, c.y); g.arc(c.x, c.y - 13, 7, Math.PI * 0.8, Math.PI * 2.2); g.closePath();
        g.fillStyle = '#8d3832'; g.fill(); g.strokeStyle = '#fff4d6'; g.lineWidth = 1.5; g.stroke();
      }
      drawTrouble(g, town, (x, y) => project(p, x, y), 7);
      const { main: goal, others } = errands(town, game.guide.value?.goal ?? null);
      for (const o of others) {
        const c = project(p, o.x, o.y);
        drawErrand(g, c.x, c.y, 7, null);
      }
      if (goal) {
        const home = town.map.buildings.find((b) => b.id === goal.buildingId)?.rect;
        if (home) {
          g.beginPath();
          [[home.x, home.y], [home.x + home.w, home.y], [home.x + home.w, home.y + home.h], [home.x, home.y + home.h]].forEach(([x, y], i) => {
            const c = project(p, x!, y!);
            if (i === 0) g.moveTo(c.x, c.y); else g.lineTo(c.x, c.y);
          });
          g.closePath();
          g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = '#1d1511'; g.stroke(); g.lineWidth = 4; g.strokeStyle = '#ffd21f'; g.stroke();
        }
        const c = project(p, goal.x, goal.y);
        drawErrand(g, c.x, c.y, 11, null);
      }
      const data = game.minimap.value;
      if (!data) return;
      for (const o of data.others) {
        const c = project(p, o.x, o.y);
        const seat = o.silhouette ? null : seatOf(players, o.id, safe);
        if (seat) drawToken(g, c.x, c.y, 10, seat.color, seat.index);
        else { g.beginPath(); g.arc(c.x, c.y, 6, 0, 7); g.fillStyle = '#1d1511cc'; g.fill(); }
      }
      const you = project(p, data.you.x, data.you.y);
      g.beginPath(); g.arc(you.x, you.y, 9, 0, 7); g.fillStyle = '#fff4d6'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#8d3832'; g.stroke();
      drawLabel(g, t('map.you'), you.x, you.y + 20, size * 0.9, '#8d3832');
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    const off = game.minimap.subscribe(draw);
    return () => { observer.disconnect(); off(); };
  }, [game, town, evidence, players, safe]);
  return (
    <Modal title={town?.map.lore.townName ?? t('map.title')} onClose={onClose} className="modal-xl map-modal">
      <canvas ref={ref} className="map-canvas" role="img" aria-label={t('map.title')} />
      <p className="map-legend"><span><i className="dot-you" />{t('map.you')}</span><span><i className="dot-goal" />{t('map.errand')}</span>{crisis ? <span><i className="dot-crisis" />{t('map.crisis')}</span> : null}{crisis === 'fire' ? <span><i className="dot-water" />{t('map.water')}</span> : null}<span><i className="dot-pin" />{t('map.evidence')}</span><span><i className="dot-shape" />{t('map.shape')}</span><span className="grow" />{t('map.note')}</p>
    </Modal>
  );
}
