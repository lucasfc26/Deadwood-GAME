import { Module } from '@nestjs/common';
import { CosmeticsModule } from '../cosmetics/cosmetics.module.js';
import { AccountsModule } from './accounts.module.js';
import { ProfileController } from './profile.controller.js';

@Module({ imports: [AccountsModule, CosmeticsModule], controllers: [ProfileController] })
export class ProfileModule {}
