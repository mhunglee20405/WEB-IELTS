"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Flame } from "lucide-react";
import { buttonVariants } from "@/components/ui";
import { studySessionsApi } from "@/lib/api/endpoints";
import { addDaysToDateKey, formatDateKeyVi } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

export interface StudyStreakHeatmapProps {
  todayKey: string;
  milestoneDateKeys?: readonly string[];
  hasCompletedToday?: boolean;
  continueHref?: string;
}

interface HeatmapCell {
  dateKey: string;
  minutes: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
}

const TOTAL_WEEKS = 14;
const DAYS_IN_WEEK = 7;
const TOTAL_DAYS = TOTAL_WEEKS * DAYS_IN_WEEK;

function getIsoWeekdayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return 0;
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (utcDay + 6) % 7;
}

function resolveHeatLevel(minutes: number, isMilestone: boolean): 0 | 1 | 2 | 3 | 4 {
  if (isMilestone || minutes >= 75) return 4;
  if (minutes >= 40) return 3;
  if (minutes >= 15) return 2;
  if (minutes > 0) return 1;
  return 0;
}

const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-[#E2E0E8] dark:bg-[#22202B]",
  1: "bg-[#C9C7D1] dark:bg-[#3E3B4D]",
  2: "bg-[#A998FF] dark:bg-[#5538EE]/60",
  3: "bg-[#5538EE] dark:bg-[#826EFF]",
  4: "bg-black dark:bg-[#A998FF]",
};

/**
 * RISE IELTS Brand Identity 2.0 Study Streak Heatmap.
 * Purple-tinted neutral ramp culminating in Rise Iris (#5538EE) and Ink (#000000).
 */
export function StudyStreakHeatmap({
  todayKey,
  milestoneDateKeys = [],
  hasCompletedToday = false,
  continueHref = "/student/practice",
}: StudyStreakHeatmapProps) {
  const studyQuery = useQuery({
    queryKey: ["student", "study-sessions", "summary", TOTAL_DAYS],
    queryFn: () => studySessionsApi.getMySummary(TOTAL_DAYS),
    staleTime: 60_000,
    retry: false,
  });

  const studyData = studyQuery.data;

  const { weeks, activeStreakDays, longestStreakDays, weeklyMinutes } = useMemo(() => {
    const secondsByDate = new Map<string, number>();
    for (const point of studyData?.dailyBreakdown ?? []) {
      if (point.dateVn && point.studySeconds > 0) {
        secondsByDate.set(point.dateVn, point.studySeconds);
      }
    }

    const milestoneSet = new Set<string>(milestoneDateKeys);
    if (hasCompletedToday) {
      milestoneSet.add(todayKey);
    }

    const todayDow = getIsoWeekdayIndex(todayKey);
    const endGridKey = addDaysToDateKey(todayKey, 6 - todayDow);
    const startGridKey = addDaysToDateKey(endGridKey, -(TOTAL_DAYS - 1));

    const cells: HeatmapCell[] = [];
    for (let i = 0; i < TOTAL_DAYS; i++) {
      const key = addDaysToDateKey(startGridKey, i);
      const isFuture = key > todayKey;
      const rawSeconds = isFuture ? 0 : (secondsByDate.get(key) ?? 0);
      const isMilestone = !isFuture && milestoneSet.has(key);
      const minutes = isMilestone && rawSeconds === 0 ? 30 : Math.round(rawSeconds / 60);
      cells.push({
        dateKey: key,
        minutes,
        level: isFuture ? 0 : resolveHeatLevel(minutes, isMilestone),
        isToday: key === todayKey,
      });
    }

    let streak = 0;
    let cursor = todayKey;
    const isDateActive = (k: string) =>
      (secondsByDate.get(k) ?? 0) > 0 || milestoneSet.has(k);

    if (!isDateActive(cursor)) {
      cursor = addDaysToDateKey(todayKey, -1);
    }
    while (streak < 365 && isDateActive(cursor)) {
      streak += 1;
      cursor = addDaysToDateKey(cursor, -1);
    }

    const groupedWeeks: HeatmapCell[][] = [];
    for (let w = 0; w < TOTAL_WEEKS; w++) {
      groupedWeeks.push(cells.slice(w * DAYS_IN_WEEK, (w + 1) * DAYS_IN_WEEK));
    }

    const last7Sec = studyData?.last7DaysStudySeconds ?? 0;
    const computedWeeklyMin =
      last7Sec > 0
        ? Math.round(last7Sec / 60)
        : cells
            .filter((c) => c.dateKey <= todayKey && c.dateKey >= addDaysToDateKey(todayKey, -6))
            .reduce((acc, c) => acc + c.minutes, 0);

    const serverStreak =
      typeof studyData?.currentStreakDays === "number" ? studyData.currentStreakDays : 0;
    const serverLongest =
      typeof studyData?.longestStreakDays === "number" ? studyData.longestStreakDays : 0;
    const resolvedStreak = Math.max(streak, serverStreak);
    const resolvedLongest = Math.max(resolvedStreak, serverLongest);

    return {
      weeks: groupedWeeks,
      activeStreakDays: resolvedStreak,
      longestStreakDays: resolvedLongest,
      weeklyMinutes: computedWeeklyMin,
    };
  }, [studyData, todayKey, milestoneDateKeys, hasCompletedToday]);

  return (
    <section
      aria-label="Biểu đồ chuỗi ngày học tập"
      className="lms-card gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#ECE9FD] px-2.5 py-1 text-xs font-semibold text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chuỗi {activeStreakDays} ngày liên tiếp</span>
            </span>
            <span className="text-xs font-medium text-[#47454F] dark:text-[#C9C7D1]">
              7 ngày qua: <strong className="font-semibold text-black dark:text-white">{weeklyMinutes} phút</strong> tích lũy
              {longestStreakDays > 0 ? (
                <>
                  {" · "}Kỷ lục: <strong className="font-semibold text-black dark:text-white">{longestStreakDays} ngày</strong>
                </>
              ) : null}
            </span>
          </div>
          <p className="text-xs text-[#66636F] dark:text-[#A5A2B2]">
            Duy trì ít nhất một phiên luyện tập mỗi ngày để giữ nhịp tiến bộ ổn định.
          </p>
        </div>

        <Link
          href={continueHref}
          className={buttonVariants({ variant: "soft", size: "sm" })}
        >
          <span>Tiếp tục chuỗi học</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="flex items-center justify-between gap-4 overflow-x-auto pb-1">
        <div className="flex items-center gap-2">
          <div
            aria-hidden="true"
            className="grid grid-rows-7 gap-1.5 pr-1 text-[11px] font-medium text-[#66636F] dark:text-[#A5A2B2]"
          >
            <span>T2</span>
            <span />
            <span>T4</span>
            <span />
            <span>T6</span>
            <span />
            <span>CN</span>
          </div>

          <div className="flex gap-1.5" role="img" aria-label={`Chuỗi học tập hiện tại: ${activeStreakDays} ngày liên tiếp`}>
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-1.5">
                {week.map((cell) => (
                  <span
                    key={cell.dateKey}
                    title={`${formatDateKeyVi(cell.dateKey)}: ${cell.minutes} phút học`}
                    className={cn(
                      "block h-3.5 w-3.5 rounded-[2px] transition-transform duration-150 hover:scale-125",
                      LEVEL_CLASSES[cell.level],
                      cell.isToday && "outline-2 outline-offset-1 outline-[#5538EE] dark:outline-[#A998FF]",
                    )}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        <div
          aria-hidden="true"
          className="hidden shrink-0 items-center gap-1.5 text-xs font-medium text-[#66636F] md:flex dark:text-[#A5A2B2]"
        >
          <span>Ít</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={cn("inline-block h-3 w-3 rounded-[2px]", LEVEL_CLASSES[lvl])}
            />
          ))}
          <span>Đỉnh</span>
        </div>
      </div>
    </section>
  );
}
