"use client";

import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Headphones,
  Languages,
  Send,
  ShieldAlert,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  buttonVariants,
  MetaTag,
  PageHeader,
  Pagination,
  QueryState,
  StatusBadge,
} from "@/components/ui";
import { assignmentsApi, authApi, extensionsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { studentKeys } from "@/lib/api/query-keys";
import {
  MAX_EXTENSIONS_PER_MONTH,
  type ExtendableDayOption,
  type ExtensionRequestItem,
  type StudentAssignmentSummary,
} from "@/lib/api/types";
import { canExtendAssignment } from "@/lib/student/assignment-access";
import { useNowMs } from "@/lib/time/use-now";
import {
  formatDateKeyVi,
  formatVnDateTime,
  getMonthKeyInTimezone,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_EXTENSION_DAYS = 7;
const MAX_EXTENSION_MS = MAX_EXTENSION_DAYS * DAY_MS;
const EXTEND_DAY_OPTIONS = [1, 2, 3, 5, 7] as const;

type ExtensionModeTab = "day" | "single";

function formatVnDateTimeLocalValue(input: Date | string | number): string {
  const parts = getZonedDateParts(input, "Asia/Ho_Chi_Minh");
  const yyyy = String(parts.year).padStart(4, "0");
  const mm = String(parts.month).padStart(2, "0");
  const dd = String(parts.day).padStart(2, "0");
  const hh = String(parts.hour).padStart(2, "0");
  const min = String(parts.minute).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function parseVnDateTimeLocalToUtcMs(localValue: string): number {
  const trimmed = localValue.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return Number.NaN;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  const utcShifted = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    utcShifted.getUTCFullYear() !== year ||
    utcShifted.getUTCMonth() !== month - 1 ||
    utcShifted.getUTCDate() !== day
  ) {
    return Number.NaN;
  }
  return utcShifted.getTime() - 7 * 60 * 60 * 1000;
}

function getNextMonthResetLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return "01 tháng sau";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const next = new Date(Date.UTC(year, month, 1));
  const nextMm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const nextYyyy = next.getUTCFullYear();
  return `01/${nextMm}/${nextYyyy}`;
}

function shiftIsoByDays(iso: string, days: number): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms + days * DAY_MS).toISOString();
}

function computeDeadlineBoundsForAssignment(
  assignment: StudentAssignmentSummary | null,
  nowMs: number,
) {
  const rawDueMs = assignment ? Date.parse(assignment.effectiveDueAt) : Number.NaN;
  const currentDueMs = Number.isNaN(rawDueMs) ? null : rawDueMs;
  const baseFloorMs = currentDueMs !== null ? Math.max(currentDueMs, nowMs) : nowMs;
  const minDeadlineMs = Math.ceil((baseFloorMs + 60_000) / 60_000) * 60_000;
  const maxDeadlineMs = currentDueMs !== null ? currentDueMs + MAX_EXTENSION_MS : null;
  const maxDeadlineLocalValue =
    maxDeadlineMs !== null ? formatVnDateTimeLocalValue(maxDeadlineMs) : "";

  const desiredDefaultMs = Math.ceil((baseFloorMs + DAY_MS) / 60_000) * 60_000;
  const defaultRequestedLocalValue =
    maxDeadlineMs !== null && desiredDefaultMs > maxDeadlineMs
      ? maxDeadlineLocalValue
      : formatVnDateTimeLocalValue(desiredDefaultMs);

  return {
    currentDueMs,
    minDeadlineMs,
    maxDeadlineMs,
    minDeadlineLocalValue: formatVnDateTimeLocalValue(minDeadlineMs),
    maxDeadlineLocalValue,
    defaultRequestedLocalValue,
  };
}

interface GroupedHistoryEntry {
  key: string;
  batchGroupId?: string;
  targetDateVn?: string;
  approvalMode: "AUTO_QUOTA" | "MANUAL_REVIEW";
  status: ExtensionRequestItem["status"];
  reason: string;
  decisionNote?: string;
  createdAt: string;
  items: ExtensionRequestItem[];
}

function groupHistoryRows(rows: ExtensionRequestItem[]): GroupedHistoryEntry[] {
  const groups = new Map<string, GroupedHistoryEntry>();
  const order: string[] = [];
  for (const row of rows) {
    const key = row.batchGroupId ? `batch:${row.batchGroupId}` : `item:${row.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(row);
      continue;
    }
    order.push(key);
    groups.set(key, {
      key,
      batchGroupId: row.batchGroupId,
      targetDateVn: row.targetDateVn,
      approvalMode: row.approvalMode === "MANUAL_REVIEW" ? "MANUAL_REVIEW" : "AUTO_QUOTA",
      status: row.status,
      reason: row.reason,
      decisionNote: row.decisionNote,
      createdAt: row.createdAt,
      items: [row],
    });
  }
  return order.map((key) => groups.get(key)!);
}

interface MonthlyHistorySection {
  monthKey: string;
  label: string;
  entries: GroupedHistoryEntry[];
}

function groupHistoryByMonth(entries: GroupedHistoryEntry[]): MonthlyHistorySection[] {
  const byMonth = new Map<string, GroupedHistoryEntry[]>();
  for (const entry of entries) {
    const monthKey = getMonthKeyInTimezone(entry.createdAt);
    const list = byMonth.get(monthKey) ?? [];
    list.push(entry);
    byMonth.set(monthKey, list);
  }
  return Array.from(byMonth.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([monthKey, monthEntries]) => {
      const [yyyy, mm] = monthKey.split("-");
      return {
        monthKey,
        label: mm && yyyy ? `Tháng ${mm}/${yyyy}` : monthKey,
        entries: monthEntries,
      };
    });
}

interface FullDayExtensionFormProps {
  days: ExtendableDayOption[];
  remaining: number;
  todayKey: string;
}

function FullDayExtensionForm({ days, remaining, todayKey }: FullDayExtensionFormProps) {
  const queryClient = useQueryClient();
  const [selectedDateVn, setSelectedDateVn] = useState<string>(days[0]?.dateVn ?? "");
  const [extendDays, setExtendDays] = useState<number>(1);
  const [manualMode, setManualMode] = useState(false);
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const effectiveSelectedDate =
    days.find((d) => d.dateVn === selectedDateVn)?.dateVn ?? days[0]?.dateVn ?? "";
  const selectedDay = useMemo(
    () => days.find((d) => d.dateVn === effectiveSelectedDate) ?? null,
    [days, effectiveSelectedDate],
  );

  const isManualBranch = remaining === 0 || manualMode;

  const fullDayMutation = useMutation({
    mutationFn: (payload: Parameters<typeof extensionsApi.requestFullDay>[0]) =>
      extensionsApi.requestFullDay(payload),
    onSuccess: async (result) => {
      setServerError(null);
      setValidationError(null);
      setReason("");
      setManualMode(false);
      if (result.approvalMode === "AUTO_QUOTA" && result.status === "approved") {
        setSuccessBanner(
          `Hệ thống đã tự động duyệt gia hạn cả ngày: cập nhật ${result.updatedAssignmentsCount} bài tập và miễn trừ ${result.waivedDailyGoalsCount} mục tiêu. Còn lại ${result.remainingAutoQuota} lượt tự duyệt tháng này.`,
        );
      } else {
        setSuccessBanner(
          "Yêu cầu gia hạn cả ngày đã được gửi tới giảng viên xét duyệt. Bạn sẽ nhận thông báo khi giảng viên phản hồi.",
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["student", "extensions"] }),
        queryClient.invalidateQueries({ queryKey: studentKeys.profile }),
        queryClient.invalidateQueries({ queryKey: studentKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: ["student", "assignments"] }),
        queryClient.invalidateQueries({ queryKey: ["student", "daily-goals"] }),
      ]);
    },
    onError: (err) => {
      setSuccessBanner(null);
      setServerError(getFriendlyErrorMessage(err));
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSuccessBanner(null);
    setServerError(null);

    if (!selectedDay) {
      setValidationError("Vui lòng chọn ngày cần gia hạn.");
      return;
    }

    const trimmedReason = reason.trim();
    if (isManualBranch && !trimmedReason) {
      setValidationError(
        "Vui lòng nhập lý do xin gia hạn khi gửi yêu cầu tới giảng viên xét duyệt.",
      );
      return;
    }
    if (trimmedReason.length > 500) {
      setValidationError("Lý do xin gia hạn không vượt quá 500 ký tự.");
      return;
    }

    setValidationError(null);
    fullDayMutation.mutate({
      dateVn: selectedDay.dateVn,
      extendDays,
      reason: trimmedReason || undefined,
      requestManualReview: isManualBranch,
    });
  };

  if (days.length === 0) {
    return (
      <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-center">
        <CalendarDays
          className="mx-auto mb-2 h-6 w-6 text-[var(--text-muted)]"
          aria-hidden={true}
        />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Hiện chưa có ngày nào có bài tập hoặc mục tiêu cần gia hạn.
        </p>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Khi bạn có bài tập sắp đến hạn hoặc mục tiêu hằng ngày đang áp dụng, danh sách sẽ xuất hiện tại đây.
        </p>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="rise-chamfer-16 space-y-6 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6"
      aria-labelledby="full-day-form-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <h2
          id="full-day-form-heading"
          className="text-[18px] font-semibold text-[var(--text-primary)]"
        >
          Xin gia hạn cả ngày
        </h2>
        <MetaTag variant={isManualBranch ? "warning" : "info"}>
          {isManualBranch ? "Giảng viên xét duyệt" : "Tự động duyệt ngay"}
        </MetaTag>
      </div>

      {successBanner ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-pass)] sm:text-sm"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{successBanner}</span>
        </div>
      ) : null}

      {validationError || serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-error)] sm:text-sm"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{validationError ?? serverError}</span>
        </div>
      ) : null}

      {/* Step 1: Chọn ngày cần gia hạn */}
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[var(--text-primary)]">
          1 · Chọn ngày cần gia hạn
        </legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {days.map((day) => {
            const active = day.dateVn === selectedDay?.dateVn;
            const isToday = day.dateVn === todayKey;
            return (
              <button
                key={day.dateVn}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedDateVn(day.dateVn);
                  setValidationError(null);
                }}
                className={cn(
                  "flex flex-col items-start gap-1.5 rounded-none border p-3.5 text-left transition-colors",
                  active
                    ? "border-[var(--brand-primary)] bg-[var(--surface-muted)]"
                    : "border-[var(--border-input)] bg-[var(--surface-page)] hover:border-[var(--border-strong)]",
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatDateKeyVi(day.dateVn)}
                  </span>
                  {isToday ? <MetaTag variant="accent">Hôm nay</MetaTag> : null}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {day.homeworkItems.length} bài tập · {day.dailyGoalItems.length} mục tiêu ngày
                </p>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Step 2: Gia hạn thêm & Preview table */}
      <div className="space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            2 · Gia hạn thêm
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Số ngày gia hạn thêm">
            {EXTEND_DAY_OPTIONS.map((num) => {
              const selected = extendDays === num;
              return (
                <button
                  key={num}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setExtendDays(num)}
                  className={cn(
                    "min-h-9 rounded-none border px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors",
                    selected
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                      : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
                  )}
                >
                  +{num} ngày
                </button>
              );
            })}
          </div>
        </div>

        {selectedDay ? (
          <div className="overflow-x-auto rounded-none border border-[var(--border-subtle)]">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-page)] text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-secondary)]">
                  <th className="px-3.5 py-2.5">Hạng mục</th>
                  <th className="px-3.5 py-2.5">Hạn cũ</th>
                  <th className="px-3.5 py-2.5">Hạn mới dự kiến</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--surface-card)]">
                {selectedDay.homeworkItems.map((hw) => {
                  const newIso = shiftIsoByDays(hw.effectiveDeadlineAt, extendDays);
                  return (
                    <tr key={hw.studentAssignmentId}>
                      <td className="px-3.5 py-2.5">
                        <p className="font-semibold text-[var(--text-primary)]">{hw.title}</p>
                        <p className="text-xs text-[var(--text-secondary)]">{hw.courseTitle}</p>
                      </td>
                      <td className="px-3.5 py-2.5 tabular-nums text-[var(--text-secondary)]">
                        {formatVnDateTime(hw.effectiveDeadlineAt)}
                      </td>
                      <td className="px-3.5 py-2.5 font-semibold tabular-nums text-[var(--accent-primary)]">
                        {formatVnDateTime(newIso)}
                      </td>
                    </tr>
                  );
                })}
                {selectedDay.dailyGoalItems.map((dg) => (
                  <tr key={dg.dailyGoalId}>
                    <td className="px-3.5 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-none bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                          {dg.type === "DICTATION" ? (
                            <Headphones className="h-3 w-3" aria-hidden={true} />
                          ) : (
                            <Languages className="h-3 w-3" aria-hidden={true} />
                          )}
                          {dg.type === "DICTATION" ? "Nghe chép" : "Dịch lại"}
                        </span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {dg.title}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">{dg.courseTitle}</p>
                    </td>
                    <td className="px-3.5 py-2.5 tabular-nums text-[var(--text-secondary)]">
                      {formatDateKeyVi(selectedDay.dateVn)}
                    </td>
                    <td className="px-3.5 py-2.5 font-semibold text-[var(--semantic-pass)]">
                      Miễn trừ ngày này
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {/* Step 3: Lý do & Xác nhận */}
      <div className="space-y-3">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          3 · Lý do &amp; Xác nhận
        </p>

        {remaining > 0 ? (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] sm:text-sm">
            <input
              type="checkbox"
              checked={manualMode}
              onChange={(e) => {
                setManualMode(e.target.checked);
                setValidationError(null);
              }}
              className="h-4 w-4 rounded-none accent-[var(--brand-primary)]"
            />
            <span>Xin giảng viên xét duyệt thêm (không trừ lượt tự duyệt tháng này)</span>
          </label>
        ) : null}

        <div
          role={isManualBranch ? "note" : "status"}
          className={cn(
            "rounded-none border border-[var(--border-subtle)] border-l-4 px-3.5 py-2.5 text-xs sm:text-sm",
            isManualBranch
              ? "border-l-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]"
              : "border-l-[var(--semantic-info)] bg-[var(--surface-muted)] text-[var(--accent-primary)]",
          )}
        >
          {remaining === 0
            ? "Bạn đã dùng hết lượt tự duyệt tháng này. Yêu cầu sẽ được gửi tới giảng viên xét duyệt."
            : manualMode
              ? "Yêu cầu này sẽ được gửi tới giảng viên xét duyệt và không trừ lượt tự duyệt."
              : "Hệ thống duyệt ngay khi còn lượt."}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="day-ext-reason"
              className="block text-xs font-medium text-[var(--text-primary)] sm:text-sm"
            >
              Lý do xin gia hạn {isManualBranch ? "(bắt buộc)" : "(không bắt buộc)"}
            </label>
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {reason.length} / 500
            </span>
          </div>
          <textarea
            id="day-ext-reason"
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setValidationError(null);
            }}
            placeholder={
              isManualBranch
                ? "Nhập lý do cụ thể để giảng viên xét duyệt..."
                : "Tùy chọn: ghi chú lý do để giảng viên nắm tình hình học tập..."
            }
            className="lms-input min-h-[88px] resize-y rounded-none text-sm"
          />
        </div>

        <div className="flex justify-end border-t border-[var(--border-subtle)] pt-4">
          <button
            type="submit"
            disabled={fullDayMutation.isPending}
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <Send className="h-4 w-4" aria-hidden={true} />
            {fullDayMutation.isPending
              ? "Đang gửi yêu cầu..."
              : isManualBranch
                ? "Gửi giảng viên xét duyệt"
                : "Gửi yêu cầu · dùng 1 lượt"}
          </button>
        </div>
      </div>
    </form>
  );
}

interface SingleAssignmentFormProps {
  eligibleAssignments: StudentAssignmentSummary[];
  initialSelectedId: string;
  usedThisMonth: number;
  maxPerMonth: number;
  nowMs: number;
}

function SingleAssignmentExtensionForm({
  eligibleAssignments,
  initialSelectedId,
  usedThisMonth,
  maxPerMonth,
  nowMs,
}: SingleAssignmentFormProps) {
  const queryClient = useQueryClient();
  const resolvedDefaultId =
    eligibleAssignments.find((a) => a.studentAssignmentId === initialSelectedId)
      ?.studentAssignmentId ??
    eligibleAssignments[0]?.studentAssignmentId ??
    "";

  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(resolvedDefaultId);
  const selectedAssignment = useMemo(
    () =>
      eligibleAssignments.find((item) => item.studentAssignmentId === selectedAssignmentId) ??
      null,
    [eligibleAssignments, selectedAssignmentId],
  );

  const deadlineBounds = useMemo(
    () => computeDeadlineBoundsForAssignment(selectedAssignment, nowMs),
    [selectedAssignment, nowMs],
  );

  const [requestedDateTime, setRequestedDateTime] = useState<string>(
    () => deadlineBounds.defaultRequestedLocalValue,
  );
  const [reason, setReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const handleAssignmentSelect = (nextId: string) => {
    setSelectedAssignmentId(nextId);
    const found = eligibleAssignments.find((a) => a.studentAssignmentId === nextId) ?? null;
    if (found) {
      const nextBounds = computeDeadlineBoundsForAssignment(found, Date.now());
      setRequestedDateTime(nextBounds.defaultRequestedLocalValue);
    }
    setValidationError(null);
    setServerError(null);
  };

  const isSelectedOverdue = Boolean(
    selectedAssignment &&
      (selectedAssignment.status === "overdue" ||
        (deadlineBounds.currentDueMs !== null && deadlineBounds.currentDueMs <= nowMs)),
  );
  const isQuotaExhausted = usedThisMonth >= maxPerMonth;
  const isFormBlockedByQuota = isQuotaExhausted && !isSelectedOverdue;

  const requestMutation = useMutation({
    mutationFn: (payload: {
      studentAssignmentId: string;
      requestedDueAt: string;
      reason: string;
    }) =>
      extensionsApi.requestForAssignment(payload.studentAssignmentId, {
        requestedDueAt: payload.requestedDueAt,
        reason: payload.reason,
      }),
    onSuccess: async (result) => {
      setServerError(null);
      setValidationError(null);
      setReason("");
      if (result.status === "pending" || result.approvalMode === "MANUAL_REVIEW") {
        setSuccessBanner(
          "Đã gửi yêu cầu gia hạn bài đã quá hạn tới giảng viên xét duyệt. Điểm phạt quá hạn chỉ được hoàn tác nếu giảng viên phê duyệt.",
        );
      } else {
        setSuccessBanner(
          "Đã gửi yêu cầu gia hạn bài tập lẻ. Hệ thống đã tự động duyệt và cập nhật hạn nộp mới.",
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["student", "extensions"] }),
        queryClient.invalidateQueries({ queryKey: studentKeys.profile }),
        queryClient.invalidateQueries({ queryKey: studentKeys.dashboard }),
        queryClient.invalidateQueries({ queryKey: ["student", "assignments"] }),
      ]);
    },
    onError: (err) => {
      setSuccessBanner(null);
      setServerError(getFriendlyErrorMessage(err));
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSuccessBanner(null);
    setServerError(null);

    if (!selectedAssignmentId || !selectedAssignment) {
      setValidationError("Vui lòng chọn một bài tập chưa đạt để xin gia hạn.");
      return;
    }
    const requestedMs = parseVnDateTimeLocalToUtcMs(requestedDateTime);
    if (!requestedDateTime || Number.isNaN(requestedMs)) {
      setValidationError("Vui lòng chọn ngày giờ hết hạn đề xuất hợp lệ.");
      return;
    }
    const submitNowMs = Date.now();
    const { currentDueMs, maxDeadlineMs } = computeDeadlineBoundsForAssignment(
      selectedAssignment,
      submitNowMs,
    );
    if ((currentDueMs !== null && requestedMs <= currentDueMs) || requestedMs <= submitNowMs) {
      const floorIso = new Date(
        Math.max(currentDueMs ?? submitNowMs, submitNowMs) + 60_000,
      ).toISOString();
      setValidationError(
        `Hạn nộp mới phải sau hạn nộp hiện tại và ở tương lai (tối thiểu từ ${formatVnDateTime(floorIso)} GMT+7).`,
      );
      return;
    }
    if (maxDeadlineMs !== null && requestedMs > maxDeadlineMs) {
      setValidationError(
        `Hạn nộp mới không được vượt quá ${MAX_EXTENSION_DAYS} ngày kể từ hạn hiện tại.`,
      );
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10) {
      setValidationError("Lý do xin gia hạn cần tối thiểu 10 ký tự.");
      return;
    }
    if (trimmedReason.length > 500) {
      setValidationError("Lý do xin gia hạn không vượt quá 500 ký tự.");
      return;
    }

    setValidationError(null);
    requestMutation.mutate({
      studentAssignmentId: selectedAssignmentId,
      requestedDueAt: new Date(requestedMs).toISOString(),
      reason: trimmedReason,
    });
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="rise-chamfer-16 space-y-5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:p-6"
      aria-labelledby="single-ext-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="single-ext-heading" className="text-[18px] font-semibold text-[var(--text-primary)]">
          Xin gia hạn bài tập lẻ
        </h2>
        <MetaTag variant={isSelectedOverdue ? "warning" : "info"}>
          {isSelectedOverdue ? "Giảng viên xét duyệt" : "Tự động duyệt ngay"}
        </MetaTag>
      </div>

      {successBanner ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-pass)] sm:text-sm"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{successBanner}</span>
        </div>
      ) : null}

      {validationError || serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-error)] sm:text-sm"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{validationError ?? serverError}</span>
        </div>
      ) : null}

      {isSelectedOverdue ? (
        <div
          role="note"
          className="rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-warn)] sm:text-sm"
        >
          Bài tập này đã quá hạn. Yêu cầu sẽ được gửi tới giảng viên xét duyệt thủ công (bắt buộc nhập lý do, không trừ lượt tự duyệt tháng). Điểm phạt quá hạn chỉ được hoàn tác nếu giảng viên phê duyệt.
        </div>
      ) : null}

      {isFormBlockedByQuota ? (
        <div
          role="note"
          className="rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-warn)] sm:text-sm"
        >
          Bạn đã dùng hết {usedThisMonth}/{maxPerMonth} lượt tự duyệt tháng này. Chuyển sang mục{" "}
          <strong>Xin gia hạn cả ngày</strong> để gửi yêu cầu giảng viên xét duyệt.
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="ext-assignment"
            className="block text-xs font-medium text-[var(--text-primary)] sm:text-sm"
          >
            Chọn bài tập cần gia hạn
          </label>
          <select
            id="ext-assignment"
            disabled={eligibleAssignments.length === 0}
            value={selectedAssignmentId}
            onChange={(e) => handleAssignmentSelect(e.target.value)}
            className="lms-input h-11 rounded-none text-sm"
          >
            {eligibleAssignments.length === 0 ? (
              <option value="">Không còn bài tập nào cần gia hạn</option>
            ) : (
              eligibleAssignments.map((item) => {
                const itemOverdue =
                  item.status === "overdue" ||
                  (!Number.isNaN(Date.parse(item.effectiveDueAt)) &&
                    Date.parse(item.effectiveDueAt) <= nowMs);
                return (
                  <option key={item.studentAssignmentId} value={item.studentAssignmentId}>
                    {item.title} (Hạn: {formatVnDateTime(item.effectiveDueAt)}
                    {itemOverdue ? " — Quá hạn, chờ GV duyệt" : ""})
                  </option>
                );
              })
            )}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="ext-date"
            className="block text-xs font-medium text-[var(--text-primary)] sm:text-sm"
          >
            Hạn nộp mới đề xuất (GMT+7)
          </label>
          <input
            id="ext-date"
            type="datetime-local"
            min={deadlineBounds.minDeadlineLocalValue}
            max={deadlineBounds.maxDeadlineLocalValue || undefined}
            disabled={isFormBlockedByQuota || eligibleAssignments.length === 0}
            value={requestedDateTime}
            onChange={(e) => {
              setRequestedDateTime(e.target.value);
              setValidationError(null);
            }}
            className="lms-input h-11 rounded-none text-sm"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="ext-reason"
            className="block text-xs font-medium text-[var(--text-primary)] sm:text-sm"
          >
            Lý do xin gia hạn {isSelectedOverdue ? "(bắt buộc, tối thiểu 10 ký tự)" : "(tối thiểu 10 ký tự)"}
          </label>
          <span className="text-xs tabular-nums text-[var(--text-muted)]">
            {reason.trim().length} / 500
          </span>
        </div>
        <textarea
          id="ext-reason"
          rows={3}
          maxLength={500}
          disabled={isFormBlockedByQuota || eligibleAssignments.length === 0}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ví dụ: Em bị ốm và cần thêm 24 giờ để hoàn thành bài đọc..."
          className="lms-input min-h-[88px] resize-y rounded-none text-sm"
        />
      </div>

      <div className="flex justify-end border-t border-[var(--border-subtle)] pt-4">
        <button
          type="submit"
          disabled={
            requestMutation.isPending || isFormBlockedByQuota || eligibleAssignments.length === 0
          }
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          <Send className="h-4 w-4" aria-hidden={true} />
          {requestMutation.isPending
            ? "Đang gửi yêu cầu..."
            : isSelectedOverdue
              ? "Gửi giảng viên xét duyệt"
              : "Gửi yêu cầu gia hạn"}
        </button>
      </div>
    </form>
  );
}

function ExtensionsContent() {
  const searchParams = useSearchParams();
  const initialSelectedId = searchParams.get("studentAssignmentId") ?? "";
  const [modeTab, setModeTab] = useState<ExtensionModeTab>(
    initialSelectedId ? "single" : "day",
  );
  const [page, setPage] = useState(1);
  const nowMs = useNowMs(60_000);
  const todayKey = getZonedDateParts(nowMs).dateKey;
  const fallbackMonthKey = getMonthKeyInTimezone(nowMs);

  const quotaQuery = useQuery({
    queryKey: ["student", "extensions", "quota"],
    queryFn: () => extensionsApi.getQuota(),
  });

  const extendableDaysQuery = useQuery({
    queryKey: ["student", "extensions", "extendable-days"],
    queryFn: () => extensionsApi.getExtendableDays(),
  });

  const extensionsQuery = useQuery({
    queryKey: studentKeys.extensionsMine(page),
    queryFn: () => extensionsApi.listMine({ page, limit: 20 }),
  });

  const assignmentsQuery = useQuery({
    queryKey: studentKeys.assignmentSummaries,
    queryFn: () => assignmentsApi.listAllMine(),
  });

  const profileQuery = useQuery({
    queryKey: studentKeys.profile,
    queryFn: () => authApi.getStudentProfile(),
  });

  const eligibleAssignments = useMemo(
    () => (assignmentsQuery.data?.items ?? []).filter(canExtendAssignment),
    [assignmentsQuery.data],
  );

  const rows = useMemo(
    () => extensionsQuery.data?.items ?? [],
    [extensionsQuery.data],
  );
  const historyGroups = useMemo(() => groupHistoryRows(rows), [rows]);
  const monthlyHistorySections = useMemo(
    () => groupHistoryByMonth(historyGroups),
    [historyGroups],
  );

  const monthKey = quotaQuery.data?.month ?? fallbackMonthKey;
  const monthNumber = monthKey.slice(5, 7) || fallbackMonthKey.slice(5, 7);
  const resetDateLabel = getNextMonthResetLabel(monthKey);

  const limit =
    quotaQuery.data?.limit ??
    profileQuery.data?.maxExtensionsPerMonth ??
    MAX_EXTENSIONS_PER_MONTH;
  const used =
    quotaQuery.data?.used ??
    profileQuery.data?.extensionsUsedThisMonth ??
    rows.filter(
      (ext) =>
        ext.status === "approved" &&
        ext.approvalMode !== "MANUAL_REVIEW" &&
        getMonthKeyInTimezone(ext.createdAt) === monthKey,
    ).length;
  const remaining = quotaQuery.data?.remaining ?? Math.max(0, limit - used);

  return (
    <div className="w-full space-y-6">
      <PageHeader
        lead="Gia hạn"
        title="nộp bài"
        subtitle={`Quản lý hạn mức gia hạn tự duyệt và gửi giảng viên xét duyệt theo giờ Việt Nam (GMT+7).`}
      />

      {/* Monthly Quota Hero Card */}
      <section
        aria-label="Hạn mức gia hạn tháng hiện tại"
        className="rise-chamfer-32 rounded-none bg-[var(--night-card)] p-6 text-white sm:p-7"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.06em] text-[#C9C7D1]">
              <CalendarClock className="h-3.5 w-3.5 text-[#A998FF]" aria-hidden={true} />
              Hạn mức tự duyệt hằng tháng
            </p>
            <h2 className="text-[26px] leading-[34px] font-semibold tabular-nums text-white sm:text-[32px] sm:leading-[40px]">
              {remaining} lượt còn lại · tháng {monthNumber}
            </h2>
            <p className="text-sm tabular-nums text-[#C9C7D1]">
              Đã dùng {used}/{limit} · lượt mới từ {resetDateLabel}
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex gap-1.5" aria-hidden={true}>
              {Array.from({ length: Math.max(1, limit) }, (_, idx) => {
                const isRemaining = idx < remaining;
                return (
                  <span
                    key={idx}
                    className={cn(
                      "h-3 w-10 rounded-none border",
                      isRemaining
                        ? "border-[#A998FF] bg-[#5538EE]"
                        : "border-white/25 bg-white/10",
                    )}
                  />
                );
              })}
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-[#C9C7D1]">
              <Clock className="h-3.5 w-3.5" aria-hidden={true} />
              Hết lượt vẫn có thể gửi giảng viên duyệt
            </span>
          </div>
        </div>
      </section>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="Chọn hình thức xin gia hạn"
        className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={modeTab === "day"}
          onClick={() => setModeTab("day")}
          className={cn(
            "min-h-10 rounded-none border px-4 py-2 text-sm font-medium transition-colors",
            modeTab === "day"
              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
              : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
          )}
        >
          Xin gia hạn cả ngày
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={modeTab === "single"}
          onClick={() => setModeTab("single")}
          className={cn(
            "min-h-10 rounded-none border px-4 py-2 text-sm font-medium transition-colors",
            modeTab === "single"
              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
              : "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]",
          )}
        >
          Chọn bài lẻ
        </button>
      </div>

      {modeTab === "day" ? (
        <QueryState
          isLoading={extendableDaysQuery.isLoading || quotaQuery.isLoading}
          isError={extendableDaysQuery.isError}
          error={extendableDaysQuery.error}
          onRetry={() => {
            void extendableDaysQuery.refetch();
            void quotaQuery.refetch();
          }}
          loadingLabel="Đang tải các ngày đủ điều kiện gia hạn..."
        >
          <FullDayExtensionForm
            days={extendableDaysQuery.data ?? []}
            remaining={remaining}
            todayKey={todayKey}
          />
        </QueryState>
      ) : (
        <QueryState
          isLoading={assignmentsQuery.isLoading || profileQuery.isLoading}
          isError={assignmentsQuery.isError}
          error={assignmentsQuery.error}
          onRetry={() => void assignmentsQuery.refetch()}
          loadingLabel="Đang tải danh sách bài tập..."
        >
          <SingleAssignmentExtensionForm
            key={`${initialSelectedId}-${eligibleAssignments.length}`}
            eligibleAssignments={eligibleAssignments}
            initialSelectedId={initialSelectedId}
            usedThisMonth={used}
            maxPerMonth={limit}
            nowMs={nowMs}
          />
        </QueryState>
      )}

      {/* History */}
      <section aria-labelledby="extensions-history-heading" className="space-y-3">
        <h2
          id="extensions-history-heading"
          className="text-[18px] font-semibold text-[var(--text-primary)]"
        >
          Các lần xin gia hạn
        </h2>

        <QueryState
          isLoading={extensionsQuery.isLoading}
          isError={extensionsQuery.isError}
          error={extensionsQuery.error}
          isEmpty={monthlyHistorySections.length === 0}
          onRetry={() => void extensionsQuery.refetch()}
          loadingLabel="Đang tải lịch sử gia hạn..."
          emptyTitle="Chưa có yêu cầu gia hạn nào"
          emptyDescription="Khi bạn gửi yêu cầu gia hạn cả ngày hoặc bài lẻ, lịch sử và trạng thái duyệt sẽ hiển thị tại đây."
        >
          <div className="space-y-5">
            {monthlyHistorySections.map((section) => (
              <div key={section.monthKey} className="space-y-2.5">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
                  <h3 className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {section.label} · {section.entries.length} lần
                  </h3>
                </div>
                <div className="space-y-3">
                  {section.entries.map((group) => {
                    const isBatch = Boolean(group.batchGroupId);
                    const heading = isBatch
                      ? group.targetDateVn
                        ? `Gia hạn cả ngày ${formatDateKeyVi(group.targetDateVn)}`
                        : "Gia hạn cả ngày"
                      : group.items[0]?.assignmentTitle ?? "Gia hạn bài tập";
                    return (
                      <article
                        key={group.key}
                        className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                                {heading}
                              </h4>
                              <MetaTag
                                variant={
                                  group.approvalMode === "MANUAL_REVIEW" ? "warning" : "info"
                                }
                              >
                                {group.approvalMode === "MANUAL_REVIEW"
                                  ? "Giảng viên duyệt"
                                  : "Tự duyệt"}
                              </MetaTag>
                              <StatusBadge status={group.status} />
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              Lý do: {group.reason || "Không có ghi chú"}
                            </p>
                            {group.decisionNote ? (
                              <p className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">
                                {group.decisionNote}
                              </p>
                            ) : null}
                          </div>
                          <p className="shrink-0 text-xs tabular-nums text-[var(--text-muted)]">
                            Gửi lúc: {formatVnDateTime(group.createdAt)}
                          </p>
                        </div>

                        <ul className="mt-3 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                          {group.items.map((item) => (
                            <li
                              key={item.id}
                              className="flex flex-col gap-1 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-[var(--text-primary)]">
                                  {item.assignmentTitle}
                                </span>
                                {item.courseTitle ? (
                                  <span className="text-[var(--text-muted)]">
                                    {" "}
                                    · {item.courseTitle}
                                  </span>
                                ) : null}
                              </div>
                              <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                                {item.dailyGoalId ? (
                                  "Miễn trừ mục tiêu ngày"
                                ) : (
                                  <>
                                    {formatVnDateTime(item.currentDueAt)} →{" "}
                                    <strong className="font-semibold text-[var(--accent-primary)]">
                                      {formatVnDateTime(
                                        item.grantedDueAt || item.requestedDueAt,
                                      )}
                                    </strong>
                                  </>
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </QueryState>

        {extensionsQuery.data && extensionsQuery.data.totalPages > 1 ? (
          <Pagination
            page={extensionsQuery.data.page}
            totalPages={extensionsQuery.data.totalPages}
            totalItems={extensionsQuery.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </section>
    </div>
  );
}

export default function StudentExtensionsPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-sm text-[var(--text-secondary)]">
          Đang tải trang gia hạn...
        </div>
      }
    >
      <ExtensionsContent />
    </Suspense>
  );
}
