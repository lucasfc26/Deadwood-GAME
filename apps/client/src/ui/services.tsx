import { createContext, useContext, type ReactNode } from 'react';
import type { ArtBaker, AudioDirector, SfxId } from '../contracts';
import type { RestApi, SocketApi } from '../net';
import type { GameClient } from './gameClient';

export interface Services {
  rest: RestApi;
  socket: SocketApi;
  audio: AudioDirector;
  game: GameClient;
  loadArt(): Promise<ArtBaker>;
}
const Context = createContext<Services | null>(null);

/** Buttons are everywhere and must not depend on context plumbing just to click. */
let director: AudioDirector | null = null;
export const sfx = (id: SfxId, gain?: number): void => director?.play(id, gain === undefined ? undefined : { gain });

export function ServicesProvider({ value, children }: { value: Services; children: ReactNode }) {
  director = value.audio;
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useServices(): Services {
  const v = useContext(Context);
  if (!v) throw new Error('ServicesProvider is missing');
  return v;
}
