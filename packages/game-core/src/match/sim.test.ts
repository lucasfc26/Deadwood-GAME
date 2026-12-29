import { CONTENT_PT_BR, DEFAULT_APPEARANCE, defaultSettings } from '@deadwood/game-data';
import type { Snapshot } from '@deadwood/protocol';
import { SIM, type GameMode, type Msg } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import type { Outbound } from '../contracts.js';
import { createWorld, generateTown } from '../world/index.js';
import { simulate } from './testing/balance.js';
import { T0, fixtureWorld } from './testing/fixture.js';
import { createMatch } from './index.js';

/** Every Msg anywhere inside a payload. */
function* messages(v: unknown): Generator<Msg> {
  if (Array.isArray(v)) for (const x of v) yield* messages(x);
  else if (v && typeof v === 'object') {
    if ('key' in v && typeof v.key === 'string') yield v as Msg;
    for (const x of Object.values(v)) yield* messages(x);
  }
}

const TEXT_KEY = /^(role|ability|faction|evidence|origin|act|notify|error|news|headline|timeline|victory|objective|errand|item|look|cloth|sole|dir|fresh|cause|list|stakeout|notice|flavour|event|weather|interact|place|reward|lore|settings|phase)\./;

/** One's own faction is part of SelfState, `cause` is a param of an autopsy and `by` signs the public accusations. */
const LEGITIMATE = ['faction', 'cause', 'by'];

// Whole matches: slow machines and busy CI runners deserve patience.
describe('simulated matches', { timeout: 60_000 }, () => {
  const cases: [number, GameMode][] = [[4, 'story'], [5, 'chaos'], [6, 'story'], [7, 'hunt'], [8, 'story'], [9, 'chaos'], [10, 'story'], [11, 'hunt'], [12, 'chaos'], [12, 'story']];

  it.each(cases)('%i players (%s): every match finishes, every text exists with all its parameters, and no secret leaks', (n, mode) => {
    let looks = 0;
    // Three matches, and a few more if none of them had anybody out after dark.
    for (let round = 0; round < 3 || (looks === 0 && round < 8); round++) {
      const seed = `s-${mode}-${n}-${round}`;
      const secret = `s3cr3t-${seed}`;
      const problems = new Set<string>();
      let current: ReturnType<typeof simulate>['engine'] | null = null;
      const nightIds = new Map<string, string>();
      const check = (viewerId: string, what: string, payload: unknown): void => {
        const m = current!.state;
        const me = m.byId.get(viewerId)!;
        const json = JSON.stringify(payload);
        if (json.includes(secret)) problems.add(`${what}: secret seed`);
        // Field names of the engine's own records (the forger's flag above all) never travel.
        const field = /"(forged|forgedBy|framed|subject|poison|cause|by|template|faction)":/.exec(json);
        if (field && !LEGITIMATE.includes(field[1]!) && what !== 'game:result') problems.add(`${what}: field ${field[1]}`);
        if (what !== 'game:result' && json.includes('"notify.framed"') && !me.role.abilities.some((a) => a.id === 'frame')) problems.add('a frame announced to someone else');
        // The list of players, broadcast or resent on reconnection, tells only what the town believes.
        const list = what === 'game:players' ? payload : what === 'game:start' ? (payload as { players: unknown }).players : [];
        for (const p of list as { id: string; alive: boolean; role: string | null }[]) {
          if (!p.alive && !m.byId.get(p.id)!.publiclyDead) problems.add('death announced early');
          const ally = m.settings.rules.gangKnowsAllies && me.faction === 'GANG' && m.byId.get(p.id)!.faction === 'GANG';
          // Once every mission is done, the paper names the gang.
          const named = m.exposed && m.byId.get(p.id)!.faction === 'GANG';
          if (!m.finished && !named && p.alive && p.role && p.id !== viewerId && !ally) problems.add(`role of a living player: ${p.role} to ${me.role.id}`);
        }
        // The two trades of an autopsy are guesses by design, and the settings list every enabled role.
        const visible = JSON.stringify(payload, (k, v: unknown) => (k === 'settings' || (typeof v === 'object' && v !== null && 'key' in v && v.key === 'evidence.autopsy') ? undefined : v));
        for (const p of m.players) {
          if (p === me || p.publicRole || (m.settings.rules.gangKnowsAllies && me.faction === 'GANG' && p.faction === 'GANG')) continue;
          // Someone else holding the same role in public (or oneself) makes the id legitimate.
          if (me.role.id === p.role.id || m.players.some((q) => q.publicRole && q.role.id === p.role.id)) continue;
          if (me.faction === 'GANG' && m.settings.rules.gangKnowsAllies && m.players.some((q) => q.faction === 'GANG' && q.role.id === p.role.id)) continue;
          if (new RegExp(`"(role\\.)?${p.role.id}[".]`).test(visible)) problems.add(`${what}: ${p.role.id} to ${me.role.id}`);
        }
        for (const x of messages(payload)) {
          const text = CONTENT_PT_BR[x.key];
          if (text === undefined) {
            if (TEXT_KEY.test(x.key)) problems.add(`missing text ${x.key}`);
            continue;
          }
          for (const [, param] of text.matchAll(/\{(?:\w+:)?(\w+)(?:\|[^{}]*)?\}/g)) if (x.params?.[param!] === undefined) problems.add(`${x.key} lacks {${param}}`);
        }
      };
      const onOutbound = (o: Outbound): void => {
        if (o.event === 'game:result') {
          check(o.to[0]!, 'game:result', { ...o.payload, secretSeed: '' });
          return;
        }
        for (const id of o.to) check(id, o.event, o.payload);
        const m = current!.state;
        if (o.event === 'chat:message' && o.payload.channel === 'dead') for (const id of o.to) if (m.byId.get(id)?.alive) problems.add('the dead spoke to the living');
      };
      const onSnapshot = (id: string, s: Snapshot): void => {
        const m = current!.state;
        const me = m.byId.get(id)!;
        const ids = new Set(m.players.map((p) => p.id));
        for (const a of s.actors) {
          if (a.seen === 'silhouette') {
            looks++;
            if (ids.has(a.id) || m.players.some((p) => a.id.includes(p.id))) problems.add('silhouette with a real id');
            const key = `${m.round}`;
            const owner = nightIds.get(a.id);
            if (owner && owner !== `${key}|${id}`) problems.add('silhouette id shared between viewers or nights');
            nightIds.set(a.id, `${key}|${id}`);
          } else if (me.alive) {
            if (a.seen === 'ghost') problems.add('a living player saw a ghost');
            const p = m.byId.get(a.id)!;
            const gap = Math.hypot(p.pos.x - me.pos.x, p.pos.y - me.pos.y);
            // Dusk takes a while to fall.
            if (m.phase === 'NIGHT' && m.now - m.phaseStartedAt > 8000 && gap > SIM.NIGHT_SILHOUETTE && me.tailing?.target !== p.id) problems.add('seen from too far at night');
          }
        }
        if (JSON.stringify(s).includes('role')) problems.add('role in a snapshot');
      };
      const world = fixtureWorld();
      const { engine } = simulate(seed, n, mode, {
        onOutbound, onSnapshot, onStart: (e) => {
          current = e;
          for (const p of e.state.players) check(p.id, 'game:start', e.startPayload(p.id));
        },
        // Reconnections at arbitrary moments reveal no more than the stream did.
        onTick: (e, now) => {
          if ((now - T0) % 15000 === 0) for (const p of e.state.players) check(p.id, 'game:start', e.startPayload(p.id));
        },
      }, 1, world);
      expect([...problems]).toEqual([]);
      const r = engine.result()!;
      expect(r).not.toBeNull();
      expect(engine.phase().round).toBeLessThanOrEqual(engine.state.settings.rules.maxRounds);
      expect(r.players).toHaveLength(n);
      const samples = new Set(Object.values(r.replay.tracks).map((t) => t.length));
      expect(samples.size).toBe(1);
      // One sample a second, aligned with the timeline.
      expect(Math.abs([...samples][0]! / 4 - r.timeline.at(-1)!.t / 1000)).toBeLessThan(2);
      for (const p of r.players) expect(p.rewards.dollars).toBe(p.rewards.breakdown.reduce((s, b) => s + b.dollars, 0));
    }
    // Someone was seen in the dark.
    expect(looks).toBeGreaterThan(0);
  });

  it('is deterministic: same options and inputs, same bytes', () => {
    const record = (): string => {
      const out: string[] = [];
      const { engine } = simulate('twin', 9, 'chaos', { onOutbound: (o) => out.push(JSON.stringify(o)) }, 1);
      return out.join('\n') + JSON.stringify(engine.result()) + JSON.stringify(engine.drainAudit());
    };
    const a = record();
    expect(a.length).toBeGreaterThan(50000);
    expect(record() === a).toBe(true);
  });

  it('runs on a generated town, and twelve players cost well under 5 ms per tick with all snapshots', () => {
    const settings = defaultSettings('story');
    settings.durations = { ...settings.durations, preparation: 5, day: 20, night: 60 };
    const players = Array.from({ length: 12 }, (_, i) => ({ id: `u${i}`, name: `N${i}`, appearance: DEFAULT_APPEARANCE }));
    const engine = createMatch({ id: 'perf', townSeed: 'perf-town', secretSeed: 'z', settings, players, now: T0 });
    const world = createWorld(generateTown('perf-town'));
    let now = T0;
    let ticks = 0;
    let spent = 0;
    let seq = 0;
    while (now < T0 + 80000) {
      if (ticks % 30 === 0) players.forEach((p, i) => engine.input(p.id, { seq: ++seq, dx: Math.cos(ticks + i), dy: Math.sin(ticks * 1.7 + i) }));
      now += 50;
      const t = performance.now();
      engine.tick(now);
      for (const p of players) engine.snapshot(p.id);
      engine.drain();
      spent += performance.now() - t;
      ticks++;
    }
    expect(world.map.buildings.length).toBeGreaterThan(9);
    expect(spent / ticks).toBeLessThan(3);
  });
});

