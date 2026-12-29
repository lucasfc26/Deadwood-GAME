import type { ChatChannel, GameStart, GunState, PhaseInfo, ServerEvent, ServerEvents, Snapshot } from '@deadwood/protocol';
import type { Facing, Msg, TownMap } from '@deadwood/shared';
import type { ArtBaker, AudioDirector, CreateGameView, GameView, GuideMark, MusicMood, TownArt } from '../contracts';
import { t } from '../i18n';
import { serverClock, type AckEvent, type Command, type RestApi, type SocketApi } from '../net';
import { reducedMotion, useMatch, useRoom, useSession, useSettings, useUi, type Targeting } from '../state';
import { saloonNearness } from './saloon';
import { Signal } from './signal';

export interface MinimapData {
  you: { x: number; y: number; facing: Facing };
  others: { id: string; x: number; y: number; silhouette: boolean }[];
}
export interface TownView {
  art: TownArt;
  map: TownMap;
}
interface Deps {
  socket: SocketApi;
  rest: RestApi;
  audio: AudioDirector;
  loadArt(): Promise<ArtBaker>;
  loadView(): Promise<CreateGameView>;
}

/** Six at the table: enough for two sides, few enough to follow. */
const PRACTICE_BOTS = 5;
const INDOOR_KINDS = new Set(['saloon', 'sheriff_office', 'bank', 'hotel', 'clinic', 'church', 'warehouse', 'blacksmith', 'residence']);

const sameGun = (a: GunState, b: GunState | null): boolean =>
  b !== null && a.ammo === b.ammo && a.nextShotAt === b.nextShotAt && a.reloadUntil === b.reloadUntil && a.shieldUntil === b.shieldUntil && a.downUntil === b.downUntil;

export function moodFor(phase: PhaseInfo['phase'], winners?: readonly string[]): MusicMood {
  switch (phase) {
    case 'LOBBY': return 'lobby';
    case 'PREPARATION': case 'DAY': return 'day';
    case 'NIGHT': return 'night';
    case 'DAWN': return 'dawn';
    case 'DISCUSSION': case 'VOTING': case 'RESOLUTION': return 'trial';
    case 'FINISHED': return winners?.includes('GANG') ? 'win_gang' : winners?.includes('TOWN') ? 'win_town' : winners ? 'win_neutral' : 'silence';
  }
}

/**
 * The only place that knows about the socket, the stores and the renderer at once. Server events go into the
 * stores; the 20 Hz snapshots skip them and go straight to the renderer.
 */
export class GameClient {
  /** End of the current busy action, in server time. Drives the progress ring without a React render. */
  readonly busyUntil = new Signal(0);
  readonly minimap = new Signal<MinimapData | null>(null);
  /** Ammunition and clocks of your gun, in shootouts. */
  readonly gun = new Signal<GunState | null>(null);
  /** Position of the prompt and of the errand arrow, on every frame. */
  readonly hoverAt = new Signal({ x: 0, y: 0 });
  readonly guide = new Signal<GuideMark | null>(null);
  /** Painted town, once baked. Kept after the match for the replay screen. */
  readonly town = new Signal<TownView | null>(null);

  private view: GameView | null = null;
  private viewReady = false;
  private viewToken = 0;
  private start: GameStart | null = null;
  private lastSnapshot: Snapshot | null = null;
  private saloon = 0;
  private offs: (() => void)[] = [];

  constructor(private readonly deps: Deps) {}

  bind(): () => void {
    const { socket, audio } = this.deps;
    const match = useMatch.getState;
    const on = <E extends ServerEvent>(e: E, cb: (p: ServerEvents[E]) => void) => this.offs.push(socket.on(e, cb));

    this.offs.push(socket.onStatus((s) => useSession.getState().setConnection(s)));
    on('room:state', (room) => {
      useRoom.getState().setRoom(room);
      if (!room || room.status === 'lobby') this.leaveMatch();
      if (room && !match().matchId) audio.setMood('lobby');
      if (!room) audio.setMood('menu');
    });
    on('room:closed', ({ reason }) => {
      useRoom.getState().setRoom(null);
      this.leaveMatch();
      useUi.getState().flash(reason, 'bad');
      useUi.getState().go('rooms');
      audio.setMood('menu');
    });
    on('game:start', (data) => {
      serverClock.observe(data.phase.serverNow);
      const fresh = match().matchId !== data.matchId;
      this.start = data;
      if (fresh) {
        this.town.set(null);
        this.minimap.set(null);
        useUi.setState({ panel: null, truth: false });
      }
      match().start(data);
      audio.setMood(moodFor(data.phase.phase));
      this.updateAmbience();
      // Back after a short drop: the town is still standing, only the people and the clock moved on.
      if (!fresh && this.view && this.viewReady) this.syncView(this.view);
      else void this.startView();
    });
    on('game:phase', (p) => {
      serverClock.observe(p.serverNow);
      const before = match().phase;
      match().setPhase(p);
      this.view?.setPhase(p);
      this.view?.setTargeting(null);
      this.updateAmbience();
      if (before?.phase === p.phase) return;
      if (p.phase !== 'FINISHED') audio.setMood(moodFor(p.phase));
      if (p.phase === 'DAY') audio.play('phase_day');
      if (p.phase === 'NIGHT') audio.play('phase_night');
      if (p.phase === 'VOTING') audio.play('gavel');
    });
    on('game:players', (p) => { match().setPlayers(p); this.view?.setPlayers(p); });
    on('game:self', (self) => {
      if (match().self?.alive && !self.alive && !match().shootout) audio.play('death');
      match().setSelf(self);
      this.view?.setSelf(self);
    });
    on('player:state', (s) => {
      serverClock.observe(s.t);
      this.lastSnapshot = s;
      if (this.viewReady) this.view?.applySnapshot(s);
      if (s.gun && !sameGun(s.gun, this.gun.value)) this.gun.set(s.gun);
      if (s.you.busyUntil !== this.busyUntil.value) this.busyUntil.set(s.you.busyUntil);
    });
    on('game:notification', (n) => {
      match().notify(n, Date.now());
      audio.play(n.private ? 'private_info' : 'notify');
    });
    on('game:cue', (c) => this.view?.cue(c));
    on('shootout:state', (s) => { match().setShootout(s); this.view?.setShootout(s); });
    on('shootout:fall', (f) => {
      match().addFall({ ...f, at: Date.now() });
      if (f.target === match().you) audio.play('death');
    });
    on('evidence:found', (e) => { match().addEvidence(e); audio.play('evidence'); });
    on('evidence:lost', ({ id }) => match().removeEvidence(id));
    on('trial:state', (trial) => {
      const before = match().trial;
      if (trial && before && trial.votesCast > before.votesCast) audio.play('vote');
      if (trial?.stage === 'verdict' && before?.stage !== 'verdict') audio.play('gavel');
      match().setTrial(trial);
      this.view?.setTrial(trial);
    });
    on('game:dawn', (d) => { match().setDawn(d); audio.play('paper'); });
    on('game:result', (r) => {
      match().setResult(r);
      audio.setMood(moodFor('FINISHED', r.winners.factions));
    });
    on('chat:message', (m) => {
      if (m.channel === 'lobby') { useRoom.getState().addChat(m); return; }
      match().addChat(m);
      if (m.fromId && (m.channel === 'near' || m.channel === 'trial')) this.view?.say(m.fromId, m.text);
    });
    on('server:error', ({ error }) => this.fail(error));

    this.offs.push(useSettings.subscribe(() => this.applyOptions()));
    this.applyOptions();
    return () => { this.offs.forEach((off) => off()); this.offs = []; };
  }

  /** Sends a command; failures become a toast. Returns whether it was accepted. */
  async command<E extends AckEvent>(event: E, payload: Command<E>, opts: { quiet?: boolean } = {}): Promise<boolean> {
    const ack = await this.deps.socket.send(event, payload);
    if (ack.ok) return true;
    if (!opts.quiet) this.fail(ack.error);
    return false;
  }

  /** Joining may need a password that only the player knows, so that case is told apart. */
  async join(code: string, password?: string): Promise<'ok' | 'password' | 'failed'> {
    const ack = await this.deps.socket.send('room:join', { code, ...(password ? { password } : {}) });
    if (ack.ok) return 'ok';
    if (ack.error.key === 'room.password_required') return 'password';
    this.fail(ack.error);
    return 'failed';
  }

  fail(error: Msg): void {
    useUi.getState().flash(error, 'bad');
    this.deps.audio.play('ui_error');
  }

  chat(channel: ChatChannel, text: string): Promise<boolean> {
    return this.command('chat:send', { channel, text });
  }

  setTargeting(target: Targeting | null): void {
    useMatch.getState().setTargeting(target);
    this.view?.setTargeting(target);
  }
  setInputEnabled(enabled: boolean): void {
    this.view?.setInputEnabled(enabled);
  }

  async leaveRoom(): Promise<void> {
    if (!(await this.command('room:leave', {}))) return;
    useRoom.getState().setRoom(null);
    this.leaveMatch();
    useUi.getState().go('menu');
    this.deps.audio.setMood('menu');
  }

  /** A private match against bots, started at once: the shortest way to learn the game. */
  async practice(): Promise<void> {
    if (!(await this.command('room:create', { name: t('practice.room'), isPublic: false, mode: 'story' }))) return;
    if (!(await this.command('room:add_bots', { count: PRACTICE_BOTS }))) return;
    await this.command('room:start', {});
  }

  /** Mounts the renderer in `parent`; the returned function removes it. */
  attachView(parent: HTMLElement): () => void {
    const token = ++this.viewToken;
    void (async () => {
      const [create, art] = await Promise.all([this.deps.loadView(), this.deps.loadArt()]);
      if (token !== this.viewToken) return;
      this.view = create(parent, {
        art, audio: this.deps.audio, t: (key) => t(key),
        hooks: {
          sendMove: (input) => this.deps.socket.move(input),
          sendAim: (input) => this.deps.socket.aim(input),
          reload: () => { void this.command('gun:reload', {}, { quiet: true }); },
          interact: (cmd) => { void this.command('player:interact', cmd); },
          useAbility: (cmd) => { this.setTargeting(null); void this.command('ability:use', cmd); },
          onHover: (h) => useMatch.getState().setHover(h),
          onHoverMove: (x, y) => this.hoverAt.set({ x, y }),
          onGuide: (mark) => this.guide.set(mark),
          onPlaceChanged: (p) => { useMatch.getState().setPlace(p); this.updateAmbience(); },
          onMinimap: (d) => {
            this.minimap.set(d);
            if (this.nearSaloon(d.you) !== this.saloon) this.updateAmbience();
          },
          onLoadProgress: (f) => useMatch.getState().setLoading(f),
          onReady: (townArt, map) => this.town.set({ art: townArt, map }),
        },
      });
      this.applyOptions();
      await this.startView();
    })().catch((e: unknown) => {
      console.error('[game] renderer failed to start', e);
      this.fail({ key: 'error.renderer' });
    });
    return () => {
      this.viewToken++;
      this.view?.destroy();
      this.view = null;
      this.viewReady = false;
    };
  }

  private async startView(): Promise<void> {
    const { view, start } = this;
    if (!view || !start) return;
    this.viewReady = false;
    useMatch.getState().setLoading(0);
    // Things may have moved on between game:start and the renderer being ready.
    const s = useMatch.getState();
    await view.start({
      ...start, players: s.players, phase: s.phase ?? start.phase, self: s.self ?? start.self, evidence: s.evidence, chat: s.chat, trial: s.trial, ...(s.shootout ? { shootout: s.shootout } : {}),
    });
    if (this.view !== view || this.start !== start) return;
    this.viewReady = true;
    this.syncView(view);
    useMatch.getState().setLoading(null);
  }

  private syncView(view: GameView): void {
    const now = useMatch.getState();
    if (now.phase) view.setPhase(now.phase);
    if (now.self) view.setSelf(now.self);
    view.setPlayers(now.players);
    view.setTrial(now.trial);
    if (now.shootout) view.setShootout(now.shootout.state);
    if (this.lastSnapshot) view.applySnapshot(this.lastSnapshot);
  }

  private leaveMatch(): void {
    if (!useMatch.getState().matchId) return;
    this.start = null;
    this.lastSnapshot = null;
    this.busyUntil.set(0);
    this.gun.set(null);
    useMatch.getState().reset();
    useUi.setState({ panel: null, truth: false });
  }

  private applyOptions(): void {
    const s = useSettings.getState();
    this.deps.audio.setVolumes(s.volumes);
    this.view?.setOptions({ zoom: s.zoom, reducedMotion: reducedMotion(s), shadows: s.shadows, quality: s.quality });
  }

  private updateAmbience(): void {
    const { phase, place } = useMatch.getState();
    if (!phase) return;
    const you = this.minimap.value?.you;
    this.saloon = you ? this.nearSaloon(you) : place?.kind === 'saloon' ? 1 : 0;
    this.deps.audio.setAmbience({
      night: phase.phase === 'NIGHT',
      indoors: place !== null && INDOOR_KINDS.has(place.kind),
      weather: phase.weather,
      storm: phase.events.some((e) => e.id === 'sandstorm'),
      nearSaloon: this.saloon,
    });
  }
  private nearSaloon(you: { x: number; y: number }): number {
    return saloonNearness(this.town.value?.map ?? null, you, useMatch.getState().place?.kind ?? null);
  }
}
