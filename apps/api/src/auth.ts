/**
 * Supabase Auth issues HS256 JWTs signed with the project's JWT secret, so
 * verification needs no network call. The subject claim is the user id every
 * row-level policy is written against.
 */
import { jwtVerify, SignJWT } from 'jose';
import { ApiError } from './errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** HS256 wants a key at least as long as its 256-bit digest; Supabase's generated secrets are longer. */
export const MIN_JWT_SECRET_BYTES = 32;

/** Boot-time check: a short or blank secret is a misconfiguration, never something to verify against. */
export function assertJwtSecret(secret: string): string {
  if (new TextEncoder().encode(secret).length < MIN_JWT_SECRET_BYTES) {
    throw new Error(`SUPABASE_JWT_SECRET must be at least ${MIN_JWT_SECRET_BYTES} bytes`);
  }
  return secret;
}

/** Supabase stamps every signed-in user's access token with this audience; anon and service tokens carry other roles. */
export const SUPABASE_USER_AUDIENCE = 'authenticated';

/**
 * Deployment auth config: pins the audience so a non-user token is refused, and
 * the issuer too when SUPABASE_JWT_ISSUER is set (`https://<project>.supabase.co/auth/v1`).
 */
export function authConfigFromEnv(env: Record<string, string | undefined>): AuthConfig {
  const issuer = env.SUPABASE_JWT_ISSUER;
  return {
    jwtSecret: assertJwtSecret(env.SUPABASE_JWT_SECRET ?? ''),
    audience: SUPABASE_USER_AUDIENCE,
    ...(issuer ? { issuer } : {}),
  };
}

export interface AuthConfig {
  jwtSecret: string;
  /** Rejects tokens issued for another project. */
  issuer?: string;
  audience?: string;
}

export interface AuthenticatedUser {
  id: string;
  /**
   * When the user last actually signed in (epoch seconds), used by the "recent
   * re-auth" rule on account deletion (4.2). A token refresh renews `iat` but
   * keeps the `amr` sign-in timestamps, so those win when Supabase supplies them.
   */
  authenticatedAt: number;
}

/** Latest sign-in timestamp in a Supabase `amr` claim, or undefined when there is none. */
function lastSignIn(amr: unknown): number | undefined {
  if (!Array.isArray(amr)) return undefined;
  const times = amr.flatMap((entry) =>
    typeof entry === 'object' && entry !== null && typeof (entry as { timestamp?: unknown }).timestamp === 'number'
      ? [(entry as { timestamp: number }).timestamp]
      : [],
  );
  return times.length === 0 ? undefined : Math.max(...times);
}

export async function verifyToken(token: string, config: AuthConfig): Promise<AuthenticatedUser> {
  // An empty secret would let anyone forge a token, so refuse to verify at all.
  if (config.jwtSecret === '') throw new ApiError('unauthorized', 'token is invalid or expired');
  const key = new TextEncoder().encode(config.jwtSecret);
  try {
    const { payload } = await jwtVerify(token, key, {
      // Supabase signs HS256; pin it so no other HMAC variant is ever accepted.
      algorithms: ['HS256'],
      // A token that never expires is not one Supabase issues.
      requiredClaims: ['exp'],
      ...(config.issuer === undefined ? {} : { issuer: config.issuer }),
      ...(config.audience === undefined ? {} : { audience: config.audience }),
    });
    if (typeof payload.sub !== 'string' || payload.sub === '') {
      throw new ApiError('unauthorized', 'token has no subject');
    }
    // Every row-level policy casts the subject to a uuid; a non-uuid subject would surface as a database error.
    if (!UUID.test(payload.sub)) throw new ApiError('unauthorized', 'token subject is not a user id');
    return { id: payload.sub, authenticatedAt: lastSignIn(payload.amr) ?? (typeof payload.iat === 'number' ? payload.iat : 0) };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('unauthorized', 'token is invalid or expired');
  }
}

export function bearerToken(header: string | undefined): string {
  if (header === undefined || !header.toLowerCase().startsWith('bearer ')) {
    throw new ApiError('unauthorized', 'expected an Authorization: Bearer header');
  }
  const token = header.slice(7).trim();
  if (token === '') throw new ApiError('unauthorized', 'expected an Authorization: Bearer header');
  return token;
}

/** Test and local-development helper; production tokens come from Supabase. */
export async function signTestToken(
  userId: string,
  config: AuthConfig,
  issuedAt = Math.floor(Date.now() / 1000),
  claims: Record<string, unknown> = {},
): Promise<string> {
  return new SignJWT({ sub: userId, ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(issuedAt)
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(config.jwtSecret));
}
