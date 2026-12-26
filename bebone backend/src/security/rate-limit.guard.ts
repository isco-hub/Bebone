import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';

type Bucket = { count: number; resetAt: number };

export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  private lastSweep = 0;

  constructor(private readonly limit: number, private readonly windowMs: number) {}

  check(key: string, now = Date.now()): { allowed: boolean; retryAfter: number } {
    if (now - this.lastSweep > this.windowMs) {
      for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
      this.lastSweep = now;
    }
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfter: 0 };
    }
    if (bucket.count >= this.limit) {
      return { allowed: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
    }
    bucket.count++;
    return { allowed: true, retryAfter: 0 };
  }
}

const LIMITS: Record<string, RateLimiter> = {
  setup: new RateLimiter(5, 60_000),
  login: new RateLimiter(10, 60_000),
  refresh: new RateLimiter(30, 60_000),
  default: new RateLimiter(30, 60_000),
};

@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const route = (req.route?.path || req.path || 'default').replace(/^\/+/, '');
    const limiter = LIMITS[route] ?? LIMITS.default;
    const key = `${route}:${req.ip || 'unknown'}`;
    const result = limiter.check(key);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfter));
      throw new HttpException('Too many requests, please try again later', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
