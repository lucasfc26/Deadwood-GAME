import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import type { RoomSummary } from '@deadwood/protocol';
import { AuthGuard } from '../auth/auth.guard.js';
import { RoomsService } from './rooms.service.js';

@Controller('rooms')
@UseGuards(AuthGuard)
export class RoomsController {
  constructor(@Inject(RoomsService) private readonly rooms: RoomsService) {}

  @Get()
  list(): RoomSummary[] {
    return this.rooms.list();
  }
}
