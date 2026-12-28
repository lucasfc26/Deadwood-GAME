import type { ChatChannel, ChatCmd, ChatMessage } from '@deadwood/protocol';
import type { PlayerId } from '@deadwood/shared';
import { audit, dist, living, newId, send } from './core.js';
import { fail } from './errors.js';
import type { Match, Player } from './state.js';
import { isTrial, perceive } from './visibility.js';

const HEARING_DAY = 9;
const HEARING_NIGHT = 6;
const LOG_LIMIT = 300;

export function pushChat(m: Match, channel: ChatChannel, from: Player | null, to: PlayerId[], text: string): void {
  if (to.length === 0) return;
  const message: ChatMessage = { id: newId(m, 'c'), channel, fromId: from?.id ?? null, fromName: from?.name ?? null, text, at: m.now };
  m.chatLog.push({ msg: message, to: new Set(to) });
  if (m.chatLog.length > LOG_LIMIT) m.chatLog.shift();
  send(m, to, 'chat:message', message);
}

/** Control and bidirectional-override characters could forge the look of another line. */
const clean = (s: string): string => s.replace(/[\p{Cc}\u200b\u202a-\u202e\u2066-\u2069\ufeff]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);

export function say(m: Match, p: Player, cmd: ChatCmd): void {
  const text = clean(cmd.text);
  if (!text) return fail('error.empty_text');
  audit(m, 'chat', p.id, null, { channel: cmd.channel, text });
  if (!p.alive) {
    // The dead only reach the dead, whatever channel their client asks for.
    if (cmd.channel !== 'dead') return fail('error.chat_dead');
    return pushChat(m, 'dead', p, m.players.filter((q) => !q.alive).map((q) => q.id), text);
  }
  switch (cmd.channel) {
    case 'gang': {
      if (p.faction !== 'GANG' || !m.settings.rules.gangKnowsAllies) return fail('error.chat_no_gang');
      return pushChat(m, 'gang', p, living(m).filter((q) => q.faction === 'GANG').map((q) => q.id), text);
    }
    case 'trial':
      if (!isTrial(m)) return fail('error.chat_no_trial');
      return speakAtTrial(m, p, text);
    case 'near':
      return isTrial(m) ? speakAtTrial(m, p, text) : speakNearby(m, p, text);
    case 'dead':
      return fail('error.chat_alive');
    default:
      return fail('error.chat_channel');
  }
}

function speakAtTrial(m: Match, p: Player, text: string): void {
  const t = m.trial;
  if (t?.stage === 'defense' && t.candidates[t.speakerIndex] !== p.id) return fail('error.chat_defense');
  if (t?.stage === 'last_words' && t.condemned !== p.id) return fail('error.chat_last_words');
  // The dead may listen: what is said in the square is public.
  pushChat(m, 'trial', p, m.players.map((q) => q.id), text);
}

/** Those who see the speaker know who it is; the rest hear a voice in the dark. */
function speakNearby(m: Match, p: Player, text: string): void {
  const reach = m.phase === 'NIGHT' ? HEARING_NIGHT : HEARING_DAY;
  const known: PlayerId[] = [p.id];
  const unknown: PlayerId[] = [];
  for (const q of m.players) {
    if (q === p) continue;
    const ghost = !q.alive && m.settings.rules.ghosts;
    if (!q.alive && !ghost) continue;
    const walls = m.world.wallsBetween(p.pos, q.pos, m.doorOpen);
    // Sitting still is the oldest way to overhear a conversation.
    if (dist(p.pos, q.pos) + walls * 3 > reach + (q.sitting ? 4 : 0)) continue;
    (ghost || perceive(m, q, p) === 'clear' ? known : unknown).push(q.id);
  }
  pushChat(m, 'near', p, known, text);
  pushChat(m, 'near', null, unknown, text);
}
