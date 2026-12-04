"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Send,
  Trash2,
  Video,
} from "lucide-react";
import { LessonCard } from "@/components/student/lesson-card";
import { LessonModal } from "@/components/teacher/lesson-modal";
import {
  buttonVariants,
  ConfirmDialog,
  MetaTag,
  PageHeader,
  QueryState,
  StatusBadge,
  TabPanel,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { coursesApi, lessonsApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import type { Assignment, Lesson } from "@/lib/api/types";
import { fetchAllTeacherAssignments } from "@/lib/teacher/data-helpers";
import { computeLiveLessonStatus, isPastLesson } from "@/lib/time/lesson-status";
import {
  DEFAULT_TIMEZONE,
  addDaysToDateKey,
  formatDateKeyVi,
  formatVnDateTime,
  formatVnTime,
  getMonthGridForDateKey,
  getWeekRangeForDateKey,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { useCalendarMode, type CalendarMode } from "@/lib/hooks/use-calendar-mode";
import { cn } from "@/lib/utils/cn";

type CalendarLayer = "all" | "lessons" | "assignments";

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

function getAssignmentDateKey(assignment: Assignment): string | null {
  if (assignment.assignedDate && /^\d{4}-\d{2}-\d{2}/.test(assignment.assignedDate)) {
    return assignment.assignedDate.slice(0, 10);
  }
  const fallback = assignment.openAt || assignment.dueAt;
  if (!fallback) return null;
  const ms = Date.parse(fallback);
  if (Number.isNaN(ms)) return null;
  try {
    return getZonedDateParts(fallback, DEFAULT_TIMEZONE).dateKey;
  } catch {
    return null;
  }
}

function groupAssignmentsByDateKey(assignments: Assignment[]): Map<string, Assignment[]> {
  const grouped = new Map<string, Assignment[]>();
  const sorted = [...assignments].sort((a, b) => {
    const da = getAssignmentDateKey(a) ?? "";
    const db = getAssignmentDateKey(b) ?? "";
    if (da !== db) return da.localeCompare(db);
    return (a.title || "").localeCompare(b.title || "", "vi");
  });

  for (const asg of sorted) {
    const key = getAssignmentDateKey(asg);
    if (!key) continue;
    const list = grouped.get(key) ?? [];
    list.push(asg);
    grouped.set(key, list);
  }
  return grouped;
}

function getAssignmentLiveBadge(assignment: Assignment): {
  status: "completed" | "passed" | "upcoming";
  label: string;
} {
  const now = Date.now();
  const openMs = new Date(
    assignment.openAt ?? (assignment as unknown as Record<string, string>).availableAt ?? "",
  ).getTime();
  const dueMs = new Date(
    assignment.dueAt ?? (assignment as unknown as Record<string, string>).deadlineAt ?? "",
  ).getTime();

  let liveStatus: string = assignment.status ?? "scheduled";
  if (!Number.isNaN(openMs) && !Number.isNaN(dueMs)) {
    if (now < openMs) liveStatus = "scheduled";
    else if (now >= openMs && now < dueMs) liveStatus = "available";
    else liveStatus = "expired";
  }

  const status: "completed" | "passed" | "upcoming" =
    liveStatus === "closed" || liveStatus === "expired" || liveStatus === "completed"
      ? "completed"
      : liveStatus === "available" || liveStatus === "published"
        ? "passed"
        : "upcoming";

  const label =
    liveStatus === "closed" || liveStatus === "completed"
      ? "Đã đóng"
      : liveStatus === "expired"
        ? "Hết hạn"
        : liveStatus === "available" || liveStatus === "published"
          ? "Đang mở"
          : "Sắp mở";

  return { status, label };
}

function CompactAssignmentRow({ assignment }: { assignment: Assignment }) {
  const badge = getAssignmentLiveBadge(assignment);
  const asgId = assignment.id || (assignment as unknown as { _id?: string })._id || "";
  const dateKey = getAssignmentDateKey(assignment);

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-emerald-200/80 bg-white p-3.5 shadow-2xs transition-colors hover:border-emerald-300 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {dateKey ? (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 tabular-nums">
              {formatDateKeyVi(dateKey)}
            </span>
          ) : null}
          <MetaTag variant={assignment.exerciseType === "listening" ? "info" : "accent"}>
            {assignment.exerciseType === "listening" ? "Listening" : "Reading"}
          </MetaTag>
          <StatusBadge status={badge.status} labelOverride={badge.label} />
        </div>
        <p className="truncate text-sm font-semibold text-slate-950">{assignment.title}</p>
        <p className="text-xs text-slate-600">
          {assignment.courseTitle ? `${assignment.courseTitle} · ` : ""}
          Mở {formatVnDateTime(assignment.openAt)} · Hạn {formatVnDateTime(assignment.dueAt)}
        </p>
      </div>
      <Link
        href={`/teacher/assignments/${encodeURIComponent(asgId)}/results`}
        className={buttonVariants({ variant: "soft", size: "sm", className: "shrink-0 self-start sm:self-center" })}
      >
        <BarChart3 className="h-3.5 w-3.5" aria-hidden={true} />
        Kết quả
      </Link>
    </div>
  );
}

export default function TeacherCalendarPage() {
  const tabsPrefix = useId();
  const queryClient = useQueryClient();
  const [todayKey] = useState<string>(
    () => getZonedDateParts(new Date(), DEFAULT_TIMEZONE).dateKey,
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showPastLessons, setShowPastLessons] = useState(false);
  const [deletingLesson, setDeletingLesson] = useState<Lesson | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const deleteLessonMutation = useMutation({
    mutationFn: (id: string) => lessonsApi.remove(id),
    onSuccess: async () => {
      setDeletingLesson(null);
      await queryClient.invalidateQueries({ queryKey: ["teacher", "lessons"] });
      await queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard });
    },
  });
  const [mode, setMode] = useCalendarMode("ielts_teacher_calendar_mode", "week");
  const handleModeChange = (newMode: CalendarMode) => {
    setMode(newMode);
  };
  const [layer, setLayer] = useState<CalendarLayer>("all");
  const [anchorDateKey, setAnchorDateKey] = useState<string>(() => todayKey);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => todayKey);
  const [courseFilter, setCourseFilter] = useState<string>("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [modalNonce, setModalNonce] = useState(0);

  const coursesQuery = useQuery({
    queryKey: teacherKeys.courses("all", "", 1),
    queryFn: () => coursesApi.list({ limit: 100 }),
  });

  const assignmentsQuery = useQuery({
    queryKey: teacherKeys.assignmentsRoot,
    queryFn: () => fetchAllTeacherAssignments(coursesQuery.data?.items),
    enabled: coursesQuery.isSuccess,
  });

  const weekRange = useMemo(() => getWeekRangeForDateKey(anchorDateKey), [anchorDateKey]);
  const monthGrid = useMemo(() => getMonthGridForDateKey(anchorDateKey), [anchorDateKey]);

  const activeRange =
    mode === "week"
      ? { from: weekRange.fromUtcIso, to: weekRange.toUtcIso }
      : { from: monthGrid.fromUtcIso, to: monthGrid.toUtcIso };

  const lessonsQuery = useQuery({
    queryKey: teacherKeys.lessons(
      activeRange.from,
      activeRange.to,
      courseFilter || undefined,
    ),
    queryFn: () =>
      lessonsApi.list({
        from: activeRange.from,
        to: activeRange.to,
        courseId: courseFilter || undefined,
        limit: 100,
      }),
    placeholderData: keepPreviousData,
  });

  const courses = useMemo(() => coursesQuery.data?.items ?? [], [coursesQuery.data]);
  const allLessons = useMemo(() => lessonsQuery.data?.items ?? [], [lessonsQuery.data]);
  const hiddenPastCount = useMemo(
    () => allLessons.filter((l) => isPastLesson(l, nowMs)).length,
    [allLessons, nowMs],
  );
  const lessons = useMemo(
    () => (showPastLessons ? allLessons : allLessons.filter((l) => !isPastLesson(l, nowMs))),
    [allLessons, showPastLessons, nowMs],
  );
  const { grouped: lessonsByDate, invalidCount } = useMemo(
    () => groupLessonsByDateKey(lessons),
    [lessons],
  );

  const filteredAssignments = useMemo(() => {
    const items = assignmentsQuery.data ?? [];
    if (!courseFilter) return items;
    return items.filter((a) => {
      const aCourseId =
        typeof a.courseId === "object" && a.courseId !== null
          ? (a.courseId as { id?: string; _id?: string }).id ||
            (a.courseId as { id?: string; _id?: string })._id
          : a.courseId;
      return String(aCourseId) === String(courseFilter);
    });
  }, [assignmentsQuery.data, courseFilter]);

  const assignmentsByDate = useMemo(
    () => groupAssignmentsByDateKey(filteredAssignments),
    [filteredAssignments],
  );

  const weekAssignments = useMemo(() => {
    const keySet = new Set(weekRange.dateKeys);
    const list: Assignment[] = [];
    for (const key of weekRange.dateKeys) {
      if (keySet.has(key)) {
        const dayItems = assignmentsByDate.get(key);
        if (dayItems) list.push(...dayItems);
      }
    }
    return list;
  }, [weekRange.dateKeys, assignmentsByDate]);

  const monthAssignmentCount = useMemo(() => {
    let count = 0;
    for (const cell of monthGrid.cells) {
      count += assignmentsByDate.get(cell.dateKey)?.length ?? 0;
    }
    return count;
  }, [monthGrid.cells, assignmentsByDate]);

  const activeRangeAssignmentCount =
    mode === "week" ? weekAssignments.length : monthAssignmentCount;

  const showLessons = layer === "all" || layer === "lessons";
  const showAssignments = layer === "all" || layer === "assignments";

  const openCreateModal = () => {
    setEditingLesson(null);
    setModalNonce((n) => n + 1);
    setModalOpen(true);
  };

  const openEditModal = (lesson: Lesson) => {
    setEditingLesson(lesson);
    setModalNonce((n) => n + 1);
    setModalOpen(true);
  };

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

  const rangeHeading =
    mode === "week"
      ? `Tuần ${formatDateKeyVi(weekRange.dateKeys[0]!)} – ${formatDateKeyVi(
          weekRange.dateKeys[6]!,
        )}`
      : `Tháng ${String(monthGrid.month).padStart(2, "0")}/${monthGrid.year}`;

  const selectedDayLessons = lessonsByDate.get(selectedDayKey) ?? [];
  const selectedDayAssignments = assignmentsByDate.get(selectedDayKey) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lịch giảng dạy & Giao bài tập"
        subtitle="Theo dõi buổi học trực tuyến và lịch giao bài tập cho học viên theo múi giờ Việt Nam (GMT+7)."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/teacher/assignments/new"
              className={buttonVariants({ variant: "soft" })}
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              Giao bài tập
            </Link>
            <button
              type="button"
              onClick={openCreateModal}
              className={buttonVariants({ variant: "primary" })}
            >
              <Plus className="h-4 w-4" aria-hidden={true} />
              Lên lịch buổi học
            </button>
          </div>
        }
      />

      {invalidCount > 0 ? (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden={true} />
          <span>
            Đã ẩn {invalidCount} buổi học có định dạng thời gian không hợp lệ từ máy chủ để bảo đảm tính chính xác của lịch giảng dạy.
          </span>
        </div>
      ) : null}

      <Toolbar
        tabs={
          <Tabs
            idPrefix={tabsPrefix}
            ariaLabel="Chế độ xem lịch dạy"
            items={MODE_TABS}
            value={mode}
            onChange={handleModeChange}
          />
        }
      >
        <select
          aria-label="Lọc theo khóa học"
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
          className="h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        >
          <option value="">Tất cả khóa học</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code} — {course.title}
            </option>
          ))}
        </select>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleNavigate(-1)}
            aria-label={mode === "week" ? "Tuần trước" : "Tháng trước"}
            className={buttonVariants({ variant: "secondary", size: "sm", className: "min-w-[44px]" })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden={true} />
          </button>
          <span className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900">
            <Calendar className="h-4 w-4 text-blue-700" aria-hidden={true} />
            {rangeHeading}
          </span>
          <button
            type="button"
            onClick={() => handleNavigate(1)}
            aria-label={mode === "week" ? "Tuần sau" : "Tháng sau"}
            className={buttonVariants({ variant: "secondary", size: "sm", className: "min-w-[44px]" })}
          >
            <ChevronRight className="h-4 w-4" aria-hidden={true} />
          </button>
          <button
            type="button"
            onClick={() => {
              setAnchorDateKey(todayKey);
              setSelectedDayKey(todayKey);
            }}
            className={buttonVariants({ variant: "soft", size: "sm" })}
          >
            Hôm nay
          </button>
        </div>
      </Toolbar>

      {/* Compact layer filter & color legend */}
      <div
        role="group"
        aria-label="Lọc loại lịch hiển thị"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLayer("all")}
            aria-pressed={layer === "all"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              layer === "all"
                ? "bg-slate-900 text-white"
                : "text-slate-700 hover:bg-slate-100",
            )}
          >
            Tất cả
            <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] tabular-nums">
              {lessons.length + activeRangeAssignmentCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setLayer("lessons")}
            aria-pressed={layer === "lessons"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              layer === "lessons"
                ? "bg-blue-700 text-white"
                : "text-slate-700 hover:bg-blue-50",
            )}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                layer === "lessons" ? "bg-white" : "bg-blue-600",
              )}
              aria-hidden={true}
            />
            Buổi học
            <span className="tabular-nums opacity-85">({lessons.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setLayer("assignments")}
            aria-pressed={layer === "assignments"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              layer === "assignments"
                ? "bg-emerald-700 text-white"
                : "text-slate-700 hover:bg-emerald-50",
            )}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                layer === "assignments" ? "bg-white" : "bg-emerald-600",
              )}
              aria-hidden={true}
            />
            Lịch giao bài
            <span className="tabular-nums opacity-85">({activeRangeAssignmentCount})</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hiddenPastCount > 0 ? (
            <button
              type="button"
              onClick={() => setShowPastLessons((prev) => !prev)}
              aria-pressed={showPastLessons}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
                showPastLessons
                  ? "border-slate-300 bg-slate-100 text-slate-900"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
              )}
            >
              {showPastLessons ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden={true} />
                  Ẩn buổi đã qua
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden={true} />
                  Hiện {hiddenPastCount} buổi đã qua
                </>
              )}
            </button>
          ) : null}
          <p className="hidden text-xs text-slate-500 sm:block">
            Nhấn buổi học để sửa/xóa · Nhấn bài tập để xem kết quả
          </p>
        </div>
      </div>

      <QueryState
        isLoading={lessonsQuery.isLoading}
        isError={lessonsQuery.isError}
        error={lessonsQuery.error}
        onRetry={() => void lessonsQuery.refetch()}
        loadingLabel="Đang tải lịch dạy..."
      >
        <TabPanel idPrefix={tabsPrefix} value="week" activeValue={mode} className="space-y-6">
          <div className="grid gap-3 md:grid-cols-7">
            {weekRange.dateKeys.map((dateKey, idx) => {
              const dayLessons = showLessons ? lessonsByDate.get(dateKey) ?? [] : [];
              const dayAssignments = showAssignments ? assignmentsByDate.get(dateKey) ?? [] : [];
              const isToday = dateKey === todayKey;
              const isEmpty = dayLessons.length === 0 && dayAssignments.length === 0;
              return (
                <section
                  key={dateKey}
                  aria-label={`${WEEKDAY_SHORT[idx]} ${formatDateKeyVi(dateKey)}`}
                  className={cn(
                    "flex flex-col gap-2 rounded-xl border p-3",
                    isToday ? "border-blue-400 bg-blue-50/40" : "border-slate-200 bg-white",
                  )}
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {WEEKDAY_SHORT[idx]} · {formatDateKeyVi(dateKey).slice(0, 5)}
                    </span>
                    {isToday ? (
                      <span className="rounded bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        Hôm nay
                      </span>
                    ) : null}
                  </div>
                  {isEmpty ? (
                    <p className="text-xs text-slate-500">Trống lịch</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {dayLessons.map((lesson) => {
                        const liveStatus = computeLiveLessonStatus(lesson, nowMs);
                        return (
                          <li key={`lesson-${lesson.id}`}>
                            <button
                              type="button"
                              onClick={() => openEditModal(lesson)}
                              className={cn(
                                "w-full rounded-lg border p-2 text-left text-xs transition-colors",
                                liveStatus === "live"
                                  ? "border-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60"
                                  : liveStatus === "completed" || liveStatus === "cancelled"
                                    ? "border-slate-200 bg-slate-50 opacity-75 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:hover:bg-slate-800"
                                    : "border-blue-200 bg-blue-50 hover:bg-blue-100 dark:border-blue-800/80 dark:bg-blue-950/60 dark:hover:bg-blue-900/60",
                              )}
                            >
                              <p className="flex items-center justify-between gap-1 font-semibold text-blue-950 dark:text-blue-200">
                                <span className="inline-flex items-center gap-1">
                                  <Video className="h-3 w-3 shrink-0 text-blue-700 dark:text-blue-300" aria-hidden={true} />
                                  <span>
                                    {formatVnTime(lesson.startTime)} – {formatVnTime(lesson.endTime)}
                                  </span>
                                </span>
                                {liveStatus === "live" ? (
                                  <span className="rounded bg-emerald-600 px-1 py-0.5 text-[9px] font-bold text-white">
                                    LIVE
                                  </span>
                                ) : null}
                              </p>
                              <p className="mt-0.5 line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
                                {lesson.title}
                              </p>
                            </button>
                          </li>
                        );
                      })}
                      {dayAssignments.map((asg) => {
                        const asgId =
                          asg.id || (asg as unknown as { _id?: string })._id || "";
                        return (
                          <li key={`asg-${asgId}`}>
                            <Link
                              href={`/teacher/assignments/${encodeURIComponent(asgId)}/results`}
                              className="block w-full rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-left text-xs transition-colors hover:bg-emerald-100 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60"
                            >
                              <p className="flex items-center gap-1 font-semibold text-emerald-900 dark:text-emerald-300">
                                <ClipboardList
                                  className="h-3 w-3 shrink-0 text-emerald-700 dark:text-emerald-400"
                                  aria-hidden={true}
                                />
                                <span>
                                  {asg.exerciseType === "listening" ? "BT Listening" : "BT Reading"}
                                </span>
                              </p>
                              <p className="mt-0.5 line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
                                {asg.title}
                              </p>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>

          <div
            className={cn(
              "grid gap-6",
              showLessons && showAssignments ? "lg:grid-cols-2" : "grid-cols-1",
            )}
          >
            {showLessons ? (
              <section aria-label="Danh sách buổi học trong tuần" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-600" aria-hidden={true} />
                    Buổi học trong tuần ({lessons.length})
                  </h2>
                </div>
                {lessons.length === 0 ? (
                  <div className="lms-card text-sm text-slate-600">
                    {hiddenPastCount > 0 && !showPastLessons
                      ? `Tất cả ${hiddenPastCount} buổi học trong tuần này đã qua và đang được ẩn.`
                      : "Tuần này chưa có buổi học nào được lên lịch."}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {lessons.map((lesson) => (
                      <LessonCard
                        key={lesson.id}
                        lesson={lesson}
                        nowMs={nowMs}
                        actions={
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(lesson)}
                              aria-label={`Chỉnh sửa: ${lesson.title}`}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden={true} />
                              Sửa
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingLesson(lesson)}
                              aria-label={`Xóa: ${lesson.title}`}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                              Xóa
                            </button>
                          </>
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            {showAssignments ? (
              <section aria-label="Lịch giao bài tập trong tuần" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden={true} />
                    Lịch giao bài tập trong tuần ({weekAssignments.length})
                  </h2>
                  <Link
                    href="/teacher/assignments"
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Xem tất cả →
                  </Link>
                </div>
                {weekAssignments.length === 0 ? (
                  <div className="lms-card flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
                    <span>Tuần này chưa có bài tập nào được lên lịch giao.</span>
                    <Link
                      href="/teacher/assignments/new"
                      className={buttonVariants({ variant: "soft", size: "sm" })}
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden={true} />
                      Giao bài ngay
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {weekAssignments.map((asg) => (
                      <CompactAssignmentRow
                        key={asg.id || (asg as unknown as { _id?: string })._id}
                        assignment={asg}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>
        </TabPanel>

        <TabPanel idPrefix={tabsPrefix} value="month" activeValue={mode} className="space-y-6">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-700">
                {WEEKDAY_SHORT.map((dayLabel) => (
                  <div key={dayLabel} className="py-2.5">
                    {dayLabel}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthGrid.cells.map((cell) => {
                  const dayLessons = showLessons ? lessonsByDate.get(cell.dateKey) ?? [] : [];
                  const dayAssignments = showAssignments
                    ? assignmentsByDate.get(cell.dateKey) ?? []
                    : [];
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDayKey;
                  const totalItems = dayLessons.length + dayAssignments.length;
                  const visibleLessons = dayLessons.slice(0, 2);
                  const remainingSlots = Math.max(0, 3 - visibleLessons.length);
                  const visibleAssignments = dayAssignments.slice(0, remainingSlots);
                  const hiddenCount =
                    totalItems - visibleLessons.length - visibleAssignments.length;

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => setSelectedDayKey(cell.dateKey)}
                      aria-pressed={isSelected}
                      aria-label={`${formatDateKeyVi(cell.dateKey)}, ${dayLessons.length} buổi học, ${dayAssignments.length} bài tập`}
                      className={cn(
                        "flex min-h-[96px] flex-col items-start gap-1 border-b border-r border-slate-200 p-2 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700",
                        !cell.inCurrentMonth && "bg-slate-50 text-slate-600",
                        isSelected && "bg-blue-50/70 ring-2 ring-inset ring-blue-700",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                          isToday
                            ? "bg-blue-700 text-white"
                            : cell.inCurrentMonth
                              ? "text-slate-900"
                              : "text-slate-600",
                        )}
                      >
                        {Number(cell.dateKey.slice(8, 10))}
                      </span>
                      {visibleLessons.map((lesson) => (
                        <span
                          key={`m-l-${lesson.id}`}
                          className="w-full truncate rounded bg-blue-100 px-1.5 py-0.5 text-[11px] font-medium text-blue-950 dark:bg-blue-950/75 dark:text-blue-200"
                        >
                          {formatVnTime(lesson.startTime)} {lesson.title}
                        </span>
                      ))}
                      {visibleAssignments.map((asg) => {
                        const asgId =
                          asg.id || (asg as unknown as { _id?: string })._id || "";
                        return (
                          <span
                            key={`m-a-${asgId}`}
                            className="w-full truncate rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-950 dark:bg-emerald-950/75 dark:text-emerald-200"
                          >
                            BT: {asg.title}
                          </span>
                        );
                      })}
                      {hiddenCount > 0 ? (
                        <span className="text-[11px] font-semibold text-slate-700">
                          +{hiddenCount} mục khác
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div
            className={cn(
              "grid gap-6",
              showLessons && showAssignments ? "lg:grid-cols-2" : "grid-cols-1",
            )}
          >
            {showLessons ? (
              <section aria-label="Buổi học trong ngày" className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600" aria-hidden={true} />
                  Buổi học ngày {formatDateKeyVi(selectedDayKey)} ({selectedDayLessons.length})
                </h2>
                {selectedDayLessons.length === 0 ? (
                  <div className="lms-card text-sm text-slate-600">
                    Không có buổi học nào trong ngày {formatDateKeyVi(selectedDayKey)}.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedDayLessons.map((lesson) => (
                      <LessonCard
                        key={lesson.id}
                        lesson={lesson}
                        nowMs={nowMs}
                        actions={
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(lesson)}
                              aria-label={`Chỉnh sửa: ${lesson.title}`}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden={true} />
                              Sửa
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingLesson(lesson)}
                              aria-label={`Xóa: ${lesson.title}`}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                              Xóa
                            </button>
                          </>
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            {showAssignments ? (
              <section aria-label="Bài tập giao trong ngày" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden={true} />
                    Bài tập giao ngày {formatDateKeyVi(selectedDayKey)} ({selectedDayAssignments.length})
                  </h2>
                  <Link
                    href="/teacher/assignments/new"
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    + Giao bài
                  </Link>
                </div>
                {selectedDayAssignments.length === 0 ? (
                  <div className="lms-card text-sm text-slate-600">
                    Không có bài tập nào được giao trong ngày {formatDateKeyVi(selectedDayKey)}.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {selectedDayAssignments.map((asg) => (
                      <CompactAssignmentRow
                        key={asg.id || (asg as unknown as { _id?: string })._id}
                        assignment={asg}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : null}
          </div>
        </TabPanel>
      </QueryState>

      <LessonModal
        key={editingLesson?.id ?? `new-${modalNonce}`}
        open={modalOpen}
        courses={courses}
        initialLesson={editingLesson}
        defaultDateKey={selectedDayKey}
        onClose={() => setModalOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deletingLesson)}
        variant="danger"
        title="Xóa buổi học đã tạo?"
        description={
          deletingLesson
            ? `Buổi học "${deletingLesson.title}" sẽ bị xóa vĩnh viễn khỏi lịch dạy và lịch học của học viên.`
            : ""
        }
        confirmLabel="Xóa buổi học"
        cancelLabel="Giữ lại"
        isSubmitting={deleteLessonMutation.isPending}
        onClose={() => setDeletingLesson(null)}
        onConfirm={() => {
          if (deletingLesson) {
            deleteLessonMutation.mutate(deletingLesson.id);
          }
        }}
      />
    </div>
  );
}
