"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { attemptTokenRefresh, refreshDelayMs, resetRefreshState, setUnauthorizedHandler } from "@/lib/api/client";
import { authApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/error";
import { tokenStore } from "@/lib/api/token-store";
import type { AuthUser, LoginRequest } from "@/lib/api/types";
import { isMockApiMode } from "@/lib/env";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  isLoggingOut?: boolean;
  recovery?: { waitSeconds: number; retry: () => void };
  login: (payload: LoginRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<AuthUser | null>;
  updateUser?: (patch: Partial<AuthUser>) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [logoutFromPath, setLogoutFromPath] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionUnavailable || status !== "loading") return;
    const interval = setInterval(() => setWaitSeconds(Math.ceil(refreshDelayMs() / 1000)), 1000);
    return () => clearInterval(interval);
  }, [sessionUnavailable, status]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      tokenStore.clear();
      queryClient.clear();
      setUser(null);
      setStatus("unauthenticated");
    });

    return () => {
      setUnauthorizedHandler(null);
    };
  }, [queryClient]);

  useEffect(() => {
    return tokenStore.subscribe((syncedSession) => {
      resetRefreshState();
      setSessionUnavailable(false);
      if (syncedSession) {
        setUser(syncedSession.user);
        setStatus("authenticated");
      } else {
        queryClient.clear();
        setUser(null);
        setStatus("unauthenticated");
      }
    });
  }, [queryClient]);

  useEffect(() => {
    if (status !== "loading") return;
    let cancelled = false;
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function retrySession() {
      if (cancelled) return;
      const wait = refreshDelayMs();
      if (retries >= 3 || wait > 5000) {
        setWaitSeconds(Math.ceil(wait / 1000));
        setSessionUnavailable(true);
        if (retries < 3 && wait <= 2147483647) {
          retries++;
          timer = setTimeout(() => {
            setSessionUnavailable(false);
            void bootstrapSession();
          }, wait);
        }
        return;
      }
      timer = setTimeout(() => void bootstrapSession(), Math.max(wait, 1000 * 2 ** retries++));
    }

    async function bootstrapSession() {
      let existingToken = tokenStore.getAccessToken();
      let existingRefreshToken = tokenStore.getRefreshToken();
      const hasPresenceCookie = tokenStore.hasSessionPresenceCookie();

      if (!existingToken && !existingRefreshToken && hasPresenceCookie) {
        const synced = await tokenStore.requestPeerSessionSync();
        if (cancelled) return;
        if (synced) {
          existingToken = synced.tokens.accessToken;
          existingRefreshToken = synced.tokens.refreshToken ?? null;
        }

        if (!existingToken && !isMockApiMode()) {
          const refreshedAccess = await attemptTokenRefresh(null);
          if (cancelled) return;
          if (!refreshedAccess) {
            if (tokenStore.hasSessionPresenceCookie()) return retrySession();
            setUser(null);
            setStatus("unauthenticated");
            return;
          }
          existingToken = refreshedAccess;
          existingRefreshToken = tokenStore.getRefreshToken();
        }
      }

      // If no session tokens exist at all, immediately mark as unauthenticated without network calls
      if (!existingToken && !existingRefreshToken) {
        if (!cancelled) {
          if (hasPresenceCookie && isMockApiMode()) {
            tokenStore.clear();
          }
          setUser(null);
          setStatus("unauthenticated");
        }
        return;
      }

      if (isMockApiMode() && !existingToken) {
        await Promise.resolve();
        if (!cancelled) {
          setUser(null);
          setStatus("unauthenticated");
        }
        return;
      }

      try {
        // If we have an existing access token, verify it with /auth/me
        // If expired, client.ts automatically attempts refresh via existingRefreshToken or HttpOnly cookie
        const verifiedUser = await authApi.me();
        if (cancelled) return;
        const resolvedAccessToken = tokenStore.getAccessToken() ?? existingToken ?? "";
        const resolvedRefreshToken =
          tokenStore.getRefreshToken() ?? existingRefreshToken ?? undefined;
        if (resolvedAccessToken) {
          tokenStore.setSession({
            user: verifiedUser,
            tokens: {
              accessToken: resolvedAccessToken,
              ...(resolvedRefreshToken ? { refreshToken: resolvedRefreshToken } : {}),
            },
          });
        }
        setUser(verifiedUser);
        setStatus("authenticated");
      } catch (error) {
        if (cancelled) return;
        if (
          isMockApiMode() ||
          (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403))
        ) {
          tokenStore.clear();
        } else {
          return retrySession();
        }
        setUser(null);
        setStatus("unauthenticated");
      }
    }

    // Always try a peer session first. The client enforces Retry-After before any refresh.
    void bootstrapSession();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bootstrapAttempt, status]);

  const login = useCallback(
    async (payload: LoginRequest): Promise<AuthUser> => {
      const response = await authApi.login(payload);
      setLogoutFromPath(null);
      queryClient.clear();
      tokenStore.setSession({
        user: response.user,
        tokens: response.tokens,
      });
      setUser(response.user);
      setStatus("authenticated");
      return response.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    setLogoutFromPath(pathname);
    try {
      if (tokenStore.getAccessToken() || tokenStore.hasSessionPresenceCookie()) {
        await authApi.logout();
      }
    } catch {
      // Clear local session regardless of remote revocation network errors
    } finally {
      tokenStore.clear();
      queryClient.clear();
      setUser(null);
      setStatus("unauthenticated");
      router.replace("/login");
    }
  }, [pathname, queryClient, router]);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const verifiedUser = await authApi.me();
      const accessToken = tokenStore.getAccessToken();
      if (accessToken) {
        tokenStore.setSession({
          user: verifiedUser,
          tokens: {
            accessToken,
            refreshToken: tokenStore.getRefreshToken() ?? undefined,
          },
        });
      }
      setUser(verifiedUser);
      setStatus("authenticated");
      return verifiedUser;
    } catch (error) {
      if (
        isMockApiMode() ||
        (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403))
      ) {
        tokenStore.clear();
        setUser(null);
        setStatus("unauthenticated");
      }
      return null;
    }
  }, []);

  const updateUser = useCallback((patch: Partial<AuthUser>) => {
    setUser((prev) => {
      if (!prev) return prev;
      const nextUser: AuthUser = { ...prev, ...patch };
      const accessToken = tokenStore.getAccessToken();
      if (accessToken) {
        tokenStore.setSession({
          user: nextUser,
          tokens: {
            accessToken,
            refreshToken: tokenStore.getRefreshToken() ?? undefined,
          },
        });
      }
      return nextUser;
    });
  }, []);

  const isLoggingOut = logoutFromPath !== null && pathname === logoutFromPath;

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      isLoggingOut,
      recovery: sessionUnavailable && status === "loading" ? {
        waitSeconds,
        retry: () => {
          setSessionUnavailable(false);
          setBootstrapAttempt((n) => n + 1);
        },
      } : undefined,
      login,
      logout,
      refreshUser,
      updateUser,
    }),
    [status, user, isLoggingOut, sessionUnavailable, waitSeconds, login, logout, refreshUser, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return ctx;
}

