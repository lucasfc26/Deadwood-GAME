import { compositionFor, defaultSettings } from '@deadwood/game-data';
import { checkSettings } from '@deadwood/game-core';
import { isShootout, MAP_SIZES, MAX_TEAMS, townSizeFor, minPlayersOf, SABOTAGE_IDS, SIM, TOWN_EVENT_IDS, type Composition, type FactionId, type GameMode, type MatchSettings, type RoleId, VIEW_MODES, ZOOM } from '@deadwood/shared';
import { useEffect, useRef, useState } from 'react';
import { t, tm } from '../../i18n';
import { factionClass, FACTION_ICON } from '../colors';
import { allRoles, eventIcon, roleIcon } from '../content';
import { Button, Icon, Modal, Segmented, Slider, Stepper, Toggle } from '../kit';
import { sfx, useServices } from '../services';
import { TROUBLE_ICON } from '../hud/Crisis';
import { ModeCards } from './CreateRoom';

type Durations = MatchSettings['durations'];
/** Same limits as the protocol schema. */
const LIMITS: Record<keyof Durations, [min: number, max: number, step: number]> = {
  preparation: [5, 60, 5], day: [20, 600, 10], night: [20, 400, 10], discussion: [10, 400, 10], defense: [5, 60, 5], voting: [10, 120, 5], resolution: [5, 40, 1],
};
export const formatSeconds = (s: number): string => (s < 60 ? t('unit.s', { n: s }) : s % 60 ? t('unit.ms', { m: Math.floor(s / 60), s: s % 60 }) : t('unit.m', { n: s / 60 }));
export const formatZoom = (z: number): string => t(z < 0.85 ? 'set.zoom.far' : z > 1.2 ? 'set.zoom.near' : 'set.zoom.mid', { n: Math.round(z * 100) });
const FACTION_KEYS: { faction: FactionId; key: keyof Composition }[] = [{ faction: 'TOWN', key: 'town' }, { faction: 'GANG', key: 'gang' }, { faction: 'NEUTRAL', key: 'neutral' }];
type Tab = 'mode' | 'duel' | 'town' | 'time' | 'trial' | 'rules' | 'roles' | 'events';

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
  const setMode = (mode: GameMode) => apply(mode === 'custom' ? { ...draft, mode } : { ...defaultSettings(mode), camera: draft.camera, maxPlayers: Math.max(minPlayersOf(mode), draft.maxPlayers) });
  /** A shootout keeps its mode whatever its numbers. */
  const tune = (patch: Partial<MatchSettings['shootout']>) => apply({ ...draft, shootout: { ...draft.shootout, ...patch } });
  const duel = isShootout(draft.mode);
  const tabs: Tab[] = duel ? ['mode', 'duel'] : ['mode', 'town', 'time', 'trial', 'rules', 'roles', 'events'];
  const v = draft.voting;
  const r = draft.rules;
  const least = minPlayersOf(draft.mode);
  const count = Math.max(SIM.MIN_PLAYERS, players);
  const auto = compositionFor({ mode: draft.mode, composition: null }, count) ?? { town: 2, gang: 1, neutral: 1 };
  const comp = compositionFor(draft, count) ?? auto;
  const problems = duel ? [] : checkSettings(draft, count);
  const toggleRole = (id: RoleId) => {
    const on = draft.enabledRoles.includes(id);
    const next = on ? draft.enabledRoles.filter((x) => x !== id) : [...draft.enabledRoles, id];
    if (next.length > 0) tweak({ enabledRoles: next, certainRoles: sure(id, 0) });
  };
  const sure = (id: RoleId, n: number): MatchSettings['certainRoles'] => {
    const { [id]: _, ...others } = draft.certainRoles;
    return n > 0 ? { ...others, [id]: n } : others;
  };
  const ensure = (id: RoleId, n: number) => tweak({ certainRoles: sure(id, n), enabledRoles: n > 0 && !draft.enabledRoles.includes(id) ? [...draft.enabledRoles, id] : draft.enabledRoles });

  return (
    <Modal title={t(editable ? 'set.title' : 'set.titleView')} onClose={onClose} className="modal-lg settings-editor">
      <Segmented
        tabs label={t('set.title')} value={tab} onChange={setTab}
        options={tabs.map((x) => ({ value: x, label: t(`set.tab.${x}`) }))}
      />
      <fieldset className="set-body" disabled={!editable}>
        {tab === 'mode' && (
          <>
            <ModeCards value={draft.mode} onChange={setMode} disabled={!editable} />
            {editable ? <p className="note">{t(duel ? 'set.duelNote' : 'set.modeNote')}</p> : null}
            <Stepper label={t('set.maxPlayers')} value={draft.maxPlayers} min={Math.max(least, players)} max={SIM.MAX_PLAYERS} disabled={!editable} onChange={(maxPlayers) => apply({ ...draft, maxPlayers })} />
            <div className="field"><span className="label">{t('set.map')}</span>
              <Segmented label={t('set.map')} value={draft.map} disabled={!editable} options={MAP_SIZES.map((m) => ({ value: m, label: t(`set.map.${m}`) }))} onChange={(map) => apply({ ...draft, map })} />
              <small className="muted">{draft.map === 'auto' ? t('set.map.auto.hint', { n: Math.max(least, players), size: t(`set.map.${townSizeFor('auto', Math.max(least, players))}`) }) : t(`set.map.${draft.map}.hint`)}</small>
            </div>
            <div className="field"><span className="label">{t('set.view')}</span>
              <Segmented label={t('set.view')} value={draft.camera.view} disabled={!editable} options={VIEW_MODES.map((m) => ({ value: m, label: t(`set.view.${m}`) }))} onChange={(view) => apply({ ...draft, camera: { ...draft.camera, view } })} />
              <small className="muted">{t(`set.view.${draft.camera.view}.hint`)}</small>
            </div>
            {draft.camera.view === 'iso' ? (
              <>
                <Toggle label={t('set.zoom.free')} hint={t('set.zoom.free.hint')} checked={draft.camera.zoom === null} disabled={!editable} onChange={(free) => apply({ ...draft, camera: { ...draft.camera, zoom: free ? null : 1 } })} />
                {draft.camera.zoom === null ? null : <Slider label={t('set.zoom')} value={draft.camera.zoom} min={ZOOM.MIN} max={ZOOM.MAX} step={0.05} disabled={!editable} format={formatZoom} onChange={(zoom) => apply({ ...draft, camera: { ...draft.camera, zoom: Math.round(zoom * 100) / 100 } })} />}
              </>
            ) : null}
          </>
        )}
        {tab === 'duel' && (
          <div className="grid-2">
            {draft.mode === 'bang' ? (
              <div className="field"><span className="label">{t('set.duel.sides')}</span>
                <Segmented label={t('set.duel.sides')} value={String(draft.shootout.teams)} disabled={!editable} onChange={(v2) => tune({ teams: Number(v2) })}
                  options={[0, ...Array.from({ length: MAX_TEAMS - 1 }, (_, i) => i + 2)].map((n) => ({ value: String(n), label: n === 0 ? t('set.duel.solo') : String(n) }))} />
                <small className="muted">{t(draft.shootout.teams === 0 ? 'set.duel.solo.hint' : 'set.duel.teams.hint', { n: draft.shootout.teams })}</small>
              </div>
            ) : <p className="note">{t('set.duel.rescue')}</p>}
            <Stepper label={t('set.duel.lives')} value={draft.shootout.lives} min={1} max={20} disabled={!editable} onChange={(lives) => tune({ lives })} />
            <Stepper label={t('set.duel.magazine')} value={draft.shootout.magazine} min={1} max={12} disabled={!editable} onChange={(magazine) => tune({ magazine })} />
            <Stepper label={t('set.duel.minutes')} value={draft.shootout.minutes} min={2} max={20} disabled={!editable} onChange={(minutes) => tune({ minutes })} />
            <p className="note">{t('set.duel.fixed')}</p>
          </div>
        )}
        {tab === 'town' && (
          <div className="grid-2">
            <Stepper label={t('set.town.perPlayer')} value={draft.missions.perPlayer} min={1} max={12} disabled={!editable} onChange={(perPlayer) => tweak({ missions: { ...draft.missions, perPlayer } })} />
            <Toggle label={t('set.town.reveal')} hint={t('set.town.reveal.hint')} checked={draft.missions.reveal} disabled={!editable} onChange={(reveal) => tweak({ missions: { ...draft.missions, reveal } })} />
            <Slider label={t('set.town.kill')} value={r.killCooldown} min={10} max={120} step={5} disabled={!editable} format={formatSeconds} onChange={(killCooldown) => tweak({ rules: { ...r, killCooldown } })} />
            <Slider label={t('set.town.sabotageCooldown')} value={draft.sabotage.cooldown} min={15} max={180} step={5} disabled={!editable || draft.sabotage.enabled.length === 0} format={formatSeconds} onChange={(cooldown) => tweak({ sabotage: { ...draft.sabotage, cooldown } })} />
            <Slider label={t('set.town.sabotageSeconds')} value={draft.sabotage.seconds} min={40} max={180} step={5} disabled={!editable || draft.sabotage.enabled.length === 0} format={formatSeconds} onChange={(seconds) => tweak({ sabotage: { ...draft.sabotage, seconds } })} />
            <div className="field wide"><span className="label">{t('set.town.sabotage')}</span>
              <div className="chips">{SABOTAGE_IDS.map((id) => {
                const on = draft.sabotage.enabled.includes(id);
                return <button key={id} type="button" role="checkbox" aria-checked={on} className={`chip ${on ? 'on' : ''}`} onClick={() => { sfx('ui_click'); tweak({ sabotage: { ...draft.sabotage, enabled: SABOTAGE_IDS.filter((x) => (x === id ? !on : draft.sabotage.enabled.includes(x))) } }); }}><Icon name={TROUBLE_ICON[id]} />{t(`sabotage.${id}`)}</button>;
              })}</div>
              <small className="muted">{t('set.town.sabotage.hint')}</small>
            </div>
            <Stepper label={t('set.town.bells')} value={draft.meetings.bells} min={0} max={5} disabled={!editable} onChange={(bells) => tweak({ meetings: { ...draft.meetings, bells } })} />
            <Slider label={t('set.town.bellCooldown')} value={draft.meetings.cooldown} min={5} max={120} step={5} disabled={!editable} format={formatSeconds} onChange={(cooldown) => tweak({ meetings: { ...draft.meetings, cooldown } })} />
          </div>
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
                    <Stepper label={t(`faction.${faction}.name`)} value={comp[key]} min={key === 'gang' ? 1 : 0} max={key === 'town' ? comp.town : Math.min(5, comp[key] + Math.max(0, comp.town - 1))} disabled={!editable || draft.composition === null || key === 'town'} onChange={(n) => tweak({ composition: { ...comp, town: Math.max(1, comp.town), [key]: n } })} />
                  </div>
                ))}
              </div>
              <p className="note">{t(draft.composition ? 'set.comp.rest' : 'set.comp.how', { n: count })}</p>
              {problems.map((p, i) => <p key={i} className="note note-bad" role="alert">{tm(p)}</p>)}
            </section>
            {FACTION_KEYS.map(({ faction, key }) => (
              <section key={faction} className={`role-pick ${factionClass(faction)}`}>
                <h3><Icon name={FACTION_ICON[faction]} />{t(`faction.${faction}.name`)}</h3>
                <div className="role-chips">
                  {allRoles().filter((x) => x.faction === faction).map((x) => {
                    const on = draft.enabledRoles.includes(x.id);
                    const n = draft.certainRoles[x.id] ?? 0;
                    return (
                      <div key={x.id} className="role-row">
                        <button type="button" role="checkbox" aria-checked={on} title={t(x.descKey)} className={`role-chip ${on ? 'on' : ''}`} onClick={() => { sfx('ui_click'); toggleRole(x.id); }}>
                          <Icon name={roleIcon(x.id)} />{t(x.nameKey)}
                        </button>
                        <Stepper label={t('set.role.sure', { role: t(x.nameKey) })} value={n} min={0} max={x.unique ? 1 : Math.max(n, comp[key])} disabled={!editable} format={(v2) => t(v2 > 0 ? 'set.role.n' : on ? 'set.role.maybe' : 'set.role.never', { n: v2 })} onChange={(v2) => ensure(x.id, v2)} />
                      </div>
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
