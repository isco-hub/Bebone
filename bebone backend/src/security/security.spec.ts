import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { isAllowedOrigin } from '../config.js';
import { RateLimiter } from './rate-limit.guard.js';
import { SameOriginGuard } from './same-origin.guard.js';

describe('origin policy', () => {
  it('allows localhost origins by default', () => {
    delete process.env.CORS_ORIGIN;
    expect(isAllowedOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedOrigin('https://evil.example')).toBe(false);
    expect(isAllowedOrigin(undefined)).toBe(true);
  });

  it('uses configured CORS_ORIGIN list', () => {
    process.env.CORS_ORIGIN = 'https://bebone.example, http://localhost:3000';
    expect(isAllowedOrigin('https://bebone.example')).toBe(true);
    expect(isAllowedOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedOrigin('https://other.example')).toBe(false);
    delete process.env.CORS_ORIGIN;
  });

  it('blocks cross-site mutations via SameOriginGuard', () => {
    process.env.CORS_ORIGIN = 'http://localhost:3000';
    const guard = new SameOriginGuard();
    const ctx = (headers: Record<string, string>, method = 'PUT') => ({
      switchToHttp: () => ({ getRequest: () => ({ method, headers }) }),
    }) as never;
    expect(guard.canActivate(ctx({ origin: 'http://localhost:3000' }))).toBe(true);
    expect(() => guard.canActivate(ctx({ origin: 'https://evil.example' }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx({ 'sec-fetch-site': 'cross-site' }))).toThrow(ForbiddenException);
    expect(guard.canActivate(ctx({ origin: 'https://evil.example' }, 'GET'))).toBe(true);
    delete process.env.CORS_ORIGIN;
  });
});

describe('RateLimiter', () => {
  it('enforces the window limit and computes retry-after', () => {
    const limiter = new RateLimiter(2, 60_000);
    expect(limiter.check('ip', 1000)).toEqual({ allowed: true, retryAfter: 0 });
    expect(limiter.check('ip', 2000)).toEqual({ allowed: true, retryAfter: 0 });
    expect(limiter.check('ip', 3000)).toEqual({ allowed: false, retryAfter: 58 });
    expect(limiter.check('other', 3000).allowed).toBe(true);
    expect(limiter.check('ip', 62_000).allowed).toBe(true);
  });
});
