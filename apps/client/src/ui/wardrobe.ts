import type { Me } from '@deadwood/protocol';
import { COSMETICS_BY_ID, COSMETIC_SLOTS, cosmeticsFor, type CosmeticDef, type CosmeticSlot, type WearableSlot } from '@deadwood/game-data';
import type { Appearance } from '@deadwood/shared';

/** Everything an Appearance can carry: clothes, plus the optional extras that may be absent. */
export type EquipSlot = WearableSlot | 'effect' | 'victory' | 'horse';
export const WEARABLE: readonly WearableSlot[] = ['hat', 'shirt', 'coat', 'pants', 'boots', 'bandana', 'glasses', 'accessory'];
export const EXTRAS = ['effect', 'victory', 'horse'] as const satisfies readonly EquipSlot[];
const EQUIP: readonly EquipSlot[] = [...WEARABLE, ...EXTRAS];
const DEFAULTS = { effect: 'effect_none', victory: 'victory_cheer', horse: 'horse_none' } as const;

export const isEquip = (slot: CosmeticSlot): slot is EquipSlot => (EQUIP as readonly string[]).includes(slot);
export const SHOP_SLOTS: readonly CosmeticSlot[] = COSMETIC_SLOTS;

/** What is worn in a slot, with the meaning the contract gives to absent extras. */
export const wornId = (a: Appearance, slot: EquipSlot): string => a[slot] ?? DEFAULTS[slot as keyof typeof DEFAULTS];
export const owns = (me: Pick<Me, 'owned'>, d: CosmeticDef): boolean => d.price === 0 || me.owned.includes(d.id);
export const wear = (a: Appearance, d: CosmeticDef): Appearance => (isEquip(d.slot) ? { ...a, [d.slot]: d.id } : a);
/** Everything on this look that still has to be bought. */
export const unpaid = (me: Pick<Me, 'owned'>, a: Appearance): CosmeticDef[] =>
  EQUIP.map((s) => COSMETICS_BY_ID.get(wornId(a, s))).filter((d): d is CosmeticDef => d !== undefined && !owns(me, d));
export const ownedOf = (me: Pick<Me, 'owned'>, slot: CosmeticSlot): CosmeticDef[] => cosmeticsFor(slot).filter((d) => owns(me, d));

export type BuyState = 'owned' | 'ok' | 'level' | 'money';
export const buyState = (me: Pick<Me, 'owned' | 'level' | 'dollars'>, d: CosmeticDef): BuyState =>
  owns(me, d) ? 'owned' : me.level < d.minLevel ? 'level' : me.dollars < d.price ? 'money' : 'ok';
