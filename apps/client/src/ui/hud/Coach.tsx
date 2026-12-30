import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GuideMark } from '../../contracts';
import { t, tm } from '../../i18n';
import { useMatch, useSettings } from '../../state';
import { Icon, useServerNow, useSignal } from '../kit';
import { useServices } from '../services';
import { blockedReason, useAbilitySlots } from './AbilityBar';
import { advise } from './advice';
import { useErrand, useGoal } from './goal';

/** The plaque under the clock: what to do now and how. It can be turned off in the settings. */
export function Coach() {
  const { game } = useServices();
  const on = useSettings((s) => s.tips);
  const walked = useSettings((s) => s.walked);
  const street = useMatch((s) => s.settings !== null && s.settings.camera.view !== 'iso');
  const phase = useMatch((s) => s.phase?.phase);
  const self = useMatch((s) => s.self);
  const you = useMatch((s) => s.you);
  const trial = useMatch((s) => s.trial);
  const aiming = useMatch((s) => s.targeting !== null);
  const ready = useMatch((s) => s.revealSeen && s.loading === null);
  const crisis = useMatch((s) => s.phase?.crisis ?? null);
  const place = useMatch((s) => s.place?.id);
  const body = useSignal(game.nearBody);
  const carrying = useSignal(game.carrying);
  const goal = useGoal();
  const errand = useErrand(goal);
  const atErrand = useMatch((s) => s.hover !== null && s.hover.inRange && s.hover.id === errand?.at?.itemId);
  const slots = useAbilitySlots();
  const now = useServerNow(500);
  const [via, setVia] = useState<GuideMark['via'] | null>(null);
  useEffect(() => game.guide.subscribe((m) => setVia(m?.via ?? null)), [game]);
  useEffect(() => {
    if (walked) return;
    let from: { x: number; y: number } | null = null;
    return game.minimap.subscribe((d) => {
      if (!d) return;
      from ??= d.you;
      if (Math.hypot(d.you.x - from.x, d.you.y - from.y) > 2.5) useSettings.getState().update({ walked: true });
    });
  }, [game, walked]);
  const jailed = useMatch((s) => s.players.some((p) => p.id === s.you && p.cell !== undefined));
  if (!on || !ready || !self || !phase) return null;
  const free = slots.findIndex((s) => blockedReason(s, now) === null);
  const has = (id: string) => self.statuses.some((s) => s.id === id);
  const advice = advise({
    phase, crisis: crisis && { kind: crisis.kind, warning: now < crisis.strikesAt }, indoors: game.town.value?.map.areas.some((a) => a.id === place && a.buildingId !== null) ?? false, bucket: carrying === 'bucket', task: self.task !== null,
    body: body !== null, trapped: has('trapped'), alive: self.alive, jailed, faction: self.faction, you, walked, street, hidden: has('hidden'), detained: has('detained'), aiming, errand, via, atErrand, trial,
    ability: free >= 0 ? { nameKey: slots[free]!.def.nameKey, key: free + 1 } : null,
  });
  if (!advice) return null;
  return (
    <aside className="coach" role="status" aria-label={t('coach.label')}>
      <Icon name={advice.icon} /><p><b>{tm(advice.title)}</b><small>{tm(advice.detail)}</small></p>
    </aside>
  );
}

/** Yellow arrow over the thing to use, or at the edge of the view, turned towards it. Moves without React. */
export function GuideArrow() {
  const { game } = useServices();
  const goal = useGoal();
  const raised = useMatch((s) => s.hover !== null && s.hover.id === goal);
  const root = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const draw = (m: GuideMark | null) => {
      const el = root.current;
      if (!el) return;
      el.hidden = m === null;
      if (!m) return;
      el.style.transform = `translate(${m.x}px, ${m.y}px)`;
      el.style.setProperty('--turn', `${m.turn ?? Math.PI / 2}rad`);
      el.classList.toggle('is-edge', m.turn !== null);
      const text = m.turn !== null || m.distance > 4 ? t('guide.distance', { n: Math.max(1, Math.round(m.distance)) }) : '';
      if (label.current && label.current.textContent !== text) label.current.textContent = text;
    };
    draw(game.guide.value);
    return game.guide.subscribe(draw);
  }, [game]);
  return (
    <div ref={root} className={`guide ${raised ? 'is-raised' : ''}`} hidden aria-hidden>
      <span className="guide-arrow"><svg viewBox="-24 -24 48 48"><path d="M20 0 0 -19V-8H-18V8H0V19Z" /></svg></span>
      <span ref={label} className="guide-label" />
    </div>
  );
}
