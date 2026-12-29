import { defaultSettings, randomAppearance } from '@deadwood/game-data';
import type { ChatMessage } from '@deadwood/protocol';
import { Rng, SIM } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { Bot, BOT_THINK_MS, createMatch } from './index.js';

/** Bots alone, for a whole match. */
function play(seed: string, count: number, spared: string | null = null) {
  const rng = new Rng(seed);
  const start = 1_700_000_000_000;
  const engine = createMatch({
    id: seed, townSeed: seed, secretSeed: `secret-${seed}`, settings: defaultSettings('story'), now: start,
    players: Array.from({ length: count }, (_, i) => ({ id: `b${i}`, name: `Bot ${i}`, appearance: randomAppearance(rng) })),
  });
  const bots = Array.from({ length: count }, (_, i) => new Bot(`b${i}`, engine.startPayload(`b${i}`), engine, rng.fork(`b${i}`), spared));
  const lines: ChatMessage[] = [];
  const done = new Set<string>();
  const deeds = new Set<string>();
  const deadInFirstRound: string[] = [];
  let now = start;
  for (; !engine.finished && now < start + 3600_000; now += SIM.TICK_MS) {
    engine.tick(now);
    if ((now - start) % BOT_THINK_MS !== 0) {
      for (const b of bots) b.steer(engine.whereIs(b.id)!);
      continue;
    }
    for (const o of engine.drain()) {
      if (o.event === 'chat:message') lines.push(o.payload);
      if (o.event === 'game:self') for (const e of o.payload.objectives) if (e.kind === 'errand' && e.done) done.add(`${o.to[0]}-${e.id}`);
      for (const b of bots) if (o.to.includes(b.id)) b.receive(o);
    }
    for (const a of engine.drainAudit()) {
      deeds.add(a.type);
      if (a.type === 'death' && a.round === 1 && a.data['cause'] !== 'prison') deadInFirstRound.push(String(a.target));
    }
    for (const b of bots) {
      const snap = engine.snapshot(b.id);
      if (snap) b.think(snap);
    }
  }
  return { engine, lines, done, deeds, deadInFirstRound };
}

describe('Bot', () => {
  it.each([['bots-a', 6], ['bots-b', 9]] as const)('plays a whole match: %s with %i', (seed, count) => {
    const { engine, lines, done, deeds } = play(seed, count);
    expect(engine.finished).toBe(true);
    expect(done.size).toBeGreaterThanOrEqual(count / 2);
    for (const deed of ['interact', 'ability']) expect(deeds, deed).toContain(deed);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.text).not.toMatch(/[{}]|undefined/);
    // Company, not noise.
    expect(new Set(lines.map((l) => l.id)).size).toBeLessThan(count * 30);
  });

  it('accuses with a reason, and nobody blames a beginner on a whim', () => {
    const said = { seen: 0, hunch: 0 };
    const all = new Set<string>();
    for (let k = 0; k < 6; k++) {
      const { lines, deeds } = play(`reasons-${k}`, 8, 'b0');
      for (const d of deeds) all.add(d);
      for (const { text } of lines) {
        if (/às \d\d:\d\d\. .+ morreu ali entre \d\d:\d\d e \d\d:\d\d|às \d\d:\d\d\? .+ morreu ali/.test(text)) said.seen++;
        if (/palpite|Não tenho prova/.test(text)) said.hunch++;
      }
    }
    for (const deed of ['accuse', 'vote']) expect(all, deed).toContain(deed);
    expect(said.seen).toBeGreaterThan(0);
    expect(said.seen).toBeGreaterThan(said.hunch);
  });

  it('leaves whoever is learning alone during the first round', () => {
    for (let k = 0; k < 6; k++) {
      const { deadInFirstRound } = play(`learner-${k}`, 6, 'b0');
      expect(deadInFirstRound).not.toContain('b0');
    }
  });
});
