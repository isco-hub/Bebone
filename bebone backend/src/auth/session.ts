import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { SESSION_COOKIE } from '../constants.js';
import { DbService } from '../db/db.service.js';

export async function requireAuth(db: DbService, req: Request) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) throw new UnauthorizedException();
  const auth = await db.getSessionUser(token);
  if (!auth) throw new UnauthorizedException();
  return auth;
}
