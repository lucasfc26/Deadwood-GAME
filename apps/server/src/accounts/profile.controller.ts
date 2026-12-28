import { Body, Controller, Get, HttpCode, Inject, Post, Put, UseGuards } from '@nestjs/common';
import { AppearanceSchema, BuyBody, type Me, type ProfileResponse } from '@deadwood/protocol';
import type { Appearance } from '@deadwood/shared';
import { AuthGuard, CurrentSession } from '../auth/auth.guard.js';
import type { Session } from '../auth/sessions.service.js';
import { ThrottleService } from '../auth/throttle.service.js';
import { ZodPipe } from '../common/http.js';
import { CosmeticsService } from '../cosmetics/cosmetics.service.js';
import { AccountsService } from './accounts.service.js';

@Controller()
@UseGuards(AuthGuard)
export class ProfileController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(CosmeticsService) private readonly cosmetics: CosmeticsService,
    @Inject(ThrottleService) private readonly throttle: ThrottleService,
  ) {}

  @Get('profile')
  async profile(@CurrentSession() session: Session): Promise<ProfileResponse> {
    await this.cosmetics.refresh(session.userId);
    return this.accounts.profile(session.userId);
  }

  @Put('profile/appearance')
  async appearance(@CurrentSession() session: Session, @Body(new ZodPipe(AppearanceSchema)) body: Appearance): Promise<Me> {
    await this.throttle.hit('appearance', session.userId, 60, 60);
    await this.cosmetics.saveAppearance(session.userId, body);
    return this.accounts.me(session.userId);
  }

  @Post('shop/buy')
  @HttpCode(200)
  async buy(@CurrentSession() session: Session, @Body(new ZodPipe(BuyBody)) body: BuyBody): Promise<Me> {
    await this.throttle.hit('buy', session.userId, 60, 60);
    await this.cosmetics.buy(session.userId, body.cosmeticId);
    return this.accounts.me(session.userId);
  }
}
