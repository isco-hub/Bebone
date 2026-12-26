import { Controller, Post, Req, ForbiddenException } from '@nestjs/common';
import type { Request } from 'express';
import { DbService } from '../db/db.service.js';
import { isAdminRole } from '../permissions.js';
import { requireAuth } from '../auth/session.js';

@Controller('api/v1/admin')
export class AdminController {
  constructor(private readonly db: DbService) {}

  @Post('reset')
  async reset(@Req() req: Request) {
    const auth = await requireAuth(this.db, req);
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    const result = await this.db.resetOperationalState(auth.user.name);
    if (result.conflict) return { ok: false, version: result.version };
    return { ok: true, version: result.version };
  }
}
