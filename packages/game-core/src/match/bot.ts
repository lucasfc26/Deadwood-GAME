import { BOT_LINES } from '@deadwood/game-data';
import type { GameStart, Snapshot } from '@deadwood/protocol';
import type { Interactable, PlayerId, Rng } from '@deadwood/shared';
import type { MatchEngine, Outbound } from '../contracts.js';
import { Agent } from './agent.js';

/** How often a bot should think. */
export const BOT_THINK_MS = 250;
/** Minutes of silence are fine; two lines in a row are not. */
const QUIET_MS = 25_000;
/** Time between the first words of a defence and giving up the floor. */
const DEFENSE_MS = 5000;

/** A player run by the server so that a room can start with few people. It does its errands and says a few words. */
export class Bot extends Agent {
  private spokeAt = -Infinity;
  private defendedAt: number | null = null;
  private round = 1;
  /** Already said by somebody within earshot: nobody repeats it. */
  private readonly heard = new Set<string>();

  /** `spared` is left alone for the first round: somebody learning the game alone should live to see a trial. */
  constructor(id: PlayerId, start: GameStart, engine: MatchEngine, rng: Rng, private readonly spared: PlayerId | null = null) {
    super(id, start, engine, engine.world, rng);
  }

  override receive(o: Outbound): void {
    super.receive(o);
    if (o.event === 'chat:message') this.heard.add(o.payload.text);
    else if (o.event === 'game:phase') this.round = o.payload.round;
  }
  protected override mayTarget(id: PlayerId): boolean {
    return this.round > 1 || id !== this.spared;
  }

  override think(snap: Snapshot): void {
    super.think(snap);
    if (!this.self.alive || (this.phase !== 'DAY' && this.phase !== 'NIGHT') || snap.t - this.spokeAt < QUIET_MS) return;
    const heard = snap.actors.some((a) => a.seen === 'clear' && a.level === snap.you.level && Math.hypot(a.x - snap.you.x, a.y - snap.you.y) < 4);
    if (!heard || !this.rng.chance(0.01)) return;
    const lines = this.phase === 'NIGHT' ? BOT_LINES.night : this.round > 1 ? [...BOT_LINES.day, ...BOT_LINES.morning] : BOT_LINES.day;
    const fresh = lines.filter((l) => !this.heard.has(l));
    if (fresh.length > 0) this.say('near', fresh);
  }

  private say(channel: 'near' | 'trial', lines: readonly string[], name = ''): void {
    this.spokeAt = this.snap?.t ?? 0;
    this.send({ type: 'chat', data: { channel, text: this.rng.pick(lines).replace('{name}', name) } });
  }

  protected override send(cmd: Parameters<Agent['send']>[0]): boolean {
    const ok = super.send(cmd);
    if (ok && cmd.type === 'accuse') this.say('trial', BOT_LINES.accuse, this.players.find((p) => p.id === cmd.data.targetId)?.name);
    if (ok && cmd.type === 'share_evidence' && this.rng.chance(0.6)) this.say('trial', BOT_LINES.evidence);
    return ok;
  }

  protected override debate(): void {
    super.debate();
    const now = this.snap?.t ?? 0;
    if (this.trial?.stage !== 'defense' || this.trial.speaker !== this.id) {
      this.defendedAt = null;
      return;
    }
    if (this.defendedAt === null) {
      this.defendedAt = now;
      this.say('trial', BOT_LINES.defense);
    } else if (now - this.defendedAt > DEFENSE_MS) {
      this.defendedAt = Infinity;
      this.send({ type: 'rest', data: {} });
    }
  }

  protected override somewhere(): Interactable | undefined {
    const errand = this.self.objectives.find((o) => o.kind === 'errand' && !o.done && o.at)?.at;
    if (errand && this.rng.chance(0.6)) return this.world.map.interactables.find((i) => i.id === errand.itemId);
    const next = super.somewhere();
    // Out of sight or at the vault, a bot would only confuse the people it plays with.
    return next?.kind === 'hide' || next?.kind === 'vault' ? undefined : next;
  }
}
