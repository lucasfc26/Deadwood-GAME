import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Eye, Model } from './models';
import { Pace } from './pace';
import { Screen } from './screen';
import { simplify, triangles } from './simplify';

const box = (size: number): THREE.InstancedBufferGeometry => { const b = new THREE.BoxGeometry(size, size, size, 24, 24, 24), g = new THREE.InstancedBufferGeometry(); for (const [k, a] of Object.entries(b.attributes)) g.setAttribute(k, a); g.setIndex(b.getIndex()); g.computeBoundingBox(); return g; };
/** Standing at (x, y) at head height, looking along +y. */
const looking = (x: number, y: number): Eye => {
  const cam = new THREE.PerspectiveCamera(60, 1.6, 0.07, 400); cam.position.set(x, 1.5, y); cam.lookAt(x, 1.5, y + 10); cam.updateMatrixWorld(true);
  const e = new Eye(); e.set(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.position.clone()); return e;
};

describe('what is not drawn', () => {
  const house = { x0: -5, y0: 10, x1: 5, y1: 16, height: 5 };
  it('hides what is wholly behind a house and nothing else', () => {
    const s = new Screen(); s.set(new THREE.Vector3(0, 1.5, 0), [house], null);
    expect(s.hides(0, 25, 1, 1)).toBe(true);
    expect(s.hides(0, 6, 1, 1)).toBe(false); // in front
    expect(s.hides(14, 25, 1, 1)).toBe(false); // beside
    expect(s.hides(0, 25, 14, 2)).toBe(false); // taller than the roof
    expect(s.hides(12, 25, 1, 1.5)).toBe(false); // peeks out at the corner
  });
  it('from a room shows only what lies beyond its windows', () => {
    const s = new Screen(); s.set(new THREE.Vector3(0, 1.5, 0), [], [{ ax: -0.5, ay: 4, bx: 0.5, by: 4 }]);
    expect(s.hides(0, 20, 1, 1)).toBe(false);
    expect(s.hides(10, 10, 1, 1)).toBe(true);
    expect(s.hides(0, -10, 1, 1)).toBe(true);
    s.set(new THREE.Vector3(0, 1.5, 3.6), [], [{ ax: -0.5, ay: 4, bx: 0.5, by: 4 }]);
    expect(s.hides(10, 10, 1, 1)).toBe(false);
  });
  it('never hides a point that a straight line reaches', () => {
    const s = new Screen(); let hidden = 0;
    for (let i = 0; i < 4000; i++) {
      const r = (n: number): number => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1, ex = -20 + 40 * r(1), ey = -20 + 40 * r(2), x = -40 + 80 * r(3), y = -30 + 80 * r(4), z = 6 * r(5);
      if (ex > -5.5 && ex < 5.5 && ey > 9.5 && ey < 16.5) continue;
      s.set(new THREE.Vector3(ex, 1.5, ey), [house], null); if (!s.hides(x, y, z, 0.3)) continue; hidden++;
      const ray = new THREE.Ray(new THREE.Vector3(ex, 1.5, ey), new THREE.Vector3(x - ex, z - 1.5, y - ey).normalize());
      expect(ray.intersectBox(new THREE.Box3(new THREE.Vector3(-5, -1, 10), new THREE.Vector3(5, 5, 16)), new THREE.Vector3())).not.toBeNull();
    }
    expect(hidden).toBeGreaterThan(100);
  });
  it('leaves out what is behind the player and what is too far for its size', () => {
    const e = looking(0, 0), m = new Model(box(1), new THREE.Material(), 4, { until: 40 }).add(0, 10).add(0, -10).add(0, 80), out: THREE.Object3D[] = [];
    m.gather(e, out);
    expect([m.drawn, m.skipped, out.length]).toEqual([1, 2, 1]);
    e.cull = false; m.gather(e, []); expect(m.drawn).toBe(3);
  });
  it('spends fewer triangles on what is far away', () => {
    const e = looking(0, 0), at = (y: number): number => new Model(box(1), new THREE.Material(), 1, { coarse: [{ cell: 0.2, from: 15 }] }).add(0, y).gather(e, []);
    expect(at(30)).toBeLessThan(at(5) * 0.5);
    e.lod = false; expect(at(30)).toBe(at(5));
  });
  it('simplifies without changing the outer measures much', () => {
    const g = box(2), s = simplify(g, 0.3); s.computeBoundingBox();
    expect(triangles(s)).toBeLessThan(triangles(g) / 3); expect(s.boundingBox!.max.x).toBeCloseTo(1, 1);
  });
});

describe('Pace', () => {
  const run = (p: Pace, seconds: number, ms: (p: Pace) => number): void => { for (let t = 0; t < seconds * 1000; ) { const d = ms(p); p.frame(d); t += d; } };
  it('trades sharpness for fluidity where that helps, and takes it back', () => {
    const p = new Pace(); run(p, 20, (q) => 40 * q.ease * q.ease); expect(p.ease).toBeLessThan(0.8);
    run(p, 30, () => 7); expect(p.ease).toBe(1);
  });
  it('keeps the picture sharp when something else is slow', () => { const p = new Pace(); run(p, 40, () => 33); expect(p.ease).toBeGreaterThan(0.95); });
});
