import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tokenStore } from "@/lib/api/token-store";
import { AuthProvider, useAuth } from "./auth-provider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/student/dashboard",
}));

function AuthProbe() {
  const { status, user } = useAuth();
  return (
    <div>
      <span data-testid="auth-status">{status}</span>
      <span data-testid="auth-email">{user?.email ?? "none"}</span>
    </div>
  );
}

describe("AuthProvider live-mode F5 reload silent cookie refresh", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:4000/api/v1");
    window.sessionStorage.clear();
    window.localStorage.clear();
    tokenStore.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    tokenStore.clear();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("restores authenticated session after F5 reload via POST /auth/refresh (credentials: 'include') -> GET /auth/me with zero Web Storage tokens", async () => {
    // Simulate F5 reload state: zero tokens in memory or Web Storage, only web_ielts_role presence cookie
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";
    expect(tokenStore.getAccessToken()).toBeNull();
    expect(tokenStore.getRefreshToken()).toBeNull();

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) {
        expect(init?.method).toBe("POST");
        expect(init?.credentials).toBe("include");
        return new Response(
          JSON.stringify({
            statusCode: 200,
            data: { accessToken: "f5-restored-access-token", expiresIn: 900 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/auth/me")) {
        const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
        expect(authHeader).toBe("Bearer f5-restored-access-token");
        return new Response(
          JSON.stringify({
            statusCode: 200,
            data: {
              id: "stu-01",
              email: "student@ielts.vn",
              fullName: "Khổng Phú Cường",
              roles: ["student"],
              status: "active",
              timezone: "Asia/Ho_Chi_Minh",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ statusCode: 404 }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("auth-status").textContent).toBe("authenticated");
    });
    expect(screen.getByTestId("auth-email")).toHaveTextContent("student@ielts.vn");
    expect(tokenStore.getAccessToken()).toBe("f5-restored-access-token");

    // Verify zero tokens written to Web Storage
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i)!;
      const val = window.sessionStorage.getItem(key) ?? "";
      expect(val).not.toContain("accessToken");
      expect(val).not.toContain("refreshToken");
      expect(val).not.toContain("f5-restored-access-token");
    }
    expect(window.localStorage.length).toBe(0);
  });

  it("clears presence cookie and transitions to unauthenticated when F5 silent refresh returns 401", async () => {
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 401, code: "UNAUTHORIZED" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("auth-status")).toHaveTextContent("unauthenticated");
    });
    expect(tokenStore.hasSessionPresenceCookie()).toBe(false);
  });

  it("writes 7-day Max-Age=604800 on web_ielts_role cookie so session restore survives browser restarts", () => {
    const cookieSpy = vi.spyOn(document, "cookie", "set");
    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: { accessToken: "acc-7d", expiresIn: 900 },
    });

    const written = cookieSpy.mock.calls.map(([c]) => String(c));
    expect(
      written.some((c) => c.includes("web_ielts_role=student") && c.includes("Max-Age=604800")),
    ).toBe(true);
  });
});
