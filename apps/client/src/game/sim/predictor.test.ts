import type { MoveInput, Snapshot } from '@deadwood/protocol';
import { Rng, SIM, type WorldPos } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { Link, type LinkConditions } from './net-sim.js';
import { Predictor, TickOffset, type MoveFn, type Steering } from './predictor.js';

/** Box room with a pillar: enough to make a wrong replay visible. */
const move: MoveFn = (p, dir, speed, dt) => {
  const len = Math.hypot(dir.x, dir.y) || 1;
  const d = (speed * dt) / 1000 / Math.max(1, len);
  const free = (x: number, y: number) => x > 0 && y > 0 && x < 60 && y < 60 && !(x > 20 && x < 22 && y > 20 && y < 22);
  let { x, y } = p;
  if (free(x + dir.x * d, y)) x += dir.x * d;
  if (free(x, y + dir.y * d)) y += dir.y * d;
  return { x, y, level: p.level };
};

/** The real server rounds positions in snapshots. */
const round2 = (v: number) => Math.round(v * 100) / 100;

class FakeServer {
  pos: WorldPos = { x: 10, y: 10, level: 0 };
  tick = 1000;
  frozen = false;
  private latest: MoveInput = { seq: 0, dx: 0, dy: 0, run: false };
  receive(i: MoveInput): void {
    if (i.seq > this.latest.seq) this.latest = i;
  }
  step(): Snapshot {
    this.tick++;
    const i = this.latest;
    if (!this.frozen && (i.dx !== 0 || i.dy !== 0)) {
      this.pos = move(this.pos, { x: i.dx, y: i.dy }, i.run ? SIM.RUN_SPEED : SIM.WALK_SPEED, SIM.TICK_MS);
    }
    return {
      tick: this.tick, t: this.tick * SIM.TICK_MS, ack: i.seq,
      you: { x: round2(this.pos.x), y: round2(this.pos.y), level: this.pos.level, facing: 0, anim: 'idle', frozen: this.frozen, busyUntil: 0 },
      actors: [], bodies: [], openDoors: [], sight: 17,
    };
  }
}

interface RunResult {
  predictor: Predictor;
  server: FakeServer;
  /** Largest jump of the drawn position between two frames beyond what walking explains. */
  worstHitch: number;
  meanError: number;
  maxError: number;
  finalGap: number;
}

function run(up: LinkConditions, down: LinkConditions, steer: (t: number, out: Steering) => void, ms: number, frameMs = 1000 / 60, seed = 'net', phase = 17): RunResult {
  const rng = new Rng(seed);
  const uplink = new Link<MoveInput>(up, rng.fork('up'));
  const downlink = new Link<Snapshot>(down, rng.fork('down'));
  const server = new FakeServer();
  const predictor = new Predictor(move, server.pos);
  const drawn: WorldPos = { x: 0, y: 0, level: 0 };
  let lastX = server.pos.x;
  let lastY = server.pos.y;
  let nextTick = phase;
  let worstHitch = 0;
  for (let t = 0; t < ms; t += frameMs) {
    while (nextTick <= t) {
      uplink.deliver(nextTick, (i) => server.receive(i));
      downlink.send(nextTick, server.step());
      nextTick += SIM.TICK_MS;
    }
    downlink.deliver(t, (s) => predictor.reconcile(s));
    predictor.advance(frameMs, (out) => steer(t, out), (i) => uplink.send(t, i));
    predictor.render(drawn);
    const moved = Math.hypot(drawn.x - lastX, drawn.y - lastY);
    if (t > 1500) worstHitch = Math.max(worstHitch, moved - (SIM.RUN_SPEED * frameMs) / 1000);
    lastX = drawn.x;
    lastY = drawn.y;
  }
  const s = predictor.stats;
  return {
    predictor, server, worstHitch, meanError: s.errorSum / Math.max(1, s.snapshots), maxError: s.errorMax,
    finalGap: Math.hypot(predictor.position.x - server.pos.x, predictor.position.y - server.pos.y),
  };
}

const link = (latencyMs: number, jitterMs = 0, loss = 0, reorder = false): LinkConditions => ({ latencyMs, jitterMs, loss, reorder });
const east = (out: Steering) => { out.dx = 1; out.dy = 0; out.run = true; };
/** Changes direction every 700 ms, stops now and then, bumps into the pillar and the walls. */
const straight = (_t: number, out: Steering) => east(out);
const wander = (t: number, out: Steering) => {
  const leg = Math.floor(t / 700);
  if (leg % 5 === 4) return;
  const a = leg * 2.4;
  out.dx = Math.cos(a);
  out.dy = Math.sin(a);
  out.run = leg % 2 === 0;
};
const walkThenStop = (stopAt: number) => (t: number, out: Steering) => {
  if (t < stopAt) { out.dx = 0.6; out.dy = 0.8; }
};

describe('Predictor', () => {
  it('is exact on a perfect link', () => {
    const r = run(link(0), link(0), wander, 12_000);
    expect(r.maxError).toBe(0);
  });

  it('is exact with constant latency, whatever the direction changes', () => {
    for (const ms of [30, 80, 150, 300]) {
      const r = run(link(ms), link(ms), wander, 20_000);
      expect(r.maxError).toBe(0);
      expect(r.predictor.stats.snaps).toBe(0);
    }
  });

  it('drifts away from the moment the server ticks, where a millisecond of jitter would flip every step', () => {
    let worst = 0;
    for (let phase = 0; phase < 50; phase += 2) {
      const r = run(link(1, 5), link(1, 5), wander, 30_000, 1000 / 240, `phase${phase}`, phase);
      worst = Math.max(worst, r.predictor.stats.corrections / r.predictor.stats.snapshots);
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('responds on the next fixed step, not after a round trip', () => {
    const p = new Predictor(move, { x: 5, y: 5, level: 0 });
    p.advance(SIM.TICK_MS, east, () => undefined);
    expect(p.position.x).toBeCloseTo(5 + SIM.RUN_SPEED * 0.05, 6);
  });

  it('does not shiver under jitter while the direction holds', () => {
    const r = run(link(60, 90), link(60, 90), straight, 9_000);
    // Counting unacknowledged inputs would give errors of a whole step (0.245) again and again.
    expect(r.meanError).toBeLessThan(0.01);
    expect(r.worstHitch).toBeLessThan(0.06);
  });

  it('stays close with latency, jitter and loss while wandering, and converges when standing still', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const r = run(link(70, 60, 0.08), link(70, 60, 0.08), (t, o) => (t < 25_000 ? wander(t, o) : undefined), 28_000, 1000 / 60, seed);
      expect(r.predictor.stats.snaps).toBe(0);
      expect(r.meanError).toBeLessThan(0.06);
      expect(r.finalGap).toBeLessThan(0.02);
    }
  });

  it('ignores reordered and duplicated snapshots', () => {
    const r = run(link(50, 120, 0.05, true), link(50, 120, 0.05, true), (t, o) => (t < 18_000 ? wander(t, o) : undefined), 21_000);
    expect(r.finalGap).toBeLessThan(0.02);
    const s = r.server.step();
    expect(r.predictor.reconcile(s)).toBe(true);
    expect(r.predictor.reconcile(s)).toBe(false);
  });

  it('never leaves the server walking when the stop packet is lost', () => {
    for (let k = 0; k < 20; k++) {
      const r = run(link(40, 20, 0.3), link(40, 20, 0.3), walkThenStop(3_000), 6_000, 1000 / 60, `stop${k}`);
      expect(r.finalGap).toBeLessThan(0.02);
    }
  });

  it('is independent of the frame rate', () => {
    for (const fps of [20, 30, 144]) {
      const r = run(link(90), link(90), wander, 12_000, 1000 / fps);
      // Long frames delay some packets past a server tick, so a turn may cost a step or so, never more.
      expect(r.maxError).toBeLessThan(0.45);
      expect(r.meanError).toBeLessThan(0.03);
    }
  });

  it('snaps on teleports and follows the server while frozen', () => {
    const p = new Predictor(move, { x: 5, y: 5, level: 0 });
    const server = new FakeServer();
    server.pos = { x: 5, y: 5, level: 0 };
    p.advance(50, east, (i) => server.receive(i));
    p.reconcile(server.step());
    server.pos = { x: 30, y: 30, level: 1 };
    server.frozen = true;
    p.reconcile(server.step());
    expect(p.snapped).toBe(true);
    const before = p.render({ x: 0, y: 0, level: 0 });
    expect(before).toEqual({ x: 30, y: 30, level: 1 });
    p.advance(200, east, () => undefined);
    expect(p.position).toEqual({ x: 30, y: 30, level: 1 });
  });

  it('keeps its tick offset after the tab slept', () => {
    const uplink: MoveInput[] = [];
    const server = new FakeServer();
    const p = new Predictor(move, server.pos);
    const tick = (steer: (o: Steering) => void) => {
      p.advance(50, steer, (i) => uplink.push(i));
      for (const i of uplink.splice(0)) server.receive(i);
      p.reconcile(server.step());
    };
    for (let i = 0; i < 40; i++) tick(east);
    const offset = p.stats.offset;
    // The page released the keys when it was hidden; the server went on for 4 s on its own.
    tick(() => undefined);
    for (let i = 0; i < 80; i++) server.step();
    p.advance(4000, () => undefined, (i) => uplink.push(i));
    for (let i = 0; i < 10; i++) tick(east);
    expect(p.stats.offset).toBe(offset);
    expect(Math.hypot(p.position.x - server.pos.x, p.position.y - server.pos.y)).toBeLessThan(0.02);
  });

  it('continues the sequence numbers after a reconnection', () => {
    const p = new Predictor(move, { x: 5, y: 5, level: 0 });
    p.reset({ x: 5, y: 5, level: 0 }, 512);
    const sent: MoveInput[] = [];
    p.advance(50, east, (i) => sent.push(i));
    expect(sent[0]?.seq).toBe(513);
  });
});

describe('TickOffset', () => {
  it('does not flap when two values alternate', () => {
    const o = new TickOffset();
    for (let i = 0; i < 30; i++) o.add(40);
    let changes = 0;
    let last = o.value;
    for (let i = 0; i < 200; i++) {
      o.add(40 + (i % 2));
      if (o.value !== last) changes++;
      last = o.value;
    }
    expect(changes).toBe(0);
  });
  it('follows a route change quickly', () => {
    const o = new TickOffset();
    for (let i = 0; i < 30; i++) o.add(40);
    for (let i = 0; i < 6; i++) o.add(45);
    expect(o.value).toBe(45);
  });
});
