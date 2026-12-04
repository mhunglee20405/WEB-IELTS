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
    <div className="space-y-4">
      <PageHeader
        title="Cấu hình & Sức khỏe hệ thống"
        subtitle="Trạng thái kết nối backend và tùy chỉnh 4 tham số quy chế học vụ cốt lõi."
        actions={
          <button
            type="button"
            disabled={healthQuery.isFetching}
            onClick={() => void healthQuery.refetch()}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${healthQuery.isFetching ? "animate-spin" : ""}`}
              aria-hidden={true}
            />
            Kiểm tra lại trạng thái
          </button>
        }
      />

      <section
        aria-label="Trạng thái máy chủ backend"
        className="grid gap-3 md:grid-cols-2"
      >
        <div className="lms-card space-y-1.5 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-950">
              <Activity className="h-4 w-4 shrink-0 text-blue-700" aria-hidden={true} />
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
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <div>
              Phiên bản:{" "}
              <strong className="text-slate-900">{live?.version ?? "—"}</strong>
            </div>
            <div>
              Kiểm tra lúc:{" "}
              <strong className="text-slate-900">
                {live?.timestamp ? formatVnDateTime(live.timestamp) : "—"}
              </strong>
            </div>
          </dl>
        </div>

        <div className="lms-card space-y-1.5 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-950">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden={true} />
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
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <div>
              Chế độ API Frontend:{" "}
              <strong className="uppercase text-slate-900">{env.NEXT_PUBLIC_API_MODE}</strong>
            </div>
            <div>
              Endpoint Base:{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-800">
                {env.NEXT_PUBLIC_API_BASE_URL}
              </code>
            </div>
          </dl>
        </div>
      </section>

      <section className="lms-card space-y-4 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-950">
              Quy chế học vụ hệ thống (Đồng bộ Backend)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Thay đổi có hiệu lực ngay cho các bài giao mới, lượt chấm điểm mới, hạn mức xin gia hạn và quét quá hạn kế tiếp.
            </p>
          </div>
          {settingsQuery.data?.updatedAt ? (
            <span className="text-xs text-slate-500">
              Cập nhật lần cuối: {formatVnDateTime(settingsQuery.data.updatedAt)}
            </span>
          ) : null}
        </div>

        {validationError || saveSettingsMutation.isError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-900"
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
            className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{saveSuccessMessage}</span>
          </div>
        ) : null}

        <form onSubmit={handleSavePolicy} noValidate className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            {/* Core 1: Cửa sổ bài tập hằng ngày */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-800">
                  1. Cửa sổ bài tập hằng ngày
                </h3>
                <span className="text-[11px] font-medium text-slate-600">
                  {dailyOpenTimeHm} – {windowPreview?.displayEndTime ?? "06:00 (+1d)"} ({dailyWindowHours} giờ)
                </span>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="policy-open-time"
                    className="block text-xs font-medium text-slate-800"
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
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-950 tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="policy-window-hours"
                    className="block text-xs font-medium text-slate-800"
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
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-950 tabular-nums"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Áp dụng theo giờ Việt Nam ({activeTimezone}) cho các bài giao mới chưa chỉ định hạn riêng.
              </p>
            </div>

            {/* Core 2: Ngưỡng qua bài & mở đáp án */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-800">
                  2. Ngưỡng qua bài &amp; mở đáp án
                </h3>
                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-900 tabular-nums">
                  Từ {passScorePercent}% trở lên
                </span>
              </div>
              <div>
                <label
                  htmlFor="policy-pass-score"
                  className="block text-xs font-medium text-slate-800"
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
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-950 tabular-nums"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Học viên đạt ngưỡng này sẽ tự động mở khóa đáp án giải thích và bài dịch mẫu tham khảo.
              </p>
            </div>

            {/* Core 3: Hạn mức xin gia hạn */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-800">
                  3. Hạn mức xin gia hạn
                </h3>
                <span className="text-xs font-semibold text-slate-800 tabular-nums">
                  {maxExtensionsPerMonth === 0
                    ? "Tạm khóa (0 lượt)"
                    : `${maxExtensionsPerMonth} lượt / tháng / học viên`}
                </span>
              </div>
              <div>
                <label
                  htmlFor="policy-max-extensions"
                  className="block text-xs font-medium text-slate-800"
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
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-950 tabular-nums"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Tự động làm mới vào đầu mỗi tháng dương lịch. Đặt 0 để tạm khóa xin gia hạn tự động.
              </p>
            </div>

            {/* Core 4: Quy tắc phạt quá hạn */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-800">
                  4. Quy tắc phạt quá hạn
                </h3>
                <span className="text-xs font-semibold text-slate-800 tabular-nums">
                  {overduePenaltyPoints === 0
                    ? "Tắt cộng phạt (0 điểm)"
                    : `+${overduePenaltyPoints} điểm / bài quá hạn`}
                </span>
              </div>
              <div>
                <label
                  htmlFor="policy-overdue-penalty"
                  className="block text-xs font-medium text-slate-800"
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
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-950 tabular-nums"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Số điểm phạt cộng vào hồ sơ khi học viên để quá hạn bài tập. Đặt 0 để tắt cộng điểm phạt mới.
              </p>
            </div>
          </div>

          {/* Read-only System Invariants */}
          <dl className="grid gap-2.5 sm:grid-cols-2 text-sm">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden={true} />
                Múi giờ chuẩn hệ thống (Cố định)
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-950">
                {activeTimezone} (GMT+7)
              </dd>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden={true} />
                Giới hạn khóa học 1:1 (Cố định)
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-950">
                Tối đa {oneOnOneLimit} học viên hoạt động
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={saveSettingsMutation.isPending}
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
              Khôi phục mặc định
            </button>
            <button
              type="submit"
              disabled={saveSettingsMutation.isPending}
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              <Save className="h-3.5 w-3.5" aria-hidden={true} />
              {saveSettingsMutation.isPending ? "Đang lưu..." : "Lưu quy chế học vụ"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
