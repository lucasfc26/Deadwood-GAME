import { describe, expect, it } from 'vitest';
import { STOREY } from '@deadwood/shared';
import { CameraRig } from '../scene/camera';
import { ViewTransform } from '../gfx/view';
import { Boom } from './camera';
import { heading, wrap } from './controls';
import { yawFrom, yawOf } from './people';

describe('walking where one looks', () => {
  const go = (yaw: number, right: number, ahead: number) => { const o = { dx: 0, dy: 0 }; heading(yaw, right, ahead, o); return [Math.round(o.dx * 100) / 100 + 0, Math.round(o.dy * 100) / 100 + 0]; };
  it('turns the keys with the head', () => {
    expect(go(0, 0, 1)).toEqual([0, 1]);
    expect(go(Math.PI / 2, 0, 1)).toEqual([1, 0]);
    // Looking to +y, the right hand points to -x: the map is seen from above with y downwards.
    expect(go(0, 1, 0)).toEqual([-1, 0]);
    expect(heading(1, 0, 0, { dx: 0, dy: 0 })).toBe(false);
  });
  it('never walks faster diagonally', () => { const o = { dx: 0, dy: 0 }; heading(0.7, 1, 1, o); expect(Math.hypot(o.dx, o.dy)).toBeCloseTo(1); });
  it('measures angles the same way everywhere', () => { for (let f = 0; f < 8; f++) { const y = yawFrom(f as 0); expect(wrap(yawOf(Math.sin(y), Math.cos(y)) - y)).toBeCloseTo(0); } });
});

describe('camera behind the player', () => {
  const at = { x: 0, y: 0, z: 0, level: 0 as const, head: 1.4, indoors: false, stride: 0 };
  const settle = (b: Boom, o: Partial<typeof at> & { level?: 0 | 1 }, pitch = 0) => { for (let i = 0; i < 200; i++) b.update(16, 'third', { ...at, ...o }, 0, pitch, true); return b.eye; };
  it('stays on this side of a wall', () => {
    const open = settle(new Boom({ free: (_l, _x, _y, _dx, _dy, r) => r }), {});
    expect(open[2]).toBeCloseTo(-3.6, 1);
    const wall = new Boom({ free: (_l, _x, y, _dx, dy, r) => (dy < -0.5 ? Math.min(r, y + 1.5) : r) }), eye = settle(wall, {});
    expect(eye[2]).toBeGreaterThan(-1.5);
  });
  it('stays under the ceiling and above the floor', () => {
    const free = { free: (_l: number, _x: number, _y: number, _dx: number, _dy: number, r: number) => r };
    expect(settle(new Boom(free), { indoors: true }, -1.1)[1]).toBeLessThan(STOREY);
    expect(settle(new Boom(free), {}, 1.1)[1]).toBeGreaterThan(0.1);
  });
  it('is in the eyes in first person', () => { const b = new Boom({ free: () => 9 }); b.update(16, 'first', at, 0, 0, true); expect(b.eye).toEqual([0, 1.4, 0]); });
});

describe('distance chosen by the room', () => {
  it('ignores the wheel and the personal setting', () => {
    const make = (fixed: number | null, base: number, wheel: number) => { const v = new ViewTransform(); v.width = 1280; v.height = 800; const c = new CameraRig(v, 72, 72); c.fixed = fixed; c.baseZoom = base; if (wheel) c.onWheel(wheel); c.jump(); for (let i = 0; i < 300; i++) c.update(16, 0, 0, 0, 0, null, i / 60); return v.zoom; };
    expect(make(1, 1.6, -900)).toBeCloseTo(make(1, 0.6, 900), 3);
    expect(make(null, 1.6, 0)).toBeGreaterThan(make(null, 0.6, 0));
  });
});
