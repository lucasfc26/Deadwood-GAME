import Phaser from 'phaser';
import { Sprite, type Region } from '../gfx/sprite';
import { ViewTransform } from '../gfx/view';
import type { Actor } from './actors';

const FONT = '"Deadwood Text", "Bitter", "Rockwell", "Georgia", serif';
const INK = '#3a261b';
const PAPER = '#f3e6c9';

interface Label {
  sprite: Sprite;
  key: string;
}
interface Bubble {
  sprite: Sprite;
  age: number;
  life: number;
}

/**
 * Names, speech and emotes: canvases drawn once at device resolution and laid after lighting, so they stay readable
 * at any zoom and at midnight.
 */
export class Labels {
  /** One unit = one device pixel. */
  readonly view = new ViewTransform();
  readonly items: Sprite[] = [];
  private readonly speech: Sprite[] = [];
  private readonly names = new Map<string, Label>();
  private readonly bubbles = new Map<string, Bubble>();
  private readonly emotes = new Map<string, Bubble>();
  private readonly rest = new WeakMap<Sprite, { x: number; y: number; calm: number }>();
  private readonly gl: WebGLRenderingContext | null;

  constructor(private readonly game: Phaser.Game) {
    this.gl = game.renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer ? game.renderer.gl : null;
  }

  resize(width: number, height: number, dpr: number): void {
    const v = this.view;
    const rebake = v.dpr !== dpr;
    v.width = width;
    v.height = height;
    v.dpr = dpr;
    v.update(width / 2, height / 2, 1);
    if (rebake) this.clear();
  }

  private bake(width: number, height: number, ax: number, ay: number, paint: (g: CanvasRenderingContext2D) => void): Region | null {
    const renderer = this.game.renderer;
    if (!this.gl || !(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)) return null;
    const dpr = this.view.dpr;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(width * dpr));
    c.height = Math.max(1, Math.ceil(height * dpr));
    const g = c.getContext('2d');
    if (!g) return null;
    g.scale(dpr, dpr);
    paint(g);
    const texture = renderer.createCanvasTexture(c, true, false);
    return { texture, u0: 0, v0: 0, u1: 1, v1: 1, w: c.width, h: c.height, ax: ax * dpr, ay: ay * dpr };
  }
  private free(s: Sprite): void {
    const renderer = this.game.renderer;
    if (renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer) renderer.deleteTexture(s.region.texture);
  }

  private measure(font: string, text: string): number {
    measureCtx ??= document.createElement('canvas').getContext('2d');
    if (!measureCtx) return text.length * 8;
    measureCtx.font = font;
    return measureCtx.measureText(text).width;
  }

  private name(a: Actor): Sprite | null {
    const p = a.player;
    if (!p) return null;
    const key = `${p.name}|${p.color}|${a.ally ? 1 : 0}|${a.seen}|${p.connected ? 1 : 0}`;
    const old = this.names.get(a.id);
    if (old?.key === key) return old.sprite;
    if (old) this.free(old.sprite);
    const font = `600 13px ${FONT}`;
    const text = p.name.length > 18 ? `${p.name.slice(0, 17)}…` : p.name;
    const w = Math.ceil(this.measure(font, text));
    const width = w + 30;
    const region = this.bake(width, 24, width / 2, 24, (g) => {
      g.font = font;
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.fillStyle = 'rgba(30,20,16,.5)';
      g.beginPath();
      g.roundRect(1, 2, width - 2, 19, 9.5);
      g.fill();
      g.fillStyle = p.color;
      g.strokeStyle = 'rgba(20,12,10,.85)';
      g.lineWidth = 1.5;
      g.beginPath();
      if (a.ally) star(g, 11.5, 11.5, 6.4);
      else g.arc(11.5, 11.5, 4.4, 0, 7);
      g.fill();
      g.stroke();
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(24,15,12,.75)';
      g.strokeText(text, 21, 12);
      g.fillStyle = a.ally ? '#ffb7a6' : a.seen === 'ghost' ? '#cfe6ff' : p.connected ? '#fff3dc' : '#a99f92';
      g.fillText(text, 21, 12);
    });
    if (!region) return null;
    const sprite = new Sprite(region);
    this.names.set(a.id, { sprite, key });
    return sprite;
  }

  say(id: string, text: string): void {
    const font = `500 14px ${FONT}`;
    const MAX = 230;
    const lines: string[] = [''];
    for (const word of text.trim().split(/\s+/)) {
      const last = lines[lines.length - 1]!;
      const joined = last ? `${last} ${word}` : word;
      if (this.measure(font, joined) <= MAX) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    if (lines.length > 5) {
      lines.length = 5;
      lines[4] += '…';
    }
    const inner = Math.min(MAX + 40, Math.max(...lines.map((l) => this.measure(font, l))));
    const w = Math.ceil(inner) + 26;
    const h = lines.length * 18 + 16;
    const region = this.bake(w + 8, h + 18, (w + 8) / 2, h + 16, (g) => {
      g.translate(4, 3);
      const body = (dx: number, dy: number) => {
        g.beginPath();
        g.roundRect(dx, dy, w, h, 9);
        g.moveTo(w / 2 - 8 + dx, h + dy - 1);
        g.lineTo(w / 2 + dx, h + 10 + dy);
        g.lineTo(w / 2 + 8 + dx, h + dy - 1);
      };
      g.fillStyle = 'rgba(25,14,10,.35)';
      body(0, 3);
      g.fill();
      g.strokeStyle = '#7b5636';
      g.lineWidth = 3;
      body(0, 0);
      g.stroke();
      g.fillStyle = PAPER;
      body(0, 0);
      g.fill();
      g.font = font;
      g.fillStyle = INK;
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      lines.forEach((l, i) => g.fillText(l, w / 2, 17 + i * 18, w - 14));
    });
    if (region) this.put(this.bubbles, id, region, 2.4 + Math.min(6, text.length * 0.055));
  }

  /** `ref` is the cosmetic id of the gesture. */
  emote(id: string, ref: string | undefined): void {
    const region = this.bake(46, 54, 23, 52, (g) => {
      g.translate(23, 22);
      g.fillStyle = 'rgba(25,14,10,.35)';
      g.beginPath();
      g.arc(0, 3, 19, 0, 7);
      g.fill();
      g.fillStyle = PAPER;
      g.strokeStyle = '#7b5636';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(0, 0, 19, 0.4 * Math.PI, 2.6 * Math.PI - 0.2);
      g.lineTo(0, 28);
      g.closePath();
      g.stroke();
      g.fill();
      gesture(g, ref ?? '');
    });
    if (region) this.put(this.emotes, id, region, 2.3);
  }

  private put(store: Map<string, Bubble>, id: string, region: Region, life: number): void {
    const old = store.get(id);
    if (old) this.free(old.sprite);
    store.set(id, { sprite: new Sprite(region), age: 0, life });
  }

  /** Collects this frame's labels. `world` is the transform of the scene. */
  update(dtMs: number, world: ViewTransform, actors: Iterable<Actor>, local: Actor, showLocalName: boolean): void {
    this.items.length = 0;
    const dt = dtMs / 1000;
    for (const store of [this.bubbles, this.emotes]) {
      for (const [id, b] of store) {
        b.age += dt;
        if (b.age < b.life) continue;
        this.free(b.sprite);
        store.delete(id);
      }
    }
    this.speech.length = 0;
    for (const a of actors) this.place(a, world, a.alpha);
    this.place(local, world, showLocalName ? 1 : 0);
    // Words go over names, and the lower (nearer) speaker over the others.
    this.speech.sort(byHeight);
    for (const s of this.speech) this.items.push(s);
  }

  private place(a: Actor, world: ViewTransform, nameAlpha: number): void {
    const x = world.toDeviceX(a.sx);
    const head = world.toDeviceY(a.sy - a.heightPx);
    const margin = 260 * this.view.dpr;
    if (x < -margin || x > this.view.width + margin || head < -margin || head > this.view.height + margin) return;
    let y = head - 4 * this.view.dpr;
    if (a.seen !== 'silhouette' && nameAlpha > 0) {
      const s = this.name(a);
      if (s) {
        this.settle(s, x, y);
        s.alpha = nameAlpha * (a.veiled || a.seen === 'ghost' ? 0.6 : 1);
        this.items.push(s);
        y -= 24 * this.view.dpr;
      }
    }
    for (const store of [this.emotes, this.bubbles]) {
      const b = store.get(a.id);
      if (!b) continue;
      const pop = Math.min(1, b.age / 0.16);
      const s = b.sprite;
      s.scaleX = s.scaleY = 1 + 0.35 * Math.sin(pop * Math.PI) * (1 - pop) - 0.4 * (1 - pop) * (1 - pop);
      s.alpha = Math.min(pop * 1.4, (b.life - b.age) / 0.25, 1);
      const half = s.region.w / 2 + 6;
      this.settle(s, Math.max(half, Math.min(this.view.width - half, x)), Math.max(s.region.h + 6, y));
      this.speech.push(s);
      y -= s.region.h;
    }
  }

  /** Whole pixels keep a resting label sharp; one that moves has to move as smoothly as its owner, or it trembles. */
  private settle(s: Sprite, x: number, y: number): void {
    const old = this.rest.get(s);
    const still = old !== undefined && Math.abs(old.x - x) < 0.05 && Math.abs(old.y - y) < 0.05;
    if (old) {
      old.calm = still ? old.calm + 1 : 0;
      old.x = x;
      old.y = y;
    } else this.rest.set(s, { x, y, calm: 0 });
    const sharp = old !== undefined && old.calm > 6;
    s.x = sharp ? Math.round(x - s.region.ax) + s.region.ax : x;
    s.y = sharp ? Math.round(y) : y;
  }

  private clear(): void {
    for (const s of this.names.values()) this.free(s.sprite);
    for (const store of [this.bubbles, this.emotes]) {
      for (const b of store.values()) this.free(b.sprite);
      store.clear();
    }
    this.names.clear();
    this.items.length = 0;
  }
  destroy(): void {
    this.clear();
  }
}

const byHeight = (a: Sprite, b: Sprite): number => a.y - b.y;
let measureCtx: CanvasRenderingContext2D | null = null;

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 === 0 ? r : r * 0.45;
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
}

function gesture(g: CanvasRenderingContext2D, ref: string): void {
  g.lineJoin = g.lineCap = 'round';
  g.fillStyle = g.strokeStyle = INK;
  g.lineWidth = 2;
  if (ref.includes('tip_hat')) {
    g.fillStyle = '#7a4a2b';
    g.beginPath();
    g.ellipse(0, 5, 14, 4, -0.15, 0, 7);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(-8, 4);
    g.quadraticCurveTo(-7, -11, -2, -8);
    g.quadraticCurveTo(4, -12, 7, 1);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (ref.includes('point')) {
    g.fillStyle = '#e8b98f';
    g.beginPath();
    g.roundRect(-12, -5, 13, 12, 3);
    g.roundRect(-2, -4, 15, 5, 2.5);
    g.fill();
    g.stroke();
  } else if (ref.includes('celebrate') || ref.includes('cheer')) {
    g.fillStyle = '#d9a02f';
    g.beginPath();
    star(g, 0, 0, 13);
    g.fill();
    g.stroke();
  } else {
    // Narrowed eyes.
    g.fillStyle = '#fffaf0';
    for (const x of [-7, 7]) {
      g.beginPath();
      g.ellipse(x, 1, 5.4, 4, 0, 0, 7);
      g.fill();
      g.stroke();
      g.beginPath();
      g.fillStyle = INK;
      g.arc(x + 2, 2, 2, 0, 7);
      g.fill();
      g.fillStyle = '#fffaf0';
    }
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-14, -7);
    g.lineTo(-3, -3);
    g.moveTo(14, -7);
    g.lineTo(3, -3);
    g.stroke();
  }
}
