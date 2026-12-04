"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Info, ShieldAlert, UserCircle2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import { PageHeader, QueryState, StatusBadge } from "@/components/ui";
import { authApi, usersApi } from "@/lib/api/endpoints";
import { ApiError, getFriendlyErrorMessage } from "@/lib/api/error";
import { studentKeys } from "@/lib/api/query-keys";
import {
  ProfileUpdateFormSchema,
  type ProfileUpdateFormValues,
} from "@/lib/api/schemas";
import type { StudentProfile } from "@/lib/api/types";
import { DEFAULT_TIMEZONE } from "@/lib/time/vn-time";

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
      timezone: currentTimezone,
    },
  });

  const updateMutation = useMutation({
    mutationFn: (values: ProfileUpdateFormValues) =>
      usersApi.updateOwnProfile({
        fullName: values.fullName.trim(),
      }),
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
      className="lms-card space-y-3.5 p-4"
      aria-labelledby="profile-form-heading"
    >
      <div className="space-y-0.5">
        <h2 id="profile-form-heading" className="text-base font-semibold text-slate-900">
          Cập nhật thông tin cá nhân
        </h2>
        <p className="text-xs text-slate-600">
          Các trường quyền hạn (vai trò, trạng thái khóa, mục tiêu lớp) do Quản trị viên quản lý.
        </p>
      </div>

      {savedMessage ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-950 sm:text-sm"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden={true} />
          <span>{savedMessage}</span>
        </div>
      ) : null}

      {submitError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-950 sm:text-sm"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden={true} />
          <span>{submitError}</span>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="profile-email" className="block text-xs font-medium text-slate-800 sm:text-sm">
            Email tài khoản
          </label>
          <input
            id="profile-email"
            type="email"
            readOnly
            value={profile.user.email}
            className="lms-input h-9 cursor-not-allowed bg-slate-100 py-1.5 text-sm text-slate-600"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="profile-timezone" className="block text-xs font-medium text-slate-800 sm:text-sm">
            Múi giờ hiển thị cá nhân (chỉ đọc)
          </label>
          <input
            id="profile-timezone"
            type="text"
            readOnly
            aria-describedby="profile-timezone-hint"
            value={currentTimezone}
            className="lms-input h-9 cursor-not-allowed bg-slate-100 py-1.5 text-sm text-slate-600"
          />
          <p id="profile-timezone-hint" className="text-xs text-slate-500">
            Cố định theo hệ thống (Asia/Ho_Chi_Minh).
          </p>
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="profile-full-name" className="block text-xs font-medium text-slate-800 sm:text-sm">
          Họ và tên
        </label>
        <input
          id="profile-full-name"
          type="text"
          autoComplete="name"
          aria-describedby="profile-full-name-hint"
          aria-invalid={errors.fullName ? "true" : undefined}
          className="lms-input h-9 py-1.5 text-sm"
          {...register("fullName")}
        />
        <p id="profile-full-name-hint" className="text-xs text-slate-600">
          Hiển thị trên bài nộp, lịch học và thông báo với giáo viên.
        </p>
        {errors.fullName ? (
          <p role="alert" className="text-xs font-medium text-red-700">
            {errors.fullName.message}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="submit"
          disabled={updateMutation.isPending || !isDirty}
          className="inline-flex h-9 min-h-9 items-center justify-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {updateMutation.isPending ? "Đang lưu thay đổi..." : "Lưu thay đổi"}
        </button>
      </div>
    </form>
  );
}

export default function StudentProfilePage() {
  const profileQuery = useQuery({
    queryKey: studentKeys.profile,
    queryFn: () => authApi.getStudentProfile(),
  });

  const profile = profileQuery.data;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hồ sơ học viên"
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
          <div className="grid gap-4 lg:grid-cols-5">
            <section aria-label="Thông tin học tập tổng hợp" className="space-y-3 lg:col-span-2">
              <article className="lms-card space-y-3 p-4">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 text-blue-800">
                      <UserCircle2 className="h-6 w-6" aria-hidden={true} />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 sm:text-base">
                        {profile.user.fullName}
                      </h2>
                      <p className="text-xs text-slate-600">{profile.user.email}</p>
                    </div>
                  </div>
                  <StatusBadge status={profile.user.status} />
                </div>

                <dl className="grid gap-2 border-t border-slate-100 pt-2.5 text-xs sm:text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">Mục tiêu IELTS Band</dt>
                    <dd className="font-semibold text-slate-900">
                      {profile.targetBand ? `Band ${profile.targetBand.toFixed(1)}` : "Chưa đặt"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">Khóa học đang tham gia</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">
                      {profile.enrolledCoursesCount}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">Điểm phạt đang hiệu lực</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">
                      {profile.activePenaltiesCount}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">Gia hạn đã dùng trong tháng</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">
                      {profile.extensionsUsedThisMonth} / {profile.maxExtensionsPerMonth} lượt
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <Info className="h-3.5 w-3.5 shrink-0 text-slate-600" aria-hidden={true} />
                  <span>
                    Múi giờ chuẩn khóa/mở bài tập và tính lượt gia hạn:{" "}
                    <strong className="font-semibold text-slate-800">Asia/Ho_Chi_Minh</strong>.
                  </span>
                </div>
              </article>
            </section>

            <div className="lg:col-span-3">
              <ProfileEditForm profile={profile} />
            </div>
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}

