import { formatClock, t, tm } from '../../i18n';
import { useMatch, useSettings } from '../../state';
import { factionClass, useSeats } from '../colors';
import { roleDef, roleIcon } from '../content';
import { Brand, Icon, useServerNow } from '../kit';
import { sfx } from '../services';
import { useGoal } from './goal';

/** Missions shown at once in the corner; the satchel has them all. */
const SHORT = 4;

const STATUS_ICON: Record<string, string> = { trapped: 'trap', freezing: 'snow', detained: 'handcuffs', poisoned: 'vial', protected: 'shield', blessed: 'cross', hidden: 'witness', busy: 'hourglass' };

export function Statuses() {
  const statuses = useMatch((s) => s.self?.statuses);
  const now = useServerNow(500);
  const live = (statuses ?? []).filter((x) => x.id !== 'busy' && (x.until === 0 || x.until > now));
  if (live.length === 0) return null;
  return <ul className="statuses">{live.map((x) => <li key={x.id} className={`status status-${x.id}`} title={t(`status.${x.id}.desc`)}><Icon name={STATUS_ICON[x.id] ?? 'info'} />{t(`status.${x.id}`)}{x.until > now ? <small>{formatClock(x.until - now)}</small> : null}</li>)}</ul>;
}

export function Objectives({ compact }: { compact?: boolean }) {
  const objectives = useMatch((s) => s.self?.objectives);
  const goal = useGoal();
  const all = objectives ?? [];
  const missions = all.filter((o) => o.kind === 'errand');
  const open = missions.filter((o) => !o.done).sort((a, b) => Number(b.at?.itemId === goal) - Number(a.at?.itemId === goal));
  const sorted = [...all.filter((o) => o.kind === 'role'), ...(compact ? open.slice(0, SHORT) : [...open, ...missions.filter((o) => o.done)])];
  return (
    <>
    <ul className={`objectives ${compact ? 'compact' : ''}`}>
      {sorted.map((o) => (
        <li key={o.id} className={`${o.kind} ${o.done ? 'done' : ''} ${o.at && o.at.itemId === goal ? 'is-goal' : ''}`}>
          <Icon name={o.done ? 'check' : o.kind === 'role' ? 'flag' : 'parcel'} /><span>{tm(o.text)}</span>{o.goal > 1 && !o.done ? <b className="num">{o.progress}/{o.goal}</b> : null}
        </li>
      ))}
    </ul>
    {compact && missions.length > 0 ? <p className="missions-left">{t(open.length === 0 ? 'hud.missions.allDone' : open.length > SHORT ? 'hud.missions.more' : 'hud.missions.mine', { done: missions.length - open.length, total: missions.length, n: open.length - SHORT })}</p> : null}
    </>
  );
}

/** Private corner: who you are, what you must do, who is with you. Folds so nobody reads it over your shoulder. */
export function RolePanel() {
  const self = useMatch((s) => s.self);
  const open = useSettings((s) => s.roleOpen);
  const update = useSettings((s) => s.update);
  const seat = useSeats();
  if (!self) return null;
  const def = roleDef(self.role);
  return (
    <section className={`role-panel ${factionClass(self.faction)} ${open ? 'is-open' : ''}`} aria-label={t('hud.yourRole')}>
      <button type="button" className="role-head" aria-expanded={open} onClick={() => { sfx('ui_click'); update({ roleOpen: !open }); }}>
        <span className="role-emblem"><Icon name={open ? roleIcon(self.role) : 'lock'} /></span>
        {open ? <span className="role-title"><b>{t(def.nameKey)}</b><small>{t(`faction.${self.faction}.name`)}{self.alive ? '' : ` · ${t('hud.ghost')}`}</small></span> : <span className="role-title"><b>{t('hud.secret')}</b></span>}
        <Icon name={open ? 'up' : 'down'} size="1rem" />
      </button>
      {open ? (
        <div className="role-body">
          <Objectives compact />
          {self.allies.length > 0 ? (
            <div className="allies"><small>{t('hud.allies')}</small>{self.allies.map((a) => { const s = seat(a.id); return s ? <span key={a.id} className={`ally ${s.player.alive ? '' : 'dead'}`} style={{ '--seat': s.color } as React.CSSProperties}><Brand seat={s.index} />{s.player.name}<em>{t(roleDef(a.role).nameKey)}</em></span> : null; })}</div>
          ) : null}
        </div>
      ) : null}
      <Statuses />
    </section>
  );
}
