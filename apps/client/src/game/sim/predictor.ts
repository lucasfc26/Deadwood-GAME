import type { MoveInput, Snapshot } from '@deadwood/protocol';
import { SIM, type Vec2, type WorldPos } from '@deadwood/shared';

/**
 * Local prediction for a server that applies the *latest* input on every tick, one step per tick.
 *
 * The textbook "replay every input newer than ack" is wrong for such a server: when jitter delays a packet the server
 * repeats the previous input (an extra step that no ack count reveals), and when two packets land in one tick the first
 * is never simulated. Counting unacknowledged inputs then oscillates by one step and the character shivers.
 *
 * Instead, client ticks and server ticks are treated as two clocks with a constant offset. `seq` *is* the client tick,
 * so `offset = serverTick - seq` is the typical delay, estimated robustly from acknowledgements. The number of steps to
 * replay is then `seq - (serverTick - offset)`: constant while the player moves, whatever the network does. The ack
 * only tells which input the server is currently repeating.
 */
export type MoveFn = (pos: WorldPos, dir: Vec2, speed: number, dtMs: number) => WorldPos;

export interface Steering {
  dx: number;
  dy: number;
  run: boolean;
}

const HISTORY = 256;
/** Snapshots carry two decimals. A difference within that rounding confirms the prediction. */
const ROUNDING = 0.0052;
const MAX_REPLAY = 40;
const SAMPLES = 24;
/** Largest change of the local clock's rate while it looks for a stable phase; far below what a walk reveals. */
const MAX_DRIFT = 0.05;
/** Corrections above this many tiles are teleports (stairs, respawn, detention), not drift. */
export const SNAP_DISTANCE = 1.7;
const SMOOTH_TAU_MS = 95;
/** Keep repeating a stop so that losing one packet never leaves the server walking. */
const STOP_REPEATS = 8;
const IDLE_HEARTBEAT = 10;

export class TickOffset {
  private readonly samples = new Int32Array(SAMPLES);
  private readonly sorted = new Int32Array(SAMPLES);
  private count = 0;
  private head = 0;
  value: number | null = null;
  /**
   * -1..1: how lopsided the samples are. When inputs land right on a server tick, the slightest jitter decides which
   * tick applies them; running the local clock a little faster (> 0) or slower (< 0) moves them to calmer ground.
   */
  lean = 0;

  reset(): void {
    this.count = 0;
    this.head = 0;
    this.value = null;
    this.lean = 0;
  }

  add(sample: number): void {
    this.samples[this.head] = sample;
    this.head = (this.head + 1) % SAMPLES;
    this.count = Math.min(SAMPLES, this.count + 1);
    if (this.value === null) {
      this.value = sample;
      return;
    }
    if (this.jumped()) return;
    for (let i = 0; i < this.count; i++) this.sorted[i] = this.samples[i]!;
    const view = this.count === SAMPLES ? this.sorted : this.sorted.subarray(0, this.count);
    view.sort();
    const median = view[this.count >> 1]!;
    let late = 0;
    for (let i = 0; i < this.count; i++) late += Math.sign(view[i]! - this.value);
    this.lean = this.count < 8 ? 0 : late / this.count;
    if (median === this.value) return;
    if (this.count < SAMPLES) {
      this.value = median;
      return;
    }
    // When both clocks tick almost in phase the samples alternate between two values. Hysteresis keeps one of them.
    let beyond = 0;
    for (let i = 0; i < this.count; i++) {
      if (median > this.value ? view[i]! > this.value : view[i]! < this.value) beyond++;
    }
    if (beyond >= SAMPLES * 0.7) this.value = median;
  }

  /** A route change or a server pause moves every sample at once: do not wait for the whole window. */
  private jumped(): boolean {
    const RUN = 6;
    if (this.count < RUN || this.value === null) return false;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 1; i <= RUN; i++) {
      const v = this.samples[(this.head - i + SAMPLES) % SAMPLES]!;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (min > this.value + 1 || max < this.value - 1) {
      this.value = Math.round((min + max) / 2);
      this.count = 0;
      this.head = 0;
      return true;
    }
    return false;
  }
}

export interface PredictorStats {
  /** Distance between what was predicted for a tick and what the server says, in tiles (last snapshot). */
  error: number;
  errorMax: number;
  errorSum: number;
  corrections: number;
  snaps: number;
  snapshots: number;
  offset: number;
}

export class Predictor {
  private readonly inDx = new Float64Array(HISTORY);
  private readonly inDy = new Float64Array(HISTORY);
  private readonly inRun = new Uint8Array(HISTORY);
  private readonly inSeq = new Int32Array(HISTORY).fill(-1);
  /** Predicted position after each client tick. */
  private readonly outX = new Float64Array(HISTORY);
  private readonly outY = new Float64Array(HISTORY);

  /** Last simulated client tick; also the last input sequence number. */
  seq = 0;
  private firstSeq = 1;
  private prev: WorldPos;
  private cur: WorldPos;
  private acc = 0;
  private errX = 0;
  private errY = 0;
  private lastTick = -1;
  private lastAck = -1;
  /** Starts at 0 so that the first ticks are announced even if the player stands still: they calibrate the offset. */
  private stillTicks = 0;
  private frozen = false;
  private skipped = false;
  private readonly offset = new TickOffset();
  private readonly steer: Steering = { dx: 0, dy: 0, run: false };
  /** True for the frame in which the position jumped (stairs, teleport): camera and effects may want to cut. */
  snapped = false;
  readonly stats: PredictorStats = { error: 0, errorMax: 0, errorSum: 0, corrections: 0, snaps: 0, snapshots: 0, offset: 0 };

  constructor(
    private readonly move: MoveFn,
    start: WorldPos,
    private readonly speedOf: (run: boolean) => number = (run) => (run ? SIM.RUN_SPEED : SIM.WALK_SPEED),
  ) {
    this.prev = { ...start };
    this.cur = { ...start };
  }

  /**
   * New match or reconnection. The server remembers the highest seq of a live session, so numbering keeps growing:
   * `seq` is only ever raised.
   */
  reset(pos: WorldPos, ack = 0): void {
    this.prev = { ...pos };
    this.cur = { ...pos };
    this.errX = this.errY = this.acc = 0;
    this.lastTick = -1;
    this.lastAck = -1;
    this.seq = Math.max(this.seq, ack);
    this.firstSeq = this.seq + 1;
    this.inSeq.fill(-1);
    this.offset.reset();
    this.frozen = false;
  }

  get position(): Readonly<WorldPos> {
    return this.cur;
  }
  get moving(): boolean {
    return (this.steer.dx !== 0 || this.steer.dy !== 0) && !this.frozen;
  }
  get running(): boolean {
    return this.moving && this.steer.run;
  }
  /** Direction of the last step. */
  get steering(): Readonly<Steering> {
    return this.steer;
  }
  get isFrozen(): boolean {
    return this.frozen;
  }

  /** Runs as many fixed steps as `dtMs` holds. `sample` writes the current intention; `send` ships it. */
  advance(dtMs: number, sample: (out: Steering) => void, send: (input: MoveInput) => void): void {
    this.snapped = false;
    const decay = Math.exp(-dtMs / SMOOTH_TAU_MS);
    this.errX *= decay;
    this.errY *= decay;
    this.acc += dtMs * (1 + this.offset.lean * MAX_DRIFT);
    if (this.acc > SIM.TICK_MS * 6) {
      // The tab slept. The server kept its own clock, so client ticks must keep pace or the offset would be wrong.
      const skip = Math.floor(this.acc / SIM.TICK_MS) - 1;
      this.seq += skip;
      this.acc -= skip * SIM.TICK_MS;
      this.skipped = true;
    }
    while (this.acc >= SIM.TICK_MS) {
      this.acc -= SIM.TICK_MS;
      this.step(sample, send);
    }
  }

  private step(sample: (out: Steering) => void, send: (input: MoveInput) => void): void {
    const s = this.steer;
    const wasRun = s.run;
    const wasDx = s.dx;
    const wasDy = s.dy;
    s.dx = s.dy = 0;
    s.run = false;
    sample(s);
    // Both ends must simulate the very same numbers: quantise before storing and sending.
    s.dx = Math.round(s.dx * 1000) / 1000;
    s.dy = Math.round(s.dy * 1000) / 1000;
    const seq = ++this.seq;
    const i = seq % HISTORY;
    this.inSeq[i] = seq;
    this.inDx[i] = s.dx;
    this.inDy[i] = s.dy;
    this.inRun[i] = s.run ? 1 : 0;

    const still = s.dx === 0 && s.dy === 0;
    this.stillTicks = still ? this.stillTicks + 1 : 0;
    const changed = wasDx !== s.dx || wasDy !== s.dy || wasRun !== s.run;
    if (changed || this.stillTicks <= STOP_REPEATS || this.stillTicks % IDLE_HEARTBEAT === 0 || this.skipped) {
      this.skipped = false;
      send({ seq, dx: s.dx, dy: s.dy, run: s.run });
    }
    this.prev = this.cur;
    if (!this.frozen) this.cur = this.simulate(this.cur, seq);
    this.outX[i] = this.cur.x;
    this.outY[i] = this.cur.y;
  }

  /** Idle ticks are not all sent, so the server may name an older sequence that says exactly the same. */
  private sameInput(a: number, b: number): boolean {
    if (a === b) return true;
    const i = this.inputIndex(a);
    const j = this.inputIndex(b);
    return i >= 0 && j >= 0 && this.inDx[i] === this.inDx[j] && this.inDy[i] === this.inDy[j] && this.inRun[i] === this.inRun[j];
  }

  /** Did the server end this tick where the prediction said, within the rounding of the message? */
  private confirms(s: Snapshot, applied: number): boolean {
    const i = applied % HISTORY;
    return this.sameInput(s.ack, applied) && !this.frozen && this.inSeq[i] === applied && s.you.level === this.cur.level
      && Math.abs(this.outX[i]! - s.you.x) <= ROUNDING && Math.abs(this.outY[i]! - s.you.y) <= ROUNDING;
  }

  /** Input the server would be holding at client tick `seq`: ticks that were skipped repeat the previous one. */
  private inputIndex(seq: number): number {
    for (let q = seq; q > seq - HISTORY && q >= this.firstSeq; q--) {
      const i = q % HISTORY;
      if (this.inSeq[i] === q) return i;
    }
    return -1;
  }

  private simulate(from: WorldPos, seq: number): WorldPos {
    const i = this.inputIndex(seq);
    if (i < 0) return from;
    const dx = this.inDx[i]!;
    const dy = this.inDy[i]!;
    if (dx === 0 && dy === 0) return from;
    return this.move(from, { x: dx, y: dy }, this.speedOf(this.inRun[i] === 1), SIM.TICK_MS);
  }

  /** Returns false for stale or duplicated snapshots. */
  reconcile(s: Snapshot): boolean {
    if (s.tick <= this.lastTick) return false;
    const st = this.stats;
    if (s.ack > this.lastAck && s.ack >= this.firstSeq) this.offset.add(s.tick - s.ack);
    this.lastTick = s.tick;
    this.lastAck = Math.max(this.lastAck, s.ack);
    this.frozen = s.you.frozen;
    const offset = this.offset.value;
    st.snapshots++;
    st.offset = offset ?? 0;

    const alpha = this.acc / SIM.TICK_MS;
    const beforeX = this.prev.x + (this.cur.x - this.prev.x) * alpha;
    const beforeY = this.prev.y + (this.cur.y - this.prev.y) * alpha;
    const beforeLevel = this.cur.level;

    if (offset === null && !this.frozen && beforeLevel === s.you.level
      && Math.hypot(this.cur.x - s.you.x, this.cur.y - s.you.y) < 6) {
      // Nothing acknowledged yet: how far behind this snapshot is remains unknown, so it cannot contradict anything.
      return true;
    }

    if (offset !== null && this.confirms(s, s.tick - offset)) {
      st.error = 0;
      return true;
    }

    let cur: WorldPos = { x: s.you.x, y: s.you.y, level: s.you.level };
    let prev = cur;
    if (!this.frozen && offset !== null) {
      const applied = Math.max(this.seq - MAX_REPLAY, Math.min(this.seq, s.tick - offset));
      for (let q = applied + 1; q <= this.seq; q++) {
        prev = cur;
        // An early burst can leave the server ahead of the nominal timeline: it will never go back to an older input.
        cur = this.simulate(cur, Math.max(q, s.ack));
        this.outX[q % HISTORY] = cur.x;
        this.outY[q % HISTORY] = cur.y;
      }
    }
    if (prev === cur && !this.frozen && beforeLevel === cur.level) {
      // Nothing to replay (local server): keep gliding through the current step instead of ending it early.
      prev = { x: this.prev.x + cur.x - this.cur.x, y: this.prev.y + cur.y - this.cur.y, level: cur.level };
    }
    this.prev = prev;
    this.cur = cur;

    const dx = beforeX - (prev.x + (cur.x - prev.x) * alpha);
    const dy = beforeY - (prev.y + (cur.y - prev.y) * alpha);
    const error = Math.hypot(dx, dy);
    st.error = error;
    if (error > SNAP_DISTANCE || beforeLevel !== cur.level) {
      this.errX = this.errY = 0;
      this.snapped = true;
      st.snaps++;
    } else {
      this.errX += dx;
      this.errY += dy;
      st.errorSum += error;
      if (error > st.errorMax) st.errorMax = error;
      if (error > 0.01) st.corrections++;
    }
    return true;
  }

  /** Smoothed position for drawing. */
  render(out: WorldPos): WorldPos {
    const alpha = Math.min(1, this.acc / SIM.TICK_MS);
    out.x = this.prev.x + (this.cur.x - this.prev.x) * alpha + this.errX;
    out.y = this.prev.y + (this.cur.y - this.prev.y) * alpha + this.errY;
    out.level = this.cur.level;
    return out;
  }
}
