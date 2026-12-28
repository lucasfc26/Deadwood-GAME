import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Inject, Injectable } from '@nestjs/common';
import { COSMETICS_BY_ID, DEFAULT_APPEARANCE, levelForXp, type CosmeticSlot, type WearableSlot } from '@deadwood/game-data';
import type { Appearance } from '@deadwood/shared';
import { AccountsService } from '../accounts/accounts.service.js';
import { AppError } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import { STORE, type Store, type UserRecord } from '../persistence/store.js';
import { PLATFORM, PlatformHttpError, type Platform } from '../platform/platform.js';

const log = createLog('cosmetics');
const WEARABLES: readonly WearableSlot[] = ['hat', 'shirt', 'coat', 'pants', 'boots', 'bandana', 'glasses', 'accessory'];
/** Absent means "the free default", so only a chosen item needs checking. */
const OPTIONAL_SLOTS = ['effect', 'victory', 'horse'] as const;
/** An item sold or bought in the store shows up here at most this late, on the next screen that asks. */
const REFRESH_MS = 5_000;

@Injectable()
export class CosmeticsService {
  /** 'appearance' (user id, look): a player waiting in a lobby changes clothes in front of everyone. */
  readonly events = new EventEmitter<{ appearance: [string, Appearance] }>();

  private readonly refreshing = new Map<string, Promise<void>>();
  private readonly refreshedAt = new Map<string, number>();

  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(PLATFORM) private readonly platform: Platform,
  ) {}

  /**
   * For accounts of the store, the store's inventory decides what they own: items are sold and traded there. This brings
   * the local copy up to date, one refresh at a time per player. It never throws: without an answer, the last copy stands.
   */
  async refresh(userId: string, force = false): Promise<void> {
    if (!this.platform.enabled) return;
    for (let running = this.refreshing.get(userId); running; running = this.refreshing.get(userId)) {
      await running;
      if (!force) return;
    }
    if (!force && Date.now() - (this.refreshedAt.get(userId) ?? 0) < REFRESH_MS) return;
    const task = this.pull(userId)
      .catch((err: unknown) => log.warn('store inventory unavailable, using the last copy', { userId, err }))
      .finally(() => {
        this.refreshing.delete(userId);
        this.refreshedAt.set(userId, Date.now());
      });
    this.refreshing.set(userId, task);
    await task;
  }

  private async pull(userId: string): Promise<void> {
    const platformId = (await this.store.userById(userId))?.platformId;
    if (!platformId) return;
    for (const { cosmeticId, deliveryId } of await this.store.deliveries(userId)) {
      try {
        await this.platform.grantItem(platformId, cosmeticId, deliveryId);
        await this.store.delivered(userId, deliveryId);
      } catch (err) {
        // No answer at all: somebody is waiting for a screen, so do not spend the same timeout on every other item.
        if (!(err instanceof PlatformHttpError)) throw err;
        // The player keeps the item meanwhile, and the next refresh tries again with the same reference.
        log.warn('purchase not delivered to the store yet', { userId, cosmeticId, err });
      }
    }
    const held = await this.platform.inventory(platformId);
    await this.store.setOwned(userId, held.filter((id) => COSMETICS_BY_ID.has(id)));
    await this.undress(userId);
  }
  /** Nobody keeps wearing what they sold. */
  private async undress(userId: string): Promise<void> {
    const user = await this.accounts.user(userId);
    const look = { ...user.appearance };
    for (const slot of WEARABLES) if (!this.usable(user, look[slot], slot)) look[slot] = DEFAULT_APPEARANCE[slot];
    for (const slot of OPTIONAL_SLOTS) if (look[slot] !== undefined && !this.usable(user, look[slot], slot)) delete look[slot];
    if ([...WEARABLES, ...OPTIONAL_SLOTS].every((slot) => look[slot] === user.appearance[slot])) return;
    await this.store.saveAppearance(userId, look);
    this.events.emit('appearance', userId, look);
  }

  private usable(user: UserRecord, id: string, slot: CosmeticSlot): boolean {
    const item = COSMETICS_BY_ID.get(id);
    return item?.slot === slot && (item.price === 0 || user.owned.includes(id));
  }

  async saveAppearance(userId: string, appearance: Appearance): Promise<void> {
    await this.refresh(userId);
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
    await this.refresh(userId);
    const user = await this.accounts.user(userId);
    if (levelForXp(user.xp) < item.minLevel) throw new AppError(403, 'shop.level_too_low', { level: item.minLevel });
    const result = await this.store.buy(userId, item, user.platformId && this.platform.enabled ? randomUUID() : undefined);
    if (result === 'already_owned') throw new AppError(409, 'shop.already_owned');
    if (result === 'not_enough_dollars') throw new AppError(402, 'shop.not_enough_dollars', { price: item.price });
    log.info('purchase', { userId, cosmeticId, price: item.price });
    await this.refresh(userId, true);
  }
}
