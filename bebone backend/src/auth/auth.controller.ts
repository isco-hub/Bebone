import { Controller, Post, Get, Req, Res, Body, HttpCode, HttpStatus, UseGuards, UnauthorizedException, ConflictException, BadRequestException } from '@nestjs/common';
import { Request, Response } from 'express';
import { DbService } from '../db/db.service.js';
import { SESSION_COOKIE, REFRESH_COOKIE } from '../constants.js';
import { AuthRateLimitGuard } from '../security/rate-limit.guard.js';
import { requireAuth } from './session.js';
import { validateCredentials, validateUserInput } from '../validation.js';

function accessOpts(expires: Date) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', expires, path: '/' };
}
function refreshOpts(expires: Date) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', expires, path: '/api/v1/auth/refresh' };
}

@Controller('api/v1/auth')
@UseGuards(AuthRateLimitGuard)
export class AuthController {
  constructor(private readonly db: DbService) {}

  private setTokenCookies(res: Response, token: string, refreshToken: string, expiresAt: string, refreshExpiresAt: string) {
    res.cookie(SESSION_COOKIE, token, accessOpts(new Date(expiresAt)));
    res.cookie(REFRESH_COOKIE, refreshToken, refreshOpts(new Date(refreshExpiresAt)));
  }

  private clearTokenCookies(res: Response) {
    res.cookie(SESSION_COOKIE, '', accessOpts(new Date(0)));
    res.cookie(REFRESH_COOKIE, '', refreshOpts(new Date(0)));
  }

  @Post('setup')
  async setup(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    if (await this.db.userCount() > 0) throw new ConflictException('Setup already completed');
    let input;
    try {
      input = validateUserInput(body, 'GM / Executive');
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Invalid setup payload');
    }
    try {
      const user = await this.db.createUser(input);
      const session = await this.db.createSession(user.id);
      this.setTokenCookies(res, session.token, session.refreshToken, session.expiresAt, session.refreshExpiresAt);
      return { user };
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Setup failed');
    }
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    let input;
    try {
      input = validateCredentials(body);
    } catch {
      throw new UnauthorizedException('Invalid email or password');
    }
    const user = await this.db.verifyCredentials(input.email, input.password);
    if (!user) throw new UnauthorizedException('Invalid email or password');
    const session = await this.db.createSession(user.id);
    this.setTokenCookies(res, session.token, session.refreshToken, session.expiresAt, session.refreshExpiresAt);
    return { user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    if (!refreshToken) throw new UnauthorizedException();
    const result = await this.db.rotateSession(refreshToken);
    if (!result) {
      this.clearTokenCookies(res);
      throw new UnauthorizedException('Session expired, please log in again');
    }
    this.setTokenCookies(res, result.token, result.refreshToken, result.expiresAt, result.refreshExpiresAt);
    return { user: result.user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[SESSION_COOKIE];
    const refreshToken = req.cookies?.[REFRESH_COOKIE];
    if (token) await this.db.deleteSession(token);
    else if (refreshToken) await this.db.deleteSessionByRefresh(refreshToken);
    this.clearTokenCookies(res);
    return { ok: true };
  }

  @Get('me')
  async me(@Req() req: Request) {
    const auth = await requireAuth(this.db, req);
    return { user: auth.user, signedInAt: auth.signedInAt };
  }
}
