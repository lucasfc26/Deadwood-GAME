import type { ControlEvents } from '../scene/controls';
import type { Steering } from '../sim/predictor';
import { MouseFilter } from './mouse';

const MOVE: Record<string, readonly [number, number]> = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };
const TURN: Record<string, number> = { ArrowLeft: 1, ArrowRight: -1 };
/** Radians per pixel at sensitivity 1. */
const PER_PIXEL = 0.0024;
const UP = 1.15, DOWN = -1.45;

/** Changes an angle by a step, staying within -PI..PI. */
export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Turns keys pressed while looking towards `yaw` into a direction on the map. */
export function heading(yaw: number, right: number, ahead: number, out: Steering): boolean {
  const n = Math.hypot(right, ahead);
  if (n === 0) return false;
  const s = Math.sin(yaw), c = Math.cos(yaw);
  out.dx = (s * ahead - c * right) / n;
  out.dy = (c * ahead + s * right) / n;
  return true;
}

/** Keyboard and mouse look. The pointer is captured by a click on the town and let go whenever the interface needs it. */
export class LookControls {
  yaw = 0;
  pitch = -0.08;
  sensitivity = 1;
  private readonly held = new Set<string>();
  private readonly muted = new Set<string>();
  private readonly abort = new AbortController();
  private enabled = true;
  /** The pointer was ours when a menu opened: take it back afterwards. */
  private regain = false;
  private dragging = false;
  private pressed = false;
  /** The browser refused to hand over the pointer: moving it over the town turns the head all the same. */
  private loose = false;
  /** A list or a job on the screen needs the pointer; looking still works by dragging. */
  private lent = false;
  private readonly mouse = new MouseFilter();

  constructor(private readonly surface: HTMLElement, private readonly events: ControlEvents, private readonly onLock: (locked: boolean) => void) {
    const o = { signal: this.abort.signal };
    window.addEventListener('keydown', (e) => this.down(e), o);
    window.addEventListener('keyup', (e) => { this.held.delete(e.code); this.muted.delete(e.code); }, o);
    window.addEventListener('blur', () => this.release(), o);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); }, o);
    document.addEventListener('pointerlockchange', () => { this.mouse.forget(); if (this.locked) this.loose = false; else { this.dragging = false; if (this.pressed) this.events.cancel(); this.pressed = false; } this.onLock(this.locked); }, o);
    document.addEventListener('pointerlockerror', () => this.refused(), o);
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (this.engaged) { this.pressed = e.button === 0; this.events.click(0, 0, e.button); if (!this.locked) this.capture(); return; }
      this.dragging = true;
      this.capture();
      if (e.button === 0) { this.pressed = true; this.events.click(-1, -1, e.button); }
    }, o);
    window.addEventListener('pointerup', (e) => { this.dragging = false; if (e.button === 0 && this.pressed) { this.pressed = false; this.events.letGo(); } }, o);
    window.addEventListener('pointermove', (e) => {
      if (!this.enabled || !(this.locked || this.dragging || (this.loose && !this.lent && e.target === surface))) return;
      // One event may stand for several reports of the mouse: an invented one among them must not spoil the rest.
      const parts = e.getCoalescedEvents?.() ?? [], whole = parts.length > 1 && Math.abs(parts.reduce((n, p) => n + p.movementX, 0) - e.movementX) < 3 && Math.abs(parts.reduce((n, p) => n + p.movementY, 0) - e.movementY) < 3;
      for (const p of whole ? parts : [e]) { const m = this.mouse.take(p.movementX, p.movementY, p.timeStamp); if (m.x !== 0 || m.y !== 0) this.turn(m.x * PER_PIXEL * this.sensitivity, m.y * PER_PIXEL * this.sensitivity); }
    }, o);
    surface.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    surface.addEventListener('wheel', (e) => { e.preventDefault(); this.events.wheel(e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY); }, { ...o, passive: false });
  }
  private refused(): void { if (this.locked || this.loose) return; this.loose = true; this.onLock(false); }
  /** The mouse looks around right now. */
  get engaged(): boolean { return this.locked || (this.loose && !this.lent); }
  get locked(): boolean { return document.pointerLockElement === this.surface; }
  turn(right: number, down: number): void {
    this.yaw = wrap(this.yaw - right);
    this.pitch = Math.max(DOWN, Math.min(UP, this.pitch - down));
  }
  capture(): void {
    if (this.locked || !this.enabled || this.lent) return;
    // Straight from the mouse where that is possible: the system's own pointer is what jumps. Old browsers return nothing, new ones a promise that fails when there was no click.
    const ask = (o?: PointerLockOptions): Promise<void> => Promise.resolve(this.surface.requestPointerLock?.(o));
    try { void ask({ unadjustedMovement: true }).catch((e: unknown) => { if (e instanceof DOMException && e.name === 'NotSupportedError') return ask(); throw e; }).catch(() => this.refused()); } catch { this.refused(); }
  }
  /** Gives the pointer to the interface and takes it back. */
  lend(on: boolean): void {
    if (on === this.lent) return;
    if (on) this.regain = this.locked;
    this.lent = on;
    if (on) this.free(); else if (this.regain) this.capture();
  }
  get lending(): boolean { return this.lent; }
  free(): void { if (this.locked) document.exitPointerLock(); }

  private down(e: KeyboardEvent): void {
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    if (MOVE[e.code] || TURN[e.code]) { this.held.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); }
    else if (e.repeat) return;
    else if (e.code === 'KeyE') this.events.interact();
    else if (e.code === 'KeyR') this.events.reload();
    else if (e.code === 'Escape') this.events.cancel();
    // These open a list to click on.
    else if (e.code === 'KeyQ' || e.code === 'KeyG') this.free();
  }
  private release(): void { this.held.clear(); this.muted.clear(); this.dragging = false; this.events.released(); }
  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    if (!on) { this.regain = this.locked; this.enabled = false; this.free(); this.release(); return; }
    this.enabled = true;
    if (this.regain) this.capture();
  }
  muteHeld(): void { for (const k of this.held) if (MOVE[k]) this.muted.add(k); }
  /** Arrow keys turn the head at a steady pace. */
  step(dtMs: number): void { for (const k of this.held) if (TURN[k]) this.yaw = wrap(this.yaw + TURN[k] * 0.0023 * dtMs); }
  steer(out: Steering): boolean {
    let x = 0, y = 0;
    for (const k of this.held) { const d = MOVE[k]; if (d && !this.muted.has(k)) { x += d[0]; y += d[1]; } }
    return heading(this.yaw, Math.sign(x), Math.sign(y), out);
  }
  destroy(): void { this.free(); this.abort.abort(); this.held.clear(); }
}
const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
