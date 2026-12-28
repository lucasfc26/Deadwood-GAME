/** Art lab: contact sheets for reviewing the bakes. `?view=chars|anims|...` picks the sheet; not shipped. */
import { Rng, ANIMS, BEARD_STYLES, BODY_TYPES, FACE_STYLES, HAIR_STYLES, type AnimId, type Appearance, type Facing } from '@deadwood/shared';
import { COSMETICS, DEFAULT_APPEARANCE, randomAppearance } from '@deadwood/game-data';
import { generateTown } from '@deadwood/game-core';
import { Engine } from './engine/engine';
import { Slicer } from './engine/scheduler';
import { bakeCharacterSheet } from './rig/bake';
import { bakePortraitCanvas } from './rig/portrait';
import { PROP_KINDS, type PropKind } from '@deadwood/shared';
import { PageSet } from './atlas/pages';
import { DAY, INTERIOR } from './engine/light';
import { Decals } from './materials/decals';
import { TEX } from './materials/layers';
import { Builder, surf } from './geometry/builder';
import * as THREE from 'three';
import { PropLibrary, propModel } from './props';
import { SpriteBatch } from './town/sprites';
import { bakeProp } from './town/props';
import { planBuildings } from './buildings/plan';
import { buildExterior } from './buildings/exterior';
import { bakeShell } from './town/shell';
import { EdgeLibrary, bakeRooms } from './town/rooms';
import { Furnisher } from './town/furnish';
import { bakeTownArt } from './town/bake';
import { STOREY, worldToScreen } from '@deadwood/shared';
import type { ArtPiece, BakedFrame, CharacterSheet } from '../contracts';

const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'chars';
const root = document.getElementById('root') as HTMLDivElement;
const logEl = document.getElementById('log') as HTMLDivElement;
const log = (s: string): void => { logEl.textContent += `${s}\n`; console.log(s); };
const W = Number(q.get('w') ?? 1600), H = Number(q.get('h') ?? 1000), Z = Number(q.get('z') ?? 1);
const c = document.createElement('canvas');
c.width = W; c.height = H;
root.append(c);
const g = c.getContext('2d') as CanvasRenderingContext2D;
g.imageSmoothingQuality = 'high'; if (q.get('near')) g.imageSmoothingEnabled = false;
g.fillStyle = q.get('bg') ?? '#c58b55';
g.fillRect(0, 0, W, H);

function drawChar(s: CharacterSheet, a: AnimId, f: Facing, i: number, x: number, y: number, z = Z): void {
  const r = s.frame(a, f, i), fr = s.frames[r.key];
  if (!fr) return;
  const k = z / s.scale;
  g.save(); g.translate(x, y); if (r.mirrored) g.scale(-1, 1);
  g.fillStyle = 'rgba(40,20,10,.28)'; g.beginPath(); g.ellipse(0, 0, 22 * z, 11 * z, 0, 0, 7); g.fill();
  g.drawImage(s.pages[fr.page] as HTMLCanvasElement, fr.x, fr.y, fr.w, fr.h, -fr.ax * k, -fr.ay * k, fr.w * k, fr.h * k);
  g.restore();
}
const app = (o: Partial<Appearance>): Appearance => ({ ...DEFAULT_APPEARANCE, ...o });
const all = new Set(COSMETICS.map((d) => d.id));

async function fonts(): Promise<void> {
  const f = new FontFace('Deadwood Display', `url(${new URL('../ui/fonts/deadwood-display.ttf', import.meta.url).href})`);
  document.fonts.add(await f.load());
}
function makeDecals(e: Engine, d: Decals): void {
  const t = new THREE.CanvasTexture(d.canvas);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8;
  e.decal.value = t;
}
async function propsView(): Promise<void> {
  await fonts();
  const d = new Decals([{ id: 'a', name: 'Saloon Mula Manca', kind: 'saloon' }, { id: 'b', name: 'Banco Dourado', kind: 'bank' }]);
  if (view === 'decals') { g.fillStyle = '#7a5b40'; g.fillRect(0, 0, W, H); g.drawImage(d.canvas, 0, 0, W, W); return; }
  const e = new Engine({ bake: true });
  await e.warmUp('town');
  makeDecals(e, d);
  const scale = Number(q.get('scale') ?? 1.25), pages = new PageSet(), batch = new SpriteBatch(e, pages, scale), lib = new PropLibrary(d);
  const kinds = (q.get('list')?.split(',') ?? PROP_KINDS) as PropKind[], rots = (q.get('rots') ?? '0').split(',').map(Number), vars = Number(q.get('vars') ?? 1);
  const sl = new Slicer(), t = performance.now();
  const out: { name: string; frames: BakedFrame[]; w: number; h: number; keys: string[] }[] = [];
  let tri = 0;
  for (const k of kinds) for (let v = 0; v < Math.min(vars, propModel(k).variants); v++) for (const r of rots) {
    const s = bakeProp(e, batch, lib, k, v, r, q.get('in') ? INTERIOR : DAY, '');
    tri += (lib.get(k, v).geometry.index?.count ?? 0) / 3;
    out.push({ name: k, frames: [], w: 0, h: 0, keys: s.pieces.map((p) => p.frames[0] as string) });
    await sl.tick();
  }
  batch.flush();
  log(`${out.length} props ${(performance.now() - t).toFixed(0)} ms, ${tri} tris, worst ${sl.worst.toFixed(0)} ms, flushes ${batch.flushes}`);
  const cv = await pages.finish();
  let x = 8, y = 8, row = 0;
  g.font = '11px sans-serif';
  for (const o of out) {
    const f = o.keys.map((k) => pages.frames[k] as BakedFrame), z = Z / scale;
    const l = Math.max(...f.map((b) => b.ax)) * z, r = Math.max(...f.map((b) => b.w - b.ax)) * z, u = Math.max(...f.map((b) => b.ay)) * z, dn = Math.max(...f.map((b) => b.h - b.ay)) * z;
    if (x + l + r + 10 > W) { x = 8; y += row + 16; row = 0; }
    for (const b of f) g.drawImage(cv[b.page] as HTMLCanvasElement, b.x, b.y, b.w, b.h, x + l - b.ax * z, y + u - b.ay * z, b.w * z, b.h * z);
    g.fillStyle = '#3a2417'; g.fillText(o.name, x, y + u + dn + 10);
    x += Math.max(l + r, g.measureText(o.name).width) + 10; row = Math.max(row, u + dn);
  }
  batch.dispose(); lib.dispose(); e.dispose();
}
/** Exteriors on their own: `seed, kinds, scale, z, open=1`. */
async function buildingsView(): Promise<void> {
  await fonts();
  const map = generateTown(q.get('seed') ?? 'a'), plans = planBuildings(map), kinds = q.get('kinds')?.split(',');
  const d = new Decals(map.buildings.map((b) => ({ id: b.id, name: b.name, kind: b.kind })));
  const e = new Engine({ bake: true });
  await e.warmUp('town');
  makeDecals(e, d); log(`decal sheet: ${d.room} px of height free`);
  const scale = Number(q.get('scale') ?? 1.25), pages = new PageSet(), batch = new SpriteBatch(e, pages, scale), sl = new Slicer(), t = performance.now();
  const sets: { p: (typeof plans)[number]; pieces: ArtPiece[] }[] = [];
  for (const p of plans) {
    if (kinds && !kinds.includes(p.building.kind)) continue;
    const t1 = performance.now(), ext = buildExterior(p, d), t2 = performance.now();
    const pieces = bakeShell(e, batch, p, ext, d);
    log(`${p.building.kind} v${p.building.variant} ${p.x1 - p.x0}x${p.y1 - p.y0} build ${(t2 - t1).toFixed(0)} bake ${(performance.now() - t2).toFixed(0)} tris ${(ext.shell.index?.count ?? 0) / 3}`);
    sets.push({ p, pieces }); ext.shell.dispose();
    await sl.tick();
  }
  batch.flush();
  log(`total ${(performance.now() - t).toFixed(0)} ms`);
  const cv = await pages.finish(); log(`pages ${cv.map((c) => `${c.width}x${c.height}`).join(' ')}`);
  { let area = 0, tall = 0; const l = Object.values(pages.frames); for (const f of l) { area += f.w * f.h; tall = Math.max(tall, f.h); } log(`frames ${l.length} area ${(area / 1e6).toFixed(1)} Mpx tallest ${tall}`); }
  let x = 8, y = 8, row = 0; const z = Z / scale;
  for (const { p, pieces } of sets) {
    const f = pieces.filter((k) => !(k.door && q.get('open'))).sort((a, b) => a.depth - b.depth).map((k) => ({ k, f: pages.frames[k.frame] as BakedFrame, sx: (k.x - k.y) * 64 * Z, sy: (k.x + k.y) * 32 * Z }));
    const l = Math.min(...f.map((b) => b.sx - b.f.ax * z)), r = Math.max(...f.map((b) => b.sx + (b.f.w - b.f.ax) * z)), u = Math.min(...f.map((b) => b.sy - b.f.ay * z)), dn = Math.max(...f.map((b) => b.sy + (b.f.h - b.f.ay) * z));
    if (x + r - l > W) { x = 8; y += row + 6; row = 0; }
    for (const b of f) g.drawImage(cv[b.f.page] as HTMLCanvasElement, b.f.x, b.f.y, b.f.w, b.f.h, x - l + b.sx - b.f.ax * z, y - u + b.sy - b.f.ay * z, b.f.w * z, b.f.h * z);
    g.fillStyle = '#3a2417'; g.fillText(`${p.building.kind} ${p.building.front} ${p.building.name}`, x, y + dn - u + 4);
    x += r - l + 12; row = Math.max(row, dn - u + 10);
  }
  batch.dispose(); e.dispose();
}
/** Draws pieces the way the game does: ground in order, objects by depth, overhead last. */
function drawPieces(pieces: readonly ArtPiece[], pages: readonly HTMLCanvasElement[], frames: Record<string, BakedFrame>, scale: number, ox: number, oy: number, z: number, open = false, glow = 0): void {
  const rank = { ground: 0, object: 1, overhead: 2 };
  const list = pieces.filter((p) => (!p.door || p.door.open === open) && (glow > 0 || !p.glow)).map((p, i) => ({ p, i })).sort((a, b) => rank[a.p.layer] - rank[b.p.layer] || (a.p.layer === 'ground' ? a.i - b.i : a.p.depth - b.p.depth || a.i - b.i));
  const k = z / scale;
  for (const { p } of list) {
    const f = frames[p.frame]; if (!f) { log(`missing ${p.frame}`); continue; }
    const s = worldToScreen(p.x, p.y, p.z);
    g.globalCompositeOperation = p.glow ? 'lighter' : 'source-over'; g.globalAlpha = p.glow ? glow : 1;
    g.drawImage(pages[f.page] as HTMLCanvasElement, f.x, f.y, f.w, f.h, ox + s.sx * z - f.ax * k, oy + s.sy * z - f.ay * k, f.w * k, f.h * k);
  }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
}
/** Rooms with their furniture: `seed, kinds, level, open=1`. */
async function roomsView(): Promise<void> {
  await fonts();
  const map = generateTown(q.get('seed') ?? 'a'), plans = planBuildings(map), kinds = q.get('kinds')?.split(','), level = Number(q.get('level') ?? 0) as 0 | 1;
  const d = new Decals(map.buildings.map((b) => ({ id: b.id, name: b.name, kind: b.kind }))), e = new Engine({ bake: true });
  await e.warmUp('town'); makeDecals(e, d);
  const scale = Number(q.get('scale') ?? 1.25), pages = new PageSet(), batch = new SpriteBatch(e, pages, scale), lib = new PropLibrary(d), edges = new EdgeLibrary(e, batch), fur = new Furnisher(e, batch, lib, pages, map, new Map(plans.map((p) => [p.building.id, p])));
  const t = performance.now(), sets: { p: (typeof plans)[number]; pieces: ArtPiece[] }[] = [];
  for (const p of plans) {
    if ((kinds && !kinds.includes(p.building.kind)) || p.building.storeys <= level) continue;
    const pieces: ArtPiece[] = [], mine = map.props.filter((k) => fur.indoors(k) === p && k.level === level);
    const it = bakeRooms(e, batch, edges, lib, d, map, p, level, mine, pieces); while (!it.next().done);
    for (const k of mine) fur.place(k, pieces, null);
    sets.push({ p, pieces });
  }
  batch.flush(); log(`rooms ${(performance.now() - t).toFixed(0)} ms`);
  const cv = await pages.finish(); log(`pages ${cv.map((c) => `${c.width}x${c.height}`).join(' ')} frames ${Object.keys(pages.frames).length}`);
  let x = 8, y = 8, row = 0;
  for (const { p, pieces } of sets) {
    const w = (p.x1 - p.x0 + p.y1 - p.y0) * 64 * Z + 16, h = ((p.x1 - p.x0 + p.y1 - p.y0) * 32 + 230) * Z + 30;
    if (x + w > W) { x = 8; y += row; row = 0; }
    drawPieces(pieces, cv, pages.frames, scale, x - (p.x0 - p.y1) * 64 * Z + 6, y - ((p.x0 + p.y0) * 32 - 215 - level * STOREY * 78.4) * Z, Z, q.get('open') === '1', Number(q.get('glow') ?? 0));
    x += w; row = Math.max(row, h);
  }
  batch.dispose(); e.dispose();
}
/** The whole town: `seed, scale, z, cx, cy (world), open, glow, inside=<building id>, level, actors=n`. */
async function townView(): Promise<void> {
  const long: string[] = []; const ob = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(`${Math.round(e.startTime)}:${Math.round(e.duration)}`); }); ob.observe({ type: 'longtask', buffered: true });
  await fonts();
  const map = generateTown(q.get('seed') ?? 'a'), e = new Engine({ bake: true });
  await e.warmUp('town');
  let peak = 0;
  const art = await bakeTownArt(e, map, () => undefined, { ...(q.get('scale') ? { scale: Number(q.get('scale')) } : {}), onStats: (s) => { peak = s.mpx; log(`town ${s.ms.toFixed(0)} ms, worst slice ${s.worstSliceMs.toFixed(0)} ms, ${s.mpx.toFixed(1)} Mpx = ${(s.mpx * 4).toFixed(0)} MB, ${s.pieces} pieces, ${s.frames} frames ${JSON.stringify(s.steps)} ${JSON.stringify(s.area, (_k, v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))}`); } });
  void peak; await new Promise((ok) => setTimeout(ok, 100)); log(`long tasks (start:ms) ${long.join(' ')}`); log(`end ${performance.now().toFixed(0)}`); log(art.pages.map((c) => `${c.width}x${c.height}`).join(' '));
  if (q.get('map')) { g.drawImage(art.minimap, 0, 0); return; }
  if (q.get('page')) { art.pages.forEach((c, i) => g.drawImage(c, (i % 4) * 500, Math.floor(i / 4) * 500, 490, (490 * c.height) / c.width)); return; }
  const inside = q.get('inside'), level = Number(q.get('level') ?? 0);
  const place = inside ? map.buildings.find((b) => b.id === inside) : undefined;
  const cx = Number(q.get('cx') ?? (place ? place.rect.x + place.rect.w / 2 : map.trial.center.x)), cy = Number(q.get('cy') ?? (place ? place.rect.y + place.rect.h / 2 : map.trial.center.y)), s = worldToScreen(cx, cy, level * STOREY);
  const shown = art.pieces.filter((p) => p.visibility === 'always' || (p.visibility === 'shell' ? p.buildingId !== inside : p.buildingId === inside && p.level === level));
  const pages = [...art.pages], frames = { ...art.frames }, pieces = [...shown], n = Number(q.get('actors') ?? 0);
  if (n > 0) {
    await e.warmUp('character');
    const rng = new Rng('cast'), sl = new Slicer(), anims: AnimId[] = ['idle', 'walk', 'talk', 'run', 'vote'];
    for (let i = 0; i < n; i++) {
      const c = await bakeCharacterSheet(e, randomAppearance(rng, all), sl), a = anims[i % 5] as AnimId, r = c.frame(a, (i % 5) as Facing, 2), f = c.frames[r.key] as BakedFrame, k = art.scale / c.scale;
      const cv = document.createElement('canvas'); cv.width = Math.ceil(f.w * k); cv.height = Math.ceil(f.h * k); (cv.getContext('2d') as CanvasRenderingContext2D).drawImage(c.pages[f.page] as HTMLCanvasElement, f.x, f.y, f.w, f.h, 0, 0, f.w * k, f.h * k);
      pages.push(cv); frames[`actor${i}`] = { page: pages.length - 1, x: 0, y: 0, w: cv.width, h: cv.height, ax: f.ax * k, ay: f.ay * k };
      const spot = q.get('at')?.split(';')[i]?.split(',').map(Number), t = spot && place ? { x: place.rect.x + (spot[0] ?? 0), y: place.rect.y + (spot[1] ?? 0) } : map.trial.seats[i % 12] ?? map.trial.center, x = i < 12 ? t.x : cx + ((i * 7) % 13) - 6, y = i < 12 ? t.y : cy + ((i * 5) % 11) - 5;
      pieces.push({ frame: `actor${i}`, x, y, z: level * STOREY, level: level as 0 | 1, layer: 'object', visibility: 'always', buildingId: null, depth: x + y });
    }
  }
  g.fillStyle = '#120d14'; g.fillRect(0, 0, W, H);
  drawPieces(pieces, pages, frames, art.scale, W / 2 - s.sx * Z, H / 2 - s.sy * Z, Z, q.get('open') === '1', Number(q.get('glow') ?? 0));
  e.dispose();
}
/** Registers the bake camera against worldToScreen: balls at known points, centroids read back from the baked pixels. */
async function projectionTest(): Promise<void> {
  const e = new Engine({ bake: true }); await e.warmUp('town');
  let worst = 0, sum = 0, n = 0;
  for (const scale of [1, 1.0625, 1.25]) {
    const pts: [number, number, number][] = []; for (let x = 0; x <= 8; x += 2) for (let y = 0; y <= 8; y += 2) for (const z of [0.3, 2.6]) pts.push([x + 0.13, y + 0.37, z]);
    const b = new Builder(false, 1); for (const [x, y, z] of pts) b.ball(x, z, y, 0.05, 0.05, 0.05, surf(0xffffff, TEX.flat), 16);
    const geo = b.build(), mesh = e.mesh(geo), OX = -700, OY = -320;
    e.lightStatic(new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(10, 3, 10)), [mesh], DAY); e.isoCamera(OX, OY, scale); e.drawToTarget([mesh]);
    const cv = document.createElement('canvas'); cv.width = cv.height = 2048; const x2 = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D; e.copyOut(x2, 2048, 2048, 0, 0);
    if (scale === 1) g.drawImage(cv, 0, 0);
    for (const [x, y, z] of pts) {
      const p = worldToScreen(x, y, z), px = (p.sx - OX) * scale, py = (p.sy - OY) * scale, R = 9, d = x2.getImageData(Math.floor(px) - R, Math.floor(py) - R, 2 * R + 1, 2 * R + 1).data;
      let sx = 0, sy = 0, a = 0; for (let j = 0; j <= 2 * R; j++) for (let i = 0; i <= 2 * R; i++) { const w = d[(j * (2 * R + 1) + i) * 4 + 3] as number; a += w; sx += w * (i + 0.5); sy += w * (j + 0.5); }
      const err = a ? Math.hypot(sx / a + Math.floor(px) - R - px, sy / a + Math.floor(py) - R - py) : 99; worst = Math.max(worst, err); sum += err; n++;
      if (scale === 1) { g.strokeStyle = '#0ff'; g.beginPath(); g.moveTo(px - 8, py); g.lineTo(px + 8, py); g.moveTo(px, py - 8); g.lineTo(px, py + 8); g.stroke(); }
    }
    geo.dispose();
  }
  log(`projection: ${n} points at 3 scales, mean error ${(sum / n).toFixed(3)} px, worst ${worst.toFixed(3)} px`); e.dispose();
}
async function main(): Promise<void> {
  if (view === 'api') { // the public entry, as the game uses it
    const { createArtBaker } = await import('./index'), rng = new Rng('api'), t = performance.now(), a = createArtBaker(), prog: number[] = [];
    const cs: CharacterSheet[] = []; for (let i = 0; i < 4; i++) { const t1 = performance.now(), sh = await a.bakeCharacter(randomAppearance(rng, all)); cs.push(sh); log(`character ${i}: ${(performance.now() - t1).toFixed(0)} ms, ${sh.pages[0]?.width}x${sh.pages[0]?.height}, ${sh.heightPx} px`); }
    const t2 = performance.now(), p = await a.bakePortrait(DEFAULT_APPEARANCE, 256); log(`portrait ${(performance.now() - t2).toFixed(0)} ms ${p.width}`);
    const t3 = performance.now(), [town, extra] = await Promise.all([a.bakeTown(generateTown('api'), (k) => prog.push(k)), a.bakeCharacter(randomAppearance(rng, all))]); // overlapping jobs
    log(`town ${(performance.now() - t3).toFixed(0)} ms with a character baked meanwhile (${extra.pages[0]?.height} px high), progress monotonic: ${prog.every((v, i) => !i || v >= (prog[i - 1] as number) - 1e-6)} ends at ${prog.at(-1)}, pages ${town.pages.map((k) => `${k.width}x${k.height}`).join(' ')} minimap ${town.minimap.width}`);
    const lost = town.pieces.filter((k) => !town.frames[k.frame] || (k.cycle && k.cycle.frames.some((n) => !town.frames[n]))).length, bad = town.pieces.filter((k) => !Number.isFinite(k.depth) || !Number.isFinite(k.x)).length;
    const m = generateTown('api'), need = m.doors.flatMap((d) => [true, false].map((o) => [d.id, o] as const)), missing = need.filter(([id, o]) => !town.pieces.some((k) => k.door?.id === id && k.door.open === o)), shell = m.doors.filter((d) => d.kind === 'main' || d.kind === 'back').filter((d) => !town.pieces.some((k) => k.door?.id === d.id && k.visibility === 'shell'));
    log(`pieces ${town.pieces.length}, without frame ${lost}, bad numbers ${bad}, doors ${m.doors.length}, door states missing ${missing.length}, outer doors without a shell leaf ${shell.length} ${shell.map((d) => `${d.buildingId}:${d.side}`).join(' ')}`);
    cs.forEach((sh, i) => (['idle', 'walk', 'vote', 'death'] as const).forEach((n, j) => drawChar(sh, n, ((i * 2 + j) % 8) as Facing, 2, 80 + (i * 4 + j) * 95, 180)));
    a.dispose(); log(`total ${(performance.now() - t).toFixed(0)} ms`); document.title = 'done'; return;
  }
  if (view === 'edges') { // every frame of every wearable must keep a transparent border: anything there was cut off
    const { COSMETICS } = await import('@deadwood/game-data'), { createArtBaker } = await import('./index'), a = createArtBaker(), t = performance.now();
    const worn = COSMETICS.filter((c) => c.slot in DEFAULT_APPEARANCE); let sheets = 0, frames = 0, cut = 0;
    const test = async (name: string, ap: Appearance): Promise<void> => {
      const sh = await a.bakeCharacter(ap), c = sh.pages[0] as HTMLCanvasElement, W2 = c.width, px = (c.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, W2, c.height).data; const bad: string[] = [];
      for (const [k, r] of Object.entries(sh.frames)) { let m = 0; const at = (x: number, y: number): void => { m = Math.max(m, px[(y * W2 + x) * 4 + 3] as number); };
        for (let x = r.x; x < r.x + r.w; x++) { at(x, r.y); at(x, r.y + r.h - 1); } for (let y = r.y; y < r.y + r.h; y++) { at(r.x, y); at(r.x + r.w - 1, y); }
        frames++; if (m > 24) bad.push(k); }
      sheets++; cut += bad.length; if (bad.length) log(`${name}: ${bad.length} cut, e.g. ${bad.slice(0, 3).join(' ')}`);
    };
    for (const c of worn) await test(c.id, { ...DEFAULT_APPEARANCE, [c.slot]: c.id });
    const r2 = new Rng('edges'); for (let i = 0; i < Number(q.get('n') ?? 20); i++) await test(`random ${i}`, randomAppearance(r2, all));
    a.dispose(); log(`edges: ${sheets} sheets, ${frames} frames, ${cut} cut, ${(performance.now() - t).toFixed(0)} ms`); document.title = 'done'; return;
  }
  if (view === 'proj') { await projectionTest(); document.title = 'done'; return; }
  if (view === 'list') { // props of one building: `seed, b`
    const m = generateTown(q.get('seed') ?? 'a'), b = m.buildings.find((k) => k.id === q.get('b')), l = Number(q.get('level') ?? 0);
    if (b) { log(JSON.stringify(b.rect) + b.front); log(m.props.filter((p) => p.level === l && p.x > b.rect.x - 0.2 && p.y > b.rect.y - 0.2 && p.x < b.rect.x + b.rect.w + 0.2 && p.y < b.rect.y + b.rect.h + 0.2).map((p) => `${p.kind}/${p.variant % 9} ${(p.x - b.rect.x).toFixed(1)},${(p.y - b.rect.y).toFixed(1)} r${p.rot}`).join(' | ')); log(JSON.stringify(b.rooms)); }
    log(JSON.stringify(m.interactables.filter((i) => i.kind === 'ring_bell' || i.kind === 'mailbox'))); log(JSON.stringify(m.props.filter((p) => m.interactables.some((i) => i.kind === 'mailbox' && i.refId === p.id))));
    document.title = 'done'; return;
  }
  if (view === 'stats') {
    for (const seed of ['a', 'b', 'c', 'dust']) {
      const t = performance.now(), m = generateTown(seed);
      const kinds = new Map<string, number>();
      for (const p of m.props) { const k = p.kind; kinds.set(k, (kinds.get(k) ?? 0) + 1); }
      log(`${seed} ${(performance.now() - t).toFixed(0)}ms ${m.width}x${m.height} b=${m.buildings.length} walls=${m.walls.length} doors=${m.doors.length} win=${m.windows.length} props=${m.props.length} combos=${new Set(m.props.map((p) => `${p.kind}${p.rot}${p.variant % 3}`)).size} fronts=${m.buildings.map((b) => b.kind.slice(0, 3) + b.front + b.storeys + `(${b.rect.w}x${b.rect.h})`).join(' ')}`);
      if (seed === 'a') log([...kinds].map(([k, n]) => `${k}:${n}`).join(' '));
      log(m.buildings.map((b) => b.name).join(' | '));
    }
    document.title = 'done'; return;
  }
  if (view === 'stage') { // live scenes: `scene=menu|closeup, anim, seed, wait=ms`
    c.remove(); const cv = document.createElement('canvas'); cv.style.cssText = `width:${W}px;height:${H}px;display:block;background:#3b2a20`; root.append(cv);
    const rng = new Rng(q.get('seed') ?? 'a'), scene = q.get('scene') === 'closeup' ? 'closeup' : 'menu', anims: AnimId[] = ['idle', 'talk', 'suspicious', 'idle', 'talk'];
    const cast = Array.from({ length: scene === 'menu' ? 5 : 1 }, (_, i) => ({ appearance: i || q.get('rnd') ? randomAppearance(rng, all) : DEFAULT_APPEARANCE, anim: (q.get('anim') ?? anims[i]) as AnimId }));
    const { mountArtStage } = await import('./stage/stage'), t = performance.now(), st = mountArtStage(cv, { scene });
    log(`mount ${(performance.now() - t).toFixed(0)} ms`); st.resize(W, H); st.setCharacters(cast);
    let n = 0, t1 = 0; const tick = (): void => { if (cv.width !== 300) { if (!n) { t1 = performance.now(); log(`first frame ${(t1 - t).toFixed(0)} ms`); } n++; } requestAnimationFrame(tick); }; tick();
    await new Promise((ok) => setTimeout(ok, Number(q.get('wait') ?? 6000)));
    log(`${(n / ((performance.now() - t1) / 1000)).toFixed(0)} fps, ${cv.width}x${cv.height}`);
    document.title = 'done'; return;
  }
  if (view === 'rooms') { await roomsView(); document.title = 'done'; return; }
  if (view === 'town') { await townView(); document.title = 'done'; return; }
  if (view === 'bld') { await buildingsView(); document.title = 'done'; return; }
  if (view === 'props' || view === 'decals') { await propsView(); document.title = 'done'; return; }
  const t0 = performance.now();
  const e = new Engine({ bake: true });
  await e.warmUp('character');
  log(`engine ${(performance.now() - t0).toFixed(0)} ms, samples ${e.target?.samples}, poses/batch ${e.posesPerBatch}`);
  const sl = new Slicer();
  const bake = async (a: Appearance): Promise<CharacterSheet> => {
    const t = performance.now();
    const s = await bakeCharacterSheet(e, a, sl);
    log(`char ${(performance.now() - t).toFixed(0)} ms ${s.pages[0]?.width}x${s.pages[0]?.height} h=${s.heightPx}`);
    return s;
  };
  if (view === 'chars') {
    const rng = new Rng(q.get('seed') ?? 'a');
    const n = Number(q.get('n') ?? 14), f = Number(q.get('f') ?? 0) as Facing;
    const cols = Math.floor(W / (110 * Z));
    for (let i = 0; i < n; i++) {
      const s = await bake(randomAppearance(rng, all));
      drawChar(s, (q.get('anim') ?? 'idle') as AnimId, f, 0, (i % cols + 0.5) * 110 * Z, (Math.floor(i / cols) + 1) * 150 * Z);
    }
  } else if (view === 'anims') {
    const s = await bake(app(JSON.parse(q.get('app') ?? '{}') as Partial<Appearance>));
    const list = (q.get('list')?.split(',') ?? ANIMS) as AnimId[];
    let y = 0;
    const fs = (q.get('fs') ?? '0').split(',').map(Number) as Facing[];
    for (const a of list) for (const f of fs) { y += Number(q.get('dy') ?? 125) * Z; for (let i = 0; i < s.anims[a].frames; i++) drawChar(s, a, f, i, (i + 0.6) * 100 * Z, y - 12); g.fillStyle = '#fff'; g.fillText(`${a} f${f}`, 4, y - 90 * Z); }
  } else if (view === 'faces') {
    const s = await bake(app(JSON.parse(q.get('app') ?? '{}') as Partial<Appearance>));
    for (let f = 0; f < 8; f++) drawChar(s, 'idle', f as Facing, 0, (f + 0.6) * 110 * Z, 160 * Z);
  } else if (view === 'portraits') {
    const rng = new Rng(q.get('seed') ?? 'a'), sz = Number(q.get('s') ?? 320), full = q.get('full') === '1';
    const over = JSON.parse(q.get('app') ?? '{}') as Partial<Appearance>, vary = q.get('vary');
    const vals: string[] = vary === 'face' ? [...FACE_STYLES] : vary === 'beard' ? [...BEARD_STYLES] : vary === 'hair' ? [...HAIR_STYLES] : vary === 'body' ? [...BODY_TYPES] : vary ? COSMETICS.filter((d) => d.slot === vary).map((d) => d.id) : [];
    const n = vals.length || Number(q.get('n') ?? 15), cols = Math.floor(W / sz);
    for (let i = 0; i < n; i++) {
      const a: Appearance = vals.length ? { ...app(over), [vary as string]: vals[i] } : { ...randomAppearance(rng, all), ...over };
      const cv = bakePortraitCanvas(e, a, sz, { full, anim: (q.get('anim') ?? 'idle') as AnimId });
      g.drawImage(cv, (i % cols) * sz, Math.floor(i / cols) * sz);
      if (vals.length) { g.fillStyle = '#fff'; g.fillText(vals[i] ?? '', (i % cols) * sz + 6, Math.floor(i / cols) * sz + 14); }
      await sl.tick();
    }
  } else if (view === 'atlas') {
    const s = await bake(app({}));
    g.drawImage(s.pages[0] as HTMLCanvasElement, 0, 0, W, (W * (s.pages[0]?.height ?? 1)) / 2048);
  }
  log(`worst slice ${sl.worst.toFixed(0)} ms`);
  document.title = 'done';
}
main().catch((err: unknown) => log(String(err instanceof Error ? err.stack : err)));
