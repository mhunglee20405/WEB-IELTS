"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
} from "lucide-react";
import { buttonVariants, PageHeader, StatusBadge } from "@/components/ui";
import { healthApi, systemApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { adminKeys, studentKeys, systemKeys } from "@/lib/api/query-keys";
import {
  DEFAULT_ACADEMIC_POLICY_SETTINGS,
  type UpdateAcademicPolicyRequest,
} from "@/lib/api/types";
import { env } from "@/lib/env";
import {
  DEFAULT_TIMEZONE,
  formatVnDateTime,
  getVnDailyWindowSync,
} from "@/lib/time/vn-time";

export default function AdminSettingsPage() {
  const queryClient = useQueryClient();
  const hasUserEditedRef = useRef(false);

  const [dailyOpenTimeHm, setDailyOpenTimeHm] = useState(
    DEFAULT_ACADEMIC_POLICY_SETTINGS.dailyOpenTimeHm,
  );
  const [dailyWindowHours, setDailyWindowHours] = useState<number>(
    DEFAULT_ACADEMIC_POLICY_SETTINGS.dailyWindowHours,
  );
  const [passScorePercent, setPassScorePercent] = useState<number>(
    DEFAULT_ACADEMIC_POLICY_SETTINGS.passScorePercent,
  );
  const [maxExtensionsPerMonth, setMaxExtensionsPerMonth] = useState<number>(
    DEFAULT_ACADEMIC_POLICY_SETTINGS.maxExtensionsPerMonth,
  );
  const [overduePenaltyPoints, setOverduePenaltyPoints] = useState<number>(
    DEFAULT_ACADEMIC_POLICY_SETTINGS.overduePenaltyPoints,
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: adminKeys.health,
    queryFn: async () => {
      const [live, ready] = await Promise.allSettled([
        healthApi.live(),
        healthApi.ready(),
      ]);
      return {
        live: live.status === "fulfilled" ? live.value : null,
        ready: ready.status === "fulfilled" ? ready.value : null,
      };
    },
  });

  const settingsQuery = useQuery({
    queryKey: adminKeys.systemSettings,
    queryFn: () => systemApi.getSettings(),
  });

  useEffect(() => {
    if (!settingsQuery.data || hasUserEditedRef.current) return;
    setDailyOpenTimeHm(settingsQuery.data.dailyOpenTimeHm);
    setDailyWindowHours(settingsQuery.data.dailyWindowHours);
    setPassScorePercent(settingsQuery.data.passScorePercent);
    setMaxExtensionsPerMonth(settingsQuery.data.maxExtensionsPerMonth);
    setOverduePenaltyPoints(settingsQuery.data.overduePenaltyPoints);
  }, [settingsQuery.data]);

  const saveSettingsMutation = useMutation({
    mutationFn: (payload: UpdateAcademicPolicyRequest) =>
      systemApi.updateSettings(payload),
    onSuccess: async (updated) => {
      hasUserEditedRef.current = false;
      setDailyOpenTimeHm(updated.dailyOpenTimeHm);
      setDailyWindowHours(updated.dailyWindowHours);
      setPassScorePercent(updated.passScorePercent);
      setMaxExtensionsPerMonth(updated.maxExtensionsPerMonth);
      setOverduePenaltyPoints(updated.overduePenaltyPoints);
      setValidationError(null);
      setSaveSuccessMessage(
        "Đã lưu cấu hình quy chế học vụ thành công. Hệ thống đã áp dụng ngay lập tức.",
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.systemSettings }),
        queryClient.invalidateQueries({ queryKey: systemKeys.settings }),
        queryClient.invalidateQueries({ queryKey: studentKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: studentKeys.profile }),
      ]);
    },
  });

  const windowPreview = useMemo(() => {
    try {
      return getVnDailyWindowSync("2026-12-04", dailyOpenTimeHm, dailyWindowHours);
    } catch {
      return null;
    }
  }, [dailyOpenTimeHm, dailyWindowHours]);

  const handleResetDefaults = () => {
    hasUserEditedRef.current = true;
    setDailyOpenTimeHm(DEFAULT_ACADEMIC_POLICY_SETTINGS.dailyOpenTimeHm);
    setDailyWindowHours(DEFAULT_ACADEMIC_POLICY_SETTINGS.dailyWindowHours);
    setPassScorePercent(DEFAULT_ACADEMIC_POLICY_SETTINGS.passScorePercent);
    setMaxExtensionsPerMonth(DEFAULT_ACADEMIC_POLICY_SETTINGS.maxExtensionsPerMonth);
    setOverduePenaltyPoints(DEFAULT_ACADEMIC_POLICY_SETTINGS.overduePenaltyPoints);
    setValidationError(null);
    setSaveSuccessMessage(null);
  };

  const handleSavePolicy = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaveSuccessMessage(null);

    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(dailyOpenTimeHm.trim())) {
      setValidationError(
        "Giờ mở bài hằng ngày phải đúng định dạng HH:mm (từ 00:00 đến 23:59).",
      );
      return;
    }
    if (
      !Number.isInteger(dailyWindowHours) ||
      dailyWindowHours < 1 ||
      dailyWindowHours > 168
    ) {
      setValidationError("Thời lượng làm bài phải là số nguyên từ 1 đến 168 giờ.");
      return;
    }
    if (
      !Number.isInteger(passScorePercent) ||
      passScorePercent < 1 ||
      passScorePercent > 100
    ) {
      setValidationError("Ngưỡng qua bài & mở đáp án phải từ 1% đến 100%.");
      return;
    }
    if (
      !Number.isInteger(maxExtensionsPerMonth) ||
      maxExtensionsPerMonth < 0 ||
      maxExtensionsPerMonth > 20
    ) {
      setValidationError("Hạn mức xin gia hạn phải từ 0 đến 20 lượt / tháng.");
      return;
    }
    if (
      !Number.isInteger(overduePenaltyPoints) ||
      overduePenaltyPoints < 0 ||
      overduePenaltyPoints > 10
    ) {
      setValidationError("Điểm phạt quá hạn phải từ 0 đến 10 điểm.");
      return;
    }

    setValidationError(null);
    saveSettingsMutation.mutate({
      dailyOpenTimeHm: dailyOpenTimeHm.trim(),
      dailyWindowHours,
      passScorePercent,
      maxExtensionsPerMonth,
      overduePenaltyPoints,
    });
  };

  const live = healthQuery.data?.live;
  const ready = healthQuery.data?.ready;
  const activeTimezone = settingsQuery.data?.timezone ?? DEFAULT_TIMEZONE;
  const oneOnOneLimit =
    settingsQuery.data?.oneOnOneMaxStudents ??
    DEFAULT_ACADEMIC_POLICY_SETTINGS.oneOnOneMaxStudents;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Cấu hình"
        title="& Sức khỏe hệ thống"
        subtitle="Trạng thái kết nối backend và tùy chỉnh 4 tham số quy chế học vụ cốt lõi."
        actions={
          <button
            type="button"
            disabled={healthQuery.isFetching}
            onClick={() => void healthQuery.refetch()}
            className={buttonVariants({ variant: "secondary", size: "md" })}
          >
            <RefreshCw
              className={`h-4 w-4 ${healthQuery.isFetching ? "animate-spin" : ""}`}
              aria-hidden={true}
            />
            Kiểm tra lại trạng thái
          </button>
        }
      />

      <section
        aria-label="Trạng thái máy chủ backend"
        className="grid gap-4 md:grid-cols-2"
      >
        <div className="lms-card space-y-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#17161C] dark:text-[#F5F5F5]">
              <Activity className="h-4 w-4 shrink-0 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
              Liveness Probe (/health/live)
            </h2>
            <StatusBadge
              status={live?.status === "ok" ? "active" : "suspended"}
              labelOverride={
                healthQuery.isLoading
                  ? "Đang kiểm tra"
                  : live?.status === "ok"
                    ? "Hoạt động (OK)"
                    : "Mất kết nối"
              }
            />
          </div>
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#66636F] dark:text-[#A39FB0]">
            <div>
              Phiên bản:{" "}
              <strong className="text-[#17161C] dark:text-[#F5F5F5]">{live?.version ?? "—"}</strong>
            </div>
            <div>
              Kiểm tra lúc:{" "}
              <strong className="tabular-nums text-[#17161C] dark:text-[#F5F5F5]">
                {live?.timestamp ? formatVnDateTime(live.timestamp) : "—"}
              </strong>
            </div>
          </dl>
        </div>

        <div className="lms-card space-y-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#17161C] dark:text-[#F5F5F5]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0B6E4F] dark:text-[#5FD3A6]" aria-hidden={true} />
              Readiness Probe (/health/ready)
            </h2>
            <StatusBadge
              status={ready?.status === "ok" ? "active" : "suspended"}
              labelOverride={
                healthQuery.isLoading
                  ? "Đang kiểm tra"
                  : ready?.status === "ok"
                    ? "Sẵn sàng (READY)"
                    : "Chưa sẵn sàng"
              }
            />
          </div>
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#66636F] dark:text-[#A39FB0]">
            <div>
              Chế độ API Frontend:{" "}
              <strong className="uppercase text-[#17161C] dark:text-[#F5F5F5]">{env.NEXT_PUBLIC_API_MODE}</strong>
            </div>
            <div>
              Endpoint Base:{" "}
              <code className="rounded-[2px] bg-[#F5F5F5] px-1.5 py-0.5 text-[#17161C] dark:bg-[#22202B] dark:text-[#E2E0E8]">
                {env.NEXT_PUBLIC_API_BASE_URL}
              </code>
            </div>
          </dl>
        </div>
      </section>

      <section className="lms-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]">
            Quy chế học vụ hệ thống (Đồng bộ Backend)
          </h2>
          {settingsQuery.data?.updatedAt ? (
            <span className="text-xs tabular-nums text-[#66636F] dark:text-[#A39FB0]">
              Cập nhật lần cuối: {formatVnDateTime(settingsQuery.data.updatedAt)}
            </span>
          ) : null}
        </div>

        {validationError || saveSettingsMutation.isError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-4 py-3 text-xs font-medium text-[#B3261E] dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>
              {validationError ?? getFriendlyErrorMessage(saveSettingsMutation.error)}
            </span>
          </div>
        ) : null}

        {saveSuccessMessage ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-4 py-3 text-xs font-medium text-[#0B6E4F] dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{saveSuccessMessage}</span>
          </div>
        ) : null}

        <form onSubmit={handleSavePolicy} noValidate className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            {/* Core 1: Cửa sổ bài tập hằng ngày */}
            <div className="space-y-3 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5]/60 p-4 dark:border-[#2B2936] dark:bg-[#22202B]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#3A22C4] dark:text-[#A998FF]">
                  1. Cửa sổ bài tập hằng ngày
                </h3>
                <span className="text-[11px] font-medium tabular-nums text-[#47454F] dark:text-[#C9C7D1]">
                  {dailyOpenTimeHm} – {windowPreview?.displayEndTime ?? "06:00 (+1d)"} ({dailyWindowHours} giờ)
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="policy-open-time"
                    className="block text-xs font-medium text-[#17161C] dark:text-[#E2E0E8]"
                  >
                    Giờ mở bài hằng ngày
                  </label>
                  <input
                    id="policy-open-time"
                    type="time"
                    value={dailyOpenTimeHm}
                    onChange={(e) => {
                      hasUserEditedRef.current = true;
                      setDailyOpenTimeHm(e.target.value);
                    }}
                    className="lms-input mt-1.5 h-11 font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="policy-window-hours"
                    className="block text-xs font-medium text-[#17161C] dark:text-[#E2E0E8]"
                  >
                    Thời lượng làm bài (giờ)
                  </label>
                  <input
                    id="policy-window-hours"
                    type="number"
                    min={1}
                    max={168}
                    step={1}
                    value={Number.isNaN(dailyWindowHours) ? "" : dailyWindowHours}
                    onChange={(e) => {
                      hasUserEditedRef.current = true;
                      setDailyWindowHours(
                        e.target.value === "" ? 0 : Math.trunc(Number(e.target.value)),
                      );
                    }}
                    className="lms-input mt-1.5 h-11 font-semibold tabular-nums"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                Áp dụng theo giờ Việt Nam ({activeTimezone}) cho các bài giao mới chưa chỉ định hạn riêng.
              </p>
            </div>

            {/* Core 2: Ngưỡng qua bài & mở đáp án */}
            <div className="space-y-3 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5]/60 p-4 dark:border-[#2B2936] dark:bg-[#22202B]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#3A22C4] dark:text-[#A998FF]">
                  2. Ngưỡng qua bài &amp; mở đáp án
                </h3>
                <span className="rounded-[2px] bg-[#ECE9FD] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#3A22C4] dark:bg-[#231C4A] dark:text-[#A998FF]">
                  Từ {passScorePercent}% trở lên
                </span>
              </div>
              <div>
                <label
                  htmlFor="policy-pass-score"
                  className="block text-xs font-medium text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Ngưỡng qua bài &amp; mở đáp án (%)
                </label>
                <input
                  id="policy-pass-score"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={Number.isNaN(passScorePercent) ? "" : passScorePercent}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setPassScorePercent(
                      e.target.value === "" ? 0 : Math.trunc(Number(e.target.value)),
                    );
                  }}
                  className="lms-input mt-1.5 h-11 font-semibold tabular-nums"
                />
              </div>
              <p className="text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                Học viên đạt ngưỡng này sẽ tự động mở khóa đáp án giải thích và bài dịch mẫu tham khảo.
              </p>
            </div>

            {/* Core 3: Hạn mức xin gia hạn */}
            <div className="space-y-3 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5]/60 p-4 dark:border-[#2B2936] dark:bg-[#22202B]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#3A22C4] dark:text-[#A998FF]">
                  3. Hạn mức xin gia hạn
                </h3>
                <span className="text-xs font-semibold tabular-nums text-[#17161C] dark:text-[#E2E0E8]">
                  {maxExtensionsPerMonth === 0
                    ? "Tạm khóa (0 lượt)"
                    : `${maxExtensionsPerMonth} lượt / tháng / học viên`}
                </span>
              </div>
              <div>
                <label
                  htmlFor="policy-max-extensions"
                  className="block text-xs font-medium text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Hạn mức xin gia hạn (lượt/tháng)
                </label>
                <input
                  id="policy-max-extensions"
                  type="number"
                  min={0}
                  max={20}
                  step={1}
                  value={Number.isNaN(maxExtensionsPerMonth) ? "" : maxExtensionsPerMonth}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setMaxExtensionsPerMonth(
                      e.target.value === "" ? 0 : Math.trunc(Number(e.target.value)),
                    );
                  }}
                  className="lms-input mt-1.5 h-11 font-semibold tabular-nums"
                />
              </div>
              <p className="text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                Tự động làm mới vào đầu mỗi tháng dương lịch. Đặt 0 để tạm khóa xin gia hạn tự động.
              </p>
            </div>

            {/* Core 4: Quy tắc phạt quá hạn */}
            <div className="space-y-3 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5]/60 p-4 dark:border-[#2B2936] dark:bg-[#22202B]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#3A22C4] dark:text-[#A998FF]">
                  4. Quy tắc phạt quá hạn
                </h3>
                <span className="text-xs font-semibold tabular-nums text-[#17161C] dark:text-[#E2E0E8]">
                  {overduePenaltyPoints === 0
                    ? "Tắt cộng phạt (0 điểm)"
                    : `+${overduePenaltyPoints} điểm / bài quá hạn`}
                </span>
              </div>
              <div>
                <label
                  htmlFor="policy-overdue-penalty"
                  className="block text-xs font-medium text-[#17161C] dark:text-[#E2E0E8]"
                >
                  Điểm phạt quá hạn
                </label>
                <input
                  id="policy-overdue-penalty"
                  type="number"
                  min={0}
                  max={10}
                  step={1}
                  value={Number.isNaN(overduePenaltyPoints) ? "" : overduePenaltyPoints}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setOverduePenaltyPoints(
                      e.target.value === "" ? 0 : Math.trunc(Number(e.target.value)),
                    );
                  }}
                  className="lms-input mt-1.5 h-11 font-semibold tabular-nums"
                />
              </div>
              <p className="text-[11px] text-[#66636F] dark:text-[#A39FB0]">
                Số điểm phạt cộng vào hồ sơ khi học viên để quá hạn bài tập. Đặt 0 để tắt cộng điểm phạt mới.
              </p>
            </div>
          </div>

          {/* Read-only System Invariants */}
          <dl className="grid gap-3 sm:grid-cols-2 text-sm">
            <div className="rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-4 py-3 dark:border-[#2B2936] dark:bg-[#22202B]">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">
                <Lock className="h-3.5 w-3.5 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
                Múi giờ chuẩn hệ thống (Cố định)
              </dt>
              <dd className="mt-1 font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                {activeTimezone} (GMT+7)
              </dd>
            </div>
            <div className="rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-4 py-3 dark:border-[#2B2936] dark:bg-[#22202B]">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-[#66636F] dark:text-[#A39FB0]">
                <Lock className="h-3.5 w-3.5 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
                Giới hạn khóa học 1:1 (Cố định)
              </dt>
              <dd className="mt-1 font-semibold text-[#17161C] dark:text-[#F5F5F5]">
                Tối đa {oneOnOneLimit} học viên hoạt động
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={saveSettingsMutation.isPending}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <RotateCcw className="h-4 w-4" aria-hidden={true} />
              Khôi phục mặc định
            </button>
            <button
              type="submit"
              disabled={saveSettingsMutation.isPending}
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <Save className="h-4 w-4" aria-hidden={true} />
              {saveSettingsMutation.isPending ? "Đang lưu..." : "Lưu quy chế học vụ"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
