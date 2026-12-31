/** Four strokes around the point of aim that snap outwards when a shot of one's own hits. The same mark in every view. */
export class HitMarker {
  private readonly el = document.createElement('div');
  constructor(parent: HTMLElement) {
    Object.assign(this.el.style, { position: 'absolute', width: '0', height: '0', pointerEvents: 'none', opacity: '0', zIndex: '5' } satisfies Partial<CSSStyleDeclaration>);
    this.el.setAttribute('aria-hidden', 'true'); this.el.dataset.hit = '';
    for (const turn of [45, 135, 225, 315]) {
      const s = document.createElement('i');
      Object.assign(s.style, { position: 'absolute', left: '-2px', top: '-24px', width: '4px', height: '14px', borderRadius: '2px', background: '#fff', boxShadow: '0 0 0 1.5px rgba(26,16,12,.85), 0 0 8px 1px #ff5a3c', transformOrigin: '2px 24px', transform: `rotate(${turn}deg)` } satisfies Partial<CSSStyleDeclaration>);
      this.el.append(s);
    }
    parent.append(this.el);
  }
  show(left: string, top: string): void {
    Object.assign(this.el.style, { left, top });
    this.el.getAnimations?.().forEach((a) => a.cancel());
    this.el.animate?.([{ opacity: 1, transform: 'scale(.55)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.22 }, { opacity: 1, transform: 'scale(1)', offset: 0.6 }, { opacity: 0, transform: 'scale(1.05)' }], { duration: 480, easing: 'ease-out' });
  }
  destroy(): void { this.el.remove(); }
}
