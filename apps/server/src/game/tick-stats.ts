export interface TickSummary {
  ticks: number;
  avgMs: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  /** How late the timer fired, p95. */
  lateP95Ms: number;
}

const WINDOW = 2400; // two minutes at 20 Hz
const round = (v: number) => Math.round(v * 100) / 100;

function percentile(sorted: Float64Array, p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

/** Fixed-size window of tick timings: cheap enough to be always on. */
export class TickStats {
  private readonly cost = new Float64Array(WINDOW);
  private readonly late = new Float64Array(WINDOW);
  private count = 0;
  private max = 0;

  add(costMs: number, lateMs: number): void {
    this.cost[this.count % WINDOW] = costMs;
    this.late[this.count % WINDOW] = lateMs;
    this.count += 1;
    this.max = Math.max(this.max, costMs);
  }
  summary(): TickSummary {
    const n = Math.min(this.count, WINDOW);
    const cost = this.cost.slice(0, n).sort();
    const late = this.late.slice(0, n).sort();
    return {
      ticks: this.count,
      avgMs: round(cost.reduce((a, b) => a + b, 0) / Math.max(1, n)),
      p95Ms: round(percentile(cost, 0.95)),
      p99Ms: round(percentile(cost, 0.99)),
      maxMs: round(this.max),
      lateP95Ms: round(percentile(late, 0.95)),
    };
  }
}
