"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { studySessionsApi } from "@/lib/api/endpoints";
import type { StudentStreakSummary, StudyHeatmapDayCell } from "@/lib/api/types";
import { useNowMs } from "@/lib/time/use-now";
import { formatDateKeyVi, getZonedDateParts } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

export interface StudyStreakHeatmapCardProps {
  initialMonth?: string;
  calendarHref?: string;
  streakSummaryFallback?: StudentStreakSummary;
  className?: string;
  compact?: boolean;
}

const WEEKDAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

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

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  if (!yStr || !mStr) return monthKey;
  return `Tháng ${mStr}/${yStr}`;
}

function getLeadingEmptyCells(monthKey: string): number {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return 0;
  const utcDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return (utcDay + 6) % 7;
}

function getIntensityCellClass(intensity: StudyHeatmapDayCell["intensity"]): string {
  switch (intensity) {
    case 3:
      return "bg-[var(--brand-primary)] text-white";
    case 2:
      return "bg-[var(--hm2)] text-[var(--text-primary)]";
    case 1:
      return "bg-[var(--hm1)] text-[var(--text-primary)]";
    case 0:
    default:
      return "bg-[var(--hm0)] text-[var(--text-secondary)]";
  }
}

export function StudyStreakHeatmapCard({
  initialMonth,
  calendarHref = "/student/calendar",
  streakSummaryFallback,
  className,
  compact = false,
}: StudyStreakHeatmapCardProps) {
  const nowMs = useNowMs(60_000);
  const currentMonthKey = getZonedDateParts(nowMs).dateKey.slice(0, 7);
  const [month, setMonth] = useState<string>(() => initialMonth ?? currentMonthKey);

  const heatmapQuery = useQuery({
    queryKey: ["student", "study-sessions", "streak-heatmap", month],
    queryFn: () => studySessionsApi.getStreakHeatmap(month),
    staleTime: 60_000,
    retry: false,
  });

  const data = heatmapQuery.data;
  const currentStreakDays =
    data?.currentStreakDays ?? streakSummaryFallback?.currentStreakDays ?? 0;
  const recordStreakDays =
    data?.recordStreakDays ?? streakSummaryFallback?.recordStreakDays ?? 0;
  const totalStudyDays =
    data?.totalStudyDays ?? streakSummaryFallback?.totalStudyDays ?? 0;

  const leadingBlanks = useMemo(() => getLeadingEmptyCells(month), [month]);
  const fallbackDayCount = useMemo(() => {
    const [yStr, mStr] = month.split("-");
    const year = Number(yStr);
    const monthNum = Number(mStr);
    if (!Number.isFinite(year) || !Number.isFinite(monthNum)) return 30;
    return new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  }, [month]);

  const canGoNext = month < currentMonthKey;

  return (
    <section
      aria-label="Chuỗi ngày học tập"
      className={cn(
        "student-streak rise-chamfer-16 flex flex-col justify-between gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)]",
        compact ? "p-4" : "p-6",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Chuỗi ngày học</h2>
        {!compact && <Link href={calendarHref} className="rise-link text-sm text-[var(--accent-primary)]">Lịch học</Link>}
      </div>
      <div className="flex flex-wrap items-end gap-4 tabular-nums">
        <p className="mr-auto text-sm font-semibold"><span className="text-5xl leading-none tracking-tight sm:text-6xl">{currentStreakDays}</span> ngày liên tiếp</p>
        <div><strong className="block text-base">{recordStreakDays}</strong><p className="text-xs text-[var(--text-muted)]">ngày kỷ lục</p></div>
        <div><strong className="block text-base">{totalStudyDays}</strong><p className="text-xs text-[var(--text-muted)]">ngày đã học</p></div>
      </div>

      {compact && data?.days.length ? (
        <div className="grid grid-cols-7 gap-1 border-t border-[var(--border-subtle)] pt-4">
          {data.days.filter(day => day.dateVn <= getZonedDateParts(nowMs).dateKey).slice(-7).map(day => (
            <div key={day.dateVn} className="text-center text-xs">
              <span className={cn("grid h-9 place-items-center text-base font-semibold", getIntensityCellClass(day.intensity))} title={formatDateKeyVi(day.dateVn)}>
                {day.studySeconds > 0 ? "✓" : "–"}
              </span>
              <span className="mt-1 block">{day.isToday ? "Nay" : day.dateVn.slice(8)}</span>
            </div>
          ))}
        </div>
      ) : <>
      {/* Month switcher */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {formatMonthLabel(month)}
          {typeof data?.monthStudyDays === "number" ? (
            <span className="ml-2 text-xs font-normal text-[var(--text-muted)]">
              · {data.monthStudyDays} ngày hoạt động
            </span>
          ) : null}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Tháng trước"
            onClick={() => setMonth((prev) => shiftMonthKey(prev, -1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden={true} />
          </button>
          <button
            type="button"
            aria-label="Tháng sau"
            disabled={!canGoNext}
            onClick={() => setMonth((prev) => shiftMonthKey(prev, 1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" aria-hidden={true} />
          </button>
        </div>
      </div>

      {/* Calendar grid */}
      {heatmapQuery.isError ? (
        <div className="flex items-center justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--semantic-error-bg)] px-3 py-2.5 text-xs text-[var(--semantic-error)]">
          <span>Không tải được biểu đồ chuỗi học tập.</span>
          <button
            type="button"
            onClick={() => void heatmapQuery.refetch()}
            className="font-semibold underline underline-offset-2"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[var(--text-muted)]">
            {WEEKDAY_LABELS.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>

          <div
            className="grid grid-cols-7 gap-1"
            aria-busy={heatmapQuery.isLoading || undefined}
          >
            {Array.from({ length: leadingBlanks }).map((_, idx) => (
              <span key={`blank-${idx}`} className="h-8 w-full" aria-hidden={true} />
            ))}

            {data
              ? data.days.map((cell) => {
                  const dayNum = Number(cell.dateVn.slice(8, 10));
                  const minutes = Math.round(cell.studySeconds / 60);
                  const noteParts = [`${formatDateKeyVi(cell.dateVn)}: ${minutes} phút học`];
                  if (cell.hasMockExam) noteParts.push("Thi thử");
                  if (cell.hasCancelledLesson) noteParts.push("Lớp nghỉ");
                  if (cell.isToday) noteParts.push("Hôm nay");
                  const tooltip = noteParts.join(" · ");

                  return (
                    <div
                      key={cell.dateVn}
                      title={tooltip}
                      aria-label={tooltip}
                      aria-current={cell.isToday ? "date" : undefined}
                      data-today={cell.isToday ? "true" : undefined}
                      data-mock-exam={cell.hasMockExam ? "true" : undefined}
                      data-cancelled-lesson={cell.hasCancelledLesson ? "true" : undefined}
                      data-intensity={cell.intensity}
                      className={cn(
                        "relative flex h-8 items-center justify-center rounded-none text-xs font-medium tabular-nums",
                        getIntensityCellClass(cell.intensity),
                        cell.isToday &&
                          "outline-2 outline-offset-[-2px] outline-[var(--border-strong)] font-semibold",
                        cell.hasCancelledLesson && "line-through opacity-80",
                      )}
                    >
                      <span>{dayNum}</span>
                      {cell.hasMockExam ? (
                        <span
                          aria-hidden={true}
                          className="absolute top-0.5 right-0.5 h-1.5 w-1.5 bg-[var(--semantic-warn)]"
                        />
                      ) : null}
                      {cell.hasCancelledLesson ? (
                        <span
                          aria-hidden={true}
                          className="absolute bottom-0.5 left-0.5 h-1.5 w-1.5 bg-[var(--semantic-error)]"
                        />
                      ) : null}
                    </div>
                  );
                })
              : Array.from({ length: fallbackDayCount }).map((_, idx) => (
                  <div
                    key={`skel-${idx}`}
                    className="lms-shimmer h-8 rounded-none bg-[var(--hm0)]"
                    aria-hidden={true}
                  />
                ))}
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-muted)]">
        <div className="flex items-center gap-1.5">
          <span>Ít</span>
          <span className="inline-block h-3 w-3 rounded-none bg-[var(--hm0)]" aria-hidden={true} />
          <span className="inline-block h-3 w-3 rounded-none bg-[var(--hm1)]" aria-hidden={true} />
          <span className="inline-block h-3 w-3 rounded-none bg-[var(--hm2)]" aria-hidden={true} />
          <span
            className="inline-block h-3 w-3 rounded-none bg-[var(--brand-primary)]"
            aria-hidden={true}
          />
          <span>Nhiều</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-[var(--semantic-warn)]" aria-hidden={true} />
            Thi thử
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-[var(--semantic-error)]" aria-hidden={true} />
            Lớp nghỉ
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2.5 w-2.5 border-2 border-[var(--border-strong)]"
              aria-hidden={true}
            />
            Hôm nay
          </span>
        </div>
      </div>
      </>}
    </section>
  );
}
