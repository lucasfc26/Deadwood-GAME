import { createParamDecorator, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AppError } from '../common/errors.js';
import { SessionsService, type Session } from './sessions.service.js';

export const SESSION_COOKIE = 'dw_session';

type AuthedRequest = Request & { session?: Session };

export function sessionToken(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const cookie = cookies?.[SESSION_COOKIE];
  if (typeof cookie === 'string' && cookie) return cookie;
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(SessionsService) private readonly sessions: SessionsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const session = await this.sessions.resolve(sessionToken(req));
    if (!session) throw new AppError(401, 'error.unauthorized');
    req.session = session;
    return true;
  }
}

/** The session resolved by AuthGuard. */
export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext): Session => {
  const { session } = context.switchToHttp().getRequest<AuthedRequest>();
  if (!session) throw new Error('CurrentSession used without AuthGuard');
  return session;
});
