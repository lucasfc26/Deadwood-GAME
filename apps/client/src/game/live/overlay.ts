import { t } from '../../i18n';
import type { LiveTown } from '../../contracts';
import { HitMarker } from '../sim/hit-marker';
import type { Person } from './people';

const css = (el: HTMLElement | SVGElement, s: Partial<CSSStyleDeclaration>): void => { Object.assign(el.style, s); };
interface Plate { root: HTMLElement; name: HTMLElement; bubble: HTMLElement | null; key: string; until: number; stamp: number }
const OUTLINE = '0 0 3px #180f0c, 0 1px 2px #180f0c, 0 0 1px #180f0c';

/** Names, speech and the crosshair: plain elements over the picture, always sharp. */
export class Overlay {
  readonly root = document.createElement('div');
  private readonly plates = new Map<string, Plate>();
  private readonly cross = document.createElement('div');
  private readonly arms: HTMLElement[] = [];
  private readonly funnel = document.createElement('div');
  private readonly ring = document.createElement('div');
  private readonly hint = document.createElement('p');
  private readonly hits: HitMarker;
  private stamp = 0;
  private readonly at = { x: 0, y: 0 };
  constructor(parent: HTMLElement) {
    css(this.root, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none', contain: 'strict' });
    this.root.setAttribute('aria-hidden', 'true');
    css(this.cross, { position: 'absolute', left: '50%', top: '50%', width: '0', height: '0' });
    css(this.funnel, { position: 'absolute', borderRadius: '50%', borderStyle: 'solid', borderWidth: '2px', boxSizing: 'border-box', filter: 'drop-shadow(0 0 1.5px #1a100c) drop-shadow(0 0 1.5px #1a100c)' });
    this.cross.append(this.funnel);
    for (let i = 0; i < 5; i++) { const a = document.createElement('i'), dot = i === 4, flat = i < 2; css(a, { position: 'absolute', boxShadow: '0 0 0 1.5px rgba(26,16,12,.8)', borderRadius: dot ? '50%' : '1px', width: dot ? '5px' : flat ? '13px' : '3px', height: dot ? '5px' : flat ? '3px' : '13px' }); this.arms.push(a); this.cross.append(a); }
    css(this.ring, { position: 'absolute', width: '34px', height: '34px', margin: '-17px', borderRadius: '50%', display: 'none' });
    this.cross.append(this.ring);
    css(this.hint, { position: 'absolute', left: '50%', top: '77%', transform: 'translateX(-50%)', margin: '0', padding: '.4rem .9rem', borderRadius: '.5rem', background: 'rgba(30,20,16,.82)', color: '#fff3dc', font: '600 .9rem "Deadwood Text", Bitter, Georgia, serif', whiteSpace: 'nowrap', maxWidth: '92%' });
    this.hint.hidden = true;
    this.root.append(this.cross, this.hint); parent.append(this.root); this.hits = new HitMarker(this.root);
  }
  /** `spread`: half opening of the gun in pixels, or null when no gun is raised. */
  crosshair(spread: number | null, color: string, shown: boolean): void {
    this.cross.hidden = !shown; if (!shown) return;
    const gap = spread ?? 5, gun = spread !== null;
    css(this.funnel, { display: gun ? 'block' : 'none', borderColor: color, width: `${gap * 2}px`, height: `${gap * 2}px`, left: `${-gap}px`, top: `${-gap}px` });
    this.arms.forEach((a, i) => { a.style.background = color; if (i === 4) { a.style.transform = 'translate(-2.5px,-2.5px)'; return; } a.hidden = !gun; const s = i % 2 === 0 ? 1 : -1, d = s > 0 ? gap + 3 : -gap - 16; a.style.transform = i < 2 ? `translate(${d}px,-1.5px)` : `translate(-1.5px,${d}px)`; });
  }
  /** Ring of an action under way, 0..1. */
  progress(k: number | null): void { this.ring.style.display = k === null ? 'none' : 'block'; if (k !== null) this.ring.style.background = `radial-gradient(circle closest-side,transparent 72%,#000 74%,transparent 76%),conic-gradient(#ffcf6b ${k * 360}deg,rgba(30,20,16,.6) 0)`; if (k !== null) this.ring.style.webkitMask = this.ring.style.mask = 'radial-gradient(circle closest-side,transparent 68%,#000 70%)'; }
  /** The shot found somebody. */
  hit(): void { this.hits.show('50%', '50%'); }
  tell(key: string | null): void { const s = key ? t(key) : ''; if (this.hint.textContent !== s) this.hint.textContent = s; this.hint.hidden = key === null; }

  private plate(id: string): Plate {
    let p = this.plates.get(id);
    if (!p) {
      const root = document.createElement('div'), name = document.createElement('span');
      css(root, { position: 'absolute', left: '0', top: '0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', willChange: 'transform' });
      css(name, { font: '600 13px "Deadwood Text", Bitter, Georgia, serif', textShadow: OUTLINE, whiteSpace: 'nowrap', order: '2' });
      root.append(name); this.root.prepend(root); p = { root, name, bubble: null, key: '', until: 0, stamp: 0 }; this.plates.set(id, p);
    }
    return p;
  }
  say(id: string, text: string, life = 2.4 + Math.min(6, text.length * 0.055)): void {
    const p = this.plate(id); p.bubble?.remove(); const b = (p.bubble = document.createElement('q')); b.textContent = text;
    css(b, { quotes: 'none', maxWidth: '15rem', padding: '.35rem .7rem', borderRadius: '.6rem', background: '#f3e6c9', color: '#3a261b', border: '2px solid #7b5636', font: '500 14px "Deadwood Text", Bitter, Georgia, serif', overflowWrap: 'anywhere', order: '1' }); p.root.append(b); p.until = performance.now() + life * 1000;
  }
  update(town: LiveTown, people: Iterable<Person>, me: Person, eye: readonly [number, number, number], inSight: (a: Person) => boolean): void {
    const now = performance.now(), stamp = ++this.stamp;
    const show = (a: Person, own: boolean): void => {
      const speaks = this.plates.get(a.id)?.bubble != null; if ((own && !speaks) || a.seen === 'silhouette' || !a.player) return;
      const d = Math.hypot(a.x - eye[0], a.y - eye[2]); if ((d > 24 && !speaks) || (!own && !speaks && !inSight(a)) || !town.project(a.x, a.y, a.top + 0.12, this.at)) return;
      const p = this.plate(a.id), k = `${a.player.name}|${a.player.color}|${a.ally}|${a.seen}|${a.player.connected}`; p.stamp = stamp;
      if (k !== p.key) { p.key = k; p.name.textContent = `${a.ally ? '★ ' : ''}${a.player.name}`; css(p.name, { color: a.ally ? '#ffb7a6' : a.seen === 'ghost' ? '#cfe6ff' : a.player.connected ? '#fff3dc' : '#a99f92', borderBottom: `2px solid ${a.player.color}` }); }
      if (p.bubble && now > p.until) { p.bubble.remove(); p.bubble = null; }
      p.name.hidden = own; p.root.hidden = false; p.root.style.opacity = String(a.alpha * Math.min(1, Math.max(0.25, (26 - d) / 8)));
      p.root.style.transform = `translate(${this.at.x.toFixed(1)}px,${this.at.y.toFixed(1)}px) translate(-50%,-100%) scale(${Math.max(0.75, Math.min(1.15, 7 / Math.max(3, d) + 0.35)).toFixed(3)})`; p.root.style.zIndex = String(Math.round(1000 - d * 10));
    };
    for (const a of people) show(a, false);
    show(me, true);
    for (const [id, p] of this.plates) if (p.stamp !== stamp) { p.root.hidden = true; if (now > p.until + 5000) { p.root.remove(); this.plates.delete(id); } }
  }
  destroy(): void { this.root.remove(); }
}
