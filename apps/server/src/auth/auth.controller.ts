import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { GuestBody, LoginBody, PlatformLoginBody, RegisterBody, type AuthEntry, type AuthResponse } from '@deadwood/protocol';
import type { CookieOptions, Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { CONFIG, type AppConfig } from '../common/config.js';
import { sha256 } from '../common/crypto.js';
import { AppError } from '../common/errors.js';
import { ZodPipe } from '../common/http.js';
import { CosmeticsService } from '../cosmetics/cosmetics.service.js';
import type { UserRecord } from '../persistence/store.js';
import { AuthGuard, CurrentSession, SESSION_COOKIE, sessionToken } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { SessionsService, type Session } from './sessions.service.js';
import { ThrottleService } from './throttle.service.js';

const MINUTE = 60;

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(ThrottleService) private readonly throttle: ThrottleService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(CosmeticsService) private readonly cosmetics: CosmeticsService,
  ) {}

  private get cookie(): CookieOptions {
    return { httpOnly: true, sameSite: 'lax', secure: this.config.cookieSecure, path: this.config.publicPath };
  }
  private refuseWhenStoreOnly(): void {
    if (this.config.platformRequired) throw new AppError(403, 'auth.platform_only');
  }
  private async signIn(req: Request, res: Response, user: UserRecord, platformSessionId?: string): Promise<AuthResponse> {
    // A new identity always gets a new session, and the one it replaces dies (no session fixation).
    const previous = await this.sessions.resolve(sessionToken(req));
    if (previous) await this.sessions.destroy(previous);
    const { token, session } = await this.sessions.create(user.id, platformSessionId);
    res.cookie(SESSION_COOKIE, token, { ...this.cookie, maxAge: this.config.sessionTtlSeconds * 1000 });
    return { user: this.accounts.toMe(user), socketToken: await this.sessions.issueSocketToken(session) };
  }

  @Get('entry')
  entry(): AuthEntry {
    const { platform, platformRequired } = this.config;
    return { storeUrl: platformRequired && platform ? new URL(platform.apiUrl).origin : null };
  }

  @Post('register')
  @HttpCode(200)
  async register(
    @Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(RegisterBody)) body: RegisterBody,
  ): Promise<AuthResponse> {
    this.refuseWhenStoreOnly();
    await this.throttle.hit('register', req.ip ?? '', 10, 10 * MINUTE);
    const user = await this.auth.register(body, await this.sessions.resolve(sessionToken(req)));
    return this.signIn(req, res, user);
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(LoginBody)) body: LoginBody,
  ): Promise<AuthResponse> {
    this.refuseWhenStoreOnly();
    await this.throttle.hit('login-ip', req.ip ?? '', 20, MINUTE);
    // Per account as well, against guessing from many addresses.
    await this.throttle.hit('login-user', sha256(body.username.toLowerCase()), 10, 5 * MINUTE);
    return this.signIn(req, res, await this.auth.login(body));
  }

  @Post('guest')
  @HttpCode(200)
  async guest(
    @Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(GuestBody)) body: GuestBody,
  ): Promise<AuthResponse> {
    this.refuseWhenStoreOnly();
    await this.throttle.hit('guest', req.ip ?? '', 30, MINUTE);
    return this.signIn(req, res, await this.auth.guest(body));
  }

  @Post('platform')
  @HttpCode(200)
  async platform(
    @Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(PlatformLoginBody)) body: PlatformLoginBody,
  ): Promise<AuthResponse> {
    await this.throttle.hit('platform', req.ip ?? '', 30, MINUTE);
    const { user, platformSessionId } = await this.auth.platformLogin(body.launchToken);
    await this.cosmetics.refresh(user.id);
    return this.signIn(req, res, await this.accounts.user(user.id), platformSessionId);
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ ok: true }> {
    const session = await this.sessions.resolve(sessionToken(req));
    if (session) await this.sessions.destroy(session);
    res.clearCookie(SESSION_COOKIE, this.cookie);
    return { ok: true };
  }

  @Get('session')
  @UseGuards(AuthGuard)
  async session(@CurrentSession() session: Session): Promise<AuthResponse> {
    await this.cosmetics.refresh(session.userId);
    const me = await this.accounts.me(session.userId);
    await this.sessions.extend(session);
    return { user: me, socketToken: await this.sessions.issueSocketToken(session) };
  }
}
