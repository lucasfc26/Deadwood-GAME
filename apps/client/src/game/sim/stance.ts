import { PERSON, STOREY, type Level, type Prop, type PropKind, type TownMap } from '@deadwood/shared';

/** Height of the seat the sitting pose was made for; smaller people have to be lifted onto it. */
const LIFT = 0.27 * (1 - PERSON);
/** Height of each seat above that one, in world units. */
const SEAT_RISE: Partial<Record<PropKind, number>> = { chair: 0.17, bench: 0.15, stool: 0.32, pew: 0.17 };

/** Tells how high the seat at some point is. */
export class Seats {
  private readonly props: Prop[];
  constructor(map: Pick<TownMap, 'props'>) {
    this.props = map.props.filter((p) => SEAT_RISE[p.kind] !== undefined);
  }
  rise(x: number, y: number, level: Level): number {
    const seat = this.props.find((p) => p.level === level && Math.hypot(p.x - x, p.y - y) < 0.75);
    return seat ? (SEAT_RISE[seat.kind] ?? 0) + LIFT : 0;
  }
}

export interface RestSpot {
  kind: 'seat' | 'hide';
  x: number;
  y: number;
}

const RIDE_MS = 720;
const SETTLE_MS = 75;
const TUCK_MS = 170;

/**
 * Where the local body is drawn compared with where the player stands. The rules only know a floor point, so sitting,
 * hiding and the walk up the steps are this offset, which is always smooth and never blocks the controls.
 */
export class Stance {
  x = 0;
  y = 0;
  /** World units above the floor. */
  rise = 0;
  /** 0 = in the open, 1 = out of sight inside a hideout. */
  tuck = 0;
  private restX = 0;
  private restY = 0;
  private restRise = 0;
  private rideX = 0;
  private rideY = 0;
  private rideZ = 0;
  private ride = 1;

  get riding(): boolean {
    return this.ride < 1;
  }

  /** The player has just changed floor: walk the way from where the body was (dx, dy from the new position). */
  climb(dx: number, dy: number, from: Level, to: Level): void {
    this.rideX = dx;
    this.rideY = dy;
    this.rideZ = (from - to) * STOREY;
    this.ride = 0;
    this.apply();
  }

  update(dtMs: number, pos: { x: number; y: number }, rest: RestSpot | null, seatRise: number): void {
    this.ride = Math.min(1, this.ride + dtMs / RIDE_MS);
    const k = 1 - Math.exp(-dtMs / SETTLE_MS);
    this.restX += ((rest ? rest.x - pos.x : 0) - this.restX) * k;
    this.restY += ((rest ? rest.y - pos.y : 0) - this.restY) * k;
    this.restRise += ((rest?.kind === 'seat' ? seatRise : 0) - this.restRise) * k;
    const step = dtMs / TUCK_MS;
    this.tuck = rest?.kind === 'hide' ? Math.min(1, this.tuck + step) : Math.max(0, this.tuck - step);
    this.apply();
  }

  private apply(): void {
    const left = 1 - this.ride;
    this.x = this.restX + this.rideX * left;
    this.y = this.restY + this.rideY * left;
    // The first and last half tile of the four are flat floor.
    const climbed = Math.min(1, Math.max(0, (this.ride * 4 - 0.5) / 3));
    this.rise = this.restRise + this.rideZ * (1 - climbed);
  }
}
