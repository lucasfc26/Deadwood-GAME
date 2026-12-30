import type { RoomMember, RoomState } from '@deadwood/protocol';
import { COSMETICS_BY_ID } from '@deadwood/game-data';
import { isShootout, minPlayersOf, teamsOf, townSizeFor } from '@deadwood/shared';
import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { canStart, useRoom, useSession, useUi } from '../../state';
import { inviteLink } from '../account';
import { Button, Confirm, Icon, IconButton, Portrait, useBusy, useEscape } from '../kit';
import { teamName } from '../hud/Shootout';
import { ChatInput, ChatLog } from '../kit/ChatLog';
import { useServices } from '../services';
import { Backdrop } from './Backdrop';
import { MODE_ICON } from './CreateRoom';
import { wornId } from '../wardrobe';
import { EffectLayer } from './Flourish';
import { HorseTag } from './ItemCard';
import { formatSeconds, formatZoom, SettingsEditor } from './SettingsEditor';

async function copy(text: string, doneKey: string) {
  const flash = useUi.getState().flash;
  try {
    await navigator.clipboard.writeText(text);
    flash({ key: doneKey }, 'good');
  } catch {
    flash({ key: 'lobby.copyFailed' }, 'bad');
  }
}

type Ask = { kind: 'kick' | 'transfer'; member: RoomMember } | { kind: 'leave' | 'close' } | null;

function Poster({ member, mine, host, index, room, onAsk }: { member: RoomMember; mine: boolean; host: boolean; index: number; room: RoomState; onAsk: (a: Ask) => void }) {
  const { game } = useServices();
  const { mode, shootout } = room.settings;
  const teams = isShootout(mode) ? teamsOf(mode, shootout) : 0;
  const horse = COSMETICS_BY_ID.get(wornId(member.appearance, 'horse'));
  return (
    <li className={`poster ${member.ready || member.isHost ? 'is-ready' : ''} ${member.connected ? '' : 'is-off'} ${mine ? 'is-mine' : ''}`} style={{ '--tilt': `${((index * 37) % 5) - 2}deg` } as React.CSSProperties}>
      <span className="poster-nail" aria-hidden />
      <span className="poster-figure"><Portrait appearance={member.appearance} size={320} full /><EffectLayer effect={wornId(member.appearance, 'effect')} />{horse && horse.colors.length ? <HorseTag def={horse} /> : null}</span>
      <span className="poster-name">{member.name}</span>
      <span className="poster-sub">{member.isBot ? t('lobby.botSub') : t('profile.level', { n: member.level })}</span>
      {teams > 0 ? (
        <select
          className="poster-team" aria-label={t('lobby.teamOf', { name: member.name })} value={member.team ?? ''} disabled={room.status !== 'lobby' || !(mine || host)}
          onChange={(e) => void game.command('room:team', { playerId: member.id, team: e.target.value === '' ? null : Number(e.target.value) })}
        >
          <option value="">{t('lobby.teamAuto')}</option>
          {Array.from({ length: teams }, (_, i) => <option key={i} value={i}>{teamName(mode, i)}</option>)}
        </select>
      ) : null}
      {member.isBot ? <span className="poster-stamp bot">{t('lobby.bot')}</span> : !member.connected ? <span className="poster-stamp off">{t('lobby.offline')}</span> : member.isHost ? <span className="poster-stamp host"><Icon name="crown" />{t('lobby.host')}</span> : member.ready ? <span className="poster-stamp ready">{t('lobby.ready')}</span> : null}
      {host && !mine ? (
        <span className="poster-tools">
          {member.isBot ? null : <IconButton icon="crown" label={t('lobby.transfer', { name: member.name })} onClick={() => onAsk({ kind: 'transfer', member })} />}
          <IconButton icon="boot_out" label={t('lobby.kick', { name: member.name })} onClick={() => onAsk({ kind: 'kick', member })} />
        </span>
      ) : null}
    </li>
  );
}

function Rules({ room, onOpen }: { room: RoomState; onOpen: () => void }) {
  const s = room.settings;
  const editable = useSession((x) => x.me?.id) === room.hostId;
  return (
    <button type="button" className="rules-card" onClick={onOpen}>
      <Icon name={MODE_ICON[s.mode]} size="2rem" />
      <span><b>{t(`mode.${s.mode}`)}</b>
        <small>{isShootout(s.mode) ? t('lobby.duelRules', { sides: s.mode === 'rescue' ? t('set.duel.two') : s.shootout.teams === 0 ? t('set.duel.solo') : t('set.duel.nTeams', { n: s.shootout.teams }), lives: s.shootout.lives, magazine: s.shootout.magazine, minutes: s.shootout.minutes }) : t('lobby.rules', { day: formatSeconds(s.durations.day), night: formatSeconds(s.durations.night), vote: t(s.voting.open ? 'lobby.voteOpen' : 'lobby.voteSecret') })}{' · '}{t('lobby.map', { size: t(`set.map.${townSizeFor(s.map, Math.max(minPlayersOf(s.mode), room.members.length))}`) })}{' · '}{t(`set.view.${s.camera.view}`)}{s.camera.view === 'iso' ? ` (${s.camera.zoom === null ? t('lobby.zoomFree') : formatZoom(s.camera.zoom)})` : null}</small></span>
      <span className="rules-more">{t(editable ? 'lobby.editRules' : 'lobby.seeRules')}<Icon name="right" /></span>
    </button>
  );
}

export function LobbyScreen() {
  const { game, audio } = useServices();
  const room = useRoom((s) => s.room);
  const chat = useRoom((s) => s.chat);
  const me = useSession((s) => s.me);
  const online = useSession((s) => s.connection === 'online');
  const go = useUi((s) => s.go);
  const [editing, setEditing] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, run] = useBusy();
  const [adding, add] = useBusy();
  const hasRoom = room !== null;
  useEscape(() => setAsk({ kind: 'leave' }), hasRoom);
  useEffect(() => { audio.setMood('lobby'); }, [audio]);
  if (!room || !me) return <Backdrop />;
  const self = room.members.find((m) => m.id === me.id);
  const host = room.hostId === me.id;
  const check = canStart(room, minPlayersOf(room.settings.mode));
  const empty = Math.max(0, room.settings.maxPlayers - room.members.length);
  const mayAdd = host && room.status === 'lobby' && empty > 0;
  const addBots = (count: number) => void add(() => game.command('room:add_bots', { count }));
  const askFor = (a: Ask) => { if (a?.kind === 'kick' && a.member.isBot) void game.command('room:kick', { playerId: a.member.id }); else setAsk(a); };
  const why = check.missing > 0 ? t('lobby.needMore', { n: check.missing }) : check.waiting.length > 0 ? t('lobby.waitingFor', { names: check.waiting.slice(0, 3).join(', ') + (check.waiting.length > 3 ? '…' : '') }) : t('lobby.allSet');

  return (
    <>
      <Backdrop />
      <main className="lobby">
        <section className="wood board" aria-label={t('lobby.members')}>
          <header className="board-head">
            <h1>{room.name}</h1>
            {mayAdd ? <Button variant="brass" size="sm" icon="users" busy={adding} disabled={!online} onClick={() => addBots(empty)}>{t('lobby.fillBots')}</Button> : null}
            <span className="board-count"><Icon name="users" />{t('rooms.count', { n: room.members.length, max: room.settings.maxPlayers })}</span>
          </header>
          <ul className={`posters n-${room.settings.maxPlayers > 8 ? 'many' : 'few'}`}>
            {room.members.map((m, i) => <Poster key={m.id} member={m} mine={m.id === me.id} host={host && room.status === 'lobby'} index={i} room={room} onAsk={askFor} />)}
            {Array.from({ length: empty }, (_, i) => (
              <li key={`e${i}`} className="poster poster-empty"><span className="poster-nail" aria-hidden /><Icon name="hat" />
                {mayAdd ? <Button variant="dark" size="sm" disabled={!online || adding} onClick={() => addBots(1)}>{t('lobby.addBot')}</Button> : <small>{t('lobby.emptySeat')}</small>}
              </li>
            ))}
          </ul>
        </section>
        <aside className="lobby-side">
          <section className="paper code-card">
            <span className="label">{t('rooms.code')}</span>
            <button type="button" className="code-big" onClick={() => void copy(room.code, 'lobby.copied')} aria-label={t('lobby.copyCode', { code: room.code.split('').join(' ') })}>{room.code}<Icon name="copy" /></button>
            <Button variant="ink" size="sm" icon="link" onClick={() => void copy(inviteLink(room.code), 'lobby.linkCopied')}>{t('lobby.copyLink')}</Button>
            <small>{t(room.hasPassword ? 'lobby.withPassword' : room.isPublic ? 'lobby.public' : 'lobby.private')}</small>
          </section>
          <Rules room={room} onOpen={() => setEditing(true)} />
          <section className="leather lobby-chat">
            <ChatLog
              messages={chat} empty={t('chat.lobbyEmpty')}
              author={(m) => <b className={m.fromId === me.id ? 'mine' : ''}>{m.fromName ?? t('chat.anonymous')}</b>}
            />
            <ChatInput channel="lobby" placeholder={t('chat.lobbyPlaceholder')} />
          </section>
          <section className="lobby-actions">
            <div className="row">
              <Button variant="dark" icon="hat" onClick={() => go('customize')}>{t('lobby.dress')}</Button>
              <Button variant="dark" icon="exit" onClick={() => setAsk({ kind: 'leave' })}>{t('lobby.leave')}</Button>
              {host ? <IconButton icon="close" label={t('lobby.close')} tip="left" onClick={() => setAsk({ kind: 'close' })} /> : null}
            </div>
            {host ? (
              <Button variant="primary" size="lg" busy={busy} disabled={!check.ok || !online} aria-describedby="start-why" onClick={() => void run(() => game.command('room:start', {}))}>{t('lobby.start')}</Button>
            ) : (
              <Button variant={self?.ready ? 'brass' : 'primary'} size="lg" icon={self?.ready ? 'check' : undefined} busy={busy} disabled={!online} aria-pressed={self?.ready ?? false} onClick={() => void run(() => game.command('room:ready', { ready: !self?.ready }))}>{t(self?.ready ? 'lobby.unready' : 'lobby.beReady')}</Button>
            )}
            <p id="start-why" className="lobby-why" role="status">{host ? why : t(self?.ready ? 'lobby.waitHost' : 'lobby.hintReady')}</p>
          </section>
        </aside>
      </main>
      {editing ? <SettingsEditor settings={room.settings} players={room.members.length} editable={host && room.status === 'lobby'} onClose={() => setEditing(false)} /> : null}
      {ask && 'member' in ask ? (
        <Confirm
          title={t(`lobby.${ask.kind}.title`)} text={t(`lobby.${ask.kind}.text`, { name: ask.member.name })} action={t(`lobby.${ask.kind}.go`)} danger={ask.kind === 'kick'} onClose={() => setAsk(null)}
          onConfirm={() => void game.command(ask.kind === 'kick' ? 'room:kick' : 'room:transfer', { playerId: ask.member.id })}
        />
      ) : ask ? (
        <Confirm title={t(`lobby.${ask.kind}.title`)} text={t(`lobby.${ask.kind}.text`)} action={t(`lobby.${ask.kind}.go`)} danger={ask.kind === 'close'} onClose={() => setAsk(null)} onConfirm={() => void (ask.kind === 'leave' ? game.leaveRoom() : game.command('room:close', {}))} />
      ) : null}
    </>
  );
}
