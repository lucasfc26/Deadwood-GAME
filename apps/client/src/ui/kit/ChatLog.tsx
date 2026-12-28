import type { ChatChannel, ChatMessage } from '@deadwood/protocol';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { Icon } from '../icons/Icon';
import { useServices } from '../services';

/** Message list that sticks to the bottom unless the reader scrolled up. */
export function ChatLog({ messages, author, empty }: { messages: ChatMessage[]; author: (m: ChatMessage) => ReactNode; empty: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => { const el = ref.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [messages]);
  return (
    <div
      ref={ref} className="chat-log" role="log" aria-label={t('chat.title')} aria-live="polite" tabIndex={0}
      onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}
    >
      {messages.length === 0 ? <p className="chat-empty">{empty}</p> : messages.map((m) => (
        <p key={m.id} className={`msg msg-${m.channel}`}>{author(m)}<span>{m.text}</span></p>
      ))}
    </div>
  );
}

export function ChatInput({ channel, placeholder, inputRef, onLeave }: { channel: ChatChannel; placeholder: string; inputRef?: React.RefObject<HTMLInputElement | null>; onLeave?: () => void }) {
  const { game } = useServices();
  const [text, setText] = useState('');
  const send = async () => {
    const body = text.trim();
    if (!body) { onLeave?.(); return; }
    setText('');
    if (!(await game.chat(channel, body))) setText((now) => now || body); // give the words back on failure
  };
  return (
    <form className="chat-input" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <input
        ref={inputRef} className="input" value={text} maxLength={240} placeholder={placeholder} aria-label={placeholder} autoComplete="off" onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="ibtn" aria-label={t('chat.send')} disabled={!text.trim()}><Icon name="send" /></button>
    </form>
  );
}
