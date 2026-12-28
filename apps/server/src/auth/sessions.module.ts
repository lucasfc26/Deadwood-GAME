import { Global, Module } from '@nestjs/common';
import { AuthGuard } from './auth.guard.js';
import { SessionsService } from './sessions.service.js';
import { ThrottleService } from './throttle.service.js';

/** Global because every protected controller needs the guard. */
@Global()
@Module({ providers: [SessionsService, ThrottleService, AuthGuard], exports: [SessionsService, ThrottleService, AuthGuard] })
export class SessionsModule {}
