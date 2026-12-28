const wall = Date.now();
const mono = performance.now();

/** Epoch milliseconds that never jump when NTP or an operator corrects the system clock in the middle of a match. */
export const now = (): number => wall + (performance.now() - mono);
