import { BOT_LINES, formatContent } from '@deadwood/game-data';
import type { GameStart, Snapshot } from '@deadwood/protocol';
import type { Interactable, PlayerId, Rng } from '@deadwood/shared';
import type { MatchEngine, Outbound } from '../contracts.js';
import { formatClock } from './core.js';
import { Agent, within } from './agent.js';

/** How often a bot should think. */
export const BOT_THINK_MS = 250;
/** Minutes of silence are fine; two lines in a row are not. */
const QUIET_MS = 25_000;
/** Time between the first words of a defence and giving up the floor. */
const DEFENSE_MS = 5000;
/** A beginner gets this long to find the first mission before the town starts burning. */
const CALM_MS = 40_000;

/** A player run by the server so that a room can start with few people. It does its missions, answers alarms and says a few words. */
export class Bot extends Agent {
  private spokeAt = -Infinity;
  private defendedAt: number | null = null;
  private round = 1;
  private calmUntil: number | null = null;
  /** Already said by somebody within earshot: nobody repeats it. */
  private readonly heard = new Set<string>();

  /** Nobody attacks `spared` on the first day: somebody learning the game alone should live to see a trial. */
  constructor(id: PlayerId, start: GameStart, engine: MatchEngine, rng: Rng, private readonly spared: PlayerId | null = null) {
    super(id, start, engine, engine.world, rng);
  }

  override receive(o: Outbound): void {
    super.receive(o);
    if (o.event === 'chat:message') this.heard.add(o.payload.text);
    else if (o.event === 'game:phase') {
      this.round = o.payload.round;
      if (o.payload.phase === 'DAY') this.calmUntil ??= o.payload.startedAt + CALM_MS;
    }
  }
  protected override mayTarget(id: PlayerId): boolean {
    return this.round > 1 || id !== this.spared;
  }

  protected override mayStrike(): boolean {
    return this.round > 1 || this.spared === null || (this.calmUntil !== null && (this.snap?.t ?? 0) >= this.calmUntil);
  }

  override think(snap: Snapshot): void {
    super.think(snap);
    if (!this.self.alive || (this.phase !== 'DAY' && this.phase !== 'NIGHT') || snap.t - this.spokeAt < QUIET_MS) return;
    const heard = snap.actors.some((a) => a.seen === 'clear' && a.level === snap.you.level && Math.hypot(a.x - snap.you.x, a.y - snap.you.y) < 4);
    if (!heard || !this.rng.chance(0.01)) return;
    const lines = this.info.crisis ? BOT_LINES.crisis : this.phase === 'NIGHT' ? BOT_LINES.night : this.round > 1 ? [...BOT_LINES.day, ...BOT_LINES.morning] : BOT_LINES.day;
    const fresh = lines.filter((l) => !this.heard.has(l));
    if (fresh.length > 0) this.say('near', fresh);
  }

  private say(channel: 'near' | 'trial', lines: readonly string[], params: Record<string, string> = {}): void {
    this.spokeAt = this.snap?.t ?? 0;
    this.send({ type: 'chat', data: { channel, text: formatContent({ key: 'line', params }, { line: this.rng.pick(lines) }) } });
  }
  /** Nobody is accused without a word of why: what was seen, what the evidence says, or an honest "just a feeling". */
  private explain(target: PlayerId): void {
    const name = this.players.find((p) => p.id === target)?.name ?? '';
    const lead = this.leads.get(target);
    if (lead) return this.say('trial', BOT_LINES.seen, { name, place: lead.place, clock: formatClock(lead.at), victim: lead.victim, from: lead.from, to: lead.to });
    this.say('trial', (this.suspicion.get(target) ?? 0) > 1 ? BOT_LINES.accuse : BOT_LINES.hunch, { name });
  }
  /** Where one was when it happened. Whoever was right there had better not mention it. */
  private alibi(): { place: string; clock: string } | null {
    const d = this.deaths[0];
    if (!d) return null;
    const mine = this.seen.filter((s) => s.id === this.id && within(s.at, d.from, d.to, 0));
    const at = mine[Math.floor(mine.length / 2)];
    return !at || mine.some((s) => s.place === d.place) ? null : { place: at.place, clock: formatClock(at.at) };
  }

  protected override send(cmd: Parameters<Agent['send']>[0]): boolean {
    const ok = super.send(cmd);
    if (ok && cmd.type === 'accuse') this.explain(cmd.data.targetId);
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
      const alibi = this.alibi();
      this.say('trial', alibi ? BOT_LINES.alibi : BOT_LINES.defense, alibi ?? {});
    } else if (now - this.defendedAt > DEFENSE_MS) {
      this.defendedAt = Infinity;
      this.send({ type: 'rest', data: {} });
    }
  }

  protected override somewhere(): Interactable | undefined {
    const next = super.somewhere();
    // Out of sight or at the vault, a bot would only confuse the people it plays with.
    return next?.kind === 'hide' || next?.kind === 'vault' ? undefined : next;
  }
}
