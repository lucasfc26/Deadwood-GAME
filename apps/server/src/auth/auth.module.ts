import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

@Module({ imports: [AccountsModule], controllers: [AuthController], providers: [AuthService] })
export class AuthModule {}
