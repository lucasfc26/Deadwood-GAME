import { SIM, type Vec2, type WorldPos } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { createWorld, generateTown, walk } from './index.js';

const DIAGONALS: Vec2[] = [{ x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 }].map((d) => ({ x: d.x * Math.SQRT1_2, y: d.y * Math.SQRT1_2 }));
const SHUT = () => false;

describe('stairs', () => {
  const towns = ['deadwood', 'b', 'c', 'd', 'e', 'f'].map((s) => createWorld(generateTown(s)));

  it('are climbed and descended by walking into them, straight or with the diagonals of a keyboard', () => {
    for (const world of towns) {
      for (const s of world.map.stairs) {
        for (const level of [0, 1] as const) {
          const [from, to] = level === 0 ? [s.bottom, s.top] : [s.top, s.bottom];
          const length = Math.hypot(to.x - from.x, to.y - from.y);
          const axis = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
          for (const dir of [axis, ...DIAGONALS.filter((d) => d.x * axis.x + d.y * axis.y > 0.5)]) {
            let pos: WorldPos = { ...from, level };
            let ticks = 0;
            while (pos.level === level && ticks++ < 12) pos = walk(world, pos, dir, SIM.WALK_SPEED, SIM.TICK_MS, SHUT);
            expect(pos.level, `${world.map.seed} ${s.id} from ${level}`).toBe(1 - level);
            expect(Math.hypot(pos.x - to.x, pos.y - to.y)).toBeLessThan(0.6);
            // Still holding the key on arrival: nobody bounces back.
            for (let i = 0; i < 40; i++) {
              pos = walk(world, pos, dir, SIM.WALK_SPEED, SIM.TICK_MS, SHUT);
              expect(pos.level).toBe(1 - level);
            }
          }
        }
      }
    }
  });

  it('leave alone whoever stands at their foot or walks away', () => {
    const world = towns[0]!;
    const s = world.map.stairs[0]!;
    const away = { x: s.bottom.x - s.top.x, y: s.bottom.y - s.top.y };
    const start: WorldPos = { ...s.bottom, level: 0 };
    expect(walk(world, start, { x: 0, y: 0 }, SIM.WALK_SPEED, SIM.TICK_MS, SHUT).level).toBe(0);
    let pos = start;
    for (let i = 0; i < 20; i++) pos = walk(world, pos, away, SIM.WALK_SPEED, SIM.TICK_MS, SHUT);
    expect(pos.level).toBe(0);
  });
});
