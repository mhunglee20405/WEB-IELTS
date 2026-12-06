"use client";

import { useState, useId, type FormEvent } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { PageHeader, StatusBadge, buttonVariants } from "@/components/ui";
import { authApi, usersApi } from "@/lib/api/endpoints";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";
import { getRoleLabelVi } from "@/lib/auth/roles";
import { formatVnDateTime } from "@/lib/time/vn-time";
import {
  User,
  Mail,
  Lock,
  Phone,
  GraduationCap,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Save,
  KeyRound,
  ShieldAlert,
} from "lucide-react";

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,128}$/;

function resolveProfileErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return getFriendlyErrorMessage(err);
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof err.message === "string" &&
    err.message
  ) {
    return err.message;
  }
  return fallback;
}

export default function TeacherProfilePage() {
  const { user, refreshUser, logout } = useAuth();

  const [fullName, setFullName] = useState(user?.fullName || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [showEmailCurrentPassword, setShowEmailCurrentPassword] = useState(false);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const fullNameId = useId();
  const phoneId = useId();
  const newEmailId = useId();
  const emailPasswordId = useId();
  const currentPasswordId = useId();
  const newPasswordId = useId();
  const confirmPasswordId = useId();

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    if (!fullName.trim() || fullName.trim().length < 2) {
      setProfileError("Họ và tên phải có ít nhất 2 ký tự.");
      return;
    }

    setProfileSaving(true);
    try {
      await usersApi.updateOwnProfile({
        fullName: fullName.trim(),
        phone: phone.trim() || undefined,
      });
      await refreshUser();
      setProfileSuccess("Cập nhật thông tin hồ sơ thành công!");
    } catch (err: unknown) {
      setProfileError(
        resolveProfileErrorMessage(err, "Không thể cập nhật hồ sơ. Vui lòng thử lại."),
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setEmailSuccess(null);

    const targetEmail = newEmail.trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes("@")) {
      setEmailError("Vui lòng nhập định dạng email hợp lệ.");
      return;
    }

    if (targetEmail === user?.email.toLowerCase()) {
      setEmailError("Email mới không được trùng với email hiện tại.");
      return;
    }

    if (!emailCurrentPassword) {
      setEmailError("Vui lòng nhập mật khẩu hiện tại để xác thực thay đổi.");
      return;
    }

    setEmailSaving(true);
    try {
      const res = await authApi.changeEmail({
        newEmail: targetEmail,
        currentPassword: emailCurrentPassword,
      });
      await refreshUser();
      setEmailSuccess(res.message || "Đã đổi địa chỉ email đăng nhập thành công!");
      setNewEmail("");
      setEmailCurrentPassword("");
    } catch (err: unknown) {
      setEmailError(
        resolveProfileErrorMessage(
          err,
          "Không thể đổi email. Vui lòng kiểm tra lại mật khẩu hiện tại.",
        ),
      );
    } finally {
      setEmailSaving(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }

    if (!PASSWORD_REGEX.test(newPassword)) {
      setPasswordError(
        "Mật khẩu mới phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ít nhất một ký tự đặc biệt (@$!%*?&#^_-).",
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError("Mật khẩu xác nhận không khớp.");
      return;
    }

    if (newPassword === currentPassword) {
      setPasswordError("Mật khẩu mới không được trùng với mật khẩu hiện tại.");
      return;
    }

    setPasswordSaving(true);
    try {
      const res = await authApi.changePassword({
        currentPassword,
        newPassword,
      });
      setPasswordSuccess(
        `${res.message || "Đổi mật khẩu thành công!"} Đang chuyển hướng sang trang đăng nhập...`,
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      setTimeout(() => {
        void logout();
      }, 2000);
    } catch (err: unknown) {
      setPasswordError(
        resolveProfileErrorMessage(
          err,
          "Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.",
        ),
      );
      setPasswordSaving(false);
    }
  };

  const userRoles = user?.roles?.length ? user.roles : (["teacher"] as const);

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Hồ sơ"
        title="Giảng viên"
        subtitle="Thông tin cá nhân, email đăng nhập và bảo mật mật khẩu."
      />

      <section
        aria-labelledby="teacher-overview-heading"
        className="lms-card p-6"
      >
        <div className="flex items-center gap-3 border-b border-[#E2E0E8] pb-4 dark:border-[#2B2936]">
          <div className="rise-chamfer-sm flex h-9 w-9 shrink-0 items-center justify-center bg-[#ECE9FD] text-[#5538EE] dark:bg-[#231C4A] dark:text-[#A998FF]">
            <GraduationCap className="h-4 w-4" aria-hidden={true} />
          </div>
          <div>
            <h2 id="teacher-overview-heading" className="text-[15px] font-bold text-[#17161C] dark:text-[#F5F5F5]">
              Tổng quan Tài khoản
            </h2>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">Họ và tên</span>
            <p className="text-sm font-semibold text-[#17161C] dark:text-[#F5F5F5]">{user?.fullName || "—"}</p>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">Email đăng nhập</span>
            <p className="text-sm font-semibold text-[#17161C] dark:text-[#F5F5F5]">{user?.email || "—"}</p>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">Số điện thoại</span>
            <p className="text-sm font-semibold tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
              {user?.phone || "Chưa cập nhật"}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">Vai trò & Trạng thái</span>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {userRoles.map((r) => (
                <span
                  key={r}
                  className="inline-flex items-center rounded-[2px] border border-[#5538EE]/25 bg-[#ECE9FD] px-2 py-0.5 text-xs font-semibold text-[#3A22C4] dark:border-[#A998FF]/30 dark:bg-[#231C4A] dark:text-[#A998FF]"
                >
                  {getRoleLabelVi(r)}
                </span>
              ))}
              <StatusBadge status={user?.status || "active"} />
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">Ngày tạo tài khoản</span>
            <p className="flex items-center gap-1.5 text-xs font-medium tabular-nums text-[#47454F] dark:text-[#C9C7D1]">
              <Calendar className="h-3.5 w-3.5 text-[#66636F]" aria-hidden={true} />
              {user?.createdAt ? formatVnDateTime(user.createdAt) : "—"}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">Cập nhật lần cuối</span>
            <p className="flex items-center gap-1.5 text-xs font-medium tabular-nums text-[#47454F] dark:text-[#C9C7D1]">
              <Clock className="h-3.5 w-3.5 text-[#66636F]" aria-hidden={true} />
              {user?.updatedAt ? formatVnDateTime(user.updatedAt) : "—"}
            </p>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">Múi giờ giảng dạy</span>
            <p className="text-xs font-medium text-[#47454F] dark:text-[#C9C7D1]">GMT+7 (Asia/Ho_Chi_Minh)</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
        <section
          aria-labelledby="teacher-basic-profile-heading"
          className="lms-card h-full p-6"
        >
          <div className="flex items-center gap-3 border-b border-[#E2E0E8] pb-4 dark:border-[#2B2936]">
            <div className="rise-chamfer-sm flex h-9 w-9 shrink-0 items-center justify-center bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0E2E24] dark:text-[#5FD3A6]">
              <User className="h-4 w-4" aria-hidden={true} />
            </div>
            <div>
              <h2 id="teacher-basic-profile-heading" className="text-[15px] font-bold text-[#17161C] dark:text-[#F5F5F5]">
                Thông tin Cá nhân
              </h2>
              <p className="text-xs text-[#66636F] dark:text-[#A39FB0]">
                Cập nhật họ tên hiển thị và số điện thoại liên hệ
              </p>
            </div>
          </div>

          <form onSubmit={handleProfileSubmit} className="mt-4 flex flex-1 flex-col gap-4">
            {profileSuccess ? (
              <div className="flex items-center gap-2 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-3.5 py-2.5 text-xs font-medium text-[#0B6E4F] sm:text-sm dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{profileSuccess}</span>
              </div>
            ) : null}

            {profileError ? (
              <div className="flex items-center gap-2 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs font-medium text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{profileError}</span>
              </div>
            ) : null}

            <div>
              <label htmlFor={fullNameId} className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                Họ và tên <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" />
                <input
                  id={fullNameId}
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nhập họ và tên đầy đủ"
                  className="lms-input h-11 w-full pl-10 text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor={phoneId} className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                Số điện thoại liên hệ
              </label>
              <div className="relative mt-1.5">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" />
                <input
                  id={phoneId}
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ví dụ: 0901234567"
                  className="lms-input h-11 w-full pl-10 text-sm"
                />
              </div>
            </div>

            <div className="mt-auto pt-2">
              <button
                type="submit"
                disabled={profileSaving}
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "w-full justify-center",
                })}
              >
                <Save className="h-4 w-4" />
                {profileSaving ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </section>

        <section
          aria-labelledby="teacher-change-email-heading"
          className="lms-card h-full p-6"
        >
          <div className="flex items-center gap-3 border-b border-[#E2E0E8] pb-4 dark:border-[#2B2936]">
            <div className="rise-chamfer-sm flex h-9 w-9 shrink-0 items-center justify-center bg-[#ECE9FD] text-[#5538EE] dark:bg-[#231C4A] dark:text-[#A998FF]">
              <Mail className="h-4 w-4" aria-hidden={true} />
            </div>
            <div>
              <h2 id="teacher-change-email-heading" className="text-[15px] font-bold text-[#17161C] dark:text-[#F5F5F5]">
                Đổi Email Đăng nhập
              </h2>
              <p className="text-xs text-[#66636F] dark:text-[#A39FB0]">
                Cập nhật danh tính đăng nhập kèm xác nhận mật khẩu
              </p>
            </div>
          </div>

          <form onSubmit={handleEmailSubmit} className="mt-4 flex flex-1 flex-col gap-4">
            {emailSuccess ? (
              <div className="flex items-center gap-2 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-3.5 py-2.5 text-xs font-medium text-[#0B6E4F] sm:text-sm dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{emailSuccess}</span>
              </div>
            ) : null}

            {emailError ? (
              <div className="flex items-center gap-2 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs font-medium text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{emailError}</span>
              </div>
            ) : null}

            <div>
              <span className="block text-xs font-semibold text-[#66636F] dark:text-[#A39FB0]">
                Email hiện tại (đang sử dụng)
              </span>
              <p className="mt-1.5 flex h-11 items-center rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-3.5 text-sm font-medium text-[#66636F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#A39FB0]">
                {user?.email || "—"}
              </p>
            </div>

            <div>
              <label htmlFor={newEmailId} className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]">
                Email đăng nhập mới <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" />
                <input
                  id={newEmailId}
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="giangvien.moi@example.com"
                  className="lms-input h-11 w-full pl-10 text-sm"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor={emailPasswordId}
                className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
              >
                Mật khẩu xác nhận thay đổi email <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" />
                <input
                  id={emailPasswordId}
                  type={showEmailCurrentPassword ? "text" : "password"}
                  required
                  value={emailCurrentPassword}
                  onChange={(e) => setEmailCurrentPassword(e.target.value)}
                  placeholder="Nhập mật khẩu hiện tại của bạn"
                  className="lms-input h-11 w-full pl-10 pr-10 text-sm"
                />
                <button
                  type="button"
                  aria-label={
                    showEmailCurrentPassword ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận"
                  }
                  onClick={() => setShowEmailCurrentPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#66636F] hover:text-[#17161C] dark:hover:text-[#F5F5F5]"
                >
                  {showEmailCurrentPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="mt-auto pt-2">
              <button
                type="submit"
                disabled={emailSaving}
                className={buttonVariants({
                  variant: "secondary",
                  size: "md",
                  className: "w-full justify-center",
                })}
              >
                <KeyRound className="h-4 w-4" />
                {emailSaving ? "Đang xử lý..." : "Cập nhật Email"}
              </button>
            </div>
          </form>
        </section>

        <section
          aria-labelledby="teacher-change-password-heading"
          className="lms-card p-6 lg:col-span-2"
        >
          <div className="flex items-center gap-3 border-b border-[#E2E0E8] pb-4 dark:border-[#2B2936]">
            <div className="rise-chamfer-sm flex h-9 w-9 shrink-0 items-center justify-center bg-[#FBF0D9] text-[#855400] dark:bg-[#33240C] dark:text-[#F2BD55]">
              <Lock className="h-4 w-4" aria-hidden={true} />
            </div>
            <div>
              <h2
                id="teacher-change-password-heading"
                className="text-[15px] font-bold text-[#17161C] dark:text-[#F5F5F5]"
              >
                Đổi Mật khẩu Tài khoản
              </h2>
            </div>
          </div>

          <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-4">
            {passwordSuccess ? (
              <div className="flex items-center gap-2 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-3.5 py-2.5 text-xs font-medium text-[#0B6E4F] sm:text-sm dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{passwordSuccess}</span>
              </div>
            ) : null}

            {passwordError ? (
              <div className="flex items-center gap-2 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs font-medium text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{passwordError}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor={currentPasswordId}
                  className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Mật khẩu đăng nhập hiện tại <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" />
                  <input
                    id={currentPasswordId}
                    type={showCurrentPassword ? "text" : "password"}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Mật khẩu hiện tại"
                    className="lms-input h-11 w-full pl-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showCurrentPassword ? "Ẩn mật khẩu hiện tại" : "Hiện mật khẩu hiện tại"}
                    onClick={() => setShowCurrentPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#66636F] hover:text-[#17161C] dark:hover:text-[#F5F5F5]"
                  >
                    {showCurrentPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor={newPasswordId}
                  className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Mật khẩu mới <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" />
                  <input
                    id={newPasswordId}
                    type={showNewPassword ? "text" : "password"}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Tối thiểu 8 ký tự"
                    className="lms-input h-11 w-full pl-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showNewPassword ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#66636F] hover:text-[#17161C] dark:hover:text-[#F5F5F5]"
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor={confirmPasswordId}
                  className="block text-xs font-semibold text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Xác nhận mật khẩu mới <span className="text-[#B3261E] dark:text-[#FF9389]">*</span>
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]" />
                  <input
                    id={confirmPasswordId}
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu mới"
                    className="lms-input h-11 w-full pl-10 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận"}
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#66636F] hover:text-[#17161C] dark:hover:text-[#F5F5F5]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-4 py-3 text-xs text-[#47454F] sm:flex-1 dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
                <div className="flex items-center gap-1.5 font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                  <ShieldAlert className="h-3.5 w-3.5 text-[#855400] dark:text-[#F2BD55]" />
                  <span>Tiêu chuẩn bảo mật mật khẩu:</span>
                </div>
                <ul className="mt-1 list-inside list-disc space-y-0.5 text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                  <li>Tối thiểu 8 ký tự, tối đa 128 ký tự.</li>
                  <li>
                    Bao gồm ít nhất: 1 chữ hoa, 1 chữ thường, 1 chữ số, 1 ký tự đặc biệt
                    (@$!%*?&#^_-).
                  </li>
                  <li>Không được sử dụng lại mật khẩu hiện tại.</li>
                </ul>
              </div>

              <button
                type="submit"
                disabled={passwordSaving}
                className={buttonVariants({
                  variant: "danger",
                  size: "md",
                  className: "w-full shrink-0 px-5 sm:w-auto",
                })}
              >
                <Lock className="h-4 w-4" />
                {passwordSaving ? "Đang cập nhật mật khẩu..." : "Xác nhận đổi mật khẩu"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
