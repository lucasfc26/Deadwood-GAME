import type { TimelineEntry } from '@deadwood/protocol';
import { describe, expect, it } from 'vitest';
import { deathTime, directorSpeed, FOCUS_LEAD_MS, FOCUS_TAIL_MS, focusAt, momentIndex, phaseAt, poseAt, replayDuration, sortTimeline, trailOf } from './replay';

/** [x, y, level, alive] in tiles; the wire format is tenths of a tile. */
const track = (...s: [number, number, number, number][]) => s.flatMap(([x, y, l, a]) => [x * 10, y * 10, l, a]);
const STEP = 500;
const moment = (t: number, importance: 1 | 2 | 3): TimelineEntry => ({ t, importance }) as unknown as TimelineEntry;

describe('poseAt', () => {
  const walk = track([0, 0, 0, 1], [2, 0, 0, 1], [2, 1, 0, 1]);
  it('interpolates between samples', () => {
    expect(poseAt(walk, STEP, 250)).toEqual({ x: 1, y: 0, level: 0, alive: true });
    expect(poseAt(walk, STEP, 750)).toMatchObject({ x: 2, y: 0.5 });
  });
  it('clamps before the start and after the end', () => {
    expect(poseAt(walk, STEP, -100)).toMatchObject({ x: 0, y: 0 });
    expect(poseAt(walk, STEP, 99999)).toMatchObject({ x: 2, y: 1 });
    expect(poseAt([], STEP, 0)).toBeNull();
  });
  it('cuts instead of sliding across floors and teleports', () => {
    const stairs = track([5, 5, 0, 1], [6, 5, 1, 1]);
    expect(poseAt(stairs, STEP, 200)).toMatchObject({ x: 5, level: 0 });
    expect(poseAt(stairs, STEP, 300)).toMatchObject({ x: 6, level: 1 });
    const seat = track([0, 0, 0, 1], [40, 40, 0, 1]);
    expect(poseAt(seat, STEP, 240)).toMatchObject({ x: 0 });
    expect(poseAt(seat, STEP, 260)).toMatchObject({ x: 40 });
  });
});

describe('trailOf', () => {
  it('starts and ends exactly at the window', () => {
    const line = trailOf(track([0, 0, 0, 1], [2, 0, 0, 1], [4, 0, 0, 1]), STEP, 250, 750)[0];
    expect(line?.map((p) => p.x)).toEqual([1, 2, 3]);
  });
  it('breaks on jumps and stops at death', () => {
    const t = track([0, 0, 0, 1], [1, 0, 0, 1], [30, 0, 0, 1], [31, 0, 0, 1], [31, 0, 0, 0], [31, 0, 0, 0]);
    const lines = trailOf(t, STEP, 0, 2500);
    expect(lines.map((l) => l.map((p) => p.x))).toEqual([[0, 1], [30, 31]]);
    expect(deathTime(t, STEP)).toBe(2000);
    expect(deathTime(track([0, 0, 0, 1]), STEP)).toBeNull();
  });
  it('is empty for an empty window', () => expect(trailOf(track([0, 0, 0, 1], [1, 0, 0, 1]), STEP, 300, 300)).toEqual([]));
});

describe('timeline', () => {
  const list = sortTimeline([moment(30000, 3), moment(10000, 1), moment(20000, 2)]);
  it('finds the last moment at or before a time', () => {
    expect([0, 10000, 19999, 20000, 90000].map((t) => momentIndex(list, t))).toEqual([-1, 0, 0, 1, 2]);
  });
  it('puts only key moments on stage, a little early and a little late', () => {
    expect(focusAt(list, 20000)).toBeNull();
    expect(focusAt(list, 30000 - FOCUS_LEAD_MS)?.t).toBe(30000);
    expect(focusAt(list, 30000 + FOCUS_TAIL_MS)?.t).toBe(30000);
    expect(focusAt(list, 30001 + FOCUS_TAIL_MS)).toBeNull();
  });
  it('slows down for key moments, never speeds up', () => {
    expect(directorSpeed(20, null)).toBe(20);
    expect(directorSpeed(20, moment(0, 3))).toBe(2.5);
    expect(directorSpeed(1, moment(0, 3))).toBe(1);
  });
  it('knows duration and phase', () => {
    const phases = [{ phase: 'DAY', round: 1, from: 0, to: 1000 }, { phase: 'NIGHT', round: 1, from: 1000, to: 3000 }] as Parameters<typeof phaseAt>[0];
    expect(replayDuration({ stepMs: STEP, tracks: { a: track([0, 0, 0, 1], [0, 0, 0, 1]) }, phases: [...phases] })).toBe(3000);
    expect(phaseAt(phases, 1000)?.phase).toBe('NIGHT');
    expect(phaseAt(phases, 5000)?.phase).toBe('NIGHT');
    expect(phaseAt([], 0)).toBeNull();
  });
});
