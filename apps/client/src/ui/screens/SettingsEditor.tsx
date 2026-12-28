import { compositionFor, defaultSettings } from '@deadwood/game-data';
import { SIM, TOWN_EVENT_IDS, type Composition, type FactionId, type GameMode, type MatchSettings, type RoleId } from '@deadwood/shared';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { factionClass, FACTION_ICON } from '../colors';
import { allRoles, eventIcon, roleIcon } from '../content';
import { Button, Icon, Modal, Segmented, Slider, Stepper, Toggle } from '../kit';
import { sfx, useServices } from '../services';
import { ModeCards } from './CreateRoom';

type Durations = MatchSettings['durations'];
/** Same limits as the protocol schema. */
const LIMITS: Record<keyof Durations, [min: number, max: number, step: number]> = {
  preparation: [5, 60, 5], day: [20, 600, 10], night: [20, 400, 10], dawn: [5, 60, 5], discussion: [10, 400, 10], defense: [5, 60, 5], voting: [10, 120, 5], resolution: [5, 40, 1],
};
export const formatSeconds = (s: number): string => (s < 60 ? t('unit.s', { n: s }) : s % 60 ? t('unit.ms', { m: Math.floor(s / 60), s: s % 60 }) : t('unit.m', { n: s / 60 }));
const FACTION_KEYS: { faction: FactionId; key: keyof Composition }[] = [{ faction: 'TOWN', key: 'town' }, { faction: 'GANG', key: 'gang' }, { faction: 'NEUTRAL', key: 'neutral' }];
type Tab = 'mode' | 'time' | 'trial' | 'rules' | 'roles' | 'events';

/**
 * Edits a local draft and sends it shortly after the last change. The server owns the settings: whatever it
 * broadcasts replaces the draft, so a rejected value visibly snaps back.
 */
export function SettingsEditor({ settings, players, editable, onClose }: { settings: MatchSettings; players: number; editable: boolean; onClose: () => void }) {
  const { game } = useServices();
  const [draft, setDraft] = useState(settings);
  const [tab, setTab] = useState<Tab>('mode');
  const latest = useRef(settings);
  const pending = useRef<{ timer: number; value: MatchSettings } | null>(null);
  latest.current = settings;

  useEffect(() => { if (!pending.current) setDraft(settings); }, [settings]);
  const flush = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    void game.command('room:settings', { settings: p.value }).then((ok) => {
      if (pending.current !== p) return; // edited again meanwhile
      pending.current = null;
      if (!ok) setDraft(latest.current);
    });
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);

  const apply = (next: MatchSettings) => {
    if (!editable) return;
    setDraft(next);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { timer: window.setTimeout(() => flushRef.current(), 450), value: next };
  };
  /** Touching any rule leaves the preset. */
  const tweak = (patch: Partial<MatchSettings>) => apply({ ...draft, ...patch, mode: 'custom' });
  const setMode = (mode: GameMode) => apply(mode === 'custom' ? { ...draft, mode } : { ...defaultSettings(mode), maxPlayers: draft.maxPlayers });
  const v = draft.voting;
  const r = draft.rules;
  const count = Math.max(SIM.MIN_PLAYERS, players);
  const auto = compositionFor({ mode: draft.mode, composition: null }, count) ?? { town: 2, gang: 1, neutral: 1 };
  const comp = draft.composition ?? auto;
  const total = comp.town + comp.gang + comp.neutral;
  const toggleRole = (id: RoleId) => {
    const on = draft.enabledRoles.includes(id);
    const next = on ? draft.enabledRoles.filter((x) => x !== id) : [...draft.enabledRoles, id];
    if (next.length > 0) tweak({ enabledRoles: next });
  };

  return (
    <Modal title={t(editable ? 'set.title' : 'set.titleView')} onClose={onClose} className="modal-lg settings-editor">
      <Segmented
        tabs label={t('set.title')} value={tab} onChange={setTab}
        options={(['mode', 'time', 'trial', 'rules', 'roles', 'events'] as const).map((x) => ({ value: x, label: t(`set.tab.${x}`) }))}
      />
      <fieldset className="set-body" disabled={!editable}>
        {tab === 'mode' && (
          <>
            <ModeCards value={draft.mode} onChange={setMode} disabled={!editable} />
            {editable ? <p className="note">{t('set.modeNote')}</p> : null}
            <Stepper label={t('set.maxPlayers')} value={draft.maxPlayers} min={Math.max(SIM.MIN_PLAYERS, players)} max={SIM.MAX_PLAYERS} disabled={!editable} onChange={(maxPlayers) => apply({ ...draft, maxPlayers })} />
          </>
        )}
        {tab === 'time' && (
          <div className="grid-2">
            {(Object.keys(LIMITS) as (keyof Durations)[]).map((k) => (
              <Slider
                key={k} label={t(`set.dur.${k}`)} value={draft.durations[k]} min={LIMITS[k][0]} max={LIMITS[k][1]} step={LIMITS[k][2]} disabled={!editable} format={formatSeconds}
                onChange={(n) => tweak({ durations: { ...draft.durations, [k]: n } })}
              />
            ))}
          </div>
        )}
        {tab === 'trial' && (
          <div className="grid-2">
            {(['open', 'allowAbstain', 'absoluteMajority', 'mandatory', 'revealRole', 'lastWords'] as const).map((k) => (
              <Toggle key={k} label={t(`set.vote.${k}`)} hint={t(`set.vote.${k}.hint`)} checked={v[k]} disabled={!editable} onChange={(on) => tweak({ voting: { ...v, [k]: on } })} />
            ))}
            <Stepper label={t('set.vote.accusations')} value={v.accusationsPerPlayer} min={1} max={5} disabled={!editable} onChange={(n) => tweak({ voting: { ...v, accusationsPerPlayer: n } })} />
            <div className="field"><span className="label">{t('set.vote.tie')}</span>
              <Segmented label={t('set.vote.tie')} value={v.tie} disabled={!editable} options={[{ value: 'none', label: t('set.vote.tie.none') }, { value: 'revote', label: t('set.vote.tie.revote') }]} onChange={(tie) => tweak({ voting: { ...v, tie } })} />
            </div>
          </div>
        )}
        {tab === 'rules' && (
          <div className="grid-2">
            {(['revealRoleOnDeath', 'ghosts', 'gangKnowsAllies'] as const).map((k) => (
              <Toggle key={k} label={t(`set.rule.${k}`)} hint={t(`set.rule.${k}.hint`)} checked={r[k]} disabled={!editable} onChange={(on) => tweak({ rules: { ...r, [k]: on } })} />
            ))}
            <Stepper label={t('set.rule.maxRounds')} value={r.maxRounds} min={3} max={15} disabled={!editable} onChange={(n) => tweak({ rules: { ...r, maxRounds: n } })} />
            <Slider label={t('set.rule.reconnect')} value={r.reconnectSeconds} min={15} max={600} step={15} disabled={!editable} format={formatSeconds} onChange={(n) => tweak({ rules: { ...r, reconnectSeconds: n } })} />
          </div>
        )}
        {tab === 'roles' && (
          <>
            <section className="comp">
              <Toggle label={t('set.comp.auto')} hint={t('set.comp.auto.hint', { n: count })} checked={draft.composition === null} disabled={!editable} onChange={(on) => tweak({ composition: on ? null : { ...auto } })} />
              <div className="comp-row">
                {FACTION_KEYS.map(({ faction, key }) => (
                  <div key={key} className={`comp-cell ${factionClass(faction)}`}>
                    <Icon name={FACTION_ICON[faction]} />
                    <Stepper label={t(`faction.${faction}.name`)} value={comp[key]} min={key === 'neutral' ? 0 : 1} max={key === 'town' ? 11 : 5} disabled={!editable || draft.composition === null} onChange={(n) => tweak({ composition: { ...comp, [key]: n } })} />
                  </div>
                ))}
              </div>
              {draft.composition && total !== players ? <p className="note note-bad">{t('set.comp.mismatch', { total, players })}</p> : null}
            </section>
            {FACTION_KEYS.map(({ faction }) => (
              <section key={faction} className={`role-pick ${factionClass(faction)}`}>
                <h3><Icon name={FACTION_ICON[faction]} />{t(`faction.${faction}.name`)}</h3>
                <div className="role-chips">
                  {allRoles().filter((x) => x.faction === faction).map((x) => {
                    const on = draft.enabledRoles.includes(x.id);
                    return (
                      <button key={x.id} type="button" role="checkbox" aria-checked={on} title={t(x.descKey)} className={`role-chip ${on ? 'on' : ''}`} onClick={() => { sfx('ui_click'); toggleRole(x.id); }}>
                        <Icon name={roleIcon(x.id)} />{t(x.nameKey)}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </>
        )}
        {tab === 'events' && (
          <>
            <Slider label={t('set.events.frequency')} value={draft.events.frequency} min={0} max={1} step={0.05} disabled={!editable} format={(n) => t(n === 0 ? 'set.events.never' : 'unit.pct', { n: Math.round(n * 100) })} onChange={(frequency) => tweak({ events: { ...draft.events, frequency } })} />
            <div className="grid-2">
              {TOWN_EVENT_IDS.map((id) => {
                const on = draft.events.enabled.includes(id);
                return (
                  <div key={id} className="event-row"><Icon name={eventIcon(id)} />
                    <Toggle label={t(`event.${id}.name`)} hint={t(`event.${id}.desc`)} checked={on} disabled={!editable} onChange={() => tweak({ events: { ...draft.events, enabled: on ? draft.events.enabled.filter((x) => x !== id) : [...draft.events.enabled, id] } })} />
                  </div>
                );
              })}
            </div>
          </>
        )}
      </fieldset>
      <div className="row end"><Button variant="primary" onClick={onClose}>{t('common.done')}</Button></div>
    </Modal>
  );
}
