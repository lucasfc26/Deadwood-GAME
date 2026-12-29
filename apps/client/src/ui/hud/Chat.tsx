import type { ChatChannel, ChatMessage } from '@deadwood/protocol';
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import { usableChannels, useMatch, useSettings } from '../../state';
import { useSeats } from '../colors';
import { Brand, Icon, IconButton, Segmented } from '../kit';
import { ChatInput, ChatLog } from '../kit/ChatLog';

const CHANNEL_ICON: Record<ChatChannel, string> = { lobby: 'chat', near: 'chat', trial: 'gavel', gang: 'bandit', dead: 'skull' };
const PEEK_MS = 9000;

export function Author({ m }: { m: ChatMessage }) {
  const seat = useSeats();
  const s = seat(m.fromId);
  if (!m.fromId) return <b className="anon"><Icon name="postman" />{m.fromName ?? t('chat.anonymous')}</b>;
  return <b style={{ '--seat': s?.color } as React.CSSProperties}>{s ? <Brand seat={s.index} /> : null}{m.fromName ?? s?.player.name ?? t('chat.anonymous')}</b>;
}

/**
 * Open: log + input. Closed: the last lines float over the world and fade, so the map stays free.
 * `docked` keeps it open during a trial.
 */
export function Chat({ inputRef, docked }: { inputRef: React.RefObject<HTMLInputElement | null>; docked?: boolean }) {
  const chat = useMatch((s) => s.chat);
  const unread = useMatch((s) => s.unread);
  const readChat = useMatch((s) => s.readChat);
  const phase = useMatch((s) => s.phase);
  const self = useMatch((s) => s.self);
  const trial = useMatch((s) => s.trial);
  const settings = useMatch((s) => s.settings);
  const duel = useMatch((s) => s.shootout !== null);
  const pinned = useSettings((s) => s.chatOpen);
  const update = useSettings((s) => s.update);
  const channels = useMemo(() => usableChannels({ phase, self, trial, settings }), [phase, self, trial, settings]);
  const [picked, setPicked] = useState<ChatChannel | null>(null);
  const channel = picked && channels.includes(picked) ? picked : channels[0];
  const open = docked || pinned;
  const [, tick] = useState(0);
  useEffect(() => { if (open && unread) readChat(); }, [open, unread, readChat]);
  useEffect(() => {
    if (open || chat.length === 0) return;
    const id = setTimeout(() => tick((n) => n + 1), PEEK_MS);
    return () => clearTimeout(id);
  }, [open, chat]);

  if (!open) {
    const recent = chat.slice(-3).filter((m) => Date.now() - m.at < PEEK_MS);
    return (
      <section className="chat chat-closed" aria-label={t('chat.title')}>
        {recent.map((m) => <p key={m.id} className={`msg msg-${m.channel}`}><Author m={m} /><span>{m.text}</span></p>)}
        <button type="button" className="chat-open" onClick={() => { update({ chatOpen: true }); requestAnimationFrame(() => inputRef.current?.focus()); }}><Icon name="chat" />{t('chat.open')}<kbd>C</kbd>{unread ? <span className="badge">{unread > 9 ? '9+' : unread}</span> : null}</button>
      </section>
    );
  }
  return (
    <section className={`chat ${docked ? 'chat-docked' : ''}`} aria-label={t('chat.title')}>
      <header className="chat-head">
        {channels.length > 1 && channel ? (
          <Segmented tabs label={t('chat.channel')} value={channel} onChange={setPicked} options={channels.map((c) => ({ value: c, label: t(duel && c === 'gang' ? 'chat.team' : `chat.${c}`), icon: CHANNEL_ICON[c] }))} />
        ) : <span className="chat-title"><Icon name={CHANNEL_ICON[channel ?? 'near']} />{t(channel ? `chat.${channel}` : 'chat.title')}</span>}
        {docked ? null : <IconButton icon="down" label={t('chat.close')} sound="ui_close" onClick={() => update({ chatOpen: false })} />}
      </header>
      <ChatLog messages={chat} empty={t(self?.alive === false ? 'chat.deadEmpty' : docked ? 'chat.trialEmpty' : 'chat.none')} author={(m) => <Author m={m} />} />
      {channel ? <ChatInput channel={channel} placeholder={t(duel && channel === 'gang' ? 'chat.say.team' : `chat.say.${channel}`)} inputRef={inputRef} onLeave={() => inputRef.current?.blur()} /> : <p className="chat-empty">{t('chat.closed')}</p>}
    </section>
  );
}
