import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ChangePasswordPage from "./page";
import { authApi } from "@/lib/api/endpoints";
import type { AuthContextValue } from "@/components/auth/auth-provider";

const mockReplace = vi.fn();
const mockUpdateUser = vi.fn();
const mockRefreshUser = vi.fn();

const mockAuthState: AuthContextValue = {
  status: "authenticated",
  user: {
    id: "stu-01",
    email: "student@ielts.vn",
    fullName: "Khổng Phú Cường",
    roles: ["student"],
    status: "active",
    timezone: "Asia/Ho_Chi_Minh",
    mustChangePassword: true,
  },
  login: vi.fn(),
  logout: vi.fn(),
  refreshUser: mockRefreshUser,
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => "/change-password",
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({ ...mockAuthState, updateUser: mockUpdateUser }),
}));

vi.mock("@/lib/api/endpoints", () => ({
  authApi: {
    changePassword: vi.fn(),
  },
}));

describe("ChangePasswordPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("accepts Backend-compatible punctuation in newPassword, calls authApi.changePassword, clears mustChangePassword, and redirects to role home", async () => {
    vi.mocked(authApi.changePassword).mockResolvedValueOnce({
      success: true,
      message: "Đổi mật khẩu thành công!",
    });

    render(<ChangePasswordPage />);

    fireEvent.change(screen.getByLabelText(/^Mật khẩu hiện tại/i), {
      target: { value: "TempPass123!" },
    });
    fireEvent.change(screen.getByLabelText(/^Mật khẩu mới/i), {
      target: { value: "NewPass.2026+Strong" },
    });
    fireEvent.change(screen.getByLabelText(/^Xác nhận mật khẩu mới/i), {
      target: { value: "NewPass.2026+Strong" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Cập nhật mật khẩu/i }));

    await waitFor(() => {
      expect(authApi.changePassword).toHaveBeenCalledWith({
        currentPassword: "TempPass123!",
        newPassword: "NewPass.2026+Strong",
      });
    });

    expect(mockUpdateUser).toHaveBeenCalledWith({ mustChangePassword: false });
    expect(mockReplace).toHaveBeenCalledWith("/student/dashboard");
  });
});
