import type { AuthResponse } from '@deadwood/protocol';
import { NetError, toMsg } from '../net';
import { useMatch, useRoom, useSession, useUi } from '../state';
import type { Services } from './services';

const INVITE = /^[A-Z0-9]{5}$/;

/** Reads and removes one-time parameters from the URL so they never stay in history, bookmarks or screenshots. */
export function takeUrlParams(url: URL): { launchToken: string | null; invite: string | null; clean: string } {
  const launchToken = url.searchParams.get('launchToken');
  const code = (url.searchParams.get('sala') ?? '').toUpperCase();
  url.searchParams.delete('launchToken');
  url.searchParams.delete('sala');
  return { launchToken, invite: INVITE.test(code) ? code : null, clean: url.pathname + url.search + url.hash };
}
export const inviteLink = (code: string, origin = window.location.origin + window.location.pathname) => `${origin}?sala=${code}`;

const PARKED = 'deadwood.invite';
/** The trip to the store and back keeps the tab but not the page, so the invitation waits here. */
export function parkInvite(code: string): void {
  try { sessionStorage.setItem(PARKED, code); } catch { /* storage blocked: the code can still be typed */ }
}
export function parkedInvite(): string | null {
  try {
    const code = sessionStorage.getItem(PARKED) ?? '';
    sessionStorage.removeItem(PARKED);
    return INVITE.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function accept(s: Pick<Services, 'socket'>, res: AuthResponse): void {
  useSession.getState().signIn(res);
  s.socket.disconnect(); // a guest who logs in must not keep the guest's socket
  s.socket.connect();
}

/** Platform launch token first, then the cookie session. */
export async function boot(s: Pick<Services, 'rest' | 'socket'>): Promise<void> {
  const { launchToken, invite, clean } = takeUrlParams(new URL(window.location.href));
  window.history.replaceState(null, '', clean);
  // Only a launch is a way back from the store.
  const wanted = invite ?? (launchToken ? parkedInvite() : null);
  if (wanted) useRoom.getState().setInvite(wanted);
  await resume(s, launchToken);
}
export async function resume(s: Pick<Services, 'rest' | 'socket'>, launchToken: string | null = null): Promise<void> {
  useSession.getState().setBootError(false);
  if (await enter(s, launchToken)) return;
  useSession.getState().signOut();
  useSession.getState().setBootError(true);
  void waitForServer(s, launchToken);
}

/** True when the server answered, whether or not someone is signed in. */
async function enter(s: Pick<Services, 'rest' | 'socket'>, launchToken: string | null): Promise<boolean> {
  if (launchToken) {
    try {
      accept(s, await s.rest.platform({ launchToken }));
      return true;
    } catch (e) {
      if (!refused(e)) return false; // nobody read the token: it is still good for the next try
      useUi.getState().flash(toMsg(e), 'bad'); // fall through: a normal session may still exist
    }
  }
  try {
    accept(s, await s.rest.session());
    return true;
  } catch (e) {
    if (!refused(e)) return false;
    useSession.getState().signOut();
    return true;
  }
}
/** The server read the request and said no; being told to slow down (429) is not an answer. */
const refused = (e: unknown) => e instanceof NetError && e.status >= 400 && e.status < 500 && e.status !== 429;

let waiting = false;
/** While the "server unreachable" screen is up, keeps knocking and lets the player in as soon as someone answers. */
export async function waitForServer(s: Pick<Services, 'rest' | 'socket'>, launchToken: string | null = null, everyMs = 2000): Promise<void> {
  if (waiting) return;
  waiting = true;
  const down = () => useSession.getState().bootError;
  try {
    while (down()) {
      await new Promise((r) => setTimeout(r, everyMs));
      // The player's own "try again" may have got there first.
      if (down() && await enter(s, launchToken)) useSession.getState().setBootError(false);
    }
  } finally {
    waiting = false;
  }
}
/** "Continue here": takes the seat back from another window or, when the session is gone, says so and asks who is there. */
export async function continueHere(s: Pick<Services, 'rest' | 'socket'>): Promise<void> {
  try {
    accept(s, await s.rest.session());
  } catch (e) {
    if (refused(e)) await signOut(s);
    useUi.getState().flash(toMsg(e), 'bad');
  }
}
export async function signOut(s: Pick<Services, 'rest' | 'socket'>): Promise<void> {
  s.socket.disconnect();
  await s.rest.logout().catch(() => undefined);
  useSession.getState().signOut();
  useRoom.getState().setRoom(null);
  useMatch.getState().reset(); // or the next person to sign in here would land in a dead match
  useUi.getState().go('menu');
}
