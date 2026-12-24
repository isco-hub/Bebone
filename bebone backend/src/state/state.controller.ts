import { Controller, Get, Put, Req, Body, UnauthorizedException, ForbiddenException, ConflictException, BadRequestException, HttpCode, HttpStatus } from '@nestjs/common';
import { Request } from 'express';
import { DbService } from '../db/db.service';
import { emptyDB, type DB } from '../schema';
import { checkStateMutation } from '../permissions';
import { SESSION_COOKIE } from '../constants';

@Controller('api/v1/state')
export class StateController {
  constructor(private readonly db: DbService) {}

  private async getAuth(req: Request) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return null;
    return this.db.getSessionUser(token);
  }

  @Get()
  async getState(@Req() req: Request) {
    const auth = await this.getAuth(req);
    if (!auth) throw new UnauthorizedException();
    const state = await this.db.getState();
    const session = { name: auth.user.name, role: auth.user.role, branch: auth.user.branch, email: auth.user.email, mfa: false, signedInAt: auth.signedInAt };
    return { data: { ...state.data, session }, version: state.version };
  }

  @Put()
  @HttpCode(HttpStatus.OK)
  async putState(@Req() req: Request, @Body() body: any) {
    const auth = await this.getAuth(req);
    if (!auth) throw new UnauthorizedException();
    if (!body || typeof body.data !== 'object' || typeof body.version !== 'number') throw new BadRequestException('Invalid state payload');
    const base = emptyDB();
    const data: DB = { ...base, ...(body.data as Partial<DB>), session: null, settings: { ...base.settings, ...((body.data as Partial<DB>).settings || {}) } };
    const current = await this.db.getState();
    const permission = checkStateMutation(auth.user.role, current.data, data);
    if (!permission.ok) throw new ForbiddenException(`Role not permitted to change: ${permission.forbidden.join(', ')}`);
    const result = await this.db.saveState(data, body.version);
    if (result.conflict) throw new ConflictException({ error: 'State changed on another device', version: result.version });
    return { ok: true, version: result.version };
  }
}
