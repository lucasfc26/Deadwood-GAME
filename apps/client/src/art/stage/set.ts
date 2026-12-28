import * as THREE from 'three';
import { STOREY, type Building, type Door, type PlaceKind, type PropKind, type TownMap } from '@deadwood/shared';
import { generateTown } from '@deadwood/game-core';
import { buildExterior } from '../buildings/exterior';
import type { BuildingPlan, Opening } from '../buildings/plan';
import type { Engine } from '../engine/engine';
import type { LightPreset } from '../engine/light';
import type { Slicer } from '../engine/scheduler';
import { Builder, surf } from '../geometry/builder';
import { DISPLAY, Decals } from '../materials/decals';
import { TEX } from '../materials/layers';
import { PropLibrary, propModel } from '../props';
import { iron, lanternBody, picture, wood } from '../props/kit';
import { GroundPlane } from '../terrain/ground';
import { TERRAIN_ID as ID } from '../terrain/paint';
import { buildScatter } from '../terrain/scatter';

/** The film set: a street that runs away from the camera (towards -z) and ends at the church, under the setting sun. */
export const SET = { w: 48, h: 52, mid: 24, half: 5 } as const;
export const SUN = new THREE.Vector3(-0.16, 0.115, -1).normalize();
export const STREET_LIGHT: LightPreset = {
  keyDir: [-0.5, 0.5, -0.72], key: [4.6, 2.6, 1.15], zenith: [0.5, 0.44, 0.82], horizonLeft: [1.35, 0.78, 0.5], horizonRight: [0.92, 0.6, 0.66],
  fillDir: [0.3, 0.35, 1], fill: [0.62, 0.42, 0.44], bounce: [0.7, 0.38, 0.2], rim: [1.7, 0.95, 0.5], exposure: 0.74, soft: 0.06, ambientFloor: 0.2,
};
/** The sun burns their outline while a big soft reflector next to the camera keeps the faces readable. */
export const CAST_LIGHT: LightPreset = {
  keyDir: [-0.72, 0.62, 0.08], key: [4.3, 2.65, 1.35], zenith: [0.5, 0.46, 0.74], horizonLeft: [1.3, 0.86, 0.6], horizonRight: [0.9, 0.64, 0.68],
  fillDir: [0.25, 0.3, 1], fill: [1.15, 0.86, 0.76], bounce: [0.6, 0.35, 0.2], rim: [3.0, 1.75, 0.9], exposure: 0.74, soft: 0.025, ambientFloor: 0.26,
};

interface Lot { kind: PlaceKind; side: 'left' | 'right' | 'end'; near: number; width: number; depth: number; storeys: 1 | 2; style: Door['style']; variant?: number }
const LOTS: readonly Lot[] = [
  { kind: 'saloon', side: 'left', near: 38, width: 10, depth: 8, storeys: 2, style: 'batwing' },
  { kind: 'sheriff_office', side: 'left', near: 26.6, width: 7, depth: 7, storeys: 1, style: 'wood' },
  { kind: 'residence', side: 'left', near: 18, width: 6, depth: 6, storeys: 1, style: 'wood' },
  { kind: 'hotel', side: 'right', near: 33.4, width: 9, depth: 8, storeys: 2, style: 'wood' },
  { kind: 'bank', side: 'right', near: 23, width: 7, depth: 7, storeys: 1, style: 'double' },
  { kind: 'clinic', side: 'right', near: 14.6, width: 6, depth: 6, storeys: 1, style: 'wood' },
  { kind: 'church', side: 'end', near: 8, width: 7, depth: 7, storeys: 1, style: 'double' },
];
const PROPS: readonly [PropKind, number, number, number, number][] = [
  // kind, x from the middle, z, quarter turns, variant
  ['barrel', 4.15, 32.7, 0, 0], ['barrel', 4.0, 31.9, 0, 1], ['crate', 4.3, 33.8, 1, 2], ['hay', 3.9, 29.6, 1, 0], ['horse', 3.0, 26.6, 1, 1], ['hitching_post', 3.75, 27.6, 1, 0], ['trough', 3.7, 25.4, 1, 0],
  ['lamp_post', -3.6, 29.4, 3, 0], ['lamp_post', 3.55, 22.2, 1, 0], ['lamp_post', -3.6, 17.4, 3, 0], ['wagon', -2.7, 22.6, 0, 1], ['trough', -3.7, 31.4, 3, 0],
  ['cart', 2.6, 16.4, 2, 0], ['barrel', -4.2, 27.2, 0, 2], ['bench', 4.75, 30.7, 1, 0], ['crate', -4.3, 34, 0, 1], ['cactus', 5.6, 34.7, 0, 1], ['cactus_small', 3.2, 34.6, 0, 0], ['rock', 4.6, 35.6, 0, 2],
  ['tree', -5.4, 9.6, 0, 1], ['dead_tree', 6.2, 8.4, 0, 1], ['rock_big', 9.4, 5, 0, 1], ['rock_big', -9.5, 4, 1, 3], ['cactus', -7, 6, 0, 2], ['bush', 4.2, 9.2, 0, 1], ['skull', 1.9, 34.9, 0, 0],
];

function plan(lot: Lot, name: string, variant: number): { plan: BuildingPlan; matrix: THREE.Matrix4 } {
  const front = lot.side === 'left' ? 'E' : 'S', [w, h] = front === 'E' ? [lot.depth, lot.width] : [lot.width, lot.depth];
  const id = `set_${lot.kind}`, building: Building = { id, kind: lot.kind, name, rect: { x: 0, y: 0, w, h }, storeys: lot.storeys, front, rooms: [], variant };
  const faces: BuildingPlan['faces'] = { S: [], E: [], N: [], W: [] }, door = Math.floor(lot.width / 2);
  const open = (u: number, level: 0 | 1): Opening => ({ u, level, type: 'window', window: { id: `${id}w${u}${level}`, buildingId: id, x: 0, y: 0, side: 'N', level } });
  for (let level = 0; level < lot.storeys; level++) {
    const f = faces[front], l = level as 0 | 1;
    for (let u = 1; u < lot.width - 1; u++) {
      if (u === door && level === 0) f.push({ u, level: 0, type: 'door', door: { id: `${id}d`, buildingId: id, x: 0, y: 0, side: 'N', level: 0, kind: 'main', style: lot.style } });
      else if ((u - door) % 2 === 0) f.push(open(u, l));
    }
    for (let u = 1; u < lot.depth - 1; u += 2) faces[front === 'E' ? 'S' : 'E'].push(open(u, l));
  }
  const m = new THREE.Matrix4(), { mid, half } = SET;
  if (lot.side === 'left') m.makeTranslation(mid - half - w, 0, lot.near - h);
  // a south front turned to look across the street; its east wall then faces the camera
  else if (lot.side === 'right') m.makeRotationY(-Math.PI / 2).setPosition(mid + half + h, 0, lot.near - w);
  else m.makeTranslation(mid - w / 2 + 0.7, 0, lot.near - h);
  return { plan: { building, x0: 0, y0: 0, x1: w, y1: h, faces, inner: [] }, matrix: m };
}

/** Just enough of a town for the ground painter: a road between two boardwalks. */
function groundMap(seed: string): TownMap {
  const { w, h, mid, half } = SET, terrain = new Uint8Array(w * h), empty = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.abs(x + 0.5 - mid), walk = d > half - 1 && d < half && y > 8 && y < 38;
    terrain[y * w + x] = (walk ? ID.boardwalk : d < half - 1.6 && y > 8 ? ID.road : d < half + 2 ? ID.dirt : y % 11 > 6 && d > 9 ? ID.grass : ID.sand);
  }
  const c = { x: mid, y: 30 };
  return { seed, width: w, height: h, terrain, floors: [empty, empty], buildings: [], walls: [], doors: [], windows: [], props: [], interactables: [], lights: [], stairs: [], areas: [], spawns: [], plaza: c, trial: { center: c, seats: [], stand: c, cells: [] }, lore: { townName: '', founded: 1870, story: { key: '', params: {} }, mayor: '', newspaper: '' } };
}

export interface Swinger { mesh: THREE.Mesh; x: number; y: number; z: number; axis: 'x' | 'z'; amp: number; speed: number; phase: number }
export interface StreetSet { solid: THREE.Mesh[]; glows: THREE.Mesh; swingers: Swinger[]; ground: GroundPlane; tumbleweed: THREE.Mesh; box: THREE.Box3; dispose(): void }

export async function buildSet(engine: Engine, slicer: Slicer): Promise<StreetSet> {
  await document.fonts.load(`64px ${DISPLAY}`).catch(() => undefined);
  slicer.rest();
  // Names and paint come from a freshly generated town, so no two visits look the same.
  const town = generateTown(`menu-${Math.floor(Math.random() * 1e6)}`);
  await slicer.tick();
  const pick = (k: PlaceKind): Building | undefined => town.buildings.find((b) => b.kind === k);
  const decals = new Decals(LOTS.map((l) => ({ id: `set_${l.kind}`, name: pick(l.kind)?.name ?? '', kind: l.kind })));
  const sheet = new THREE.CanvasTexture(decals.canvas);
  sheet.generateMipmaps = true; sheet.minFilter = THREE.LinearMipmapLinearFilter; sheet.anisotropy = Math.min(8, engine.maxAniso);
  engine.decal.value = sheet;
  await slicer.tick();
  const solid: THREE.Mesh[] = [], own: THREE.BufferGeometry[] = [], lib = new PropLibrary(decals);
  const put = (g: THREE.InstancedBufferGeometry, m: THREE.Matrix4): THREE.Mesh => { const o = engine.mesh(g); o.matrix.copy(m); o.matrixWorld.copy(m); return o; };
  const glow = new Builder(false, 5);
  /** Additive card; radial unless `flat`. */
  const card = (p: THREE.Vector3, ax: THREE.Vector3, ay: THREE.Vector3, c: number, k: number, flat = false): void => {
    const q = (i: number, j: number): [number, number, number] => [p.x + ax.x * i + ay.x * j, p.y + ax.y * i + ay.y * j, p.z + ax.z * i + ay.z * j];
    glow.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), surf(c, TEX.decal, { spec: flat ? 0 : 1, gloss: k }), [-1, -1, 1, 1]);
  };
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  const halo = (p: THREE.Vector3, r: number, k: number): void => card(p, X.clone().multiplyScalar(r), Y.clone().multiplyScalar(r), 0xffa848, k);

  for (const [i, lot] of LOTS.entries()) {
    const b = pick(lot.kind), { plan: p, matrix } = plan(lot, b?.name ?? '', (b?.variant ?? 0) + i), e = buildExterior(p, decals);
    for (const g of [e.shell, ...e.posts.map((q) => q.geometry), ...e.doors.map((q) => q.geometry)]) { own.push(g); solid.push(put(g, matrix)); }
    for (const q of e.panes) {
      if ((q.x * 7 + q.y * 3 + i) % 3 < 0.9) continue; // someone is out
      const n = new THREE.Vector3(q.side === 'E' ? 1 : 0, 0, q.side === 'S' ? 1 : 0), across = new THREE.Vector3(n.z, 0, -n.x), at = new THREE.Vector3(q.x, q.z, q.y).addScaledVector(n, 0.05);
      const turn = (v: THREE.Vector3): THREE.Vector3 => v.transformDirection(matrix);
      card(at.clone().applyMatrix4(matrix), turn(across.clone()).multiplyScalar(q.w / 2), Y.clone().multiplyScalar(q.h / 2), 0xffa040, 0.34, true);
      card(at.applyMatrix4(matrix), turn(across).multiplyScalar(q.w * 1.5), Y.clone().multiplyScalar(q.h * 1.2), 0xff9a40, 0.2);
    }
    await slicer.tick();
  }
  const m = new THREE.Matrix4(), R = new THREE.Matrix4();
  for (const [kind, x, z, rot, v] of PROPS) {
    const g = lib.get(kind, lib.look(kind, v)).geometry;
    m.makeRotationY((-rot * Math.PI) / 2 + Math.sin(x * 9 + z) * 0.12).setPosition(SET.mid + x, 0, z);
    solid.push(put(g, m));
    for (const h of propModel(kind).halo ?? []) halo(new THREE.Vector3(h.x, h.y, h.z).applyMatrix4(m), h.r * 1.3, 0.5);
    await slicer.tick();
  }
  const map = groundMap('menu'), ground = new GroundPlane(engine, map);
  const scatter = buildScatter(map, null, 4, 0, SET.w - 4, SET.h, (_x, y) => y < 40);
  if (scatter) { own.push(scatter); solid.push(put(scatter, R.identity())); }
  await slicer.tick();

  // ---- things that hang and swing
  const swingers: Swinger[] = [];
  const hang = (x: number, y: number, z: number, amp: number, speed: number, axis: 'x' | 'z', build: (b: Builder) => void): void => {
    const b = new Builder(false, 31 + swingers.length); build(b);
    const g = b.build(); own.push(g);
    swingers.push({ mesh: engine.mesh(g), x, y, z, axis, amp, speed, phase: swingers.length * 1.7 });
  };
  const board = (icon: number, c: number) => (b: Builder): void => {
    for (const x of [-0.3, 0.3]) b.rod([x, 0, 0], [x, -0.2, 0], 0.012, 0.012, 6, iron(0x3b332e));
    b.box(0, -0.52, 0, 0.84, 0.64, 0.07, wood(c, 0.05), { grain: 'x', bevel: 0.03 });
    b.box(0, -0.52, 0, 0.9, 0.7, 0.045, wood(0xd9b878, 0.04), { bevel: 0.02 });
    picture(b, decals, `icon${icon}`, 0, -0.52, 0.04, 0.5, 0.5);
  };
  const bracket = (x: number, y: number, z: number, dir: 1 | -1): void => {
    const b = new Builder(false, 77), metal = iron(0x3b332e);
    b.beam([x, y, z], [x + dir * 1.15, y, z], 0.06, 0.06, metal); b.rod([x, y - 0.42, z], [x + dir * 0.75, y - 0.03, z], 0.018, 0.018, 6, metal); b.box(x, y - 0.2, z, 0.05, 0.62, 0.12, metal);
    const g = b.build(); own.push(g); solid.push(put(g, R.identity()));
  };
  const L = SET.mid - SET.half + 0.02, Q = SET.mid + SET.half - 0.02;
  bracket(L, 2.35, 26.9, 1); hang(L + 0.66, 2.32, 26.9, 5, 1.5, 'x', board(4, 0x4d6180));
  bracket(Q, 2.35, 33.75, -1); hang(Q - 0.66, 2.32, 33.75, 6, 1.25, 'x', board(3, 0x6d3a2c));
  bracket(Q, 2.3, 23.4, -1); hang(Q - 0.66, 2.27, 23.4, 4, 1.7, 'x', board(2, 0x54705f));
  for (const [x, z] of [[L + 0.55, 36.2], [L + 0.55, 29.4], [Q - 0.55, 29], [Q - 0.55, 25.8]] as const) {
    hang(x, 2.2, z, 5, 1.9, 'z', (b) => { b.rod([0, 0, 0], [0, -0.16, 0], 0.01, 0.01, 5, iron(0x3b332e)); b.at(0, -0.46, 0, () => lanternBody(b, 1)); });
    halo(new THREE.Vector3(x, 1.86, z), 0.8, 0.5);
  }
  const tumbleweed = engine.mesh(lib.get('tumbleweed', 0).geometry);
  // veil of light in front of the sun
  const sunAt = SUN.clone().multiplyScalar(38).add(new THREE.Vector3(SET.mid, 1.4, 38));
  card(sunAt, X.clone().multiplyScalar(17), Y.clone().multiplyScalar(11), 0xff8a44, 0.24); card(sunAt, X.clone().multiplyScalar(6), Y.clone().multiplyScalar(5), 0xffb060, 0.22);
  const gg = glow.build(); own.push(gg);
  const glows = engine.mesh(gg, engine.glow); glows.renderOrder = 10;
  return {
    solid, glows, swingers, ground, tumbleweed, box: new THREE.Box3(new THREE.Vector3(SET.mid - 13, -0.05, 0), new THREE.Vector3(SET.mid + 13, STOREY * 2 + 1.2, 39)),
    dispose() { for (const g of own) g.dispose(); lib.dispose(); ground.dispose(); sheet.dispose(); decals.canvas.width = decals.canvas.height = 1; },
  };
}
