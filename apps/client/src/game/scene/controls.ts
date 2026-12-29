import { screenToWorld } from '@deadwood/shared';
import type { Steering } from '../sim/predictor';

const MOVE_KEYS: Record<string, readonly [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export interface ControlEvents {
  interact(): void;
  cancel(): void;
  click(x: number, y: number, button: number): void;
  /** The main button came up, wherever the pointer is by then. */
  letGo(): void;
  reload(): void;
  wheel(deltaY: number): void;
  /** Focus or permission lost: whoever was walking must stop at once. */
  released(): void;
}

/** Keyboard and mouse, reduced to intentions. Listeners die with the AbortController. */
export class Controls {
  private readonly held = new Set<string>();
  private readonly abort = new AbortController();
  private enabled = true;
  /** Keys that were down when an action started are ignored until released, so that holding W does not cancel it. */
  private readonly muted = new Set<string>();
  pointerX = -1;
  pointerY = -1;
  /** performance.now() of the last pointer movement. */
  pointerAt = -Infinity;

  constructor(private readonly surface: HTMLElement, private readonly events: ControlEvents) {
    const signal = this.abort.signal;
    window.addEventListener('keydown', (e) => this.down(e), { signal });
    window.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      this.muted.delete(e.code);
    }, { signal });
    window.addEventListener('blur', () => this.release(), { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); }, { signal });
    surface.addEventListener('pointermove', (e) => this.point(e), { signal });
    surface.addEventListener('pointerleave', () => { this.pointerX = this.pointerY = -1; }, { signal });
    surface.addEventListener('pointerdown', (e) => {
      this.point(e);
      if (this.enabled) this.events.click(this.pointerX, this.pointerY, e.button);
    }, { signal });
    window.addEventListener('pointerup', (e) => { if (e.button === 0) this.events.letGo(); }, { signal });
    window.addEventListener('pointermove', (e) => { if (e.buttons & 1) this.point(e); }, { signal });
    surface.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    surface.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.events.wheel(e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY);
    }, { signal, passive: false });
  }

  private point(e: PointerEvent): void {
    const r = this.surface.getBoundingClientRect();
    this.pointerX = e.clientX - r.left;
    this.pointerY = e.clientY - r.top;
    this.pointerAt = performance.now();
  }

  private down(e: KeyboardEvent): void {
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    if (MOVE_KEYS[e.code]) {
      this.held.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    } else if (e.code === 'KeyE' && !e.repeat) this.events.interact();
    else if (e.code === 'KeyR' && !e.repeat) this.events.reload();
    else if (e.code === 'Escape' && !e.repeat) this.events.cancel();
  }

  private release(): void {
    this.held.clear();
    this.muted.clear();
    this.events.released();
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) this.release();
  }

  muteHeld(): void {
    for (const k of this.held) if (MOVE_KEYS[k]) this.muted.add(k);
  }

  /** Writes a world direction from screen-relative keys. Returns false when nothing is pressed. */
  steer(out: Steering): boolean {
    let sx = 0;
    let sy = 0;
    for (const k of this.held) {
      const d = MOVE_KEYS[k];
      if (!d || this.muted.has(k)) continue;
      sx += d[0];
      sy += d[1];
    }
    sx = Math.sign(sx);
    sy = Math.sign(sy);
    if (sx === 0 && sy === 0) return false;
    // Diagonals follow the 2:1 grid, so W+D walks exactly along a street.
    const w = screenToWorld(sx * 64, sy * 32);
    const len = Math.hypot(w.x, w.y);
    out.dx = w.x / len;
    out.dy = w.y / len;
    return true;
  }

  destroy(): void {
    this.abort.abort();
    this.held.clear();
  }
}

const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
