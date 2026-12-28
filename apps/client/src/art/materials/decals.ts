import type { PlaceKind } from '@deadwood/shared';
import { make2d } from '../atlas/pages';
import { Rand, hashString } from '../geometry/builder';
import { css, mix, shade } from './palette';

/** [u0, v0, u1, v1] with v growing upwards, ready for Builder.quad and Builder.slab. */
export type UvRect = readonly [number, number, number, number];
export interface SignSpec { id: string; name: string; kind: PlaceKind }

const SIZE = 2048;
type Ctx = CanvasRenderingContext2D;
export const DISPLAY = '"Deadwood Display", "Rockwell Extra Bold", Rockwell, "Playbill", Georgia, serif';

export const COUNTS = { painting: 6, poster: 6, notice: 4, icon: 10, stencil: 6, glass: 3, tomb: 4, books: 3 } as const;

/** Every flat graphic of the town (lettering, posters, pictures, clock faces) on one sheet. */
export class Decals {
  readonly canvas: HTMLCanvasElement;
  private readonly rects = new Map<string, UvRect>();
  private readonly ctx: Ctx;
  private x = 0;
  private y = 0;
  private row = 0;

  constructor(signs: readonly SignSpec[]) {
    const { canvas, ctx } = make2d(SIZE, SIZE);
    this.canvas = canvas;
    this.ctx = ctx;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // night windows first: they must never be the ones left out of a full sheet
    this.add('pane', 122, 172, (c, w, h) => litPane(c, w, h, false));
    this.add('paneRound', 140, 140, (c, w, h) => litPane(c, w, h, true));
    for (const s of signs) if (s.kind !== 'residence') this.add(`sign:${s.id}`, 680, 170, (c, w, h) => signLettering(c, w, h, s));
    for (const s of signs) if (s.kind === 'residence') this.add(`sign:${s.id}`, 336, 84, (c, w, h) => signLettering(c, w, h, s));
    for (let i = 0; i < COUNTS.painting; i++) this.add(`painting${i}`, 224, 168, (c, w, h) => painting(c, w, h, i));
    for (let i = 0; i < COUNTS.poster; i++) this.add(`poster${i}`, 132, 176, (c, w, h) => poster(c, w, h, i));
    for (let i = 0; i < COUNTS.notice; i++) this.add(`notice${i}`, 110, 140, (c, w, h) => notice(c, w, h, i));
    for (let i = 0; i < COUNTS.icon; i++) this.add(`icon${i}`, 140, 140, (c, w, h) => icon(c, w, h, i));
    for (let i = 0; i < COUNTS.stencil; i++) this.add(`stencil${i}`, 160, 90, (c, w, h) => stencil(c, w, h, i));
    for (let i = 0; i < COUNTS.tomb; i++) this.add(`tomb${i}`, 120, 120, (c, w, h) => tomb(c, w, h, i));
    for (let i = 0; i < COUNTS.glass; i++) this.add(`glass${i}`, 120, 260, (c, w, h) => glass(c, w, h, i));
    for (let i = 0; i < COUNTS.books; i++) this.add(`books${i}`, 420, 120, (c, w, h) => books(c, w, h, i));
    this.add('clock', 170, 170, clock);
    this.add('cards', 128, 90, cards);
    this.add('keys', 120, 90, piano);
    this.add('express', 520, 70, (c, w, h) => lettering(c, 'DEADWOOD & PACIFIC', w / 2, h / 2, w * 0.94, h * 0.8, '#e9c778', '#5a3a1c'));
    this.add('loco', 90, 90, (c, w, h) => lettering(c, '37', w / 2, h / 2, w * 0.8, h * 0.8, '#f0d28a', '#4a2f18'));
    this.add('general', 520, 100, (c, w, h) => lettering(c, 'GENERAL GOODS', w / 2, h / 2, w * 0.94, h * 0.8, '#f3ead8', '#5a2a1c'));
    this.add('map', 200, 150, mapPaper);
    this.add('saloonsign', 220, 110, (c, w, h) => lettering(c, 'WHISKEY', w / 2, h / 2, w * 0.92, h * 0.66, '#f6d98c', '#5a2018'));
  }

  /** Free height left on the sheet, for the dev page. */
  get room(): number { return SIZE - this.y - this.row; }

  private add(key: string, w: number, h: number, draw: (c: Ctx, w: number, h: number) => void): void {
    if (this.x + w + 4 > SIZE) { this.x = 0; this.y += this.row + 4; this.row = 0; }
    if (this.y + h > SIZE) { this.rects.set(key, [0, 0, 0.001, 0.001]); return; } // full: an empty board beats a failed bake
    const c = this.ctx;
    c.save();
    c.translate(this.x + 2, this.y + 2);
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    draw(c, w, h);
    c.restore();
    this.rects.set(key, [(this.x + 2.5) / SIZE, 1 - (this.y + h + 1.5) / SIZE, (this.x + w + 1.5) / SIZE, 1 - (this.y + 2.5) / SIZE]);
    this.x += w + 4;
    this.row = Math.max(this.row, h);
  }
  uv(key: string): UvRect {
    const r = this.rects.get(key);
    if (!r) throw new Error(`Unknown decal ${key}`);
    return r;
  }
}

/** Margin around a lit window for its bloom, in world units. */
export const PANE_PAD = 0.2;
/** Lamp-lit glass with a soft bloom; drawn additively at night. */
function litPane(g: Ctx, w: number, h: number, round: boolean): void {
  const p = PANE_PAD * 110, box = (grow: number): void => { g.beginPath(); if (round) g.ellipse(w / 2, h / 2, w / 2 - p + grow, h / 2 - p + grow, 0, 0, 7); else g.roundRect(p - grow, p - grow, w - 2 * (p - grow), h - 2 * (p - grow), 2 + grow); };
  for (let i = 10; i > 0; i--) { g.fillStyle = 'rgba(255,164,70,.045)'; box(i * 2.1); g.fill(); }
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; box(0); g.fill(); g.globalCompositeOperation = 'source-over';
  const f = g.createLinearGradient(0, p, 0, h - p); f.addColorStop(0, 'rgba(255,150,64,.62)'); f.addColorStop(0.6, 'rgba(255,190,98,.8)'); f.addColorStop(1, 'rgba(255,212,140,.7)');
  g.fillStyle = f; box(0); g.fill();
  if (!round) { g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(w / 2 - 2, p, 4, h - 2 * p); g.fillRect(p, h * 0.44, w - 2 * p, 4); }
}

function lettering(c: Ctx, text: string, x: number, y: number, maxW: number, size: number, fill: string, drop: string | null, spacing = 0.03): void {
  c.save();
  c.font = `900 ${size}px ${DISPLAY}`;
  c.letterSpacing = `${size * spacing}px`;
  const w = c.measureText(text).width;
  c.translate(x, y);
  // Squeeze rather than shrink: condensed wood type is right for the period.
  const k = Math.min(1.25, maxW / w);
  c.scale(k, Math.min(1.06, Math.max(k, 0.9)));
  c.lineJoin = 'round';
  if (drop) { c.fillStyle = drop; c.strokeStyle = drop; c.lineWidth = size * 0.07; c.strokeText(text, size * 0.045, size * 0.055); c.fillText(text, size * 0.045, size * 0.055); }
  c.fillStyle = fill; c.strokeStyle = fill; c.lineWidth = size * 0.028;
  c.strokeText(text, 0, 0); c.fillText(text, 0, 0);
  c.restore();
}

const SIGN_INK: Partial<Record<PlaceKind, [string, string]>> = {
  saloon: ['#f7dc94', '#4c1712'], bank: ['#f0cf80', '#2c2018'], hotel: ['#f8ebcb', '#46241a'], church: ['#4b3524', '#e8d8b8'], station: ['#f5e6c2', '#33241a'],
  sheriff_office: ['#f6e3b4', '#2b1a12'], clinic: ['#8d2f28', '#f5ead3'], blacksmith: ['#f0c47a', '#2a1c14'], warehouse: ['#f3e2bd', '#3c2618'], residence: ['#4a3020', '#ecd9b0'],
};
/** Lettering only, on transparency, so the grain of the board shows through. */
function signLettering(c: Ctx, w: number, h: number, s: SignSpec): void {
  const [ink, drop] = SIGN_INK[s.kind] ?? ['#f3e2bd', '#3c2618'];
  const words = s.name.toUpperCase().split(' ');
  let lines = [words.join(' ')];
  if (s.name.length > 15 && words.length > 1) {
    let best = 1, bd = Infinity;
    for (let i = 1; i < words.length; i++) {
      const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
      if (d < bd) { bd = d; best = i; }
    }
    lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }
  if (lines.length === 1) {
    lettering(c, lines[0] as string, w / 2, h / 2, w * 0.86, h * 0.62, ink, drop);
    c.fillStyle = ink;
    for (const sx of [0.035, 0.965]) star(c, w * sx, h / 2, h * 0.09, 5);
  } else {
    lettering(c, lines[0] as string, w / 2, h * 0.29, w * 0.92, h * 0.45, ink, drop);
    lettering(c, lines[1] as string, w / 2, h * 0.74, w * 0.92, h * 0.45, ink, drop);
  }
}

function star(c: Ctx, x: number, y: number, r: number, n: number, inner = 0.42, rot = -Math.PI / 2): void {
  c.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n, q = i % 2 ? r * inner : r;
    c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  c.closePath(); c.fill();
}

function paper(c: Ctx, w: number, h: number, base: number, rnd: Rand): void {
  c.fillStyle = css(base);
  c.beginPath();
  // Torn, slightly irregular edges.
  const e = Math.min(w, h) * 0.03, n = 9;
  const pt = (x: number, y: number): void => c.lineTo(x, y);
  for (let i = 0; i <= n; i++) pt((i / n) * w, rnd.next() * e);
  for (let i = 0; i <= n; i++) pt(w - rnd.next() * e, (i / n) * h);
  for (let i = n; i >= 0; i--) pt((i / n) * w, h - rnd.next() * e);
  for (let i = n; i >= 0; i--) pt(rnd.next() * e, (i / n) * h);
  c.closePath(); c.fill();
  c.save(); c.clip();
  for (let i = 0; i < 26; i++) {
    c.fillStyle = css(shade(base, rnd.chance(0.6) ? 0.72 : 1.1), 0.05 + rnd.next() * 0.09);
    c.beginPath(); c.ellipse(rnd.next() * w, rnd.next() * h, rnd.range(4, w * 0.35), rnd.range(3, h * 0.2), rnd.next() * 3, 0, 7); c.fill();
  }
  c.restore();
}

function mugshot(c: Ctx, x: number, y: number, r: number, k: number): void {
  c.fillStyle = '#5b4230';
  // hat
  c.beginPath(); c.ellipse(x, y - r * 0.42, r * 1.25, r * 0.22, 0, 0, 7); c.fill();
  c.beginPath(); c.moveTo(x - r * 0.62, y - r * 0.45); c.quadraticCurveTo(x - r * 0.55, y - r * (1.2 + (k % 3) * 0.1), x, y - r * 1.05); c.quadraticCurveTo(x + r * 0.55, y - r * (1.2 + (k % 3) * 0.1), x + r * 0.62, y - r * 0.45); c.fill();
  // shoulders and face
  c.beginPath(); c.ellipse(x, y + r * 1.25, r * 1.2, r * 0.6, 0, Math.PI, 0); c.fill();
  c.fillStyle = '#c69b6d'; c.beginPath(); c.ellipse(x, y + r * 0.1, r * 0.6, r * 0.68, 0, 0, 7); c.fill();
  c.fillStyle = '#33231a';
  c.fillRect(x - r * 0.36, y - r * 0.08, r * 0.2, r * 0.12); c.fillRect(x + r * 0.16, y - r * 0.08, r * 0.2, r * 0.12);
  c.fillRect(x - r * 0.42, y - r * 0.24, r * 0.32, r * 0.08); c.fillRect(x + r * 0.1, y - r * 0.24, r * 0.32, r * 0.08);
  if (k % 3 === 0) { c.beginPath(); c.ellipse(x, y + r * 0.34, r * 0.42, r * 0.13, 0, 0, 7); c.fill(); }
  else if (k % 3 === 1) { c.beginPath(); c.moveTo(x - r * 0.62, y + r * 0.15); c.lineTo(x + r * 0.62, y + r * 0.15); c.lineTo(x, y + r * 0.95); c.fill(); }
  else { c.beginPath(); c.ellipse(x, y + r * 0.55, r * 0.58, r * 0.42, 0, 0, 7); c.fill(); }
}

function poster(c: Ctx, w: number, h: number, i: number): void {
  const rnd = new Rand(40 + i);
  paper(c, w, h, mix(0xe9d3a3, 0xd9b77c, rnd.next()), rnd);
  const ink = '#3a2417';
  if (i < 4) {
    lettering(c, 'WANTED', w / 2, h * 0.14, w * 0.84, h * 0.17, ink, null);
    c.strokeStyle = ink; c.lineWidth = 2; c.strokeRect(w * 0.16, h * 0.26, w * 0.68, h * 0.44);
    mugshot(c, w / 2, h * 0.5, w * 0.2, i);
    lettering(c, `$${[500, 1000, 250, 800][i]}`, w / 2, h * 0.79, w * 0.7, h * 0.13, '#7d2a22', null);
    c.fillStyle = css(0x3a2417, 0.7); c.fillRect(w * 0.18, h * 0.89, w * 0.64, 3); c.fillRect(w * 0.28, h * 0.935, w * 0.44, 3);
  } else {
    lettering(c, i === 4 ? 'TONIGHT' : 'STAGE', w / 2, h * 0.15, w * 0.8, h * 0.15, '#7d2a22', null);
    c.fillStyle = i === 4 ? '#8d3832' : '#54705f'; c.beginPath(); c.arc(w / 2, h * 0.48, w * 0.27, 0, 7); c.fill();
    c.fillStyle = '#e9c778'; star(c, w / 2, h * 0.48, w * 0.2, i === 4 ? 5 : 8);
    lettering(c, i === 4 ? 'BIG SHOW' : 'COACH', w / 2, h * 0.8, w * 0.84, h * 0.15, ink, null);
  }
}
function notice(c: Ctx, w: number, h: number, i: number): void {
  const rnd = new Rand(80 + i);
  paper(c, w, h, i === 1 ? 0xf1e3c2 : i === 2 ? 0xdcc08c : 0xead7ad, rnd);
  lettering(c, ['NOTICE', 'GAZETTE', 'REWARD', 'MEETING'][i] ?? 'NOTICE', w / 2, h * 0.14, w * 0.82, h * 0.15, '#3a2417', null);
  c.fillStyle = css(0x3a2417, 0.62);
  for (let k = 0; k < 9; k++) {
    const half = i === 1;
    c.fillRect(w * 0.12, h * (0.28 + k * 0.072), w * (half ? 0.34 : 0.76 - rnd.next() * 0.25), 3);
    if (half) c.fillRect(w * 0.54, h * (0.28 + k * 0.072), w * 0.34, 3);
  }
  if (i === 1) { c.fillStyle = '#7a5b40'; c.fillRect(w * 0.12, h * 0.28, w * 0.34, h * 0.24); }
}

/** Little landscapes and portraits: broad colour patches that still read at 30 px. */
function painting(c: Ctx, w: number, h: number, i: number): void {
  const sky = c.createLinearGradient(0, 0, 0, h);
  const [a, b] = ([['#6f8fae', '#f1c489'], ['#d9603b', '#f6cc7a'], ['#40546e', '#a68a86'], ['#2d2620', '#5a4231'], ['#7fa3a8', '#ecdcae'], ['#3b2a22', '#6b4a30']] as const)[i % 6] as readonly [string, string];
  sky.addColorStop(0, a); sky.addColorStop(1, b);
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  if (i === 3 || i === 5) {
    // Portrait of somebody important.
    c.fillStyle = i === 3 ? '#1f2731' : '#5c2622'; c.beginPath(); c.ellipse(w / 2, h * 1.06, w * 0.3, h * 0.42, 0, 0, 7); c.fill();
    c.fillStyle = '#e8d8b8'; c.beginPath(); c.moveTo(w * 0.45, h * 0.66); c.lineTo(w * 0.55, h * 0.66); c.lineTo(w / 2, h * 0.92); c.fill();
    c.fillStyle = '#d6a47c'; c.beginPath(); c.ellipse(w / 2, h * 0.43, w * 0.115, h * 0.23, 0, 0, 7); c.fill();
    c.fillStyle = i === 3 ? '#e4dccb' : '#3c2418';
    c.beginPath(); c.ellipse(w / 2, h * 0.27, w * 0.125, h * 0.12, 0, Math.PI, 0); c.fill();
    c.beginPath(); c.ellipse(w / 2, h * 0.56, w * 0.1, h * (i === 3 ? 0.13 : 0.045), 0, 0, 7); c.fill();
    c.fillStyle = '#2b1c14'; c.fillRect(w * 0.455, h * 0.4, w * 0.025, h * 0.035); c.fillRect(w * 0.52, h * 0.4, w * 0.025, h * 0.035);
    return;
  }
  c.fillStyle = i === 1 ? '#f9e3a2' : 'rgba(255,240,205,.85)'; c.beginPath(); c.arc(w * (i === 1 ? 0.5 : 0.76), h * (i === 1 ? 0.55 : 0.28), h * 0.13, 0, 7); c.fill();
  const mesa = (x: number, y: number, ww: number, hh: number, col: string): void => {
    c.fillStyle = col; c.beginPath(); c.moveTo(x, y); c.lineTo(x + ww * 0.13, y - hh); c.lineTo(x + ww * 0.82, y - hh * 0.94); c.lineTo(x + ww, y); c.fill();
  };
  mesa(w * 0.04, h * 0.7, w * 0.38, h * 0.34, i === 2 ? '#39435a' : '#a2553a'); mesa(w * 0.56, h * 0.72, w * 0.4, h * 0.24, i === 2 ? '#2d3548' : '#8a4632');
  c.fillStyle = i === 2 ? '#242a36' : i === 4 ? '#7d8f45' : '#c98d52'; c.fillRect(0, h * 0.7, w, h * 0.3);
  c.fillStyle = i === 4 ? '#6a4a30' : '#5f6b38';
  if (i === 0) { c.fillRect(w * 0.42, h * 0.45, w * 0.045, h * 0.42); c.fillRect(w * 0.36, h * 0.56, w * 0.12, h * 0.06); c.fillRect(w * 0.36, h * 0.46, w * 0.03, h * 0.13); }
  if (i === 4) { c.beginPath(); c.ellipse(w * 0.4, h * 0.66, w * 0.12, h * 0.1, 0, 0, 7); c.fill(); c.fillRect(w * 0.31, h * 0.68, w * 0.025, h * 0.2); c.fillRect(w * 0.46, h * 0.68, w * 0.025, h * 0.2); c.beginPath(); c.moveTo(w * 0.48, h * 0.68); c.lineTo(w * 0.56, h * 0.42); c.lineTo(w * 0.62, h * 0.5); c.lineTo(w * 0.54, h * 0.7); c.fill(); }
  if (i === 2) { c.fillStyle = '#f2d38b'; for (let k = 0; k < 9; k++) c.fillRect(((k * 47) % 97) / 97 * w, ((k * 31) % 53) / 53 * h * 0.4, 3, 3); }
}

function icon(c: Ctx, w: number, h: number, i: number): void {
  const m = w / 2;
  c.fillStyle = '#f2d594'; c.strokeStyle = '#f2d594'; c.lineWidth = w * 0.08; c.lineCap = 'round'; c.lineJoin = 'round';
  if (i === 0) star(c, m, m, w * 0.42, 5, 0.45); // sheriff
  else if (i === 1) { c.fillRect(w * 0.24, h * 0.3, w * 0.38, h * 0.5); c.beginPath(); c.arc(w * 0.64, h * 0.52, w * 0.14, -1.4, 1.4); c.stroke(); c.fillStyle = '#fff6df'; for (const x of [0.28, 0.42, 0.56]) { c.beginPath(); c.arc(w * x, h * 0.27, w * 0.11, 0, 7); c.fill(); } } // beer
  else if (i === 2) { c.fillStyle = '#b8352c'; c.fillRect(w * 0.4, h * 0.16, w * 0.2, h * 0.68); c.fillRect(w * 0.16, h * 0.4, w * 0.68, h * 0.2); } // cross
  else if (i === 3) { c.lineWidth = w * 0.13; c.beginPath(); c.arc(m, h * 0.42, w * 0.26, Math.PI * 0.95, Math.PI * 2.05); c.lineTo(w * 0.66, h * 0.82); c.moveTo(w * 0.24, h * 0.46); c.lineTo(w * 0.34, h * 0.82); c.stroke(); } // horseshoe
  else if (i === 4) { c.fillRect(w * 0.14, h * 0.3, w * 0.09, h * 0.5); c.fillRect(w * 0.14, h * 0.55, w * 0.72, h * 0.14); c.fillRect(w * 0.77, h * 0.5, w * 0.09, h * 0.3); c.fillRect(w * 0.27, h * 0.42, w * 0.2, h * 0.12); } // bed
  else if (i === 5) { c.beginPath(); c.arc(m, m, w * 0.36, 0, 7); c.fill(); lettering(c, '$', m, m, w * 0.4, h * 0.56, '#5a3a1c', null); } // bank
  else if (i === 6) { c.fillRect(w * 0.1, h * 0.36, w * 0.56, h * 0.27); c.fillRect(w * 0.58, h * 0.2, w * 0.27, h * 0.43); c.fillRect(w * 0.18, h * 0.16, w * 0.12, h * 0.22); for (const x of [0.24, 0.46, 0.72]) { c.beginPath(); c.arc(w * x, h * 0.74, w * 0.11, 0, 7); c.fill(); } } // train
  else if (i === 7) { c.strokeRect(w * 0.2, h * 0.24, w * 0.6, h * 0.54); c.beginPath(); c.moveTo(w * 0.2, h * 0.24); c.lineTo(w * 0.8, h * 0.78); c.moveTo(w * 0.8, h * 0.24); c.lineTo(w * 0.2, h * 0.78); c.stroke(); } // crate
  else if (i === 8) { c.beginPath(); c.arc(w * 0.32, m, w * 0.15, 0, 7); c.stroke(); c.beginPath(); c.moveTo(w * 0.47, m); c.lineTo(w * 0.86, m); c.moveTo(w * 0.72, m); c.lineTo(w * 0.72, h * 0.66); c.moveTo(w * 0.84, m); c.lineTo(w * 0.84, h * 0.62); c.stroke(); } // key
  else { c.fillRect(w * 0.44, h * 0.12, w * 0.12, h * 0.76); c.fillRect(w * 0.26, h * 0.32, w * 0.48, h * 0.12); } // latin cross
}
function stencil(c: Ctx, w: number, h: number, i: number): void {
  const t = ['TNT', 'FLOUR', 'TOOLS', 'BEANS', 'FRAGILE', 'WHISKEY'][i] ?? 'GOODS';
  lettering(c, t, w / 2, h * 0.42, w * 0.88, h * 0.6, i === 0 ? '#9c2f25' : '#3a2417', null, 0.06);
  c.fillStyle = '#3a2417'; c.fillRect(w * 0.12, h * 0.82, w * 0.76, h * 0.05);
}
function tomb(c: Ctx, w: number, h: number, i: number): void {
  lettering(c, 'R.I.P.', w / 2, h * 0.26, w * 0.7, h * 0.3, '#4a4038', null);
  c.fillStyle = '#5b5048';
  for (let k = 0; k < 3; k++) c.fillRect(w * (0.2 + ((i + k) % 3) * 0.04), h * (0.52 + k * 0.15), w * (0.6 - ((i + k) % 3) * 0.08), h * 0.055);
}
function glass(c: Ctx, w: number, h: number, i: number): void {
  const rnd = new Rand(i + 7);
  const cols = [['#3f6fa3', '#e0b04c', '#a33a35', '#5d8f5c', '#7fb0c4'], ['#a33a35', '#e8c25a', '#3b5f8f', '#c9743c', '#6fa08c'], ['#4f7f6a', '#d9a441', '#7a3d63', '#4b78a8', '#e6d9a8']][i] as string[];
  c.fillStyle = '#2a2320'; c.fillRect(0, 0, w, h);
  const nx = 4, ny = 9;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    c.fillStyle = cols[rnd.int(0, cols.length - 1)] as string;
    c.beginPath(); const x0 = (x / nx) * w + 2, y0 = (y / ny) * h + 2, ww = w / nx - 4, hh = h / ny - 4;
    if ((x + y) % 2) { c.moveTo(x0, y0); c.lineTo(x0 + ww, y0 + hh * 0.2); c.lineTo(x0 + ww, y0 + hh); c.lineTo(x0, y0 + hh * 0.8); } else c.rect(x0, y0, ww, hh);
    c.fill();
  }
  c.fillStyle = '#2a2320'; c.beginPath(); c.arc(w / 2, h * 0.3, w * 0.34, 0, 7); c.fill();
  c.fillStyle = '#f0d078'; star(c, w / 2, h * 0.3, w * 0.3, 8, 0.5);
  c.fillStyle = cols[2] as string; c.beginPath(); c.arc(w / 2, h * 0.3, w * 0.11, 0, 7); c.fill();
}
function books(c: Ctx, w: number, h: number, i: number): void {
  const rnd = new Rand(hashString(`books${i}`));
  c.fillStyle = '#1d1511'; c.fillRect(0, 0, w, h);
  const pal = [0x8d3832, 0x5c6f4a, 0x4d6180, 0xb98a4a, 0x6b4630, 0xd8c39a, 0x7b4a5c, 0x3f5350];
  for (let x = 2; x < w - 8;) {
    const bw = rnd.range(12, 30), bh = h * rnd.range(0.72, 0.97), col = rnd.pick(pal);
    const g = c.createLinearGradient(x, 0, x + bw, 0);
    g.addColorStop(0, css(shade(col, 0.72))); g.addColorStop(0.35, css(shade(col, 1.15))); g.addColorStop(1, css(shade(col, 0.66)));
    c.fillStyle = g; c.fillRect(x, h - bh, bw - 1.5, bh);
    c.fillStyle = css(0xe0c07a, 0.85); c.fillRect(x + 2, h - bh * 0.84, bw - 6, 3); c.fillRect(x + 2, h - bh * 0.2, bw - 6, 3);
    if (rnd.chance(0.5)) c.fillRect(x + bw * 0.3, h - bh * 0.66, bw * 0.3, bh * 0.24);
    x += bw + (rnd.chance(0.12) ? 9 : 0);
  }
}
function clock(c: Ctx, w: number): void {
  const m = w / 2;
  c.fillStyle = '#b88b4a'; c.beginPath(); c.arc(m, m, m - 1, 0, 7); c.fill();
  c.fillStyle = '#f6ead0'; c.beginPath(); c.arc(m, m, m * 0.88, 0, 7); c.fill();
  c.fillStyle = '#2b2019';
  ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, k) => {
    const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
    c.save(); c.translate(m + Math.cos(a) * m * 0.68, m + Math.sin(a) * m * 0.68); c.rotate(a + Math.PI / 2); c.font = `900 ${m * 0.26}px Georgia, serif`; c.fillText(t, 0, 0); c.restore();
  });
  c.strokeStyle = '#2b2019'; c.lineCap = 'round';
  c.lineWidth = m * 0.1; c.beginPath(); c.moveTo(m, m); c.lineTo(m + m * 0.3, m - m * 0.24); c.stroke();
  c.lineWidth = m * 0.065; c.beginPath(); c.moveTo(m, m); c.lineTo(m - m * 0.12, m - m * 0.62); c.stroke();
  c.beginPath(); c.arc(m, m, m * 0.08, 0, 7); c.fill();
}
function cards(c: Ctx, w: number, h: number): void {
  [['A', '#2b2019'], ['K', '#a8322b']].forEach(([t, col], i) => {
    const x = i * (w / 2) + 2;
    c.fillStyle = '#f8f0de'; c.fillRect(x, 2, w / 2 - 4, h - 4);
    c.fillStyle = col as string; c.font = `900 ${h * 0.6}px Georgia, serif`; c.fillText(t as string, x + w / 4 - 2, h * 0.52);
  });
}
function piano(c: Ctx, w: number, h: number): void {
  c.fillStyle = '#f4ead2'; c.fillRect(0, 0, w, h); c.fillStyle = '#4a3c30';
  for (let i = 1; i < 14; i++) c.fillRect((i / 14) * w - 1, 0, 2, h);
  c.fillStyle = '#1e1714'; for (let i = 0; i < 14; i++) if (![2, 6, 9, 13].includes(i)) c.fillRect(((i + 1) / 14) * w - 3, 0, 6, h * 0.6);
}
function mapPaper(c: Ctx, w: number, h: number): void {
  paper(c, w, h, 0xe6cd9a, new Rand(3));
  c.strokeStyle = '#7a4a2c'; c.lineWidth = 3; c.beginPath(); c.moveTo(w * 0.1, h * 0.7); c.bezierCurveTo(w * 0.3, h * 0.2, w * 0.55, h * 0.95, w * 0.9, h * 0.35); c.stroke();
  c.strokeStyle = '#54707c'; c.beginPath(); c.moveTo(w * 0.2, h * 0.08); c.bezierCurveTo(w * 0.3, h * 0.5, w * 0.7, h * 0.4, w * 0.75, h * 0.95); c.stroke();
  c.fillStyle = '#a8322b'; star(c, w * 0.6, h * 0.45, 10, 5);
}
