import { Controller, Post, Get, Req, Res, Body, HttpCode, HttpStatus, UnauthorizedException, ConflictException, BadRequestException } from '@nestjs/common';
import { Request, Response } from 'express';
import { DbService } from '../db/db.service';

const SESSION_COOKIE = 'bebone_session';
const REFRESH_COOKIE = 'bebone_refresh';

function accessOpts(expires: Date) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', expires, path: '/' };
}
function refreshOpts(expires: Date) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', expires, path: '/api/v1/auth/refresh' };
}

@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly db: DbService) {}

  private setTokenCookies(res: Response, token: string, refreshToken: string, expiresAt: string, refreshExpiresAt: string) {
    res.cookie(SESSION_COOKIE, token, accessOpts(new Date(expiresAt)));
    res.cookie(REFRESH_COOKIE, refreshToken, refreshOpts(new Date(refreshExpiresAt)));
  }

  @Post('setup')
  async setup(@Body() body: any, @Res({ passthrough: true }) res: Response) {
    if (await this.db.userCount() > 0) throw new ConflictException('Setup already completed');
    try {
      const user = await this.db.createUser({
        name: String(body.name || ''), email: String(body.email || ''),
        password: String(body.password || ''), role: String(body.role || 'GM / Executive'),
        branch: String(body.branch || 'Lira HQ'),
      });
      const session = await this.db.createSession(user.id);
      this.setTokenCookies(res, session.token, session.refreshToken, session.expiresAt, session.refreshExpiresAt);
      return { user };
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Setup failed');
    }
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() body: any, @Res({ passthrough: true }) res: Response) {
    const user = await this.db.verifyCredentials(String(body.email || ''), String(body.password || ''));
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
      res.cookie(SESSION_COOKIE, '', accessOpts(new Date(0)));
      res.cookie(REFRESH_COOKIE, '', refreshOpts(new Date(0)));
      throw new UnauthorizedException('Session expired, please log in again');
    }
    this.setTokenCookies(res, result.token, result.refreshToken, result.expiresAt, result.refreshExpiresAt);
    return { user: result.user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) await this.db.deleteSession(token);
    res.cookie(SESSION_COOKIE, '', accessOpts(new Date(0)));
    res.cookie(REFRESH_COOKIE, '', refreshOpts(new Date(0)));
    return { ok: true };
  }

  @Get('me')
  async me(@Req() req: Request) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException();
    const auth = await this.db.getSessionUser(token);
    if (!auth) throw new UnauthorizedException();
    return { user: auth.user, signedInAt: auth.signedInAt };
  }
}
