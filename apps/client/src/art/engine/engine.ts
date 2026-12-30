import * as THREE from 'three';
import { PX_PER_UNIT } from '@deadwood/shared';
import { LAYER_COUNT, LAYER_FRAGMENT, LAYER_SIZE } from '../materials/layers';
import {
  MAX_POSES, SKIN_AMBIENT, STATIC_AMBIENT, blitFragment, blitVertex, depthFragment, depthVertex, glowFragment, glowVertex,
  litFragment, litVertex, type ShaderVariant,
} from '../materials/shaders';
import { LightRig, type LightPreset } from './light';

export const SHADOW_W = 4096;
export const SHADOW_H = 2048;
/** Side of the off-screen target that frames are drawn into before being copied to a page. */
export const TARGET = 2048;
export const POSE_TILE = 184;

const C30 = Math.cos(Math.PI / 6);
/** Unit vector towards the isometric camera (three.js axes). */
export const ISO_EYE = new THREE.Vector3(C30 / Math.SQRT2, 0.5, C30 / Math.SQRT2);

type U = Record<string, { value: unknown }>;

/** Placeholder for the decal slot until a sheet is bound. */
const whiteTexture = (): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};

/**
 * One WebGL context with everything needed to light and draw procedural geometry: the detail texture array, the
 * key+sky shadow atlas and the shared materials. The baker and every live stage own one each.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly layers: THREE.WebGLArrayRenderTarget;
  readonly shadow: THREE.WebGLRenderTarget;
  readonly target: THREE.WebGLRenderTarget | null;
  readonly staticRig: LightRig;
  readonly skinRig: LightRig;
  readonly lit: THREE.RawShaderMaterial;
  /** Same shader, blended over what is below: lettering, posters and other decals. */
  readonly litDecal: THREE.RawShaderMaterial;
  readonly skinDecal: THREE.RawShaderMaterial;
  readonly skinLiveDecal: THREE.RawShaderMaterial;
  /** Writes depth but no colour, so something baked apart is still hidden by what stands in front of it. */
  readonly occluder: THREE.RawShaderMaterial;
  readonly litDepth: THREE.RawShaderMaterial;
  /** Skinned, one shadow tile set per pose (sprite baking). */
  readonly skin: THREE.RawShaderMaterial;
  readonly skinDepth: THREE.RawShaderMaterial;
  /** Skinned, lit by the static rig (live scenes). */
  readonly skinLive: THREE.RawShaderMaterial;
  readonly skinLiveDepth: THREE.RawShaderMaterial;
  readonly glow: THREE.RawShaderMaterial;
  readonly vp = { value: new THREE.Matrix4() };
  readonly eye = { value: new THREE.Vector4(ISO_EYE.x, ISO_EYE.y, ISO_EYE.z, 0) };
  readonly fog = { value: new THREE.Vector4(0, 0, 0, 0) };
  readonly fogCol = { value: new THREE.Vector3() };
  readonly bones: { value: THREE.DataTexture | null } = { value: null };
  readonly rows = { value: new Array<number>(MAX_POSES).fill(0) };
  readonly cells = { value: Array.from({ length: MAX_POSES }, () => new THREE.Vector4(1, 1, 0, 0)) };
  readonly count = { value: 1 };
  readonly decal: { value: THREE.Texture };
  readonly poseCols = Math.floor(SHADOW_W / POSE_TILE);
  /** How many poses fit in the shadow atlas at once. */
  readonly posesPerBatch: number;
  private readonly blitScene = new THREE.Scene();
  private readonly blitMat: THREE.RawShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly white = whiteTexture();
  readonly maxAniso: number;

  constructor(opts: { canvas?: HTMLCanvasElement; bake: boolean; antialias?: boolean; stencil?: boolean; alpha?: boolean }) {
    this.canvas = opts.canvas ?? document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: opts.alpha ?? true, stencil: opts.stencil ?? false, antialias: opts.antialias ?? false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.autoClear = false;
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // shaders encode sRGB themselves so MSAA resolves in display space
    r.toneMapping = THREE.NoToneMapping;
    r.setPixelRatio(1);
    r.setClearColor(0x000000, 0);
    this.maxAniso = r.capabilities.getMaxAnisotropy();
    if (opts.bake) r.setSize(TARGET, TARGET, false);
    this.scene.matrixWorldAutoUpdate = false;
    this.blitScene.matrixWorldAutoUpdate = false;

    this.layers = new THREE.WebGLArrayRenderTarget(LAYER_SIZE, LAYER_SIZE, LAYER_COUNT, {
      depthBuffer: false, generateMipmaps: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: Math.min(8, this.maxAniso),
    });
    const lt = this.layers.texture; // DataArrayTexture defaults to nearest filtering whatever the options say
    lt.magFilter = THREE.LinearFilter; lt.minFilter = THREE.LinearMipmapLinearFilter; lt.wrapS = lt.wrapT = THREE.RepeatWrapping; lt.anisotropy = Math.min(8, this.maxAniso);
    const depth = new THREE.DepthTexture(SHADOW_W, SHADOW_H, THREE.UnsignedShortType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.magFilter = THREE.LinearFilter;
    depth.minFilter = THREE.LinearFilter;
    this.shadow = new THREE.WebGLRenderTarget(SHADOW_W, SHADOW_H, { depthTexture: depth, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
    const maxSamples = r.capabilities.maxSamples;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    this.target = opts.bake
      ? new THREE.WebGLRenderTarget(TARGET, TARGET, { samples: Math.min(memory < 8 ? 4 : 8, maxSamples), generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, resolveDepthBuffer: false })
      : null;

    this.staticRig = new LightRig('static', depth, SHADOW_W, SHADOW_H, null);
    const rowsN = Math.floor(SHADOW_H / POSE_TILE);
    this.skinRig = new LightRig('skin', depth, SHADOW_W, SHADOW_H, { cols: this.poseCols, tile: POSE_TILE });
    this.posesPerBatch = Math.min(MAX_POSES, Math.floor((this.poseCols * rowsN) / (SKIN_AMBIENT + 1)));
    this.decal = { value: this.white };

    const st: ShaderVariant = { skin: false, views: STATIC_AMBIENT + 1, grid: false };
    const sk: ShaderVariant = { skin: true, views: SKIN_AMBIENT + 1, grid: true };
    const live: ShaderVariant = { skin: true, views: STATIC_AMBIENT + 1, grid: false };
    const common: U = { uVP: this.vp, uTex: { value: this.layers.texture }, uDecal: this.decal, uEye: this.eye, uFog: this.fog, uFogCol: this.fogCol, uInflate: { value: 0 }, uTint: { value: new THREE.Vector4(0, 0, 0, 0) } };
    const skinU: U = { uBones: this.bones, uRow: this.rows, uCell: this.cells, uCount: this.count };
    const mat = (vertexShader: string, fragmentShader: string, uniforms: U, extra: THREE.ShaderMaterialParameters = {}): THREE.RawShaderMaterial =>
      new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, side: THREE.DoubleSide, blending: THREE.NoBlending, ...extra });
    const su = this.staticRig.uniforms as unknown as U, ku = this.skinRig.uniforms as unknown as U;
    // Source-over colour; the alpha of the surface underneath is kept.
    const over: THREE.ShaderMaterialParameters = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, depthWrite: false };
    this.lit = mat(litVertex(st), litFragment(st), { ...common, ...su });
    this.litDecal = mat(litVertex(st), litFragment(st), { ...common, ...su }, over);
    this.skinDecal = mat(litVertex(sk), litFragment(sk), { ...common, ...skinU, ...ku }, over);
    this.skinLiveDecal = mat(litVertex(live), litFragment(live), { ...common, ...skinU, ...su }, over);
    this.occluder = mat(`precision highp float; in vec3 position; uniform mat4 modelMatrix, uVP; void main(){ gl_Position=uVP*modelMatrix*vec4(position,1.); }`, 'precision highp float; out vec4 o; void main(){ o=vec4(0.); }', { uVP: this.vp }, { colorWrite: false });
    this.litDepth = mat(depthVertex(st), depthFragment, { uL: su.uL!, uTile: su.uTile!, uGrid: su.uGrid! }, { colorWrite: false });
    this.skin = mat(litVertex(sk), litFragment(sk), { ...common, ...skinU, ...ku });
    this.skinDepth = mat(depthVertex(sk), depthFragment, { ...skinU, uL: ku.uL!, uTile: ku.uTile!, uGrid: ku.uGrid! }, { colorWrite: false });
    this.skinLive = mat(litVertex(live), litFragment(live), { ...common, ...skinU, ...su });
    this.skinLiveDepth = mat(depthVertex(live), depthFragment, { ...skinU, uL: su.uL!, uTile: su.uTile!, uGrid: su.uGrid! }, { colorWrite: false });
    this.glow = mat(glowVertex, glowFragment, { uVP: this.vp }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthWrite: false, transparent: true });
    this.blitMat = mat(blitVertex, blitFragment, { uSrc: { value: this.target?.texture ?? null }, uPx: { value: new THREE.Vector2(1 / TARGET, 1 / TARGET) }, uSharp: { value: 0.22 } }, { depthTest: false, depthWrite: false });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const full = new THREE.Mesh(tri, this.blitMat);
    full.frustumCulled = false;
    this.blitScene.add(full);
    this.paintLayers(tri);
  }

  /** Runs the procedural texture shader once per layer. */
  private paintLayers(tri: THREE.BufferGeometry): void {
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: blitVertex, fragmentShader: LAYER_FRAGMENT, uniforms: { uLayer: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const mesh = new THREE.Mesh(tri, m);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    for (let i = 0; i < LAYER_COUNT; i++) {
      (m.uniforms.uLayer as { value: number }).value = i;
      m.uniformsNeedUpdate = true;
      if (i === LAYER_COUNT - 1) this.layers.texture.generateMipmaps = true; // one mip chain for the whole array, at the end
      this.renderer.setRenderTarget(this.layers, i);
      this.renderer.render(scene, this.cam);
    }
    this.renderer.setRenderTarget(null);
    m.dispose();
  }

  /** Compiles shaders without stalling the page when the driver supports it. */
  async warmUp(kind: 'town' | 'character' | 'live'): Promise<void> {
    const g = new THREE.InstancedBufferGeometry();
    for (const [n, s] of [['position', 3], ['normal', 4], ['uv', 2], ['aCol', 4], ['aPar', 4], ['aBone', 4], ['aWgt', 4]] as const) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(3 * s), s));
    g.instanceCount = 1;
    const mats = kind === 'town' ? [this.lit, this.litDecal, this.occluder, this.litDepth] : kind === 'character' ? [this.skin, this.skinDepth] : [this.lit, this.litDecal, this.litDepth, this.skinLive, this.skinLiveDecal, this.skinLiveDepth, this.glow];
    const s = new THREE.Scene();
    for (const m of mats) s.add(new THREE.Mesh(g, m));
    if (this.target) this.renderer.setRenderTarget(this.target);
    const done = this.renderer.compileAsync(s, this.cam);
    this.renderer.setRenderTarget(null);
    await done;
    g.dispose();
  }

  mesh(geometry: THREE.InstancedBufferGeometry, material: THREE.Material = this.lit): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material | THREE.Material[]> {
    const over = material === this.lit ? this.litDecal : material === this.skin ? this.skinDecal : material === this.skinLive ? this.skinLiveDecal : null;
    const m = new THREE.Mesh(geometry, over && geometry.groups.length > 1 ? [material, over] : material);
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private draw(list: THREE.Object3D[], override: THREE.Material | null, instances: number): void {
    for (const o of list) {
      const g = (o as THREE.Mesh).geometry;
      if (g instanceof THREE.InstancedBufferGeometry) g.instanceCount = instances;
    }
    this.scene.children = list;
    this.scene.overrideMaterial = override;
    this.renderer.render(this.scene, this.cam);
    this.scene.children = [];
    this.scene.overrideMaterial = null;
  }

  /** Renders the key shadow map and the sky occlusion maps for a region. Valid until the next call. */
  lightStatic(box: THREE.Box3, casters: THREE.Object3D[], preset: LightPreset): void {
    this.staticRig.setPreset(preset);
    this.staticRig.fit(box);
    this.renderer.setRenderTarget(this.shadow);
    this.renderer.clear(true, true, false);
    this.draw(casters, this.litDepth, this.staticRig.views);
  }

  /** Shadow tiles for the poses currently in `rows`. */
  lightPoses(box: THREE.Box3, mesh: THREE.Mesh, n: number, preset: LightPreset): void {
    this.skinRig.setPreset(preset);
    this.skinRig.fit(box);
    this.count.value = n;
    this.renderer.setRenderTarget(this.shadow);
    this.renderer.clear(true, true, false);
    this.draw([mesh], this.skinDepth, n * this.skinRig.views);
  }

  /**
   * Isometric projection matching worldToScreen exactly: world point whose zoom-1 screen position is (sx, sy) lands on
   * pixel ((sx - ox) * scale, (sy - oy) * scale) of the target.
   */
  isoCamera(ox: number, oy: number, scale: number, size = TARGET): void {
    const k = PX_PER_UNIT * scale * (2 / size);
    const r = 1 / Math.SQRT2;
    const x0 = -1 - ox * scale * (2 / size), y0 = 1 + oy * scale * (2 / size);
    const D = 1 / 160;
    const e = ISO_EYE;
    // screen y grows downwards by (x+z)*sin30/sqrt2 - y*cos30
    this.vp.value.set(
      r * k, 0, -r * k, x0,
      -r * 0.5 * k, C30 * k, -r * 0.5 * k, y0,
      -e.x * D, -e.y * D, -e.z * D, 0,
      0, 0, 0, 1,
    );
    this.eye.value.set(e.x, e.y, e.z, 0);
  }

  /** Centres the depth range on a world point; needed because towns are larger than the fixed range. */
  isoDepthCentre(p: { x: number; y: number; z: number }): void {
    const m = this.vp.value.elements;
    m[14] = -(m[2]! * p.x + m[6]! * p.y + m[10]! * p.z);
  }

  /** Part of the target (top-left origin) that drawing may touch; null = all of it. */
  region: { x: number; y: number; w: number; h: number } | null = null;

  drawToTarget(list: THREE.Object3D[], instances = 1, clear = true): void {
    const t = this.target as THREE.WebGLRenderTarget, q = this.region;
    if (clear) { t.scissorTest = false; this.renderer.setRenderTarget(t); this.renderer.clear(true, true, false); }
    t.scissorTest = q !== null;
    if (q) t.scissor.set(q.x, TARGET - q.y - q.h, q.w, q.h);
    this.renderer.setRenderTarget(t);
    this.draw(list, null, instances);
  }

  /** Direct drawing for live scenes. */
  drawLive(list: THREE.Object3D[]): void { this.draw(list, null, 1); }
  /** Depth-only pass of a live scene: `views` instances, one per tile of the rig that `material` is bound to. */
  drawDepth(target: THREE.WebGLRenderTarget, list: THREE.Object3D[], material: THREE.Material, views: number, clear: boolean): void {
    this.renderer.setRenderTarget(target);
    if (clear) this.renderer.clear(true, true, false);
    this.draw(list, material, views);
    this.renderer.setRenderTarget(null);
  }

  /** Resolves the target onto the canvas and copies a region (top-left origin) into a page. */
  copyOut(ctx: CanvasRenderingContext2D, w: number, h: number, dx: number, dy: number, sx = 0, sy = 0): void {
    const r = this.renderer;
    r.setRenderTarget(null);
    r.setScissorTest(true);
    r.setScissor(sx, TARGET - sy - h, w, h); // logical size equals the drawing buffer: pixel ratio is 1
    r.clear(true, false, false);
    r.render(this.blitScene, this.cam);
    r.setScissorTest(false);
    ctx.drawImage(this.canvas, sx, sy, w, h, dx, dy, w, h);
  }

  /** Frees the multisampled target (up to 270 MB) between bakes; it comes back by itself with the next one. */
  rest(): void { this.target?.dispose(); }

  dispose(): void {
    this.layers.dispose();
    this.shadow.depthTexture?.dispose();
    this.shadow.dispose();
    this.target?.dispose();
    this.white.dispose();
    for (const m of [this.occluder, this.litDecal, this.skinDecal, this.skinLiveDecal, this.lit, this.litDepth, this.skin, this.skinDepth, this.skinLive, this.skinLiveDepth, this.glow, this.blitMat]) m.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
