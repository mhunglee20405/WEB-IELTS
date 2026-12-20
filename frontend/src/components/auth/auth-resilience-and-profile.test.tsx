import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import StudentProfilePage from "@/app/student/profile/page";
import * as clientModule from "@/lib/api/client";
import { authApi, usersApi } from "@/lib/api/endpoints";
import { resetMockStore } from "@/lib/api/mocks/router";
import { tokenStore } from "@/lib/api/token-store";
import { AuthProvider, useAuth } from "./auth-provider";
import { RoleGuard } from "./role-guard";
import { LoginForm } from "./login-form";

const mockReplace = vi.fn();
let mockNextParam: string | null = null;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/student/profile",
  useSearchParams: () => ({
    get: (key: string) => (key === "next" ? mockNextParam : null),
  }),
}));

function AuthProbe() {
  const { status, user } = useAuth();
  return (
    <div>
      <span data-testid="probe-status">{status}</span>
      <span data-testid="probe-email">{user?.email ?? "none"}</span>
    </div>
  );
}

function renderWithQuery(ui: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("Auth multi-tab refresh lock, live cookie-only refresh, resilience & mustChangePassword/profile (F-05..F-07)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:4000/api/v1");
    mockReplace.mockReset();
    mockNextParam = null;
    tokenStore.clear();
    clientModule.setUnauthorizedHandler(null);
    resetMockStore();
  });

  afterEach(() => {
    clientModule.resetRefreshState();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window.navigator, "locks");
    tokenStore.clear();
    clientModule.setUnauthorizedHandler(null);
  });

  it("exports attemptTokenRefresh protected by navigator.locks with post-lock short-circuit on F5 AuthProvider bootstrap (F-05)", async () => {
    const attemptRefresh = (
      clientModule as unknown as {
        attemptTokenRefresh?: (usedAccessToken?: string | null) => Promise<string | null>;
      }
    ).attemptTokenRefresh;
    expect(typeof attemptRefresh).toBe("function");

    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";
    const lockNames: string[] = [];
    Object.defineProperty(window.navigator, "locks", {
      configurable: true,
      value: {
        request: async (name: string, cb: () => Promise<unknown>) => {
          lockNames.push(name);
          // Simulate sibling tab completing F5 refresh while this tab waited on the Web Lock
          tokenStore.setTokens({ accessToken: "sibling-tab-fresh-token" });
          return cb();
        },
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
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
      return new Response(JSON.stringify({ statusCode: 500 }), { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithQuery(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("probe-status")).toHaveTextContent("authenticated");
    });

    expect(lockNames).toContain("web_ielts_auth_refresh");
    const refreshCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).endsWith("/auth/refresh"),
    );
    expect(refreshCalls).toHaveLength(0);
  });

  it("does not retry a rate-limited refresh for another request before Retry-After expires", async () => {
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";
    const now = vi.spyOn(Date, "now").mockReturnValue(100000);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "30" } }))
      .mockResolvedValueOnce(Response.json({ accessToken: "fresh" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await clientModule.attemptTokenRefresh()).toBeNull();
    now.mockReturnValue(129999);
    expect(await clientModule.attemptTokenRefresh()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now.mockReturnValue(130000);
    expect(await clientModule.attemptTokenRefresh()).toBe("fresh");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("honours the deadline shared by another tab before posting another refresh", async () => {
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";
    window.localStorage.setItem("web_ielts_refresh_retry_at", String(Date.now() + 30000));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await clientModule.attemptTokenRefresh()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps public children mounted, blocks protected data and allows signing in again", async () => {
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";
    vi.spyOn(tokenStore, "requestPeerSessionSync").mockResolvedValue(null);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { "Retry-After": "90" } }),
    ));
    vi.spyOn(authApi, "logout").mockRejectedValue(new Error("offline"));
    renderWithQuery(<AuthProvider>
      <AuthProbe />
      <RoleGuard allowedRoles={["student"]}>Protected data</RoleGuard>
    </AuthProvider>);
    expect(await screen.findByRole("button", { name: /Thử lại sau/ })).toBeDisabled();
    expect(screen.getByTestId("probe-status")).toHaveTextContent("loading");
    expect(screen.queryByText("Protected data")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập lại" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login"));
    expect(tokenStore.hasSessionPresenceCookie()).toBe(false);
    expect(clientModule.refreshDelayMs()).toBe(0);
  });

  it.each([429, 503])("recovers from a temporary %s during cookie bootstrap without redirecting", async (status) => {
    document.cookie = "web_ielts_role=student; Path=/; SameSite=Lax";
    vi.spyOn(tokenStore, "requestPeerSessionSync").mockResolvedValue(null);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("busy", { status, headers: { "Retry-After": "1" } }))
      .mockResolvedValueOnce(Response.json({ accessToken: "recovered" }))
      .mockResolvedValueOnce(Response.json({
        id: "student", fullName: "Test Student", roles: ["student"], email: "recovered@example.test", status: "active",
      }));
    vi.stubGlobal("fetch", fetchMock);
    renderWithQuery(<AuthProvider><AuthProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId("probe-status")).toHaveTextContent(/^authenticated$/),
      { timeout: 3000 });
    expect(screen.getByTestId("probe-email")).toHaveTextContent("recovered@example.test");
    expect(mockReplace).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never stores refreshToken in memory or sends { refreshToken } body in live mode, while keeping mock mode intact (F-05)", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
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
        accessToken: "live-acc-1",
        refreshToken: "live-ref-should-be-dropped",
      },
    });

    expect(tokenStore.getAccessToken()).toBe("live-acc-1");
    expect(tokenStore.getRefreshToken()).toBeNull();

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? "{}"));
      expect(parsedBody).toEqual({});
      return new Response(
        JSON.stringify({ statusCode: 200, data: { accessToken: "live-acc-2", ok: true } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await authApi.refresh({ refreshToken: "stale-caller-token" });
    await authApi.logout();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Mock mode preserves refreshToken in memory
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
    tokenStore.setTokens({ accessToken: "mock-acc-1", refreshToken: "mock-ref-1" });
    expect(tokenStore.getRefreshToken()).toBe("mock-ref-1");
  });

  it("does NOT clear tokenStore or invoke unauthorizedHandler on transient 5xx, 429, or network refresh errors, only on 401/403 (F-06)", async () => {
    const attemptRefresh = (
      clientModule as unknown as {
        attemptTokenRefresh?: (usedAccessToken?: string | null) => Promise<string | null>;
      }
    ).attemptTokenRefresh;
    expect(typeof attemptRefresh).toBe("function");

    const unauthorizedSpy = vi.fn();
    clientModule.setUnauthorizedHandler(unauthorizedSpy);

    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: { accessToken: "expired-acc" },
    });
    expect(tokenStore.hasSessionPresenceCookie()).toBe(true);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "Busy" }), { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Rate limited" }), { status: 429 }),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Revoked" }), { status: 403 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    expect(await attemptRefresh!("expired-acc")).toBeNull();
    expect(unauthorizedSpy).not.toHaveBeenCalled();
    expect(tokenStore.hasSessionPresenceCookie()).toBe(true);

    expect(await attemptRefresh!("expired-acc")).toBeNull();
    expect(unauthorizedSpy).not.toHaveBeenCalled();
    expect(tokenStore.hasSessionPresenceCookie()).toBe(true);

    expect(await attemptRefresh!("expired-acc")).toBeNull();
    expect(unauthorizedSpy).not.toHaveBeenCalled();
    expect(tokenStore.hasSessionPresenceCookie()).toBe(true);

    // 403 revokes session cleanly
    expect(await attemptRefresh!("expired-acc")).toBeNull();
    expect(unauthorizedSpy).toHaveBeenCalledTimes(1);
    expect(tokenStore.hasSessionPresenceCookie()).toBe(false);
  });

  it("routes immediately to /change-password (preserving safe ?next=...) when user.mustChangePassword is true on LoginForm and HomePage (F-07)", async () => {
    mockNextParam = "/student/courses";
    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
        mustChangePassword: true,
      },
      tokens: { accessToken: "acc-must-change" },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/auth/me")) {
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
                mustChangePassword: true,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            statusCode: 200,
            data: { isInitialized: true, adminCount: 1, totalUsers: 5 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const { unmount } = renderWithQuery(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/change-password?next=%2Fstudent%2Fcourses");
    });

    unmount();
    mockReplace.mockReset();

    renderWithQuery(
      <AuthProvider>
        <HomePage />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/change-password");
    });
  });

  it("supports phone update and password change on /student/profile matching teacher profile validation (F-07)", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
    const user = userEvent.setup();
    tokenStore.setSession({
      user: {
        id: "stu-01",
        email: "student@ielts.vn",
        fullName: "Khổng Phú Cường",
        roles: ["student"],
        status: "active",
        timezone: "Asia/Ho_Chi_Minh",
      },
      tokens: { accessToken: "mock-acc-stu", refreshToken: "mock-ref-stu" },
    });

    const updateOwnSpy = vi.spyOn(usersApi, "updateOwnProfile");
    const changePwSpy = vi
      .spyOn(authApi, "changePassword")
      .mockResolvedValueOnce({ success: true, message: "Đổi mật khẩu thành công!" });

    renderWithQuery(
      <AuthProvider>
        <StudentProfilePage />
      </AuthProvider>,
    );

    const phoneInput = await screen.findByLabelText(/Số điện thoại/i);
    await user.clear(phoneInput);
    await user.type(phoneInput, "0912345678");
    await user.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(updateOwnSpy).toHaveBeenCalledWith({
        fullName: "Khổng Phú Cường",
        phone: "0912345678",
      });
    });

    // Password change validation & submission
    const currentPwInput = screen.getByLabelText(/^Mật khẩu đăng nhập hiện tại/i);
    const newPwInput = screen.getByLabelText(/^Mật khẩu mới/i);
    const confirmPwInput = screen.getByLabelText(/Xác nhận mật khẩu mới/i);

    fireEvent.change(currentPwInput, { target: { value: "OldPass123!" } });
    fireEvent.change(newPwInput, { target: { value: "weak" } });
    fireEvent.change(confirmPwInput, { target: { value: "weak" } });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đổi mật khẩu/i }));

    expect(await screen.findByText(/ít nhất 8 ký tự/i)).toBeInTheDocument();
    expect(changePwSpy).not.toHaveBeenCalled();

    fireEvent.change(newPwInput, { target: { value: "StrongPass2026!" } });
    fireEvent.change(confirmPwInput, { target: { value: "StrongPass2026!" } });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận đổi mật khẩu/i }));

    await waitFor(() => {
      expect(changePwSpy).toHaveBeenCalledWith({
        currentPassword: "OldPass123!",
        newPassword: "StrongPass2026!",
      });
    });
  });
});
