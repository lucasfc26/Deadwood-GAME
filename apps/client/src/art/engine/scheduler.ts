/** Cooperative scheduling: bakes run in slices so the page never freezes for long. */
const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
const queue: (() => void)[] = [];
if (channel) channel.port1.onmessage = () => queue.shift()?.();

/** Resolves in a fresh task (setTimeout would add 4 ms once nested). */
export const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    if (!channel) { setTimeout(resolve, 0); return; }
    queue.push(resolve);
    channel.port2.postMessage(0);
  });

export class Slicer {
  private t0 = performance.now();
  /** Longest slice seen, for the dev page. */
  worst = 0;
  constructor(private readonly budgetMs = 14) {}
  /** Call after awaiting something that does not occupy the main thread. */
  rest(): void { this.t0 = performance.now(); }
  /** Yields only when the current slice has used its budget. */
  async tick(): Promise<void> {
    const spent = performance.now() - this.t0;
    if (spent < this.budgetMs) return;
    this.worst = Math.max(this.worst, spent);
    await nextTask();
    this.t0 = performance.now();
  }
}
