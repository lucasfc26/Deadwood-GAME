import * as THREE from 'three';
import { SHADOW_H, SHADOW_W, type Engine } from '../engine/engine';
import { LightRig, type LightPreset } from '../engine/light';

type U = Record<string, { value: unknown }>;

/** Atlas of the key light and the sky lights, as big as the baker's. */
export function shadowTarget(): THREE.WebGLRenderTarget {
  const depth = new THREE.DepthTexture(SHADOW_W, SHADOW_H, THREE.UnsignedShortType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.magFilter = depth.minFilter = THREE.LinearFilter;
  return new THREE.WebGLRenderTarget(SHADOW_W, SHADOW_H, { depthTexture: depth, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
}

/** A light set-up of its own for the actors: tight shadow maps around them, and light that flatters faces. */
export class LiveRig {
  readonly target = shadowTarget();
  readonly rig: LightRig;
  readonly lit: THREE.RawShaderMaterial; readonly litDecal: THREE.RawShaderMaterial; readonly litDepth: THREE.RawShaderMaterial;
  readonly skin: THREE.RawShaderMaterial; readonly skinDecal: THREE.RawShaderMaterial; readonly skinDepth: THREE.RawShaderMaterial;
  constructor(private readonly engine: Engine) {
    this.rig = new LightRig('static', this.target.depthTexture as THREE.DepthTexture, SHADOW_W, SHADOW_H, null);
    const own = this.rig.uniforms as unknown as U;
    // Same shader source as the engine's materials, so the compiled program is shared.
    const bind = (m: THREE.RawShaderMaterial): THREE.RawShaderMaterial => {
      const u: U = {};
      for (const k of Object.keys(m.uniforms)) u[k] = own[k] ?? (m.uniforms[k] as { value: unknown });
      const { vertexShader, fragmentShader, side, blending, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha, transparent, depthWrite, colorWrite } = m;
      return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, vertexShader, fragmentShader, side, blending, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha, transparent, depthWrite, colorWrite });
    };
    this.lit = bind(engine.lit); this.litDecal = bind(engine.litDecal); this.litDepth = bind(engine.litDepth);
    this.skin = bind(engine.skinLive); this.skinDecal = bind(engine.skinLiveDecal); this.skinDepth = bind(engine.skinLiveDepth);
  }
  mesh(g: THREE.InstancedBufferGeometry): THREE.Mesh { const m = this.engine.mesh(g); m.material = g.groups.length > 1 ? [this.lit, this.litDecal] : this.lit; return m; }
  fit(box: THREE.Box3, preset: LightPreset): void { this.rig.setPreset(preset); this.rig.fit(box); }
  /** Redraws the shadow maps; props first, then the skinned actors on top. */
  shadows(props: THREE.Object3D[], actors: THREE.Object3D[]): void {
    this.engine.drawDepth(this.target, props, this.litDepth, this.rig.views, true);
    this.engine.drawDepth(this.target, actors, this.skinDepth, this.rig.views, false);
  }
  dispose(): void {
    for (const m of [this.lit, this.litDecal, this.litDepth, this.skin, this.skinDecal, this.skinDepth]) m.dispose();
    this.target.depthTexture?.dispose(); this.target.dispose();
  }
}
