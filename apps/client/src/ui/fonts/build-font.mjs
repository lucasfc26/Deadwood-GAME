/**
 * Draws "Deadwood Display", the original wood-type face used by titles, and writes it as a TrueType font.
 * Run with `node build-font.mjs` after changing a glyph. Everything is straight-edged on purpose: wood type was cut
 * with a router and chamfered, and heavy slabs over thin stems are what makes a "wanted" poster read as one.
 */
import { writeFileSync } from 'node:fs';

const UPM = 1000;
const CAP = 740;
const SMALL = 590; // lowercase is drawn as small capitals
const ASC = 980;
const DESC = -240;

/** Glyph metrics for one size. S: stem, B: slab, T: thin bar, C: chamfer. */
const size = (H) => (H === CAP ? { H, S: 118, B: 138, T: 84, C: 62, G: 26 } : { H, S: 108, B: 118, T: 74, C: 52, G: 22 });

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const hole = (pts) => ({ hole: true, pts });
/** Rectangle with chamfered corners; `k` selects corners [bl, br, tr, tl]. */
const oct = (x, y, w, h, c, k = [1, 1, 1, 1]) => {
  const p = [];
  p.push(...(k[0] ? [[x, y + c], [x + c, y]] : [[x, y]]));
  p.push(...(k[1] ? [[x + w - c, y], [x + w, y + c]] : [[x + w, y]]));
  p.push(...(k[2] ? [[x + w, y + h - c], [x + w - c, y + h]] : [[x + w, y + h]]));
  p.push(...(k[3] ? [[x + c, y + h], [x, y + h - c]] : [[x, y + h]]));
  return p;
};
/** Stem with slabs at the requested ends. */
const post = (m, x, { top = 1, bottom = 1, l = 1, r = 1, y0 = 0, y1 = m.H } = {}) => {
  const out = [rect(x, y0, m.S, y1 - y0)];
  const b = m.B * 0.62;
  const x0 = x - (l ? m.G * 1.5 : 0);
  const w = m.S + (l ? m.G * 1.5 : 0) + (r ? m.G * 1.5 : 0);
  if (bottom) out.push(rect(x0, y0, w, b));
  if (top) out.push(rect(x0, y1 - b, w, b));
  return out;
};
const P = (m) => m.G * 1.5; // serif projection

const LETTERS = {
  A(m) {
    const W = m.H * 0.66, h = m.H, s = m.S;
    return [W, [
      [[P(m), 0], [P(m) + s * 0.92, 0], [W / 2 + s * 0.12, h], [W / 2 - s * 0.72, h]],
      [[W - P(m), 0], [W - P(m) - s, 0], [W / 2 - s * 0.32, h], [W / 2 + s * 0.72, h]],
      rect(W * 0.22, h * 0.24, W * 0.56, m.T * 0.95),
      rect(0, 0, s * 1.75, m.B * 0.6), rect(W - s * 1.75, 0, s * 1.75, m.B * 0.6),
      rect(W / 2 - s * 1.05, h - m.B * 0.5, s * 2.1, m.B * 0.5),
    ]];
  },
  B(m) {
    const W = m.H * 0.62, h = m.H, x = P(m), mid = h * 0.52;
    return [W, [
      ...post(m, x, { r: 0 }),
      oct(x, 0, W - x, mid + m.T / 2, m.C, [0, 1, 1, 0]), oct(x, mid - m.T / 2, W - x - 12, h - mid + m.T / 2, m.C, [0, 1, 1, 0]),
      hole(oct(x + m.S, m.B, W - x - 2 * m.S, mid - m.T / 2 - m.B, m.C * 0.45, [0, 1, 1, 0])),
      hole(oct(x + m.S, mid + m.T / 2, W - x - 2 * m.S - 12, h - mid - m.T / 2 - m.B, m.C * 0.45, [0, 1, 1, 0])),
    ], { cut: true }];
  },
  C(m) {
    const W = m.H * 0.6, h = m.H, s = m.S, c = m.C, i = c * 0.45, t = h * 0.35;
    return [W, [[
      [c, 0], [W - c, 0], [W, c], [W, t], [W - s, t], [W - s, m.B], [s + i, m.B], [s, m.B + i], [s, h - m.B - i], [s + i, h - m.B],
      [W - s, h - m.B], [W - s, h - t], [W, h - t], [W, h - c], [W - c, h], [c, h], [0, h - c], [0, c],
    ]]];
  },
  D(m) {
    const W = m.H * 0.63, h = m.H, x = P(m);
    return [W, [
      oct(x, 0, W - x, h, m.C * 1.15, [0, 1, 1, 0]), rect(0, 0, x + 4, m.B * 0.62), rect(0, h - m.B * 0.62, x + 4, m.B * 0.62),
      hole(oct(x + m.S, m.B, W - x - 2 * m.S, h - 2 * m.B, m.C * 0.5, [0, 1, 1, 0])),
    ]];
  },
  E(m) {
    const W = m.H * 0.56, h = m.H, x = P(m);
    return [W, [
      ...post(m, x, { r: 0 }), rect(x, 0, W - x, m.B * 0.8), rect(x, h - m.B * 0.8, W - x, m.B * 0.8),
      rect(W - m.S * 0.72, 0, m.S * 0.72, h * 0.31), rect(W - m.S * 0.72, h * 0.71, m.S * 0.72, h * 0.29),
      rect(x, h / 2 - m.T / 2, W * 0.6, m.T), rect(W * 0.56, h / 2 - m.T * 0.95, m.S * 0.5, m.T * 1.9),
    ]];
  },
  F(m) {
    const W = m.H * 0.54, h = m.H, x = P(m);
    return [W, [
      ...post(m, x), rect(x, h - m.B * 0.8, W - x, m.B * 0.8), rect(W - m.S * 0.72, h * 0.69, m.S * 0.72, h * 0.31),
      rect(x, h / 2 - m.T / 2 - 10, W * 0.6, m.T), rect(W * 0.56, h / 2 - m.T * 0.95 - 10, m.S * 0.5, m.T * 1.9),
    ]];
  },
  G(m) {
    const [W, c] = LETTERS.C(m);
    return [W + 6, [...c, rect(W - m.S, 0 + m.C, m.S, m.H * 0.4), rect(W * 0.52, m.H * 0.36, W * 0.48 + 6, m.T)]];
  },
  H(m) {
    const W = m.H * 0.68, x = P(m);
    return [W, [...post(m, x), ...post(m, W - x - m.S), rect(x, m.H / 2 - m.T / 2, W - 2 * x, m.T)]];
  },
  I(m) { const W = m.S + 2 * P(m); return [W, post(m, P(m))]; },
  J(m) {
    const W = m.H * 0.5, h = m.H, s = m.S, c = m.C, x = P(m);
    return [W, [[
      [c, 0], [W - x - c, 0], [W - x, c], [W - x, h], [W - x - s, h], [W - x - s, m.B], [s * 0.86, m.B], [s * 0.86, h * 0.33], [0, h * 0.33], [0, c],
    ], rect(W - x * 2 - s, h - m.B * 0.62, s + 2 * x, m.B * 0.62)]];
  },
  K(m) {
    const W = m.H * 0.68, h = m.H, s = m.S, x = P(m);
    return [W, [
      ...post(m, x),
      [[x + s * 0.7, h * 0.36], [x + s * 0.7, h * 0.56], [W - x - s * 1.05, h], [W - x + s * 0.02, h]],
      [[x + s * 1.1, h * 0.5], [x + s * 1.75, h * 0.62], [W - x + 8, 0], [W - x - s * 1.15, 0]],
      rect(W - s * 1.75, h - m.B * 0.58, s * 1.65, m.B * 0.58), rect(W - s * 1.8, 0, s * 1.8, m.B * 0.58),
    ]];
  },
  L(m) {
    const W = m.H * 0.54, x = P(m);
    return [W, [...post(m, x), rect(x, 0, W - x, m.B * 0.8), rect(W - m.S * 0.76, 0, m.S * 0.76, m.H * 0.33)]];
  },
  M(m) {
    const W = m.H * 0.86, h = m.H, s = m.S, x = P(m);
    return [W, [
      ...post(m, x, { r: 1 }), ...post(m, W - x - s),
      [[x, h], [x + s * 1.02, h], [W / 2 + s * 0.42, h * 0.2], [W / 2 - s * 0.42, h * 0.2]],
      [[W - x, h], [W - x - s * 1.02, h], [W / 2 - s * 0.42, h * 0.2], [W / 2 + s * 0.42, h * 0.2]],
    ]];
  },
  N(m) {
    const W = m.H * 0.7, h = m.H, s = m.S, x = P(m);
    return [W, [
      ...post(m, x, { r: 1 }).slice(0, 2), rect(0, h - m.B * 0.62, x + s, m.B * 0.62),
      rect(W - x - s, 0, s, h), rect(W - 2 * x - s, h - m.B * 0.62, s + 2 * x, m.B * 0.62),
      [[x, h], [x + s * 1.1, h], [W - x, 0], [W - x - s * 1.1, 0]],
    ]];
  },
  O(m) {
    const W = m.H * 0.62, h = m.H;
    return [W, [oct(0, 0, W, h, m.C * 1.15), hole(oct(m.S, m.B, W - 2 * m.S, h - 2 * m.B, m.C * 0.5))]];
  },
  P(m) {
    const W = m.H * 0.6, h = m.H, x = P(m), y = h * 0.4;
    return [W, [
      ...post(m, x).slice(0, 2), rect(0, h - m.B * 0.62, x + 4, m.B * 0.62),
      oct(x, y, W - x, h - y, m.C, [0, 1, 1, 0]),
      hole(oct(x + m.S, y + m.T, W - x - 2 * m.S, h - y - m.T - m.B, m.C * 0.45, [0, 1, 1, 0])),
    ], { cut: true }];
  },
  Q(m) {
    const [W, c] = LETTERS.O(m);
    return [W, [...c, [[W * 0.5, m.H * 0.2], [W * 0.72, m.H * 0.24], [W + 24, -m.H * 0.09], [W - m.S * 0.9, -m.H * 0.09]]]];
  },
  R(m) {
    const [W, c] = LETTERS.P(m);
    const w2 = W + 26, s = m.S;
    return [w2, [...c, [[W * 0.44, m.H * 0.43], [W * 0.44 + s * 1.12, m.H * 0.43], [w2 - P(m) + 4, 0], [w2 - P(m) - s * 1.12, 0]],
      rect(w2 - s * 1.55, 0, s * 1.55, m.B * 0.6)], { cut: true }];
  },
  S(m) {
    const W = m.H * 0.57, h = m.H, s = m.S, c = m.C, i = c * 0.4, a = h / 2 - m.B * 0.44, b = h / 2 + m.B * 0.44, t = h * 0.31;
    return [W, [[
      [c, 0], [W - c, 0], [W, c], [W, b - c], [W - c, b], [s + i, b], [s, b + i], [s, h - m.B - i], [s + i, h - m.B], [W - s, h - m.B],
      [W - s, h - t], [W, h - t], [W, h - c], [W - c, h], [c, h], [0, h - c], [0, a + c], [c, a], [W - s - i, a], [W - s, a - i],
      [W - s, m.B + i], [W - s - i, m.B], [s, m.B], [s, t], [0, t], [0, c],
    ]]];
  },
  T(m) {
    const W = m.H * 0.62, h = m.H;
    return [W, [...post(m, W / 2 - m.S / 2, { top: 0 }), rect(0, h - m.B * 0.8, W, m.B * 0.8),
      rect(0, h * 0.68, m.S * 0.66, h * 0.32), rect(W - m.S * 0.66, h * 0.68, m.S * 0.66, h * 0.32)]];
  },
  U(m) {
    const W = m.H * 0.68, h = m.H, s = m.S, c = m.C, i = c * 0.45, x = P(m), b = m.B * 0.62;
    return [W, [[
      [x + c, 0], [W - x - c, 0], [W - x, c], [W - x, h], [W - x - s, h], [W - x - s, m.B + i], [W - x - s - i, m.B], [x + s + i, m.B], [x + s, m.B + i], [x + s, h], [x, h], [x, c],
    ], rect(0, h - b, s + 2 * x, b), rect(W - s - 2 * x, h - b, s + 2 * x, b)]];
  },
  V(m) {
    const W = m.H * 0.66, h = m.H, s = m.S, x = P(m), b = m.B * 0.6;
    return [W, [
      [[x, h], [x + s, h], [W / 2 + s * 0.45, 0], [W / 2 - s * 0.6, 0]], [[W - x, h], [W - x - s * 0.95, h], [W / 2 - s * 0.45, 0], [W / 2 + s * 0.6, 0]],
      rect(0, h - b, s * 1.7, b), rect(W - s * 1.7, h - b, s * 1.7, b),
    ]];
  },
  W(m) {
    const W = m.H * 0.98, h = m.H, s = m.S, x = P(m), b = m.B * 0.6, q = W * 0.29;
    return [W, [
      [[x, h], [x + s, h], [q + s * 0.46, 0], [q - s * 0.56, 0]], [[W / 2 - s * 0.42, h * 0.86], [W / 2 + s * 0.42, h * 0.86], [q + s * 0.56, 0], [q - s * 0.4, 0]],
      [[W / 2 - s * 0.42, h * 0.86], [W / 2 + s * 0.42, h * 0.86], [W - q + s * 0.4, 0], [W - q - s * 0.56, 0]], [[W - x, h], [W - x - s, h], [W - q - s * 0.46, 0], [W - q + s * 0.56, 0]],
      rect(0, h - b, s * 1.6, b), rect(W - s * 1.6, h - b, s * 1.6, b),
    ]];
  },
  X(m) {
    const W = m.H * 0.66, h = m.H, s = m.S, x = P(m) * 0.8, b = m.B * 0.58;
    return [W, [
      [[x, h], [x + s * 1.12, h], [W - x, 0], [W - x - s * 1.12, 0]], [[W - x, h], [W - x - s * 1.05, h], [x, 0], [x + s * 1.05, 0]],
      rect(0, 0, s * 1.6, b), rect(W - s * 1.6, 0, s * 1.6, b), rect(0, h - b, s * 1.6, b), rect(W - s * 1.6, h - b, s * 1.6, b),
    ]];
  },
  Y(m) {
    const W = m.H * 0.66, h = m.H, s = m.S, x = P(m), b = m.B * 0.6, y = h * 0.4;
    return [W, [
      ...post(m, W / 2 - s / 2, { top: 0, y1: h * 0.48 }),
      [[x, h], [x + s, h], [W / 2 + s * 0.5, y], [W / 2 - s * 0.5, y]], [[W - x, h], [W - x - s, h], [W / 2 - s * 0.5, y], [W / 2 + s * 0.5, y]],
      rect(0, h - b, s * 1.6, b), rect(W - s * 1.6, h - b, s * 1.6, b),
    ]];
  },
  Z(m) {
    const W = m.H * 0.57, h = m.H, s = m.S;
    return [W, [
      rect(0, 0, W, m.B * 0.8), rect(0, h - m.B * 0.8, W, m.B * 0.8),
      [[0, m.B * 0.5], [s * 1.25, m.B * 0.5], [W, h - m.B * 0.5], [W - s * 1.25, h - m.B * 0.5]],
      rect(W - s * 0.7, 0, s * 0.7, h * 0.31), rect(0, h * 0.69, s * 0.7, h * 0.31),
    ]];
  },
};

const DIGITS = {
  0: (m) => LETTERS.O(m),
  1: (m) => { const W = m.H * 0.46; return [W, [...post(m, W / 2 - m.S / 2 + 6, { top: 0 }), rect(0, 0, W, m.B * 0.62), [[W / 2 - m.S / 2 + 10, m.H], [W / 2, m.H], [W / 2, m.H * 0.72], [6, m.H * 0.66], [6, m.H * 0.8]]]]; },
  2: (m) => {
    const W = m.H * 0.57, h = m.H, s = m.S, c = m.C;
    return [W, [[[0, h * 0.64], [s, h * 0.64], [s, h - m.B], [W - s, h - m.B], [W - s, h * 0.58], [0, h * 0.24], [0, 0], [W, 0], [W, h * 0.26], [W - s * 0.7, h * 0.26], [W - s * 0.7, m.B], [s * 0.95, m.B], [s * 0.95, h * 0.2], [W, h * 0.5], [W, h - c], [W - c, h], [c, h], [0, h - c]]]];
  },
  3: (m) => {
    const W = m.H * 0.57, h = m.H, s = m.S, c = m.C, mid = h * 0.52;
    return [W, [[[0, h * 0.68], [s, h * 0.68], [s, h - m.B], [W - s, h - m.B], [W - s, mid + m.T / 2], [W * 0.34, mid + m.T / 2], [W * 0.34, mid - m.T / 2], [W - s, mid - m.T / 2], [W - s, m.B], [s, m.B], [s, h * 0.3], [0, h * 0.3], [0, c], [c, 0], [W - c, 0], [W, c], [W, mid - c * 0.8], [W - c * 0.7, mid], [W, mid + c * 0.8], [W, h - c], [W - c, h], [c, h], [0, h - c]]]];
  },
  4: (m) => {
    const W = m.H * 0.62, h = m.H, s = m.S, x = W - s - P(m) * 1.4;
    return [W, [rect(x, 0, s, h), rect(x - P(m), 0, s + 2 * P(m), m.B * 0.6), rect(0, h * 0.24, W, m.T), [[0, h * 0.24], [s * 0.9, h * 0.24], [x + s, h], [x - s * 0.1, h]]]];
  },
  5: (m) => {
    const W = m.H * 0.57, h = m.H, s = m.S, c = m.C;
    return [W, [[[0, c], [c, 0], [W - c, 0], [W, c], [W, h * 0.62 - c], [W - c, h * 0.62], [s, h * 0.62], [s, h - m.B], [W - 14, h - m.B], [W - 14, h], [0, h], [0, h * 0.42], [s, h * 0.42], [s, h * 0.62 - m.T * 1.05], [W - s, h * 0.62 - m.T * 1.05], [W - s, m.B], [s, m.B], [s, h * 0.27], [0, h * 0.27]]]];
  },
  6: (m) => {
    const W = m.H * 0.6, h = m.H, s = m.S, c = m.C, y = h * 0.62;
    return [W, [[[c, 0], [W - c, 0], [W, c], [W, y - c], [W - c, y], [s, y], [s, h - m.B], [W - s, h - m.B], [W - s, h * 0.74], [W, h * 0.74], [W, h - c], [W - c, h], [c, h], [0, h - c], [0, c]], hole(oct(s, m.B, W - 2 * s, y - m.B - m.T, c * 0.45))]];
  },
  7: (m) => { const W = m.H * 0.56, h = m.H, s = m.S; return [W, [rect(0, h - m.B * 0.85, W, m.B * 0.85), rect(0, h * 0.66, s * 0.7, h * 0.34), [[W * 0.2, 0], [W * 0.2 + s * 1.05, 0], [W, h - m.B * 0.5], [W - s * 1.15, h - m.B * 0.5]]]]; },
  8: (m) => {
    const W = m.H * 0.6, h = m.H, s = m.S, mid = h * 0.52, t = m.T / 2;
    return [W, [[[m.C, 0], [W - m.C, 0], [W, m.C], [W, mid - m.C], [W - m.C * 0.7, mid], [W, mid + m.C], [W, h - m.C], [W - m.C, h], [m.C, h], [0, h - m.C], [0, mid + m.C], [m.C * 0.7, mid], [0, mid - m.C], [0, m.C]],
      hole(oct(s, m.B, W - 2 * s, mid - t - m.B, m.C * 0.4)), hole(oct(s, mid + t, W - 2 * s, h - mid - t - m.B, m.C * 0.4))]];
  },
  9: (m) => { const [W, c] = DIGITS[6](m); const f = (pts) => pts.map(([x, y]) => [W - x, m.H - y]); return [W, c.map((p) => (p.hole ? hole(f(p.pts)) : f(p)))]; },
};

const D = 128; // dot size
const PUNCT = {
  '.': [D, [oct(0, 0, D, D, 30)]],
  ',': [D, [[[0, 30], [30, 0], [44, 0], [16, -110], [70, -110], [D, 20], [D, D], [0, D]]]],
  ':': [D, [oct(0, 60, D, D, 30), oct(0, 400, D, D, 30)]],
  ';': [D, [oct(0, 400, D, D, 30), [[0, 90], [44, 60], [16, -50], [70, -50], [D, 80], [D, 188], [0, 188]]]],
  '!': [D + 10, [oct(5, 0, D, D, 30), [[0, CAP], [D + 10, CAP], [D - 18, 200], [28, 200]]]],
  '?': [380, [oct(130, 0, D, D, 30), [[0, 500], [110, 500], [110, CAP - 130], [270, CAP - 130], [270, 430], [140, 350], [140, 190], [248, 190], [248, 300], [380, 390], [380, CAP - 62], [318, CAP], [62, CAP], [0, CAP - 62]]]],
  "'": [96, [[[0, CAP], [96, CAP], [74, 480], [22, 480]]]],
  '"': [236, [[[0, CAP], [96, CAP], [74, 480], [22, 480]], [[140, CAP], [236, CAP], [214, 480], [162, 480]]]],
  '-': [240, [rect(0, 290, 240, 110)]],
  '–': [420, [rect(0, 295, 420, 100)]],
  '—': [620, [rect(0, 295, 620, 100)]],
  '/': [340, [[[0, -60], [104, -60], [340, CAP + 40], [236, CAP + 40]]]],
  '(': [210, [[[70, -90], [210, -90], [120, 60], [120, CAP - 40], [210, CAP + 60], [70, CAP + 60], [0, CAP - 90], [0, 60]]]],
  ')': [210, [[[140, -90], [0, -90], [90, 60], [90, CAP - 40], [0, CAP + 60], [140, CAP + 60], [210, CAP - 90], [210, 60]]]],
  '+': [420, [rect(0, 300, 420, 96), rect(162, 138, 96, 420)]],
  '×': [380, [[[0, 210], [70, 140], [380, 450], [310, 520]], [[310, 140], [380, 210], [70, 520], [0, 450]]]],
  '=': [400, [rect(0, 390, 400, 92), rect(0, 210, 400, 92)]],
  '%': [620, [oct(0, 390, 260, 350, 44), hole(oct(82, 480, 96, 170, 16)), oct(360, 0, 260, 350, 44), hole(oct(442, 90, 96, 170, 16)), [[120, 0], [210, 0], [500, CAP], [410, CAP]]]],
  '•': [180, [oct(0, 260, 180, 180, 50)]],
  '·': [120, [oct(0, 300, 120, 120, 30)]],
  '#': [500, [rect(0, 190, 500, 80), rect(0, 450, 500, 80), [[70, 0], [170, 0], [230, CAP], [130, CAP]], [[270, 0], [370, 0], [430, CAP], [330, CAP]]]],
  'º': [260, [oct(0, 380, 260, 360, 50), hole(oct(82, 480, 96, 170, 16)), rect(0, 270, 260, 62)]],
  'ª': [270, [oct(0, 380, 260, 300, 40), hole(oct(82, 460, 96, 140, 14)), rect(180, 380, 90, 360), rect(0, 270, 270, 62)]],
};
const dollar = () => { const m = size(CAP); const [W, c] = LETTERS.S(m); return [W, [...c, rect(W / 2 - 42, -80, 84, 190), rect(W / 2 - 42, CAP - 110, 84, 190)]]; };
const amp = () => [560, [
  [[62, 0], [330, 0], [560, 300], [560, 400], [440, 400], [440, 330], [270, 118], [180, 118], [118, 180], [118, 270], [330, 480], [330, 678], [268, CAP], [122, CAP], [60, 678], [60, 540], [420, 0], [560, 0], [170, 560], [170, 630], [222, 630], [222, 520], [0, 300], [0, 62]],
]];

const MARKS = {
  acute: (x, y) => [[[x - 30, y], [x + 30, y], [x + 118, y + 150], [x - 6, y + 150]]],
  grave: (x, y) => [[[x - 30, y], [x + 30, y], [x + 6, y + 150], [x - 118, y + 150]]],
  circ: (x, y) => [[[x - 140, y], [x - 56, y], [x + 20, y + 140], [x - 54, y + 140]], [[x + 140, y], [x + 56, y], [x - 20, y + 140], [x + 54, y + 140]]],
  tilde: (x, y) => [[[x - 150, y], [x - 80, y], [x - 60, y + 50], [x + 60, y], [x + 120, y + 6], [x + 150, y + 130], [x + 80, y + 130], [x + 62, y + 80], [x - 60, y + 130], [x - 120, y + 124]]],
  cedil: (x) => [[[x - 40, 20], [x + 40, 20], [x + 30, -40], [x + 90, -90], [x + 90, -160], [x + 30, -210], [x - 90, -210], [x - 90, -145], [x + 4, -145], [x + 4, -110], [x - 60, -60]]],
  uml: (x, y) => [oct(x - 130, y + 10, 100, 100, 24), oct(x + 30, y + 10, 100, 100, 24)],
};
const COMPOSED = {
  'Á': 'A acute', 'À': 'A grave', 'Â': 'A circ', 'Ã': 'A tilde', 'É': 'E acute', 'Ê': 'E circ', 'È': 'E grave', 'Í': 'I acute', 'Î': 'I circ', 'Ó': 'O acute',
  'Ô': 'O circ', 'Õ': 'O tilde', 'Ú': 'U acute', 'Û': 'U circ', 'Ü': 'U uml', 'Ç': 'C cedil', 'Ñ': 'N tilde',
};

// ------------------------------------------------------------------ assembly
const SIDE = 34;
/** `cut` glyphs overlap several filled shapes, so a counter must be wound as many times as it is covered. */
const area = (p) => p.reduce((s, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return s + x * b - a * y; }, 0);
const inside = ([px, py], poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
function finish([W, shapes], dx = SIDE) {
  const solids = shapes.filter((s) => !s.hole), holes = shapes.filter((s) => s.hole).map((h) => h.pts);
  const orient = (p, cw) => ((area(p) < 0) === cw ? p : p.slice().reverse());
  const contours = solids.map((p) => orient(p, true));
  for (const h of holes) {
    const centre = [h.reduce((s, p) => s + p[0], 0) / h.length, h.reduce((s, p) => s + p[1], 0) / h.length];
    const cover = solids.filter((p) => inside(centre, p)).length;
    for (let i = 0; i < cover; i++) contours.push(orient(h, false));
  }
  return { adv: Math.round(W + dx * 2), contours: contours.map((c) => c.map(([x, y]) => [Math.round(x + dx), Math.round(y)])) };
}

const glyphs = [{ code: null, ...finish([400, [rect(0, 0, 400, CAP), hole(rect(60, 60, 280, CAP - 120))]]) }, { code: 32, adv: 250, contours: [] }, { code: 0xa0, adv: 250, contours: [] }];
const add = (ch, def) => glyphs.push({ code: ch.codePointAt(0), ...finish(def) });
for (const [ch, fn] of Object.entries(LETTERS)) { add(ch, fn(size(CAP))); add(ch.toLowerCase(), fn(size(SMALL))); }
for (const [ch, fn] of Object.entries(DIGITS)) add(ch, fn(size(CAP)));
for (const [ch, def] of Object.entries(PUNCT)) add(ch, def);
add('$', dollar()); add('&', amp()); add('’', PUNCT["'"]); add('‘', PUNCT["'"]); add('“', PUNCT['"']); add('”', PUNCT['"']);
for (const [ch, spec] of Object.entries(COMPOSED)) {
  const [base, mark] = spec.split(' ');
  for (const H of [CAP, SMALL]) {
    const [W, c] = LETTERS[base](size(H));
    add(H === CAP ? ch : ch.toLowerCase(), [W, [...c, ...MARKS[mark](W / 2, H + 34)]]);
  }
}
glyphs.sort((a, b) => (a.code ?? -1) - (b.code ?? -1));

// ------------------------------------------------------------------ TrueType tables
class Buf {
  constructor() { this.a = []; }
  u8(v) { this.a.push(v & 255); return this; }
  u16(v) { return this.u8(v >> 8).u8(v); }
  u32(v) { return this.u16(v >>> 16).u16(v & 0xffff); }
  str(s) { for (const ch of s) this.u8(ch.charCodeAt(0)); return this; }
  pad() { while (this.a.length % 4) this.a.push(0); return this; }
}
const bounds = (g) => { const p = g.contours.flat(); return p.length ? [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] : [0, 0, 0, 0]; };
const glyf = new Buf(), loca = new Buf(), hmtx = new Buf();
let maxPts = 0, maxCont = 0;
for (const g of glyphs) {
  loca.u32(glyf.a.length);
  const [x0, y0, x1, y1] = bounds(g);
  hmtx.u16(g.adv).u16(x0);
  if (!g.contours.length) continue;
  const pts = g.contours.flat();
  maxPts = Math.max(maxPts, pts.length); maxCont = Math.max(maxCont, g.contours.length);
  glyf.u16(g.contours.length).u16(x0).u16(y0).u16(x1).u16(y1);
  let n = -1;
  for (const c of g.contours) glyf.u16((n += c.length));
  glyf.u16(0);
  pts.forEach((_, i) => glyf.u8(i === 0 ? 0x41 : 0x01)); // on-curve, long deltas; bit 6 on the first = overlaps
  let p = 0;
  for (const [x] of pts) { glyf.u16(x - p); p = x; }
  p = 0;
  for (const [, y] of pts) { glyf.u16(y - p); p = y; }
  glyf.pad();
}
loca.u32(glyf.a.length);
const all = glyphs.map(bounds);
const bb = [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1])), Math.max(...all.map((b) => b[2])), Math.max(...all.map((b) => b[3]))];
const advMax = Math.max(...glyphs.map((g) => g.adv));

const segs = [];
glyphs.forEach((g, i) => {
  if (g.code === null) return;
  const last = segs.at(-1);
  if (last && last.end + 1 === g.code) last.end = g.code; else segs.push({ start: g.code, end: g.code, gid: i });
});
segs.push({ start: 0xffff, end: 0xffff, gid: 0 });
const sc = segs.length, sr = 2 * 2 ** Math.floor(Math.log2(sc));
const cmap = new Buf().u16(0).u16(1).u16(3).u16(1).u32(12).u16(4).u16(16 + sc * 8).u16(0).u16(sc * 2).u16(sr).u16(Math.log2(sr / 2)).u16(sc * 2 - sr);
segs.forEach((s) => cmap.u16(s.end)); cmap.u16(0); segs.forEach((s) => cmap.u16(s.start));
segs.forEach((s) => cmap.u16(s.start === 0xffff ? 1 : s.gid - s.start)); segs.forEach(() => cmap.u16(0));

const names = { 1: 'Deadwood Display', 2: 'Regular', 3: 'DeadwoodDisplay-1', 4: 'Deadwood Display', 5: 'Version 1.0', 6: 'DeadwoodDisplay-Regular' };
const name = new Buf(), strings = new Buf(), ids = Object.entries(names);
name.u16(0).u16(ids.length).u16(6 + 12 * ids.length);
for (const [id, s] of ids) { name.u16(3).u16(1).u16(0x409).u16(+id).u16(s.length * 2).u16(strings.a.length); for (const ch of s) strings.u16(ch.charCodeAt(0)); }
name.a.push(...strings.a);

const head = new Buf().u32(0x10000).u32(0x10000).u32(0).u32(0x5f0f3cf5).u16(3).u16(UPM).u32(0).u32(0).u32(0).u32(0).u16(bb[0]).u16(bb[1]).u16(bb[2]).u16(bb[3]).u16(0).u16(8).u16(2).u16(1).u16(0);
const hhea = new Buf().u32(0x10000).u16(ASC).u16(DESC).u16(0).u16(advMax).u16(bb[0]).u16(0).u16(bb[2]).u16(1).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(glyphs.length);
const maxp = new Buf().u32(0x10000).u16(glyphs.length).u16(maxPts).u16(maxCont).u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
const os2 = new Buf().u16(4).u16(500).u16(400).u16(5).u16(0).u16(650).u16(600).u16(0).u16(75).u16(650).u16(600).u16(0).u16(350).u16(50).u16(290).u16(0);
for (let i = 0; i < 10; i++) os2.u8(0);
os2.u32(3).u32(0).u32(0).u32(0).str('DWOD').u16(0x40).u16(32).u16(0x2022).u16(ASC).u16(DESC).u16(0).u16(ASC).u16(-DESC).u32(1).u32(0).u16(SMALL).u16(CAP).u16(0).u16(32).u16(0);
const post2 = new Buf().u32(0x30000).u32(0).u16(-100).u16(50).u32(0).u32(0).u32(0).u32(0).u32(0);

const tables = { 'OS/2': os2, cmap, glyf, head, hhea, hmtx, loca, maxp, name, post: post2 };
const tags = Object.keys(tables).sort();
const sum = (a) => { let s = 0; for (let i = 0; i < a.length; i += 4) s = (s + (((a[i] << 24) >>> 0) + ((a[i + 1] ?? 0) << 16) + ((a[i + 2] ?? 0) << 8) + (a[i + 3] ?? 0))) >>> 0; return s; };
const er = Math.floor(Math.log2(tags.length)), out = new Buf().u32(0x10000).u16(tags.length).u16(16 * 2 ** er).u16(er).u16(tags.length * 16 - 16 * 2 ** er);
let off = 12 + 16 * tags.length, headAt = 0;
const body = [];
for (const tag of tags) {
  const a = tables[tag].a, len = a.length;
  if (tag === 'head') headAt = off;
  out.str(tag).u32(sum(a)).u32(off).u32(len);
  tables[tag].pad();
  for (const b of a) body.push(b);
  off += a.length;
}
for (const b of body) out.a.push(b);
const adj = (0xb1b0afba - sum(out.a)) >>> 0;
[24, 16, 8, 0].forEach((s, i) => { out.a[headAt + 8 + i] = (adj >>> s) & 255; });
writeFileSync(new URL('./deadwood-display.ttf', import.meta.url), Uint8Array.from(out.a));
console.log(`${glyphs.length} glyphs, ${out.a.length} bytes`);
