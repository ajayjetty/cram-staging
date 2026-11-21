import { useState, useEffect, useCallback } from "react";

/** Where Sign out lands: the login screen. */
export const SIGNED_OUT_TO = "/signin";

export type AuthUser = {
  id: number;
  email: string;
  name: string | null;
  role: "user" | "admin";
  isSuperAdmin: boolean;
  subscriptionStatus: "active" | "cancelled" | "trialing" | "past_due";
  trialEndsAt: number | null; // UTC ms timestamp
};

type AuthState = {
  user: AuthUser | null;
  loading: boolean;
  error: Error | null;
  isAuthenticated: boolean;
};

let _cachedUser: AuthUser | null | undefined = undefined; // undefined = not yet fetched

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    user: _cachedUser ?? null,
    loading: _cachedUser === undefined,
    error: null,
    isAuthenticated: !!_cachedUser,
  });

  const fetchMe = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { credentials: "include" });
      const data = await res.json();
      // Normalize isSuperAdmin to boolean (DB may return 0/1)
      const user: AuthUser | null = data
        ? { ...data, isSuperAdmin: !!data.isSuperAdmin }
        : null;
      _cachedUser = user;
      setState({ user, loading: false, error: null, isAuthenticated: !!user });
    } catch (err) {
      _cachedUser = null;
      setState({ user: null, loading: false, error: err as Error, isAuthenticated: false });
    }
  }, []);

  useEffect(() => {
    if (_cachedUser === undefined) {
      fetchMe();
    } else {
      setState({
        user: _cachedUser,
        loading: false,
        error: null,
        isAuthenticated: !!_cachedUser,
      });
    }
  }, [fetchMe]);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } finally {
      _cachedUser = null;
      setState({ user: null, loading: false, error: null, isAuthenticated: false });
      // SIGN OUT GOES TO THE LOGIN SCREEN (Bug 221). It cleared the login and stayed on the same
      // screen, so it looked like nothing had happened until a refresh. A full page load, not a
      // route change, so nothing kept in memory (the user, a query's answers, an open chat)
      // survives into the next login. Every Sign out button calls this, so every one lands there.
      if (typeof window !== "undefined") window.location.assign(SIGNED_OUT_TO);
    }
  }, []);

  const refetch = useCallback(() => {
    _cachedUser = undefined;
    setState(s => ({ ...s, loading: true }));
    fetchMe();
  }, [fetchMe]);

  return { ...state, logout, refetch };
}
