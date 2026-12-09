/**
 * Supabase Auth over its REST endpoints. A one-time code by email needs no
 * native configuration, so it works in Expo Go; Sign in with Apple and Google
 * are the same flow with a provider token and need a development build.
 */
import { config } from '../config';
import { saveSession, type Session } from './session';

interface OtpVerifyResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: { id: string; email: string | null };
}

export class AuthError extends Error {}

async function authFetch(path: string, body: unknown): Promise<Response> {
  const response = await fetch(`${config.supabaseUrl}/auth/v1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: config.supabaseAnonKey },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (response === null) throw new AuthError('No connection. You can keep logging without an account.');
  return response;
}

const UNAVAILABLE = 'Sign-in is unavailable right now. Please try again in a moment.';

function isTransient(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

/** Sends the six-digit code. */
export async function requestEmailCode(email: string): Promise<void> {
  const response = await authFetch('/otp', { email, create_user: true });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { msg?: string; error_description?: string } | null;
    const serverMessage = body?.msg ?? body?.error_description;
    if (serverMessage) throw new AuthError(serverMessage);
    // Without a reason from the server, a 5xx/408/429 is its trouble, not a rejected email.
    throw new AuthError(isTransient(response.status) ? UNAVAILABLE : 'That email was not accepted.');
  }
}

export async function verifyEmailCode(email: string, token: string): Promise<Session> {
  const response = await authFetch('/verify', { email, token, type: 'email' });
  if (!response.ok) {
    // The service's trouble; blaming the code would send the user retyping a good one.
    if (isTransient(response.status)) throw new AuthError(UNAVAILABLE);
    throw new AuthError('That code did not match. Check it and try again.');
  }

  const body = (await response.json().catch(() => null)) as Partial<OtpVerifyResponse> | null;
  // A 200 with an unreadable or incomplete body must not become a saved session.
  if (
    body === null ||
    typeof body.access_token !== 'string' ||
    typeof body.refresh_token !== 'string' ||
    typeof body.expires_in !== 'number' ||
    typeof body.user?.id !== 'string'
  ) {
    throw new AuthError('Sign-in failed. Please try again.');
  }
  const session: Session = {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Math.floor(Date.now() / 1000) + body.expires_in,
    userId: body.user.id,
    email: body.user.email ?? null,
  };
  try {
    await saveSession(session);
  } catch {
    // The one-time code is spent, so failing here would strand a valid sign-in.
    // The provider retries the save and keeps the session in memory regardless.
  }
  return session;
}
