import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { CosmeticsService } from './cosmetics.service.js';

@Module({ imports: [AccountsModule], providers: [CosmeticsService], exports: [CosmeticsService] })
export class CosmeticsModule {}
