import * as THREE from 'three';

/**
 * A lighter version of a mesh for when it is far away: vertices that share a cell of the grid, and roughly a direction,
 * become one, and triangles that collapse are dropped. Decals (the second group) are kept as they are: they are flat
 * already, and lettering would not survive.
 */
export function simplify(source: THREE.InstancedBufferGeometry, cell: number, byDirection = true): THREE.InstancedBufferGeometry {
  const pos = source.getAttribute('position'), nor = source.getAttribute('normal'), idx = source.getIndex();
  if (!idx) throw new Error('simplify needs an index');
  const names = Object.keys(source.attributes), n = pos.count;
  const solid = source.groups.length > 1 ? (source.groups[0]?.count ?? idx.count) : idx.count;
  const cells = new Map<number, number>(), to = new Int32Array(n).fill(-1), from: number[] = [];
  const sum: number[] = [], hits: number[] = [];
  const box = source.boundingBox ?? new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute), { min, max } = box;
  const nx = Math.ceil((max.x - min.x) / cell) + 1, ny = Math.ceil((max.y - min.y) / cell) + 1;
  const merge = (v: number): number => {
    let t = to[v] as number;
    if (t >= 0) return t;
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    let side = 0;
    if (byDirection) {
      const a = nor.getX(v), b = nor.getY(v), c = nor.getZ(v), A = Math.abs(a), B = Math.abs(b), C = Math.abs(c);
      side = A >= B && A >= C ? (a > 0 ? 0 : 1) : B >= C ? (b > 0 ? 2 : 3) : c > 0 ? 4 : 5;
    }
    const key = ((Math.round((z - min.z) / cell) * ny + Math.round((y - min.y) / cell)) * nx + Math.round((x - min.x) / cell)) * 6 + side;
    const found = cells.get(key);
    if (found === undefined) { t = from.length; cells.set(key, t); from.push(v); sum.push(x, y, z); hits.push(1); } else {
      t = found; sum[t * 3]! += x; sum[t * 3 + 1]! += y; sum[t * 3 + 2]! += z; hits[t]!++;
    }
    to[v] = t;
    return t;
  };
  const out: number[] = [], seen = new Set<number>(), late: number[] = [];
  for (let i = 0; i < solid; i++) merge(idx.getX(i));
  const base = from.length;
  for (let i = 0; i < solid; i += 3) {
    const a = to[idx.getX(i)] as number, b = to[idx.getX(i + 1)] as number, c = to[idx.getX(i + 2)] as number;
    if (a === b || b === c || a === c) continue;
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c), key = (lo * base + (a + b + c - lo - hi)) * base + hi;
    if (seen.has(key)) continue;
    seen.add(key); out.push(a, b, c);
  }
  const keep = new Map<number, number>();
  for (let i = solid; i < idx.count; i++) { const v = idx.getX(i); let t = keep.get(v); if (t === undefined) { t = from.length; keep.set(v, t); from.push(v); } late.push(t); }
  const g = new THREE.InstancedBufferGeometry(), m = from.length;
  for (const name of names) {
    const a = source.getAttribute(name) as THREE.BufferAttribute, s = a.itemSize, src = a.array, dst = new (src.constructor as new (k: number) => typeof src)(m * s);
    for (let i = 0; i < m; i++) for (let k = 0; k < s; k++) dst[i * s + k] = src[(from[i] as number) * s + k] as number;
    if (name === 'position') for (let i = 0; i < base * 3; i++) dst[i] = (sum[i] as number) / (hits[(i / 3) | 0] as number);
    g.setAttribute(name, new THREE.BufferAttribute(dst, s, a.normalized));
  }
  const all = [...out, ...late];
  g.setIndex(new THREE.BufferAttribute(m > 65535 ? new Uint32Array(all) : new Uint16Array(all), 1));
  if (late.length > 0) { g.addGroup(0, out.length, 0); g.addGroup(out.length, late.length, 1); }
  g.boundingBox = box.clone();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  g.instanceCount = 1;
  return g;
}
export const triangles = (g: THREE.BufferGeometry): number => (g.getIndex()?.count ?? 0) / 3;
