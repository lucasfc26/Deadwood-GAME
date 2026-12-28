import { Module } from '@nestjs/common';
import { CosmeticsModule } from '../cosmetics/cosmetics.module.js';
import { RoomsModule } from '../rooms/rooms.module.js';
import { CommandsService } from './commands.service.js';
import { ConnectionsModule } from './connections.module.js';
import { GameGateway } from './gateway.js';

@Module({ imports: [RoomsModule, CosmeticsModule, ConnectionsModule], providers: [CommandsService, GameGateway] })
export class WebsocketModule {}
