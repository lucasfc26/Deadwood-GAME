import { lazy, Suspense, useEffect } from 'react';
import { t } from '../i18n';
import { reducedMotion, useMatch, useRoom, useSession, useSettings, useUi, type Screen } from '../state';
import { Button, Flashes, Icon, Loading } from './kit';
import { Backdrop } from './screens/Backdrop';
import { CreateRoomScreen } from './screens/CreateRoom';
import { CustomizeScreen } from './screens/Customize';
import { HowToScreen } from './screens/HowTo';
import { LobbyScreen } from './screens/Lobby';
import { MenuScreen } from './screens/Menu';
import { ProfileScreen, StatsScreen } from './screens/Profile';
import { RoomsScreen } from './screens/Rooms';
import { SettingsScreen } from './screens/Settings';
import { ShopScreen } from './screens/Shop';
import { continueHere, signOut } from './account';
import { useServices } from './services';
import './styles/base.css';
import './styles/kit.css';
import './styles/screens.css';

// Everything in-match is one chunk, fetched while people are still in the lobby.
const loadMatch = () => import('./hud/MatchScreen');
const MatchScreen = lazy(loadMatch);
const ResultScreen = lazy(() => import('./screens/Result'));

const SCREENS: Record<Screen, () => React.JSX.Element> = {
  menu: MenuScreen, rooms: RoomsScreen, create: CreateRoomScreen, customize: CustomizeScreen, profile: ProfileScreen,
  stats: StatsScreen, shop: ShopScreen, settings: SettingsScreen, howto: HowToScreen,
};

function useDocumentSettings() {
  const settings = useSettings();
  useEffect(() => {
    const el = document.documentElement;
    el.style.setProperty('--text-scale', String(settings.textScale));
    el.dataset.motion = reducedMotion(settings) ? 'reduced' : 'full';
    el.dataset.contrast = settings.highContrast ? 'high' : 'normal';
    el.dataset.colors = settings.safeColors ? 'safe' : 'normal';
  }, [settings]);
}

/** Makes the browser's back button walk through the menus instead of leaving the game. */
function useHistory() {
  const screen = useUi((s) => s.screen);
  useEffect(() => {
    if ((window.history.state as { screen?: string } | null)?.screen !== screen) window.history.pushState({ screen }, '');
  }, [screen]);
  useEffect(() => {
    const back = (e: PopStateEvent) => {
      const to = (e.state as { screen?: Screen } | null)?.screen ?? 'menu';
      if (to in SCREENS) useUi.getState().go(to);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
}

function ConnectionBanner() {
  const connection = useSession((s) => s.connection);
  const services = useServices();
  if (connection === 'rejected') {
    return (
      <div className="conn-block" role="alertdialog" aria-label={t('net.rejected.title')}>
        <div className="paper conn-card">
          <Icon name="signal_off" size="3rem" />
          <h2>{t('net.rejected.title')}</h2>
          <p>{t('net.rejected.text')}</p>
          <div className="row center">
            <Button variant="ink" onClick={() => void signOut(services)}>{t('net.rejected.out')}</Button>
            <Button variant="primary" autoFocus onClick={() => void continueHere(services)}>{t('net.rejected.here')}</Button>
          </div>
        </div>
      </div>
    );
  }
  if (connection !== 'reconnecting') return null;
  return <div className="conn-bar" role="status"><span className="spin" aria-hidden />{t('net.reconnecting')}</div>;
}

export function App() {
  useDocumentSettings();
  useHistory();
  const status = useSession((s) => s.status);
  const screen = useUi((s) => s.screen);
  const inMatch = useMatch((s) => s.matchId !== null);
  const finished = useMatch((s) => s.result !== null);
  const inRoom = useRoom((s) => s.room !== null);
  useEffect(() => { if (inRoom) void loadMatch(); }, [inRoom]);

  let view: React.JSX.Element;
  if (status === 'unknown') view = <><Backdrop /><main className="page center-page"><Loading label={t('boot.loading')} /></main></>;
  else if (status === 'anonymous') view = screen === 'howto' ? <HowToScreen /> : screen === 'settings' ? <SettingsScreen /> : <MenuScreen />;
  else if (finished) view = <ResultScreen />;
  else if (inMatch) view = <MatchScreen />;
  else if (inRoom) view = screen === 'customize' ? <CustomizeScreen /> : <LobbyScreen />;
  else { const Current = SCREENS[screen]; view = <Current />; }

  return (
    <>
      <Suspense fallback={<><Backdrop /><main className="page center-page"><Loading /></main></>}>{view}</Suspense>
      <ConnectionBanner />
      <Flashes />
    </>
  );
}
