import type { BakedAtlas } from '../../contracts';

const SHRINK = 8;

/**
 * Coarse opacity of an atlas, for "is this pixel of that sprite solid?" questions (what hides the player, what the
 * pointer touches). Reading the pages at full size would cost 64 MB each; an eighth is plenty.
 */
export class AlphaMap {
  private readonly pages: { data: Uint8Array; width: number; height: number }[] = [];

  constructor(private readonly atlas: BakedAtlas) {
    const c = document.createElement('canvas');
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    for (const page of atlas.pages) {
      const width = Math.max(1, Math.ceil(page.width / SHRINK));
      const height = Math.max(1, Math.ceil(page.height / SHRINK));
      c.width = width;
      c.height = height;
      g.clearRect(0, 0, width, height);
      g.imageSmoothingQuality = 'medium';
      g.drawImage(page, 0, 0, width, height);
      const rgba = g.getImageData(0, 0, width, height).data;
      const data = new Uint8Array(width * height);
      for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3]!;
      this.pages.push({ data, width, height });
    }
    c.width = c.height = 1;
  }

  /** Opacity 0..255 at an offset from the anchor, in pixels at zoom 1. */
  at(frameKey: string, dx: number, dy: number): number {
    const f = this.atlas.frames[frameKey];
    const page = f && this.pages[f.page];
    if (!f || !page) return 0;
    const x = f.ax + dx * this.atlas.scale;
    const y = f.ay + dy * this.atlas.scale;
    if (x < 0 || y < 0 || x >= f.w || y >= f.h) return 0;
    return page.data[Math.floor((f.y + y) / SHRINK) * page.width + Math.floor((f.x + x) / SHRINK)] ?? 0;
  }
}
