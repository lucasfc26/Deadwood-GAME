import Phaser from 'phaser';

/**
 * Phaser's multi-texture batch with extra blend effects chosen per sprite, so that cutaways, glows and silhouettes
 * never break a batch or need another pass.
 */
export const Effect = {
  normal: 0,
  /** Flat colour with the sprite's shape. */
  fill: 1,
  /** Fades around the local player: buildings between them and the camera open like a cutaway drawing. */
  cutout: 3,
  /** Adds light instead of covering (premultiplied colour with zero alpha). */
  additive: 4,
  additiveCutout: 5,
} as const;
export type EffectId = (typeof Effect)[keyof typeof Effect];

const FRAGMENT = `
#define SHADER_NAME DEADWOOD_WORLD_FS
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uMainSampler[%count%];
uniform vec4 uCut;
uniform float uCutAlpha;
varying vec2 outTexCoord;
varying float outTexId;
varying float outTintEffect;
varying vec4 outTint;
void main ()
{
    vec4 texture;
    %forloop%
    vec4 texel = vec4(outTint.bgr * outTint.a, outTint.a);
    vec4 color = texture * texel;
    if (outTintEffect > 0.5) {
        if (outTintEffect < 1.5) color = texel * texture.a;
        else {
            if (outTintEffect < 3.5 || outTintEffect > 4.5) {
                vec2 d = (gl_FragCoord.xy - uCut.xy) / max(uCut.zw, vec2(1.0));
                color *= mix(uCutAlpha, 1.0, smoothstep(0.62, 1.0, length(d)));
            }
            if (outTintEffect > 3.5) color.a = 0.0;
        }
    }
    gl_FragColor = color;
}`;

export const WORLD_PIPELINE = 'DeadwoodWorld';

export class WorldPipeline extends Phaser.Renderer.WebGL.Pipelines.MultiPipeline {
  constructor(game: Phaser.Game) {
    super({ game, name: WORLD_PIPELINE, fragShader: FRAGMENT });
  }

  setCutout(x: number, y: number, rx: number, ry: number, alpha: number): void {
    this.set4f('uCut', x, y, rx, ry);
    this.set1f('uCutAlpha', alpha);
  }
}
