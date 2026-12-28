/** Developer views of a town: top-down SVG and ASCII. Pure strings, no file access; see dev/preview.mjs. */
import { TERRAINS, type Edge, type Level, type PropKind, type TownMap } from '@deadwood/shared';

const TERRAIN_COLOR = { sand: '#e8c98f', dirt: '#d3ac70', road: '#c79c62', grass: '#b5b46a', rock: '#a9714c', boardwalk: '#9a7148', gravel: '#b9ab98', rail: '#6e6259', mud: '#8d6a45' } as const;
const FLOOR_COLOR = ['none', '#d9b98a', '#b58f63', '#b9b7b0', '#dfe3dc', '#c98f86', '#a98a6a'];
const PROP_COLOR: Partial<Record<PropKind, string>> = {
  cactus: '#3f7d3a', cactus_small: '#5c9a50', bush: '#6f8f3a', tree: '#2f6b30', dead_tree: '#6b5440', rock: '#8a5b3e', rock_big: '#7c4c33', lamp_post: '#ffdf5a',
  fence: '#5d4227', fence_post: '#5d4227', horse: '#7b3f1d', flowers: '#e46fae', locomotive: '#222', train_car: '#a02a22', fountain: '#4aa3d8', well: '#4a78a8',
  gallows: '#3b2413', stairs: '#ff8c1a', bed: '#5470c4', bar_counter: '#7a2f12', bank_counter: '#7a2f12', pew: '#7a5a2f', chair: '#8a6a3a', stool: '#8a6a3a', forge: '#e04a1a',
  water_tower: '#4c7f94', windmill: '#6f7f8f', tombstone: '#555', tombstone_cross: '#555', lantern: '#ffdf5a', chandelier: '#ffdf5a', vault_safe: '#333', rug: '#b0524a',
};

export function townToSvg(map: TownMap, level: Level = 0, scale = 14): string {
  const out: string[] = [];
  const rect = (x: number, y: number, w: number, h: number, fill: string, extra = '') =>
    out.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${fill}" ${extra}/>`);
  const line = (e: Edge, color: string, width: number) => {
    const [x2, y2] = e.side === 'N' ? [e.x + 1, e.y] : [e.x, e.y + 1];
    out.push(`<line x1="${e.x}" y1="${e.y}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${width}"/>`);
  };
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const i = y * map.width + x;
      const floor = map.floors[level][i] as number;
      const color = floor > 0 ? (FLOOR_COLOR[floor] as string) : level === 1 ? '#444' : TERRAIN_COLOR[TERRAINS[map.terrain[i] as number] ?? 'sand'];
      rect(x, y, 1.02, 1.02, color);
    }
  }
  for (const p of map.props) {
    if (p.level !== level) continue;
    const color = PROP_COLOR[p.kind] ?? '#8c6239';
    const s = p.solid ?? { hx: 0.18, hy: 0.18 };
    rect(p.x - s.hx, p.y - s.hy, s.hx * 2, s.hy * 2, color, p.solid ? (p.opaque ? 'stroke="#000" stroke-width=".06"' : '') : 'fill-opacity=".6"');
  }
  const here = <T extends { level: Level }>(list: readonly T[]) => list.filter((e) => e.level === level);
  for (const w of here(map.walls)) line(w, w.exterior ? '#2b1a0e' : '#5a4030', w.exterior ? 0.18 : 0.12);
  for (const w of here(map.windows)) line(w, '#58c4e8', 0.18);
  for (const d of here(map.doors)) line(d, d.kind === 'main' ? '#19d219' : d.kind === 'back' ? '#e8e81a' : d.kind === 'cell' || d.kind === 'vault' ? '#f0f' : '#fff', 0.2);
  if (level === 0) {
    for (const s of map.spawns) out.push(`<circle cx="${s.x}" cy="${s.y}" r=".25" fill="none" stroke="#00f" stroke-width=".1"/>`);
    for (const s of map.trial.seats) out.push(`<circle cx="${s.x}" cy="${s.y}" r=".28" fill="#fff" fill-opacity=".7"/>`);
    for (const s of map.trial.cells) out.push(`<circle cx="${s.x}" cy="${s.y}" r=".28" fill="#fa0" fill-opacity=".8"/>`);
    out.push(`<circle cx="${map.trial.stand.x}" cy="${map.trial.stand.y}" r=".35" fill="#d00"/>`);
  }
  for (const b of map.buildings) {
    if (level === 1 && b.storeys === 1) continue;
    out.push(`<text x="${b.rect.x + b.rect.w / 2}" y="${b.rect.y + b.rect.h / 2}" font-size="1" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="#000" stroke="#fff" stroke-width=".18" paint-order="stroke">${b.name.replace(/&/g, '&amp;')}</text>`);
  }
  if (level === 0) {
    for (const a of map.areas) {
      if (a.buildingId || a.kind === 'outskirts' || a.kind === 'alley') continue;
      const turn = a.h > a.w * 2 ? ` transform="rotate(90 ${a.x + a.w / 2} ${a.y + a.h / 2})"` : '';
      out.push(`<text x="${a.x + a.w / 2}" y="${a.y + a.h / 2}" font-size="1.1" font-family="serif" font-style="italic" text-anchor="middle" fill="#40220a"${turn}>${a.name}</text>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${map.width * scale}" height="${map.height * scale}" viewBox="0 0 ${map.width} ${map.height}">${out.join('')}</svg>`;
}

/** Two characters per tile: the left one is the west edge, the right one the content. Good enough for a terminal. */
export function townToAscii(map: TownMap, level: Level = 0): string {
  const { width: w, height: h } = map;
  const cell: string[][] = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const i = y * w + x;
      if ((map.floors[level][i] as number) > 0) return '.';
      return level === 1 ? ' ' : ({ sand: ' ', dirt: ' ', road: ':', grass: ',', rock: ' ', boardwalk: '=', gravel: '-', rail: '#', mud: '~' } as const)[TERRAINS[map.terrain[i] as number] ?? 'sand'];
    }),
  );
  for (const p of map.props) {
    if (p.level !== level || !p.solid) continue;
    for (let y = Math.floor(p.y - p.solid.hy); y <= p.y + p.solid.hy; y++) {
      for (let x = Math.floor(p.x - p.solid.hx); x <= p.x + p.solid.hx; x++) if (cell[y]?.[x] !== undefined) cell[y]![x] = p.opaque ? p.kind.charAt(0).toUpperCase() : p.kind.charAt(0);
    }
  }
  const rows: string[] = [];
  const edge = new Map<string, string>();
  for (const e of map.walls) if (e.level === level) edge.set(`${e.side}${e.x},${e.y}`, e.side === 'N' ? '--' : '|');
  for (const e of map.windows) if (e.level === level) edge.set(`${e.side}${e.x},${e.y}`, e.side === 'N' ? '~~' : '!');
  for (const e of map.doors) if (e.level === level) edge.set(`${e.side}${e.x},${e.y}`, e.side === 'N' ? '[]' : '+');
  for (let y = 0; y <= h; y++) {
    let top = '';
    let mid = '';
    for (let x = 0; x <= w; x++) {
      top += edge.get(`N${x},${y}`) ?? '  ';
      mid += (edge.get(`W${x},${y}`) ?? ' ') + (cell[y]?.[x] ?? ' ');
    }
    if (top.trim()) rows.push(top.trimEnd());
    rows.push(mid.trimEnd());
  }
  return rows.join('\n');
}
