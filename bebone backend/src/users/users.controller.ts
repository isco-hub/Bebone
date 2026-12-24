import { Controller, Get, Post, Patch, Param, Req, Body, UnauthorizedException, ForbiddenException, BadRequestException, NotFoundException } from '@nestjs/common';
import { Request } from 'express';
import { DbService } from '../db/db.service';
import { isAdminRole } from '../permissions';
import { SESSION_COOKIE } from '../constants';

@Controller('api/v1/users')
export class UsersController {
  constructor(private readonly db: DbService) {}

  private async getAuth(req: Request) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return null;
    return this.db.getSessionUser(token);
  }

  @Get()
  async listUsers(@Req() req: Request) {
    const auth = await this.getAuth(req);
    if (!auth) throw new UnauthorizedException();
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    return { users: await this.db.listUsers() };
  }

  @Post()
  async createUser(@Req() req: Request, @Body() body: any) {
    const auth = await this.getAuth(req);
    if (!auth) throw new UnauthorizedException();
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    try {
      const user = await this.db.createUser({
        name: String(body.name || ''), email: String(body.email || ''),
        password: String(body.password || ''), role: String(body.role || 'Field Officer'),
        branch: String(body.branch || 'Lira HQ'),
      });
      return { user };
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Unable to create user');
    }
  }

  @Patch(':id/status')
  async setUserStatus(@Req() req: Request, @Param('id') id: string, @Body() body: { status: string }) {
    const auth = await this.getAuth(req);
    if (!auth) throw new UnauthorizedException();
    // only GM/Executive/Finance/Admin can change user status
    if (!isAdminRole(auth.user.role)) throw new ForbiddenException();
    // prevent self-deactivation
    if (auth.user.id === id) throw new BadRequestException('You cannot change your own account status.');
    const status = body.status === 'Active' ? 'Active' : 'Inactive';
    try {
      const user = await this.db.setUserStatus(id, status);
      return { user };
    } catch (e) {
      if (e instanceof Error && e.message === 'User not found') throw new NotFoundException('User not found');
      throw new BadRequestException(e instanceof Error ? e.message : 'Unable to update user status');
    }
  }
}
