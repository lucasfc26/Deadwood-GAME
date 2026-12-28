import type { Snapshot } from '@deadwood/protocol';
import { SIM, type PlayerId, type Rng } from '@deadwood/shared';
import type { MatchEngine, Outbound, World } from '../../contracts.js';
import { Agent } from '../agent.js';

export interface SimHooks {
  onOutbound?(o: Outbound, now: number): void;
  onSnapshot?(playerId: PlayerId, s: Snapshot, now: number): void;
  onTick?(now: number): void;
}
/** Plays a whole match with agents. Thinks at 4 Hz, simulates at 20 Hz. */
export function playOut(engine: MatchEngine, world: World, ids: PlayerId[], rng: Rng, start: number, hooks: SimHooks = {}, limitMs = 60 * 60000): Agent[] {
  const agents = ids.map((id) => new Agent(id, engine.startPayload(id), engine, world, rng.fork(id)));
  const byId = new Map(agents.map((a) => [a.id, a]));
  for (let now = start; now < start + limitMs && !engine.finished; now += SIM.TICK_MS) {
    engine.tick(now);
    if ((now - start) % 250 !== 0) {
      for (const a of agents) {
        const at = engine.whereIs(a.id);
        if (at) a.steer(at);
      }
      continue;
    }
    hooks.onTick?.(now);
    for (const o of engine.drain()) {
      hooks.onOutbound?.(o, now);
      for (const id of o.to) byId.get(id)?.receive(o);
    }
    for (const a of agents) {
      const s = engine.snapshot(a.id);
      if (!s) continue;
      hooks.onSnapshot?.(a.id, s, now);
      a.think(s);
    }
  }
  for (const o of engine.drain()) hooks.onOutbound?.(o, start);
  return agents;
}
