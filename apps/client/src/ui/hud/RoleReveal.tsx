import { useEffect, useState } from 'react';
import { t, tm } from '../../i18n';
import { useMatch } from '../../state';
import { factionClass, FACTION_ICON, useSeats } from '../colors';
import { roleDef, roleIcon } from '../content';
import { Brand, Button, Icon, useEscape, useOverlay, useReducedMotion, useServerNow } from '../kit';
import { sfx } from '../services';

/** Ornamental card back: a wheel of brands, drawn rather than imported. */
const Back = () => (
  <svg viewBox="0 0 300 440" className="card-back-art" aria-hidden>
    <rect x="14" y="14" width="272" height="412" rx="14" /><rect x="24" y="24" width="252" height="392" rx="9" />
    {Array.from({ length: 24 }, (_, i) => <path key={i} d="M150 168 L150 104" transform={`rotate(${i * 15} 150 220)`} />)}
    <circle cx="150" cy="220" r="104" /><circle cx="150" cy="220" r="96" /><circle cx="150" cy="220" r="52" className="solid" />
    <path className="star" d="m150 178 10 28 30 2-24 18 8 29-24-17-24 17 8-29-24-18 30-2Z" />
    {[[52, 52], [248, 52], [52, 388], [248, 388]].map(([x, y]) => <path key={`${x}-${y}`} className="star" d={`m${x} ${(y ?? 0) - 14} 14 14-14 14-14-14Z`} />)}
  </svg>
);

export function RoleReveal() {
  const self = useMatch((s) => s.self);
  const seen = useMatch((s) => s.revealSeen);
  const phase = useMatch((s) => s.phase);
  const loading = useMatch((s) => s.loading);
  const done = useMatch((s) => s.setRevealSeen);
  const seat = useSeats();
  const still = useReducedMotion();
  const [flipped, setFlipped] = useState(false);
  const now = useServerNow(500);
  const visible = self !== null && !seen && phase !== null && loading === null;
  const over = phase !== null && phase.phase !== 'PREPARATION';
  useOverlay(visible);
  useEscape(() => { if (flipped) done(); else setFlipped(true); }, visible);
  useEffect(() => {
    if (!visible || flipped) return;
    const id = setTimeout(() => setFlipped(true), still ? 0 : 1800);
    return () => clearTimeout(id);
  }, [visible, flipped, still]);
  useEffect(() => { if (visible && flipped) sfx('role_reveal'); }, [visible, flipped]);
  // The day never waits, but a slow machine may still be raising the town when it breaks: nobody goes out without reading the card.
  const [read, setRead] = useState(false);
  useEffect(() => {
    if (!visible || !flipped) return;
    const id = setTimeout(() => setRead(true), 5000);
    return () => clearTimeout(id);
  }, [visible, flipped]);
  useEffect(() => { if (visible && over && read) done(); }, [visible, over, read, done]);
  if (!visible || !self) return null;
  const def = roleDef(self.role);
  return (
    <div className={`reveal ${flipped ? 'is-flipped' : ''} ${factionClass(self.faction)}`} role="dialog" aria-modal="true" aria-label={t('reveal.title')}>
      <div className="reveal-stage">
        <button type="button" className="card3d" onClick={() => setFlipped(true)} aria-label={flipped ? t(def.nameKey) : t('reveal.turn')} disabled={flipped}>
          <span className="card-side card-back"><Back /></span>
          <span className="card-side card-front">
            <span className="card-corner"><Icon name={FACTION_ICON[self.faction]} />{t(`faction.${self.faction}.name`)}</span>
            <span className="card-emblem"><Icon name={roleIcon(self.role)} /></span>
            <span className="card-name">{t(def.nameKey)}</span>
            <span className="card-corner flip"><Icon name={FACTION_ICON[self.faction]} />{t(`faction.${self.faction}.name`)}</span>
          </span>
        </button>
        <div className="reveal-sheet" aria-hidden={!flipped}>
          <p className="reveal-kicker">{t('reveal.youAre')}</p>
          <h2>{t(def.nameKey)}</h2>
          <p className="reveal-desc">{t(def.descKey)}</p>
          <div className="reveal-cols">
            <section><h3>{t('reveal.ability')}</h3>{def.abilities.map((a, i) => <div key={a.id} className="reveal-ability"><Icon name={a.icon} /><p><b>{t(a.nameKey)} <kbd>{i + 1}</kbd></b>{t(a.descKey)}</p></div>)}</section>
            <section><h3>{t('reveal.objective')}</h3><ul className="reveal-goals">{self.objectives.filter((o) => o.kind === 'role').map((o) => <li key={o.id}><Icon name="flag" />{tm(o.text)}</li>)}</ul>
              {self.allies.length ? <><h3>{t('hud.allies')}</h3><p className="allies">{self.allies.map((a) => { const s = seat(a.id); return s ? <span key={a.id} className="ally" style={{ '--seat': s.color } as React.CSSProperties}><Brand seat={s.index} />{s.player.name}<em>{t(roleDef(a.role).nameKey)}</em></span> : null; })}</p></> : null}</section>
          </div>
          <p className="reveal-keys"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>{t('key.move.desc')}</span><span><kbd>E</kbd>{t('key.interact.desc')}</span><span><kbd>1</kbd>–<kbd>4</kbd>{t('key.abilities.desc')}</span><span><kbd>Tab</kbd>{t('key.info.desc')}</span></p>
          <div className="row"><Button variant="primary" size="lg" disabled={!flipped} onClick={done}>{t('reveal.ok')}</Button>{over ? null : <small>{t('reveal.starts', { n: Math.max(0, Math.ceil(((phase?.endsAt ?? 0) - now) / 1000)) })}</small>}</div>
        </div>
      </div>
    </div>
  );
}
