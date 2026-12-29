import type { PhaseInfo } from '@deadwood/protocol';

/** What the town clock says at `now` (server time), in minutes since midnight. It stands still during a meeting. */
export function townMinutes(p: Pick<PhaseInfo, 'clock' | 'startedAt' | 'endsAt'>, now: number): number {
  const span = p.endsAt - p.startedAt;
  const k = span > 0 ? Math.min(1, Math.max(0, (now - p.startedAt) / span)) : 0;
  return p.clock.from + (p.clock.to - p.clock.from) * k;
}
export function formatMinutes(minutes: number): string {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export const townClock = (p: Pick<PhaseInfo, 'clock' | 'startedAt' | 'endsAt'>, now: number): string => formatMinutes(townMinutes(p, now));
