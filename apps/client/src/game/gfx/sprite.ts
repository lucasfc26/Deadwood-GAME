import Phaser from 'phaser';
import type { BakedAtlas, BakedFrame } from '../../contracts';
import { Effect, type EffectId } from './world-pipeline';

type GLTexture = Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper;

/** A rectangle of a texture, measured in projected pixels at zoom 1. */
export interface Region {
  texture: GLTexture;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  w: number;
  h: number;
  /** Anchor inside the rectangle. */
  ax: number;
  ay: number;
}

/** One drawable quad. Plain data: the batch reads thousands of these per frame. */
export class Sprite {
  region: Region;
  x = 0;
  y = 0;
  scaleX = 1;
  scaleY = 1;
  rotation = 0;
  /** Horizontal displacement of the top edge, in pixels: wind on plants, slanted shadows. */
  skew = 0;
  /** Vertical displacement of the right edge, in pixels: vertical faces in isometric perspective. */
  shear = 0;
  alpha = 1;
  tint = 0xffffff;
  effect: EffectId = Effect.normal;
  flip = false;
  depth = 0;

  constructor(region: Region) {
    this.region = region;
  }
}

/** Uploads atlas pages as textures and hands out regions. */
export class AtlasTextures {
  private readonly wrappers: { texture: GLTexture; width: number; height: number }[] = [];
  private readonly cache = new Map<string, Region>();

  constructor(private readonly game: Phaser.Game, private readonly atlas: BakedAtlas) {}

  /**
   * One page at a time so that the caller can yield between uploads. `mipmaps` are worth it for characters, which are
   * drawn far below their size; for town pages they would add a third to 300 MB for scenery drawn close to 1:1.
   */
  uploadPage(i: number, mipmaps = true): void {
    const page = this.atlas.pages[i];
    const renderer = this.game.renderer;
    if (!page || !(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)) return;
    const gl = renderer.gl;
    // Mipmaps keep minified sprites crisp and free of shimmer, but WebGL 1 only allows them on power-of-two sizes:
    // store the page in a slightly taller texture instead of asking the art for wasteful canvases.
    const width = mipmaps ? powerOfTwo(page.width) : page.width;
    const height = mipmaps ? powerOfTwo(page.height) : page.height;
    const wrapper = renderer.createUint8ArrayTexture(new Uint8Array(64), 4, 4);
    if (!wrapper) throw new Error('Could not create an atlas texture');
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, wrapper.webGLTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (width === page.width && height === page.height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, page);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, page);
    }
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.wrappers[i] = { texture: wrapper, width, height };
  }
  /** Frees the pixels in main memory; the GPU has its copy. Losing the context means baking again (see DeadwoodView). */
  releasePages(): void {
    for (const page of this.atlas.pages) page.width = page.height = 0;
  }
  get pageCount(): number {
    return this.atlas.pages.length;
  }

  region(key: string): Region | null {
    const known = this.cache.get(key);
    if (known) return known;
    const f: BakedFrame | undefined = this.atlas.frames[key];
    const page = f && this.wrappers[f.page];
    if (!f || !page) return null;
    const s = 1 / this.atlas.scale;
    const region: Region = {
      texture: page.texture,
      u0: f.x / page.width, v0: f.y / page.height, u1: (f.x + f.w) / page.width, v1: (f.y + f.h) / page.height,
      w: f.w * s, h: f.h * s, ax: f.ax * s, ay: f.ay * s,
    };
    this.cache.set(key, region);
    return region;
  }

  destroy(): void {
    const renderer = this.game.renderer;
    if (renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) for (const w of this.wrappers) renderer.deleteTexture(w.texture);
    this.wrappers.length = 0;
    this.cache.clear();
  }
}

const powerOfTwo = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(1, n)));
