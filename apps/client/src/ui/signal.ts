/** Minimal observable for data that must bypass React (snapshots, minimap dots). */
export class Signal<T> {
  private readonly listeners = new Set<(v: T) => void>();
  constructor(public value: T) {}
  set(v: T): void {
    this.value = v;
    this.listeners.forEach((l) => l(v));
  }
  subscribe = (cb: (v: T) => void): (() => void) => {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  };
}
