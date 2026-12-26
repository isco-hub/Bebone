import { Controller, Get, Put, Req, Body, ForbiddenException, ConflictException, BadRequestException, HttpCode, HttpStatus } from '@nestjs/common';
import type { Request } from 'express';
import { DbService } from '../db/db.service.js';
import { checkStateMutation } from '../permissions.js';
import { requireAuth } from '../auth/session.js';
import { validateStatePayload } from '../validation.js';

@Controller('api/v1/state')
export class StateController {
  constructor(private readonly db: DbService) {}

  @Get()
  async getState(@Req() req: Request) {
    const auth = await requireAuth(this.db, req);
    const state = await this.db.getState();
    const session = { name: auth.user.name, role: auth.user.role, branch: auth.user.branch, email: auth.user.email, mfa: false, signedInAt: auth.signedInAt };
    return { data: { ...state.data, session }, version: state.version };
  }

  @Put()
  @HttpCode(HttpStatus.OK)
  async putState(@Req() req: Request, @Body() body: unknown) {
    const auth = await requireAuth(this.db, req);
    let payload;
    try {
      payload = validateStatePayload(body);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Invalid state payload');
    }
    const current = await this.db.getState();
    const permission = checkStateMutation(auth.user.role, current.data, payload.data);
    if (!permission.ok) throw new ForbiddenException(`Role not permitted to change: ${permission.forbidden.join(', ')}`);
    const result = await this.db.saveState(payload.data, payload.version);
    if (result.conflict) throw new ConflictException({ error: 'State changed on another device', version: result.version });
    return { ok: true, version: result.version };
  }
}
