import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { serverClock } from '../../net';
import { reducedMotion, useSettings } from '../../state';
import { Signal } from '../signal';

/** Server time, refreshed every `ms`. Timers stay right even when the local clock is wrong. */
export function useServerNow(ms = 250): number {
  const [now, set] = useState(() => serverClock.now());
  useEffect(() => {
    const id = setInterval(() => set(serverClock.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export const useReducedMotion = (): boolean => useSettings((s) => reducedMotion(s));

/** Number of modal layers open; the game stops taking input while it is above zero. */
export const overlayDepth = new Signal(0);
export const useSignal = <T,>(s: Signal<T>): T => useSyncExternalStore(s.subscribe, () => s.value);

const escapes: (() => void)[] = [];
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    const top = escapes.at(-1);
    if (e.key !== 'Escape' || !top) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // Leaving a text field comes first (chat, search); inside a dialog Esc closes the dialog.
    const el = e.target;
    if (el instanceof HTMLElement && el.matches('input:not([type=range]):not([type=checkbox]), textarea') && !el.closest('.modal')) { el.blur(); return; }
    top();
  }, true);
}
/** Only the topmost layer reacts to Esc. */
export function useEscape(cb: () => void, active = true): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    if (!active) return;
    const fn = () => ref.current();
    escapes.push(fn);
    return () => { escapes.splice(escapes.indexOf(fn), 1); };
  }, [active]);
}
export function useOverlay(active = true): void {
  useEffect(() => {
    if (!active) return;
    overlayDepth.set(overlayDepth.value + 1);
    return () => overlayDepth.set(overlayDepth.value - 1);
  }, [active]);
}

/** Runs an async action while exposing its pending state; ignores re-entry. */
export function useBusy(): [boolean, (fn: () => Promise<unknown>) => Promise<void>] {
  const [busy, set] = useState(false);
  const lock = useRef(false);
  return [busy, async (fn) => {
    if (lock.current) return;
    lock.current = true;
    set(true);
    try { await fn(); } finally { lock.current = false; set(false); }
  }];
}

/** Animates 0 -> value once, for reward counters. */
export function useCountUp(value: number, ms = 1200): number {
  const still = useReducedMotion();
  const [n, set] = useState(still ? value : 0);
  useEffect(() => {
    if (still) { set(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      set(Math.round(value * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, still]);
  return n;
}
