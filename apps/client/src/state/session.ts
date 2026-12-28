import type { AuthResponse, Me } from '@deadwood/protocol';
import { create } from 'zustand';
import type { ConnectionStatus } from '../net';

export interface SessionStore {
  /** unknown: still asking the server whether a cookie session exists. */
  status: 'unknown' | 'anonymous' | 'authenticated';
  me: Me | null;
  socketToken: string | null;
  connection: ConnectionStatus;
  /** Server unreachable at boot; the menu offers a retry. */
  bootError: boolean;
  signIn(res: AuthResponse): void;
  signOut(): void;
  setMe(me: Me): void;
  setConnection(connection: ConnectionStatus): void;
  setBootError(bootError: boolean): void;
}

export const useSession = create<SessionStore>()((set) => ({
  status: 'unknown',
  me: null,
  socketToken: null,
  connection: 'idle',
  bootError: false,
  signIn: (res) => set({ status: 'authenticated', me: res.user, socketToken: res.socketToken, bootError: false }),
  signOut: () => set({ status: 'anonymous', me: null, socketToken: null }),
  setMe: (me) => set({ me }),
  setConnection: (connection) => set({ connection }),
  setBootError: (bootError) => set({ bootError }),
}));
