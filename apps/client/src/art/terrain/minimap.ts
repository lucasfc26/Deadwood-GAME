import type { TownMap } from '@deadwood/shared';
import { make2d } from '../atlas/pages';
import { Rand, hashString } from '../geometry/builder';
import { lookOf } from '../buildings/exterior';
import { css, mix, shade } from '../materials/palette';
import { TERRAIN_ID as ID } from './paint';

type Ctx = CanvasRenderingContext2D;
const INK = '#4a2e1c';

/** Hand-drawn chart on aged paper. Covers exactly the map: px = world * k. */
export async function paintMinimap(map: TownMap, k: number, tick: () => Promise<void>): Promise<HTMLCanvasElement> {
  const { width: W, height: H, terrain } = map, { canvas, ctx: g } = make2d(W * k, H * k), r = new Rand(hashString(map.seed) ^ 77);
  g.fillStyle = '#e4cfa2'; g.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 260; i++) { const x = r.next() * W * k, y = r.next() * H * k, q = r.range(12, 90), c = g.createRadialGradient(x, y, 0, x, y, q); const dark = r.chance(0.55); c.addColorStop(0, dark ? 'rgba(150,100,50,.075)' : 'rgba(255,244,214,.13)'); c.addColorStop(1, 'rgba(150,100,50,0)'); g.fillStyle = c; g.fillRect(x - q, y - q, q * 2, q * 2); }
  await tick();
  // soft washes of colour, blurred so that tiles melt into areas
  const small = make2d(W, H), img = small.ctx.createImageData(W, H);
  const wash: Record<number, [number, number, number, number]> = { [ID.road]: [214, 170, 112, 235], [ID.dirt]: [201, 158, 106, 120], [ID.grass]: [150, 152, 84, 190], [ID.rock]: [158, 118, 84, 205], [ID.boardwalk]: [150, 100, 62, 255], [ID.gravel]: [168, 150, 130, 160], [ID.rail]: [150, 132, 114, 190], [ID.mud]: [118, 82, 56, 200] };
  for (let i = 0; i < W * H; i++) { const c = wash[terrain[i] as number]; if (c) img.data.set(c, i * 4); }
  small.ctx.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.save(); g.filter = `blur(${k * 0.38}px)`; g.drawImage(small.canvas, 0, 0, W * k, H * k); g.restore();
  g.lineCap = g.lineJoin = 'round';
  const line = (pts: [number, number][], w: number, c: string, wob = 0.4): void => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => { const X = x * k + r.j(wob), Y = y * k + r.j(wob); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.stroke(); };
  const is = (x: number, y: number, t: number): boolean => x >= 0 && y >= 0 && x < W && y < H && terrain[y * W + x] === t;
  await tick();
  // Streets: the tile mask is blurred and cut at half, which rounds every corner; the cut itself becomes the pen line.
  {
    const q = k / 2, mask = make2d(W, H), id = mask.ctx.createImageData(W, H), big = make2d(W * q, H * q); // half size: reading pixels back is slow
    for (let i = 0; i < W * H; i++) if (terrain[i] === ID.road) id.data.set([255, 255, 255, 255], i * 4);
    mask.ctx.putImageData(id, 0, 0); big.ctx.filter = `blur(${q * 0.85}px)`; big.ctx.drawImage(mask.canvas, 0, 0, W * q, H * q);
    const px = big.ctx.getImageData(0, 0, W * q, H * q), d = px.data;
    for (let i = 0; i < d.length; i += 4) { const a = (d[i + 3] as number) / 255, edge = Math.max(0, 1 - Math.abs(a - 0.5) * 7), fill = a > 0.5 ? 1 : 0; d[i] = 219 - 100 * edge; d[i + 1] = 181 - 100 * edge; d[i + 2] = 124 - 74 * edge; d[i + 3] = Math.max(fill * 215, edge * 190); }
    big.ctx.filter = 'none'; big.ctx.putImageData(px, 0, 0); g.drawImage(big.canvas, 0, 0, W * k, H * k); big.canvas.width = mask.canvas.width = 1;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (is(x, y, ID.rail)) { const v = is(x, y - 1, ID.rail) || is(x, y + 1, ID.rail); for (const q of [0.25, 0.75]) if (v) line([[x - 0.45, y + q], [x + 1.45, y + q]], 1.3, 'rgba(74,46,28,.75)', 0.2); else line([[x + q, y - 0.45], [x + q, y + 1.45]], 1.3, 'rgba(74,46,28,.75)', 0.2); for (const q of [0.05, 0.95]) if (v) line([[x + q, y], [x + q, y + 1]], 1.3, INK, 0); else line([[x, y + q], [x + 1, y + q]], 1.3, INK, 0); }
  await tick();
  for (const p of map.props) if (p.level === 0 && !p.buildingId) glyph(g, p.kind, p.x * k, p.y * k, k, r);
  for (const b of map.buildings) building(g, b.rect.x * k, b.rect.y * k, b.rect.w * k, b.rect.h * k, lookOf(b).roof, b.front, k);
  for (const d of map.doors) if (d.kind === 'main') { g.fillStyle = '#f6e6bd'; g.strokeStyle = INK; g.lineWidth = 1; const [x, y] = d.side === 'N' ? [d.x + 0.5, d.y] : [d.x, d.y + 0.5]; g.beginPath(); g.rect(x * k - (d.side === 'N' ? 0.5 : 0.2) * k, y * k - (d.side === 'N' ? 0.2 : 0.5) * k, (d.side === 'N' ? 1 : 0.4) * k, (d.side === 'N' ? 0.4 : 1) * k); g.fill(); g.stroke(); }
  // folds, burnt edge
  for (const f of [1 / 3, 2 / 3]) for (const v of [true, false]) { const p = (v ? W : H) * k * f, c = v ? g.createLinearGradient(p - 5, 0, p + 5, 0) : g.createLinearGradient(0, p - 5, 0, p + 5); c.addColorStop(0, 'rgba(90,55,25,0)'); c.addColorStop(0.45, 'rgba(90,55,25,.17)'); c.addColorStop(0.55, 'rgba(255,245,215,.28)'); c.addColorStop(1, 'rgba(255,245,215,0)'); g.fillStyle = c; if (v) g.fillRect(p - 5, 0, 10, H * k); else g.fillRect(0, p - 5, W * k, 10); }
  const m = Math.min(W, H) * k * 0.075;
  for (const [x0, y0, x1, y1] of [[0, 0, m, 0], [W * k, 0, W * k - m, 0], [0, 0, 0, m], [0, H * k, 0, H * k - m]] as const) { const c = g.createLinearGradient(x0, y0, x1, y1); c.addColorStop(0, 'rgba(92,52,22,.55)'); c.addColorStop(0.4, 'rgba(120,74,34,.2)'); c.addColorStop(1, 'rgba(120,74,34,0)'); g.fillStyle = c; g.fillRect(0, 0, W * k, H * k); }
  return canvas;
}
function building(g: Ctx, x: number, y: number, w: number, h: number, roof: number, front: string, k: number): void {
  const c = mix(roof, 0xc48a5a, 0.35);
  g.fillStyle = 'rgba(60,34,16,.34)'; g.fillRect(x + k * 0.35, y + k * 0.35, w, h);
  g.fillStyle = css(shade(c, 0.98)); g.fillRect(x, y, w, h);
  g.fillStyle = css(shade(c, 1.2), 0.75); if (front === 'E') g.fillRect(x, y, w, h / 2); else g.fillRect(x, y, w / 2, h);
  g.strokeStyle = css(shade(c, 0.62), 0.55); g.lineWidth = 0.8; for (let i = 1; i < (front === 'E' ? w : h) / (k * 0.7); i++) { g.beginPath(); if (front === 'E') { g.moveTo(x + i * k * 0.7, y); g.lineTo(x + i * k * 0.7, y + h); } else { g.moveTo(x, y + i * k * 0.7); g.lineTo(x + w, y + i * k * 0.7); } g.stroke(); }
  g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath(); if (front === 'E') { g.moveTo(x, y + h / 2); g.lineTo(x + w, y + h / 2); } else { g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); } g.stroke();
  g.lineWidth = 2; g.strokeRect(x, y, w, h);
}
function glyph(g: Ctx, kind: string, x: number, y: number, k: number, r: Rand): void {
  g.strokeStyle = INK; g.lineWidth = 1;
  const disc = (q: number, c: string): void => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, q * k, q * k * r.range(0.85, 1), 0, 0, 7); g.fill(); g.stroke(); };
  switch (kind) {
    case 'tree': disc(0.75, '#8f9a56'); break; case 'dead_tree': g.beginPath(); for (let i = 0; i < 5; i++) { const a = i * 1.257; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * k * 0.5, y + Math.sin(a) * k * 0.5); } g.stroke(); break;
    case 'bush': disc(0.35, '#a3a562'); break; case 'cactus': disc(0.28, '#7f9552'); break;
    case 'rock_big': disc(0.8, '#b08c6a'); break; case 'rock': disc(0.38, '#b99a78'); break;
    case 'well': disc(0.6, '#cbb490'); g.beginPath(); g.arc(x, y, k * 0.3, 0, 7); g.fillStyle = '#6d8a90'; g.fill(); break; case 'fountain': disc(1.1, '#cbb490'); g.beginPath(); g.arc(x, y, k * 0.75, 0, 7); g.fillStyle = '#7f9ea0'; g.fill(); g.stroke(); break;
    case 'water_tower': disc(1.0, '#a5754c'); break; case 'windmill': disc(0.5, '#c9a878'); break; case 'statue': disc(0.5, '#9fb0a0'); break;
    case 'tombstone': case 'tombstone_cross': g.beginPath(); g.moveTo(x, y - k * 0.3); g.lineTo(x, y + k * 0.35); g.moveTo(x - k * 0.2, y - k * 0.05); g.lineTo(x + k * 0.2, y - k * 0.05); g.stroke(); break;
    case 'gallows': g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - k * 0.5, y + k * 0.6); g.lineTo(x - k * 0.5, y - k * 0.6); g.lineTo(x + k * 0.4, y - k * 0.6); g.lineTo(x + k * 0.4, y - k * 0.1); g.stroke(); break;
    case 'fence': g.fillStyle = 'rgba(74,46,28,.7)'; g.fillRect(x - 1.2, y - 1.2, 2.4, 2.4); break;
    case 'market_stall': case 'wagon': g.fillStyle = kind === 'wagon' ? '#e8dcc0' : '#b5523f'; g.beginPath(); g.rect(x - k * 0.6, y - k * 0.45, k * 1.2, k * 0.9); g.fill(); g.stroke(); break;
    default: break;
  }
}
