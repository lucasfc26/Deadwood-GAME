import { FLOORS, STOREY, TERRAINS, worldToScreen, type PropKind, type TownMap } from '@deadwood/shared';
import type { ArtPiece, BakedFrame, TownArt } from '../../contracts';

/** Grey-box town for working on the renderer without waiting for the art bake. Flat colours, correct geometry. */
const TERRAIN: Record<string, string> = {
  sand: '#d3a067', dirt: '#b98453', road: '#c4935c', grass: '#8f9258', rock: '#a07a5c', boardwalk: '#8a5f3f', gravel: '#a8967f', rail: '#7d6853', mud: '#7d5b3e',
};
const FLOOR: Record<string, string> = { planks: '#9c6b43', planks_dark: '#6f4830', stone: '#918b84', tile: '#c9bfae', carpet: '#8d3832', dirt_floor: '#8f6a47' };
const WALLS = ['#a8503a', '#7d8c78', '#b98a56', '#6c7f9b', '#a2764e', '#8d5a48'];
const HEIGHT: Partial<Record<PropKind, number>> = {
  cactus: 2, tree: 3.2, dead_tree: 2.6, water_tower: 5, windmill: 6, lamp_post: 2.8, locomotive: 2.4, train_car: 2.6, gallows: 3, rug: 0, stairs: 1.6, fountain: 1.1,
  wardrobe: 1.9, bookshelf: 1.9, bar_shelf: 1.9, clock: 1.9, fence: 0.8, flowers: 0.3, rock_big: 1.4, statue: 2.4, forge: 1.3,
};
const shade = (hex: string, k: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
};

export function bakeBlockTown(map: TownMap): TownArt {
  const pages: HTMLCanvasElement[] = [];
  const frames: Record<string, BakedFrame> = {};
  const pieces: ArtPiece[] = [];
  let g!: CanvasRenderingContext2D;
  let px = 0;
  let py = 0;
  let row = 0;
  const page = () => {
    const c = document.createElement('canvas');
    c.width = c.height = 2048;
    g = c.getContext('2d')!;
    pages.push(c);
    px = py = 2;
    row = 0;
  };
  page();
  /** Draws with the origin at the anchor. */
  const frame = (key: string, left: number, top: number, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): string => {
    if (frames[key]) return key;
    w = Math.ceil(w);
    h = Math.ceil(h);
    if (px + w + 4 > 2048) { px = 2; py += row + 4; row = 0; }
    if (py + h + 4 > 2048) page();
    g.save();
    g.beginPath();
    g.rect(px, py, w, h);
    g.clip();
    g.translate(px - left, py - top);
    draw(g);
    g.restore();
    frames[key] = { page: pages.length - 1, x: px, y: py, w, h, ax: -left, ay: -top };
    px += w + 4;
    row = Math.max(row, h);
    return key;
  };
  const quad = (c: CanvasRenderingContext2D, fill: string, pts: [number, number, number][]) => {
    c.fillStyle = fill;
    c.strokeStyle = 'rgba(30,15,10,.35)';
    c.lineWidth = 1;
    c.beginPath();
    for (const [x, y, z] of pts) { const p = worldToScreen(x, y, z); c.lineTo(p.sx, p.sy); }
    c.closePath();
    c.fill();
    c.stroke();
  };
  const box = (c: CanvasRenderingContext2D, color: string, hx: number, hy: number, h: number) => {
    quad(c, shade(color, 0.92), [[-hx, hy, 0], [hx, hy, 0], [hx, hy, h], [-hx, hy, h]]);
    quad(c, shade(color, 0.68), [[hx, -hy, 0], [hx, hy, 0], [hx, hy, h], [hx, -hy, h]]);
    quad(c, shade(color, 1.18), [[-hx, -hy, h], [hx, -hy, h], [hx, hy, h], [-hx, hy, h]]);
  };
  const boxFrame = (color: string, hx: number, hy: number, h: number): string => {
    const z = worldToScreen(0, 0, 0).sy - worldToScreen(0, 0, h).sy;
    const w = (hx + hy) * 64;
    const d = (hx + hy) * 32;
    return frame(`b${color}${hx}:${hy}:${h}`, -w - 2, -d - z - 2, w * 2 + 4, d * 2 + z + 4, (c) => box(c, color, hx, hy, h));
  };
  const add = (p: Partial<ArtPiece> & Pick<ArtPiece, 'frame' | 'x' | 'y'>) =>
    pieces.push({ z: 0, level: 0, layer: 'object', visibility: 'always', buildingId: null, depth: p.x + p.y, ...p });

  const tile = (color: string) => frame(`t${color}`, -65, -1, 130, 66, (c) => {
    quad(c, color, [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]);
  });
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const k = ((x * 7 + y * 13) % 5) * 0.012 + 0.97;
    add({ frame: tile(shade2(TERRAIN[TERRAINS[map.terrain[y * map.width + x]!]!]!, k)), x, y, layer: 'ground' });
  }
  for (const level of [0, 1] as const) for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const f = FLOORS[map.floors[level][y * map.width + x]!]!;
    const b = map.buildings.find((r) => x >= r.rect.x && y >= r.rect.y && x < r.rect.x + r.rect.w && y < r.rect.y + r.rect.h);
    if (f !== 'none' && b) add({ frame: tile(FLOOR[f]!), x, y, z: level * STOREY, level, layer: 'ground', visibility: 'interior', buildingId: b.id });
  }

  map.buildings.forEach((b, i) => {
    const { x, y, w, h } = b.rect;
    const H = b.storeys * STOREY + 0.8;
    const color = WALLS[i % WALLS.length]!;
    const zpx = worldToScreen(0, 0, 0).sy - worldToScreen(0, 0, H).sy;
    // Whole body once, cut into one-tile strips with the depth of the wall in front.
    const cut = (key: string, at: [number, number], strip: number, ax: number, ay: number) => {
      const p = worldToScreen(at[0], at[1]);
      const from = worldToScreen(x, y);
      add({
        frame: frame(key, strip, -p.sy + from.sy - zpx - 4, 65, p.sy - from.sy + zpx + 40, (c) => {
          c.translate(from.sx - p.sx, from.sy - p.sy);
          quad(c, shade(color, 1.1), [[0, 0, H], [w, 0, H], [w, h, H], [0, h, H]]);
          quad(c, shade(color, 0.95), [[0, h, 0], [w, h, 0], [w, h, H], [0, h, H]]);
          quad(c, shade(color, 0.7), [[w, 0, 0], [w, h, 0], [w, h, H], [w, 0, H]]);
          for (const o of [...map.windows, ...map.doors]) {
            if (o.buildingId !== b.id) continue;
            const door = 'kind' in o;
            const z0 = o.level * STOREY + (door ? 0 : 0.9);
            const z1 = o.level * STOREY + (door ? 2 : 2);
            const fill = door ? '#3b2417' : '#5d7486';
            if (o.side === 'N' && o.y === y + h) quad(c, fill, [[o.x - x + 0.15, h, z0], [o.x - x + 0.85, h, z0], [o.x - x + 0.85, h, z1], [o.x - x + 0.15, h, z1]]);
            if (o.side === 'W' && o.x === x + w) quad(c, fill, [[w, o.y - y + 0.15, z0], [w, o.y - y + 0.85, z0], [w, o.y - y + 0.85, z1], [w, o.y - y + 0.15, z1]]);
          }
        }),
        x: at[0], y: at[1], visibility: 'shell', buildingId: b.id, depth: ax + ay,
      });
    };
    for (let k = 0; k < w; k++) cut(`${b.id}s${k}`, [x + k, y + h], 0, x + k + 0.5, y + h);
    for (let k = 0; k < h; k++) cut(`${b.id}e${k}`, [x + w, y + k + 1], 0, x + w, y + k + 0.5);
    for (const o of map.windows) {
      if (o.buildingId !== b.id) continue;
      const south = o.side === 'N' && o.y === y + h;
      if (!south && !(o.side === 'W' && o.x === x + w)) continue;
      const key = frame(`glow${south ? 's' : 'e'}`, south ? 0 : -64, -70, 64, 104, (c) => quad(c, '#ffc061', south ? [[0.15, 0, 0], [0.85, 0, 0], [0.85, 0, 1.1], [0.15, 0, 1.1]] : [[0, 0.15, 0], [0, 0.85, 0], [0, 0.85, 1.1], [0, 0.15, 1.1]]));
      add({ frame: key, x: o.x, y: o.y, z: o.level * STOREY + 0.9, level: o.level, visibility: 'shell', buildingId: b.id, depth: o.x + o.y + 0.6, glow: true });
    }
  });

  const wall = (side: 'N' | 'W', height: number, color: string) => frame(`w${side}${height}${color}`, side === 'N' ? -2 : -66, -height * 78.4 - 2, 68, height * 78.4 + 36, (c) =>
    quad(c, color, side === 'N' ? [[0, 0, 0], [1, 0, 0], [1, 0, height], [0, 0, height]] : [[0, 0, 0], [0, 1, 0], [0, 1, height], [0, 0, height]]));
  const doorEdges = new Set(map.doors.map((d) => `${d.level}${d.side}${d.x},${d.y}`));
  const windowEdges = new Set(map.windows.map((d) => `${d.level}${d.side}${d.x},${d.y}`));
  for (const e of [...map.walls, ...map.windows]) {
    const id = `${e.level}${e.side}${e.x},${e.y}`;
    if (doorEdges.has(id) || ('exterior' in e && windowEdges.has(id))) continue;
    const b = map.buildings.find((r) => r.id === e.buildingId)!;
    const front = (e.side === 'N' && e.y === b.rect.y + b.rect.h) || (e.side === 'W' && e.x === b.rect.x + b.rect.w);
    const back = (e.side === 'N' && e.y === b.rect.y) || (e.side === 'W' && e.x === b.rect.x);
    const height = front ? 0.35 : back ? STOREY : 1.1;
    add({
      frame: wall(e.side, height, 'exterior' in e ? (e.side === 'N' ? '#c79a6a' : '#a97c52') : '#8fb0bf'), x: e.x, y: e.y, z: e.level * STOREY, level: e.level, visibility: 'interior', buildingId: e.buildingId,
      depth: e.x + e.y + 0.45,
    });
  }
  for (const d of map.doors) for (const open of [false, true]) {
    if (open && d.style !== 'batwing') continue;
    add({ frame: wall(d.side, 2, '#6a4128'), x: d.x, y: d.y, z: d.level * STOREY, level: d.level, visibility: 'interior', buildingId: d.buildingId, depth: d.x + d.y + 0.45, door: { id: d.id, open } });
  }
  for (const p of map.props) {
    const h = HEIGHT[p.kind] ?? 0.9;
    if (h === 0) continue;
    const s = p.solid ?? { hx: 0.2, hy: 0.2 };
    const tones: Partial<Record<PropKind, string>> = { cactus: '#5d7d4a', tree: '#5f7d45', bush: '#6f8050', rock: '#a2826a', rock_big: '#a2826a', horse: '#7b4a2c' };
    const color = tones[p.kind] ?? ['#8a583b', '#a06c42', '#6f4a34'][p.variant % 3]!;
    add({
      frame: boxFrame(color, Math.round(s.hx * 20) / 20, Math.round(s.hy * 20) / 20, h), x: p.x, y: p.y, z: p.level * STOREY, level: p.level, buildingId: p.buildingId, visibility: p.buildingId ? 'interior' : 'always',
      ...(p.kind === 'tree' || p.kind === 'bush' || p.kind === 'cactus' ? { motion: 'sway' as const } : {}),
    });
  }
  const minimap = document.createElement('canvas');
  minimap.width = map.width * 4;
  minimap.height = map.height * 4;
  return { pages, frames, scale: 1, pieces, minimap, mapScale: 4 };
}
const shade2 = (hex: string, k: number): string => {
  const n = parseInt(hex.slice(1), 16);
  return `#${[16, 8, 0].map((s) => Math.min(255, Math.round(((n >> s) & 255) * k)).toString(16).padStart(2, '0')).join('')}`;
};
