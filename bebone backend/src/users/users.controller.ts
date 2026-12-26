import { Controller, Get, Post, Patch, Param, Req, Body, ForbiddenException, BadRequestException, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { DbService } from '../db/db.service.js';
import { isAdminRole } from '../permissions.js';
import { requireAuth } from '../auth/session.js';
import { validateStatusInput, validateUserInput } from '../validation.js';

@Controller('api/v1/users')
export class UsersController {
  constructor(private readonly db: DbService) {}

  @Get()
  async listUsers(@Req() req: Request) {
    const auth = await requireAuth(this.db, req);
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    return { users: await this.db.listUsers() };
  }

  @Post()
  async createUser(@Req() req: Request, @Body() body: unknown) {
    const auth = await requireAuth(this.db, req);
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    let input;
    try {
      input = validateUserInput(body);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Invalid user payload');
    }
    try {
      const user = await this.db.createUser(input);
      return { user };
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Unable to create user');
    }
  }

  @Patch(':id/status')
  async setUserStatus(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const auth = await requireAuth(this.db, req);
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    if (auth.user.id === id) throw new BadRequestException('You cannot change your own account status.');
    let status;
    try {
      status = validateStatusInput(body);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Invalid status');
    }
    try {
      const user = await this.db.setUserStatus(id, status);
      return { user };
    } catch (e) {
      if (e instanceof Error && e.message === 'User not found') throw new NotFoundException('User not found');
      throw new BadRequestException(e instanceof Error ? e.message : 'Unable to update user status');
    }
  }
}
