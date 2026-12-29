import type { ClientEvent } from '@deadwood/protocol';

/** [sustained per second, burst] for each event of one user. */
export const EVENT_RATES: Record<ClientEvent, readonly [number, number]> = {
  'player:move': [40, 60], // the client sends at most one per 20 Hz tick, bursts come from network jitter
  'gun:aim': [30, 50], // one per tick while the trigger is held
  'gun:reload': [1, 5],
  'player:interact': [5, 10],
  'player:emote': [0.5, 3],
  'player:reconnect': [0.5, 6],
  'ability:use': [4, 8],
  'body:report': [1, 4],
  'sabotage:start': [1, 4],
  'evidence:share': [1, 6],
  'trial:accuse': [2, 6],
  'trial:rest': [1, 3],
  'vote:cast': [2, 8],
  'chat:send': [1, 6],
  'room:create': [0.1, 4],
  'room:join': [0.5, 6],
  'room:leave': [1, 5],
  'room:ready': [2, 8],
  'room:appearance': [1, 10],
  'room:settings': [5, 20], // sliders
  'room:kick': [1, 11],
  'room:add_bots': [1, 12],
  'room:team': [3, 15],
  'room:transfer': [1, 4],
  'room:start': [1, 5],
  'room:close': [1, 3],
  'room:rematch': [1, 3],
};

export const SOCKET_LIMITS = {
  /** Largest legitimate message is room:settings, under 2 KB. */
  maxMessageBytes: 16 * 1024,
  nonceCache: 256,
  nonceTtlMs: 120_000,
  /** Refused messages (too fast, unknown, malformed) before the socket is closed... */
  strikes: 200,
  /** ...unless they are spread over time: this many are forgiven per second. */
  strikesForgiven: 5,
  /** Limits outlive the socket, so reconnecting does not reset them. */
  forgetAfterMs: 5 * 60_000,
} as const;
