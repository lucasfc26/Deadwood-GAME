import type { ActorView } from '@deadwood/protocol';
import { Rng } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { ActorTrack, MAX_EXTRAPOLATION_MS, newPose, ServerClock } from './interpolation.js';
import { Link } from './net-sim.js';

const actor = (x: number, y = 0, over: Partial<ActorView> = {}): ActorView => ({
  id: 'p', x, y, level: 0, facing: 0, anim: 'walk', seen: 'clear', ...over,
});

describe('ActorTrack', () => {
  it('interpolates between snapshots', () => {
    const t = new ActorTrack();
    t.push(1000, actor(1));
    t.push(1050, actor(1.2));
    const p = t.sample(1025, newPose());
    expect(p.x).toBeCloseTo(1.1);
    expect(p.speed).toBeCloseTo(4);
    expect(p.present).toBe(true);
  });

  it('accepts late packets in order and drops duplicates', () => {
    const t = new ActorTrack();
    t.push(1000, actor(1));
    t.push(1100, actor(1.4));
    t.push(1050, actor(1.3));
    t.push(1050, actor(9));
    expect(t.sample(1050, newPose()).x).toBeCloseTo(1.3);
    expect(t.sample(1025, newPose()).x).toBeCloseTo(1.15);
  });

  it('extrapolates for a moment, then waits', () => {
    const t = new ActorTrack();
    t.push(1000, actor(1));
    t.push(1050, actor(1.2));
    expect(t.sample(1100, newPose()).x).toBeCloseTo(1.4);
    const limit = 1.2 + (0.2 / 50) * MAX_EXTRAPOLATION_MS;
    expect(t.sample(1170, newPose()).x).toBeCloseTo(limit);
    const held = t.sample(3000, newPose());
    expect(held.x).toBeCloseTo(limit);
    expect(held.speed).toBe(0);
  });

  it('never slides through a teleport or a staircase', () => {
    const t = new ActorTrack();
    t.push(1000, actor(1));
    t.push(1050, actor(12));
    expect(t.sample(1025, newPose()).x).toBe(1);
    t.push(1100, actor(12, 0, { level: 1 }));
    expect(t.sample(1075, newPose()).level).toBe(0);
    expect(t.sample(1100, newPose()).level).toBe(1);
  });

  it('vanishes when the server stops mentioning it and does not slide on return', () => {
    const t = new ActorTrack();
    t.push(1000, actor(1));
    t.push(1050, actor(1.1));
    t.absent(1100);
    t.absent(1150);
    expect(t.sample(1090, newPose()).present).toBe(true);
    const gone = t.sample(1120, newPose());
    expect(gone.present).toBe(false);
    expect(gone.x).toBe(1.1);
    t.push(1400, actor(5));
    expect(t.sample(1300, newPose()).present).toBe(false);
    expect(t.sample(1400, newPose())).toMatchObject({ present: true, x: 5 });
  });

  it('survives far more samples than it keeps', () => {
    const t = new ActorTrack();
    for (let i = 0; i < 500; i++) t.push(i * 50, actor(i * 0.1));
    expect(t.sample(499 * 50 - 25, newPose()).x).toBeCloseTo(49.85);
    t.push(10, actor(0));
    expect(t.sample(499 * 50, newPose()).x).toBeCloseTo(49.9);
  });
});

describe('ServerClock and ActorTrack together', () => {
  it('draws a smooth walk about 100-200 ms behind despite jitter, loss and reordering', () => {
    const SKEW = 7_777_000;
    const speed = 3.1;
    const link = new Link<{ t: number; x: number }>({ latencyMs: 60, jitterMs: 45, loss: 0.05, reorder: true }, new Rng('clock'));
    const clock = new ServerClock();
    const track = new ActorTrack();
    const pose = newPose();
    let next = 0;
    let last = -1;
    let worst = 0;
    let lag = 0;
    let frames = 0;
    for (let t = 0; t < 30_000; t += 1000 / 60) {
      while (next <= t) {
        link.send(next, { t: next + SKEW, x: (next / 1000) * speed });
        next += 50;
      }
      link.deliver(t, (s) => {
        clock.observe(s.t, t);
        track.push(s.t, actor(s.x));
      });
      track.sample(clock.renderTime(t), pose);
      if (t > 3000) {
        if (last >= 0) worst = Math.max(worst, Math.abs(pose.x - last - speed / 60));
        lag += t / 1000 - pose.x / speed;
        frames++;
      }
      last = pose.x;
    }
    expect(worst).toBeLessThan(0.05);
    const mean = lag / frames;
    expect(mean).toBeGreaterThan(0.1);
    expect(mean).toBeLessThan(0.26);
  });

  it('is not dragged by a single late packet', () => {
    const c = new ServerClock();
    for (let i = 0; i < 30; i++) c.observe(i * 50, i * 50 + 40);
    c.observe(30 * 50, 30 * 50 + 400);
    expect(c.now(0)).toBeCloseTo(-40, 0);
  });
});
