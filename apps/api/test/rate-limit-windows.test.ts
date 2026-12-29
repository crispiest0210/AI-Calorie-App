/** The per-user fixed-window limiter (spec 2.12), driven by a fake clock. */
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/errors';
import { LIMITS, RateLimiter } from '../src/rate-limit';

function limiterAt(start = 1_000_000) {
  let now = start;
  const limiter = new RateLimiter(() => now);
  return { limiter, advance: (ms: number) => (now += ms) };
}

function rejection(fn: () => void): ApiError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return e as ApiError;
  }
  throw new Error('expected the limiter to reject');
}

describe('RateLimiter', () => {
  it('allows exactly the limit, then rejects with 429 and a retry-after', () => {
    const { limiter, advance } = limiterAt();
    for (let i = 0; i < LIMITS.barcode.limit; i++) limiter.check('u1', 'barcode');
    advance(10_000);

    const err = rejection(() => limiter.check('u1', 'barcode'));
    expect(err.code).toBe('rate_limited');
    expect(err.status).toBe(429);
    expect(err.headers['retry-after']).toBe('50');
    expect(err.detail).toBe('limit of 30 per minute reached');
  });

  it('never advertises a retry-after below one second', () => {
    const { limiter, advance } = limiterAt();
    for (let i = 0; i < LIMITS.barcode.limit; i++) limiter.check('u1', 'barcode');
    advance(LIMITS.barcode.windowMs - 1);

    expect(rejection(() => limiter.check('u1', 'barcode')).headers['retry-after']).toBe('1');
  });

  it('starts a fresh window once the old one has elapsed', () => {
    const { limiter, advance } = limiterAt();
    for (let i = 0; i < LIMITS.barcode.limit; i++) limiter.check('u1', 'barcode');
    advance(LIMITS.barcode.windowMs);

    expect(() => limiter.check('u1', 'barcode')).not.toThrow();
  });

  it('counts each user and each bucket separately', () => {
    const { limiter } = limiterAt();
    for (let i = 0; i < LIMITS.barcode.limit; i++) limiter.check('u1', 'barcode');

    expect(() => limiter.check('u2', 'barcode')).not.toThrow();
    expect(() => limiter.check('u1', 'search')).not.toThrow();
  });

  it('drops expired windows once the map is large, but keeps live ones', () => {
    const { limiter, advance } = limiterAt();
    for (let i = 0; i < 1000; i++) limiter.check(`old-${i}`, 'search');
    advance(LIMITS.search.windowMs / 2);
    limiter.check('live', 'search');
    advance(LIMITS.search.windowMs / 2 + 1);
    const windows = (limiter as unknown as { windows: Map<string, unknown> }).windows;
    expect(windows.size).toBe(1001);
    limiter.check('new', 'search');
    expect([...windows.keys()].sort()).toEqual(['search:live', 'search:new']);
  });

  it('words the 429 message in seconds for a window that is not a minute', () => {
    const limits = LIMITS as unknown as Record<string, { limit: number; windowMs: number }>;
    const saved = { ...limits.barcode! };
    limits.barcode!.windowMs = 10_000;
    try {
      const { limiter } = limiterAt();
      for (let i = 0; i < LIMITS.barcode.limit; i++) limiter.check('u1', 'barcode');
      expect(rejection(() => limiter.check('u1', 'barcode')).detail).toBe('limit of 30 per 10 seconds reached');
    } finally {
      Object.assign(limits.barcode!, saved);
    }
  });
});
