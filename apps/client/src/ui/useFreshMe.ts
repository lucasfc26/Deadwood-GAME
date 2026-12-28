import { useEffect } from 'react';
import { useSession } from '../state';
import { useServices } from './services';

/** Items are also sold and traded in the MaselCorp store: ask again what is ours when a screen about them opens. */
export function useFreshMe(): void {
  const { rest } = useServices();
  const setMe = useSession((s) => s.setMe);
  useEffect(() => {
    let open = true;
    // Without an answer the screen keeps what it has; the server checks ownership anyway.
    rest.profile().then(({ me }) => { if (open) setMe(me); }, () => {});
    return () => { open = false; };
  }, [rest, setMe]);
}
