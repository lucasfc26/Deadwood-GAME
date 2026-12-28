import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { CosmeticsModule } from '../cosmetics/cosmetics.module.js';
import { GameModule } from '../game/game.module.js';
import { ConnectionsModule } from '../websocket/connections.module.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';

@Module({
  imports: [AccountsModule, CosmeticsModule, GameModule, ConnectionsModule],
  controllers: [RoomsController], providers: [RoomsService], exports: [RoomsService],
})
export class RoomsModule {}
