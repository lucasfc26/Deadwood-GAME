import { EventEmitter } from 'node:events';
import { Inject, Injectable } from '@nestjs/common';
import { COSMETICS_BY_ID, levelForXp, type CosmeticSlot, type WearableSlot } from '@deadwood/game-data';
import type { Appearance } from '@deadwood/shared';
import { AccountsService } from '../accounts/accounts.service.js';
import { AppError } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import { STORE, type Store, type UserRecord } from '../persistence/store.js';

const log = createLog('cosmetics');
const WEARABLES: readonly WearableSlot[] = ['hat', 'shirt', 'coat', 'pants', 'boots', 'bandana', 'glasses', 'accessory'];
/** Absent means "the free default", so only a chosen item needs checking. */
const OPTIONAL_SLOTS = ['effect', 'victory', 'horse'] as const;

@Injectable()
export class CosmeticsService {
  /** 'appearance' (user id, look): a player waiting in a lobby changes clothes in front of everyone. */
  readonly events = new EventEmitter<{ appearance: [string, Appearance] }>();

  constructor(@Inject(STORE) private readonly store: Store, @Inject(AccountsService) private readonly accounts: AccountsService) {}

  private usable(user: UserRecord, id: string, slot: CosmeticSlot): boolean {
    const item = COSMETICS_BY_ID.get(id);
    return item?.slot === slot && (item.price === 0 || user.owned.includes(id));
  }

  async saveAppearance(userId: string, appearance: Appearance): Promise<void> {
    const user = await this.accounts.user(userId);
    const worn = [...WEARABLES, ...OPTIONAL_SLOTS].flatMap((slot) => {
      const id = appearance[slot];
      return id === undefined ? [] : [{ slot, id }];
    });
    const missing = worn.find(({ slot, id }) => !this.usable(user, id, slot));
    if (missing) throw new AppError(403, 'shop.not_owned', { item: missing.id });
    await this.store.saveAppearance(userId, appearance);
    this.events.emit('appearance', userId, appearance);
  }

  async assertGesture(userId: string, id: string): Promise<void> {
    if (!this.usable(await this.accounts.user(userId), id, 'gesture')) throw new AppError(403, 'shop.not_owned', { item: id });
  }

  async buy(userId: string, cosmeticId: string): Promise<void> {
    const item = COSMETICS_BY_ID.get(cosmeticId);
    if (!item) throw new AppError(404, 'shop.unknown_item');
    if (item.price === 0) throw new AppError(409, 'shop.already_owned');
    const user = await this.accounts.user(userId);
    if (levelForXp(user.xp) < item.minLevel) throw new AppError(403, 'shop.level_too_low', { level: item.minLevel });
    const result = await this.store.buy(userId, item);
    if (result === 'already_owned') throw new AppError(409, 'shop.already_owned');
    if (result === 'not_enough_dollars') throw new AppError(402, 'shop.not_enough_dollars', { price: item.price });
    log.info('purchase', { userId, cosmeticId, price: item.price });
  }
}
