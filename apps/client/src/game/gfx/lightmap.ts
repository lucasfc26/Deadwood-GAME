import type Phaser from 'phaser';
import { Geometry, VERTEX_FLOATS } from '../sim/sight-field';
import type { ViewTransform } from './view';
import type { Cutout } from './world-batch';

type RGB = readonly [number, number, number];

/** GPU copy of a light's (or the viewer's) visibility geometry. */
export interface LightMesh {
  buffer: WebGLBuffer;
  vertices: number;
  capacity: number;
}

const VS = `
attribute vec2 aPos;
attribute vec3 aRel;
uniform vec4 uView;
varying vec3 vRel;
void main() {
  gl_Position = vec4((aPos.x - uView.x) * uView.z, (uView.y - aPos.y) * uView.w, 0.0, 1.0);
  vRel = aRel;
}`;
/** Smooth falloff that reaches exactly zero at the radius, measured in the world and not on the screen. */
const FS_LIGHT = `
precision highp float;
uniform vec3 uColor;
uniform float uInvRadius;
uniform float uCore;
varying vec3 vRel;
void main() {
  float d2 = dot(vRel, vRel) * uInvRadius * uInvRadius;
  float f = max(0.0, 1.0 - d2);
  f = f * f * (1.0 - uCore + uCore / (1.0 + 9.0 * d2));
  gl_FragColor = vec4(uColor * f, 1.0);
}`;
/** Light leaving a window or door: vRel = distance from the wall, sideways offset, half width at the wall. */
const FS_POOL = `
precision highp float;
uniform vec3 uColor;
varying vec3 vRel;
void main() {
  float d = vRel.x;
  float half_ = vRel.z + d * 0.34;
  float side = 1.0 - smoothstep(half_ * 0.45 - d * 0.02, half_ * 1.25 + 0.08, abs(vRel.y));
  float f = max(0.0, 1.0 - d / 3.6);
  gl_FragColor = vec4(uColor * side * f * f * smoothstep(-0.05, 0.25, d), 1.0);
}`;
/** Covers what is behind a building, except around the cutaway that shows the local player. */
const FS_COVER = `
precision highp float;
uniform vec3 uColor;
uniform float uAlpha;
uniform vec4 uCut;
uniform float uCutAlpha;
varying vec3 vRel;
void main() {
  vec2 d = (gl_FragCoord.xy - uCut.xy) / max(uCut.zw, vec2(1.0));
  gl_FragColor = vec4(uColor, uAlpha * mix(uCutAlpha, 1.0, smoothstep(0.62, 1.0, length(d))));
}`;
const VS_BLUR = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FS_BLUR = `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uTex, vUv) * 0.2270;
  c += (texture2D(uTex, vUv + uStep * 1.3846) + texture2D(uTex, vUv - uStep * 1.3846)) * 0.3162;
  c += (texture2D(uTex, vUv + uStep * 3.2308) + texture2D(uTex, vUv - uStep * 3.2308)) * 0.0703;
  gl_FragColor = c;
}`;
const FS_FLAT = `
precision mediump float;
uniform vec3 uColor;
varying vec3 vRel;
void main() { gl_FragColor = vec4(uColor, 1.0); }`;
const VS_BLOB = `
attribute vec2 aPos;
attribute vec2 aUv;
attribute vec3 aCol;
uniform vec4 uView;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  gl_Position = vec4((aPos.x - uView.x) * uView.z, (uView.y - aPos.y) * uView.w, 0.0, 1.0);
  vUv = aUv;
  vCol = aCol;
}`;
const FS_BLOB = `
precision highp float;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  float f = max(0.0, 1.0 - dot(vUv, vUv));
  gl_FragColor = vec4(vCol * f * f, 1.0);
}`;

interface Program {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}
interface Target {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

const BLOB_FLOATS = 7;
const MAX_BLOBS = 256;

/**
 * Two low-resolution buffers drawn before the scene and combined with it by the composite shader:
 * - light: ambient colour plus every lamp, stored at half intensity so that it can brighten as well as darken;
 * - mask: red = what the viewer can see, green = the room they are in.
 *
 * Raw WebGL inside Phaser is supported as long as pipelines are cleared before and rebound after.
 */
export class LightBuffers {
  private readonly gl: WebGLRenderingContext;
  private readonly light: Program;
  private readonly flat: Program;
  private readonly blob: Program;
  private readonly pool: Program;
  private readonly cover: Program;
  private readonly blur: Program;
  private readonly quad: WebGLBuffer;
  private lightTarget: Target | null = null;
  private maskTarget: Target | null = null;
  private readonly spare: (Target | null)[] = [null, null];
  private pass: Program | null = null;
  private readonly blobData = new Float32Array(MAX_BLOBS * 6 * BLOB_FLOATS);
  private readonly blobBuffer: WebGLBuffer;
  private blobs = 0;
  private lightDivisor = 2;
  private maskDivisor = 3;
  drawCalls = 0;

  constructor(private readonly renderer: Phaser.Renderer.WebGL.WebGLRenderer, private readonly view: ViewTransform) {
    this.gl = renderer.gl;
    this.light = this.compile(VS, FS_LIGHT, ['aPos', 'aRel'], ['uView', 'uColor', 'uInvRadius', 'uCore']);
    this.flat = this.compile(VS, FS_FLAT, ['aPos', 'aRel'], ['uView', 'uColor']);
    this.blob = this.compile(VS_BLOB, FS_BLOB, ['aPos', 'aUv', 'aCol'], ['uView']);
    this.pool = this.compile(VS, FS_POOL, ['aPos', 'aRel'], ['uView', 'uColor']);
    this.cover = this.compile(VS, FS_COVER, ['aPos', 'aRel'], ['uView', 'uColor', 'uAlpha', 'uCut', 'uCutAlpha']);
    this.blur = this.compile(VS_BLUR, FS_BLUR, ['aPos'], ['uTex', 'uStep']);
    this.quad = this.buffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.quad);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), this.gl.STATIC_DRAW);
    this.blobBuffer = this.buffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.blobBuffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, this.blobData.byteLength, this.gl.DYNAMIC_DRAW);
  }

  setQuality(lightDivisor: number, maskDivisor: number): void {
    this.lightDivisor = lightDivisor;
    this.maskDivisor = maskDivisor;
  }

  private compile(vs: string, fs: string, attributes: string[], uniforms: string[]): Program {
    const gl = this.gl;
    const program = gl.createProgram();
    if (!program) throw new Error('WebGL program');
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('WebGL shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    return { program, uniforms: Object.fromEntries(uniforms.map((u) => [u, gl.getUniformLocation(program, u)])) };
  }

  private buffer(): WebGLBuffer {
    const b = this.gl.createBuffer();
    if (!b) throw new Error('WebGL buffer');
    return b;
  }

  createMesh(): LightMesh {
    return { buffer: this.buffer(), vertices: 0, capacity: 0 };
  }
  updateMesh(mesh: LightMesh, g: Geometry, dynamic: boolean): void {
    const gl = this.gl;
    const floats = g.vertices * VERTEX_FLOATS;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    if (floats > mesh.capacity) {
      mesh.capacity = Math.ceil(floats * (dynamic ? 1.5 : 1));
      gl.bufferData(gl.ARRAY_BUFFER, mesh.capacity * 4, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    }
    if (floats > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, g.data.subarray(0, floats));
    mesh.vertices = g.vertices;
    // Phaser tracks its own vertex buffer; tell it that the binding changed.
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  deleteMesh(mesh: LightMesh): void {
    this.gl.deleteBuffer(mesh.buffer);
  }

  private target(old: Target | null, width: number, height: number): Target {
    if (old && old.width === width && old.height === height) return old;
    const gl = this.gl;
    if (old) this.free(old);
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) throw new Error('WebGL target');
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { framebuffer, texture, width, height };
  }
  private free(t: Target): void {
    this.gl.deleteFramebuffer(t.framebuffer);
    this.gl.deleteTexture(t.texture);
  }

  begin(): void {
    this.renderer.pipelines.clear();
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    this.drawCalls = 0;
    this.blobs = 0;
    this.pass = null;
  }

  private open(t: Target, p: Program): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.framebuffer);
    gl.viewport(0, 0, t.width, t.height);
    this.use(p);
  }
  private use(p: Program): void {
    if (this.pass === p) return;
    this.pass = p;
    const gl = this.gl;
    const v = this.view;
    gl.useProgram(p.program);
    gl.uniform4f(p.uniforms.uView ?? null, v.cx, v.cy, (2 * v.zoom) / v.width, (2 * v.zoom) / v.height);
  }

  beginLight(ambient: RGB): void {
    const gl = this.gl;
    this.lightTarget = this.target(this.lightTarget, Math.ceil(this.view.width / this.lightDivisor), Math.ceil(this.view.height / this.lightDivisor));
    this.open(this.lightTarget, this.light);
    gl.clearColor(ambient[0] / 2, ambient[1] / 2, ambient[2] / 2, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  private drawMesh(mesh: LightMesh): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VERTEX_FLOATS * 4, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, VERTEX_FLOATS * 4, 8);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.vertices);
    this.drawCalls++;
  }

  /** `core` 0..1: how much brighter the middle is than a plain smooth disc. */
  drawLight(mesh: LightMesh, r: number, g: number, b: number, radius: number, core: number): void {
    if (mesh.vertices === 0) return;
    const gl = this.gl;
    this.use(this.light);
    const u = this.light.uniforms;
    gl.uniform3f(u.uColor ?? null, r / 2, g / 2, b / 2);
    gl.uniform1f(u.uInvRadius ?? null, 1 / radius);
    gl.uniform1f(u.uCore ?? null, core);
    this.drawMesh(mesh);
  }

  drawPool(mesh: LightMesh, r: number, g: number, b: number): void {
    if (mesh.vertices === 0) return;
    this.use(this.pool);
    this.gl.uniform3f(this.pool.uniforms.uColor ?? null, r / 2, g / 2, b / 2);
    this.drawMesh(mesh);
  }

  /** Paints a silhouette over everything drawn so far. `half` = the light buffer, whose values are stored halved. */
  drawCover(mesh: LightMesh, color: RGB, alpha: number, cut: Cutout, half: boolean): void {
    if (alpha < 0.01) return;
    const gl = this.gl;
    const v = this.view;
    this.use(this.cover);
    const u = this.cover.uniforms;
    const k = half ? 0.5 : 1;
    const target = half ? this.lightTarget : this.maskTarget;
    const px = (target?.width ?? 1) / v.width;
    gl.uniform3f(u.uColor ?? null, color[0] * k, color[1] * k, color[2] * k);
    gl.uniform1f(u.uAlpha ?? null, alpha);
    gl.uniform4f(u.uCut ?? null, v.toDeviceX(cut.x) * px, (v.height - v.toDeviceY(cut.y)) * px, cut.rx * v.zoom * px, cut.ry * v.zoom * px);
    gl.uniform1f(u.uCutAlpha ?? null, cut.alpha);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.drawMesh(mesh);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  /** Separable Gaussian: hides the low resolution and gives every shadow a penumbra. */
  private soften(t: Target, slot: 0 | 1, spread: number): void {
    const gl = this.gl;
    const spare = this.target(this.spare[slot] ?? null, t.width, t.height);
    this.spare[slot] = spare;
    this.use(this.blur);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, t.width, t.height);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.disableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.blur.uniforms.uTex ?? null, 0);
    for (const [from, to, dx, dy] of [[t, spare, spread / t.width, 0], [spare, t, 0, spread / t.height]] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
      gl.bindTexture(gl.TEXTURE_2D, from.texture);
      gl.uniform2f(this.blur.uniforms.uStep ?? null, dx, dy);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.drawCalls++;
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.enable(gl.BLEND);
  }

  endLight(): void {
    if (this.lightTarget) this.soften(this.lightTarget, 0, 2 / this.lightDivisor);
  }

  /** Small unoccluded glow (lit windows, fireflies, sparks). Position and radii in projected pixels. */
  addBlob(x: number, y: number, rx: number, ry: number, r: number, g: number, b: number): void {
    if (this.blobs >= MAX_BLOBS) return;
    const v = this.view;
    if (x + rx < v.left || x - rx > v.right || y + ry < v.top || y - ry > v.bottom) return;
    let at = this.blobs++ * 6 * BLOB_FLOATS;
    const d = this.blobData;
    for (let i = 0; i < 6; i++) {
      const u = i === 1 || i === 2 || i === 4 ? 1 : -1;
      const w = i === 2 || i === 4 || i === 5 ? 1 : -1;
      d[at++] = x + u * rx;
      d[at++] = y + w * ry;
      d[at++] = u;
      d[at++] = w;
      d[at++] = r / 2;
      d[at++] = g / 2;
      d[at++] = b / 2;
    }
  }

  flushBlobs(): void {
    if (this.blobs === 0) return;
    const gl = this.gl;
    this.use(this.blob);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.blobBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.blobData.subarray(0, this.blobs * 6 * BLOB_FLOATS));
    const stride = BLOB_FLOATS * 4;
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 16);
    gl.drawArrays(gl.TRIANGLES, 0, this.blobs * 6);
    gl.disableVertexAttribArray(2);
    this.drawCalls++;
    this.blobs = 0;
  }

  beginMask(): void {
    const gl = this.gl;
    this.maskTarget = this.target(this.maskTarget, Math.ceil(this.view.width / this.maskDivisor), Math.ceil(this.view.height / this.maskDivisor));
    this.open(this.maskTarget, this.flat);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
  }
  drawMask(mesh: LightMesh, r: number, g: number): void {
    if (mesh.vertices === 0) return;
    this.use(this.flat);
    this.gl.uniform3f(this.flat.uniforms.uColor ?? null, r, g, 0);
    this.drawMesh(mesh);
  }

  end(): void {
    const gl = this.gl;
    if (this.maskTarget) this.soften(this.maskTarget, 1, 4.5 / this.maskDivisor);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.SCISSOR_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.renderer.pipelines.rebind();
  }

  get lightTexture(): WebGLTexture | null {
    return this.lightTarget?.texture ?? null;
  }
  get maskTexture(): WebGLTexture | null {
    return this.maskTarget?.texture ?? null;
  }
  destroy(): void {
    const gl = this.gl;
    if (this.lightTarget) this.free(this.lightTarget);
    if (this.maskTarget) this.free(this.maskTarget);
    this.lightTarget = this.maskTarget = null;
    for (const t of this.spare) if (t) this.free(t);
    this.spare.fill(null);
    gl.deleteBuffer(this.blobBuffer);
    gl.deleteBuffer(this.quad);
    for (const p of [this.light, this.flat, this.blob, this.pool, this.cover, this.blur]) gl.deleteProgram(p.program);
  }
}
