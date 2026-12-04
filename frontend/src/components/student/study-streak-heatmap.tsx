"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Flame } from "lucide-react";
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
  // Monday = 0 ... Sunday = 6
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
  0: "bg-black/[0.06] dark:bg-white/[0.06]",
  1: "bg-black/25 dark:bg-white/20",
  2: "bg-black/50 dark:bg-white/45",
  3: "bg-[#0A0A0A] dark:bg-white/80",
  4: "bg-[#CCFF00] ring-1 ring-black/20 dark:ring-0",
};

/**
 * GitHub-style Monochrome + Volt (#CCFF00) Study Streak Heatmap.
 * Embodies "Celebrate momentum, not perfection" using real study-session & assignment activity.
 */
export function StudyStreakHeatmap({
  todayKey,
  milestoneDateKeys = [],
  hasCompletedToday = false,
  continueHref = "/student/practice",
}: StudyStreakHeatmapProps) {
  const studyQuery = useQuery({
    queryKey: ["student", "study-sessions", "summary"],
    queryFn: () => studySessionsApi.getMySummary(),
    staleTime: 60_000,
    retry: false,
  });

  const studyData = studyQuery.data;

  const { weeks, activeStreakDays, weeklyMinutes } = useMemo(() => {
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

    // Align end of grid to the Sunday of the current week so columns match Mon..Sun cleanly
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

    // Compute consecutive active days up to today (or yesterday if today is still in progress)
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

    return {
      weeks: groupedWeeks,
      activeStreakDays: streak,
      weeklyMinutes: computedWeeklyMin,
    };
  }, [studyData, todayKey, milestoneDateKeys, hasCompletedToday]);

  return (
    <section
      aria-label="Biểu đồ chuỗi ngày học tập"
      className="lms-card gap-4 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-sm bg-[#0A0A0A] px-2.5 py-1 text-[12px] font-bold tracking-[0.15em] text-[#CCFF00] uppercase dark:bg-[#CCFF00] dark:text-[#0A0A0A]">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{activeStreakDays} DAY STREAK</span>
            </span>
            <span className="text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
              7 ngày qua: <strong className="font-semibold text-[#0A0A0A] dark:text-white">{weeklyMinutes} phút</strong> tích lũy
            </span>
          </div>
          <p className="text-xs text-[#525252] dark:text-[#A3A3A3]">
            Celebrate momentum, not perfection — duy trì ít nhất 1 phiên luyện tập mỗi ngày.
          </p>
        </div>

        <Link
          href={continueHref}
          className="rise-btn-diagonal inline-flex min-h-9 items-center gap-1.5 border border-[#0A0A0A] bg-[#0A0A0A] px-4 py-1.5 text-xs font-bold tracking-[0.12em] text-white uppercase hover:bg-[#1F1F1F] dark:border-[#CCFF00] dark:bg-[#CCFF00] dark:text-[#0A0A0A] dark:hover:bg-[#d8ff33]"
        >
          <span>Continue Streak</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="flex items-center justify-between gap-4 overflow-x-auto pb-1">
        <div className="flex items-center gap-2">
          <div
            aria-hidden="true"
            className="grid grid-rows-7 gap-1.5 pr-1 text-[10px] font-medium text-[#525252] dark:text-[#A3A3A3]"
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
                      cell.isToday && "outline-1 outline-offset-1 outline-[#0A0A0A] dark:outline-white",
                    )}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        <div
          aria-hidden="true"
          className="hidden shrink-0 items-center gap-1.5 text-[11px] font-medium text-[#525252] md:flex dark:text-[#A3A3A3]"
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
