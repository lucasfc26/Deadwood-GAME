import * as THREE from 'three';
import { Screen } from './screen';
import { simplify, triangles } from './simplify';

/** What the camera can see, and how sharply. */
export class Eye {
  readonly pos = new THREE.Vector3();
  private readonly planes = Array.from({ length: 5 }, () => new THREE.Vector4());
  /** Multiplies every distance at which something gets coarser or disappears. */
  reach = 1;
  cull = true;
  /** What walls hide. */
  readonly screen = new Screen();
  lod = true;

  set(vp: THREE.Matrix4, eye: THREE.Vector3): void {
    this.pos.copy(eye);
    const m = vp.elements, row = (i: number): [number, number, number, number] => [m[i]!, m[i + 4]!, m[i + 8]!, m[i + 12]!];
    const w = row(3), x = row(0), y = row(1);
    // left, right, bottom, top and what is behind; the far end is a matter of size, below
    [[w, x, 1], [w, x, -1], [w, y, 1], [w, y, -1], [w, [0, 0, 0, 0], 1]].forEach(([a, b, k], i) => {
      const p = this.planes[i]!, A = a as number[], B = b as number[], s = k as number;
      p.set(A[0]! + B[0]! * s, A[1]! + B[1]! * s, A[2]! + B[2]! * s, A[3]! + B[3]! * s);
      p.multiplyScalar(1 / Math.hypot(p.x, p.y, p.z));
    });
  }
  sees(x: number, y: number, z: number, r: number): boolean {
    if (!this.cull) return true;
    for (const p of this.planes) if (p.x * x + p.y * y + p.z * z + p.w < -r) return false;
    return true;
  }
  /** Tighter test for things as large as houses: is the whole box outside one of the planes? */
  seesBox(b: THREE.Box3): boolean {
    if (!this.cull) return true;
    for (const p of this.planes) if (p.x * (p.x > 0 ? b.max.x : b.min.x) + p.y * (p.y > 0 ? b.max.y : b.min.y) + p.z * (p.z > 0 ? b.max.z : b.min.z) + p.w < 0) return false;
    return true;
  }
}

interface Detail { geometry: THREE.InstancedBufferGeometry; at: THREE.InstancedBufferAttribute; size: THREE.InstancedBufferAttribute; mesh: THREE.Mesh; upTo: number; tris: number; sent: number; sum: number }
/** The same vertices with a list of places of its own. */
function placed(g: THREE.InstancedBufferGeometry, n: number): Pick<Detail, 'geometry' | 'at' | 'size'> {
  const o = new THREE.InstancedBufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) o.setAttribute(k, a);
  o.setIndex(g.getIndex()); for (const q of g.groups) o.addGroup(q.start, q.count, q.materialIndex);
  o.boundingSphere = g.boundingSphere;
  const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), size = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1);
  at.setUsage(THREE.DynamicDrawUsage); size.setUsage(THREE.DynamicDrawUsage);
  o.setAttribute('aAt', at); o.setAttribute('aSize', size); o.instanceCount = 0;
  return { geometry: o, at, size };
}

export interface ModelOptions {
  /** Cells of the coarser versions and the distances from which they serve. */
  coarse?: { cell: number; from: number }[];
  /** Beyond this it is not drawn at all. */
  until?: number;
  when?: () => boolean;
  /** Stands in the open: houses and the walls of a room can hide it. */
  outside?: boolean;
}
interface Item { x: number; y: number; z: number; turn: number; scale: number; when: (() => boolean) | null }

/** One shape and all the places it stands in. Only what is in view reaches the graphics card, in the detail its distance deserves. */
export class Model {
  private readonly details: Detail[] = [];
  private items: Item[] = [];
  private readonly box: THREE.Box3;
  private readonly radius: number;
  private readonly middle = new THREE.Vector3();
  private readonly room: number;
  private readonly until: number;
  private readonly outside: boolean;
  private readonly own: THREE.InstancedBufferGeometry[] = [];
  private readonly when: (() => boolean) | null;
  /** Nearest one in view, for drawing from front to back. */
  nearest = Infinity;
  drawn = 0;
  skipped = 0;

  constructor(readonly source: THREE.InstancedBufferGeometry, materials: THREE.Material | THREE.Material[], max: number, o: ModelOptions = {}) {
    this.room = max; this.until = o.until ?? Infinity; this.outside = o.outside ?? false; this.when = o.when ?? null;
    this.box = (source.boundingBox ?? new THREE.Box3().setFromBufferAttribute(source.getAttribute('position') as THREE.BufferAttribute)).clone();
    this.box.getCenter(this.middle); this.radius = this.box.getSize(new THREE.Vector3()).length() / 2;
    const list = Array.isArray(materials) ? materials : [materials], coarse = (o.coarse ?? []).filter((c) => c.from < this.until);
    let last = source;
    for (let i = 0; i <= coarse.length; i++) {
      const c = i > 0 ? coarse[i - 1] : undefined;
      if (c) { const g = simplify(source, c.cell); if (triangles(g) > triangles(last) * 0.85) { g.dispose(); this.details.at(-1)!.upTo = coarse[i]?.from ?? Infinity; continue; } last = g; this.own.push(g); }
      const p = placed(last, max), mesh = new THREE.Mesh(p.geometry, last.groups.length > 1 && list.length > 1 ? list : list[0]);
      mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      this.details.push({ ...p, mesh, upTo: coarse[i]?.from ?? Infinity, tris: triangles(last), sent: -1, sum: 0 });
    }
  }
  /** `x`, `y`: place on the map; `z`: height. */
  add(x = 0, y = 0, z = 0, turn = 0, when: (() => boolean) | null = null, scale = 1): this { if (this.items.length < this.room) this.items.push({ x, y: z, z: y, turn, scale, when }); return this; }
  clear(): void { this.items.length = 0; for (const d of this.details) d.sent = -1; }

  /** Picks what to draw. `out` receives the meshes. */
  gather(eye: Eye, out: THREE.Object3D[]): number {
    const { details, middle: m } = this, single = this.room === 1;
    let tris = 0;
    this.nearest = Infinity; this.drawn = this.skipped = 0;
    for (const d of details) d.geometry.instanceCount = d.sum = 0;
    if (this.when && !this.when()) { this.skipped = this.items.length; return 0; }
    for (let j = 0; j < this.items.length; j++) {
      const q = this.items[j]!;
      const c = Math.cos(q.turn), s = Math.sin(q.turn), k = q.scale, x = q.x + (c * m.x + s * m.z) * k, y = q.y + m.y * k, z = q.z + (c * m.z - s * m.x) * k, r = this.radius * k;
      const still = single && q.turn === 0 && q.x === 0 && q.y === 0 && q.z === 0;
      const dist = still ? this.box.distanceToPoint(eye.pos) : Math.max(0, Math.hypot(x - eye.pos.x, y - eye.pos.y, z - eye.pos.z) - r);
      if ((eye.cull && dist > this.until * eye.reach) || (q.when && !q.when()) || !(still ? eye.seesBox(this.box) : eye.sees(x, y, z, r)) || (eye.cull && this.outside && eye.screen.hides(x, z, y, r))) { this.skipped++; continue; }
      let i = 0;
      if (eye.lod) while (i < details.length - 1 && dist > details[i]!.upTo * eye.reach) i++;
      const d = details[i]!, n = d.geometry.instanceCount++;
      d.at.setXYZW(n, q.x, q.y, q.z, q.turn); d.size.setX(n, k); d.sum = (d.sum * 31 + j + 1) | 0;
      this.drawn++; tris += d.tris; this.nearest = Math.min(this.nearest, dist);
    }
    for (const d of details) {
      const n = d.geometry.instanceCount;
      if (n === 0) continue;
      // what stood in view a moment ago is already on the card
      if (d.sum !== d.sent) { d.sent = d.sum; d.at.clearUpdateRanges(); d.at.addUpdateRange(0, n * 4); d.at.needsUpdate = true; d.size.clearUpdateRanges(); d.size.addUpdateRange(0, n); d.size.needsUpdate = true; }
      out.push(d.mesh);
    }
    return tris;
  }

  /** After somebody else asked for everything: the next question starts from nothing. */
  forget(): void { for (const d of this.details) d.sent = -1; }
  /** Frees the places but not the shape, which belongs to another. */
  release(): void { for (const d of this.details) d.geometry.dispose(); for (const g of this.own) g.dispose(); }
  dispose(): void { for (const d of this.details) d.geometry.dispose(); for (const g of this.own) g.dispose(); this.source.dispose(); }
}
