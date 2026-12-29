import { EVIDENCE_TYPES, type EvidenceType, type EvidenceView } from '@deadwood/shared';
import { useEffect, useMemo, useState } from 'react';
import { formatClock, t, tm } from '../../i18n';
import { notesFor, useMatch, useNotebook, useUi, type Suspicion } from '../../state';
import { factionClass, useSeats } from '../colors';
import { itemIcon, roleDef, roleIcon } from '../content';
import { Brand, Button, Empty, Icon, IconButton, Modal, Portrait, Segmented, useBusy, useServerNow } from '../kit';
import { sfx, useServices } from '../services';
import { blockedReason, useAbilitySlots } from './AbilityBar';
import { Diary } from './Diary';
import { Objectives, Statuses } from './RolePanel';
import { formatSeconds } from '../screens/SettingsEditor';

const MARKS: { value: Suspicion; icon: string }[] = [{ value: 'trusted', icon: 'heart' }, { value: 'unsure', icon: 'help' }, { value: 'suspect', icon: 'suspect' }];

export function MarkButtons({ playerId, name }: { playerId: string; name: string }) {
  const matchId = useMatch((s) => s.matchId);
  const mark = useNotebook((s) => notesFor(s, matchId).marks[playerId]);
  const set = useNotebook((s) => s.mark);
  if (!matchId) return null;
  return (
    <span className="marks" role="group" aria-label={t('note.markOf', { name })}>
      {MARKS.map((m) => <button key={m.value} type="button" className={`mark mark-${m.value} ${mark === m.value ? 'on' : ''}`} aria-pressed={mark === m.value} aria-label={t(`mark.${m.value}`)} data-tip={t(`mark.${m.value}`)} onClick={() => { sfx('ui_click'); set(matchId, playerId, mark === m.value ? null : m.value); }}><Icon name={m.icon} /></button>)}
    </span>
  );
}

/** Tab: everyone in town, rules in force and what has been announced. */
export function InfoPanel({ onClose }: { onClose: () => void }) {
  const players = useMatch((s) => s.players);
  const you = useMatch((s) => s.you);
  const self = useMatch((s) => s.self);
  const settings = useMatch((s) => s.settings);
  const log = useMatch((s) => s.log);
  const seat = useSeats();
  const roleOf = (id: string) => (id === you ? self?.role : self?.allies.find((a) => a.id === id)?.role) ?? null;
  return (
    <Modal title={t('info.title')} onClose={onClose} className="modal-xl info-modal">
      <div className="info">
        <ul className="info-players">
          {players.map((p) => {
            const s = seat(p.id);
            const role = p.role ?? roleOf(p.id);
            return (
              <li key={p.id} className={`${p.alive ? '' : 'dead'} ${p.id === you ? 'you' : ''}`} style={{ '--seat': s?.color } as React.CSSProperties}>
                <Portrait appearance={p.appearance} size={128} />
                <div><b><Brand seat={s?.index ?? 0} />{p.name}{p.id === you ? <em>{t('info.you')}</em> : null}</b>
                  <small>{p.cell ? t('info.jailed') : !p.alive ? t('info.dead') : p.connected ? t('info.alive') : t('info.away')}{role ? <span className={`role-tag ${factionClass(roleDef(role).faction)}`}><Icon name={roleIcon(role)} />{t(roleDef(role).nameKey)}{p.role ? '' : ` · ${t('info.onlyYou')}`}</span> : null}</small></div>
                {p.id !== you && p.alive ? <MarkButtons playerId={p.id} name={p.name} /> : null}
              </li>
            );
          })}
        </ul>
        <aside>
          {settings ? (
            <section><h3>{t('info.rules')}</h3>
              <ul className="rule-list">
                <li>{t(`mode.${settings.mode}`)}</li><li>{t(settings.voting.open ? 'lobby.voteOpen' : 'lobby.voteSecret')}</li><li>{t(settings.voting.absoluteMajority ? 'info.majority' : 'info.plurality')}</li>
                <li>{t(settings.rules.revealRoleOnDeath ? 'info.revealYes' : 'info.revealNo')}</li><li>{t('info.rounds', { n: settings.rules.maxRounds })}</li><li>{t('info.times', { day: formatSeconds(settings.durations.day), night: formatSeconds(settings.durations.night) })}</li>
                <li>{t('info.missions', { n: settings.missions.perPlayer })}{settings.missions.reveal ? ` ${t('info.missionsReveal')}` : ''}</li><li>{settings.sabotage.enabled.length > 0 ? t('info.sabotage', { time: formatSeconds(settings.sabotage.seconds) }) : t('info.noSabotage')}</li><li>{t('info.killCooldown', { time: formatSeconds(settings.rules.killCooldown) })}</li>
              </ul></section>
          ) : null}
          <section className="info-log"><h3>{t('info.log')}</h3>
            {log.length === 0 ? <p className="muted">{t('info.noLog')}</p> : <ul>{[...log].reverse().map((n) => <li key={n.id} className={`tone-${n.tone}`}><Icon name={n.icon ?? 'scroll'} />{n.clock ? <time>{n.clock}</time> : null}<span>{tm(n.text)}</span></li>)}</ul>}
          </section>
        </aside>
      </div>
    </Modal>
  );
}

export function reliabilityWord(r: number): 'fragile' | 'doubtful' | 'fair' | 'solid' | 'strong' {
  return r < 0.38 ? 'fragile' : r < 0.55 ? 'doubtful' : r < 0.7 ? 'fair' : r < 0.85 ? 'solid' : 'strong';
}

export function EvidenceCard({ e, fresh, onShare, busy }: { e: EvidenceView; fresh?: boolean; onShare?: (() => void) | undefined; busy?: boolean }) {
  const seat = useSeats();
  const word = reliabilityWord(e.reliability);
  const by = seat(e.sharedBy);
  return (
    <article className={`evidence ev-${e.type} ${fresh ? 'is-fresh' : ''}`}>
      <span className="ev-icon"><Icon name={e.type} /></span>
      <div className="ev-main">
        <header><small>{t(`evidence.type.${e.type}`)}</small>{fresh ? <span className="ev-new">{t('note.new')}</span> : null}</header>
        <p>{tm(e.text)}</p>
        <footer><span>{t('note.when', { round: e.round, clock: e.clock, place: e.placeName })}</span><span>{tm(e.origin)}</span></footer>
      </div>
      <div className="ev-side">
        <span className={`trust trust-${word}`} title={t('note.reliabilityHint')}><span className="trust-pips" aria-hidden>{[0.2, 0.45, 0.6, 0.75, 0.9].map((x) => <i key={x} className={e.reliability >= x - 0.08 ? 'on' : ''} />)}</span>{t(`trust.${word}`)}</span>
        {e.sharedBy ? <small className="ev-shared"><Icon name="gavel" />{by ? t('note.sharedBy', { name: by.player.name }) : t('note.shared')}</small> : onShare ? <Button size="sm" variant="ink" icon="gavel" busy={busy} onClick={onShare}>{t('note.share')}</Button> : null}
      </div>
    </article>
  );
}

export function NotebookPanel({ onClose }: { onClose: () => void }) {
  const { game } = useServices();
  const matchId = useMatch((s) => s.matchId);
  const evidence = useMatch((s) => s.evidence);
  const trial = useMatch((s) => s.trial);
  const alive = useMatch((s) => s.self?.alive ?? false);
  const players = useMatch((s) => s.players);
  const you = useMatch((s) => s.you);
  const see = useMatch((s) => s.seeEvidence);
  const notes = useNotebook((s) => notesFor(s, matchId));
  const { setText, setPlayerNote } = useNotebook.getState();
  const seat = useSeats();
  const [fresh] = useState(() => useMatch.getState().freshEvidence);
  const [tab, setTab] = useState<'evidence' | 'diary' | 'board' | 'notes'>('evidence');
  const [type, setType] = useState<EvidenceType | 'all'>('all');
  const [order, setOrder] = useState<'recent' | 'reliable'>('recent');
  const [about, setAbout] = useState('');
  const [busy, run] = useBusy();
  useEffect(see, [see, evidence]);
  const types = EVIDENCE_TYPES.filter((x) => evidence.some((e) => e.type === x));
  const shown = useMemo(() => {
    const name = about.toLowerCase();
    const list = evidence.filter((e) => (type === 'all' || e.type === type) && (!name || `${tm(e.text)} ${e.placeName}`.toLowerCase().includes(name)));
    return order === 'reliable' ? [...list].sort((a, b) => b.reliability - a.reliability) : list.reverse();
  }, [evidence, type, order, about]);
  const canShare = alive && trial !== null && (trial.stage === 'gathering' || trial.stage === 'discussion' || trial.stage === 'defense');
  return (
    <Modal title={t('note.title')} onClose={onClose} className="modal-lg notebook">
      <Segmented tabs label={t('note.title')} value={tab} onChange={setTab} options={[{ value: 'evidence', label: t('note.evidence'), icon: 'investigation' }, { value: 'diary', label: t('note.diary'), icon: 'hourglass' }, { value: 'board', label: t('note.board'), icon: 'wanted' }, { value: 'notes', label: t('note.notes'), icon: 'pencil' }]} />
      {tab === 'evidence' ? (evidence.length === 0 ? <Empty icon="notebook" title={t('note.empty')} text={t('note.empty.text')} /> : (
        <>
          <div className="note-filters">
            <div role="radiogroup" aria-label={t('note.filter')} className="chips">
              <button type="button" role="radio" aria-checked={type === 'all'} className={`chip ${type === 'all' ? 'on' : ''}`} onClick={() => setType('all')}>{t('note.all', { n: evidence.length })}</button>
              {types.map((x) => <button key={x} type="button" role="radio" aria-checked={type === x} className={`chip ${type === x ? 'on' : ''}`} onClick={() => setType(x)}><Icon name={x} />{t(`evidence.type.${x}`)}</button>)}
            </div>
            <input className="input" type="search" placeholder={t('note.search')} aria-label={t('note.search')} value={about} onChange={(e) => setAbout(e.target.value)} />
            <Segmented label={t('note.order')} value={order} onChange={setOrder} options={[{ value: 'recent', label: t('note.recent') }, { value: 'reliable', label: t('note.reliable') }]} />
          </div>
          <div className="note-list">
            {shown.length === 0 ? <p className="note">{t('note.noMatch')}</p> : shown.map((e) => <EvidenceCard key={e.id} e={e} fresh={fresh.has(e.id)} busy={busy} onShare={canShare ? () => void run(() => game.command('evidence:share', { evidenceId: e.id })) : undefined} />)}
          </div>
          {canShare ? null : <p className="note">{t('note.shareLater')}</p>}
        </>
      )) : tab === 'diary' ? <Diary /> : tab === 'board' ? (
        <div className="board-cols">
          {([...MARKS.map((m) => m.value), 'none'] as const).map((col) => {
            const list = players.filter((p) => p.id !== you && (notes.marks[p.id] ?? 'none') === col);
            return (
              <section key={col} className={`board-col col-${col}`}>
                <h3>{col === 'none' ? null : <Icon name={MARKS.find((m) => m.value === col)?.icon ?? 'help'} />}{t(`mark.${col}`)}<b className="num">{list.length}</b></h3>
                {list.map((p) => {
                  const s = seat(p.id);
                  return (
                    <div key={p.id} className={`suspect ${p.alive ? '' : 'dead'}`} style={{ '--seat': s?.color } as React.CSSProperties}>
                      <Portrait appearance={p.appearance} size={96} /><b><Brand seat={s?.index ?? 0} />{p.name}</b><MarkButtons playerId={p.id} name={p.name} />
                      <input className="input" maxLength={200} aria-label={t('note.about', { name: p.name })} placeholder={t('note.why')} value={notes.perPlayer[p.id] ?? ''} onChange={(e) => { if (matchId) setPlayerNote(matchId, p.id, e.target.value); }} />
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="stack"><p className="note">{t('note.private')}</p>
          <textarea className="input ruled" maxLength={4000} aria-label={t('note.notes')} placeholder={t('note.placeholder')} value={notes.text} onChange={(e) => { if (matchId) setText(matchId, e.target.value); }} />
        </div>
      )}
    </Modal>
  );
}

export function InventoryPanel({ onClose }: { onClose: () => void }) {
  const items = useMatch((s) => s.self?.inventory) ?? [];
  return (
    <Modal title={t('inv.title')} onClose={onClose} className="modal-md">
      {items.length === 0 ? <Empty icon="satchel" title={t('inv.empty')} text={t('inv.empty.text')} /> : (
        <ul className="inventory">{items.map((i) => <li key={i.id}><span className="inv-icon"><Icon name={itemIcon(i.itemKey)} fallback="satchel" /></span><b>{t(i.itemKey)}</b>{i.count > 1 ? <span className="inv-count">×{i.count}</span> : null}<small>{t(`inv.hint.${itemIcon(i.itemKey)}`)}</small></li>)}</ul>
      )}
      <h3>{t('inv.errands')}</h3><Objectives /><Statuses />
    </Modal>
  );
}

export function AbilitiesPanel({ onClose }: { onClose: () => void }) {
  const self = useMatch((s) => s.self);
  const slots = useAbilitySlots();
  const now = useServerNow(500);
  if (!self) return null;
  const def = roleDef(self.role);
  return (
    <Modal title={t(def.nameKey)} onClose={onClose} className="modal-lg">
      <div className={`role-sheet ${factionClass(self.faction)}`}>
        <div className="role-sheet-side"><span className="role-seal"><Icon name={roleIcon(self.role)} /></span><b>{t(`faction.${self.faction}.name`)}</b><p>{t(`faction.${self.faction}.desc`)}</p></div>
        <div>
          <p className="lead">{t(def.descKey)}</p>
          {slots.map((slot, i) => {
            const why = blockedReason(slot, now);
            return (
              <article key={slot.def.id} className="how-ability"><span className="kbd-icon"><Icon name={slot.def.icon} /><kbd>{i + 1}</kbd></span>
                <div><b>{t(slot.def.nameKey)}</b><p>{t(slot.def.descKey)}</p>
                  <ul className="facts"><li>{slot.def.targetRules.range === null || slot.def.target === 'none' || slot.def.target === 'evidence' ? t('ability.anywhere') : t('ability.range', { n: Math.round(slot.def.targetRules.range) })}</li>
                    {slot.def.cooldownMs > 0 ? <li>{t('ability.cooldown', { time: formatClock(slot.def.cooldownMs) })}</li> : null}{slot.state.usesLeftMatch !== null ? <li>{t('ability.leftMatch', { n: slot.state.usesLeftMatch })}</li> : null}</ul>
                  <small className={why ? 'bad' : 'good'}><Icon name={why ? 'lock' : 'check'} />{why ?? t('ability.ready')}</small></div>
              </article>
            );
          })}
          <p className="tip"><b>{t('how.tipLabel')}</b> {t(def.tipKey)}</p>
        </div>
      </div>
    </Modal>
  );
}

export function Dock() {
  const toggle = useUi((s) => s.togglePanel);
  const duel = useMatch((s) => s.shootout !== null);
  const fresh = useMatch((s) => s.freshEvidence.size);
  const items = useMatch((s) => s.self?.inventory.reduce((n, i) => n + i.count, 0) ?? 0);
  if (duel) return <nav className="dock" aria-label={t('hud.panels')}><IconButton icon="map" label={t('hud.openMap')} tip="left" onClick={() => toggle('map')} /><IconButton icon="gear" label={`${t('menu.settings')} (Esc)`} tip="left" onClick={() => toggle('settings')} /></nav>;
  return (
    <nav className="dock" aria-label={t('hud.panels')}>
      <IconButton icon="notebook" label={`${t('note.title')} (J)`} tip="left" badge={fresh} className={fresh ? 'pulse' : ''} onClick={() => toggle('notebook')} />
      <IconButton icon="satchel" label={`${t('inv.title')} (I)`} tip="left" className={items ? 'has' : ''} onClick={() => toggle('inventory')} />
      <IconButton icon="users" label={`${t('info.title')} (Tab)`} tip="left" onClick={() => toggle('info')} />
      <IconButton icon="scroll" label={`${t('hud.roleSheet')} (K)`} tip="left" onClick={() => toggle('abilities')} />
      <IconButton icon="gear" label={`${t('menu.settings')} (Esc)`} tip="left" onClick={() => toggle('settings')} />
    </nav>
  );
}
