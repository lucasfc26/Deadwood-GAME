import type { Appearance, FaceStyle } from '@deadwood/shared';
import { HAIR_COLORS, SKIN_TONES } from '@deadwood/shared';
import { surf, type Builder, type Surf, type V3 } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { hexToNum, mix, pickBy, shade } from '../materials/palette';
import { B, type Rest } from '../rig/skeleton';

interface FaceSpec {
  jaw: number; chin: number; cheek: number;
  /** Nose radius x, y, z and vertical offset. */
  nose: V3; noseY: number; hook: number;
  eye: number; lid: number; lidTilt: number; lower: number;
  brow: number; browTilt: number; browThick: number; browY: number;
  /** Corners up (+) or down (-). */
  smile: number; mouthW: number;
}
const FACES: Record<FaceStyle, FaceSpec> = {
  friendly: { jaw: 0.04, chin: 0.02, cheek: 0.05, nose: [0.042, 0.04, 0.05], noseY: 0, hook: 0, eye: 1.04, lid: -66, lidTilt: 0, lower: 0.1, brow: 0.062, browTilt: 6, browThick: 0.013, browY: 0.012, smile: 0.03, mouthW: 0.075 },
  grumpy: { jaw: 0.17, chin: 0.05, cheek: 0.03, nose: [0.056, 0.046, 0.056], noseY: -0.004, hook: 0.2, eye: 0.96, lid: -34, lidTilt: -14, lower: 0.25, brow: 0.074, browTilt: -20, browThick: 0.021, browY: -0.014, smile: -0.026, mouthW: 0.07 },
  sly: { jaw: -0.1, chin: 0.16, cheek: -0.02, nose: [0.032, 0.036, 0.078], noseY: -0.006, hook: 0.5, eye: 0.98, lid: -36, lidTilt: 9, lower: 0.28, brow: 0.066, browTilt: -11, browThick: 0.012, browY: 0.004, smile: 0.024, mouthW: 0.066 },
  tired: { jaw: 0.02, chin: 0.0, cheek: 0.02, nose: [0.044, 0.044, 0.062], noseY: -0.012, hook: 0.35, eye: 1.0, lid: -24, lidTilt: 12, lower: 0.42, brow: 0.062, browTilt: 17, browThick: 0.014, browY: 0.004, smile: -0.012, mouthW: 0.056 },
  surprised: { jaw: -0.06, chin: 0.03, cheek: 0.0, nose: [0.035, 0.034, 0.042], noseY: 0.002, hook: -0.2, eye: 1.2, lid: -88, lidTilt: 0, lower: 0, brow: 0.056, browTilt: 9, browThick: 0.012, browY: 0.034, smile: 0.004, mouthW: 0.04 },
  elder: { jaw: 0.0, chin: 0.08, cheek: -0.05, nose: [0.05, 0.046, 0.072], noseY: -0.012, hook: 0.45, eye: 0.94, lid: -44, lidTilt: 9, lower: 0.4, brow: 0.068, browTilt: 10, browThick: 0.021, browY: 0.004, smile: 0.014, mouthW: 0.06 },
};
const EYES = [0x4a7a8a, 0x5a3a22, 0x6b7f3a, 0x3a2a20, 0x7a5a2a] as const;

export interface HeadShape {
  /** Skull surface at spherical angles; `k` inflates it. a = 0 is the front, b is latitude (-1..1, 1 = crown). */
  at(a: number, b: number, k: number): [number, number, number];
  spec: FaceSpec;
  skin: number;
  hair: number;
  cy: number;
  R: number;
}

export function headShape(app: Appearance, rest: Rest): HeadShape {
  const f = FACES[app.face], b = rest.build, R = b.head, cy = rest.headY;
  const at = (a: number, lat: number, k: number): [number, number, number] => {
    const t = lat * Math.PI * 0.5;
    let x = Math.sin(a) * Math.cos(t), y = Math.sin(t), z = Math.cos(a) * Math.cos(t);
    const low = Math.max(0, -y), front = Math.max(0, z);
    const jawMask = low * (1 - low * 0.35);
    x *= 1 + f.jaw * jawMask * 1.6 + f.cheek * Math.exp(-Math.pow((y + 0.25) / 0.28, 2)) - 0.1 * low * low;
    z *= 1 - 0.08 * front * (1 - low) + 0.06 * low;
    z += f.chin * low * low * front * 1.2;
    y = y * (y > 0 ? 1.02 : 1.06) - f.chin * 0.28 * low * low;
    if (z < 0) z *= 0.93;
    return [x * R * b.headW * k, cy + y * R * b.headH * k, z * R * 0.95 * k];
  };
  const skin = hexToNum(pickBy(SKIN_TONES, app.skin)), hair = hexToNum(pickBy(HAIR_COLORS, app.hairColor));
  return { at, spec: f, skin, hair, cy, R };
}

const skinSurf = (c: number): Surf => surf(c, TEX.skin, { spec: 0.22, gloss: 0.42 });

export function buildHead(b: Builder, app: Appearance, rest: Rest, h: HeadShape): void {
  const f = h.spec, skin = skinSurf(h.skin), R = h.R;
  const blush = mix(h.skin, 0xc8543c, 0.3), deep = mix(shade(h.skin, 0.72), 0x8a3a2c, 0.25);
  const stubble = app.beard === 'stubble' ? 0.42 : 0;
  b.boneId = B.head;
  b.sheet(30, 22, (u, v) => h.at(u * Math.PI * 2, v * 2 - 1, 1), skin, {
    closed: true, uv: [1.3, 0.7],
    color: (u, v) => {
      const a = (u > 0.5 ? u - 1 : u) * Math.PI * 2, y = v * 2 - 1;
      const cheek = Math.exp(-(Math.pow((Math.abs(a) - 0.72) / 0.3, 2) + Math.pow((y + 0.2) / 0.17, 2)));
      const jaw = stubble * Math.max(0, Math.min(1, (-y - 0.14) * 5)) * Math.max(0, Math.cos(a * 0.62));
      const socket = Math.exp(-(Math.pow((Math.abs(a) - 0.42) / 0.22, 2) + Math.pow((y - 0.06) / 0.16, 2)));
      return mix(mix(mix(h.skin, blush, cheek * 0.85), deep, socket * 0.35), h.hair, jaw);
    },
  });
  // neck
  b.skinFn = (_x, y) => [B.chest, B.neck, Math.max(0, Math.min(1, (y - rest.build.neckY + 0.06) / 0.08))];
  b.sheet(14, 4, (u, v) => { const a = u * 6.2832; const r = 0.076 - 0.008 * Math.sin(v * 3.14); return [Math.sin(a) * r, rest.build.neckY - 0.08 + v * 0.16, Math.cos(a) * r]; }, skin, { closed: true, tone: (_u, v) => 0.8 + 0.2 * (1 - v) });
  b.skinFn = null;
  // ears
  for (const s of [1, -1]) {
    const e = h.at(s * 1.62, -0.05, 0.98);
    b.boneId = B.head;
    b.ball(e[0] + s * 0.012, e[1], e[2], 0.022, 0.046, 0.034, skin, 10, (p) => { p[0] *= 1 - 0.4 * Math.max(0, p[2]); });
    b.ball(e[0] + s * 0.028, e[1] + 0.002, e[2] + 0.006, 0.008, 0.026, 0.017, skinSurf(deep), 8);
  }
  // nose: bridge plus a proud bulb, slightly redder at the tip
  const nz = h.at(0, -0.14 + f.noseY * 4, 1);
  const tip = mix(h.skin, 0xc04a38, 0.24);
  b.ball(0, nz[1] + 0.03, nz[2] + 0.004, f.nose[0] * 0.55, f.nose[1] * 1.1, f.nose[2] * 0.55, skin, 10);
  b.ball(0, nz[1] - f.hook * 0.014, nz[2] + f.nose[2] * 0.62, f.nose[0], f.nose[1], f.nose[2], skinSurf(tip), 14, (p) => { p[1] -= f.hook * 0.3 * Math.max(0, p[2]); });
  for (const s of [1, -1]) b.ball(s * f.nose[0] * 0.72, nz[1] - 0.012, nz[2] + f.nose[2] * 0.25, f.nose[0] * 0.5, f.nose[1] * 0.55, f.nose[2] * 0.5, skinSurf(mix(h.skin, tip, 0.5)), 8);

  // eyes
  const iris = pickBy(EYES, app.skin * 3 + app.hairColor);
  for (const [s, lid, eye, brow] of [[1, B.lidL, B.eyeL, B.browL], [-1, B.lidR, B.eyeR, B.browR]] as const) {
    const j = rest.joint[s > 0 ? 'lidL' : 'lidR'], r = 0.056 * f.eye;
    b.boneId = B.head;
    b.ball(j.x, j.y, j.z, r, r * 1.08, r, surf(0xf6efe2, TEX.flat, { spec: 0.6, gloss: 0.85 }), 16);
    b.boneId = eye;
    // The gaze rests slightly inwards and up: towards a camera that looks from above.
    const g = Math.hypot(0.1, 0.16, 1);
    const cap = (d: number, rad: number, su: Surf): void => b.ball(j.x - s * (0.1 / g) * r * d, j.y + (0.16 / g) * r * d, j.z + (1 / g) * r * d, rad, rad * 1.12, rad * 0.4, su, 22);
    cap(0.9, 0.034 * f.eye, surf(iris, TEX.flat, { spec: 0.5, gloss: 0.8 }));
    cap(1.0, 0.0225 * f.eye, surf(0x15100d, TEX.flat, { spec: 0.6, gloss: 0.9 }));
    b.ball(j.x - s * 0.006 - 0.011, j.y + 0.026, j.z + r * 1.13, 0.0085, 0.0085, 0.006, surf(0xffffff, TEX.flat, { glow: 0.7 }), 6);
    // upper lid: half shell pivoting on the eye centre
    b.boneId = lid;
    const lidC = mix(h.skin, deep, 0.32);
    b.push().move(j.x, j.y, j.z).rotZ(s * f.lidTilt).rotX(f.lid);
    b.sheet(16, 6, (u, v) => { const a = u * 6.2832, t = v * 1.5708, q = r * 1.13; return [Math.sin(a) * Math.cos(t) * q, Math.sin(t) * q * 1.08, Math.cos(a) * Math.cos(t) * q]; }, skinSurf(lidC), { closed: true });
    b.sheet(16, 1, (u, v) => { const a = u * 6.2832, q = r * (1.0 + v * 0.13); return [Math.sin(a) * q, 0, Math.cos(a) * q]; }, skinSurf(shade(deep, 0.55)), { closed: true });
    b.pop();
    if (f.lower > 0.05) {
      b.boneId = B.head;
      b.push().move(j.x, j.y, j.z).rotX(236 - f.lower * 72);
      b.sheet(14, 5, (u, v) => { const a = u * 6.2832, t = v * 1.5708, q = r * 1.09; return [Math.sin(a) * Math.cos(t) * q, Math.sin(t) * q * 1.08, Math.cos(a) * Math.cos(t) * q]; }, skinSurf(mix(h.skin, deep, app.face === 'tired' ? 0.75 : 0.35)), { closed: true });
      b.pop();
    }
    // brow: tapered brush stroke hugging the forehead
    b.boneId = brow;
    const bj = rest.joint[s > 0 ? 'browL' : 'browR'];
    const n = 5, pts: V3[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), x = (t - 0.42) * f.brow * 1.9;
      const p = h.at((s * (0.078 + x)) / (R * 0.98), 0, 1);
      pts.push([bj.x + s * x, bj.y + f.browY + Math.sin(t * 2.7) * 0.016 + Math.tan((f.browTilt * -Math.PI) / 180) * x, p[2] * 0.985 + 0.012 - t * 0.004]);
    }
    const bc = app.hair === 'bald' && app.beard === 'none' ? mix(h.hair, h.skin, 0.12) : shade(h.hair, 0.82);
    b.tube(pts, (t) => f.browThick * 1.15 * Math.pow(Math.max(0, Math.sin((0.06 + t * 0.94) * Math.PI)), 0.55) * (1.1 - t * 0.35), 8, surf(bc, TEX.hair, { spec: 0.15 }), { steps: 10, flat: 1.25 });
  }

  // mouth: a smile line, and a cavity that the mouth bone scales open
  const my = rest.joint.mouth.y;
  const onFace = (x: number, y: number, k: number): [number, number, number] => {
    const lat = Math.asin(Math.max(-1, Math.min(1, (y - h.cy) / (R * rest.build.headH * 1.06)))) / (Math.PI / 2);
    const p = h.at(Math.asin(Math.max(-1, Math.min(1, x / (R * rest.build.headW * Math.cos((lat * Math.PI) / 2))))), lat, k);
    return [x, y, p[2]];
  };
  b.boneId = B.jaw;
  const line: V3[] = [];
  for (let i = -3; i <= 3; i++) {
    const t = i / 3, asym = app.face === 'sly' ? t * 0.014 : 0;
    line.push(onFace(t * f.mouthW, my + f.smile * t * t - f.smile * 0.45 + asym, 1.012));
  }
  b.tube(line, (t) => 0.0085 * Math.pow(Math.sin(0.12 + t * 2.9), 0.6), 6, skinSurf(mix(shade(h.skin, 0.38), 0x5a1a18, 0.5)), { steps: 14 });
  const lip = onFace(0, my - 0.026, 1);
  b.ball(0, lip[1], lip[2] - 0.004, f.mouthW * 0.5, 0.012, 0.014, skinSurf(mix(h.skin, 0xb04a3e, 0.32)), 10);
  b.boneId = B.mouth;
  const mz = rest.joint.mouth.z;
  const mp = onFace(0, my, 1);
  b.ball(0, my, mp[2] - 0.008, f.mouthW * 0.82, 0.046, 0.024, surf(0x4a1614, TEX.flat, { spec: 0.1 }), 14);
  b.ball(0, my + 0.024, mp[2] + 0.004, f.mouthW * 0.6, 0.014, 0.016, surf(0xf4ecd8, TEX.flat, { spec: 0.5, gloss: 0.7 }), 10);
  b.ball(0, my - 0.024, mp[2] + 0.003, f.mouthW * 0.44, 0.014, 0.014, surf(0xb8544c, TEX.flat, { spec: 0.4, gloss: 0.6 }), 10);
  void mz;
  if (app.face === 'elder' || app.face === 'tired') { // creases from nose to mouth
    b.boneId = B.head;
    for (const s of [1, -1]) {
      const p: V3[] = [onFace(s * 0.052, my + 0.07, 1.006), onFace(s * 0.082, my + 0.035, 1.006), onFace(s * 0.09, my - 0.01, 1.004)];
      b.tube(p, (t) => 0.0045 * Math.sin(0.2 + t * 2.7), 5, skinSurf(mix(h.skin, deep, 0.75)), { steps: 6 });
    }
  }
  buildBeard(b, app, rest, h, onFace, my);
}

function buildBeard(b: Builder, app: Appearance, rest: Rest, h: HeadShape, onFace: (x: number, y: number, k: number) => [number, number, number], my: number): void {
  const style = app.beard;
  if (style === 'none' || style === 'stubble') return;
  const hair = (k = 1): Surf => surf(shade(h.hair, k), TEX.hair, { spec: 0.22, gloss: 0.45, s: 1.4 });
  const mY = my + 0.034;
  const f = h.spec;
  const whisk = (len: number, thick: number, droop: number, curl: number): void => {
    b.boneId = B.jaw;
    for (const s of [1, -1]) {
      const z0 = onFace(0, mY, 1)[2] + 0.012;
      const pts: V3[] = [[s * 0.002, mY + 0.006, z0 + 0.012], [s * len * 0.34, mY + 0.004 - droop * 0.2, z0 + 0.012], [s * len * 0.72, mY - droop * 0.75, z0 - 0.016]];
      if (curl > 0) pts.push([s * len * 1.0, mY - droop * 0.7 + curl * 0.35, z0 - 0.04], [s * len * 1.1, mY + curl * 0.95, z0 - 0.045], [s * len * 0.96, mY + curl * 1.25, z0 - 0.036]);
      else pts.push([s * len, mY - droop * 1.6, z0 - 0.04]);
      b.tube(pts, (t) => thick * (curl > 0 ? Math.pow(1 - t, 0.75) * 0.95 + 0.14 * Math.min(1, (1 - t) * 12) : Math.pow(Math.max(0, Math.sin((0.1 + t * 0.9) * Math.PI)), 0.6)) * (0.8 + 0.3 * Math.min(1, t * 6)), 9, hair(), { steps: 16, flat: 1.15 });
    }
  };
  if (style === 'moustache') whisk(0.108, 0.029, 0.018, 0);
  if (style === 'handlebar') whisk(0.15, 0.026, 0.014, 0.05);
  if (style === 'goatee' || style === 'full' || style === 'long') {
    if (style === 'goatee') whisk(0.07, 0.015, 0.016, 0);
    else whisk(0.1, 0.024, 0.02, 0);
    const chinY = h.cy - h.R * rest.build.headH * (0.93 + f.chin * 0.2);
    if (style === 'goatee') {
      b.boneId = B.jaw;
      const z = onFace(0, chinY + 0.05, 1)[2];
      b.ball(0, chinY + 0.018, z - 0.004, 0.05, 0.062, 0.04, hair(), 12, (p) => { if (p[1] < 0) { p[0] *= 1 + p[1] * 0.72; p[2] += -p[1] * 0.35; } p[0] += 0.05 * Math.sin(p[1] * 9); });
    } else {
      // A shell that follows the jaw from ear to ear, thicker and lumpier towards the chin.
      const long = style === 'long';
      b.skinFn = long ? (_x, y) => [B.jaw, B.beard, Math.max(0, Math.min(1, (h.cy - h.R * 0.75 - y) / 0.1))] : null;
      b.boneId = B.jaw;
      b.sheet(26, 12, (u, v) => {
        const a = (u - 0.5) * 3.5, side = Math.abs(u - 0.5) * 2;
        const top = side > 0.62 ? 0.02 + (side - 0.62) * 0.55 : -0.37 + Math.pow(side / 0.62, 3) * 0.39;
        const lat = top + (-0.99 - top) * Math.min(1, v * 1.18);
        const rim = Math.sin(Math.min(1, v * 2.6) * 1.57);
        const clump = 1 + 0.028 * Math.sin(a * 11 + v * 3) * rim;
        const p = h.at(a, lat, (0.985 + (0.1 + 0.1 * Math.min(1, v * 1.6)) * rim * (1 - side * 0.5)) * clump);
        if (long) {
          const d = Math.max(0, v - 0.35) / 0.65, w = 1 - side;
          p[1] -= Math.pow(d, 1.5) * 0.25 * Math.pow(w, 0.6); p[0] *= 1 - d * 0.42; p[2] = p[2] * (1 - d * 0.25) + d * 0.15 * w;
        } else p[1] -= Math.max(0, v - 0.5) * 0.05 * (1 - side);
        return p;
      }, hair(0.96), { uv: [1.2, 0.5] });
      b.skinFn = null;
    }
  }
}

export function buildHair(b: Builder, app: Appearance, rest: Rest, h: HeadShape, hatted: boolean): void {
  const style = app.hair;
  if (style === 'bald') return;
  const su = (k = 1): Surf => surf(shade(h.hair, k), TEX.hair, { spec: 0.32, gloss: 0.55, s: 1.3 });
  b.boneId = B.head;
  const R = h.R;
  // Cap: hairline is higher at the front and drops behind the ears.
  const cap = (front: number, sideLat: number, back: number, thick: number, lump: number, part = 0): void => {
    b.sheet(30, 12, (u, v) => {
      const a = (u - 0.5) * 6.2832 + Math.PI, ang = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      const edge = ang < 1.15 ? front + (sideLat - front) * Math.pow(ang / 1.15, 4) : ang < 1.7 ? sideLat : sideLat + (back - sideLat) * Math.min(1, (ang - 1.7) / 0.5);
      const lat = edge + (1 - edge) * v;
      const rim = Math.sin(Math.min(1, v * 3.2) * 1.57);
      const t = hatted ? thick * (0.35 + 0.65 * Math.max(0, 1 - Math.max(0, lat - 0.15) * 2.2)) : thick;
      const k = 0.99 + (t + lump * Math.sin(a * 9) * 0.35) * rim;
      const p = h.at(a, lat, k);
      if (!hatted && part) { p[1] += 0.018 * rim * Math.cos((p[0] - part) * 14); }
      return p;
    }, su(), { closed: true, uv: [1.4, 0.6], flip: false });
  };
  const lock = (pts: V3[], r: number, bone: number, seg = 8, k = 1): void => { b.boneId = bone; b.tube(pts, (t) => r * Math.pow(Math.max(0, Math.sin((0.04 + t * 0.96) * Math.PI)), 0.5), seg, su(k), { steps: 12 }); b.boneId = B.head; };
  const back = (y: number, z: number): V3 => [0, h.cy + y * R, -z * R];
  switch (style) {
    case 'short':
      cap(0.42, -0.02, -0.42, 0.08, 0.02);
      if (!hatted) for (let i = 0; i < 6; i++) { // swept quiff
        const x = -0.12 + i * 0.044, k = 1 - Math.abs(i - 2.5) * 0.06;
        lock([[x - 0.05, h.cy + R * 0.82 * k, R * 0.1], [x - 0.02, h.cy + R * (1.12 + (i % 2) * 0.05) * k, R * 0.42], [x + 0.045, h.cy + R * (0.98 - i * 0.02) * k, R * (0.82 - i * 0.02)], [x + 0.09, h.cy + R * 0.78 * k, R * 0.86]], 0.05, B.head, 9, 0.92 + (i % 2) * 0.12);
      }
      break;
    case 'slick':
      cap(0.48, 0.0, -0.5, 0.075, 0.012, 0.05);
      if (!hatted) lock([[0.1, h.cy + R * 0.8, R * 0.62], [0.0, h.cy + R * 1.1, R * 0.4], [-0.09, h.cy + R * 1.0, -R * 0.1], [-0.08, h.cy + R * 0.7, -R * 0.7]], 0.06, B.head);
      break;
    case 'long':
      cap(0.42, 0.0, -0.4, 0.1, 0.02, 0.0001);
      for (const s of [1, -1]) {
        lock([[s * R * 0.84, h.cy + R * 0.3, R * 0.42], [s * R * 1.04, h.cy - R * 0.25, R * 0.3], [s * R * 1.0, h.cy - R * 0.9, R * 0.24], [s * R * 0.8, h.cy - R * 1.35, R * 0.22]], 0.05, B.head);
        lock([[s * R * 0.94, h.cy + R * 0.2, -R * 0.1], [s * R * 1.08, h.cy - R * 0.4, -R * 0.25], [s * R * 0.98, h.cy - R * 1.4, -R * 0.3]], 0.062, B.hair, 8, 0.93);
      }
      for (let i = -2; i <= 2; i++) lock([[i * 0.05, h.cy + R * 0.2, -R * 0.82], [i * 0.062, h.cy - R * 0.5, -R * 1.02], [i * 0.066, h.cy - R * (1.55 - Math.abs(i) * 0.08), -R * 0.92]], 0.062, B.hair, 8, 0.96 - Math.abs(i % 2) * 0.08);
      break;
    case 'bun':
      cap(0.46, 0.0, -0.3, 0.07, 0.012);
      b.boneId = B.head;
      b.ball(0, h.cy + (hatted ? 0.02 : 0.62) * R, -R * (hatted ? 1.12 : 0.78), 0.085, 0.08, 0.08, su(), 14, (p) => { const t = 1 + 0.05 * Math.sin(Math.atan2(p[0], p[1]) * 5); p[0] *= t; p[1] *= t; });
      for (const s of [1, -1]) lock([[s * R * 0.7, h.cy + R * 0.52, R * 0.6], [s * R * 0.98, h.cy + R * 0.05, R * 0.42], [s * R * 0.96, h.cy - R * 0.42, R * 0.4]], 0.018, B.head);
      break;
    case 'braids':
      cap(0.46, -0.02, -0.4, 0.075, 0.012, 0.0001);
      for (const s of [1, -1]) {
        for (let i = 0; i < 6; i++) { b.boneId = i > 1 ? B.hair : B.head; b.ball(s * R * (0.95 - i * 0.02), h.cy - R * (0.28 + i * 0.27), R * (0.12 + i * 0.05), 0.04 - i * 0.0028, 0.042, 0.036, su(i % 2 ? 0.88 : 1.04), 9); }
        b.boneId = B.hair;
        b.ball(s * R * 0.84, h.cy - R * 1.86, R * 0.42, 0.024, 0.02, 0.024, surf(0xa8322b, TEX.cloth), 8);
        b.ball(s * R * 0.83, h.cy - R * 2.05, R * 0.43, 0.024, 0.036, 0.022, su(), 8);
      }
      break;
    case 'curly': {
      cap(0.44, 0.0, -0.45, 0.1, 0.0);
      const n = 84;
      for (let i = 0; i < n; i++) {
        const y = 1 - (i / n) * 1.5, a = i * 2.39996, ang = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
        const edge = ang < 1.1 ? 0.42 : -0.5;
        const lat = (Math.asin(Math.max(-1, Math.min(1, y))) / 1.5708);
        if (lat < edge || (hatted && lat > 0.3)) continue;
        const p = h.at(a, lat, 1.1);
        { const q = 0.036 + 0.016 * b.rnd.next(); b.ball(p[0], p[1], p[2], q, q, q, su(0.86 + 0.28 * b.rnd.next()), 9); }
      }
      break;
    }
    case 'ponytail':
      cap(0.46, 0.0, -0.35, 0.072, 0.014);
      b.boneId = B.head;
      b.ball(0, h.cy + R * 0.12, -R * 1.02, 0.036, 0.032, 0.03, surf(0x8d3832, TEX.cloth), 10);
      lock([back(0.12, 1.02), back(0.02, 1.3), back(-0.6, 1.42), back(-1.25, 1.18)], 0.066, B.hair, 10);
      break;
  }
}
