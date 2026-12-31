import { VAULT, vaultAt, type Vault, type VaultSpot } from '@deadwood/shared';

/** The jump through a window as the local player sees it: it begins when the news arrives, and always plays in full. */
export class Passage {
  private vault: Vault | null = null;
  private known = -1;

  /** What the last snapshot says. */
  tell(v: Vault | undefined, now: number): void {
    if (!v || v.startedAt === this.known) return;
    this.known = v.startedAt;
    this.vault = { ...v, startedAt: now };
  }
  stop(): void { this.vault = null; }
  at(now: number): (VaultSpot & { vault: Vault }) | null {
    const v = this.vault;
    if (!v) return null;
    if (now - v.startedAt >= VAULT.MS) { this.vault = null; return null; }
    return { ...vaultAt(v, now), vault: v };
  }
}
