import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../../next.config";
import { env, isMockApiMode } from "../env";
import {
  apiRequest,
  resolveBackendMediaUrl,
  resolveDirectUploadUrl,
  setUnauthorizedHandler,
} from "./client";
import { mediaApi } from "./endpoints/media";
import { authApi } from "./endpoints/auth";
import { ApiError } from "./error";
import { tokenStore } from "./token-store";

describe("apiRequest HTTP client invariants", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:4000/api/v1");
    tokenStore.clear();
    setUnauthorizedHandler(null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window.navigator, "locks");
    tokenStore.clear();
    setUnauthorizedHandler(null);
  });

  it("never retries unsafe POST mutations and attaches Idempotency-Key + Bearer header", async () => {
    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: {
        accessToken: "acc-initial",
        refreshToken: "ref-initial",
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 503,
          code: "SERVICE_UNAVAILABLE",
          message: "Tạm thời bận",
          requestId: "req-post-1",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      apiRequest({
        method: "POST",
        path: "/student-assignments/sa-01/submissions",
        idempotencyKey: "attempt-uuid-1234",
        body: { answers: [{ questionId: "q-1", value: "TRUE" }] },
      }),
    ).rejects.toBeInstanceOf(ApiError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBe("attempt-uuid-1234");
    expect(headers.Authorization).toBe("Bearer acc-initial");
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("retries safe GET on transient 503 error once, but never retries 403 ANSWER_LOCKED", async () => {
    const fetchRetryMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ statusCode: 503, code: "TEMP_DOWN", message: "Retry me" }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchRetryMock);

    const okResult = await apiRequest<{ ok: boolean }>({ method: "GET", path: "/health/ready" });
    expect(okResult).toEqual({ ok: true });
    expect(fetchRetryMock).toHaveBeenCalledTimes(2);

    const fetchForbiddenMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ statusCode: 403, code: "ANSWER_LOCKED", message: "Locked" }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchForbiddenMock);

    await expect(
      apiRequest({ method: "GET", path: "/student-assignments/sa-01/review" }),
    ).rejects.toMatchObject({ statusCode: 403, code: "ANSWER_LOCKED" });
    expect(fetchForbiddenMock).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent 401 refresh calls and updates session tokens", async () => {
    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: {
        accessToken: "expired-token",
        refreshToken: "valid-refresh",
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) {
        return new Response(
          JSON.stringify({ accessToken: "fresh-token", refreshToken: "fresh-refresh" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (authHeader === "Bearer fresh-token") {
        return new Response(JSON.stringify({ url }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ statusCode: 401, code: "UNAUTHORIZED", message: "Expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const [res1, res2] = await Promise.all([
      apiRequest<{ url: string }>({ method: "GET", path: "/courses" }),
      apiRequest<{ url: string }>({ method: "GET", path: "/notifications" }),
    ]);

    expect(res1.url).toContain("/courses");
    expect(res2.url).toContain("/notifications");
    const refreshCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/refresh"));
    expect(refreshCalls).toHaveLength(1);
    expect(tokenStore.getAccessToken()).toBe("fresh-token");
  });

  it("clears tokenStore and invokes unauthorized handler when token refresh fails", async () => {
    const unauthorizedHandler = vi.fn();
    setUnauthorizedHandler(unauthorizedHandler);

    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: {
        accessToken: "expired-token",
        refreshToken: "revoked-refresh",
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) {
        return new Response(JSON.stringify({ statusCode: 401, code: "INVALID_REFRESH" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ statusCode: 401, code: "UNAUTHORIZED", message: "Expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest({ method: "GET", path: "/auth/me" })).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(unauthorizedHandler).toHaveBeenCalledTimes(1);
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it("never calls /auth/refresh when 401 occurs and no refresh token exists in store", async () => {
    tokenStore.clear();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 401, code: "UNAUTHORIZED", message: "No token" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest({ method: "GET", path: "/auth/me" })).rejects.toMatchObject({
      statusCode: 401,
    });

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/refresh"));
    expect(refreshCalls).toHaveLength(0);
  });

  it("evaluates isMockApiMode inline from NEXT_PUBLIC_API_MODE and defaults NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN", () => {
    expect(env.NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN).toBe("");
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    expect(isMockApiMode()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
    expect(isMockApiMode()).toBe(true);
  });

  it("resolves backend media and direct upload URLs safely for relative API bases and upload origins", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
    vi.stubEnv("NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN", "");
    expect(resolveBackendMediaUrl("/api/v1/media/images/stream/img-01")).toBe(
      "/api/v1/media/images/stream/img-01",
    );

    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.ielts.vn/api/v1");
    expect(resolveBackendMediaUrl("/api/v1/media/images/stream/img-01")).toBe(
      "https://api.ielts.vn/api/v1/media/images/stream/img-01",
    );

    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
    vi.stubEnv("NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN", "https://ielts-lms-backend.onrender.com/");

    expect(
      resolveDirectUploadUrl("/api/v1/media/audio/upload/aud-1?expires=1799999999&sig=abc123"),
    ).toBe(
      "https://ielts-lms-backend.onrender.com/api/v1/media/audio/upload/aud-1?expires=1799999999&sig=abc123",
    );

    expect(
      resolveDirectUploadUrl(
        "https://web-ielts.vercel.app/api/v1/media/images/upload/img-1?expires=1799999999&sig=def456",
      ),
    ).toBe(
      "https://ielts-lms-backend.onrender.com/api/v1/media/images/upload/img-1?expires=1799999999&sig=def456",
    );

    expect(
      resolveDirectUploadUrl("https://bucket.r2.cloudflarestorage.com/audio/1.mp3?X-Amz-Signature=xyz"),
    ).toBe("https://bucket.r2.cloudflarestorage.com/audio/1.mp3?X-Amz-Signature=xyz");

    // Verify mediaApi.uploadImage routes binary PUT through resolveDirectUploadUrl
    const openedUrls: string[] = [];
    class MockXHR {
      status = 200;
      responseText = JSON.stringify({
        ok: true,
        assetId: "img-1",
        objectKey: "images/img-1.png",
        sizeBytes: 4,
        url: "/api/v1/media/images/stream/img-1",
        streamUrl: "/api/v1/media/images/stream/img-1",
      });
      upload: { onprogress: ((evt: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open(_method: string, url: string) {
        openedUrls.push(url);
      }
      setRequestHeader() { }
      send() {
        this.onload?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", MockXHR);
    vi.spyOn(mediaApi, "initImageUpload").mockResolvedValueOnce({
      assetId: "img-1",
      objectKey: "images/img-1.png",
      uploadUrl: "/api/v1/media/images/upload/img-1?expires=1799999999&sig=xyz",
      streamUrl: "/api/v1/media/images/stream/img-1",
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    });

    const file = new File([new Uint8Array([1, 2, 3, 4])], "diagram.png", { type: "image/png" });
    const streamUrl = await mediaApi.uploadImage(file);
    expect(openedUrls).toEqual([
      "https://ielts-lms-backend.onrender.com/api/v1/media/images/upload/img-1?expires=1799999999&sig=xyz",
    ]);
    expect(streamUrl).toBe("/api/v1/media/images/stream/img-1");

    // Verify S3/Cloudflare R2 direct PUT (empty 200 body) calls completeImageUpload
    class MockR2XHR {
      status = 200;
      responseText = "";
      upload: { onprogress: ((evt: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open(_method: string, url: string) {
        openedUrls.push(url);
      }
      setRequestHeader() { }
      send() {
        this.onload?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", MockR2XHR);
    vi.spyOn(mediaApi, "initImageUpload").mockResolvedValueOnce({
      assetId: "img-r2-1",
      objectKey: "img-r2-1-map.png",
      uploadUrl: "https://acc.r2.cloudflarestorage.com/rise-ielts/images/img-r2-1-map.png?X-Amz-Signature=abc",
      streamUrl: "https://media.rise-ielts.edu.vn/images/img-r2-1-map.png",
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    });
    const completeImgSpy = vi
      .spyOn(
        mediaApi as unknown as {
          completeImageUpload: (p: { assetId: string }) => Promise<{ ok?: boolean }>;
        },
        "completeImageUpload",
      )
      .mockResolvedValueOnce({ ok: true });

    const r2StreamUrl = await mediaApi.uploadImage(file);
    expect(completeImgSpy).toHaveBeenCalledWith({ assetId: "img-r2-1" });
    expect(r2StreamUrl).toBe("https://media.rise-ielts.edu.vn/images/img-r2-1-map.png");
  });

  it("configures strengthened Content-Security-Policy and 120s proxyTimeout in next.config.ts", async () => {
    expect(nextConfig.experimental?.proxyTimeout).toBe(120_000);
    const rules = await nextConfig.headers?.();
    const cspHeader = rules?.[0]?.headers.find((h) => h.key === "Content-Security-Policy");
    expect(cspHeader?.value).toContain("default-src 'self'");
    expect(cspHeader?.value).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(cspHeader?.value).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
    expect(cspHeader?.value).toContain("font-src 'self' data: https://fonts.gstatic.com");
    expect(cspHeader?.value).toContain("img-src 'self' data: blob: https: http:");
    expect(cspHeader?.value).toContain("media-src 'self' data: blob: https: http:");
    expect(cspHeader?.value).toContain("connect-src 'self' blob: data: https: http:");
    expect(cspHeader?.value).toContain("object-src 'none'");
    expect(cspHeader?.value).toContain("base-uri 'self'");
    expect(cspHeader?.value).toContain("frame-ancestors 'none'");
    expect(cspHeader?.value).toContain("form-action 'self'");

    const nextCfgModule = (await import("../../../next.config")) as {
      buildSecurityHeaders?: (env?: string) => Array<{ key: string; value: string }>;
    };
    expect(typeof nextCfgModule.buildSecurityHeaders).toBe("function");
    const prodHeaders = nextCfgModule.buildSecurityHeaders!("production");
    const prodCsp = prodHeaders.find((h) => h.key === "Content-Security-Policy");
    const prodHsts = prodHeaders.find((h) => h.key === "Strict-Transport-Security");
    expect(prodCsp?.value).not.toContain("'unsafe-eval'");
    expect(prodCsp?.value).toContain("script-src 'self' 'unsafe-inline'");
    expect(prodHsts?.value).toContain("max-age=63072000");
  });

  it("reuses already-rotated access token on staggered 401 responses without firing duplicate /auth/refresh", async () => {
    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: {
        accessToken: "stale-token-v1",
        refreshToken: "refresh-token-v1",
      },
    });

    let releaseSlow401: (() => void) | null = null;
    const slow401Gate = new Promise<void>((resolve) => {
      releaseSlow401 = resolve;
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { refreshToken?: string };
        if (body.refreshToken !== undefined) {
          return new Response(JSON.stringify({ statusCode: 401, code: "UNEXPECTED_BODY_TOKEN" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({ accessToken: "fresh-token-v2" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (authHeader === "Bearer fresh-token-v2") {
        return new Response(JSON.stringify({ ok: true, url }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (url.endsWith("/slow-endpoint")) {
        await slow401Gate;
      }

      return new Response(
        JSON.stringify({ statusCode: 401, code: "UNAUTHORIZED", message: "Expired" }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const slowPromise = apiRequest<{ ok: boolean; url: string }>({
      method: "GET",
      path: "/slow-endpoint",
    });
    const fastRes = await apiRequest<{ ok: boolean; url: string }>({
      method: "GET",
      path: "/fast-endpoint",
    });
    expect(fastRes.ok).toBe(true);
    expect(tokenStore.getAccessToken()).toBe("fresh-token-v2");

    // Now release the slow 401 AFTER fast-endpoint already finished refreshing
    (releaseSlow401 as (() => void) | null)?.();
    const slowRes = await slowPromise;
    expect(slowRes.ok).toBe(true);

    const refreshCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/refresh"));
    expect(refreshCalls).toHaveLength(1);
  });

  it("syncs tokenStore session across BroadcastChannel peers and manages web_ielts_role presence cookie", async () => {
    const postedMessages: unknown[] = [];
    let messageHandler: ((event: MessageEvent) => void) | null = null;

    class MockBroadcastChannel {
      name: string;
      onmessage: ((event: MessageEvent) => void) | null = null;
      constructor(name: string) {
        this.name = name;
      }
      postMessage(data: unknown) {
        postedMessages.push(data);
      }
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (type === "message") {
          messageHandler = listener;
        }
      }
      removeEventListener() { }
      close() { }
    }
    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

    const sessionUser = {
      id: "tch-02",
      email: "teacher2@ielts.vn",
      fullName: "Nguyễn Hải",
      roles: ["teacher" as const],
      status: "active" as const,
      timezone: "Asia/Ho_Chi_Minh",
    };

    tokenStore.setSession({
      user: sessionUser,
      tokens: { accessToken: "tab1-acc", refreshToken: "tab1-ref" },
    });

    expect(document.cookie).toContain("web_ielts_role=teacher");
    expect(postedMessages.length).toBeGreaterThan(0);

    // Simulate incoming token rotation from another tab via BroadcastChannel
    const handler = messageHandler as ((event: MessageEvent) => void) | null;
    handler?.(
      new MessageEvent("message", {
        data: {
          type: "SESSION_UPDATED",
          session: {
            user: sessionUser,
            tokens: { accessToken: "tab2-rotated-acc", refreshToken: "tab2-rotated-ref" },
          },
        },
      }),
    );
    expect(tokenStore.getAccessToken()).toBe("tab2-rotated-acc");

    tokenStore.clear();
    expect(document.cookie).not.toContain("web_ielts_role=teacher");
  });

  it("defaults isMockApiMode to false ('live') in non-test NODE_ENV when NEXT_PUBLIC_API_MODE is unset, persists changePassword tokens, and locks cross-tab refresh", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(isMockApiMode()).toBe(false);

    vi.stubEnv("NODE_ENV", "test");
    expect(isMockApiMode()).toBe(true);

    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    tokenStore.setTokens({ accessToken: "old-acc", refreshToken: "old-ref" });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          statusCode: 200,
          data: {
            success: true,
            message: "OK",
            tokens: { accessToken: "post-pw-acc", refreshToken: "post-pw-ref" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await authApi.changePassword({
      currentPassword: "OldPassword1!",
      newPassword: "NewPassword2!",
    });
    expect(tokenStore.getAccessToken()).toBe("post-pw-acc");
    expect(tokenStore.getRefreshToken()).toBeNull();

    // Verify navigator.locks serializes cross-tab token refresh and re-reads updated token inside lock
    let lockCalls = 0;
    Object.defineProperty(window.navigator, "locks", {
      configurable: true,
      value: {
        request: async (_name: string, cb: () => Promise<unknown>) => {
          lockCalls += 1;
          // Simulate peer tab updating tokenStore right before this tab acquires the Web Lock
          tokenStore.setTokens({ accessToken: "peer-lock-acc", refreshToken: "peer-lock-ref" });
          return cb();
        },
      },
    });

    tokenStore.setTokens({ accessToken: "stale-tab-acc", refreshToken: "stale-tab-ref" });
    fetchMock.mockClear();
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "Expired" }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ statusCode: 200, data: { ok: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const res = await apiRequest<{ ok: boolean }>({ method: "GET", path: "/courses" });
    expect(res.ok).toBe(true);
    expect(lockCalls).toBe(1);
    const refreshCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/auth/refresh"));
    expect(refreshCalls).toHaveLength(0);
  });

  it("never writes accessToken or refreshToken to Web Storage in live mode while keeping mock mode sessionStorage intact", () => {
    window.sessionStorage.clear();
    window.localStorage.clear();

    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    tokenStore.setSession({
      user: {
        id: "adm-01",
        email: "admin@ielts.vn",
        fullName: "Huỳnh Khôi",
        roles: ["teacher", "admin"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: {
        accessToken: "secret-live-access-xyz",
        refreshToken: "secret-live-refresh-xyz",
        expiresIn: 900,
      },
    });

    // In-memory lifecycle works immediately; refreshToken is never retained in live-mode memory
    expect(tokenStore.getAccessToken()).toBe("secret-live-access-xyz");
    expect(tokenStore.getRefreshToken()).toBeNull();
    // Multi-role presence cookie supports comma-separated roles
    expect(decodeURIComponent(document.cookie)).toContain("web_ielts_role=teacher,admin");

    // Verify ZERO tokens anywhere in sessionStorage or localStorage in live mode
    const sessionDump = JSON.stringify(
      Object.fromEntries(
        Array.from({ length: window.sessionStorage.length }, (_, i) => {
          const k = window.sessionStorage.key(i)!;
          return [k, window.sessionStorage.getItem(k)];
        }),
      ),
    );
    const localDump = JSON.stringify(
      Object.fromEntries(
        Array.from({ length: window.localStorage.length }, (_, i) => {
          const k = window.localStorage.key(i)!;
          return [k, window.localStorage.getItem(k)];
        }),
      ),
    );

    expect(sessionDump).not.toContain("accessToken");
    expect(sessionDump).not.toContain("refreshToken");
    expect(sessionDump).not.toContain("secret-live-access-xyz");
    expect(sessionDump).not.toContain("secret-live-refresh-xyz");
    expect(localDump).not.toContain("accessToken");
    expect(localDump).not.toContain("refreshToken");

    tokenStore.clear();

    // Mock mode still persists session into sessionStorage for mock E2E/unit demos
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: {
        accessToken: "mock-acc-01",
        refreshToken: "mock-ref-01",
      },
    });
    expect(window.sessionStorage.getItem("web_ielts_dev_session")).toContain("mock-acc-01");
  });

  it("performs cookie-backed silent POST /auth/refresh with {} body and credentials: 'include' when memory refreshToken is null but web_ielts_role cookie exists", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    tokenStore.clear();
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";

    expect(tokenStore.getAccessToken()).toBeNull();
    expect(tokenStore.getRefreshToken()).toBeNull();
    expect(tokenStore.hasSessionPresenceCookie()).toBe(true);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) {
        expect(init?.credentials).toBe("include");
        expect(JSON.parse(String(init?.body ?? ""))).toEqual({});
        return new Response(
          JSON.stringify({ accessToken: "cookie-rotated-acc", expiresIn: 900 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (authHeader === "Bearer cookie-rotated-acc") {
        return new Response(JSON.stringify({ items: ["course-1"] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ statusCode: 401, code: "UNAUTHORIZED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiRequest<{ items: string[] }>({ method: "GET", path: "/courses" });
    expect(result.items).toEqual(["course-1"]);
    expect(tokenStore.getAccessToken()).toBe("cookie-rotated-acc");
    expect(window.sessionStorage.getItem("web_ielts_dev_session")).toBeNull();

    // Now verify 401 on cookie-backed /auth/refresh clears presence cookie and invokes unauthorized handler
    const unauthorizedSpy = vi.fn();
    setUnauthorizedHandler(unauthorizedSpy);
    tokenStore.setTokens(null);
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";

    const failFetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 401, code: "REFRESH_EXPIRED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", failFetchMock);

    await expect(apiRequest({ method: "GET", path: "/courses" })).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(tokenStore.hasSessionPresenceCookie()).toBe(false);
    expect(unauthorizedSpy).toHaveBeenCalledTimes(1);
  });
});

