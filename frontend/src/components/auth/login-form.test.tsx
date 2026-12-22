import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/error";
import { systemApi } from "@/lib/api/endpoints";
import type { AuthContextValue } from "./auth-provider";
import { LoginForm } from "./login-form";
import { MonogramLoginStage } from "./monogram-login-stage";

const mockReplace = vi.fn();
let mockNextQuery: string | null = null;
const mockLogin = vi.fn();

let mockAuthState: AuthContextValue = {
  status: "unauthenticated",
  user: null,
  login: mockLogin,
  logout: vi.fn(),
  refreshUser: vi.fn(),
};

function mockSuccessfulLogin(account: NonNullable<AuthContextValue["user"]>) {
  mockLogin.mockImplementationOnce(async () => {
    mockAuthState = { ...mockAuthState, status: "authenticated", user: account };
    return account;
  });
}

function renderWithClient(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => ({
    get: (key: string) => (key === "next" ? mockNextQuery : null),
  }),
}));

vi.mock("./auth-provider", () => ({
  useAuth: () => mockAuthState,
}));

describe("LoginForm", () => {
  beforeEach(() => {
    mockReplace.mockReset();
    mockLogin.mockReset();
    mockNextQuery = null;
    mockAuthState = {
      status: "unauthenticated",
      user: null,
      login: mockLogin,
      logout: vi.fn(),
      refreshUser: vi.fn(),
    };
  });

  it("renders accessible autofill attributes and toggles password visibility cleanly", async () => {
    const user = userEvent.setup();
    renderWithClient(<LoginForm />);

    const emailInput = screen.getByLabelText(/Email đăng nhập/i);
    const passwordInput = screen.getByLabelText(/^Mật khẩu/i);

    expect(emailInput).toHaveAttribute("autocomplete", "username");
    expect(emailInput).toHaveAttribute("type", "email");
    expect(emailInput).toHaveAttribute("spellcheck", "false");
    expect(emailInput).toHaveAttribute("aria-invalid", "false");

    expect(passwordInput).toHaveAttribute("autocomplete", "current-password");
    expect(passwordInput).toHaveAttribute("type", "password");

    const toggleBtn = screen.getByRole("button", { name: "Hiện mật khẩu" });
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");

    await user.click(toggleBtn);
    expect(passwordInput).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Ẩn mật khẩu" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("validates email after blur and links error into aria-describedby only when invalid", async () => {
    const user = userEvent.setup();
    renderWithClient(<LoginForm />);

    const emailInput = screen.getByLabelText(/Email đăng nhập/i);
    expect(emailInput).toHaveAttribute("aria-describedby", "email-hint");

    await user.type(emailInput, "khong-hop-le");
    // Error stays hidden while typing before blur
    expect(screen.queryByText(/Email chưa đúng định dạng/i)).not.toBeInTheDocument();

    await user.tab();
    expect(await screen.findByText(/Email chưa đúng định dạng/i)).toBeInTheDocument();
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(emailInput).toHaveAttribute("aria-describedby", "email-hint email-error");
  });

  it("displays accessible alert feedback on 401 and 429 login errors", async () => {
    const user = userEvent.setup();
    mockLogin.mockRejectedValueOnce(
      new ApiError({
        statusCode: 401,
        code: "INVALID_CREDENTIALS",
        message: "Bad credentials",
        requestId: "req-401",
      }),
    );

    renderWithClient(<LoginForm />);

    await user.type(screen.getByLabelText(/Email đăng nhập/i), "student@ielts.vn");
    await user.type(screen.getByLabelText(/^Mật khẩu/i), "wrongpass");
    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

    const alert401 = await screen.findByRole("alert");
    expect(alert401).toHaveTextContent("Email hoặc mật khẩu không đúng");
    // expect(alert401).toHaveTextContent("Mã tra cứu: req-401");

    mockLogin.mockRejectedValueOnce(
      new ApiError({
        statusCode: 429,
        code: "TOO_MANY_REQUESTS",
        message: "Rate limited",
        requestId: "req-429",
      }),
    );

    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));
    const alert429 = await screen.findByRole("alert");
    expect(alert429).toHaveTextContent("quá nhiều yêu cầu");
  });

  it("redirects teacher after successful login and respects safe next target", async () => {
    const user = userEvent.setup();
    mockNextQuery = "/teacher/courses/crs-01";
    mockSuccessfulLogin({
      id: "tch-01",
      email: "teacher@ielts.vn",
      fullName: "Lê Mạnh Hùng",
      roles: ["teacher"],
      status: "active",
      timezone: "Asia/Ho_Chi_Minh",
    });

    renderWithClient(<LoginForm />);

    await user.type(screen.getByLabelText(/Email đăng nhập/i), "teacher@ielts.vn");
    await user.type(screen.getByLabelText(/^Mật khẩu/i), "secret123");
    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/teacher/courses/crs-01");
    });
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it("renders a clean login form without forgot password links", () => {
    renderWithClient(<LoginForm />);
    expect(screen.queryByText(/Quên mật khẩu/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đăng nhập" })).toBeInTheDocument();
  });

  it("displays setup banner when system has not been initialized with any administrator", async () => {
    const setupSpy = vi.spyOn(systemApi, "getSetupStatus").mockResolvedValueOnce({
      isInitialized: false,
      adminCount: 0,
      totalUsers: 0,
    });

    renderWithClient(<LoginForm />);

    const setupBanner = await screen.findByText(/Hệ thống chưa có Quản trị viên ban đầu/i);
    expect(setupBanner).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Khởi tạo Quản trị viên/i })).toHaveAttribute("href", "/setup");

    setupSpy.mockRestore();
  });

  it("transitions to Option 2 success state ('Chào mừng bạn' / 'Đang mở lớp học của bạn…') upon successful login", async () => {
    const user = userEvent.setup();
    mockSuccessfulLogin({
      id: "stu-01",
      email: "student@ielts.vn",
      fullName: "Nguyễn Văn A",
      roles: ["student"],
      status: "active",
      timezone: "Asia/Ho_Chi_Minh",
    });

    renderWithClient(<LoginForm />);

    await user.type(screen.getByLabelText(/Email đăng nhập/i), "student@ielts.vn");
    await user.type(screen.getByLabelText(/^Mật khẩu/i), "secret123");
    await user.click(screen.getByRole("button", { name: "Đăng nhập" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Chào mừng bạn" })).toBeInTheDocument();
    expect(screen.getByText("Đăng nhập thành công.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Đang mở lớp học của bạn…");
    expect(mockReplace).toHaveBeenCalledWith("/student/dashboard");
  });

  describe("Option 2 auto-focus timer (2950ms)", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("auto-focuses email field at 2950ms if user has not interacted yet", () => {
      vi.useFakeTimers();
      renderWithClient(<LoginForm />);

      const emailInput = screen.getByLabelText(/Email đăng nhập/i);
      expect(document.activeElement).not.toBe(emailInput);

      act(() => {
        vi.advanceTimersByTime(2950);
      });

      expect(document.activeElement).toBe(emailInput);
    });

    it("does not steal focus at 2950ms when user has already focused password input", () => {
      vi.useFakeTimers();
      renderWithClient(<LoginForm />);

      const passwordInput = screen.getByLabelText(/^Mật khẩu/i);
      passwordInput.focus();
      expect(document.activeElement).toBe(passwordInput);

      act(() => {
        vi.advanceTimersByTime(3000);
      });

      expect(document.activeElement).toBe(passwordInput);
    });
  });
});

describe("MonogramLoginStage — 1:1 Option2.dc.html Choreography", () => {
  it("renders full-bleed #0B0B0F Option 2 SVG stage without PublicPage header/footer and updates spotlight CSS coords", () => {
    const { container } = render(
      <MonogramLoginStage>
        <div>Form Slot</div>
      </MonogramLoginStage>,
    );

    const stage = container.querySelector(".opt2-stage") as HTMLElement | null;
    expect(stage).not.toBeNull();
    expect(container.querySelector("header")).toBeNull();
    expect(container.querySelector("footer")).toBeNull();

    // 4 architectural horizontal hairline guides + 3 ascending diagonal polygons
    expect(container.querySelectorAll(".opt2-lim")).toHaveLength(4);
    expect(container.querySelector(".opt2-e1")).not.toBeNull();
    expect(container.querySelector(".opt2-e2")).not.toBeNull();
    expect(container.querySelector(".opt2-zip")).not.toBeNull();

    // Monogram R trace, 4 purple echoes (desktop + mobile = 8), flood fill, ISE, IELTS, slogan & spotlight
    expect(container.querySelector(".opt2-mv")).not.toBeNull();
    expect(container.querySelectorAll(".opt2-mv .opt2-echo")).toHaveLength(4);
    expect(container.querySelector(".opt2-mv .opt2-fill")).not.toBeNull();
    expect(container.querySelector(".opt2-mv .opt2-tr")).not.toBeNull();
    expect(container.querySelector(".opt2-ise")).not.toBeNull();
    expect(container.querySelector(".opt2-slog")).not.toBeNull();
    expect(container.querySelector(".opt2-sg")?.textContent).toBe("Rise Beyond Limits.");
    expect(container.querySelector(".opt2-late")?.textContent).toBe("HỆ THỐNG HỌC TRỰC TUYẾN");
    expect(container.querySelector(".opt2-spot")).not.toBeNull();

    // Mouse move updates --x and --y CSS custom properties for radial spotlight mask
    fireEvent.mouseMove(stage!, { clientX: 320, clientY: 240 });
    expect(stage!.style.getPropertyValue("--x")).toBe("320px");
    expect(stage!.style.getPropertyValue("--y")).toBe("240px");
  });
});

