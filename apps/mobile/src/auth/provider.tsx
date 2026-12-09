/**
 * Session state. Local mode — no account at all — is a first-class state, not
 * an error: everything except sync works without signing in (spec 2.9).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { clearSession, isExpired, loadSession, refreshSession, saveSession, type Session } from './session';

interface SessionContextValue {
  session: Session | null;
  loading: boolean;
  signIn: (session: Session) => Promise<void>;
  signOut: () => Promise<void>;
  /** Refreshes on the way out if the access token is about to expire. */
  getAccessToken: () => Promise<string | null>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // An unreadable keychain must not leave the app loading forever: fall
    // back to local mode (signed out), as if nothing were stored.
    void loadSession()
      .catch(() => null)
      .then((stored) => {
        setSession(stored);
        setLoading(false);
      });
  }, []);

  const signIn = useCallback(async (next: Session) => {
    try {
      await saveSession(next);
    } catch {
      // The sign-in already succeeded; an unwritable keychain only means the
      // session won't survive a restart. Keep it in memory.
    }
    setSession(next);
  }, []);

  const signOut = useCallback(async () => {
    // Signing out must always take effect: an unwritable keychain can't be
    // allowed to leave the user signed in (or reject from a fire-and-forget
    // button press).
    try {
      await clearSession();
    } catch {
      // The in-memory session is dropped below regardless.
    }
    setSession(null);
  }, []);

  const getAccessToken = useCallback(async () => {
    if (session === null) return null;
    if (!isExpired(session)) return session.accessToken;
    const refreshed = await refreshSession(session);
    if (refreshed === 'unavailable') return null; // offline: stay signed in, retry next call
    if (refreshed === null) {
      await signOut();
      return null;
    }
    setSession(refreshed);
    return refreshed.accessToken;
  }, [session, signOut]);

  const value = useMemo(
    () => ({ session, loading, signIn, signOut, getAccessToken }),
    [session, loading, signIn, signOut, getAccessToken],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (context === null) throw new Error('useSession must be used inside SessionProvider');
  return context;
}
