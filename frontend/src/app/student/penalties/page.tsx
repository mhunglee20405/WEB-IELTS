"use client";

import {
  ArrowRight,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Info,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { buttonVariants, PageHeader, QueryState } from "@/components/ui";
import { penaltiesApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import type {
  CourseAttendanceSession,
  CourseAttendanceSummary,
  PenaltyHistoryItem,
} from "@/lib/api/types";
import { useNowMs } from "@/lib/time/use-now";
import {
  formatDateKeyVi,
  formatVnDateTime,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return monthKey;
  }
  const shifted = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  const nextYear = shifted.getUTCFullYear();
  const nextMonth = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${nextYear}-${nextMonth}`;
}

function formatPenaltyReason(rawReason?: string): string {
  const raw = String(rawReason ?? "").trim();
  if (
    !raw ||
    raw.toLowerCase().includes("overdue") ||
    raw.toLowerCase().includes("deadline") ||
    raw.toLowerCase().includes("assignment")
  ) {
    return "Trễ deadline";
  }
  return raw;
}

function formatSessionBadge(state: CourseAttendanceSession["state"]): {
  label: string;
  className: string;
} {
  switch (state) {
    case "ABSENT":
      return {
        label: "+1 buổi vắng",
        className:
          "border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
      };
    case "CANCELLED":
      return {
        label: "Nghỉ",
        className:
          "border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]",
      };
    case "PRESENT":
    default:
      return {
        label: "Có mặt",
        className:
          "border-[var(--semantic-pass)]/35 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
      };
  }
}

function PenaltyTransactionCard({ row }: { row: PenaltyHistoryItem }) {
  const isReversed = Boolean(row.reversed || row.isReversed);
  const pointsValue = Math.max(0, row.points ?? row.deltaPoints ?? 1);
  const timestampLabel = row.createdAtVn || formatVnDateTime(row.occurredAt);
  const reversedByDisplay = row.reversedByName || row.reversedBy || "Giảng viên";
  const reversedAtDisplay = row.reversedAt ? formatVnDateTime(row.reversedAt) : "";
  const redoHref = row.studentAssignmentId
    ? `/student/assignments/${encodeURIComponent(row.studentAssignmentId)}`
    : null;

  return (
    <article
      className={cn(
        "flex flex-col justify-between gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-[var(--text-primary)] sm:flex-row sm:items-start",
        isReversed
          ? "border-l-4 border-l-[var(--semantic-pass)]"
          : "border-l-4 border-l-[var(--semantic-error)]",
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded-none border px-2.5 py-0.5 text-xs font-semibold tabular-nums",
              isReversed
                ? "border-[var(--semantic-pass)]/35 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)] line-through"
                : "border-[var(--semantic-error)]/35 bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
            )}
          >
            {isReversed
              ? `+${pointsValue} Đã hoàn tác`
              : `+${pointsValue} Đang tính`}
          </span>
          {row.courseTitle ? (
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {row.courseTitle}
            </span>
          ) : null}
        </div>

        <h3 className="text-base font-semibold text-[var(--text-primary)]">
          {row.assignmentTitle}
        </h3>

        <p className="text-xs text-[var(--text-secondary)] tabular-nums">
          {formatPenaltyReason(row.reason)} · Ghi nhận: {timestampLabel} (GMT+7)
        </p>

        {isReversed ? (
          <div className="space-y-1 rounded-none border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
            <p className="font-semibold text-[var(--semantic-pass)]">
              {`Hoàn tác bởi: ${reversedByDisplay}${reversedAtDisplay ? ` · ${reversedAtDisplay}` : ""}`}
            </p>
            <p className="text-[var(--text-secondary)]">
              {`Lý do: ${row.reversalReason?.trim() || "—"}`}
            </p>
          </div>
        ) : null}
      </div>

      {!isReversed && redoHref ? (
        <div className="flex shrink-0 items-center sm:self-center">
          <Link
            href={redoHref}
            className={buttonVariants({
              variant: "soft",
              size: "sm",
              className: "min-h-[40px]",
            })}
          >
            {row.canAttempt === true ? "Làm lại" : "Xem chi tiết"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden={true} />
          </Link>
        </div>
      ) : null}
    </article>
  );
}

function CourseAttendanceCard({ course }: { course: CourseAttendanceSummary }) {
  const attendancePercent =
    course.completedLessonsCount > 0
      ? Math.min(
          100,
          Math.round((course.attendedCount / course.completedLessonsCount) * 100),
        )
      : 100;

  return (
    <article className="rise-chamfer-16 flex flex-col gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-[var(--text-primary)]">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {course.courseTitle}
          </h3>
          <span className="rounded-none bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--accent-primary)]">
            {attendancePercent}%
          </span>
        </div>
        <p className="text-sm font-medium tabular-nums text-[var(--text-secondary)]">
          {`Có mặt ${course.attendedCount}/${course.completedLessonsCount} buổi · ${course.absentCount} buổi vắng`}
          {course.cancelledCount > 0 ? ` · ${course.cancelledCount} buổi nghỉ` : ""}
        </p>
        <div
          className="h-1.5 w-full overflow-hidden rounded-none bg-[var(--surface-subtle)]"
          aria-hidden={true}
        >
          <div
            className="h-full bg-[var(--semantic-pass)] transition-all"
            style={{ width: `${attendancePercent}%` }}
          />
        </div>
      </div>

      {course.recentSessions.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">
          Chưa có buổi học nào hoàn thành hoặc được báo nghỉ.
        </p>
      ) : (
        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            Các buổi gần đây
          </p>
          <ul className="space-y-1.5">
            {course.recentSessions.map((session) => {
              const badge = formatSessionBadge(session.state);
              return (
                <li
                  key={session.lessonId}
                  className="flex flex-wrap items-center justify-between gap-2 border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold tabular-nums text-[var(--text-muted)]">
                      {formatDateKeyVi(session.dateVn)}
                    </span>
                    <span
                      className={cn(
                        "ml-2 font-medium text-[var(--text-primary)]",
                        session.state === "CANCELLED" &&
                          "text-[var(--text-muted)] line-through",
                      )}
                    >
                      {session.title}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center rounded-none border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap",
                      badge.className,
                    )}
                  >
                    {badge.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </article>
  );
}

export default function StudentPenaltiesPage() {
  const nowMs = useNowMs(60_000);
  const currentMonthKey = getZonedDateParts(nowMs).dateKey.slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => getZonedDateParts(nowMs).dateKey.slice(0, 7),
  );

  const summaryQuery = useQuery({
    queryKey: [...studentKeys.penaltiesMine, "summary", selectedMonth],
    queryFn: () => penaltiesApi.getMySummary(selectedMonth),
  });

  const data = summaryQuery.data;
  const activeMonth = data?.month ?? selectedMonth;
  const monthParts = useMemo(() => {
    const [year = "", month = ""] = activeMonth.split("-");
    return { year, month };
  }, [activeMonth]);

  const activeMonthPoints = Math.max(0, data?.activeMonthPoints ?? 0);
  const monthlyRecordedCount = data?.monthlyRecordedCount ?? 0;
  const monthlyReversedCount = data?.monthlyReversedCount ?? 0;
  const nextResetDateVn = data?.nextResetDateVn ?? "";
  const transactions = data?.transactions ?? [];
  const courseAttendance = data?.courseAttendance ?? [];
  const canGoNext = selectedMonth < currentMonthKey;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Điểm phạt &"
        title="Điểm danh"
        subtitle="Theo dõi điểm phạt nộp trễ theo tháng (tự đặt lại từ 0 mỗi đầu tháng) và chuyên cần trên toàn khóa."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Tháng trước"
              onClick={() => setSelectedMonth((prev) => shiftMonthKey(prev, -1))}
              className={buttonVariants({
                variant: "secondary",
                size: "sm",
                className: "h-10 min-h-10 w-10 p-0",
              })}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden={true} />
            </button>
            <span className="inline-flex h-10 items-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-3.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {`Tháng ${monthParts.month}/${monthParts.year}`}
            </span>
            <button
              type="button"
              aria-label="Tháng sau"
              disabled={!canGoNext}
              onClick={() => setSelectedMonth((prev) => shiftMonthKey(prev, 1))}
              className={buttonVariants({
                variant: "secondary",
                size: "sm",
                className: "h-10 min-h-10 w-10 p-0",
              })}
            >
              <ChevronRight className="h-4 w-4" aria-hidden={true} />
            </button>
          </div>
        }
      />

      <QueryState
        isLoading={summaryQuery.isLoading}
        isError={summaryQuery.isError}
        error={summaryQuery.error}
        onRetry={() => void summaryQuery.refetch()}
        loadingLabel="Đang tải điểm phạt & điểm danh..."
      >
        {/* Headline card: Tổng điểm phạt */}
        <section
          aria-label="Tổng điểm phạt"
          className="rise-chamfer-32 relative overflow-hidden rounded-none bg-[var(--night-card)] p-6 text-white sm:p-8"
        >
          <div
            aria-hidden={true}
            className="pointer-events-none absolute -right-12 -bottom-12 h-36 w-36 rotate-45 bg-[#5538EE]/25"
          />
          <div
            aria-hidden={true}
            className="pointer-events-none absolute right-0 bottom-0 h-1.5 w-24 bg-[#5538EE]"
          />

          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#C9C7D1]">
                <ShieldAlert
                  className={cn(
                    "h-4 w-4",
                    activeMonthPoints > 0 ? "text-[#FF9389]" : "text-[#5FD3A6]",
                  )}
                  aria-hidden={true}
                />
                <span>Tổng điểm phạt</span>
              </div>

              <p className="text-[28px] leading-[36px] font-semibold tracking-[-0.02em] text-white tabular-nums sm:text-[36px] sm:leading-[44px]">
                {`${activeMonthPoints} điểm phạt đang tính · tháng ${monthParts.month}`}
              </p>

              <p className="max-w-2xl text-sm text-[#C9C7D1] tabular-nums">
                {`${monthlyRecordedCount} lần ghi nhận · ${monthlyReversedCount} lần đã được hoàn tác. Tháng mới tính lại từ 0, ngày ${nextResetDateVn}.`}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-4 border-t border-white/15 pt-4 sm:flex sm:gap-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
              <div>
                <dt className="text-[11px] uppercase tracking-[0.06em] text-[#C9C7D1]">
                  Ghi nhận
                </dt>
                <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-white">
                  {monthlyRecordedCount}
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1 text-[11px] uppercase tracking-[0.06em] text-[#C9C7D1]">
                  <RotateCcw className="h-3 w-3 text-[#5FD3A6]" aria-hidden={true} />
                  Hoàn tác
                </dt>
                <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-[#5FD3A6]">
                  {monthlyReversedCount}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Các lần ghi nhận */}
        <section aria-label="Các lần ghi nhận" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
            <h2 className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Các lần ghi nhận ({transactions.length})
            </h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {`Tháng ${monthParts.month}/${monthParts.year}`}
            </span>
          </div>

          {transactions.length === 0 ? (
            <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-6 py-8 text-center">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Không có bản ghi điểm phạt nào trong tháng này
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Bạn đang duy trì tiến độ hoàn thành bài tập đúng hạn rất tốt.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {transactions.map((row) => (
                <PenaltyTransactionCard key={row.id} row={row} />
              ))}
            </div>
          )}
        </section>

        {/* Điểm danh (Tính trên toàn khóa) */}
        <section aria-label="Điểm danh" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
            <div className="flex items-center gap-2">
              <CalendarCheck2
                className="h-5 w-5 text-[var(--brand-primary)]"
                aria-hidden={true}
              />
              <h2 className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                Điểm danh
              </h2>
            </div>
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Tính trên toàn khóa
            </span>
          </div>

          <div className="flex items-start gap-2.5 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--brand-primary)] bg-[var(--semantic-info-bg)] px-4 py-3 text-sm text-[var(--text-primary)]">
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-info)]"
              aria-hidden={true}
            />
            <p className="font-medium text-[var(--text-primary)]">
              Buổi vắng không tính điểm phạt. Buổi giảng viên cho nghỉ không tính vắng.
            </p>
          </div>

          {courseAttendance.length === 0 ? (
            <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-6 py-8 text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                Chưa có dữ liệu điểm danh cho khóa học nào.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {courseAttendance.map((course) => (
                <CourseAttendanceCard key={course.courseId} course={course} />
              ))}
            </div>
          )}
        </section>
      </QueryState>
    </div>
  );
}
