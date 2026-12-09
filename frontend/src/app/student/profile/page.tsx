"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, ShieldAlert, UserCircle2 } from "lucide-react";
import { useState } from "react";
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
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}

