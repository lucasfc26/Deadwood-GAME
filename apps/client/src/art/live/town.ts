import * as THREE from 'three';
import { STOREY, type Appearance, type Level, type Prop, type TownMap } from '@deadwood/shared';
import type { LiveFrame, LiveItem, LiveStats, LiveTown, OwnBody } from '../../contracts';
import { buildExterior, lookOf } from '../buildings/exterior';
import { buildBackWalls, buildFloor, buildInnerDoors, buildPartitions } from '../buildings/interior';
import { facePoint, planBuildings } from '../buildings/plan';
import { Engine } from '../engine/engine';
import { DAY } from '../engine/light';
import { Slicer } from '../engine/scheduler';
import { Builder, Rand, hashString } from '../geometry/builder';
import { DISPLAY, Decals } from '../materials/decals';
import { PropLibrary, propModel } from '../props';
import { paint } from '../props/kit';
import type { ArtKind } from '../props/types';
import { TERRAIN_ID } from '../terrain/paint';
import { paintMinimap } from '../terrain/minimap';
import { buildScatter, railOf } from '../terrain/scatter';
import { Body, tailor, type Outfit } from './body';
import { paintGround } from './ground';
import { buildItem } from './items';
import { Eye, Model } from './models';
import { LAMPS, casterFragment, casterVertex, groundLiveFragment, groundLiveVertex, liveFragment, liveVertex, skyFragment, skyVertex, type LiveVariant } from './shader';
import { Pace } from './pace';
import type { Block, Gap } from './screen';
import { SpriteList } from './sprites';

type U = Record<string, { value: unknown }>;
const NEAR = 0.07, FAR = 420, MAP_SCALE = 12, CHUNK = 8;
/** Whose furniture shows: nobody's, only the walls, everything. */
type Shown = 0 | 1 | 2;
const QUALITY = {
  low: { reach: 0.62, scale: 0.8, sun: 2048 }, medium: { reach: 0.85, scale: 1.1, sun: 3072 }, high: { reach: 1.15, scale: 1.6, sun: 4096 },
} as const;
const ITEMS: readonly LiveItem[] = ['bucket', 'sack', 'letter', 'crate', 'bottle', 'bundle', 'flowers', 'revolver', 'trap', 'trapShut'];
const WILD: Record<string, true> = { rock: true, rock_big: true, cactus: true, cactus_small: true, bush: true, dead_tree: true, skull: true };

interface House { id: string; box: THREE.Box3; block: Block; gaps: (Gap & { door: string | null })[]; doors: string[]; ajar: boolean; shown: [Shown, Shown]; inside: boolean; stairs: { x: number; y: number }[] }
interface Thing { geometry: THREE.InstancedBufferGeometry; x: number; y: number; z: number; turn: number; level: Level; id: string; /** Modelled where it stands, not around the origin. */ fixed: boolean }

const depthMap = (n: number): THREE.WebGLRenderTarget => {
  const d = new THREE.DepthTexture(n, n, THREE.UnsignedIntType);
  d.compareFunction = THREE.LessEqualCompare; d.magFilter = d.minFilter = THREE.LinearFilter;
  return new THREE.WebGLRenderTarget(n, n, { depthTexture: d, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
};

export async function mountLiveTown(canvas: HTMLCanvasElement, map: TownMap, progress: (f: number) => void): Promise<LiveTown> {
  const engine = new Engine({ canvas, bake: false, antialias: true, stencil: true, alpha: false });
  const slice = new Slicer(12);
  await document.fonts.load(`64px ${DISPLAY}`).catch(() => undefined); slice.rest();
  const town = new Town(engine, map);
  try { await town.build(slice, progress); } catch (e) { town.dispose(); throw e; }
  return town;
}

class Town implements LiveTown {
  minimap!: HTMLCanvasElement;
  readonly mapScale = MAP_SCALE;
  readonly sprites: SpriteList;
  readonly stats: LiveStats = { calls: 0, triangles: 0, drawn: 0, skipped: 0, resolution: 1, fps: 60 };
  private readonly eye = new Eye();
  private readonly u: U;
  private readonly mats = new Map<string, THREE.RawShaderMaterial>();
  private readonly decals: Decals;
  private readonly sheet: THREE.CanvasTexture;
  private readonly lib: PropLibrary;
  private readonly models: Model[] = [];
  private readonly houses: House[] = [];
  private readonly houseOf = new Map<string, House>();
  private readonly open = new Set<string>();
  private readonly things: Thing[] = [];
  private readonly outfits = new Map<string, Outfit>();
  private readonly bodies = new Set<Body>();
  private readonly held = new Map<LiveItem, Model>();
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera();
  private readonly vp = new THREE.Matrix4();
  private readonly sun = new THREE.Vector3(...DAY.keyDir).normalize();
  private readonly caster: THREE.RawShaderMaterial;
  private sunMap: THREE.WebGLRenderTarget | null = null;
  private topMap: THREE.WebGLRenderTarget | null = null;
  private picture: { town: THREE.WebGLRenderTarget; desert: THREE.WebGLRenderTarget } | null = null;
  private ground!: THREE.Mesh;
  private readonly sky: THREE.Mesh;
  private quality: keyof typeof QUALITY = 'high';
  private width = 1; private height = 1; private dpr = 1;
  private readonly pace = new Pace();
  private lit = false;
  private night = 0;
  private readonly snow = { value: 0 };
  private readonly outline: { key: Thing | null; meshes: THREE.Mesh[]; geometry: THREE.InstancedBufferGeometry | null } = { key: null, meshes: [], geometry: null };

  constructor(private readonly engine: Engine, private readonly map: TownMap) {
    this.decals = new Decals(map.buildings.map((b) => ({ id: b.id, name: b.name, kind: b.kind })));
    this.sheet = new THREE.CanvasTexture(this.decals.canvas); this.sheet.generateMipmaps = true; this.sheet.minFilter = THREE.LinearMipmapLinearFilter; this.sheet.anisotropy = Math.min(8, engine.maxAniso);
    this.lib = new PropLibrary(this.decals);
    const lamps = (): U => ({ uLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, uLampCol: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) }, uLamps: { value: 0 } });
    this.lamps = [lamps(), lamps()];
    this.u = {
      uVP: { value: this.vp }, uTex: { value: engine.layers.texture }, uDecal: { value: this.sheet }, uEye: { value: this.eye.pos }, uSun: { value: this.sun }, uSunCol: { value: new THREE.Vector3() }, uSunMat: { value: new THREE.Matrix4() }, uShadow: { value: null }, uTopMat: { value: new THREE.Matrix4() }, uTop: { value: null },
      uAmbient: { value: new THREE.Vector3(1, 1, 1) }, uMe: { value: new THREE.Vector4() }, uFog: { value: new THREE.Vector4(0.01, 1.5, 0, 0) }, uFogCol: { value: new THREE.Vector3() }, uFlash: { value: 0 }, uNight: { value: 0 }, uGlass: { value: 0 },
      uInflate: { value: 0 }, uTint: { value: new THREE.Vector4(0, 0, 0, 0) }, uAlpha: { value: 1 }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uFront: { value: new THREE.Vector3() }, uT: { value: 0 }, uVeil: { value: 0 },
    };
    this.caster = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: casterVertex, fragmentShader: casterFragment, uniforms: { uVP: { value: new THREE.Matrix4() } }, side: THREE.DoubleSide, colorWrite: false });
    this.sprites = new SpriteList(this.u);
    this.scene.matrixWorldAutoUpdate = false;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.sky = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: skyVertex, fragmentShader: skyFragment, uniforms: { ...this.u, uTint: { value: new THREE.Vector3(1, 1, 1) } }, depthWrite: false, depthFunc: THREE.LessEqualDepth, side: THREE.DoubleSide, blending: THREE.NoBlending }));
    this.sky.frustumCulled = false; this.sky.renderOrder = 10;
  }
  private readonly lamps: [U, U];

  private material(v: LiveVariant, decal: boolean, own: U = {}): THREE.RawShaderMaterial {
    const over: THREE.ShaderMaterialParameters = decal ? { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 } : { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: liveVertex(v), fragmentShader: liveFragment(v), uniforms: { ...this.u, ...this.lamps[v.indoors ? 1 : 0], ...own }, side: THREE.DoubleSide, ...over });
  }
  private pair(v: LiveVariant): THREE.RawShaderMaterial[] {
    return [false, true].map((d) => { const k = `${v.indoors ? 'i' : 'o'}${v.glass ? 'g' : ''}${d ? 'd' : ''}`; let m = this.mats.get(k); if (!m) { m = this.material(v, d); this.mats.set(k, m); } return m; });
  }
  private keep(m: Model): Model { this.models.push(m); return m; }

  async build(slice: Slicer, progress: (f: number) => void): Promise<void> {
    const { map, lib, decals, engine } = this, plans = planBuildings(map), out = this.pair({}), room = this.pair({ indoors: true }), glass = this.pair({ glass: true });
    const casters: THREE.InstancedBufferGeometry[] = [];
    for (const [i, p] of plans.entries()) {
      const b = p.building, e = buildExterior(p, decals, true), top = b.storeys * STOREY + 2.4;
      const h: House = { id: b.id, box: new THREE.Box3(new THREE.Vector3(p.x0 - 1, 0, p.y0 - 1), new THREE.Vector3(p.x1 + 1, top, p.y1 + 1)), block: { x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, height: b.storeys * STOREY },
        gaps: (['S', 'E', 'N', 'W'] as const).flatMap((s) => p.faces[s].map((o) => { const a = facePoint(p, s, o.u), c = facePoint(p, s, o.u + 1); return { ax: a.x, ay: a.y, bx: c.x, by: c.y, door: o.door && o.door.style !== 'batwing' ? o.door.id : null }; })), doors: [], ajar: false, shown: [0, 0], inside: false, stairs: map.stairs.filter((s) => s.bottom.x > p.x0 && s.bottom.x < p.x1 && s.bottom.y > p.y0 && s.bottom.y < p.y1).map((s) => s.bottom) };
      this.houses.push(h); this.houseOf.set(b.id, h);
      const coarse = [{ cell: 0.09, from: 15 }, { cell: 0.24, from: 38 }];
      this.keep(new Model(e.shell, out, 1, { coarse, outside: true })).add(); casters.push(e.shell);
      for (const q of e.posts) { this.keep(new Model(q.geometry, out, 1, { coarse: [{ cell: 0.12, from: 16 }], outside: true })).add(); casters.push(q.geometry); }
      if (e.glass) this.keep(new Model(e.glass, glass, 1, { coarse: [{ cell: 0.14, from: 13 }], when: () => !h.inside, outside: true })).add();
      // Behind every door and window of a house nobody looks into there is just this.
      const core = new Builder(false, 3); core.box((p.x0 + p.x1) / 2, (b.storeys * STOREY) / 2, (p.y0 + p.y1) / 2, p.x1 - p.x0 - 0.5, b.storeys * STOREY - 0.1, p.y1 - p.y0 - 0.5, paint(0x1c1512, 0, 0), { bevel: 0.001 });
      this.keep(new Model(core.build(), out, 1, { when: () => h.shown[0] === 0 && h.shown[1] === 0 })).add();
      const door = (id: string, closed: THREE.InstancedBufferGeometry, wide: THREE.InstancedBufferGeometry, z: number, level: Level, mats: THREE.Material[], x: number, y: number, seen: () => boolean): void => {
        this.keep(new Model(closed, mats, 1, { until: 60, coarse: [{ cell: 0.1, from: 14 }], when: () => seen() && !this.open.has(id) })).add(0, 0, z);
        this.keep(new Model(wide, mats, 1, { until: 60, coarse: [{ cell: 0.1, from: 14 }], when: () => seen() && this.open.has(id) })).add(0, 0, z);
        this.things.push({ geometry: closed, x, y, z, turn: 0, level, id, fixed: true });
      };
      e.doors.forEach((q, k) => { h.doors.push(q.door.id); if (q.door.style === 'batwing') h.ajar = true; const o = e.openDoors?.[k]; if (o) door(q.door.id, q.geometry, o.geometry, 0, q.door.level, out, q.door.x + 0.5, q.door.y + 0.5, () => true); });
      await slice.tick();
      for (let l = 0; l < b.storeys; l++) {
        const level = l as Level, z = level * STOREY, walls = (): boolean => h.shown[level] > 0;
        for (const g of [buildFloor(map, b, level, hashString(b.id) + b.variant), buildBackWalls(p, level, decals, true), buildPartitions(map, p, level)]) { if (g.getAttribute('position').count > 0) this.keep(new Model(g, room, 1, { coarse: [{ cell: 0.1, from: 12 }], when: walls })).add(0, 0, z); await slice.tick(); }
        for (const q of buildInnerDoors(p, level, lookOf(b).door)) door(q.door.id, q.closed, q.open, z, level, room, q.door.x + 0.5, q.door.y + 0.5, walls);
        await slice.tick();
      }
      progress(0.05 + (0.45 * i) / plans.length);
    }

    // Furniture and street props: every look is one model with as many places as it is needed in.
    const mailboxes = new Set(map.interactables.filter((i) => i.kind === 'mailbox').map((i) => i.refId));
    type Spot = { q: Omit<Prop, 'kind'> & { kind: ArtKind }; house: House | null };
    const groups = new Map<string, { kind: ArtKind; look: number; spots: Spot[] }>();
    const put = (q: Spot['q'], house: House | null): void => {
      const look = q.kind === 'lantern' ? 0 : q.kind === 'stage' ? 0 : q.kind === 'fence_post' ? (mailboxes.has(q.id) ? 4 : q.variant % 4) : lib.lookFor(q), k = `${house ? 'i' : 'o'}.${q.kind}.${look}`, g = groups.get(k);
      if (g) g.spots.push({ q, house }); else groups.set(k, { kind: q.kind, look, spots: [{ q, house }] });
    };
    for (const q of map.props) { const h = q.buildingId ? this.houseOf.get(q.buildingId) : undefined; put(q, h && q.x > h.box.min.x + 1 && q.x < h.box.max.x - 1 && q.y > h.box.min.z + 1 && q.y < h.box.max.z - 1 ? h : null); }
    for (const i of map.interactables) if (i.kind === 'ring_bell') put({ id: `rope_${i.id}`, kind: 'bell_rope', x: i.x, y: i.y, level: i.level, rot: 0, variant: 0, solid: null, opaque: false, buildingId: i.buildingId }, i.buildingId ? this.houseOf.get(i.buildingId) ?? null : null);
    this.wild(put);
    let n = 0;
    for (const g of groups.values()) {
      const m = propModel(g.kind), frames = m.cycle?.frames ?? 1, inside = g.spots[0]!.house !== null;
      for (let f = 0; f < frames; f++) {
        const { geometry, box } = lib.get(g.kind, g.look, f), size = box.getSize(new THREE.Vector3()).length(), tall = size > 3.4;
        const model = this.keep(new Model(geometry, inside ? room : out, g.spots.length, {
          outside: !inside, until: tall ? Infinity : inside ? 30 : 10 + size * 26, coarse: [{ cell: Math.max(0.03, size * 0.035), from: 5 + size * 3 }, { cell: Math.max(0.06, size * 0.09), from: 14 + size * 8 }],
          ...(frames > 1 ? { when: () => Math.floor(this.clock * m.cycle!.fps) % frames === f } : {}),
        }));
        for (const { q, house } of g.spots) {
          const turn = -q.rot * (Math.PI / 2), z = q.level * STOREY;
          model.add(q.x, q.y, z, turn, house ? () => house.shown[q.level] === 2 : null);
          if (f === 0) this.things.push({ geometry, x: q.x, y: q.y, z, turn, level: q.level, id: q.id, fixed: false });
        }
        if (f === 0 && !inside && g.kind !== 'tumbleweed') this.standing.push(model);
        if (++n % 4 === 0) await slice.tick();
      }
      progress(0.5 + (0.2 * n) / groups.size);
    }

    // What lies on the ground: planks and rails are seen from afar, pebbles and tufts only from close by.
    const rail = railOf(map), board = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.width && y < map.height && map.terrain[Math.floor(y) * map.width + Math.floor(x)] === TERRAIN_ID.boardwalk;
    const track = (x: number, y: number): boolean => rail !== null && Math.abs((rail.axis === 'y' ? x : y) - rail.at) < 1.1;
    for (let y = -32; y < map.height + 32; y += CHUNK) for (let x = -32; x < map.width + 32; x += CHUNK) {
      const near = x > -17 && y > -17 && x < map.width + 9 && y < map.height + 9;
      if (!near && !track(x + (rail?.axis === 'y' ? rail.at - x : 0), y + (rail?.axis === 'x' ? rail.at - y : 0))) continue;
      const hard = buildScatter(map, rail, x, y, x + CHUNK, y + CHUNK, (a, b) => board(a, b) || track(a, b));
      if (hard) this.keep(new Model(hard, out, 1, { coarse: [{ cell: 0.12, from: 12 }, { cell: 0.3, from: 34 }], until: 90, outside: true })).add();
      if (!near) continue;
      const soft = buildScatter(map, null, x, y, x + CHUNK, y + CHUNK, (a, b) => !board(a, b) && !track(a, b));
      if (soft) this.keep(new Model(soft, out, 1, { coarse: [{ cell: 0.07, from: 7 }], until: 17, outside: true })).add();
      await slice.tick();
    }
    for (const k of ITEMS) this.held.set(k, this.keep(new Model(buildItem(k), out, 40, { until: 40 })));
    progress(0.74);

    const size = Math.min(4096, engine.renderer.capabilities.maxTextureSize), pic = await paintGround(engine, map, size);
    slice.rest(); this.picture = pic;
    const plane = new THREE.BufferGeometry(), R = 400; plane.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-R, -0.015, -R, R, -0.015, -R, R, -0.015, R, -R, -0.015, R]), 3)); plane.setIndex([0, 1, 2, 0, 2, 3]);
    this.ground = new THREE.Mesh(plane, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: groundLiveVertex, fragmentShader: groundLiveFragment, uniforms: { ...this.u, ...this.lamps[0], uPicture: { value: pic.town.texture }, uDesert: { value: pic.desert.texture }, uArea: { value: pic.area }, uSnow: this.snow }, side: THREE.DoubleSide, blending: THREE.NoBlending }));
    this.ground.frustumCulled = false; this.ground.renderOrder = 5;
    progress(0.8);
    this.casters = casters;
    this.minimap = await paintMinimap(map, MAP_SCALE, () => slice.tick());
    await this.warmUp(); slice.rest();
    progress(0.94);
  }
  private casters: THREE.InstancedBufferGeometry[] = [];
  private readonly standing: Model[] = [];
  private clock = 0;

  /** Rocks and plants of the desert beyond the map. */
  private wild(put: (q: Prop, h: null) => void): void {
    const { map } = this, r = new Rand(hashString(`${map.seed}~wild`)), stock = map.props.filter((p) => p.level === 0 && !p.buildingId && WILD[p.kind]), rail = railOf(map);
    for (let i = 0; i < 620 && stock.length > 0; i++) {
      const x = r.range(-45, map.width + 45), y = r.range(-45, map.height + 45), q = r.pick(stock), far = Math.max(-x, -y, x - map.width, y - map.height);
      if (far < 1.2 || (rail && Math.abs((rail.axis === 'y' ? x : y) - rail.at) < 3)) continue;
      put({ ...q, id: `wild_${i}`, x, y, solid: null, rot: r.int(0, 3) as Prop['rot'] }, null);
    }
  }

  private async warmUp(): Promise<void> {
    const s = new THREE.Scene(), g = new THREE.InstancedBufferGeometry();
    for (const [n, k] of [['position', 3], ['normal', 4], ['uv', 2], ['aCol', 4], ['aPar', 4], ['aBone', 4], ['aWgt', 4], ['aAt', 4], ['aSize', 1]] as const) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(3 * k), k));
    const skins = [false, true].flatMap((indoors) => [false, true].map((d) => this.material({ skin: true, indoors }, d, { uBones: { value: null } })));
    for (const m of [...this.mats.values(), ...skins, this.ground.material as THREE.Material, this.sky.material as THREE.Material, this.sprites.mesh.material as THREE.Material, this.caster]) s.add(new THREE.Mesh(g, m));
    await this.engine.renderer.compileAsync(s, this.cam);
    g.dispose(); for (const m of skins) m.dispose();
  }

  /** Sun and sky, once: nothing that casts a shadow in them ever moves. */
  private shine(): void {
    const { map, engine } = this, r = engine.renderer, n = QUALITY[this.quality].sun, W = map.width, H = map.height;
    this.sunMap?.depthTexture?.dispose(); this.sunMap?.dispose(); this.topMap?.depthTexture?.dispose(); this.topMap?.dispose();
    this.sunMap = depthMap(n); this.topMap = depthMap(Math.min(2048, n));
    const all = new Eye(); all.cull = false; all.lod = false;
    const list: THREE.Object3D[] = [], temp: Model[] = [];
    for (const g of this.casters) { const m = new Model(g, this.caster, 1); m.add(); m.gather(all, list); temp.push(m); }
    for (const m of this.standing) m.gather(all, list);
    const shoot = (t: THREE.WebGLRenderTarget, dir: THREE.Vector3, up: THREE.Vector3, to: THREE.Matrix4): void => {
      const c = new THREE.OrthographicCamera(), mid = new THREE.Vector3(W / 2, 3, H / 2);
      c.up.copy(up); c.position.copy(mid).addScaledVector(dir, 100); c.lookAt(mid); c.updateMatrixWorld(true);
      const b = new THREE.Box3(), v = new THREE.Vector3();
      for (const x of [-3, W + 3]) for (const y of [0, 9]) for (const z of [-3, H + 3]) b.expandByPoint(v.set(x, y, z).applyMatrix4(c.matrixWorldInverse));
      c.left = b.min.x; c.right = b.max.x; c.bottom = b.min.y; c.top = b.max.y; c.near = -b.max.z - 2; c.far = -b.min.z + 2; c.updateProjectionMatrix();
      const vp = this.caster.uniforms.uVP!.value as THREE.Matrix4; vp.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); this.caster.uniformsNeedUpdate = true;
      to.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vp);
      r.setRenderTarget(t); r.clear(true, true, false); this.scene.children = list; this.scene.overrideMaterial = this.caster; r.render(this.scene, this.cam); this.scene.overrideMaterial = null; r.setRenderTarget(null);
    };
    shoot(this.sunMap, this.sun, new THREE.Vector3(0, 1, 0), this.u.uSunMat!.value as THREE.Matrix4);
    shoot(this.topMap, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), this.u.uTopMat!.value as THREE.Matrix4);
    this.u.uShadow!.value = this.sunMap.depthTexture; this.u.uTop!.value = this.topMap.depthTexture;
    for (const m of this.standing) m.forget();
    for (const m of temp) m.release();
    this.lit = true;
  }

  resize(w: number, h: number, dpr: number): void { this.width = Math.max(1, w); this.height = Math.max(1, h); this.dpr = dpr; this.fit(); }
  setQuality(q: 'low' | 'medium' | 'high'): void {
    if (q !== this.quality) { if (QUALITY[q].sun !== QUALITY[this.quality].sun) this.lit = false; this.quality = q; this.pace.reset(); }
    this.eye.reach = QUALITY[q].reach; this.fit();
  }
  private fit(): void {
    const k = Math.min(this.dpr, QUALITY[this.quality].scale) * this.pace.ease, w = Math.round(this.width * k), h = Math.round(this.height * k), c = this.engine.canvas;
    this.stats.resolution = k;
    if (c.width !== w || c.height !== h) this.engine.renderer.setSize(w, h, false);
  }
  setDoor(id: string, open: boolean): void { if (open) this.open.add(id); else this.open.delete(id); }
  tune(o: { cull?: boolean; lod?: boolean }): void { if (o.cull !== undefined) this.eye.cull = o.cull; if (o.lod !== undefined) this.eye.lod = o.lod; }

  addBody(a: Appearance): Body {
    const key = JSON.stringify({ ...a, effect: undefined, victory: undefined, horse: undefined });
    let o = this.outfits.get(key); if (!o) { o = tailor(a); this.outfits.set(key, o); }
    const b = new Body(o, (indoors, decal, own) => this.material({ skin: true, indoors }, decal, own));
    this.bodies.add(b); return b;
  }
  removeBody(b: import('../../contracts').LiveBody): void { if (b instanceof Body && this.bodies.delete(b)) b.dispose(); }
  item(kind: LiveItem, x: number, y: number, z: number, yaw: number, scale = 1): void { this.held.get(kind)?.add(x, y, z, yaw, null, scale); }

  private aimCamera(f: LiveFrame): void {
    const { cam, eye } = this, cp = Math.cos(f.pitch), front = this.u.uFront!.value as THREE.Vector3, right = this.u.uRight!.value as THREE.Vector3, up = this.u.uUp!.value as THREE.Vector3;
    front.set(Math.sin(f.yaw) * cp, Math.sin(f.pitch), Math.cos(f.yaw) * cp); right.set(-Math.cos(f.yaw), 0, Math.sin(f.yaw)); up.crossVectors(right, front);
    cam.fov = (f.fov * 180) / Math.PI; cam.aspect = this.width / this.height; cam.near = NEAR; cam.far = FAR; cam.updateProjectionMatrix();
    cam.matrixWorld.makeBasis(right, up, front.clone().negate()).setPosition(f.eye[0], f.eye[1], f.eye[2]); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); eye.set(this.vp, eye.pos.set(f.eye[0], f.eye[1], f.eye[2]));
  }

  private look(f: LiveFrame): void {
    const { eye } = this;
    for (const h of this.houses) {
      h.inside = h.id === f.buildingId; h.shown[0] = h.shown[1] = 0;
      if (h.inside) { h.shown[f.level] = 2; const o = 1 - f.level; if (!eye.cull || h.stairs.some((s) => Math.hypot(s.x - f.x, s.y - f.y) < 7)) h.shown[o] = 1; }
      else if (!eye.cull || ((h.ajar || h.doors.some((d) => this.open.has(d))) && h.box.distanceToPoint(eye.pos) < 20 * eye.reach && eye.seesBox(h.box))) h.shown[0] = 2;
    }
    const own = this.houses.find((h) => h.inside);
    // One sees through a house whose doors stand open.
    // The camera may hang outside while the player stands in the doorway: then the walls are not around it.
    const b = own?.block, within = b !== undefined && eye.pos.x > b.x0 && eye.pos.x < b.x1 && eye.pos.z > b.y0 && eye.pos.z < b.y1;
    eye.screen.set(eye.pos, this.houses.filter((h) => h.shown[0] === 0 && h.shown[1] === 0).map((h) => h.block), own && within ? own.gaps.filter((g) => g.door === null || this.open.has(g.door)) : null);
  }

  private light(f: LiveFrame): void {
    const { u, map } = this, set = (k: string, a: readonly [number, number, number], m = 1): void => { (u[k]!.value as THREE.Vector3).set(a[0] * m, a[1] * m, a[2] * m); };
    const n = (this.night = f.night), veil = Math.min(1, f.hazeAmount * 1.7);
    set('uSunCol', [2.55, 2.08, 1.5], Math.min(1.15, 0.12 + f.sun * 3.2) * (1 - n * 0.75)); set('uAmbient', f.ambient, 0.92);
    // Fog carries the colour of the air after the tone curve's own darkening.
    set('uFogCol', f.haze, 0.78); u.uFlash!.value = f.flash; this.snow.value = f.snow; u.uNight!.value = n; u.uGlass!.value = Math.max(0, n - 0.1) * 1.1; u.uT!.value = f.time; u.uVeil!.value = veil;
    (u.uFog!.value as THREE.Vector4).set(0.0052 + f.hazeAmount * f.hazeAmount * 0.16 + n * 0.004, 1.6, 0, 0);
    (u.uMe!.value as THREE.Vector4).set(f.x, f.y, f.sight, Math.max(0, n - 0.25) / 0.75);
    ((this.sky.material as THREE.RawShaderMaterial).uniforms.uTint!.value as THREE.Vector3).set(...(f.ambient as [number, number, number]));
    const near = (inside: boolean): { x: number; y: number; z: number; r: number; c: number; k: number; d: number }[] => {
      const list = f.lights.filter((l) => l.indoors === inside).map((l) => ({ x: l.x, y: l.y, z: l.z, r: l.r, c: l.color, k: l.power, d: 0 }));
      for (const l of map.lights) {
        const h = l.buildingId ? this.houseOf.get(l.buildingId) : undefined, within = h !== undefined && l.x > h.box.min.x + 1 && l.x < h.box.max.x - 1 && l.y > h.box.min.z + 1 && l.y < h.box.max.z - 1;
        if (within !== inside || (within && (h.shown[l.level] < 2 || f.dark.has(h.id))) || (!within && (n < 0.05 || !f.lampLit(l.x, l.y)))) continue;
        const d = Math.hypot(l.x - f.eye[0], l.y - f.eye[2]); if (d > 34) continue;
        const flame = 1 - l.flicker * (0.12 + 0.1 * Math.sin(f.time * 9 + l.x * 7)), k = (within ? 0.5 + 0.6 * n : n) * flame, z = l.level * STOREY + l.z;
        list.push({ x: l.x, y: l.y, z, r: l.radius * 1.15, c: l.color, k, d });
        if (n > 0.05 || within) this.sprites.add('dot', l.x, l.y, z, 0.55, l.color, 0.5 * k, { glow: true });
      }
      list.sort((a, b) => a.d - b.d);
      if (f.lantern && n > 0.05 && inside === (f.buildingId !== null)) list.unshift({ x: f.x, y: f.y, z: f.level * STOREY + 1.25, r: f.sight * 1.15, c: 0xffb96a, k: 0.62 * n, d: 0 });
      return list;
    };
    [false, true].forEach((inside, i) => {
      const L = this.lamps[i]!, list = near(inside).slice(0, LAMPS), at = L.uLamp!.value as THREE.Vector4[], col = L.uLampCol!.value as THREE.Vector3[];
      list.forEach((l, k) => { at[k]!.set(l.x, l.z, l.y, l.r); const c = (s: number): number => Math.pow(((l.c >> s) & 255) / 255, 2.2) * l.k * 2.1; col[k]!.set(c(16), c(8), c(0)); });
      L.uLamps!.value = list.length;
    });
  }

  private find(m: NonNullable<LiveFrame['mark']>): Thing | null {
    let best: Thing | null = null, min = 1.7;
    for (const t of this.things) { if (t.level !== m.level) continue; if (m.refId && t.id === m.refId) return t; const d = Math.hypot(t.x - m.x, t.y - m.y); if (d < min) { min = d; best = t; } }
    return best;
  }
  /** A yellow line around one thing: its silhouette, minus itself. */
  private contour(f: LiveFrame, list: THREE.Object3D[]): void {
    const o = this.outline, t = f.mark ? this.find(f.mark) : null;
    if (t !== o.key) {
      o.key = t; o.geometry?.dispose(); o.geometry = null; for (const m of o.meshes) (m.material as THREE.Material).dispose(); o.meshes = [];
      if (t) {
        const g = (o.geometry = new THREE.InstancedBufferGeometry()); for (const [k, a] of Object.entries(t.geometry.attributes)) g.setAttribute(k, a); g.setIndex(t.geometry.getIndex()); g.instanceCount = 1;
        g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(t.fixed ? [0, t.z, 0, 0] : [t.x, t.z, t.y, t.turn]), 4)); g.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array([1]), 1));
        o.meshes = [0, 1].map((i) => {
          const m = this.material({}, false, { uInflate: { value: i ? 0.035 : 0 }, uTint: { value: new THREE.Vector4(0, 0, 0, 0) } });
          if (i) m.fragmentShader = 'precision highp float; uniform float uAlpha; out vec4 o; void main(){ o=vec4(1.,.80,.10,uAlpha); }'; m.uniforms.uAlpha = { value: 1 };
          Object.assign(m, { transparent: true, colorWrite: i === 1, depthWrite: false, depthFunc: THREE.LessEqualDepth, stencilWrite: true, stencilRef: 1, stencilFunc: i ? THREE.NotEqualStencilFunc : THREE.AlwaysStencilFunc, stencilZPass: i ? THREE.KeepStencilOp : THREE.ReplaceStencilOp, stencilZFail: i ? THREE.KeepStencilOp : THREE.ReplaceStencilOp });
          const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 20 + i; return mesh;
        });
      }
    }
    if (!t) return;
    const m = o.meshes[1]!.material as THREE.RawShaderMaterial, d = Math.hypot(t.x - f.eye[0], t.y - f.eye[2]);
    m.uniforms.uAlpha!.value = 0.75 + 0.25 * Math.sin(f.time * 5); m.uniforms.uInflate!.value = Math.min(0.12, 0.012 + d * 0.0045); m.uniformsNeedUpdate = true;
    list.push(...o.meshes);
  }

  render(f: LiveFrame): void {
    const { eye, scene, engine } = this, r = engine.renderer;
    if (r.getContext().isContextLost()) return;
    if (!this.lit) this.shine();
    this.clock = f.time; if (this.pace.frame(f.dtMs)) this.fit(); this.stats.fps = this.pace.fps; this.aimCamera(f); this.look(f); this.light(f);
    const list: THREE.Object3D[] = [], seen: Model[] = [], order: [number, THREE.Object3D[]][] = [];
    let tris = 4, drawn = 0, skipped = 0;
    for (const m of this.models) { const own: THREE.Object3D[] = []; tris += m.gather(eye, own); drawn += m.drawn; skipped += m.skipped; if (own.length > 0) { order.push([m.nearest, own]); seen.push(m); } }
    for (const b of this.bodies) {
      if (b.alpha <= 0.01) continue;
      b.step(f.dtMs / 1000);
      const d = Math.hypot(b.x - eye.pos.x, b.y - eye.pos.z);
      if (b.own && !b.hidden) { const q = b.dress(0, false); tris += q.tris; drawn++; order.push([0, [q.mesh]]); if (b.own.gun) order.push([0, [this.gunInHand(b, b.own.gun)]]); continue; }
      if (b.hidden || !eye.sees(b.x, b.z + 0.8, b.y, 1.1) || (eye.cull && !(b.indoors && f.buildingId) && eye.screen.hides(b.x, b.y, b.z + 0.8, 0.9))) { skipped++; continue; }
      const q = b.dress(d, eye.lod); tris += q.tris; drawn++; order.push([d, [q.mesh]]);
    }
    // From near to far: what is hidden is then never coloured.
    order.sort((a, b) => a[0] - b[0]); for (const o of order) for (const m of o[1]) list.push(m);
    list.push(this.ground, this.sky);
    this.contour(f, list);
    tris += this.sprites.flush() * 2; list.push(this.sprites.mesh);
    r.sortObjects = true; let i = 0; for (const o of list) if (o !== this.ground && o !== this.sky && o !== this.sprites.mesh && !this.outline.meshes.includes(o as THREE.Mesh)) o.renderOrder = i++ / 1e4;
    scene.children = list; r.setRenderTarget(null); r.info.autoReset = true; r.clear(true, true, true); r.render(scene, this.cam); scene.children = [];
    for (const m of this.held.values()) m.clear();
    Object.assign(this.stats, { calls: r.info.render.calls, triangles: tris, drawn, skipped });
  }

  /** The player's own gun tilts with the look; everybody else's lies level. */
  private gunInHand(b: Body, g: NonNullable<OwnBody['gun']>): THREE.Mesh {
    let own = this.ownGun;
    if (!own) {
      const geometry = buildItem('revolver'), uGrip = { value: new THREE.Matrix4() };
      const mats = [false, true].map((indoors) => this.material({ grip: true, indoors }, false, { uGrip, uTint: { value: new THREE.Vector4(0, 0, 0, 0) }, uAlpha: { value: 1 } }));
      const mesh = new THREE.Mesh(geometry, mats[0]); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; own = this.ownGun = { mesh, mats, at: uGrip.value };
    }
    own.at.makeRotationFromEuler(new THREE.Euler(-g.pitch, g.yaw, 0, 'YXZ')).scale(new THREE.Vector3(g.scale, g.scale, g.scale)).setPosition(g.x, g.z, g.y);
    own.mesh.material = own.mats[b.indoors ? 1 : 0]!; return own.mesh;
  }
  private ownGun: { mesh: THREE.Mesh; mats: THREE.RawShaderMaterial[]; at: THREE.Matrix4 } | null = null;

  project(x: number, y: number, z: number, out: { x: number; y: number }): boolean {
    const m = this.vp.elements, w = m[3]! * x + m[7]! * z + m[11]! * y + m[15]!;
    const px = m[0]! * x + m[4]! * z + m[8]! * y + m[12]!, py = m[1]! * x + m[5]! * z + m[9]! * y + m[13]!, k = 1 / Math.max(0.05, Math.abs(w));
    out.x = (px * k * 0.5 + 0.5) * this.width; out.y = (0.5 - py * k * 0.5) * this.height;
    return w > 0.05;
  }

  dispose(): void {
    if (this.ownGun) { this.ownGun.mesh.geometry.dispose(); for (const m of this.ownGun.mats) m.dispose(); }
    for (const b of this.bodies) b.dispose(); for (const m of this.models) m.dispose(); for (const o of this.outfits.values()) { o.fine.dispose(); o.coarse.dispose(); }
    for (const m of this.mats.values()) m.dispose(); for (const t of [this.sunMap, this.topMap]) { t?.depthTexture?.dispose(); t?.dispose(); } this.picture?.town.dispose(); this.picture?.desert.dispose();
    this.outline.geometry?.dispose(); this.lib.dispose(); this.sheet.dispose(); this.sprites.dispose(); this.caster.dispose(); this.decals.canvas.width = this.decals.canvas.height = 1; this.engine.dispose();
  }
}
