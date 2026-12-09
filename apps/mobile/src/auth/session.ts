/**
 * Tokens live in the device keychain, never in the database or in app state
 * that gets persisted (spec 2.9, MASVS L1). The access token is short-lived;
 * the refresh token is exchanged for a new one when it expires.
 */
import * as SecureStore from 'expo-secure-store';
import { config } from '../config';

const KEY = 'nt.session';

export interface Session {
  accessToken: string;
  refreshToken: string;
  /** Epoch seconds. */
  expiresAt: number;
  userId: string;
  email: string | null;
}

function isSession(value: unknown): value is Session {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.accessToken === 'string' &&
    typeof s.refreshToken === 'string' &&
    typeof s.expiresAt === 'number' &&
    Number.isFinite(s.expiresAt) &&
    typeof s.userId === 'string' &&
    (s.email === null || typeof s.email === 'string')
  );
}

export async function loadSession(): Promise<Session | null> {
  const raw = await SecureStore.getItemAsync(KEY);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isSession(parsed)) return parsed;
  } catch {
    // Unparseable; discarded below.
  }
  try {
    await SecureStore.deleteItemAsync(KEY);
  } catch {
    // An unclearable bad entry is still just "no session"; it is retried next load.
  }
  return null;
}

export async function saveSession(session: Session): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(session), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}

/** Refreshed a minute early, so a request never starts with a dying token. */
const REFRESH_MARGIN_SECONDS = 60;

export function isExpired(session: Session, now = Date.now()): boolean {
  return session.expiresAt - REFRESH_MARGIN_SECONDS <= now / 1000;
}

/**
 * A refreshed Session; `null` when the server rejected the refresh token (the
 * session is over); `'unavailable'` when it could not be tried or answered
 * (offline, server error, unreadable reply), so the stored session is still
 * worth keeping.
 */
export type RefreshResult = Session | null | 'unavailable';

export async function refreshSession(session: Session): Promise<RefreshResult> {
  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: config.supabaseAnonKey },
    body: JSON.stringify({ refresh_token: session.refreshToken }),
  }).catch(() => null);

  if (response === null) return 'unavailable';
  if (!response.ok) {
    // 5xx, 408 and 429 are the server's or network's trouble, not a verdict on the token.
    const transient = response.status >= 500 || response.status === 408 || response.status === 429;
    return transient ? 'unavailable' : null;
  }
  const body = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
    user?: { id: string; email?: string | null };
  } | null;
  // A 200 with an unreadable or incomplete body must not become a saved session.
  if (
    body === null ||
    typeof body.access_token !== 'string' ||
    typeof body.refresh_token !== 'string' ||
    typeof body.expires_in !== 'number'
  ) {
    return 'unavailable';
  }
  const next: Session = {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Math.floor(Date.now() / 1000) + body.expires_in,
    userId: body.user?.id ?? session.userId,
    email: body.user?.email ?? session.email,
  };
  try {
    await saveSession(next);
  } catch {
    // The server has already rotated the refresh token, so dropping `next`
    // would sign the user out over an unwritable keychain. Use it in memory.
  }
  return next;
}
