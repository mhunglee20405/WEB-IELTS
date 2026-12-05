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
const AUTH_SYNC_CHANNEL_NAME = "web_ielts_auth_sync";
const ROLE_PRESENCE_COOKIE = "web_ielts_role";

let memorySession: AuthSession | null = null;
let memoryTokens: AuthTokens | null = null;
let activeChannel: BroadcastChannel | null = null;
let activeChannelCtor: typeof BroadcastChannel | null = null;
const sessionListeners = new Set<SessionListener>();

function writeRolePresenceCookie(session: AuthSession | null): void {
  if (typeof document === "undefined") {
    return;
  }
  try {
    if (session) {
      const role = session.user.roles[0] ?? "student";
      document.cookie = `${ROLE_PRESENCE_COOKIE}=${encodeURIComponent(role)}; Path=/; SameSite=Lax`;
    } else {
      document.cookie = `${ROLE_PRESENCE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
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
    if (session) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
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
    memorySession = payload.session;
    memoryTokens = payload.session.tokens;
    persistToSessionStorage(payload.session);
    writeRolePresenceCookie(payload.session);
    notifyListeners(payload.session);
    return;
  }

  if (payload.type === "TOKENS_UPDATED" && payload.tokens) {
    memoryTokens = payload.tokens;
    if (memorySession) {
      memorySession = { user: memorySession.user, tokens: payload.tokens };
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
    if (existing) {
      broadcastMessage({ type: "SESSION_UPDATED", session: existing });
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
    if (typeof window === "undefined") {
      return null;
    }
    try {
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      memorySession = JSON.parse(raw) as AuthSession;
      memoryTokens = memorySession.tokens;
      return memorySession;
    } catch {
      return null;
    }
  },

  getAccessToken(): string | null {
    return memoryTokens?.accessToken ?? this.getSession()?.tokens.accessToken ?? null;
  },

  getRefreshToken(): string | null {
    return memoryTokens?.refreshToken ?? this.getSession()?.tokens.refreshToken ?? null;
  },

  setTokens(tokens: AuthTokens | null): void {
    memoryTokens = tokens;
    if (memorySession && tokens) {
      this.setSession({ user: memorySession.user, tokens });
      return;
    }
    if (tokens) {
      broadcastMessage({ type: "TOKENS_UPDATED", tokens });
    }
  },

  setSession(session: AuthSession | null): void {
    memorySession = session;
    memoryTokens = session?.tokens ?? null;
    persistToSessionStorage(session);
    writeRolePresenceCookie(session);
    if (session) {
      broadcastMessage({ type: "SESSION_UPDATED", session });
    } else {
      broadcastMessage({ type: "SESSION_CLEARED" });
    }
    notifyListeners(session);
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
