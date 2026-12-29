import { ACHIEVEMENTS, COSMETICS_BY_ID, DEFAULT_APPEARANCE, defaultSettings, randomAppearance } from '@deadwood/game-data';
import type { Ack, AuthResponse, ChatMessage, Me, ProfileResponse, RoomState, RoomSummary, ServerEvent, ServerEvents } from '@deadwood/protocol';
import { Rng, type Appearance, type GameMode, type RoleId } from '@deadwood/shared';
import { NetError, newNonce, type AckEvent, type Command, type ConnectionStatus, type RestApi, type SocketApi } from '../../net';
import { LocalMatch, type Emit } from './localMatch';

export type Fault = 'store' | 'offline' | 'slow' | 'error' | 'empty' | 'anonymous' | 'password' | null;
const NAMES = ['Lucas', 'Josefa', 'Tião', 'Marlene', 'Zé Pólvora', 'Conceição', 'Raimundo', 'Dalva', 'Américo', 'Ivone', 'Baltazar', 'Nair'];
const rng = new Rng('dev-cast');
export const CAST = NAMES.map((name, i) => ({ id: `p${i}`, name, level: 1 + ((i * 5) % 17), appearance: i === 0 ? ({ ...DEFAULT_APPEARANCE } as Appearance) : randomAppearance(rng) }));
const never = <T>() => new Promise<T>(() => undefined);
const later = <T>(v: T, ms = 60) => new Promise<T>((r) => setTimeout(() => r(v), ms));

/** Everything the interface can ask of a server, answered inside the tab. */
export class DevBackend {
  fault: Fault = null;
  me: Me = {
    id: 'p0', username: 'lucas', displayName: 'Lucas', isGuest: false, level: 7, xp: 310, xpForNext: 480, dollars: 640, appearance: CAST[0]?.appearance ?? DEFAULT_APPEARANCE, owned: ['hat_sheriff', 'coat_vest'],
  };
  room: RoomState | null = null;
  match: LocalMatch | null = null;
  auto = false;
  private readonly listeners = new Map<string, Set<(p: never) => void>>();
  private readonly watchers = new Set<(s: ConnectionStatus) => void>();
  private current: ConnectionStatus = 'idle';

  readonly emit: Emit = (event, payload) => this.listeners.get(event)?.forEach((cb) => cb(payload as never));
  status(s: ConnectionStatus): void { this.current = s; this.watchers.forEach((w) => w(s)); }

  makeRoom(members: number, mode: GameMode = 'story', host = true): RoomState {
    const settings = { ...defaultSettings(mode), maxPlayers: Math.max(8, members) };
    return {
      id: 'r1', code: 'K7RQ2', name: 'Saloon do Lucas', isPublic: true, hasPassword: false, hostId: host ? 'p0' : 'p1', status: 'lobby', createdAt: Date.now(), settings,
      members: CAST.slice(0, members).map((c, i) => ({ id: c.id, name: c.name, level: c.level, appearance: c.appearance, ready: i % 3 !== 2, connected: i !== 4, isHost: c.id === (host ? 'p0' : 'p1'), isBot: false, team: null })),
    };
  }
  setRoom(room: RoomState | null): void { this.room = room; this.emit('room:state', room); }
  say(channel: ChatMessage['channel'], i: number, text: string, anonymous = false): void {
    const c = CAST[i];
    this.emit('chat:message', { id: newNonce(), channel, fromId: anonymous || !c ? null : c.id, fromName: anonymous || !c ? null : c.name, text, at: Date.now() });
  }
  newMatch(opts: { players?: number; role?: RoleId | undefined; seed?: string; mode?: GameMode; town?: string }): LocalMatch {
    this.match?.stop();
    const settings = this.room?.settings ?? defaultSettings(opts.mode ?? 'story');
    this.match = new LocalMatch({
      townSeed: opts.town ?? 'dev-town-3', seed: opts.seed ?? 'dev', settings, you: 'p0', role: opts.role,
      players: CAST.slice(0, opts.players ?? 9).map(({ id, name, appearance }) => ({ id, name, appearance })),
    });
    return this.match;
  }

  private answer<T>(value: () => T): Promise<T> {
    if (this.fault === 'slow') return never<T>();
    if (this.fault === 'offline') return Promise.reject(new NetError({ key: 'error.offline' }));
    if (this.fault === 'error') return Promise.reject(new NetError({ key: 'error.timeout' }, 504));
    return later(null).then(value);
  }
  private readonly auth = (): AuthResponse => ({ user: this.me, socketToken: 'dev' });

  readonly rest: RestApi = {
    entry: () => later({ storeUrl: this.fault === 'store' ? 'https://games.maselcorp.com.br' : null }),
    register: (b) => this.answer(() => { this.me = { ...this.me, displayName: b.displayName, username: b.username, isGuest: false }; return this.auth(); }),
    login: () => (this.fault === 'password' ? later(null).then(() => { throw new NetError({ key: 'auth.bad_credentials' }, 401); }) : this.answer(this.auth)),
    guest: (b) => this.answer(() => { this.me = { ...this.me, displayName: b.displayName, username: null, isGuest: true }; return this.auth(); }),
    platform: () => this.answer(this.auth),
    logout: () => this.answer(() => undefined),
    session: () => (this.fault === 'anonymous' ? Promise.reject(new NetError({ key: 'error.unauthorized' }, 401)) : this.answer(this.auth)),
    profile: () => this.answer(() => this.profile()),
    saveAppearance: (a) => this.answer(() => (this.me = { ...this.me, appearance: a })),
    buy: ({ cosmeticId }) => this.answer(() => (this.me = { ...this.me, dollars: this.me.dollars - (COSMETICS_BY_ID.get(cosmeticId)?.price ?? 0), owned: [...this.me.owned, cosmeticId] })),
    rooms: () => this.answer((): RoomSummary[] => (this.fault === 'empty' ? [] : [
      { code: 'K7RQ2', name: 'Saloon do Lucas', mode: 'story', players: 5, capacity: 8, hasPassword: false, status: 'lobby' },
      { code: 'M3XPT', name: 'Só gente honesta', mode: 'hunt', players: 3, capacity: 6, hasPassword: true, status: 'lobby' },
      { code: 'ZZ81B', name: 'Tempestade de sexta', mode: 'chaos', players: 11, capacity: 12, hasPassword: false, status: 'lobby' },
      { code: 'Q0Q0A', name: 'Família Buscapé', mode: 'custom', players: 4, capacity: 4, hasPassword: false, status: 'lobby' },
      { code: 'H4NGM', name: 'Forca ao meio-dia', mode: 'story', players: 9, capacity: 10, hasPassword: false, status: 'playing' },
    ])),
  };
  private profile(): ProfileResponse {
    if (this.fault === 'empty') return { me: this.me, totals: { matches: 0, wins: 0, losses: 0, daysSurvived: 0 }, byRole: [], byFaction: [], achievements: this.medals(0), challenges: [], history: [] };
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    return {
      me: this.me, totals: { matches: 34, wins: 19, losses: 15, daysSurvived: 88 },
      byRole: [{ role: 'sheriff', matches: 6, wins: 4 }, { role: 'doctor', matches: 5, wins: 3 }, { role: 'bandit', matches: 4, wins: 1 }, { role: 'gambler', matches: 2, wins: 1 }, { role: 'bartender', matches: 7, wins: 5 }],
      byFaction: [{ faction: 'TOWN', matches: 22, wins: 14 }, { faction: 'GANG', matches: 9, wins: 4 }, { faction: 'NEUTRAL', matches: 3, wins: 1 }],
      achievements: this.medals(0.6),
      challenges: [
        { id: 'c1', text: { key: 'challenge.play_two', params: { goal: 3 } }, progress: 2, goal: 3, rewardDollars: 30, done: false },
        { id: 'c2', text: { key: 'challenge.errands', params: { goal: 10 } }, progress: 10, goal: 10, rewardDollars: 40, done: true },
      ],
      history: [
        { mode: 'story', matchId: 'm1', playedAt: day(0.1), role: 'bartender', won: true, survived: true, players: 9, townName: 'Santa Poeira' },
        { mode: 'story', matchId: 'm2', playedAt: day(1), role: 'bandit', won: false, survived: false, players: 8, townName: 'Vale do Corvo' },
        { mode: 'story', matchId: 'm3', playedAt: day(3), role: 'gambler', won: true, survived: true, players: 11, townName: 'Rio Seco' },
      ],
    };
  }
  private medals(share: number): ProfileResponse['achievements'] {
    return ACHIEVEMENTS.map((a, i) => { const got = (i * 0.37) % 1 < share * 0.6; return { id: a.id, nameKey: a.nameKey, descKey: a.descKey, icon: a.icon, goal: a.goal, progress: got ? a.goal : Math.floor(a.goal * ((i * 0.29) % 1) * Math.min(1, share * 2)), unlockedAt: got ? new Date(Date.now() - i * 9e7).toISOString() : null }; });
  }

  private handle(event: AckEvent, raw: unknown): Ack<unknown> {
    const p = { ...(raw as Record<string, unknown>), nonce: newNonce() };
    const map: Partial<Record<AckEvent, string>> = { 'player:interact': 'interact', 'player:emote': 'emote', 'ability:use': 'ability', 'evidence:share': 'share_evidence', 'body:report': 'report', 'sabotage:start': 'sabotage', 'trial:accuse': 'accuse', 'trial:rest': 'rest', 'vote:cast': 'vote' };
    const type = map[event];
    if (type || (event === 'chat:send' && p['channel' as never] !== 'lobby')) {
      if (!this.match) return { ok: false, error: { key: 'error.unknown' } };
      return this.match.command({ type: type ?? 'chat', data: p } as Parameters<LocalMatch['command']>[0]);
    }
    const room = this.room;
    const body = raw as { text?: string; ready?: boolean; settings?: RoomState['settings']; playerId?: string; appearance?: Appearance; name?: string; mode?: GameMode; isPublic?: boolean; code?: string; password?: string };
    switch (event) {
      case 'chat:send': this.say('lobby', 0, body.text ?? ''); break;
      case 'room:create': this.setRoom({ ...this.makeRoom(1, body.mode), name: body.name ?? '', isPublic: body.isPublic ?? true, hasPassword: Boolean(body.password) }); break;
      case 'room:join':
        if (body.code === 'M3XPT' && !body.password) return { ok: false, error: { key: 'room.password_required' } };
        if (body.code === 'M3XPT' && body.password !== '1234') return { ok: false, error: { key: 'room.wrong_password' } };
        this.setRoom(this.makeRoom(6, 'story', false)); break;
      case 'room:leave': case 'room:close': this.match?.stop(); this.match = null; this.setRoom(null); break;
      case 'room:ready': if (room) this.setRoom({ ...room, members: room.members.map((m) => (m.id === 'p0' ? { ...m, ready: body.ready ?? false } : m)) }); break;
      case 'room:settings': if (room && body.settings) this.setRoom({ ...room, settings: body.settings }); break;
      case 'room:kick': if (room) this.setRoom({ ...room, members: room.members.filter((m) => m.id !== body.playerId) }); break;
      case 'room:add_bots': if (room) {
        const free = CAST.filter((c) => !room.members.some((m) => m.id === c.id)).slice(0, Math.min((raw as { count: number }).count, room.settings.maxPlayers - room.members.length));
        this.setRoom({ ...room, members: [...room.members, ...free.map((c) => ({ ...c, name: `Bot ${c.name}`, level: 1, ready: true, connected: true, isHost: false, isBot: true, team: null }))] });
      } break;
      case 'room:transfer': if (room && body.playerId) this.setRoom({ ...room, hostId: body.playerId, members: room.members.map((m) => ({ ...m, isHost: m.id === body.playerId })) }); break;
      case 'room:appearance': if (room && body.appearance) { const a = body.appearance; this.setRoom({ ...room, members: room.members.map((m) => (m.id === 'p0' ? { ...m, appearance: a } : m)) }); } break;
      case 'room:start': if (room) { this.setRoom({ ...room, status: 'playing' }); this.newMatch({ players: room.members.length, seed: String(Date.now()) }).go(this.emit, { frozen: false, auto: this.auto }); } break;
      case 'room:rematch': this.match?.stop(); this.match = null; if (room) this.setRoom({ ...room, status: 'lobby' }); break;
      default: break;
    }
    return { ok: true };
  }

  readonly socket: SocketApi = ((self: DevBackend): SocketApi => ({
    get status() { return self.current; },
    onStatus: (cb) => { self.watchers.add(cb); return () => { self.watchers.delete(cb); }; },
    on: <E extends ServerEvent>(event: E, cb: (payload: ServerEvents[E]) => void) => {
      const set = self.listeners.get(event) ?? new Set();
      self.listeners.set(event, set);
      set.add(cb as (p: never) => void);
      return () => { set.delete(cb as (p: never) => void); };
    },
    connect: () => { self.status('connecting'); setTimeout(() => self.status('online'), 30); },
    disconnect: () => self.status('idle'),
    send: <E extends AckEvent>(event: E, payload: Command<E>) => later(null, 40).then(() => self.handle(event, payload)),
    aim: () => undefined, // the gallery only plays the story
    move: (input) => { if (!self.auto) self.match?.engine.input('p0', input); },
  }))(this);
}
