import Phaser from 'phaser';
import type { Mood } from '../scene/mood';
import type { LightBuffers } from './lightmap';
import type { ViewTransform } from './view';

export const COMPOSITE_PIPELINE = 'DeadwoodComposite';

/** State the composite reads every frame; owned and written by the scene. */
export interface CompositeState {
  view: ViewTransform;
  mood: Mood;
  lights: LightBuffers;
  time: number;
  /** Viewer in world tiles, floor height in projected pixels, and sight radius. */
  playerX: number;
  playerY: number;
  floorPx: number;
  sight: number;
  /** 0..1: how much the outside is dimmed because the viewer is indoors. */
  indoors: number;
  /** 0..1: the trial spotlight, centred on projected pixels. */
  spot: number;
  spotX: number;
  spotY: number;
  spotR: number;
  mapWidth: number;
  mapHeight: number;
  /** Line-of-sight shading strength (0 for ghosts and before the first snapshot). */
  los: number;
  noise: WebGLTexture | null;
  /** 0 low, 1 medium, 2 high. */
  quality: number;
}

const FRAGMENT = `
#define SHADER_NAME DEADWOOD_COMPOSITE_FS
precision highp float;
uniform sampler2D uMainSampler;
uniform sampler2D uLight;
uniform sampler2D uMask;
uniform sampler2D uNoise;
uniform vec4 uView;      // centre x, y, zoom, floor height
uniform vec2 uSize;
uniform vec2 uMap;
uniform vec4 uPlayer;    // x, y, sight, line-of-sight strength
uniform vec3 uShadows;
uniform vec3 uHighlights;
uniform vec4 uTone;      // saturation, contrast, vignette, clouds
uniform vec4 uHaze;      // rgb, amount
uniform vec4 uWeather;   // storm, rain, dust, wind
uniform vec4 uFocus;     // indoors, unseen brightness, night, lightning
uniform vec4 uSpot;      // x, y, radius, amount
uniform float uTime;
varying vec2 outTexCoord;

float noise(vec2 p) { return texture2D(uNoise, p).r; }

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 27183.31); }
/** One curtain of falling streaks, fixed to the town so that it slides with the camera. */
float curtain(vec2 p, float scale, float speed) {
  p = vec2(p.x + p.y * 0.2, p.y) * scale;
  float column = floor(p.x / 9.0);
  float drop = hash(vec2(column, scale));
  float y = p.y / 210.0 - uTime * speed * (0.85 + 0.3 * drop) + drop * 17.0;
  float on = step(0.62, hash(vec2(column, floor(y))));
  float x = abs(fract(p.x / 9.0) - 0.5) * 9.0;
  float t = fract(y);
  return on * (1.0 - smoothstep(0.35, 1.25, x)) * smoothstep(0.55, 0.92, t) * (1.0 - smoothstep(0.95, 1.0, t));
}

void main() {
  vec2 uv = outTexCoord;
  vec2 px = vec2(uv.x, 1.0 - uv.y) * uSize;
  vec2 proj = (px - uSize * 0.5) / uView.z + uView.xy;
  float b = (proj.y + uView.w) / 32.0;
  float a = proj.x / 64.0;
  vec2 world = vec2(a + b, b - a) * 0.5;
  float dist = distance(world, uPlayer.xy);

  vec3 scene = texture2D(uMainSampler, uv).rgb;
  vec3 light = texture2D(uLight, uv).rgb * 2.0;

  vec2 mask = texture2D(uMask, uv).rg;
  float seen = mix(1.0, smoothstep(0.08, 0.92, mask.r), uPlayer.w);
  float room = mask.g;
  float inside = uFocus.x;

  // Drifting clouds, only outdoors.
#ifdef CLOUDS
  if (uTone.w > 0.01) {
    vec2 c = world * 0.0105 + vec2(uTime * 0.0042, -uTime * 0.0026) * (0.6 + uWeather.w);
    float cloud = smoothstep(0.47, 0.66, noise(c) * 0.72 + noise(c * 2.7 + 0.31) * 0.28);
    light *= 1.0 - cloud * uTone.w * (1.0 - room * inside);
  }
#endif

  // Out of sight: dimmer, flatter, a little cooler.
  float shade = mix(uFocus.y, 1.0, seen);
  shade *= mix(1.0, mix(0.42, 0.26, uFocus.z), inside * (1.0 - room));
  light *= shade;
  light += uFocus.w * vec3(0.75, 0.85, 1.15) * mix(0.35, 1.0, seen);

  vec3 col = scene * light;
  // Strong lamps bloom a little beyond white instead of clipping.
  col += scene * max(light - 1.05, 0.0) * 0.22 + max(light - 1.25, 0.0) * 0.05;
  col = mix(col, 1.0 - exp(-col * 1.55), smoothstep(0.62, 1.25, max(col.r, max(col.g, col.b))) * 0.6);

  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  float keep = uTone.x * mix(0.6, 1.0, max(seen, 1.0 - uFocus.z * 0.8));
  col = mix(vec3(luma), col, keep);
  col = (col - 0.42) * uTone.y + 0.42;
  col += uShadows * (1.0 - smoothstep(0.0, 0.55, luma)) + uHighlights * smoothstep(0.45, 1.0, luma);

  // Air: a breath of dust everywhere, a wall of it in a sandstorm, and the horizon beyond the town.
  float outdoors = 1.0 - room * inside;
  float air = uHaze.a;
  vec2 drift = world * vec2(0.030, 0.024) - vec2(uTime * 0.05, uTime * -0.032) * (0.3 + uWeather.w);
  float gust = 0.0;
#ifdef CLOUDS
  gust = noise(drift) * 0.6 + noise(drift * 2.3 + vec2(uTime * -0.03, 0.4)) * 0.4;
  air *= 0.45 + 1.1 * gust;
#endif
  float storm = max(uWeather.x, uWeather.z * 0.3);
  if (storm > 0.01) {
    float far = smoothstep(uPlayer.z * 0.45, uPlayer.z * 1.15, dist);
    air += storm * (0.16 + 0.42 * gust * gust + 0.72 * far * uWeather.x);
  }
  air *= outdoors * mix(0.55, 1.0, 1.0 - uFocus.z * 0.5);
  vec2 edge = max(-world, world - uMap);
  float beyond = smoothstep(-5.0, 3.0, max(edge.x, edge.y) + (gust - 0.5) * 3.0);
  air = max(clamp(air, 0.0, 0.93), beyond);
  vec3 haze = uHaze.rgb;
  haze = mix(haze, vec3(0.80, 0.55, 0.33) * (1.0 - 0.62 * uFocus.z), clamp(uWeather.x + uWeather.z * 0.5, 0.0, 1.0));
  col = mix(col, haze * (0.86 + 0.24 * gust), air);

  if (uWeather.y > 0.01) {
    float drops = curtain(proj, 1.0, 5.2) * 0.8 + curtain(proj + 77.0, 1.6, 4.4) * 0.5;
    col += drops * uWeather.y * outdoors * mix(vec3(0.24, 0.27, 0.31), vec3(0.12, 0.14, 0.2), uFocus.z);
  }

  // Trial spotlight.
  if (uSpot.w > 0.01) {
    vec2 s = (proj - uSpot.xy) / vec2(uSpot.z, uSpot.z * 0.62);
    float ring = 1.0 - smoothstep(0.55, 1.35, length(s));
    col *= mix(1.0, 0.62 + 0.5 * ring, uSpot.w);
  }

  vec2 v = (uv - 0.5) * vec2(1.06, 1.0);
  col *= 1.0 - uTone.z * smoothstep(0.22, 0.82, length(v)) ;

  // Dither: eight bits are not enough for a slow night gradient.
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 200.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

/** Final image: scene x light, line of sight, weather and colour grading in one pass. */
export class CompositePipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  /** Set right after creation: Phaser instantiates post pipelines itself. */
  static state: CompositeState | null = null;

  constructor(game: Phaser.Game) {
    super({
      game,
      name: COMPOSITE_PIPELINE,
      renderTarget: true,
      shaders: [
        { name: 'low', fragShader: FRAGMENT },
        { name: 'full', fragShader: FRAGMENT.replace('precision highp float;', '#define CLOUDS\nprecision highp float;') },
      ],
    });
  }

  override onDraw(source: Phaser.Renderer.WebGL.RenderTarget): void {
    const s = CompositePipeline.state;
    const shader = this.shaders[s && s.quality > 0 ? 1 : 0];
    if (!s || !shader) {
      this.bindAndDraw(source);
      return;
    }
    const gl = this.gl;
    const g = s.mood.grade;
    const v = s.view;
    this.bind(shader);
    const set = (unit: number, texture: WebGLTexture | null, name: string) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      this.set1i(name, unit);
    };
    set(1, s.lights.lightTexture, 'uLight');
    set(2, s.lights.maskTexture, 'uMask');
    set(3, s.noise, 'uNoise');
    this.set4f('uView', v.cx, v.cy, v.zoom, s.floorPx);
    this.set2f('uSize', v.width, v.height);
    this.set2f('uMap', s.mapWidth, s.mapHeight);
    this.set4f('uPlayer', s.playerX, s.playerY, s.sight, s.los);
    this.set3f('uShadows', g.shadows[0], g.shadows[1], g.shadows[2]);
    this.set3f('uHighlights', g.highlights[0], g.highlights[1], g.highlights[2]);
    this.set4f('uTone', g.saturation, g.contrast, g.vignette, g.clouds);
    this.set4f('uHaze', g.haze[0], g.haze[1], g.haze[2], g.hazeAmount);
    this.set4f('uWeather', s.mood.storm, s.mood.rain, s.mood.dust, s.mood.wind);
    this.set4f('uFocus', s.indoors, g.unseen, g.night, s.mood.flash);
    this.set4f('uSpot', s.spotX, s.spotY, s.spotR, s.spot);
    this.set1f('uTime', s.time);
    this.bindAndDraw(source, undefined, true, true, shader);
    for (let unit = 3; unit > 0; unit--) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
  }
}
