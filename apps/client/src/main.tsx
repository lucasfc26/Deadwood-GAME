import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createAudioDirector } from './audio';
import type { ArtBaker, CreateGameView } from './contracts';
import { createRestClient, createSocketClient, NetError } from './net';
import { useSession } from './state';
import { boot } from './ui/account';
import { App } from './ui/App';
import { GameClient } from './ui/gameClient';
import { ServicesProvider, type Services } from './ui/services';

// "/", or the folder this page is served from: see vite.config.ts.
const home = import.meta.env.BASE_URL;
const rest = createRestClient(`${home}api`);
const socket = createSocketClient({
  path: `${home}socket.io`,
  async getToken(refresh) {
    const { socketToken, signIn } = useSession.getState();
    if (!refresh && socketToken) return socketToken;
    try {
      const res = await rest.session();
      signIn(res);
      return res.socketToken;
    } catch (e) {
      // Offline is not the same as signed out: reuse the old token and let the socket keep retrying.
      return e instanceof NetError && e.status === 401 ? null : (socketToken ?? '');
    }
  },
});
const audio = createAudioDirector();

// Three.js and Phaser are heavy; the menu text must not wait for them.
let art: Promise<ArtBaker> | null = null;
const loadArt = () => (art ??= import('./art').then((m) => m.createArtBaker()));
const loadView = (): Promise<CreateGameView> => import('./game').then((m) => m.createGameView);

const game = new GameClient({ socket, rest, audio, loadArt, loadView });
game.bind();
const services: Services = { rest, socket, audio, game, loadArt };

const unlock = () => audio.unlock();
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing');
createRoot(root).render(<StrictMode><ServicesProvider value={services}><App /></ServicesProvider></StrictMode>);
void boot(services);
