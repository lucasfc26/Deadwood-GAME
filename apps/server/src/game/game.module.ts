import { Module } from '@nestjs/common';
import { ENGINE, realEngine } from './engine.js';
import { GameService } from './game.service.js';
import { MatchRecorderService } from './match-recorder.service.js';

@Module({ providers: [{ provide: ENGINE, useValue: realEngine }, GameService, MatchRecorderService], exports: [GameService, MatchRecorderService] })
export class GameModule {}
