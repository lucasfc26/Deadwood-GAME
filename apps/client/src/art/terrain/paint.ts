import { TERRAINS, type TownMap } from '@deadwood/shared';
import { make2d } from '../atlas/pages';
import { Rand, hashString } from '../geometry/builder';

type Ctx = CanvasRenderingContext2D;
export type P2 = [number, number];
const ID = Object.fromEntries(TERRAINS.map((t, i) => [t, i])) as Record<(typeof TERRAINS)[number], number>;
export { ID as TERRAIN_ID };

/** Centre lines of the streets, sampled per tile, found from the road tiles themselves. */
export function streets(map: TownMap): P2[][] {
  const { width: W, height: H, terrain } = map, out: P2[][] = [];
  const road = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && terrain[y * W + x] === ID.road;
  for (const flip of [false, true]) {
    const A = flip ? H : W, B = flip ? W : H, is = (a: number, b: number): boolean => (flip ? road(b, a) : road(a, b));
    let open: { line: P2[]; c: number }[] = [];
    for (let a = 0; a <= A; a++) {
      const next: typeof open = [];
      if (a < A) for (let b = 0; b < B;) {
        if (!is(a, b)) { b++; continue; }
        let e = b; while (e < B && is(a, e)) e++;
        const c = (b + e) / 2;
        if (e - b <= 9) { const from = open.find((o) => Math.abs(o.c - c) < 1.6); const line = from?.line ?? []; if (from) open.splice(open.indexOf(from), 1); line.push(flip ? [c, a + 0.5] : [a + 0.5, c]); next.push({ line, c }); }
        b = e;
      }
      for (const o of open) if (o.line.length > 7) out.push(o.line);
      open = next;
    }
  }
  // the lots step in and out; carts do not
  return out.map((l) => l.map((_, i) => { let x = 0, y = 0, n = 0; for (let k = -5; k <= 5; k++) { const p = l[i + k]; if (!p) continue; const w = 6 - Math.abs(k); x += p[0] * w; y += p[1] * w; n += w; } return [x / n, y / n] as P2; }));
}

/** Top-down layer of traces, neutral at mid grey: ruts, footpaths, stains, straw. `k` is pixels per tile. */
export function paintTraces(map: TownMap, k: number): HTMLCanvasElement {
  const { canvas, ctx: g } = make2d(map.width * k, map.height * k), r = new Rand(hashString(map.seed));
  g.fillStyle = '#808080'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.scale(k, k); g.lineCap = g.lineJoin = 'round';
  const wavy = (line: readonly P2[], off: number, amp: number, w: number, c: string, seed: number): void => {
    g.strokeStyle = c; g.lineWidth = w; g.beginPath();
    line.forEach((p, i) => {
      const a = line[Math.max(0, i - 1)] as P2, b = line[Math.min(line.length - 1, i + 1)] as P2, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = off + Math.sin(i * 0.31 + seed) * amp + Math.sin(i * 0.13 + seed * 2) * amp * 1.4;
      const x = p[0] - ((b[1] - a[1]) / l) * n, y = p[1] + ((b[0] - a[0]) / l) * n;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    });
    g.stroke();
  };
  for (const line of streets(map)) {
    wavy(line, 0, 0.1, 2.6, 'rgba(255,240,215,.10)', 0);
    for (let i = 0; i < 3; i++) {
      const c = (i - 1) * 1.15 + r.j(0.45), s = r.range(0, 6);
      for (const d of [-0.36, 0.36]) { const v = 0.55 + 0.45 * Math.abs(Math.sin(s * 3)); wavy(line, c + d, 0.2, 0.26, `rgba(64,40,24,${0.1 * v})`, s); wavy(line, c + d, 0.2, 0.09, `rgba(50,30,18,${0.2 * v})`, s); wavy(line, c + d + 0.11, 0.2, 0.05, `rgba(255,235,205,${0.13 * v})`, s); }
    }
    for (let i = 0; i < line.length * 5; i++) { // hoof marks
      const p = r.pick(line), x = p[0] + r.j(1.9), y = p[1] + r.j(1.9);
      g.strokeStyle = 'rgba(56,34,20,.34)'; g.lineWidth = 0.035; g.beginPath(); g.arc(x, y, 0.07, r.range(0, 6), 5); g.stroke();
    }
  }
  const blob = (x: number, y: number, rx: number, c: string, a: number): void => { for (let i = 0; i < 5; i++) { const q = rx * (1 - i * 0.16), gr = g.createRadialGradient(x, y, 0, x, y, q); gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.beginPath(); g.ellipse(x + r.j(rx * 0.3), y + r.j(rx * 0.3), q, q * r.range(0.6, 1), r.range(0, 3), 0, 7); g.fill(); } };
  for (const d of map.doors) if (d.kind === 'main' || d.kind === 'back') { const b = map.buildings.find((q) => q.id === d.buildingId); if (!b) continue; const [x, y] = d.side === 'N' ? [d.x + 0.5, d.y + (d.y > b.rect.y ? 1.8 : -0.9)] : [d.x + (d.x > b.rect.x ? 1.8 : -0.9), d.y + 0.5]; blob(x, y, 1.3, '255,235,200', 0.05); }
  for (const p of map.props) {
    if (p.level !== 0 || p.buildingId) continue;
    if (p.kind === 'trough' || p.kind === 'water_tower' || p.kind === 'well') blob(p.x, p.y, p.kind === 'water_tower' ? 1.9 : 1.2, '48,30,20', 0.1);
    else if (p.kind === 'horse' || p.kind === 'hitching_post') { for (let i = 0; i < 9; i++) { g.strokeStyle = 'rgba(56,34,20,.36)'; g.lineWidth = 0.035; g.beginPath(); g.arc(p.x + r.j(0.9), p.y + r.j(0.9), 0.07, r.range(0, 6), 5); g.stroke(); } }
    else if (p.kind === 'hay') for (let i = 0; i < 46; i++) { const a = r.range(0, 6.28), l = r.next() * 1.3, x = p.x + Math.cos(a) * l, y = p.y + Math.sin(a) * l, t = r.range(0, 3); g.strokeStyle = r.chance(0.5) ? 'rgba(255,225,130,.5)' : 'rgba(210,160,70,.45)'; g.lineWidth = 0.022; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(t) * 0.16, y + Math.sin(t) * 0.16); g.stroke(); }
    else if (p.kind === 'wagon' || p.kind === 'cart' || p.kind === 'market_stall') blob(p.x, p.y, 1.3, '70,44,28', 0.05);
  }
  // meandering footpaths between front doors and the plaza
  const doors = map.doors.filter((d) => d.kind === 'main');
  for (const d of doors) {
    const c = map.trial.center, x0 = d.x + 0.5, y0 = d.y + 0.5, m: P2 = [(x0 + c.x) / 2 + r.j(6), (y0 + c.y) / 2 + r.j(6)];
    for (let i = 0; i < 90; i++) { const t = i / 90, x = (1 - t) * (1 - t) * x0 + 2 * t * (1 - t) * m[0] + t * t * c.x, y = (1 - t) * (1 - t) * y0 + 2 * t * (1 - t) * m[1] + t * t * c.y; const a = Math.atan2(c.y - y0, c.x - x0), s = i % 2 ? 0.09 : -0.09; g.fillStyle = 'rgba(60,38,24,.2)'; g.beginPath(); g.ellipse(x - Math.sin(a) * s + r.j(0.04), y + Math.cos(a) * s + r.j(0.04), 0.085, 0.042, a, 0, 7); g.fill(); }
  }
  blob(map.trial.center.x, map.trial.center.y, 5, '255,236,205', 0.035);
  return canvas;
}
