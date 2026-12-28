/**
 * Estimates the server's epoch clock from timestamps carried by its messages. A message can only arrive late, never
 * early, so the largest (server - local) difference seen recently is the one closest to the truth.
 */
export class ServerClock {
  private offset: number | null = null;

  constructor(private readonly local: () => number = Date.now) {}

  observe(serverTime: number): void {
    const candidate = serverTime - this.local();
    // Slow decay towards smaller offsets follows clock drift without jittering with every delayed packet.
    if (this.offset === null || candidate > this.offset || this.offset - candidate > 5000) this.offset = candidate;
    else this.offset += (candidate - this.offset) * 0.002;
  }

  now(): number {
    return this.local() + (this.offset ?? 0);
  }

  get synced(): boolean {
    return this.offset !== null;
  }
}

/** Shared by the HUD timers; fed by GameClient. */
export const serverClock = new ServerClock();
