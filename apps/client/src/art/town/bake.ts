import * as THREE from 'three';
import { type Level, type LightSource, type Prop, type TownMap } from '@deadwood/shared';
import type { ArtPiece, TownArt } from '../../contracts';
import { PageSet } from '../atlas/pages';
import { buildExterior, type Exterior } from '../buildings/exterior';
import { planBuildings } from '../buildings/plan';
import type { Engine } from '../engine/engine';
import { Slicer } from '../engine/scheduler';
import { Rand, hashString } from '../geometry/builder';
import { DISPLAY, Decals } from '../materials/decals';
import { PropLibrary, propMatrix, propModel } from '../props';
import { Ground, type Caster } from '../terrain/ground';
import { paintMinimap } from '../terrain/minimap';
import { Furnisher } from './furnish';
import { EdgeLibrary, bakeRooms } from './rooms';
import { aliasOpenDoors, bakeShell, hiddenByShell } from './shell';
import { SpriteBatch } from './sprites';

export interface TownStats { ms: number; worstSliceMs: number; mpx: number; pieces: number; frames: number; steps: Record<string, number>; area: Record<string, number> }
export interface TownOptions { scale?: number; onStats?: (s: TownStats) => void }
const MAP_SCALE = 12;

/** Bakes a whole town. The work is sliced: the page keeps running while it happens. */
export async function bakeTownArt(engine: Engine, map: TownMap, onProgress: (f: number) => void, opts: TownOptions = {}): Promise<TownArt> {
  const t0 = performance.now(), slice = new Slicer(12), steps: Record<string, number> = {};
  let mark = t0; const lap = (name: string): void => { const n = performance.now(); steps[name] = Math.round(n - mark); mark = n; };
  await document.fonts.load(`64px ${DISPLAY}`).catch(() => undefined); slice.rest();
  const decals = new Decals(map.buildings.map((b) => ({ id: b.id, name: b.name, kind: b.kind })));
  const sheet = new THREE.CanvasTexture(decals.canvas);
  sheet.generateMipmaps = true; sheet.minFilter = THREE.LinearMipmapLinearFilter; sheet.anisotropy = Math.min(8, engine.maxAniso);
  const before = engine.decal.value;
  engine.decal.value = sheet;
  lap('decals');
  await slice.tick();

  const scale = opts.scale ?? (window.devicePixelRatio > 1.2 ? 1.0625 : 1), pages = new PageSet(), batch = new SpriteBatch(engine, pages, scale), lib = new PropLibrary(decals), edges = new EdgeLibrary(engine, batch);
  const plans = planBuildings(map), byId = new Map(plans.map((p) => [p.building.id, p])), fur = new Furnisher(engine, batch, lib, pages, map, byId);
  const ground: ArtPiece[] = [], rest: ArtPiece[] = [], exteriors: Exterior[] = [], casters: Caster[] = [];
  const caster = (g: THREE.InstancedBufferGeometry, m?: THREE.Matrix4): Caster => {
    const mesh = engine.mesh(g); if (m) { mesh.matrix.copy(m); mesh.matrixWorld.copy(m); }
    if (!g.boundingBox) g.computeBoundingBox();
    const b = (g.boundingBox as THREE.Box3).clone(); if (m) b.applyMatrix4(m);
    return { mesh, x0: b.min.x, x1: b.max.x, y0: b.min.z, y1: b.max.z };
  };
  const terrain = new Ground(engine, batch, map);
  try {
    lap('paint');
    await slice.tick();
    await terrain.warmUp(); slice.rest();
    lap('compile');
    for (const [i, p] of plans.entries()) {
      const e = buildExterior(p, decals); exteriors.push(e);
      for (const g of [e.shell, ...e.posts.map((q) => q.geometry), ...e.doors.map((q) => q.geometry)]) casters.push(caster(g));
      onProgress(0.02 + (0.08 * i) / plans.length);
      await slice.tick();
    }
    lap('exteriors');
    const outside: Prop[] = [], inside = new Map<string, Prop[]>();
    for (const q of map.props) { const p = fur.indoors(q); if (!p) { outside.push(q); continue; } const k = `${p.building.id}:${q.level}`, l = inside.get(k); if (l) l.push(q); else inside.set(k, [q]); }
    const m = new THREE.Matrix4();
    for (const q of outside) { if (q.kind !== 'tumbleweed') casters.push(caster(lib.get(q.kind, fur.look(q, null)).geometry, propMatrix(q.x, q.y, 0, q.rot, m))); await slice.tick(); }
    lap('models');
    const it = terrain.bake(casters, ground, (f) => onProgress(0.12 + 0.36 * f));
    while (!it.next().done) await slice.tick();
    lap('ground');
    const lights = map.lights, lightNear = (q: Prop): LightSource | null => lights.find((l) => l.level === q.level && Math.hypot(l.x - q.x, l.y - q.y) < 0.5) ?? null;
    const hung = new Map<string, Prop[]>(), standing: Prop[] = [];
    for (const q of outside) { const id = q.kind === 'lantern' ? plans.find((p) => q.x > p.x0 - 0.45 && q.x < p.x1 + 0.45 && q.y > p.y0 - 0.45 && q.y < p.y1 + 0.45)?.building.id : undefined; if (!id) standing.push(q); else { const l = hung.get(id); if (l) l.push(q); else hung.set(id, [q]); } }
    const shells: ArtPiece[][] = [];
    for (const [i, p] of plans.entries()) {
      const e = exteriors[i] as Exterior, list = bakeShell(engine, batch, p, e, decals, (hung.get(p.building.id) ?? []).map((q) => ({ geometry: lib.get(q.kind, fur.look(q, null)).geometry, matrix: propMatrix(q.x, q.y, 0, q.rot), x: q.x, y: q.y }))); shells.push(list);
      for (const q of hung.get(p.building.id) ?? []) { const h = propModel(q.kind).halo?.[0]; fur.facadeHalo(q, p.building.id, lightNear(q)?.color, hiddenByShell(e.shell, new THREE.Vector3(q.x, h?.y ?? 1.8, q.y)), rest); }
      onProgress(0.5 + (0.12 * i) / plans.length);
      await slice.tick();
    }
    lap('shells');
    for (const [i, q] of standing.entries()) { fur.place(q, rest, lightNear(q)); if (i % 40 === 0) onProgress(0.62 + (0.1 * i) / standing.length); await slice.tick(); }
    surroundings(map, fur, ground, rest);
    lap('props');
    for (const [i, p] of plans.entries()) for (let level = 0; level < p.building.storeys; level++) {
      const mine = inside.get(`${p.building.id}:${level}`) ?? [];
      const rooms = bakeRooms(engine, batch, edges, lib, decals, map, p, level as Level, mine, rest);
      while (!rooms.next().done) await slice.tick();
      for (const q of mine) { fur.place(q, rest, lightNear(q)); await slice.tick(); }
      for (const i of map.interactables) if (i.kind === 'ring_bell' && i.buildingId === p.building.id && i.level === level) fur.place({ id: `rope_${i.id}`, kind: 'bell_rope', x: i.x, y: i.y, level: i.level, rot: 0, variant: 0, solid: null, opaque: false, buildingId: i.buildingId }, rest, null);
      onProgress(0.72 + (0.24 * i) / plans.length);
    }
    lap('rooms');
    batch.flush();
    await slice.tick();
    for (const [i, p] of plans.entries()) rest.push(...(shells[i] as ArtPiece[]), ...aliasOpenDoors(pages, p, shells[i] as ArtPiece[]));
    const canvases = await pages.finish(() => slice.tick());
    onProgress(0.98);
    await slice.tick();
    const minimap = await paintMinimap(map, MAP_SCALE, () => slice.tick());
    lap('finish');
    onProgress(1);
    const pieces = [...ground, ...rest];
    const area: Record<string, number> = {}, seen = new Set<string>();
    if (opts.onStats) for (const [k, q] of Object.entries(pages.frames)) { const at = `${q.page}.${q.x}.${q.y}`; if (seen.has(at)) continue; seen.add(at); const n = k.startsWith('g.') ? 'ground' : /^e\./.test(k) ? 'edges' : /^o\./.test(k) ? 'propsOut' : /^i\./.test(k) ? 'propsIn' : /\.\d\.f\d/.test(k) ? 'floors' : /\.\d\.w\d/.test(k) ? 'walls' : /halo|pane/.test(k) ? 'glow' : 'shells'; area[n] = (area[n] ?? 0) + (q.w * q.h) / 1e6; }
    opts.onStats?.({ area, ms: performance.now() - t0, worstSliceMs: slice.worst, mpx: canvases.reduce((a, c) => a + c.width * c.height, 0) / 1e6, pieces: pieces.length, frames: Object.keys(pages.frames).length, steps });
    return { pages: canvases, frames: pages.frames, scale, pieces, minimap, mapScale: MAP_SCALE };
  } finally {
    for (const e of exteriors) { e.shell.dispose(); for (const q of e.posts) q.geometry.dispose(); for (const q of e.doors) q.geometry.dispose(); }
    terrain.dispose(); lib.dispose(); edges.dispose(); batch.dispose();
    engine.decal.value = before; sheet.dispose(); decals.canvas.width = decals.canvas.height = 1;
  }
}

/** Rocks and plants of the desert beyond the map, made of sprites the town already uses. */
function surroundings(map: TownMap, fur: Furnisher, ground: ArtPiece[], out: ArtPiece[]): void {
  const r = new Rand(hashString(`${map.seed}~wild`)), { width: W, height: H } = map, stock = map.props.filter((p) => p.level === 0 && !p.buildingId && ['rock', 'rock_big', 'cactus', 'cactus_small', 'bush', 'dead_tree', 'skull'].includes(p.kind));
  if (stock.length === 0) return;
  for (let i = 0; i < 420; i++) {
    const x = r.range(-22, W + 22), y = r.range(-22, H + 22), far = Math.max(-x, -y, x - W, y - H), src = r.pick(stock);
    if (far < 0.8 || onTrack(map, x, y)) continue;
    const size = { rock: 0.55, rock_big: 1.15, cactus: 0.42, cactus_small: 0.26, bush: 0.42, dead_tree: 0.34, skull: 0.24 }[src.kind as string] ?? 0.4;
    ground.push({ frame: fur.shadow(size), x, y, z: 0, level: 0, layer: 'ground', visibility: 'always', buildingId: null, depth: 0 });
    fur.place({ ...src, id: `wild_${i}`, x, y }, out, null);
  }
}
/** Roads and rails leave the map in a straight line; nothing grows on them. */
function onTrack(map: TownMap, x: number, y: number): boolean {
  const { width: W, height: H } = map;
  for (let o = -2; o <= 2; o++) { const cx = Math.max(0, Math.min(W - 1, Math.floor(x + o))), cy = Math.max(0, Math.min(H - 1, Math.floor(y))), dx = Math.max(0, Math.min(W - 1, Math.floor(x))), dy = Math.max(0, Math.min(H - 1, Math.floor(y + o))); for (const t of [map.terrain[cy * W + cx], map.terrain[dy * W + dx]]) if (t === 7 || t === 2) return true; }
  return false;
}
