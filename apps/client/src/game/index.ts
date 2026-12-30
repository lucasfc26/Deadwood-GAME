import type { GameStart, PhaseInfo, PublicPlayer, SelfState, ShootoutState, Snapshot, TrialState, WorldCue } from '@deadwood/protocol';
import type { CreateGameView, GameView } from '../contracts';

type Options = Parameters<GameView['setOptions']>[0];
type Aim = Parameters<GameView['setTargeting']>[0];

/** The room decides how the town is seen, so the renderer can only be chosen when a match starts. Each comes in its own download. */
class ChosenView implements GameView {
  private view: GameView | null = null;
  private flat: boolean | null = null;
  private options: Options | null = null;
  private targeting: Aim = null;
  private input = true;
  private run = 0;
  private dead = false;
  constructor(private readonly make: (flat: boolean) => Promise<GameView>) {}

  async start(data: GameStart): Promise<void> {
    const run = ++this.run, flat = data.settings.camera.view === 'iso';
    if (!this.view || this.flat !== flat) {
      this.view?.destroy(); this.view = null;
      const view = await this.make(flat);
      if (run !== this.run || this.dead) { view.destroy(); return; }
      this.view = view; this.flat = flat;
      if (this.options) view.setOptions(this.options);
      view.setInputEnabled(this.input); view.setTargeting(this.targeting);
    }
    await this.view.start(data);
  }
  applySnapshot(s: Snapshot): void { this.view?.applySnapshot(s); }
  setPhase(p: PhaseInfo): void { this.view?.setPhase(p); }
  setPlayers(p: PublicPlayer[]): void { this.view?.setPlayers(p); }
  setSelf(s: SelfState): void { this.view?.setSelf(s); }
  setTrial(t: TrialState | null): void { this.view?.setTrial(t); }
  setShootout(s: ShootoutState): void { this.view?.setShootout(s); }
  cue(c: WorldCue): void { this.view?.cue(c); }
  setTargeting(t: Aim): void { this.targeting = t; this.view?.setTargeting(t); }
  say(id: string, text: string): void { this.view?.say(id, text); }
  setInputEnabled(on: boolean): void { this.input = on; this.view?.setInputEnabled(on); }
  setOptions(o: Options): void { this.options = o; this.view?.setOptions(o); }
  /** Development only. */
  debug(): Record<string, number> { return (this.view as { debug?: () => Record<string, number> } | null)?.debug?.() ?? {}; }
  get inner(): GameView | null { return this.view; }
  destroy(): void { this.dead = true; this.run++; this.view?.destroy(); this.view = null; }
}

export const createGameView: CreateGameView = (parent, deps) => new ChosenView(async (flat) => {
  if (flat) { const { DeadwoodView } = await import('./view'); return new DeadwoodView(parent, deps); }
  const { LiveView } = await import('./live/view');
  return new LiveView(parent, deps);
});
