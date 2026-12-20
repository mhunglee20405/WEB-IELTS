"use client";

import { PublicPage } from "@/components/layout/public-page";

import { AlertCircle, Eye, EyeOff, KeyRound, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { RoleGuard } from "@/components/auth/role-guard";
import { buttonVariants } from "@/components/ui";
import { authApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { getDefaultHomeForUser, sanitizeNextPath } from "@/lib/auth/roles";

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,128}$/;

export default function ChangePasswordPage() {
  const router = useRouter();
  const { user, updateUser, refreshUser } = useAuth();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const currentId = useId();
  const newId = useId();
  const confirmId = useId();

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!currentPassword) {
      setErrorMessage("Vui lòng nhập mật khẩu hiện tại (hoặc mật khẩu tạm thời).");
      return;
    }

    if (!PASSWORD_REGEX.test(newPassword)) {
      setErrorMessage(
        "Mật khẩu mới phải từ 8 đến 128 ký tự, gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt (không chứa khoảng trắng).",
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("Mật khẩu xác nhận không khớp.");
      return;
    }

    if (newPassword === currentPassword) {
      setErrorMessage("Mật khẩu mới không được trùng với mật khẩu hiện tại.");
      return;
    }

    setSaving(true);
    try {
      await authApi.changePassword({
        currentPassword,
        newPassword,
      });
      if (updateUser) {
        updateUser({ mustChangePassword: false });
      } else {
        await refreshUser();
      }
      const roles = user?.roles ?? ["student"];
      const rawNext =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next")
          : null;
      const safeNext = sanitizeNextPath(rawNext, roles);
      router.replace(
        safeNext && safeNext !== "/change-password"
          ? safeNext
          : getDefaultHomeForUser(roles),
      );
    } catch (error) {
      setErrorMessage(getFriendlyErrorMessage(error));
      setSaving(false);
    }
  };

  return (
    <PublicPage>
      <RoleGuard allowedRoles={["student", "teacher", "admin"]}>
        <main
          id="main-content"
          className="flex min-h-[calc(100dvh-4rem)] items-center justify-center bg-[#F5F5F5] px-4 py-12 dark:bg-black"
        >
          <div className="lms-card w-full max-w-md p-6 sm:p-8">
            <div className="mb-6 flex items-center gap-3 border-b border-[#E2E0E8] pb-4 dark:border-[#2B2936]">
              <div className="rise-chamfer-sm flex h-10 w-10 shrink-0 items-center justify-center bg-[#FBF0D9] text-[#855400] dark:bg-[#33240C] dark:text-[#F2BD55]">
                <KeyRound className="h-5 w-5" aria-hidden={true} />
              </div>
              <div>
                <h1 className="text-lg font-bold text-[#17161C] dark:text-[#F5F5F5]">
                  Đổi mật khẩu bảo mật
                </h1>
                <p className="text-xs text-[#66636F] dark:text-[#A39FB0]">
                  Vui lòng thiết lập mật khẩu cá nhân mới để tiếp tục truy cập hệ thống.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {errorMessage ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] p-3 text-xs font-medium text-[#B3261E] dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor={currentId}
                  className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Mật khẩu hiện tại <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                  <input
                    id={currentId}
                    type={showCurrent ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Nhập mật khẩu tạm thời hoặc hiện tại"
                    className="lms-input h-11 w-full pl-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showCurrent ? "Ẩn mật khẩu hiện tại" : "Hiện mật khẩu hiện tại"}
                    onClick={() => setShowCurrent((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#66636F] hover:text-[#17161C] dark:hover:text-[#F5F5F5]"
                  >
                    {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor={newId}
                  className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Mật khẩu mới <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                  <input
                    id={newId}
                    type={showNew ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Từ 8 đến 128 ký tự"
                    className="lms-input h-11 w-full pl-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showNew ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                    onClick={() => setShowNew((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#66636F] hover:text-[#17161C] dark:hover:text-[#F5F5F5]"
                  >
                    {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                  Từ 8–128 ký tự, bao gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt.
                </p>
              </div>

              <div>
                <label
                  htmlFor={confirmId}
                  className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Xác nhận mật khẩu mới <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" aria-hidden={true} />
                  <input
                    id={confirmId}
                    type={showConfirm ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu mới"
                    className="lms-input h-11 w-full pl-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showConfirm ? "Ẩn xác nhận mật khẩu" : "Hiện xác nhận mật khẩu"}
                    onClick={() => setShowConfirm((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#66636F] hover:text-[#17161C] dark:hover:text-[#F5F5F5]"
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className={buttonVariants({ variant: "primary", size: "md", fullWidth: true })}
              >
                {saving ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
              </button>
            </form>
          </div>
        </main>
      </RoleGuard>
    </PublicPage>
  );
}
