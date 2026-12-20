import { env, isMockApiMode } from "@/lib/env";
import { ApiError, normalizeApiError, type ApiErrorPayload } from "./error";
import { tokenStore } from "./token-store";
import type { AuthTokens } from "./types";

export interface ApiRequestOptions<TBody = unknown> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  body?: TBody;
  headers?: Record<string, string>;
  idempotencyKey?: string;
  skipAuth?: boolean;
  signal?: AbortSignal;
}

type UnauthorizedHandler = () => void;

let onUnauthorizedHandler: UnauthorizedHandler | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorizedHandler = handler;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  try {
    const json = (await response.json()) as Partial<ApiErrorPayload> & {
      correlationId?: string;
      errors?: unknown;
    };
    const rawMsg = json.message;
    const message = Array.isArray(rawMsg)
      ? rawMsg.join("; ")
      : typeof rawMsg === "string"
        ? rawMsg
        : response.statusText ?? "Yêu cầu thất bại.";

    return new ApiError({
      statusCode: json.statusCode ?? response.status,
      code: json.code ?? `HTTP_${response.status}`,
      message,
      requestId: json.requestId ?? json.correlationId,
      timestamp: json.timestamp,
      details: json.details ?? json.errors,
    });
  } catch {
    return new ApiError({
      statusCode: response.status,
      code: `HTTP_${response.status}`,
      message: response.statusText || "Yêu cầu thất bại.",
      timestamp: new Date().toISOString(),
    });
  }
}

// Only the retry deadline is shared. Session credentials remain in memory or HttpOnly cookies.
const RETRY_KEY = "web_ielts_refresh_retry_at";
let refreshRetryAt = 0;
let sessionGeneration = 0;

function setRetryDeadline(until: number) {
  refreshRetryAt = until;
  try {
    if (until) window.localStorage.setItem(RETRY_KEY, String(until));
    else window.localStorage.removeItem(RETRY_KEY);
  } catch {
    // Storage may be blocked. The per-tab deadline still applies.
  }
}

export function resetRefreshState() {
  setRetryDeadline(0);
  sessionGeneration++;
}

export function refreshDelayMs() {
  let deadline = refreshRetryAt;
  try {
    const shared = Number(window.localStorage.getItem(RETRY_KEY));
    if (Number.isFinite(shared)) deadline = Math.max(deadline, shared);
  } catch {
    // Use the in-memory deadline.
  }
  return Math.max(0, deadline - Date.now());
}

export async function attemptTokenRefresh(
  usedAccessToken: string | null = null,
): Promise<string | null> {
  const latestAccessToken = tokenStore.getAccessToken();
  if (latestAccessToken && latestAccessToken !== usedAccessToken) {
    return latestAccessToken;
  }

  if (refreshInFlight) {
    return refreshInFlight;
  }

  if (refreshDelayMs() > 0) return null;
  const generation = sessionGeneration;
  const currentRefreshToken = tokenStore.getRefreshToken();
  const hasRefreshCapability = Boolean(
    currentRefreshToken ||
      tokenStore.hasSessionPresenceCookie() ||
      usedAccessToken ||
      latestAccessToken,
  );
  if (!hasRefreshCapability) {
    return null;
  }

  refreshInFlight = (async () => {
    const runLockedTokenRefresh = async (): Promise<string | null> => {
      const currentAccess = tokenStore.getAccessToken();
      if (currentAccess && currentAccess !== usedAccessToken) {
        return currentAccess;
      }

      if (generation !== sessionGeneration || refreshDelayMs() > 0) return null;
      const activeRefreshToken = tokenStore.getRefreshToken();
      const hasPresenceCookie = tokenStore.hasSessionPresenceCookie();
      if (!activeRefreshToken && !hasPresenceCookie && !usedAccessToken && !currentAccess) {
        return null;
      }
      const existingSession = tokenStore.getSession();
      const didConcurrentPeerRotate = (): boolean => {
        if (isMockApiMode() && activeRefreshToken !== null) {
          return tokenStore.getRefreshToken() !== activeRefreshToken;
        }
        const latestAcc = tokenStore.getAccessToken();
        return Boolean(latestAcc && latestAcc !== currentAccess);
      };

      try {
        const refreshBody =
          isMockApiMode() && activeRefreshToken
            ? { refreshToken: activeRefreshToken }
            : {};
        const response = await fetch(buildUrl("/auth/refresh"), {
          signal: AbortSignal.timeout(12000),
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(refreshBody),
          credentials: "include",
        });

        if (generation !== sessionGeneration) return tokenStore.getAccessToken();
        if (!response.ok) {
          if (didConcurrentPeerRotate()) {
            return tokenStore.getAccessToken();
          }
          const retryAfter = response.headers.get("Retry-After");
          if (retryAfter && response.status !== 401 && response.status !== 403) {
            const until = /^\d+$/.test(retryAfter)
              ? Date.now() + Number(retryAfter) * 1000
              : Date.parse(retryAfter);
            if (Number.isFinite(until)) setRetryDeadline(until);
          }
          if (response.status === 401 || response.status === 403) {
            tokenStore.clear();
            onUnauthorizedHandler?.();
          }
          return null;
        }

        const raw = await response.json();
        const tokens = (raw && typeof raw === "object" && "data" in raw ? raw.data : raw) as AuthTokens;
        if (generation !== sessionGeneration || didConcurrentPeerRotate()) return tokenStore.getAccessToken();
        setRetryDeadline(0);
        if (existingSession) {
          tokenStore.setSession({ user: existingSession.user, tokens });
        } else {
          tokenStore.setTokens(tokens);
        }
        return tokens.accessToken;
      } catch {
        if (didConcurrentPeerRotate()) {
          return tokenStore.getAccessToken();
        }
        return null;
      }
    };

    try {
      const locksApi =
        typeof navigator !== "undefined" &&
        "locks" in navigator &&
        navigator.locks &&
        typeof navigator.locks.request === "function"
          ? navigator.locks
          : null;
      if (locksApi) {
        return await locksApi.request("web_ielts_auth_refresh", runLockedTokenRefresh);
      }
      return await runLockedTokenRefresh();
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function getConfiguredApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_BASE_URL || env.NEXT_PUBLIC_API_BASE_URL).trim();
}

function getConfiguredMediaUploadOrigin(): string {
  const raw = (
    process.env.NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN ??
    env.NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN ??
    ""
  ).trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) {
    try {
      return new URL(raw).origin;
    } catch {
      return raw.replace(/\/+$/, "");
    }
  }
  return raw.replace(/\/+$/, "");
}

function buildUrl(path: string): string {
  const base = getConfiguredApiBaseUrl().replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

const LOOPBACK_MEDIA_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"]);

function isInternalOrMismatchedLoopbackMediaHost(hostname: string, apiBase: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower.endsWith(".internal") ||
    lower.endsWith(".local") ||
    lower.endsWith(".svc") ||
    lower.endsWith(".cluster.local")
  ) {
    return true;
  }
  if (!lower.includes(".") && !LOOPBACK_MEDIA_HOSTS.has(lower)) {
    return true;
  }
  if (LOOPBACK_MEDIA_HOSTS.has(lower)) {
    if (!/^https?:\/\//i.test(apiBase)) {
      return true;
    }
    try {
      const baseHost = new URL(apiBase).hostname.toLowerCase();
      return !LOOPBACK_MEDIA_HOSTS.has(baseHost);
    } catch {
      return true;
    }
  }
  return false;
}

function normalizeInternalMediaPath(trimmed: string, apiBase: string): string {
  if (!/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.pathname.startsWith("/api/v1/media/") || parsed.pathname.startsWith("/api/media/")) &&
      isInternalOrMismatchedLoopbackMediaHost(parsed.hostname, apiBase)
    ) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

/**
 * Resolves relative `/api/...` media stream URLs against the Backend API origin
 * when `NEXT_PUBLIC_API_BASE_URL` is an absolute `http(s)://` URL, and normalizes
 * internal container / loopback `/api/v1/media/...` URLs to the public API path.
 */
export function resolveBackendMediaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  const apiBase = getConfiguredApiBaseUrl();
  const normalized = normalizeInternalMediaPath(trimmed, apiBase);
  if (normalized.startsWith("/api/")) {
    if (/^https?:\/\//i.test(apiBase)) {
      try {
        const apiOrigin = new URL(apiBase).origin;
        return `${apiOrigin}${normalized}`;
      } catch {
        return normalized;
      }
    }
    return normalized;
  }
  return normalized;
}

/**
 * Resolves binary `PUT` upload URLs directly against `NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN`
 * when configured so large audio/image uploads bypass reverse-proxy body size limits,
 * preserving query string parameters (`?expires=...&sig=...`).
 */
export function resolveDirectUploadUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  const uploadOrigin = getConfiguredMediaUploadOrigin();
  if (uploadOrigin) {
    if (trimmed.startsWith("/api/")) {
      const parsed = new URL(trimmed, "http://localhost");
      return `${uploadOrigin}${parsed.pathname}${parsed.search}`;
    }
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.pathname.startsWith("/api/")) {
          return `${uploadOrigin}${parsed.pathname}${parsed.search}`;
        }
      } catch {
        return trimmed;
      }
    }
  }

  return resolveBackendMediaUrl(trimmed);
}

export async function apiRequest<TResponse, TBody = unknown>(
  options: ApiRequestOptions<TBody>,
): Promise<TResponse> {
  const method = options.method ?? "GET";
  const requestHeaders: Record<string, string> = {
    ...(options.headers ?? {}),
  };

  if (options.idempotencyKey) {
    requestHeaders["Idempotency-Key"] = options.idempotencyKey;
  }

  let usedAccessToken = options.skipAuth ? null : tokenStore.getAccessToken();
  if (usedAccessToken) {
    requestHeaders.Authorization = `Bearer ${usedAccessToken}`;
  }

  if (process.env.NEXT_PUBLIC_API_MODE !== "live" && isMockApiMode()) {
    const { dispatchMockRequest } = await import("./mocks/router");
    return dispatchMockRequest<TResponse>({
      method,
      path: options.path,
      body: options.body,
      headers: requestHeaders,
      accessToken: usedAccessToken,
    });
  }

  const requestBody: unknown = options.body;
  const isJsonBody = requestBody !== undefined && !(requestBody instanceof FormData);
  if (isJsonBody) {
    requestHeaders["Content-Type"] = "application/json";
  }

  const maxAttempts = method === "GET" ? 2 : 1;
  let hasRetriedRefresh = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(buildUrl(options.path), {
        method,
        headers: requestHeaders,
        body:
          requestBody === undefined
            ? undefined
            : requestBody instanceof FormData
              ? requestBody
              : JSON.stringify(requestBody),
        credentials: "include",
        signal: options.signal,
      });

      if (response.status === 401 && !options.skipAuth && !hasRetriedRefresh) {
        hasRetriedRefresh = true;
        const newAccessToken = await attemptTokenRefresh(usedAccessToken);
        if (newAccessToken) {
          usedAccessToken = newAccessToken;
          requestHeaders.Authorization = `Bearer ${newAccessToken}`;
          attempt -= 1;
          continue;
        }
        if (tokenStore.hasSessionPresenceCookie() || tokenStore.getRefreshToken()) {
          throw new ApiError({
            statusCode: 503, code: "SESSION_TEMPORARILY_UNAVAILABLE",
            message: "Chưa thể xác thực phiên. Vui lòng thử lại.",
          });
        }
      }

      if (!response.ok) {
        const apiError = await parseErrorResponse(response);
        if (method === "GET" && apiError.isRetryable && attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
          continue;
        }
        throw apiError;
      }

      if (response.status === 204) {
        return undefined as TResponse;
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const payload = await response.json();
        if (
          payload !== null &&
          typeof payload === "object" &&
          "statusCode" in payload &&
          "data" in payload &&
          typeof (payload as { statusCode: unknown }).statusCode === "number"
        ) {
          return (payload as { data: TResponse }).data;
        }
        return payload as TResponse;
      }
      return (await response.text()) as TResponse;
    } catch (error) {
      const normalized = normalizeApiError(error);
      if (
        method === "GET" &&
        normalized.isRetryable &&
        attempt < maxAttempts &&
        normalized.statusCode === 0
      ) {
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
        continue;
      }
      throw normalized;
    }
  }

  throw new ApiError({
    statusCode: 500,
    code: "REQUEST_FAILED",
    message: "Không thể hoàn thành yêu cầu đến máy chủ.",
    timestamp: new Date().toISOString(),
  });
}

export function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      sp.set(key, String(value));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}

