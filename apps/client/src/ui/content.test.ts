import { ACHIEVEMENTS, COSMETICS, DEFAULT_APPEARANCE, ROLES } from '@deadwood/game-data';
import { TOWN_EVENT_IDS } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { cutFor } from './hud/Vignette';
import { knownIcon } from './icons/Icon';
import { buyState, isEquip, SHOP_SLOTS, unpaid, wear, wornId } from './wardrobe';

describe('icons', () => {
  it('exist for every role, ability, achievement and shop slot', () => {
    const ids = [...ROLES.flatMap((r) => [r.icon, ...r.abilities.map((a) => a.icon)]), ...ACHIEVEMENTS.map((a) => a.icon), ...SHOP_SLOTS];
    expect([...new Set(ids)].filter((i) => !knownIcon(i))).toEqual([]);
  });
  it('gives each role its own icon', () => {
    expect(new Set(ROLES.map((r) => r.icon)).size).toBe(ROLES.length);
  });
});

describe('newspaper', () => {
  it('has a woodcut of its own for what the press can print', () => {
    expect(cutFor('missing', 'mystery')).toBe('missing');
    expect(['gun', 'safe', 'fight', 'bell', 'window', 'silhouette', 'weather', 'ad', 'knife', 'poison'].map((i) => cutFor(i, 'info'))).toEqual(['gun', 'bank', 'fight', 'bell', 'window', 'silhouette', 'weather', 'ad', 'crime', 'poison']);
    expect(TOWN_EVENT_IDS.map((i) => cutFor(i, 'event'))).toEqual(['storm', 'dark', 'bank', 'train', 'wanted']);
  });
});

describe('wardrobe', () => {
  const item = (id: string) => { const d = COSMETICS.find((c) => c.id === id); if (!d) throw new Error(id); return d; };
  const me = { owned: [] as string[], level: 1, dollars: 900 };
  it('reads absent extras as the free default', () => {
    expect((['effect', 'victory', 'horse'] as const).map((s) => wornId(DEFAULT_APPEARANCE, s))).toEqual(['effect_none', 'victory_cheer', 'horse_none']);
    expect(unpaid(me, DEFAULT_APPEARANCE)).toEqual([]);
  });
  it('wears a horse, and asks to pay for it', () => {
    const look = wear(DEFAULT_APPEARANCE, item('horse_bay'));
    expect(look.horse).toBe('horse_bay');
    expect(unpaid(me, look).map((d) => d.id)).toEqual(['horse_bay']);
    expect(unpaid({ owned: ['horse_bay'] }, look)).toEqual([]);
  });
  it('explains why something cannot be bought', () => {
    expect(buyState(me, item('horse_bay'))).toBe('level');
    expect(buyState({ ...me, level: 9, dollars: 1 }, item('horse_bay'))).toBe('money');
    expect(buyState({ ...me, level: 9 }, item('horse_bay'))).toBe('ok');
  });
  it('covers every slot sold: equipped or used as a gesture', () => {
    expect([...new Set(COSMETICS.map((c) => c.slot))].filter((s) => !isEquip(s))).toEqual(['gesture']);
  });
});
