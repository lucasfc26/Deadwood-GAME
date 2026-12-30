/**
 * Dev-only gallery: dev.html?screen=<name>. Reached from dev.html alone, so nothing here is in the production bundle.
 * Options: role=<id> players=<n> live=1 (clock runs) auto=1 (a bot plays for you) motion=reduced|full colors=safe contrast=1 text=1.2 seed= town=
 */
import { ROLE_IDS, type RoleId } from '@deadwood/shared';
import { createRoot } from 'react-dom/client';
import { createAudioDirector } from '../../audio';
import type { ArtBaker } from '../../contracts';
import { useMatch, useNotebook, useRoom, useSession, useSettings, useUi, type MatchPanel, type Screen } from '../../state';
import { App } from '../App';
import { boot } from '../account';
import { GameClient } from '../gameClient';
import { ServicesProvider } from '../services';
import { DevBackend, type Fault } from './backend';
import { playJob } from './play';
import type { LocalMatch } from './localMatch';

const q = new URL(location.href).searchParams;
const screen = q.get('screen') ?? 'menu';
const role = ROLE_IDS.find((r) => r === q.get('role')) as RoleId | undefined;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 90_000) => { for (let t = 0; t < ms && !ok(); t += 50) await wait(50); };

const back = new DevBackend();
const audio = createAudioDirector();
let art: Promise<ArtBaker> | null = null;
const loadArt = () => (art ??= import('../../art').then((m) => m.createArtBaker()));
const game = new GameClient({ socket: back.socket, rest: back.rest, audio, loadArt, loadView: () => import('../../game').then((m) => m.createGameView) });
game.bind();
Object.assign(window, { playJob, back, game, useMatch, useUi, useRoom, useSettings });

useSettings.setState({ volumes: { master: 0, music: 0, sfx: 0, ambience: 0 }, motion: q.get('motion') === 'reduced' ? 'reduced' : 'full', safeColors: q.get('colors') === 'safe', highContrast: q.has('contrast'), textScale: Number(q.get('text') ?? 1), chatOpen: q.get('chat') !== '0', roleOpen: true, minimapOpen: true });

const FAULTS: Record<string, Fault> = { auth: 'anonymous', 'auth-error': 'anonymous', offline: 'offline', 'rooms-empty': 'empty', 'rooms-loading': 'slow', 'rooms-error': 'error', 'profile-new': 'empty', 'stats-empty': 'empty' };
const SCREENS: Record<string, Screen> = {
  rooms: 'rooms', 'rooms-empty': 'rooms', 'rooms-loading': 'rooms', 'rooms-error': 'rooms', create: 'create', customize: 'customize', profile: 'profile', 'profile-new': 'profile', stats: 'stats', 'stats-empty': 'stats', shop: 'shop', settings: 'settings', howto: 'howto',
};
const trial = (stage: string) => (m: LocalMatch) => m.mine.trial?.stage === stage && m.mine.self.alive;
interface Scene { role: RoleId; when: (m: LocalMatch) => boolean; settleMs?: number; panel?: MatchPanel }
const phase = (p: string, round = 1) => (m: LocalMatch) => m.mine.phase === p && m.engine.phase().round >= round && m.now - m.engine.phase().startedAt > 9000 && m.mine.self.alive;
const SCENES: Record<string, Scene> = {
  reveal: { role: 'doctor', when: () => true }, day: { role: 'sheriff', when: phase('DAY') }, night: { role: 'bandit', when: phase('NIGHT') },
  notebook: { role: 'detective', when: (m) => phase('DAY', 2)(m) && m.mine.evidence.size > 3, panel: 'notebook' }, map: { role: 'detective', when: phase('DAY'), panel: 'map' }, inventory: { role: 'thief', when: phase('DAY', 2), panel: 'inventory' },
  info: { role: 'bandit', when: phase('DAY', 2), panel: 'info' }, abilities: { role: 'doctor', when: phase('NIGHT'), panel: 'abilities' }, pause: { role: 'doctor', when: phase('DAY'), panel: 'settings' },
  trial: { role: 'priest', when: (m) => trial('discussion')(m) && (m.mine.trial?.accusations.length ?? 0) > 0 }, defense: { role: 'priest', when: trial('defense') }, voting: { role: 'sheriff', when: (m) => trial('voting')(m) && (m.mine.trial?.votesCast ?? 0) > 1 },
  lastwords: { role: 'sheriff', when: trial('last_words') }, verdict: { role: 'sheriff', when: (m) => trial('verdict')(m) && m.mine.trial?.verdict?.condemned != null }, 'verdict-free': { role: 'sheriff', when: (m) => trial('verdict')(m) && m.mine.trial?.verdict?.condemned === null },
  meeting: { role: 'bartender', when: (m) => trial('gathering')(m) && m.mine.players.some((p) => !p.alive) }, news: { role: 'bartender', when: (m) => trial('discussion')(m) && m.mine.players.some((p) => !p.alive) },
  crisis: { role: 'bartender', when: (m) => { const c = m.engine.phase().crisis; return c != null && (!q.get('kind') || c.kind === q.get('kind')) && m.mine.self.alive && m.now - c.startedAt > 4000; } },
  sabotage: { role: 'bandit', when: phase('DAY') }, task: { role: 'bartender', when: (m) => m.mine.self.task !== null && (!q.get('kind') || m.mine.self.task?.kind === q.get('kind')) }, diary: { role: 'detective', when: phase('DAY'), panel: 'notebook' }, ghost: { role: 'undertaker', when: (m) => !m.mine.self.alive && (m.mine.phase === 'DAY' || m.mine.phase === 'NIGHT') },
  result: { role: 'sheriff', when: (m) => m.engine.finished }, truth: { role: 'sheriff', when: (m) => m.engine.finished },
};

async function stage(): Promise<void> {
  // List failures only start once the account is in, as they would in real life
  const late = FAULTS[screen] === 'error' || FAULTS[screen] === 'slow';
  back.fault = late ? null : FAULTS[screen] ?? null;
  await boot({ rest: back.rest, socket: back.socket });
  await until(() => useSession.getState().status !== 'unknown', 1000);
  if (screen === 'loading') { useSession.setState({ status: 'unknown' }); return; }
  if (screen === 'auth-error') { back.fault = 'password'; return; }
  await until(() => useSession.getState().connection === 'online', 1500);
  if (screen === 'reconnecting') { back.setRoom(back.makeRoom(5)); await wait(200); back.status('reconnecting'); return; }
  if (screen === 'rejected') { back.status('rejected'); return; }
  if (late) back.fault = FAULTS[screen] ?? null;
  const target = SCREENS[screen];
  if (target) { useUi.getState().go(target); return; }
  if (screen.startsWith('lobby')) {
    back.setRoom(back.makeRoom(screen === 'lobby-guest' ? 3 : 6, 'story', screen !== 'lobby-guest'));
    back.say('lobby', 1, 'Boa noite, forasteiros.'); back.say('lobby', 3, 'Hoje eu juro que sou da cidade.'); back.say('lobby', 0, 'Você jurou isso ontem também.');
    return;
  }
  const scene = SCENES[screen];
  if (!scene) return;
  const players = Number(q.get('players') ?? 9);
  back.auto = q.has('auto');
  const mode = (q.get('mode') ?? 'story') as Parameters<DevBackend['makeRoom']>[1], room = back.makeRoom(players, mode), view = q.get('view') as 'iso' | 'third' | 'first' | null;
  if (view) room.settings.camera = { ...room.settings.camera, view };
  back.setRoom({ ...room, status: 'playing' });
  let m = back.newMatch({ players, role: role ?? scene.role, seed: q.get('seed') ?? 'dev', town: q.get('town') ?? 'dev-town-3' });
  for (let i = 0; i < 12 && !m.skip(scene.when); i++) m = back.newMatch({ players, role: role ?? scene.role, seed: `${q.get('seed') ?? 'dev'}-${i}`, town: q.get('town') ?? 'dev-town-3' });
  m.go(back.emit, { frozen: !q.has('live') && screen !== 'verdict' && screen !== 'verdict-free', auto: back.auto });
  if (screen === 'truth') useUi.getState().setTruth(true);
  if (screen === 'result' || screen === 'truth') return;
  await until(() => useMatch.getState().loading === null && game.town.value !== null);
  if (screen !== 'reveal') useMatch.getState().setRevealSeen();
  if (screen === 'notebook' || screen === 'info') { const id = useMatch.getState().matchId ?? ''; const n = useNotebook.getState(); n.mark(id, 'p1', 'trusted'); n.mark(id, 'p3', 'suspect'); n.mark(id, 'p5', 'suspect'); n.mark(id, 'p2', 'unsure'); n.setPlayerNote(id, 'p3', 'Sumiu do saloon antes do tiro.'); }
  if (screen === 'day' || screen === 'night' || screen === 'ghost') { back.say(screen === 'ghost' ? 'dead' : 'near', 1, 'Alguém viu a Dalva hoje cedo?'); back.say(screen === 'ghost' ? 'dead' : 'near', 4, 'Eu estava na ferraria, pode perguntar.'); back.say(screen === 'ghost' ? 'dead' : 'near', 0, 'Quem acendeu a luz do banco?', true); }
  if (scene.panel) useUi.getState().openPanel(scene.panel);
}

createRoot(document.getElementById('root') as HTMLElement).render(<ServicesProvider value={{ rest: back.rest, socket: back.socket, audio, game, loadArt }}><App /></ServicesProvider>);
void stage().then(() => { document.documentElement.dataset.ready = '1'; }, (e: unknown) => { console.error('[dev]', e); document.documentElement.dataset.ready = 'error'; });
