import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { CosmeticsModule } from '../cosmetics/cosmetics.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

@Module({ imports: [AccountsModule, CosmeticsModule], controllers: [AuthController], providers: [AuthService] })
export class AuthModule {}
