import { isMockApiMode } from "@/lib/env";
import type { AuthTokens, AuthUser } from "./types";

export interface AuthSession {
  user: AuthUser;
  tokens: AuthTokens;
}

type AuthSyncMessage =
  | { type: "SESSION_UPDATED"; session: AuthSession }
  | { type: "TOKENS_UPDATED"; tokens: AuthTokens }
  | { type: "SESSION_CLEARED" }
  | { type: "REQUEST_SESSION" };

type SessionListener = (session: AuthSession | null) => void;

const SESSION_STORAGE_KEY = "web_ielts_dev_session";
const USER_META_STORAGE_KEY = "web_ielts_user_meta";
const AUTH_SYNC_CHANNEL_NAME = "web_ielts_auth_sync";
const ROLE_PRESENCE_COOKIE = "web_ielts_role";

let memorySession: AuthSession | null = null;
let memoryTokens: AuthTokens | null = null;
let activeChannel: BroadcastChannel | null = null;
let activeChannelCtor: typeof BroadcastChannel | null = null;
const sessionListeners = new Set<SessionListener>();

function normalizeInMemoryTokens(tokens: AuthTokens | null): AuthTokens | null {
  if (!tokens) {
    return null;
  }
  const keepRefreshInMemory = isMockApiMode();
  return {
    accessToken: tokens.accessToken,
    ...(keepRefreshInMemory && tokens.refreshToken !== undefined
      ? { refreshToken: tokens.refreshToken }
      : {}),
    ...(tokens.expiresIn !== undefined ? { expiresIn: tokens.expiresIn } : {}),
  };
}

function toBroadcastTokens(tokens: AuthTokens): AuthTokens {
  if (isMockApiMode()) {
    return tokens;
  }
  return {
    accessToken: tokens.accessToken,
    ...(tokens.expiresIn !== undefined ? { expiresIn: tokens.expiresIn } : {}),
  };
}

function writeRolePresenceCookie(session: AuthSession | null): void {
  if (typeof document === "undefined") {
    return;
  }
  try {
    const secureFlag =
      typeof window !== "undefined" && window.location?.protocol === "https:"
        ? "; Secure"
        : "";
    if (session) {
      const roles = session.user.roles.length > 0 ? session.user.roles : ["student"];
      document.cookie = `${ROLE_PRESENCE_COOKIE}=${encodeURIComponent(roles.join(","))}; Path=/; Max-Age=604800; SameSite=Lax${secureFlag}`;
    } else {
      document.cookie = `${ROLE_PRESENCE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secureFlag}`;
    }
  } catch {
    // Ignore cookie write failures in restricted sandboxes
  }
}

function persistToSessionStorage(session: AuthSession | null): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (!session) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      window.sessionStorage.removeItem(USER_META_STORAGE_KEY);
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      window.localStorage.removeItem(USER_META_STORAGE_KEY);
      return;
    }

    if (isMockApiMode()) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      window.sessionStorage.removeItem(USER_META_STORAGE_KEY);
    } else {
      // Live mode hardening: NEVER write accessToken or refreshToken into Web Storage!
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      window.sessionStorage.setItem(
        USER_META_STORAGE_KEY,
        JSON.stringify({ user: session.user }),
      );
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function notifyListeners(session: AuthSession | null): void {
  for (const listener of sessionListeners) {
    try {
      listener(session);
    } catch {
      // Isolate listener errors
    }
  }
}

function handleIncomingSyncMessage(event: MessageEvent<unknown>): void {
  const payload = event.data as Partial<AuthSyncMessage> | null;
  if (!payload || typeof payload !== "object" || typeof payload.type !== "string") {
    return;
  }

  if (payload.type === "SESSION_UPDATED" && payload.session) {
    const normalizedTokens = normalizeInMemoryTokens(payload.session.tokens);
    if (!normalizedTokens) {
      return;
    }
    const nextSession: AuthSession = {
      user: payload.session.user,
      tokens: normalizedTokens,
    };
    memorySession = nextSession;
    memoryTokens = normalizedTokens;
    persistToSessionStorage(nextSession);
    writeRolePresenceCookie(nextSession);
    notifyListeners(nextSession);
    return;
  }

  if (payload.type === "TOKENS_UPDATED" && payload.tokens) {
    const normalizedTokens = normalizeInMemoryTokens(payload.tokens);
    memoryTokens = normalizedTokens;
    if (memorySession && normalizedTokens) {
      memorySession = { user: memorySession.user, tokens: normalizedTokens };
      persistToSessionStorage(memorySession);
      notifyListeners(memorySession);
    }
    return;
  }

  if (payload.type === "SESSION_CLEARED") {
    memorySession = null;
    memoryTokens = null;
    persistToSessionStorage(null);
    writeRolePresenceCookie(null);
    notifyListeners(null);
    return;
  }

  if (payload.type === "REQUEST_SESSION") {
    const existing = memorySession ?? tokenStore.getSession();
    if (existing && existing.tokens.accessToken) {
      broadcastMessage({
        type: "SESSION_UPDATED",
        session: {
          user: existing.user,
          tokens: toBroadcastTokens(existing.tokens),
        },
      });
    }
  }
}

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (activeChannel && activeChannelCtor === BroadcastChannel) {
    return activeChannel;
  }
  try {
    activeChannel?.close();
  } catch {
    // Ignore closing previous channel
  }
  try {
    const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
    channel.addEventListener("message", handleIncomingSyncMessage as EventListener);
    (channel as BroadcastChannel & { unref?: () => void }).unref?.();
    activeChannel = channel;
    activeChannelCtor = BroadcastChannel;
    return channel;
  } catch {
    activeChannel = null;
    activeChannelCtor = null;
    return null;
  }
}

function broadcastMessage(message: AuthSyncMessage): void {
  const channel = getBroadcastChannel();
  if (!channel) {
    return;
  }
  try {
    channel.postMessage(message);
  } catch {
    // Ignore structured clone / closed channel errors
  }
}

export const tokenStore = {
  getSession(): AuthSession | null {
    getBroadcastChannel();
    if (memorySession) {
      return memorySession;
    }
    if (typeof window === "undefined" || !isMockApiMode()) {
      return null;
    }
    try {
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AuthSession;
      if (!parsed?.tokens?.accessToken) {
        return null;
      }
      memorySession = parsed;
      memoryTokens = parsed.tokens;
      return memorySession;
    } catch {
      return null;
    }
  },

  getAccessToken(): string | null {
    return memoryTokens?.accessToken ?? this.getSession()?.tokens.accessToken ?? null;
  },

  getRefreshToken(): string | null {
    if (!isMockApiMode()) {
      return null;
    }
    return memoryTokens?.refreshToken ?? this.getSession()?.tokens.refreshToken ?? null;
  },

  setTokens(tokens: AuthTokens | null): void {
    const normalized = normalizeInMemoryTokens(tokens);
    memoryTokens = normalized;
    if (memorySession && normalized) {
      this.setSession({ user: memorySession.user, tokens: normalized });
      return;
    }
    if (normalized) {
      broadcastMessage({ type: "TOKENS_UPDATED", tokens: toBroadcastTokens(normalized) });
    }
  },

  setSession(session: AuthSession | null): void {
    const normalizedTokens = session ? normalizeInMemoryTokens(session.tokens) : null;
    const normalizedSession: AuthSession | null =
      session && normalizedTokens ? { user: session.user, tokens: normalizedTokens } : null;

    memorySession = normalizedSession;
    memoryTokens = normalizedTokens;
    persistToSessionStorage(normalizedSession);
    writeRolePresenceCookie(normalizedSession);
    if (normalizedSession) {
      broadcastMessage({
        type: "SESSION_UPDATED",
        session: {
          user: normalizedSession.user,
          tokens: toBroadcastTokens(normalizedSession.tokens),
        },
      });
    } else {
      broadcastMessage({ type: "SESSION_CLEARED" });
    }
    notifyListeners(normalizedSession);
  },

  clear(): void {
    this.setSession(null);
  },

  hasSessionPresenceCookie(): boolean {
    if (typeof document === "undefined") {
      return false;
    }
    return /(?:^|;\s*)web_ielts_role=[^;]+/.test(document.cookie);
  },

  subscribe(listener: SessionListener): () => void {
    getBroadcastChannel();
    sessionListeners.add(listener);
    return () => {
      sessionListeners.delete(listener);
    };
  },

  requestPeerSessionSync(timeoutMs = 60): Promise<AuthSession | null> {
    const channel = getBroadcastChannel();
    if (!channel) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      let settled = false;
      const unsubscribe = this.subscribe((session) => {
        if (settled || !session) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(session);
      });
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        unsubscribe();
        resolve(memorySession);
      }, timeoutMs);
      broadcastMessage({ type: "REQUEST_SESSION" });
    });
  },
};
