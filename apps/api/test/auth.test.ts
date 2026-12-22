import { createHmac } from 'node:crypto';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { assertJwtSecret, authConfigFromEnv, bearerToken, signTestToken, verifyToken, type AuthConfig } from '../src/auth';
import { ApiError } from '../src/errors';

const CONFIG: AuthConfig = { jwtSecret: 'unit-test-secret-unit-test-secret' };

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('expected the promise to reject');
}

const U1 = '11111111-1111-4111-8111-111111111111';

describe('verifyToken', () => {
  it('returns the subject and the issued-at of a valid token with no amr claim', async () => {
    const token = await signTestToken(U1, CONFIG, 1_700_000_000);
    // The helper's 1h expiry is relative to now, so only iat is pinned.
    await expect(verifyToken(token, CONFIG)).resolves.toEqual({ id: U1, authenticatedAt: 1_700_000_000 });
  });

  it('uses the latest amr sign-in time, so a token refresh does not look like a fresh sign-in', async () => {
    const amr = [{ method: 'otp', timestamp: 1_699_000_000 }, { method: 'password', timestamp: 1_699_500_000 }];
    const token = await signTestToken(U1, CONFIG, 1_700_000_000, { amr });
    await expect(verifyToken(token, CONFIG)).resolves.toEqual({ id: U1, authenticatedAt: 1_699_500_000 });
  });

  it('ignores a malformed amr claim and falls back to iat', async () => {
    const token = await signTestToken(U1, CONFIG, 1_700_000_000, { amr: ['password', { method: 'x' }] });
    await expect(verifyToken(token, CONFIG)).resolves.toEqual({ id: U1, authenticatedAt: 1_700_000_000 });
  });

  it('rejects a token signed with another secret', async () => {
    const token = await signTestToken(U1, { jwtSecret: 'another-secret-another-secret-00' });
    expect((await rejection(verifyToken(token, CONFIG))).code).toBe('unauthorized');
  });

  it('rejects an expired token', async () => {
    const key = new TextEncoder().encode(CONFIG.jwtSecret);
    const token = await new SignJWT({ sub: U1 })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(key);
    expect((await rejection(verifyToken(token, CONFIG))).code).toBe('unauthorized');
  });

  it('rejects a token without a subject', async () => {
    const key = new TextEncoder().encode(CONFIG.jwtSecret);
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(key);
    const error = await rejection(verifyToken(token, CONFIG));
    expect(error.code).toBe('unauthorized');
    expect(error.message).toBe('token has no subject');
  });

  it('enforces the issuer and audience when configured', async () => {
    const key = new TextEncoder().encode(CONFIG.jwtSecret);
    const token = await new SignJWT({ sub: U1 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('project-a')
      .setAudience('authenticated')
      .setExpirationTime('1h')
      .sign(key);
    await expect(verifyToken(token, { ...CONFIG, issuer: 'project-a', audience: 'authenticated' })).resolves.toMatchObject({ id: U1 });
    expect((await rejection(verifyToken(token, { ...CONFIG, issuer: 'project-b' }))).code).toBe('unauthorized');
    expect((await rejection(verifyToken(token, { ...CONFIG, audience: 'anon' }))).code).toBe('unauthorized');
  });

  it('rejects a token whose subject is not a uuid', async () => {
    const token = await signTestToken('not-a-uuid', CONFIG);
    const error = await rejection(verifyToken(token, CONFIG));
    expect(error.code).toBe('unauthorized');
    expect(error.message).toBe('token subject is not a user id');
  });

  it('rejects garbage', async () => {
    expect((await rejection(verifyToken('not-a-jwt', CONFIG))).code).toBe('unauthorized');
  });

  it('rejects a token with no expiry', async () => {
    const token = await new SignJWT({ sub: U1 })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(CONFIG.jwtSecret));
    expect((await rejection(verifyToken(token, CONFIG))).code).toBe('unauthorized');
  });

  it('rejects a token forged with an empty HMAC key when the configured secret is empty', async () => {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: U1, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
    const signature = createHmac('sha256', '').update(body).digest('base64url');
    expect((await rejection(verifyToken(`${body}.${signature}`, { jwtSecret: '' }))).code).toBe('unauthorized');
  });

  it('rejects a token signed with an HMAC algorithm other than HS256', async () => {
    const token = await new SignJWT({ sub: U1 })
      .setProtectedHeader({ alg: 'HS512' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(CONFIG.jwtSecret));
    expect((await rejection(verifyToken(token, CONFIG))).code).toBe('unauthorized');
  });

  it('rejects an unsigned alg:none token carrying a valid-looking payload', async () => {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: U1, exp })}.`;
    expect((await rejection(verifyToken(token, CONFIG))).code).toBe('unauthorized');
  });
});

describe('bearerToken', () => {
  it('extracts the token case-insensitively and trims it', () => {
    expect(bearerToken('Bearer abc.def')).toBe('abc.def');
    expect(bearerToken('bearer   abc.def  ')).toBe('abc.def');
  });

  it('rejects a missing or non-bearer header', () => {
    expect(() => bearerToken(undefined)).toThrow(ApiError);
    expect(() => bearerToken('Basic abc')).toThrow(ApiError);
    expect(() => bearerToken('')).toThrow(ApiError);
    expect(() => bearerToken('Bearer   ')).toThrow(ApiError);
  });
});

describe('assertJwtSecret', () => {
  it('returns a secret of at least 32 bytes', () => {
    expect(assertJwtSecret(CONFIG.jwtSecret)).toBe(CONFIG.jwtSecret);
  });

  it('refuses a blank or short secret', () => {
    expect(() => assertJwtSecret('')).toThrow(/at least 32 bytes/);
    expect(() => assertJwtSecret('x'.repeat(31))).toThrow(/at least 32 bytes/);
  });
});

describe('authConfigFromEnv', () => {
  const SECRET = CONFIG.jwtSecret;

  it('pins the authenticated audience and leaves the issuer open when none is set', () => {
    expect(authConfigFromEnv({ SUPABASE_JWT_SECRET: SECRET })).toEqual({ jwtSecret: SECRET, audience: 'authenticated' });
    expect(authConfigFromEnv({ SUPABASE_JWT_SECRET: SECRET, SUPABASE_JWT_ISSUER: '' })).not.toHaveProperty('issuer');
  });

  it('pins the issuer when SUPABASE_JWT_ISSUER is set', () => {
    expect(authConfigFromEnv({ SUPABASE_JWT_SECRET: SECRET, SUPABASE_JWT_ISSUER: 'https://p.supabase.co/auth/v1' })).toMatchObject({
      issuer: 'https://p.supabase.co/auth/v1',
    });
  });

  it('refuses a missing or short secret', () => {
    expect(() => authConfigFromEnv({})).toThrow(/at least 32 bytes/);
  });

  it('rejects an anon-role token under the deployment config', async () => {
    const key = new TextEncoder().encode(SECRET);
    const anon = await new SignJWT({ sub: U1 }).setProtectedHeader({ alg: 'HS256' }).setAudience('anon').setExpirationTime('1h').sign(key);
    expect((await rejection(verifyToken(anon, authConfigFromEnv({ SUPABASE_JWT_SECRET: SECRET })))).code).toBe('unauthorized');
  });
});
