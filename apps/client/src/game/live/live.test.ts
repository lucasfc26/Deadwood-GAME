import { describe, expect, it } from 'vitest';
import { STOREY, VAULT, vaultAt, type Vault } from '@deadwood/shared';
import { CameraRig } from '../scene/camera';
import { ViewTransform } from '../gfx/view';
import { Boom } from './camera';
import { heading, wrap } from './controls';
import { Hands, type HandsInput } from './hands';
import { MouseFilter } from './mouse';
import { Ragdoll } from '../../art/live/ragdoll';
import { makeRest, restPose, Skeleton } from '../../art/rig/skeleton';
import * as THREE from 'three';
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

describe('the mouse', () => {
  const feed = (moves: readonly (readonly [number, number])[], every = 8) => { const f = new MouseFilter(), sum = { x: 0, y: 0 }; moves.forEach(([x, y], i) => { const o = f.take(x, y, 1000 + i * every); sum.x += o.x; sum.y += o.y; }); return sum; };
  it('drops the jumps that browsers invent, alone or in pairs that cancel out', () => {
    expect(feed([[4, 1], [6, 1], [-390, 40], [5, 0], [7, -1]])).toEqual({ x: 22, y: 1 });
    expect(feed([[4, 0], [5, 0], [612, 0], [-608, 3], [5, 0]])).toEqual({ x: 14, y: 0 });
    expect(feed([[-350, 210], [3, 0]])).toEqual({ x: 3, y: 0 });
  });
  it('keeps every pixel of a real flick, however fast', () => {
    expect(feed([[3, 0], [18, 0], [60, 2], [150, 4], [240, 6], [180, 3], [40, 0]])).toEqual({ x: 691, y: 15 });
    // From rest to full speed within one report of a slow mouse.
    expect(feed([[180, 0], [220, 5], [90, 0]], 16)).toEqual({ x: 490, y: 5 });
  });
  it('never touches slow movements', () => { expect(feed([[1, 0], [60, 0], [-60, 0], [1, 1]])).toEqual({ x: 2, y: 1 }); });
});

describe('a fallen body', () => {
  const fall = (push: { x: number; y: number }, all = false) => {
    const rest = makeRest('average'), skel = new Skeleton(rest); skel.pose(restPose());
    const r = new Ragdoll(skel, rest, 0.4, push); if (all) r.step(0, true); else for (let i = 0; i < 300; i++) r.step(1 / 60);
    const at = new THREE.Matrix4(), pose = r.shape(at); skel.pose(pose);
    return { r, joints: skel.world.map((m) => new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(at)) };
  };
  it('ends up lying on the floor, the way the bullet went', () => {
    for (const [x, y] of [[2.3, 0], [-2.3, 0], [0, 2.3], [1.6, -1.6]] as const) {
      const { r, joints } = fall({ x, y }), chest = joints[3]!, hips = joints[1]!;
      expect(r.settled).toBe(true);
      expect(chest.y).toBeLessThan(0.3); expect(hips.y).toBeLessThan(0.3);
      expect(chest.x * x + chest.z * y).toBeGreaterThan(0);
      for (const j of joints) { expect(Number.isFinite(j.x + j.y + j.z)).toBe(true); expect(j.y).toBeGreaterThan(-0.12); expect(Math.hypot(j.x, j.z)).toBeLessThan(2.2); }
    }
  });
  it('is already lying there for whoever arrives later', () => { const { r, joints } = fall({ x: 1.7, y: 0 }, true); expect(r.settled).toBe(true); expect(joints[3]!.y).toBeLessThan(0.3); });
});

describe('through a window', () => {
  const v: Vault = { from: { x: 5.2, y: 9.1, level: 0 }, to: { x: 5.5, y: 10.6, level: 0 }, sill: { x: 5.5, y: 10 }, way: { x: 0, y: 1 }, startedAt: 0 };
  it('goes over the sill and back to the floor without a jump', () => {
    let last = vaultAt(v, 0), top = 0; expect([last.x, last.y, last.z]).toEqual([5.2, 9.1, 0]);
    for (let t = 10; t <= VAULT.MS; t += 10) { const p = vaultAt(v, t); expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(0.09); if (Math.abs(p.y - 10) < 0.05) top = Math.max(top, p.z); last = p; }
    expect(top).toBeGreaterThan(0.6); expect([last.x, last.y, last.z]).toEqual([5.5, 10.6, 0]);
  });
  it('drops to the street from upstairs', () => { const up: Vault = { ...v, from: { ...v.from, level: 1 } }; expect(vaultAt(up, 0).z).toBeCloseTo(STOREY); expect(vaultAt(up, VAULT.MS)).toMatchObject({ level: 0, z: 0 }); });
});

describe('camera behind the player', () => {
  const at = { x: 0, y: 0, z: 0, level: 0 as const, head: 1.4, indoors: false, stride: 0 };
  const settle = (b: Boom, o: Partial<typeof at> & { level?: 0 | 1 }, pitch = 0) => { for (let i = 0; i < 200; i++) b.update(16, 'third', { ...at, ...o }, 0, pitch, true); return b.eye; };
  it('stays on this side of a wall', () => {
    const open = settle(new Boom({ free: (_l, _x, _y, _dx, _dy, r) => r }), {});
    expect(open[2]).toBeCloseTo(-3.3, 1);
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

describe('the own body in first person', () => {
  const still: HandsInput = { eye: [0, 1, 0], yaw: 0, pitch: 0, heading: null, pace: 0, seated: null, item: null, armed: false, aiming: false, reloading: 0, busy: false, acting: false, gesture: null, sill: null, kick: 0, calm: false };
  const settle = (o: Partial<HandsInput>, h = new Hands()) => { for (let i = 0; i < 120; i++) h.update(16, { ...still, ...o }); return h.own; };
  it('steps sideways and backwards without turning the chest', () => {
    expect(settle({ heading: Math.PI / 2, pace: 1 })).toMatchObject({ yaw: 0, backwards: false });
    expect(settle({ heading: Math.PI / 2, pace: 1 }).legs).toBeCloseTo(1.1);
    const back = settle({ heading: Math.PI, pace: 1 });
    expect(back.backwards).toBe(true); expect(back.legs).toBeCloseTo(0);
  });
  it('holds the gun, with the second hand joining to aim', () => {
    const near = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const low = settle({ armed: true });
    expect(near(low.right, low.gun!)).toBeLessThan(0.16);
    const up = settle({ armed: true, aiming: true });
    expect(near(up.left, up.gun!)).toBeLessThan(0.2); expect(up.gun!.z).toBeGreaterThan(low.gun!.z);
    expect(settle({}).gun).toBeNull();
  });
  it('takes a crate with both hands and leaves the arms to the clip when sitting', () => {
    const o = settle({ item: 'crate' }); expect([o.left.weight, o.right.weight]).toEqual([1, 1]); expect(Math.abs(o.left.x - o.right.x)).toBeCloseTo(0.264, 1);
    expect(settle({ seated: 2 }).left.weight).toBeLessThan(0.01); expect(settle({ seated: 2 }).yaw).toBeCloseTo(2);
  });
  it('leaves free arms to the natural walk and brings them up only to do something', () => {
    for (const o of [{}, { heading: 0, pace: 1 }, { pitch: -1.3 }]) { const b = settle(o); expect(Math.max(b.left.weight, b.right.weight)).toBeLessThan(0.01); }
    expect(settle({ busy: true }).right.weight).toBeGreaterThan(0.99);
  });
  it('walks with the gun in one hand, the other beside the body until aiming or loading', () => {
    const walk = settle({ armed: true, heading: 0, pace: 1 }); expect(walk.right.weight).toBe(1); expect(walk.left.weight).toBeLessThan(0.01);
    expect(settle({ armed: true, heading: 0, pace: 1, aiming: true }).left.weight).toBeGreaterThan(0.99);
    expect(settle({ armed: true, reloading: 3000 }).left.weight).toBeGreaterThan(0.99);
  });
});
