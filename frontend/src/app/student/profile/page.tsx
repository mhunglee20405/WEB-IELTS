"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Phone,
  ShieldAlert,
  UserCircle2,
} from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import { buttonVariants, PageHeader, QueryState, StatusBadge } from "@/components/ui";
import { authApi, usersApi } from "@/lib/api/endpoints";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";
import { studentKeys } from "@/lib/api/query-keys";
import {
  ProfileUpdateFormSchema,
  type ProfileUpdateFormValues,
} from "@/lib/api/schemas";
import type { StudentProfile } from "@/lib/api/types";
import { DEFAULT_TIMEZONE } from "@/lib/time/vn-time";

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,128}$/;

interface ProfileEditFormProps {
  profile: StudentProfile;
}

function ProfileEditForm({ profile }: ProfileEditFormProps) {
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const currentTimezone = profile.user.timezone || DEFAULT_TIMEZONE;

  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<ProfileUpdateFormValues>({
    resolver: zodResolver(ProfileUpdateFormSchema),
    mode: "onTouched",
    values: {
      fullName: profile.user.fullName,
      phone: profile.user.phone ?? "",
      timezone: currentTimezone,
    },
  });

  const updateMutation = useMutation({
    mutationFn: (values: ProfileUpdateFormValues) => {
      const trimmedPhone = values.phone?.trim() ?? "";
      return usersApi.updateOwnProfile({
        fullName: values.fullName.trim(),
        ...(trimmedPhone ? { phone: trimmedPhone } : {}),
      });
    },
    onSuccess: async () => {
      setSubmitError(null);
      setSavedMessage("Đã cập nhật thông tin cá nhân thành công.");
      await queryClient.invalidateQueries({ queryKey: studentKeys.profile });
      await refreshUser();
    },
    onError: (err) => {
      setSavedMessage(null);
      if (err instanceof ApiError && err.statusCode === 403) {
        setSubmitError(
          "Tài khoản hiện không có quyền cập nhật thông tin hồ sơ. Vui lòng liên hệ Quản trị viên để được hỗ trợ.",
        );
        return;
      }
      setSubmitError(getFriendlyErrorMessage(err));
    },
  });

  const onSubmit = (values: ProfileUpdateFormValues) => {
    setSavedMessage(null);
    setSubmitError(null);
    updateMutation.mutate(values);
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="lms-card h-full justify-between space-y-5 p-6"
      aria-labelledby="profile-form-heading"
    >
      <h2 id="profile-form-heading" className="text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]">
        Cập nhật thông tin cá nhân
      </h2>

      {savedMessage ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-3.5 py-2.5 text-xs text-[#0B6E4F] sm:text-sm dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{savedMessage}</span>
        </div>
      ) : null}

      {submitError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{submitError}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="profile-email" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
          Email tài khoản
        </label>
        <input
          id="profile-email"
          type="email"
          readOnly
          value={profile.user.email}
          className="lms-input h-11 cursor-not-allowed bg-[#F5F5F5] text-sm text-[#66636F] dark:bg-[#22202B] dark:text-[#A39FB0]"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="profile-full-name" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
          Họ và tên
        </label>
        <input
          id="profile-full-name"
          type="text"
          autoComplete="name"
          aria-invalid={errors.fullName ? "true" : undefined}
          className="lms-input h-11 text-sm"
          {...register("fullName")}
        />
        {errors.fullName ? (
          <p role="alert" className="text-xs font-medium text-[#B3261E] dark:text-[#FF9389]">
            {errors.fullName.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="profile-phone" className="block text-xs font-medium text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
          Số điện thoại liên hệ
        </label>
        <div className="relative">
          <Phone
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]"
            aria-hidden={true}
          />
          <input
            id="profile-phone"
            type="tel"
            autoComplete="tel"
            placeholder="Ví dụ: 0901234567"
            aria-invalid={errors.phone ? "true" : undefined}
            className="lms-input h-11 w-full pl-10 text-sm"
            {...register("phone")}
          />
        </div>
        {errors.phone ? (
          <p role="alert" className="text-xs font-medium text-[#B3261E] dark:text-[#FF9389]">
            {errors.phone.message}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
        <button
          type="submit"
          disabled={updateMutation.isPending || !isDirty}
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          {updateMutation.isPending ? "Đang lưu thay đổi..." : "Lưu thay đổi"}
        </button>
      </div>
    </form>
  );
}

function StudentPasswordChangeSection() {
  const { logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const currentPasswordId = useId();
  const newPasswordId = useId();
  const confirmPasswordId = useId();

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
        "Mật khẩu mới phải có ít nhất 8 ký tự, tối đa 128 ký tự, gồm chữ hoa, chữ thường, số và ít nhất một ký tự đặc biệt.",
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
    } catch (err) {
      setPasswordError(getFriendlyErrorMessage(err));
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="student-change-password-heading"
      className="lms-card p-6 lg:col-span-12"
    >
      <div className="flex items-center gap-3 border-b border-[#E2E0E8] pb-4 dark:border-[#2B2936]">
        <div className="rise-chamfer-sm flex h-9 w-9 shrink-0 items-center justify-center bg-[#FBF0D9] text-[#855400] dark:bg-[#33240C] dark:text-[#F2BD55]">
          <Lock className="h-4 w-4" aria-hidden={true} />
        </div>
        <div>
          <h2
            id="student-change-password-heading"
            className="text-[15px] font-bold text-[#17161C] dark:text-[#F5F5F5]"
          >
            Đổi Mật khẩu Tài khoản
          </h2>
        </div>
      </div>

      <form noValidate onSubmit={handlePasswordSubmit} className="mt-4 space-y-4">
        {passwordSuccess ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-3.5 py-2.5 text-xs font-medium text-[#0B6E4F] sm:text-sm dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{passwordSuccess}</span>
          </div>
        ) : null}

        {passwordError ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs font-medium text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden={true} />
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
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]"
                aria-hidden={true}
              />
              <input
                id={currentPasswordId}
                type={showCurrentPassword ? "text" : "password"}
                required
                autoComplete="current-password"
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
                  <EyeOff className="h-4 w-4" aria-hidden={true} />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden={true} />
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
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]"
                aria-hidden={true}
              />
              <input
                id={newPasswordId}
                type={showNewPassword ? "text" : "password"}
                required
                autoComplete="new-password"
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
                  <EyeOff className="h-4 w-4" aria-hidden={true} />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden={true} />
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
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66636F]"
                aria-hidden={true}
              />
              <input
                id={confirmPasswordId}
                type={showConfirmPassword ? "text" : "password"}
                required
                autoComplete="new-password"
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
                  <EyeOff className="h-4 w-4" aria-hidden={true} />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden={true} />
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-4 py-3 text-xs text-[#47454F] sm:flex-1 dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
            <div className="flex items-center gap-1.5 font-semibold text-[#17161C] dark:text-[#F5F5F5]">
              <ShieldAlert
                className="h-3.5 w-3.5 text-[#855400] dark:text-[#F2BD55]"
                aria-hidden={true}
              />
              <span>Tiêu chuẩn bảo mật mật khẩu:</span>
            </div>
            <ul className="mt-1 list-inside list-disc space-y-0.5 text-[11px] text-[#66636F] dark:text-[#A39FB0]">
              <li>Tối thiểu 8 ký tự, tối đa 128 ký tự.</li>
              <li>
                Bao gồm ít nhất: 1 chữ hoa, 1 chữ thường, 1 chữ số và 1 ký tự đặc biệt.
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
            <Lock className="h-4 w-4" aria-hidden={true} />
            {passwordSaving ? "Đang cập nhật mật khẩu..." : "Xác nhận đổi mật khẩu"}
          </button>
        </div>
      </form>
    </section>
  );
}

export default function StudentProfilePage() {
  const profileQuery = useQuery({
    queryKey: studentKeys.profile,
    queryFn: () => authApi.getStudentProfile(),
  });

  const profile = profileQuery.data;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Hồ sơ"
        title="học viên"
        subtitle="Thông tin tài khoản, hạn mức gia hạn và thiết lập hiển thị cá nhân."
      />

      <QueryState
        isLoading={profileQuery.isLoading}
        isError={profileQuery.isError}
        error={profileQuery.error}
        onRetry={() => void profileQuery.refetch()}
        loadingLabel="Đang tải hồ sơ học viên..."
      >
        {profile ? (
          <div className="grid items-stretch gap-5 lg:grid-cols-12">
            <section aria-label="Thông tin học tập tổng hợp" className="lg:col-span-5">
              <article className="lms-card h-full justify-between space-y-4 p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="rise-chamfer-sm flex h-11 w-11 shrink-0 items-center justify-center bg-[#ECE9FD] text-[#5538EE] dark:bg-[#231C4A] dark:text-[#A998FF]">
                      <UserCircle2 className="h-6 w-6" aria-hidden={true} />
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-bold text-[#17161C] dark:text-[#F5F5F5]">
                        {profile.user.fullName}
                      </h2>
                      <p className="truncate text-xs text-[#66636F] dark:text-[#A39FB0]">
                        {profile.user.email}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={profile.user.status} />
                </div>

                <dl className="grid gap-2.5 border-t border-[#E2E0E8] pt-4 text-xs sm:text-sm dark:border-[#2B2936]">
                  <div className="flex items-center justify-between">
                    <dt className="text-[#66636F] dark:text-[#A39FB0]">Số điện thoại</dt>
                    <dd className="font-semibold tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
                      {profile.user.phone || "Chưa cập nhật"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#66636F] dark:text-[#A39FB0]">Mục tiêu IELTS Band</dt>
                    <dd className="font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                      {profile.targetBand ? `Band ${profile.targetBand.toFixed(1)}` : "Chưa đặt"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#66636F] dark:text-[#A39FB0]">Khóa học đang tham gia</dt>
                    <dd className="font-semibold tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
                      {profile.enrolledCoursesCount}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#66636F] dark:text-[#A39FB0]">Điểm phạt đang hiệu lực</dt>
                    <dd className="font-semibold tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
                      {profile.activePenaltiesCount}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#66636F] dark:text-[#A39FB0]">Gia hạn đã dùng trong tháng</dt>
                    <dd className="font-semibold tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
                      {profile.extensionsUsedThisMonth} / {profile.maxExtensionsPerMonth} lượt
                    </dd>
                  </div>
                </dl>
              </article>
            </section>

            <div className="lg:col-span-7">
              <ProfileEditForm profile={profile} />
            </div>

            <StudentPasswordChangeSection />
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}
