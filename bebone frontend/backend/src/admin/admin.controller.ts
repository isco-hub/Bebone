import { Controller, Post, Req, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Request } from 'express';
import { DbService } from '../db/db.service';
import { isAdminRole } from '../permissions';

const SESSION_COOKIE = 'bebone_session';

@Controller('api/v1/admin')
export class AdminController {
  constructor(private readonly db: DbService) {}

  @Post('reset')
  async reset(@Req() req: Request) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException();
    const auth = await this.db.getSessionUser(token);
    if (!auth) throw new UnauthorizedException();
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    const result = await this.db.resetOperationalState();
    return { ok: true, version: result.version };
  }
}
