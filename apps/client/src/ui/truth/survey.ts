import { FLOORS, Rng, TERRAINS, type Terrain, type TownMap } from '@deadwood/shared';
import { applyProjection, drawLabel, project, type Projection } from '../hud/mapDraw';

const INK = '#4b3423';
const GROUND: Record<Terrain, string> = {
  sand: '#ead9b0', dirt: '#ddc694', road: '#d3b780', grass: '#cdcb98', rock: '#cbb794', boardwalk: '#c9a877', gravel: '#d2c19c', rail: '#cdb88f', mud: '#c3a679',
};

/** One pixel per tile, enlarged with smoothing: hand-tinted washes instead of a visible grid. */
function wash(map: TownMap): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = map.width;
  c.height = map.height;
  const g = c.getContext('2d');
  if (!g) return c;
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    g.fillStyle = GROUND[TERRAINS[map.terrain[y * map.width + x] ?? 0] ?? 'sand'];
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

/** Surveyor's plan of the town, inked from the map data: walls are drawn so that indoor movements make sense. */
export function drawSurvey(g: CanvasRenderingContext2D, map: TownMap, p: Projection, labels: boolean): void {
  const { width: W, height: H } = map;
  g.save();
  applyProjection(g, p);
  g.shadowColor = '#00000066';
  g.shadowBlur = 24;
  g.shadowOffsetY = 10;
  g.fillStyle = '#e9d9b4';
  g.fillRect(-1.2, -1.2, W + 2.4, H + 2.4);
  g.shadowColor = 'transparent';
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(wash(map), 0, 0, W, H);
  g.strokeStyle = INK;
  g.lineWidth = 0.16;
  g.strokeRect(-0.6, -0.6, W + 1.2, H + 1.2);
  g.lineWidth = 0.06;
  g.strokeRect(-0.9, -0.9, W + 1.8, H + 1.8);

  // Survey grid, every 10 tiles
  g.globalAlpha = 0.16;
  g.beginPath();
  for (let i = 10; i < W; i += 10) { g.moveTo(i, 0); g.lineTo(i, H); }
  for (let i = 10; i < H; i += 10) { g.moveTo(0, i); g.lineTo(W, i); }
  g.stroke();
  g.globalAlpha = 1;

  // Rails: ties and two lines along each rail tile
  g.lineWidth = 0.1;
  g.beginPath();
  const rail = TERRAINS.indexOf('rail');
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? map.terrain[y * W + x] : -1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (at(x, y) !== rail) continue;
    const alongX = at(x - 1, y) === rail || at(x + 1, y) === rail;
    const inner = alongX ? at(x, y - 1) === rail : at(x - 1, y) === rail;
    if (inner) continue; // one track even when the bed is several tiles wide
    if (alongX) { g.moveTo(x, y + 0.7); g.lineTo(x + 1, y + 0.7); g.moveTo(x, y + 1.3); g.lineTo(x + 1, y + 1.3); g.moveTo(x + 0.5, y + 0.4); g.lineTo(x + 0.5, y + 1.6); }
    else { g.moveTo(x + 0.7, y); g.lineTo(x + 0.7, y + 1); g.moveTo(x + 1.3, y); g.lineTo(x + 1.3, y + 1); g.moveTo(x + 0.4, y + 0.5); g.lineTo(x + 1.6, y + 0.5); }
  }
  g.stroke();

  // Buildings: tinted floors, hatched shadow side, walls with the doors left open
  const none = FLOORS.indexOf('none');
  for (const b of map.buildings) {
    g.fillStyle = '#4b342326';
    g.fillRect(b.rect.x + 0.5, b.rect.y + 0.5, b.rect.w, b.rect.h);
    g.fillStyle = b.kind === 'residence' ? '#f1e4c4' : '#f6ebcf';
    for (let y = b.rect.y; y < b.rect.y + b.rect.h; y++) for (let x = b.rect.x; x < b.rect.x + b.rect.w; x++) {
      if ((map.floors[0][y * W + x] ?? none) !== none || map.walls.length === 0) g.fillRect(x - 0.01, y - 0.01, 1.02, 1.02);
    }
    if (map.walls.length === 0) { g.lineWidth = 0.3; g.strokeRect(b.rect.x, b.rect.y, b.rect.w, b.rect.h); }
  }
  for (const exterior of [false, true]) {
    g.beginPath();
    g.lineCap = 'square';
    g.lineWidth = exterior ? 0.28 : 0.12;
    for (const w of map.walls) {
      if (w.level !== 0 || w.exterior !== exterior) continue;
      g.moveTo(w.x, w.y);
      if (w.side === 'N') g.lineTo(w.x + 1, w.y); else g.lineTo(w.x, w.y + 1);
    }
    g.stroke();
  }
  // Fixed landmarks as simple map symbols
  const rng = new Rng(map.seed).fork('survey');
  g.lineWidth = 0.09;
  g.lineCap = 'round';
  for (const o of map.props) {
    if (o.level !== 0 || o.buildingId) continue;
    g.beginPath();
    if (o.kind === 'tree' || o.kind === 'dead_tree' || o.kind === 'bush' || o.kind === 'cactus') {
      const r = o.kind === 'bush' ? 0.35 : 0.6;
      for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 2; const k = r * (0.8 + rng.next() * 0.35); g.lineTo(o.x + Math.cos(a) * k, o.y + Math.sin(a) * k); }
      g.fillStyle = '#a9ad7a'; g.fill(); g.stroke();
    } else if (o.kind === 'rock_big' || o.kind === 'rock') {
      const r = o.kind === 'rock' ? 0.35 : 0.8;
      g.moveTo(o.x - r, o.y + r * 0.6); g.lineTo(o.x - r * 0.5, o.y - r * 0.7); g.lineTo(o.x + r * 0.4, o.y - r * 0.8); g.lineTo(o.x + r, o.y + r * 0.5); g.closePath();
      g.fillStyle = '#b8a27c'; g.fill(); g.stroke();
    } else if (o.kind === 'tombstone' || o.kind === 'tombstone_cross' || o.kind === 'open_grave') {
      g.moveTo(o.x - 0.35, o.y - 0.35); g.lineTo(o.x + 0.35, o.y + 0.35); g.moveTo(o.x + 0.12, o.y - 0.32); g.lineTo(o.x - 0.32, o.y + 0.12); g.stroke();
    } else if (o.kind === 'fence') {
      if (o.solid && o.solid.hx > o.solid.hy) { g.moveTo(o.x - o.solid.hx, o.y); g.lineTo(o.x + o.solid.hx, o.y); } else if (o.solid) { g.moveTo(o.x, o.y - o.solid.hy); g.lineTo(o.x, o.y + o.solid.hy); }
      g.stroke();
    } else if (o.kind === 'well' || o.kind === 'fountain' || o.kind === 'water_tower' || o.kind === 'windmill' || o.kind === 'statue' || o.kind === 'gallows') {
      g.arc(o.x, o.y, 0.8, 0, Math.PI * 2); g.fillStyle = '#b9c0bb'; g.fill(); g.stroke();
      g.beginPath(); g.arc(o.x, o.y, 0.35, 0, Math.PI * 2); g.stroke();
    } else if (o.kind === 'locomotive' || o.kind === 'train_car') {
      const hx = o.solid?.hx ?? 2; const hy = o.solid?.hy ?? 1;
      g.rect(o.x - hx, o.y - hy, hx * 2, hy * 2); g.fillStyle = '#a8764c'; g.fill(); g.stroke();
    }
  }
  g.restore();

  if (!labels) return;
  const size = Math.max(9, Math.min(30, p.scale * 1.35));
  const taken: { x: number; y: number }[] = [];
  for (const b of map.buildings) {
    const c = project(p, b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2);
    taken.push(c);
    drawLabel(g, b.name, c.x, c.y, b.kind === 'residence' ? size * 0.78 : size, INK, '#f6ebcfd0');
  }
  for (const a of map.areas) {
    if (a.buildingId || (a.kind !== 'plaza' && a.kind !== 'cemetery' && a.kind !== 'station')) continue;
    const c = project(p, a.x + a.w / 2, a.y + a.h / 2);
    // The platform sits right behind its station: one name is enough there
    if (taken.some((o) => Math.abs(o.x - c.x) < size * 9 && Math.abs(o.y - c.y) < size * 2.4)) continue;
    drawLabel(g, a.name, c.x, c.y, size, '#7a4a2b', '#ead9b0c0');
  }
}
