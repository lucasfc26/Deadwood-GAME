import { Rng } from '@deadwood/shared';
import type { BakedAtlas, BakedFrame } from '../../contracts';

export type FxFrame =
  | 'dot' | 'core' | 'puff0' | 'puff1' | 'puff2' | 'streak' | 'splash' | 'leaf' | 'grain' | 'shadow' | 'ring' | 'ringSoft' | 'dash' | 'marker' | 'step'
  | 'bird0' | 'bird1' | 'bird2' | 'weed' | 'spark' | 'flash' | 'note' | 'coin' | 'shard'
  | 'sole0' | 'sole1' | 'sole2' | 'sole3' | 'sole4' | 'sole5'
  | 'wall' | 'sack' | 'letter' | 'crate' | 'bottle' | 'bundle' | 'flowers' | 'revolver' | 'bucket' | 'trapOpen' | 'trapShut' | 'flake' | 'flame0' | 'flame1' | 'flame2';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
const SCALE = 2;

const radial = (stops: readonly [number, number][]): Draw => (g, w, h) => {
  g.save();
  g.scale(1, h / w);
  const f = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  for (const [at, a] of stops) f.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = f;
  g.fillRect(0, 0, w, w);
  g.restore();
};

/** A tongue of fire, painted like the rest of the town: three flat colours, one inside the other, over a soft glow. */
const flame = (i: 0 | 1 | 2): Draw => (g, w, h) => {
  const tips = [[-0.24, 0.42, 0.04, 0, 0.3, 0.5], [-0.3, 0.6, -0.06, 0.06, 0.24, 0.3], [-0.2, 0.28, 0.1, 0.02, 0.32, 0.62]][i]!;
  const halo = g.createRadialGradient(w / 2, h * 0.62, 0, w / 2, h * 0.62, w * 0.5);
  halo.addColorStop(0, 'rgba(255,140,40,.5)');
  halo.addColorStop(1, 'rgba(255,90,20,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, w, h);
  for (const [k, colour] of [[1, '#e2481c'], [0.74, '#ff8a24'], [0.46, '#ffd45a'], [0.22, '#fff6d0']] as const) {
    const at = (x: number, y: number): [number, number] => [w / 2 + x * w * k, h * 0.95 - (1 - y) * h * 0.9 * k];
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(...at(-0.3, 0.86));
    g.bezierCurveTo(...at(-0.46, 0.66), ...at(-0.34, 0.5), ...at(tips[0]!, tips[1]!));
    g.bezierCurveTo(...at(-0.16, 0.52), ...at(-0.12, 0.5), ...at(-0.1, 0.44));
    g.bezierCurveTo(...at(-0.14, 0.26), ...at(tips[2]! - 0.04, 0.14), ...at(tips[2]!, tips[3]!));
    g.bezierCurveTo(...at(tips[2]! + 0.06, 0.2), ...at(0.18, 0.3), ...at(0.14, 0.54));
    g.bezierCurveTo(...at(0.2, 0.52), ...at(0.24, 0.5), ...at(tips[4]!, tips[5]!));
    g.bezierCurveTo(...at(0.42, 0.6), ...at(0.44, 0.76), ...at(0.28, 0.88));
    g.bezierCurveTo(...at(0.14, 1.02), ...at(-0.16, 1.02), ...at(-0.3, 0.86));
    g.fill();
  }
};

const puff = (rng: Rng): Draw => (g, w, h) => {
  for (let i = 0; i < 11; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(0, 0.26) * w;
    const r = rng.range(0.14, 0.25) * w;
    const x = w / 2 + Math.cos(a) * d;
    const y = h / 2 + Math.sin(a) * d;
    const f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, 'rgba(255,255,255,.42)');
    f.addColorStop(0.55, 'rgba(255,255,255,.2)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f;
    g.fillRect(0, 0, w, h);
  }
};

/** Ellipses are drawn 2:1 because they lie on the ground. */
const ring = (width: number, blur: number, dash: number[] = []): Draw => (g, w, h) => {
  g.strokeStyle = '#fff';
  g.shadowColor = '#fff';
  g.shadowBlur = blur;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.beginPath();
  g.ellipse(w / 2, h / 2, w / 2 - width - blur, h / 2 - width - blur / 2, 0, 0, Math.PI * 2);
  g.stroke();
};

const bird = (lift: number): Draw => (g, w, h) => {
  g.strokeStyle = '#fff';
  g.lineWidth = 3.2;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(3, h / 2 - lift);
  g.quadraticCurveTo(w * 0.3, h / 2 - lift * 1.1 - 3, w / 2, h / 2 + 2);
  g.quadraticCurveTo(w * 0.7, h / 2 - lift * 1.1 - 3, w - 3, h / 2 - lift);
  g.stroke();
  g.fillStyle = '#fff';
  g.beginPath();
  g.ellipse(w / 2, h / 2 + 3, 3, 5.5, 0, 0, 7);
  g.fill();
};

const weed = (rng: Rng): Draw => (g, w, h) => {
  g.lineWidth = 1.5;
  for (let i = 0; i < 42; i++) {
    const light = rng.next();
    g.strokeStyle = `rgb(${110 + light * 90},${78 + light * 70},${40 + light * 42})`;
    g.beginPath();
    const r = w * rng.range(0.2, 0.44);
    const a = rng.range(0, 7);
    g.ellipse(w / 2 + rng.range(-3, 3), h / 2 + rng.range(-3, 3), r, r * rng.range(0.35, 1), a, rng.range(0, 3), rng.range(3.4, 6));
    g.stroke();
  }
};

/** Boot print: sole and heel, with one of six tread patterns. Points up the screen; the renderer rotates it. */
const sole = (pattern: number): Draw => (g, w, h) => {
  g.fillStyle = '#fff';
  g.beginPath();
  g.ellipse(w / 2, h * 0.34, w * 0.3, h * 0.27, 0, 0, 7);
  g.fill();
  g.beginPath();
  g.ellipse(w / 2, h * 0.82, w * 0.22, h * 0.13, 0, 0, 7);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(0,0,0,.85)';
  g.beginPath();
  if (pattern === 1) for (let y = 0.16; y < 0.6; y += 0.11) { g.moveTo(0, h * y); g.lineTo(w, h * y); }
  if (pattern === 2) for (let y = 0.12; y < 0.7; y += 0.14) { g.moveTo(0, h * y); g.lineTo(w / 2, h * (y + 0.09)); g.lineTo(w, h * y); }
  if (pattern === 3) { g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h * 0.34); g.lineTo(w, h * 0.34); }
  if (pattern === 4) for (const [x, y] of [[0.38, 0.24], [0.62, 0.24], [0.5, 0.36], [0.38, 0.47], [0.62, 0.47]] as const) {
    g.moveTo(w * x + 2, h * y);
    g.arc(w * x, h * y, 2, 0, 7);
  }
  if (pattern === 5) for (let x = 0.1; x < 1; x += 0.2) { g.moveTo(w * x, 0); g.lineTo(w * x - 6, h); }
  g.stroke();
};

const item = (paint: (g: CanvasRenderingContext2D) => void): Draw => (g) => {
  g.lineJoin = 'round';
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(41,35,31,.9)';
  paint(g);
};
const shape = (g: CanvasRenderingContext2D, fill: string, path: string): void => {
  const p = new Path2D(path);
  g.fillStyle = fill;
  g.fill(p);
  g.stroke(p);
};

/** Small procedural sheet with everything the effects need. Mostly white: colour comes from the tint. */
export function bakeFxAtlas(): BakedAtlas {
  const rng = new Rng('deadwood-fx');
  const items: [FxFrame, number, number, Draw, ax?: number, ay?: number][] = [
    ['dot', 128, 128, radial([[0, 1], [0.25, 0.62], [0.55, 0.2], [1, 0]])],
    ['core', 32, 32, radial([[0, 1], [0.35, 1], [0.6, 0.35], [1, 0]])],
    ['shadow', 128, 64, radial([[0, 0.95], [0.45, 0.72], [0.8, 0.2], [1, 0]])],
    ['puff0', 128, 128, puff(rng)], ['puff1', 128, 128, puff(rng)], ['puff2', 128, 128, puff(rng)],
    ['streak', 6, 96, (g, w, h) => {
      const f = g.createLinearGradient(0, 0, 0, h);
      f.addColorStop(0, 'rgba(255,255,255,0)');
      f.addColorStop(0.8, 'rgba(255,255,255,.8)');
      f.addColorStop(1, 'rgba(255,255,255,.2)');
      g.fillStyle = f;
      g.fillRect(w / 2 - 1.2, 0, 2.4, h);
    }],
    ['splash', 48, 24, ring(1.6, 1)],
    ['leaf', 16, 12, (g, w, h) => { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(w / 2, h / 2, 6.5, 3, 0.5, 0, 7); g.fill(); }],
    ['grain', 64, 8, (g, w, h) => {
      const f = g.createLinearGradient(0, 0, w, 0);
      f.addColorStop(0, 'rgba(255,255,255,0)');
      f.addColorStop(0.6, 'rgba(255,255,255,.9)');
      f.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = f;
      g.fillRect(0, h / 2 - 1, w, 2);
    }],
    ['wall', 32, 128, (g, w, h) => {
      const f = g.createLinearGradient(0, 0, 0, h);
      f.addColorStop(0, 'rgba(255,255,255,1)');
      f.addColorStop(1, 'rgba(255,255,255,.55)');
      g.fillStyle = f;
      g.fillRect(0, 0, w, h);
    }, 2, 2],
    ['ring', 256, 128, ring(5, 3)],
    ['ringSoft', 256, 128, ring(10, 16)],
    ['dash', 512, 256, ring(4, 2, [18, 12])],
    ['step', 30, 18, (g, w, h) => {
      for (const [r, c] of [[1, '#1d1511'], [0.74, '#fff']] as const) { g.fillStyle = c; g.beginPath(); g.ellipse(w / 2, h / 2, (w / 2 - 1) * r, (h / 2 - 1) * r, 0, 0, 7); g.fill(); }
    }],
    ['marker', 96, 48, (g, w, h) => { ring(4, 2)(g, w, h); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(w / 2, h / 2, 9, 4.5, 0, 0, 7); g.fill(); }],
    ['bird0', 48, 40, bird(12)], ['bird1', 48, 40, bird(3)], ['bird2', 48, 40, bird(-7)],
    ['weed', 88, 88, weed(rng)],
    ['spark', 24, 24, radial([[0, 1], [0.3, 0.9], [0.5, 0.25], [1, 0]])],
    ['flash', 128, 128, (g, w, h) => {
      g.translate(w / 2, h / 2);
      radialAt(g, w / 2);
      g.fillStyle = 'rgba(255,255,255,.9)';
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const r = i % 2 ? w * 0.12 : w * rng.range(0.3, 0.48);
        g.lineTo(Math.cos((i / 16) * 6.283) * r, Math.sin((i / 16) * 6.283) * r);
      }
      g.fill();
    }],
    ['note', 32, 40, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(11, 32, 7, 5, -0.4, 0, 7); g.fill(); g.fillRect(15.5, 6, 3, 26); g.fillRect(15.5, 6, 11, 5); }],
    ['coin', 20, 20, (g) => { g.fillStyle = '#e2b23c'; g.beginPath(); g.arc(10, 10, 8, 0, 7); g.fill(); g.strokeStyle = '#8a5f1c'; g.lineWidth = 2; g.stroke(); }],
    ['shard', 20, 20, (g) => { g.fillStyle = 'rgba(214,236,240,.9)'; g.beginPath(); g.moveTo(4, 3); g.lineTo(17, 9); g.lineTo(8, 18); g.fill(); }],
    ...([0, 1, 2, 3, 4, 5] as const).map((i): [FxFrame, number, number, Draw] => [`sole${i}`, 26, 48, sole(i)]),
    ['sack', 56, 60, item((g) => {
      shape(g, '#b08a55', 'M14 24 C2 40 8 56 28 56 C48 56 54 40 42 24 Z');
      shape(g, '#c9a56b', 'M18 12 L38 12 L42 24 L14 24 Z');
      shape(g, '#6e4f2c', 'M14 22 L42 22 L42 27 L14 27 Z');
    })],
    ['letter', 48, 36, item((g) => { shape(g, '#efe2c4', 'M4 5 H44 V32 H4 Z'); shape(g, '#e2d0a8', 'M4 5 L24 21 L44 5 Z'); g.fillStyle = '#8d3832'; g.beginPath(); g.arc(24, 20, 5, 0, 7); g.fill(); })],
    ['crate', 56, 52, item((g) => { shape(g, '#9a6a3e', 'M5 8 H51 V48 H5 Z'); shape(g, '#b88350', 'M5 8 H51 V15 H5 Z M5 41 H51 V48 H5 Z'); shape(g, '#7b5230', 'M9 15 L15 15 L47 41 L41 41 Z'); })],
    ['bottle', 24, 48, item((g) => { shape(g, '#4f7a4a', 'M9 4 H15 V16 C21 20 21 24 21 28 V45 H3 V28 C3 24 3 20 9 16 Z'); shape(g, '#e8d8b8', 'M4 28 H20 V38 H4 Z'); })],
    ['flowers', 52, 60, item((g) => {
      shape(g, '#5f7d4e', 'M24 58 L14 26 L26 34 L38 24 L30 58 Z');
      for (const [x, y, c] of [[12, 18, '#d8574a'], [27, 11, '#e8c45a'], [41, 18, '#c96a9a'], [20, 29, '#e9e0cf'], [34, 29, '#d8574a']] as const) {
        g.fillStyle = c;
        g.beginPath();
        g.arc(x, y, 7, 0, 7);
        g.fill();
        g.stroke();
      }
    })],
    ['revolver', 64, 40, item((g) => { shape(g, '#7a4a2a', 'M8 16 L20 15 L18 24 L12 37 L3 34 L8 24 Z'); shape(g, '#59606b', 'M10 9 H60 V15 H36 V21 H18 V16 H10 Z'); shape(g, '#8a929e', 'M20 8 H35 V19 H20 Z'); })],
    ['bucket', 48, 54, item((g) => {
      shape(g, '#8a5f38', 'M7 18 H41 L36 50 H12 Z');
      shape(g, '#5aa0c8', 'M7 18 C14 12 34 12 41 18 C34 24 14 24 7 18 Z');
      shape(g, '#59606b', 'M9 28 L39 28 L38 33 L10 33 Z');
      g.beginPath();
      g.moveTo(7, 18);
      g.quadraticCurveTo(24, -10, 41, 18);
      g.stroke();
    })],
    // Lying on the ground, seen from the camera.
    ['trapOpen', 84, 48, item((g) => {
      shape(g, '#59606b', 'M6 24 C10 4 74 4 78 24 C74 44 10 44 6 24 Z M14 24 C18 36 66 36 70 24 C66 12 18 12 14 24 Z');
      for (let i = 0; i < 7; i++) {
        const x = 16 + i * 8;
        shape(g, '#aab2bd', `M${x} 13 l4 9 l4 -9 Z M${x} 35 l4 -9 l4 9 Z`);
      }
      shape(g, '#7a828e', 'M34 24 C36 19 48 19 50 24 C48 29 36 29 34 24 Z');
    })],
    ['trapShut', 84, 48, item((g) => {
      shape(g, '#59606b', 'M8 38 C14 8 70 8 76 38 L68 40 C62 20 22 20 16 40 Z');
      for (let i = 0; i < 6; i++) shape(g, '#aab2bd', `M${17 + i * 9} 22 l4 11 l4 -11 Z`);
      shape(g, '#7a828e', 'M6 36 H78 V42 H6 Z');
    })],
    ...([0, 1, 2] as const).map((i): [FxFrame, number, number, Draw, number, number] => [`flame${i}`, 104, 150, flame(i), 52, 142]),
    ['flake', 20, 20, radial([[0, 1], [0.45, 0.95], [0.75, 0.35], [1, 0]])],
    ['bundle', 104, 52, item((g) => { shape(g, '#7c6a58', 'M6 32 C10 12 30 10 52 12 C78 10 98 18 99 32 C99 44 82 47 52 46 C24 48 8 46 6 32 Z'); shape(g, '#a88f6c', 'M30 11 L37 11 L36 47 L29 47 Z M68 11 L75 12 L75 46 L68 47 Z'); })],
  ];

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  const frames: Record<string, BakedFrame> = {};
  let x = 2;
  let y = 2;
  let row = 0;
  for (const [name, w, h, draw, ax, ay] of items.sort((a, b) => b[2] - a[2])) {
    if (x + w + 2 > canvas.width) {
      x = 2;
      y += row + 4;
      row = 0;
    }
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    draw(g, w, h);
    g.restore();
    frames[name] = { page: 0, x, y, w, h, ax: ax ?? w / 2, ay: ay ?? h / 2 };
    x += w + 4;
    row = Math.max(row, h);
  }
  return { pages: [canvas], frames, scale: SCALE };
}

function radialAt(g: CanvasRenderingContext2D, r: number): void {
  const f = g.createRadialGradient(0, 0, 0, 0, 0, r);
  f.addColorStop(0, 'rgba(255,255,255,.8)');
  f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f;
  g.fillRect(-r, -r, r * 2, r * 2);
}

/** Tileable value noise for clouds and blowing dust. */
export function createNoiseTexture(gl: WebGLRenderingContext): WebGLTexture | null {
  const SIZE = 256;
  const rng = new Rng('deadwood-noise');
  const out = new Float32Array(SIZE * SIZE);
  let amplitude = 0.5;
  for (let cells = 4; cells <= 64; cells *= 2) {
    const grid = Float32Array.from({ length: cells * cells }, () => rng.next());
    const at = (i: number, j: number) => grid[(j % cells) * cells + (i % cells)]!;
    const step = SIZE / cells;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const gx = Math.floor(x / step);
        const gy = Math.floor(y / step);
        let fx = x / step - gx;
        let fy = y / step - gy;
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        const top = at(gx, gy) * (1 - fx) + at(gx + 1, gy) * fx;
        const bottom = at(gx, gy + 1) * (1 - fx) + at(gx + 1, gy + 1) * fx;
        out[y * SIZE + x] = out[y * SIZE + x]! + (top * (1 - fy) + bottom * fy) * amplitude;
      }
    }
    amplitude *= 0.5;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of out) { min = Math.min(min, v); max = Math.max(max, v); }
  const bytes = Uint8Array.from(out, (v) => Math.round(((v - min) / (max - min)) * 255));
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, SIZE, SIZE, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}
