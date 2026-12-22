"use client";

import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  FileCheck2,
  Lock,
  ShieldAlert,
  Video,
  X,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { StudyStreakHeatmapCard } from "@/components/dashboard/study-streak-heatmap-card";
import {
  buttonVariants,
  PageHeader,
  QueryState,
  TabPanel,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { collectPages } from "@/lib/api/collect-pages";
import { coursesApi, lessonsApi, penaltiesApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import type { CalendarEventKind, UnifiedCalendarEvent } from "@/lib/api/types";
import { useCalendarMode, type CalendarMode } from "@/lib/hooks/use-calendar-mode";
import { isHttpsUrl } from "@/lib/sanitize/html";
import { useNowMs } from "@/lib/time/use-now";
import {
  DEFAULT_TIMEZONE,
  addDaysToDateKey,
  formatDateKeyVi,
  formatVnDate,
  formatVnTime,
  getMonthGridForDateKey,
  getWeekRangeForDateKey,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

type EventKindFilter = "ALL" | CalendarEventKind;

const WEEKDAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

const MODE_TABS: readonly TabItem<CalendarMode>[] = [
  { id: "week", label: "Lịch tuần" },
  { id: "month", label: "Lịch tháng" },
];

const KIND_META: Record<
  CalendarEventKind,
  { label: string; chipClass: string; badgeClass: string; dotClass: string }
> = {
  LESSON: {
    label: "Buổi học",
    chipClass:
      "border-[var(--semantic-info)]/30 bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]",
    badgeClass:
      "border-[var(--semantic-info)]/35 bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]",
    dotClass: "bg-[var(--brand-primary)]",
  },
  MOCK_EXAM: {
    label: "Đề thi thử",
    chipClass:
      "border-[var(--semantic-warn)]/35 bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
    badgeClass:
      "border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
    dotClass: "bg-[var(--semantic-warn)]",
  },
  ASSIGNMENT_DEADLINE: {
    label: "Hạn nộp bài",
    chipClass:
      "border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
    badgeClass:
      "border-[var(--semantic-pass)]/35 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
    dotClass: "bg-[var(--semantic-pass)]",
  },
};

function isSafeInternalHref(rawHref?: string | null): boolean {
  if (!rawHref) return false;
  const trimmed = rawHref.trim();
  return trimmed.startsWith("/") && !trimmed.startsWith("//");
}

function resolveStudentEventHref(event: UnifiedCalendarEvent): string {
  const raw = event.ctaHref?.trim() ?? "";
  if (raw.startsWith("/assignments/")) {
    return `/student${raw}`;
  }
  if (raw.startsWith("/courses/")) {
    return "/student/courses";
  }
  if (raw.startsWith("/exam/")) {
    return `/student${raw}`;
  }
  if (isSafeInternalHref(raw)) {
    return raw;
  }
  if (event.kind === "MOCK_EXAM") {
    return "/student/exam";
  }
  if (event.kind === "ASSIGNMENT_DEADLINE") {
    return "/student/assignments";
  }
  return "/student/courses";
}

function resolveStudentActionLabel(event: UnifiedCalendarEvent): string {
  if (event.ctaLabel?.trim()) {
    return event.ctaLabel.trim();
  }
  if (event.kind === "MOCK_EXAM") {
    return event.status === "completed" || event.status === "submitted"
      ? "Xem kết quả"
      : "Vào thi";
  }
  if (event.kind === "ASSIGNMENT_DEADLINE") {
    if (event.status === "passed" || event.status === "completed") {
      return "Xem kết quả";
    }
    if (event.status === "overdue" || event.status === "submitted") {
      return "Làm lại";
    }
    return "Làm bài";
  }
  return "Xem lớp";
}

function groupEventsByDateKey(events: UnifiedCalendarEvent[]): {
  grouped: Map<string, UnifiedCalendarEvent[]>;
  invalidCount: number;
} {
  const grouped = new Map<string, UnifiedCalendarEvent[]>();
  let invalidCount = 0;

  const valid = events.filter((ev) => {
    if (!ev.startAt || Number.isNaN(Date.parse(ev.startAt))) {
      invalidCount += 1;
      return false;
    }
    return true;
  });

  valid.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));

  for (const ev of valid) {
    try {
      const key = getZonedDateParts(ev.startAt, DEFAULT_TIMEZONE).dateKey;
      const list = grouped.get(key) ?? [];
      list.push(ev);
      grouped.set(key, list);
    } catch {
      invalidCount += 1;
    }
  }

  return { grouped, invalidCount };
}

function CalendarEventIcon({
  kind,
  className,
}: {
  kind: CalendarEventKind;
  className?: string;
}) {
  if (kind === "MOCK_EXAM") {
    return <FileCheck2 className={className} aria-hidden={true} />;
  }
  if (kind === "ASSIGNMENT_DEADLINE") {
    return <ClipboardList className={className} aria-hidden={true} />;
  }
  return <Video className={className} aria-hidden={true} />;
}

function StudentCalendarEventRow({ event }: { event: UnifiedCalendarEvent }) {
  const meta = KIND_META[event.kind];
  const isLesson = event.kind === "LESSON";
  const isCancelled = event.status === "cancelled" || event.attendanceState === "CANCELLED";
  const isCompleted = event.status === "completed";
  const safeMeetUrl =
    isLesson && event.meetUrl && isHttpsUrl(event.meetUrl) ? event.meetUrl : null;
  const meetUnlocked = Boolean(event.meetUnlocked);
  const hasUnsafeMeetUrl = Boolean(isLesson && event.meetUrl && !safeMeetUrl);

  const timeDisplay =
    isLesson && event.endAt && !Number.isNaN(Date.parse(event.endAt))
      ? `${formatVnTime(event.startAt)} – ${formatVnTime(event.endAt)}`
      : formatVnTime(event.startAt);

  const attendanceBadge =
    isLesson && event.attendanceState === "ABSENT"
      ? {
          label: "+1 buổi vắng",
          className:
            "border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
        }
      : isLesson && event.attendanceState === "CANCELLED"
        ? {
            label: "Nghỉ",
            className:
              "border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]",
          }
        : isLesson && event.attendanceState === "PRESENT"
          ? {
              label: "Có mặt",
              className:
                "border-[var(--semantic-pass)]/35 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
            }
          : null;

  return (
    <article
      className={cn(
        "flex flex-col justify-between gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 text-[var(--text-primary)] sm:flex-row sm:items-center",
        isCancelled && "opacity-75",
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-none border px-2 py-0.5 text-[11px] font-semibold",
              meta.badgeClass,
            )}
          >
            <CalendarEventIcon kind={event.kind} className="h-3 w-3" />
            {meta.label}
          </span>
          {event.isMakeup ? (
            <span className="inline-flex items-center rounded-none border border-[var(--brand-primary)]/35 bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
              Học bù
            </span>
          ) : null}
          {attendanceBadge ? (
            <span
              className={cn(
                "inline-flex items-center rounded-none border px-2 py-0.5 text-[11px] font-semibold",
                attendanceBadge.className,
              )}
            >
              {attendanceBadge.label}
            </span>
          ) : null}
          {event.courseTitle ? (
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {event.courseTitle}
            </span>
          ) : null}
        </div>

        <h3
          className={cn(
            "text-base font-semibold text-[var(--text-primary)]",
            isCancelled && "line-through text-[var(--text-muted)]",
          )}
        >
          {event.title}
        </h3>

        <p className="text-xs font-medium tabular-nums text-[var(--text-secondary)]">
          {`${formatVnDate(event.startAt)} · ${timeDisplay} (GMT+7)`}
        </p>

        {hasUnsafeMeetUrl ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--semantic-warn)]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            Liên kết Google Meet bị chặn do không đúng định dạng HTTPS an toàn.
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
        {isLesson && !isCancelled && !isCompleted ? (
          hasUnsafeMeetUrl ? null : meetUnlocked && safeMeetUrl ? (
            <a
              href={safeMeetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({
                variant: "primary",
                size: "sm",
                className: "min-h-[40px]",
              })}
            >
              Vào lớp
              <ExternalLink className="h-3.5 w-3.5" aria-hidden={true} />
            </a>
          ) : meetUnlocked && !event.meetUrl ? (
            <button
              type="button"
              disabled
              className="inline-flex min-h-[40px] cursor-not-allowed items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden={true} />
              Chưa cập nhật liên kết Meet
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex min-h-[40px] cursor-not-allowed items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden={true} />
              Mở trước giờ học 15 phút
            </button>
          )
        ) : (
          <Link
            href={resolveStudentEventHref(event)}
            className={buttonVariants({
              variant: event.kind === "MOCK_EXAM" ? "primary" : "soft",
              size: "sm",
              className: "min-h-[40px]",
            })}
          >
            {resolveStudentActionLabel(event)}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden={true} />
          </Link>
        )}
      </div>
    </article>
  );
}

export default function StudentCalendarPage() {
  const tabsPrefix = useId();
  const nowMs = useNowMs(60_000);
  const todayKey = getZonedDateParts(nowMs, DEFAULT_TIMEZONE).dateKey;
  const currentMonthKey = todayKey.slice(0, 7);

  const [mode, setMode] = useCalendarMode("ielts_student_calendar_mode", "week");
  const [kindFilter, setKindFilter] = useState<EventKindFilter>("ALL");
  const [anchorDateKey, setAnchorDateKey] = useState<string>(() => todayKey);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => todayKey);
  const [weekDayFiltered, setWeekDayFiltered] = useState<boolean>(false);

  const weekRange = useMemo(() => getWeekRangeForDateKey(anchorDateKey), [anchorDateKey]);
  const monthGrid = useMemo(() => getMonthGridForDateKey(anchorDateKey), [anchorDateKey]);

  const activeRange =
    mode === "week"
      ? { from: weekRange.fromUtcIso, to: weekRange.toUtcIso }
      : { from: monthGrid.fromUtcIso, to: monthGrid.toUtcIso };

  const upcomingRange = useMemo(() => {
    const start = new Date(nowMs - 30 * 60_000);
    const end = new Date(nowMs + 30 * 86_400_000);
    return { from: start.toISOString(), to: end.toISOString() };
  }, [nowMs]);

  const courses = useQuery({
    queryKey: ["student", "calendar", "active-courses"],
    queryFn: ({ signal }) => collectPages(page => coursesApi.listMine({ page, status: "active", limit: 50 }, signal)),
  });
  const feedQuery = useQuery({
    queryKey: ["student", "calendar-feed", activeRange.from, activeRange.to],
    queryFn: () =>
      lessonsApi.getCalendarFeed({
        from: activeRange.from,
        to: activeRange.to,
      }),
    placeholderData: keepPreviousData,
  });

  const upcomingFeedQuery = useQuery({
    queryKey: ["student", "calendar-feed-upcoming", todayKey],
    queryFn: () =>
      lessonsApi.getCalendarFeed({
        from: upcomingRange.from,
        to: upcomingRange.to,
      }),
    staleTime: 60_000,
    retry: false,
  });

  const attendanceSummaryQuery = useQuery({
    queryKey: [...studentKeys.penaltiesMine, "summary", currentMonthKey],
    queryFn: () => penaltiesApi.getMySummary(currentMonthKey),
    staleTime: 60_000,
    retry: false,
  });

  const allRangeEvents = useMemo(() => feedQuery.data?.events ?? [], [feedQuery.data]);
  const filteredEvents = useMemo(
    () =>
      kindFilter === "ALL"
        ? allRangeEvents
        : allRangeEvents.filter((ev) => ev.kind === kindFilter),
    [allRangeEvents, kindFilter],
  );

  const { grouped: eventsByDate, invalidCount } = useMemo(
    () => groupEventsByDateKey(filteredEvents),
    [filteredEvents],
  );

  const nextLessonEvent = useMemo(() => {
    const candidates = [
      ...(upcomingFeedQuery.data?.events ?? []),
      ...allRangeEvents,
    ]
      .filter((ev) => {
        if (ev.kind !== "LESSON") return false;
        if (ev.status === "cancelled" || ev.status === "completed") return false;
        const endMs = Date.parse(ev.endAt || ev.startAt);
        return !Number.isNaN(endMs) && endMs >= nowMs;
      })
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
    return candidates[0] ?? null;
  }, [upcomingFeedQuery.data, allRangeEvents, nowMs]);

  const nextLessonSafeMeetUrl =
    nextLessonEvent?.meetUrl && isHttpsUrl(nextLessonEvent.meetUrl)
      ? nextLessonEvent.meetUrl
      : null;
  const nextLessonMeetUnlocked = Boolean(nextLessonEvent?.meetUnlocked);

  const totalAbsences = useMemo(
    () =>
      (attendanceSummaryQuery.data?.courseAttendance ?? []).reduce(
        (sum, c) => sum + c.absentCount,
        0,
      ),
    [attendanceSummaryQuery.data],
  );

  const countsByKind = useMemo(() => {
    let lessons = 0;
    let mockExams = 0;
    let assignments = 0;
    for (const ev of allRangeEvents) {
      if (ev.kind === "LESSON") lessons += 1;
      else if (ev.kind === "MOCK_EXAM") mockExams += 1;
      else if (ev.kind === "ASSIGNMENT_DEADLINE") assignments += 1;
    }
    return { total: allRangeEvents.length, lessons, mockExams, assignments };
  }, [allRangeEvents]);

  const handleNavigate = (direction: -1 | 1) => {
    if (mode === "week") {
      setAnchorDateKey((prev) => addDaysToDateKey(prev, direction * 7));
      setWeekDayFiltered(false);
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
    setWeekDayFiltered(false);
  };

  const rangeHeading =
    mode === "week"
      ? `Tuần ${formatDateKeyVi(weekRange.dateKeys[0]!)} – ${formatDateKeyVi(
          weekRange.dateKeys[6]!,
        )}`
      : `Tháng ${String(monthGrid.month).padStart(2, "0")}/${monthGrid.year}`;

  const weekListEvents = weekDayFiltered
    ? eventsByDate.get(selectedDayKey) ?? []
    : filteredEvents;
  const selectedDayEvents = eventsByDate.get(selectedDayKey) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Lịch học"
        title="hợp nhất"
        subtitle="Gộp buổi học trực tuyến, đề thi thử và hạn nộp bài theo múi giờ Việt Nam (GMT+7)."
      />

      {Boolean(courses.data?.items.length) && (
        <nav aria-label="Các khóa đang học" className="flex flex-wrap gap-2">
          {courses.data?.items.map((course, index) => (
            <Link key={course.id} href={`/student/courses#course-${encodeURIComponent(course.id)}`}
              className="flex min-h-10 max-w-full items-center gap-2 border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 text-sm font-semibold hover:underline">
              <span aria-hidden className="size-3 shrink-0" style={{ background: `hsl(${(252 + index * 137) % 360} 63% 52%)` }} />
              <span className="break-words">{course.code} · {course.title}</span>
            </Link>
          ))}
        </nav>
      )}
      {/* Top dual cards: Dark Next Lesson + Streak Heatmap */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section
          aria-label="Buổi học tiếp theo"
          className="rise-lesson rise-chamfer-16 relative flex flex-col gap-5 overflow-hidden rounded-none bg-[var(--night-card)] p-6 text-white lg:col-span-5"
        >


          <div className="relative space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#A998FF]">
                Buổi học tiếp theo
              </h2>
              {nextLessonEvent?.isMakeup ? (
                <span className="rounded-none border border-[#A998FF]/40 bg-[#5538EE]/30 px-2 py-0.5 text-[11px] font-semibold text-[#ECE9FD]">
                  Học bù
                </span>
              ) : null}
            </div>

            {nextLessonEvent ? (
              <div className="space-y-2">
                <p className="text-5xl font-semibold tracking-[-0.05em] xl:text-[72px] xl:leading-none tabular-nums text-white">
                  {formatVnTime(nextLessonEvent.startAt)}
                </p>
                <p className="text-sm font-semibold text-[#ECE9FD]">
                  {nextLessonEvent.title}
                </p>
                <p className="text-xs text-[#C9C7D1] tabular-nums">
                  {`${formatVnDate(nextLessonEvent.startAt)} · ${formatVnTime(nextLessonEvent.startAt)}${nextLessonEvent.endAt ? ` – ${formatVnTime(nextLessonEvent.endAt)}` : ""} (GMT+7)`}
                </p>
                {nextLessonEvent.courseTitle ? (
                  <p className="text-xs text-[#C9C7D1]">{nextLessonEvent.courseTitle}</p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-2xl font-light text-white">Chưa có buổi học sắp tới</p>
                <p className="text-xs text-[#C9C7D1]">
                  Kiểm tra lại lịch học hoặc luyện đề trong lúc chờ buổi mới.
                </p>
              </div>
            )}
          </div>

          <div className="relative border-t border-white/15 pt-4">
            {!nextLessonEvent ? (
              <Link
                href="/student/practice"
                className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none px-4 py-2.5 text-sm font-medium no-underline"
              >
                Luyện đề ngay
                <ArrowRight className="h-4 w-4" aria-hidden={true} />
              </Link>
            ) : nextLessonEvent.meetUrl && !nextLessonSafeMeetUrl ? (
              <p className="flex items-center gap-1.5 text-xs text-[#F2BD55]">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden={true} />
                Liên kết Google Meet bị chặn do không đúng định dạng HTTPS an toàn.
              </p>
            ) : nextLessonMeetUnlocked && nextLessonSafeMeetUrl ? (
              <a
                href={nextLessonSafeMeetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none px-4 py-2.5 text-sm font-medium no-underline"
              >
                <span>Vào lớp</span>
                <ExternalLink className="h-4 w-4" aria-hidden={true} />
              </a>
            ) : nextLessonMeetUnlocked && !nextLessonEvent.meetUrl ? (
              <button
                type="button"
                disabled
                className="inline-flex min-h-[44px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-none border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-[#C9C7D1]"
              >
                <Lock className="h-4 w-4 shrink-0" aria-hidden={true} />
                <span>Chưa cập nhật liên kết Meet</span>
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex min-h-[44px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-none border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-[#C9C7D1]"
              >
                <Lock className="h-4 w-4 shrink-0" aria-hidden={true} />
                <span>Mở trước giờ học 15 phút</span>
              </button>
            )}
          </div>
        </section>

        <div className="flex flex-col gap-3 lg:col-span-7">
          <StudyStreakHeatmapCard compact calendarHref="/student/calendar" />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <CalendarCheck2
                className="h-4 w-4 shrink-0 text-[var(--brand-primary)]"
                aria-hidden={true}
              />
              <span className="tabular-nums">
                {attendanceSummaryQuery.data
                  ? `Toàn khóa hiện có ${totalAbsences} buổi vắng (không tính điểm phạt).`
                  : "Xem chi tiết điểm danh và điểm phạt theo tháng."}
              </span>
            </div>
            <Link
              href="/student/penalties"
              className="font-semibold text-[var(--accent-primary)] hover:underline"
            >
              Xem điểm phạt & điểm danh →
            </Link>
          </div>
        </div>
      </div>

      {invalidCount > 0 ? (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-none border border-[var(--semantic-warn)]/40 bg-[var(--semantic-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--semantic-warn)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>
            {`Đã ẩn ${invalidCount} sự kiện có định dạng thời gian không hợp lệ từ máy chủ.`}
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
            onChange={(nextMode) => {
              setMode(nextMode);
              setWeekDayFiltered(false);
            }}
          />
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleNavigate(-1)}
            aria-label={mode === "week" ? "Tuần trước" : "Tháng trước"}
            className={buttonVariants({
              variant: "secondary",
              size: "md",
              className: "h-11 min-h-11 w-11 p-0",
            })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden={true} />
          </button>
          <span className="inline-flex h-11 items-center gap-2 rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-4 text-xs font-semibold tabular-nums text-[var(--text-primary)] sm:text-sm">
            <Calendar
              className="h-4 w-4 text-[var(--brand-primary)]"
              aria-hidden={true}
            />
            {rangeHeading}
          </span>
          <button
            type="button"
            onClick={() => handleNavigate(1)}
            aria-label={mode === "week" ? "Tuần sau" : "Tháng sau"}
            className={buttonVariants({
              variant: "secondary",
              size: "md",
              className: "h-11 min-h-11 w-11 p-0",
            })}
          >
            <ChevronRight className="h-4 w-4" aria-hidden={true} />
          </button>
          <button
            type="button"
            onClick={handleResetToday}
            className={buttonVariants({
              variant: "soft",
              size: "md",
              className: "h-11 min-h-11",
            })}
          >
            Hôm nay
          </button>
        </div>
      </Toolbar>

      {/* Event kind legend & filter */}
      <div
        role="group"
        aria-label="Lọc loại sự kiện"
        className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={kindFilter === "ALL"}
            onClick={() => setKindFilter("ALL")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
              kindFilter === "ALL"
                ? "border-[var(--border-strong)] bg-[var(--border-strong)] text-[var(--surface-card)]"
                : "border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-page)]",
            )}
          >
            {`Tất cả (${countsByKind.total})`}
          </button>
          {(
            [
              { key: "LESSON", count: countsByKind.lessons },
              { key: "MOCK_EXAM", count: countsByKind.mockExams },
              { key: "ASSIGNMENT_DEADLINE", count: countsByKind.assignments },
            ] as const
          ).map(({ key, count }) => {
            const meta = KIND_META[key];
            const active = kindFilter === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setKindFilter(key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? meta.badgeClass
                    : "border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-page)]",
                )}
              >
                <span
                  className={cn("h-2 w-2 rounded-none", meta.dotClass)}
                  aria-hidden={true}
                />
                {`${meta.label} (${count})`}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Bấm vào một ngày để lọc sự kiện bên dưới
        </p>
      </div>

      <QueryState
        isLoading={feedQuery.isLoading}
        isError={feedQuery.isError}
        error={feedQuery.error}
        onRetry={() => void feedQuery.refetch()}
        loadingLabel="Đang tải lịch học..."
      >
        <TabPanel idPrefix={tabsPrefix} value="week" activeValue={mode} className="space-y-6">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-7">
            {weekRange.dateKeys.map((dateKey, idx) => {
              const dayEvents = eventsByDate.get(dateKey) ?? [];
              const isToday = dateKey === todayKey;
              const isSelected = weekDayFiltered && dateKey === selectedDayKey;
              return (
                <button
                  key={dateKey}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${WEEKDAY_SHORT[idx]} ${formatDateKeyVi(dateKey)}, ${dayEvents.length} sự kiện`}
                  onClick={() => {
                    if (weekDayFiltered && selectedDayKey === dateKey) {
                      setWeekDayFiltered(false);
                    } else {
                      setSelectedDayKey(dateKey);
                      setWeekDayFiltered(true);
                    }
                  }}
                  className={cn(
                    "flex flex-col items-stretch gap-2 rounded-none border p-3 text-left transition-colors hover:bg-[var(--surface-page)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]",
                    isSelected
                      ? "border-[var(--brand-primary)] bg-[var(--surface-muted)]"
                      : isToday
                        ? "border-[var(--brand-primary)]/70 bg-[var(--surface-card)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-card)]",
                  )}
                >
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                      {`${WEEKDAY_SHORT[idx]} · ${formatDateKeyVi(dateKey).slice(0, 5)}`}
                    </span>
                    {isToday ? (
                      <span className="rounded-none bg-[var(--brand-primary)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                        Hôm nay
                      </span>
                    ) : null}
                  </div>
                  {dayEvents.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">Không có lịch</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {dayEvents.map((ev) => {
                        const meta = KIND_META[ev.kind];
                        return (
                          <li
                            key={ev.id}
                            className={cn(
                              "rounded-none border px-2 py-1.5 text-[11px]",
                              meta.chipClass,
                              ev.status === "cancelled" && "line-through opacity-75",
                            )}
                          >
                            <p className="font-semibold tabular-nums">
                              {`${formatVnTime(ev.startAt)} · ${meta.label}`}
                            </p>
                            <p className="truncate font-medium text-[var(--text-primary)]">
                              {ev.title}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </button>
              );
            })}
          </div>

          <section aria-label="Chi tiết sự kiện trong tuần" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                {weekDayFiltered
                  ? `Trong tuần · ngày ${formatDateKeyVi(selectedDayKey)} (${weekListEvents.length})`
                  : `Trong tuần (${weekListEvents.length})`}
              </h2>
              {weekDayFiltered ? (
                <button
                  type="button"
                  onClick={() => setWeekDayFiltered(false)}
                  className={buttonVariants({
                    variant: "secondary",
                    size: "sm",
                  })}
                >
                  <X className="h-3.5 w-3.5" aria-hidden={true} />
                  Xem cả tuần
                </button>
              ) : null}
            </div>

            {weekListEvents.length === 0 ? (
              <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-5 py-6 text-sm text-[var(--text-muted)]">
                {weekDayFiltered
                  ? `Không có buổi học, đề thi thử hoặc hạn nộp bài trong ngày ${formatDateKeyVi(selectedDayKey)}.`
                  : "Tuần này chưa có buổi học, đề thi thử hay hạn nộp bài nào."}
              </div>
            ) : (
              <div className="space-y-3">
                {weekListEvents.map((event) => (
                  <StudentCalendarEventRow key={event.id} event={event} />
                ))}
              </div>
            )}
          </section>
        </TabPanel>

        <TabPanel idPrefix={tabsPrefix} value="month" activeValue={mode} className="space-y-6">
          <div className="overflow-x-auto rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)]">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] bg-[var(--surface-page)] text-center text-xs font-semibold text-[var(--text-secondary)]">
                {WEEKDAY_SHORT.map((dayLabel) => (
                  <div key={dayLabel} className="py-2.5">
                    {dayLabel}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthGrid.cells.map((cell) => {
                  const dayEvents = eventsByDate.get(cell.dateKey) ?? [];
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDayKey;
                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => setSelectedDayKey(cell.dateKey)}
                      aria-pressed={isSelected}
                      aria-label={`${formatDateKeyVi(cell.dateKey)}, ${dayEvents.length} sự kiện`}
                      className={cn(
                        "flex min-h-[96px] flex-col items-start gap-1 border-r border-b border-[var(--border-subtle)] p-2 text-left transition-colors hover:bg-[var(--surface-page)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]",
                        !cell.inCurrentMonth &&
                          "bg-[var(--surface-page)]/70 text-[var(--text-muted)]",
                        isSelected &&
                          "bg-[var(--surface-muted)] ring-2 ring-inset ring-[var(--brand-primary)]",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 items-center justify-center rounded-none text-xs font-semibold tabular-nums",
                          isToday
                            ? "bg-[var(--brand-primary)] text-white"
                            : cell.inCurrentMonth
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]",
                        )}
                      >
                        {Number(cell.dateKey.slice(8, 10))}
                      </span>
                      {dayEvents.slice(0, 3).map((ev) => {
                        const meta = KIND_META[ev.kind];
                        return (
                          <span
                            key={ev.id}
                            className={cn(
                              "w-full truncate rounded-none border px-1.5 py-0.5 text-[11px] font-medium",
                              meta.chipClass,
                              ev.status === "cancelled" && "line-through opacity-75",
                            )}
                          >
                            {`${formatVnTime(ev.startAt)} ${ev.title}`}
                          </span>
                        );
                      })}
                      {dayEvents.length > 3 ? (
                        <span className="text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                          {`+${dayEvents.length - 3} mục khác`}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <section aria-label="Chi tiết ngày đã chọn" className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              {`Trong tháng · Buổi học ngày ${formatDateKeyVi(selectedDayKey)} (${selectedDayEvents.length})`}
            </h2>
            {selectedDayEvents.length === 0 ? (
              <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-5 py-6 text-sm text-[var(--text-muted)]">
                {`Không có buổi học, đề thi thử hoặc hạn nộp bài trong ngày ${formatDateKeyVi(selectedDayKey)}.`}
              </div>
            ) : (
              <div className="space-y-3">
                {selectedDayEvents.map((event) => (
                  <StudentCalendarEventRow key={event.id} event={event} />
                ))}
              </div>
            )}
          </section>
        </TabPanel>
      </QueryState>
    </div>
  );
}
