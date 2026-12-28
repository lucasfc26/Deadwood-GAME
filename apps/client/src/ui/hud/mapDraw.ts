import type { TownMap } from '@deadwood/shared';
import { BRAND_PATHS } from '../icons/Icon';

/**
 * Map screens use the same 2:1 projection as the game, so "up" on paper is up in the world and the sheet fills a
 * widescreen. World tiles -> sheet units (1 unit = half a tile diagonal).
 */
export interface Projection {
  scale: number;
  ox: number;
  oy: number;
}
export const project = (p: Projection, x: number, y: number): { x: number; y: number } => ({ x: p.ox + (x - y) * p.scale, y: p.oy + ((x + y) / 2) * p.scale });
/** Largest projection that fits the whole town in w x h with a margin. */
export function fitTown(map: Pick<TownMap, 'width' | 'height'>, w: number, h: number, margin = 24): Projection {
  const scale = Math.min((w - margin * 2) / (map.width + map.height), ((h - margin * 2) * 2) / (map.width + map.height));
  return { scale, ox: w / 2 + ((map.height - map.width) / 2) * scale, oy: h / 2 - ((map.width + map.height) / 4) * scale };
}
/** Applies the projection to the context so world coordinates can be drawn directly. */
export function applyProjection(g: CanvasRenderingContext2D, p: Projection, dpr = 1): void {
  g.setTransform(p.scale * dpr, (p.scale / 2) * dpr, -p.scale * dpr, (p.scale / 2) * dpr, p.ox * dpr, p.oy * dpr);
}

/** Sizes a canvas to its CSS box; returns null while hidden. */
export function sizeCanvas(el: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number; dpr: number } | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = el.clientWidth;
  const h = el.clientHeight;
  const g = el.getContext('2d');
  if (!g || w === 0 || h === 0) return null;
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h, dpr };
}

const brands = new Map<number, Path2D>();
/** Seat token: colour disc, dark ring and the cattle brand. */
export function drawToken(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, seat: number, opts: { dim?: boolean; ring?: string } = {}): void {
  g.save();
  g.globalAlpha *= opts.dim ? 0.45 : 1;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = Math.max(1.5, r * 0.18);
  g.strokeStyle = opts.ring ?? '#1d1511';
  g.stroke();
  const i = seat % BRAND_PATHS.length;
  let path = brands.get(i);
  if (!path) { path = new Path2D(BRAND_PATHS[i]); brands.set(i, path); }
  const k = (r * 1.25) / 24;
  g.translate(x - 12 * k, y - 12 * k);
  g.scale(k, k);
  g.lineWidth = 3.4;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = luminance(color) > 0.35 ? '#1d1511' : '#fff6e2';
  g.stroke(path);
  g.restore();
}
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(n)) return 0.5;
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
}
export function drawLabel(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color = '#2b1d14', halo = '#efe2c4'): void {
  g.font = `${size}px "Deadwood Display", Rockwell, Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.3;
  g.strokeStyle = halo;
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}
