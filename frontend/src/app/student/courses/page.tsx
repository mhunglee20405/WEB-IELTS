"use client";

import { BookOpen, Calendar, ShieldAlert, UserCheck, Users } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  buttonVariants,
  MetaTag,
  PageHeader,
  QueryState,
  StatusBadge,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { collectPages } from "@/lib/api/collect-pages";
import { fetchAllLessonsForProgress } from "@/lib/student/course-lessons";
import { coursesApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import type { Course, CourseStatus, Lesson } from "@/lib/api/types";
import { useNowMs } from "@/lib/time/use-now";
import { formatDateKeyVi, formatVnDate, formatVnTime } from "@/lib/time/vn-time";

type CourseFilter = "all" | "active" | "upcoming" | "completed";

const COURSE_TABS: readonly TabItem<CourseFilter>[] = [
  { id: "all", label: "Tất cả" },
  { id: "active", label: "Đang học" },
  { id: "upcoming", label: "Sắp khai giảng" },
  { id: "completed", label: "Đã hoàn thành" },
];

const SHORT_DAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

const GROUP_SECTIONS: Array<{ status: CourseStatus; title: string }> = [
  { status: "active", title: "Đang học" },
  { status: "upcoming", title: "Sắp khai giảng" },
  { status: "completed", title: "Đã hoàn thành" },
];

function formatScheduleSummary(course: Course): string {
  if (course.weeklySchedule && course.weeklySchedule.length > 0) {
    return course.weeklySchedule
      .map((s) => `${SHORT_DAYS[s.dayOfWeek] ?? "Buổi"} ${s.startTimeHm}`)
      .join(", ");
  }
  if (course.startDate || course.endDate) {
    return `${course.startDate ? formatDateKeyVi(course.startDate) : "—"} – ${
      course.endDate ? formatDateKeyVi(course.endDate) : "—"
    }`;
  }
  return "Chưa cố định lịch";
}

function getCountdownDays(startDate: string | undefined, nowMs: number): number | null {
  if (!startDate) return null;
  const iso = startDate.length === 10 ? `${startDate}T00:00:00+07:00` : startDate;
  const targetMs = Date.parse(iso);
  if (Number.isNaN(targetMs)) return null;
  const diffDays = Math.ceil((targetMs - nowMs) / 86_400_000);
  return diffDays > 0 ? diffDays : 0;
}

export default function StudentCoursesPage() {
  const tabsPrefix = useId();
  const nowMs = useNowMs(60_000);
  const [filter, setFilter] = useState<CourseFilter>("all");

  const coursesQuery = useQuery({
    queryKey: studentKeys.courses(filter, 1),
    queryFn: ({ signal }) => collectPages((page) => coursesApi.listMine({
      status: filter === "all" ? undefined : filter, page, limit: 50,
    }, signal)),
  });

  const lessonsQuery = useQuery({
    queryKey: ["student", "courses", "lessons-summary"],
    queryFn: () => fetchAllLessonsForProgress(),
    staleTime: 60_000,
    retry: false,
  });

  const lessonsByCourse = useMemo(() => {
    const map = new Map<string, { total: number; completed: number; nextLesson: Lesson | null }>();
    for (const lesson of lessonsQuery.data ?? []) {
      if (lesson.status === "cancelled") continue;
      const entry = map.get(lesson.courseId) ?? { total: 0, completed: 0, nextLesson: null };
      entry.total += 1;
      if (lesson.status === "completed") {
        entry.completed += 1;
      } else {
        const startMs = Date.parse(lesson.startTime || lesson.startAt || "");
        const prevMs = entry.nextLesson
          ? Date.parse(entry.nextLesson.startTime || entry.nextLesson.startAt || "")
          : Infinity;
        if (!Number.isNaN(startMs) && startMs >= nowMs - 30 * 60_000 && startMs < prevMs) {
          entry.nextLesson = lesson;
        }
      }
      map.set(lesson.courseId, entry);
    }
    return map;
  }, [lessonsQuery.data, nowMs]);

  const courses = useMemo(() => coursesQuery.data?.items ?? [], [coursesQuery.data?.items]);
  const groupedSections = useMemo(() => {
    if (filter !== "all") {
      const label = COURSE_TABS.find((t) => t.id === filter)?.label ?? "Khóa học";
      return [{ status: filter as CourseStatus, title: label, items: courses }];
    }
    return GROUP_SECTIONS.map((sec) => ({
      ...sec,
      items: courses.filter((c) => c.status === sec.status),
    })).filter((sec) => sec.items.length > 0);
  }, [courses, filter]);

  const renderCourseCard = (course: Course) => {
    const isOneOnOne = course.courseType === "1:1";
    const lessonStats = lessonsByCourse.get(course.id);
    const totalLessons = lessonStats?.total ?? 0;
    const completedLessons = lessonStats?.completed ?? 0;
    const progressPct =
      totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
    const countdownDays =
      course.status === "upcoming" ? getCountdownDays(course.startDate, nowMs) : null;

    return (
      <article
        key={course.id}
        id={`course-${course.id}`}
        className="student-course rise-chamfer-32 flex flex-col justify-between gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
      >
        <div className="space-y-4">
          {/* Header tags & status */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <MetaTag variant="code">{course.code}</MetaTag>
              <MetaTag variant="format">
                {isOneOnOne ? (
                  <UserCheck className="h-3.5 w-3.5" aria-hidden={true} />
                ) : (
                  <Users className="h-3.5 w-3.5" aria-hidden={true} />
                )}
                {isOneOnOne ? "Lớp 1:1 Cá nhân" : "Lớp nhóm"}
              </MetaTag>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {countdownDays !== null ? (
                <span className="rounded-none bg-[var(--semantic-info-bg)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--semantic-info)]">
                  {countdownDays > 0 ? `Còn ${countdownDays} ngày` : "Sắp bắt đầu"}
                </span>
              ) : null}
              <StatusBadge status={course.status} />
            </div>
          </div>

          {/* Course title & description */}
          <div className="space-y-1">
            <h3 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {course.title}
            </h3>
            {course.description ? (
              <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                {course.description}
              </p>
            ) : null}
          </div>

          <div className="grid gap-6 md:grid-cols-[3fr_2fr]">
            <div className="student-stat">
              <span>Tiến độ buổi học</span>
              <p className="text-base font-semibold">
                <span className="sr-only">{completedLessons}/{totalLessons} buổi</span><strong aria-hidden className="text-5xl sm:text-6xl">{completedLessons}<span className="text-[var(--text-muted)]">/{totalLessons}</span></strong> buổi đã học
              </p>
              <progress aria-label="Tiến độ buổi học" value={progressPct} max={100} />
              <span>{course.startDate ? formatDateKeyVi(course.startDate) : "—"}{course.endDate ? " – " + formatDateKeyVi(course.endDate) : ""}</span>
            </div>
            <div className="student-stat">
              <span>Lộ trình band</span>
              <div className="flex justify-between text-3xl font-semibold tabular-nums">
                <span>{course.startBand ?? "—"} → {course.targetBand ?? "—"}</span>
              </div>
              <div className="h-2 bg-[var(--border-subtle)]" />
              <div className="flex justify-between"><span>Đầu vào</span><span>Mục tiêu</span></div>
            </div>
          </div>

          {/* 4-column info strip */}
          <dl className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-2.5 py-2.5 sm:pl-0">
              <dt className="text-[11px] text-[var(--text-muted)]">Giảng viên</dt>
              <dd className="mt-0.5 truncate font-semibold text-[var(--text-primary)]">
                {course.teacherName ?? "—"}
              </dd>
            </div>
            <div className="px-2.5 py-2.5">
              <dt className="text-[11px] text-[var(--text-muted)]">Lịch học</dt>
              <dd className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                {formatScheduleSummary(course)}
              </dd>
            </div>
            <div className="px-2.5 py-2.5">
              <dt className="text-[11px] text-[var(--text-muted)]">Nội dung</dt>
              <dd className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                {totalLessons > 0 ? `${totalLessons} buổi trực tuyến` : "Reading & Listening"}
              </dd>
            </div>
            <div className="px-2.5 py-2.5 sm:pr-0">
              <dt className="text-[11px] text-[var(--text-muted)]">Điểm danh</dt>
              <dd className="mt-0.5">
                <Link
                  href="/student/penalties"
                  className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden={true} />
                  <span>Xem điểm danh</span>
                </Link>
              </dd>
            </div>
          </dl>
        </div>

        {lessonStats?.nextLesson && (
          <section className="space-y-3">
            <h4 className="text-base font-semibold">Sắp tới trong khóa</h4>
            {(lessonsQuery.data ?? []).filter(l => l.courseId === course.id && l.status !== "cancelled" &&
              l.status !== "completed" && Date.parse(l.startTime || l.startAt || "") >= nowMs - 30 * 60_000)
              .sort((x,y) => Date.parse(x.startTime || x.startAt || "") - Date.parse(y.startTime || y.startAt || ""))
              .slice(0,3).map(lesson => {
                const start = lesson.startTime || lesson.startAt || "";
                return <Link key={lesson.id} href="/student/calendar" className="flex items-center gap-4 border-b border-[var(--border-subtle)] pb-3 hover:underline">
                  <span className="rise-chamfer-8 grid size-14 shrink-0 place-content-center bg-[var(--surface-muted)] text-center text-xl font-semibold text-[var(--accent-primary)]">{formatVnDate(start).slice(0,2)}</span>
                  <span className="text-sm"><strong className="block text-base">{lesson.title}</strong>{formatVnDate(start)} · {formatVnTime(start)}</span>
                </Link>;
              })}
          </section>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/student/assignments?courseId=${encodeURIComponent(course.id)}`}
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden={true} />
              Bài tập của khóa
              <span className="sr-only">: {course.title}</span>
            </Link>
            <Link
              href="/student/calendar"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              <Calendar className="h-3.5 w-3.5" aria-hidden={true} />
              Lịch học
              <span className="sr-only">: {course.title}</span>
            </Link>
          </div>
        </footer>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Khóa học của tôi"
        description={filter === "all" ? `Bạn đang học ${courses.filter(c => c.status === "active").length} khóa. Mọi giờ trên trang là giờ Việt Nam.` : "Mọi giờ trên trang là giờ Việt Nam."}
        actions={
          <details className="student-filters">
            <summary className="cursor-pointer text-sm font-semibold text-[var(--accent-primary)] hover:underline">Lọc khóa học</summary>
            <Toolbar
              tabs={
                <Tabs
                  idPrefix={tabsPrefix}
                  ariaLabel="Lọc khóa học theo trạng thái"
                  items={COURSE_TABS}
                  value={filter}
                  hasPanels={false}
                  onChange={setFilter}
                />
              }
            />
          </details>
        }
      />

      <QueryState
        isLoading={coursesQuery.isLoading}
        isError={coursesQuery.isError}
        error={coursesQuery.error}
        isEmpty={courses.length === 0}
        onRetry={() => void coursesQuery.refetch()}
        loadingLabel="Đang tải danh sách khóa học..."
        emptyTitle="Chưa có khóa học phù hợp"
        emptyDescription="Hiện chưa có khóa học nào thuộc trạng thái bạn đang chọn."
      >
        <div className="space-y-8">
          {groupedSections.map((section) => (
            <section key={section.status} className="space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                <h2 className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                  {section.title}
                </h2>
                <span className="rounded-none bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
                  {section.items.length} khóa
                </span>
              </div>
              <div className="grid gap-6">
                {section.items.map(renderCourseCard)}
              </div>
            </section>
          ))}
        </div>
      </QueryState>
    </div>
  );
}
