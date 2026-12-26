import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { isAllowedOrigin } from '../config.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class SameOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!MUTATING.has(req.method)) return true;
    const origin = req.headers.origin || req.headers.referer;
    if (origin && !isAllowedOrigin(origin)) throw new ForbiddenException('Origin not allowed');
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new ForbiddenException('Cross-site request not allowed');
    return true;
  }
}
