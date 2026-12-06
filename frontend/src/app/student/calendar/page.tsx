"use client";

import { ChevronLeft, ChevronRight, Calendar, AlertCircle } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { LessonCard } from "@/components/student/lesson-card";
import { buttonVariants, PageHeader, QueryState, TabPanel, Tabs, Toolbar, type TabItem } from "@/components/ui";
import { lessonsApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import type { Lesson } from "@/lib/api/types";
import {
  DEFAULT_TIMEZONE,
  addDaysToDateKey,
  formatDateKeyVi,
  formatVnTime,
  getMonthGridForDateKey,
  getWeekRangeForDateKey,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { useCalendarMode, type CalendarMode } from "@/lib/hooks/use-calendar-mode";
import { cn } from "@/lib/utils/cn";

const WEEKDAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

const MODE_TABS: readonly TabItem<CalendarMode>[] = [
  { id: "week", label: "Lịch tuần" },
  { id: "month", label: "Lịch tháng" },
];

function groupLessonsByDateKey(lessons: Lesson[]): {
  grouped: Map<string, Lesson[]>;
  invalidCount: number;
} {
  const grouped = new Map<string, Lesson[]>();
  let invalidCount = 0;

  const validLessons: Lesson[] = [];

  for (const lesson of lessons) {
    const rawTime = lesson.startTime || lesson.startAt;
    if (!rawTime || typeof rawTime !== "string" || rawTime.trim() === "") {
      invalidCount += 1;
      continue;
    }
    const ms = Date.parse(rawTime);
    if (Number.isNaN(ms)) {
      invalidCount += 1;
      continue;
    }
    validLessons.push(lesson);
  }

  const sorted = [...validLessons].sort((a, b) => {
    const timeA = Date.parse(a.startTime || a.startAt || "");
    const timeB = Date.parse(b.startTime || b.startAt || "");
    return timeA - timeB;
  });

  for (const lesson of sorted) {
    const rawTime = lesson.startTime || lesson.startAt || "";
    try {
      const key = getZonedDateParts(rawTime, DEFAULT_TIMEZONE).dateKey;
      const list = grouped.get(key) ?? [];
      list.push(lesson);
      grouped.set(key, list);
    } catch {
      invalidCount += 1;
    }
  }

  return { grouped, invalidCount };
}

export default function StudentCalendarPage() {
  const tabsPrefix = useId();
  const [todayKey] = useState<string>(
    () => getZonedDateParts(new Date(), DEFAULT_TIMEZONE).dateKey,
  );
  const [mode, setMode] = useCalendarMode("ielts_student_calendar_mode", "week");
  const handleModeChange = (newMode: CalendarMode) => {
    setMode(newMode);
  };
  const [anchorDateKey, setAnchorDateKey] = useState<string>(() => todayKey);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => todayKey);

  const weekRange = useMemo(() => getWeekRangeForDateKey(anchorDateKey), [anchorDateKey]);
  const monthGrid = useMemo(() => getMonthGridForDateKey(anchorDateKey), [anchorDateKey]);

  const activeRange =
    mode === "week"
      ? { from: weekRange.fromUtcIso, to: weekRange.toUtcIso }
      : { from: monthGrid.fromUtcIso, to: monthGrid.toUtcIso };

  const lessonsQuery = useQuery({
    queryKey: studentKeys.lessons(activeRange.from, activeRange.to),
    queryFn: () =>
      lessonsApi.list({
        from: activeRange.from,
        to: activeRange.to,
        limit: 100,
      }),
    placeholderData: keepPreviousData,
  });

  const lessons = useMemo(() => lessonsQuery.data?.items ?? [], [lessonsQuery.data]);
  const { grouped: lessonsByDate, invalidCount } = useMemo(
    () => groupLessonsByDateKey(lessons),
    [lessons],
  );

  const handleNavigate = (direction: -1 | 1) => {
    if (mode === "week") {
      setAnchorDateKey((prev) => addDaysToDateKey(prev, direction * 7));
    } else {
      const nextMonth = monthGrid.month + direction;
      const date = new Date(Date.UTC(monthGrid.year, nextMonth - 1, 1));
      const y = date.getUTCFullYear();
      const m = String(date.getUTCMonth() + 1).padStart(2, "0");
      const firstOfMonth = `${y}-${m}-01`;
      setAnchorDateKey(firstOfMonth);
      setSelectedDayKey(firstOfMonth);
    }
  };

  const handleResetToday = () => {
    setAnchorDateKey(todayKey);
    setSelectedDayKey(todayKey);
  };

  const rangeHeading =
    mode === "week"
      ? `Tuần ${formatDateKeyVi(weekRange.dateKeys[0]!)} – ${formatDateKeyVi(
          weekRange.dateKeys[6]!,
        )}`
      : `Tháng ${String(monthGrid.month).padStart(2, "0")}/${monthGrid.year}`;

  const selectedDayLessons = lessonsByDate.get(selectedDayKey) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Lịch học"
        title="trực tuyến"
        subtitle="Hiển thị cố định theo múi giờ Việt Nam (GMT+7)."
      />

      {invalidCount > 0 ? (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-[2px] border border-[#855400]/30 bg-[#FBF0D9] px-4 py-3 text-xs font-medium text-[#855400] dark:border-[#F2BD55]/30 dark:bg-[#33240C] dark:text-[#F2BD55]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>
            Đã ẩn {invalidCount} buổi học có định dạng thời gian không hợp lệ từ máy chủ để bảo đảm tính chính xác của lịch học.
          </span>
        </div>
      ) : null}

      <Toolbar
        tabs={
          <Tabs
            idPrefix={tabsPrefix}
            ariaLabel="Chế độ xem lịch học"
            items={MODE_TABS}
            value={mode}
            onChange={handleModeChange}
          />
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleNavigate(-1)}
            aria-label={mode === "week" ? "Tuần trước" : "Tháng trước"}
            className={buttonVariants({ variant: "secondary", size: "md", className: "h-11 min-h-11 w-11 p-0" })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden={true} />
          </button>
          <span className="inline-flex h-11 items-center gap-2 rounded-[2px] border border-[#C9C7D1] bg-white px-4 text-xs font-semibold tabular-nums text-[#17161C] sm:text-sm dark:border-[#343242] dark:bg-[#17161C] dark:text-[#F5F5F5]">
            <Calendar className="h-4 w-4 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
            {rangeHeading}
          </span>
          <button
            type="button"
            onClick={() => handleNavigate(1)}
            aria-label={mode === "week" ? "Tuần sau" : "Tháng sau"}
            className={buttonVariants({ variant: "secondary", size: "md", className: "h-11 min-h-11 w-11 p-0" })}
          >
            <ChevronRight className="h-4 w-4" aria-hidden={true} />
          </button>
          <button
            type="button"
            onClick={handleResetToday}
            className={buttonVariants({ variant: "soft", size: "md", className: "h-11 min-h-11" })}
          >
            Hôm nay
          </button>
        </div>
      </Toolbar>

      <QueryState
        isLoading={lessonsQuery.isLoading}
        isError={lessonsQuery.isError}
        error={lessonsQuery.error}
        onRetry={() => void lessonsQuery.refetch()}
        loadingLabel="Đang tải lịch học..."
      >
        <TabPanel idPrefix={tabsPrefix} value="week" activeValue={mode} className="space-y-6">
          <div className="grid gap-3 md:grid-cols-7">
            {weekRange.dateKeys.map((dateKey, idx) => {
              const dayLessons = lessonsByDate.get(dateKey) ?? [];
              const isToday = dateKey === todayKey;
              return (
                <section
                  key={dateKey}
                  aria-label={`${WEEKDAY_SHORT[idx]} ${formatDateKeyVi(dateKey)}`}
                  className={cn(
                    "flex flex-col gap-2 rounded-[2px] border p-3",
                    isToday
                      ? "border-[#5538EE] bg-[#ECE9FD]/45 dark:border-[#A998FF] dark:bg-[#231C4A]/45"
                      : "border-[#E2E0E8] bg-white dark:border-[#2B2936] dark:bg-[#17161C]",
                  )}
                >
                  <div className="flex items-center justify-between border-b border-[#E2E0E8] pb-2 dark:border-[#2B2936]">
                    <span className="text-xs font-semibold tabular-nums text-[#17161C] dark:text-[#E2E0E8]">
                      {WEEKDAY_SHORT[idx]} · {formatDateKeyVi(dateKey).slice(0, 5)}
                    </span>
                    {isToday ? (
                      <span className="rounded-[2px] bg-[#5538EE] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        Hôm nay
                      </span>
                    ) : null}
                  </div>
                  {dayLessons.length === 0 ? (
                    <p className="text-xs text-[#66636F] dark:text-[#A39FB0]">Không có lịch</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {dayLessons.map((lesson) => (
                        <li
                          key={lesson.id}
                          className="rounded-[2px] border border-[#5538EE]/25 bg-[#ECE9FD] px-2.5 py-1.5 text-xs dark:border-[#A998FF]/30 dark:bg-[#231C4A]"
                        >
                          <p className="font-semibold tabular-nums text-[#3A22C4] dark:text-[#A998FF]">
                            {formatVnTime(lesson.startTime)} – {formatVnTime(lesson.endTime)}
                          </p>
                          <p className="truncate font-medium text-[#17161C] dark:text-[#F5F5F5]">
                            {lesson.title}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>

          <section aria-label="Chi tiết các buổi học trong tuần" className="space-y-3">
            <h2 className="text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]">
              Danh sách buổi học trong tuần ({lessons.length})
            </h2>
            {lessons.length === 0 ? (
              <div className="lms-card px-5 py-4 text-sm text-[#66636F] dark:text-[#A39FB0]">
                Tuần này chưa có buổi học trực tuyến nào được lên lịch.
              </div>
            ) : (
              <div className="space-y-3">
                {lessons.map((lesson) => (
                  <LessonCard key={lesson.id} lesson={lesson} />
                ))}
              </div>
            )}
          </section>
        </TabPanel>

        <TabPanel idPrefix={tabsPrefix} value="month" activeValue={mode} className="space-y-6">
          <div className="lms-card overflow-x-auto p-0">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-[#E2E0E8] bg-[#F5F5F5] text-center text-xs font-semibold text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
                {WEEKDAY_SHORT.map((dayLabel) => (
                  <div key={dayLabel} className="py-2.5">
                    {dayLabel}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthGrid.cells.map((cell) => {
                  const dayLessons = lessonsByDate.get(cell.dateKey) ?? [];
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDayKey;
                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => setSelectedDayKey(cell.dateKey)}
                      aria-pressed={isSelected}
                      aria-label={`${formatDateKeyVi(cell.dateKey)}, ${dayLessons.length} buổi học`}
                      className={cn(
                        "flex min-h-[84px] flex-col items-start gap-1 border-b border-r border-[#E2E0E8] p-2 text-left transition-colors hover:bg-[#F5F5F5] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#5538EE] dark:border-[#2B2936] dark:hover:bg-[#22202B]",
                        !cell.inCurrentMonth && "bg-[#F5F5F5]/70 text-[#66636F] dark:bg-[#111015] dark:text-[#66636F]",
                        isSelected && "bg-[#ECE9FD]/60 ring-2 ring-inset ring-[#5538EE] dark:bg-[#231C4A]/60 dark:ring-[#A998FF]",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 items-center justify-center rounded-[2px] text-xs font-semibold tabular-nums",
                          isToday
                            ? "bg-[#5538EE] text-white"
                            : cell.inCurrentMonth
                              ? "text-[#17161C] dark:text-[#F5F5F5]"
                              : "text-[#66636F] dark:text-[#787485]",
                        )}
                      >
                        {Number(cell.dateKey.slice(8, 10))}
                      </span>
                      {dayLessons.slice(0, 2).map((lesson) => (
                        <span
                          key={lesson.id}
                          className="w-full truncate rounded-[2px] bg-[#ECE9FD] px-1.5 py-0.5 text-[11px] font-medium text-[#3A22C4] dark:bg-[#231C4A] dark:text-[#A998FF]"
                        >
                          {formatVnTime(lesson.startTime)} {lesson.title}
                        </span>
                      ))}
                      {dayLessons.length > 2 ? (
                        <span className="text-[11px] font-semibold text-[#5538EE] dark:text-[#A998FF]">
                          +{dayLessons.length - 2} buổi khác
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <section aria-label="Chi tiết ngày đã chọn" className="space-y-3">
            <h2 className="text-[18px] font-semibold text-[#17161C] dark:text-[#F5F5F5]">
              Buổi học ngày {formatDateKeyVi(selectedDayKey)} ({selectedDayLessons.length})
            </h2>
            {selectedDayLessons.length === 0 ? (
              <div className="lms-card px-5 py-4 text-sm text-[#66636F] dark:text-[#A39FB0]">
                Không có buổi học trực tuyến nào trong ngày {formatDateKeyVi(selectedDayKey)}.
              </div>
            ) : (
              <div className="space-y-3">
                {selectedDayLessons.map((lesson) => (
                  <LessonCard key={lesson.id} lesson={lesson} />
                ))}
              </div>
            )}
          </section>
        </TabPanel>
      </QueryState>
    </div>
  );
}
