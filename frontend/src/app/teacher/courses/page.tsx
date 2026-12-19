"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BookOpen, CalendarClock, Plus, Send, Users } from "lucide-react";
import {
  buttonVariants,
  MetaTag,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  StatusBadge,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { coursesApi, lessonsApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import type { Lesson } from "@/lib/api/types";

const MAX_LESSON_PAGES = 10;

async function fetchAllLessonsForProgress(): Promise<Lesson[]> {
  const firstPage = await lessonsApi.list({ page: 1, limit: 100 });
  const items = [...firstPage.items];
  const totalPages = Math.min(firstPage.totalPages ?? 1, MAX_LESSON_PAGES);
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        lessonsApi.list({ page: i + 2, limit: 100 }),
      ),
    );
    for (const pageRes of rest) {
      items.push(...pageRes.items);
    }
  }
  return items;
}

type CourseFilter = "all" | "active" | "upcoming" | "pending_approval" | "completed";

const COURSE_TABS: readonly TabItem<CourseFilter>[] = [
  { id: "all", label: "Tất cả" },
  { id: "active", label: "Đang dạy" },
  { id: "pending_approval", label: "Chờ phê duyệt" },
  { id: "upcoming", label: "Sắp khai giảng" },
  { id: "completed", label: "Đã kết thúc" },
];

const SHORT_DAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export default function TeacherCoursesPage() {
  const tabsPrefix = useId();
  const [statusFilter, setStatusFilter] = useState<CourseFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);

  const trimmedSearch = searchTerm.trim();

  const query = useQuery({
    queryKey: teacherKeys.courses(statusFilter, trimmedSearch, page),
    queryFn: () =>
      coursesApi.list({
        status: statusFilter === "all" ? undefined : statusFilter,
        search: trimmedSearch || undefined,
        page,
        limit: 12,
      }),
    placeholderData: keepPreviousData,
  });

  const lessonsQuery = useQuery({
    queryKey: ["teacher", "courses", "lessons-progress"],
    queryFn: () => fetchAllLessonsForProgress(),
    staleTime: 60_000,
    retry: false,
  });

  const progressByCourse = useMemo(() => {
    const map = new Map<string, { completed: number; total: number }>();
    for (const lesson of lessonsQuery.data ?? []) {
      if (lesson.status === "cancelled") continue;
      const prev = map.get(lesson.courseId) ?? { completed: 0, total: 0 };
      prev.total += 1;
      if (lesson.status === "completed") prev.completed += 1;
      map.set(lesson.courseId, prev);
    }
    return map;
  }, [lessonsQuery.data]);

  const courses = query.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Quản lý"
        title="khóa học"
        subtitle="Theo dõi lớp 1:1, lớp nhóm, tiến độ buổi học và danh sách học viên ghi danh."
        actions={
          <Link
            href="/teacher/courses/new"
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <Plus className="h-4 w-4" aria-hidden={true} />
            Tạo khóa học
          </Link>
        }
      />

      <Toolbar
        tabs={
          <Tabs
            idPrefix={tabsPrefix}
            ariaLabel="Lọc trạng thái khóa học"
            items={COURSE_TABS}
            value={statusFilter}
            hasPanels={false}
            onChange={(next) => {
              setStatusFilter(next);
              setPage(1);
            }}
          />
        }
      >
        <SearchInput
          id="course-search"
          label="Tìm kiếm khóa học"
          placeholder="Tìm theo mã hoặc tên khóa..."
          value={searchTerm}
          onChange={(next) => {
            setSearchTerm(next);
            setPage(1);
          }}
        />
      </Toolbar>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={!query.isLoading && !query.isError && courses.length === 0}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có khóa học nào phù hợp"
        emptyDescription="Tạo khóa học mới hoặc thay đổi từ khóa/bộ lọc trạng thái."
      >
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => {
            const lessonStats = progressByCourse.get(course.id);
            const completed = lessonStats?.completed ?? 0;
            const total = lessonStats?.total ?? 0;
            const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
            const isAssignable =
              course.status === "active" || course.status === "upcoming";

            return (
              <article
                key={course.id}
                className="rise-chamfer-16 flex flex-col justify-between gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-[var(--text-primary)]"
              >
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <MetaTag variant="code">{course.code}</MetaTag>
                      <MetaTag variant="format">
                        {course.courseType === "1:1" ? "Lớp 1:1" : "Lớp nhóm"}
                      </MetaTag>
                    </div>
                    <StatusBadge status={course.status} />
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                      <Link
                        href={`/teacher/courses/${encodeURIComponent(course.id)}`}
                        className="rise-link hover:text-[var(--accent-primary)]"
                      >
                        {course.title}
                      </Link>
                    </h2>
                    {course.description ? (
                      <p className="line-clamp-2 text-xs text-[var(--text-secondary)]">
                        {course.description}
                      </p>
                    ) : null}
                  </div>

                  <dl className="grid grid-cols-2 gap-3 border-y border-[var(--border-subtle)] py-3 text-xs">
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">Học viên</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {course.studentCount ?? 0}
                        {course.courseType === "1:1" ? "/1" : ""} học viên
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--text-muted)]">Lộ trình Band</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {course.startBand ?? "—"} → {course.targetBand ?? "—"}
                      </dd>
                    </div>
                  </dl>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-secondary)]">Tiến độ buổi học</span>
                      <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                        {total > 0 ? `${completed}/${total} buổi` : "Chưa có lịch"}
                      </span>
                    </div>
                    <div className="h-2 w-full bg-[var(--surface-subtle)]">
                      <div
                        className="rise-progress-diagonal h-full bg-[var(--brand-primary)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {course.weeklySchedule && course.weeklySchedule.length > 0 ? (
                    <p className="inline-flex items-center gap-1.5 rounded-none bg-[var(--semantic-info-bg)] px-2 py-1 text-[11px] font-medium text-[var(--semantic-info)]">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                      <span>
                        {course.weeklySchedule
                          .map((s) => `${SHORT_DAYS[s.dayOfWeek] ?? "Buổi"} ${s.startTimeHm}`)
                          .join(", ")}
                      </span>
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href={`/teacher/courses/${encodeURIComponent(course.id)}`}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden={true} />
                    Chỉnh sửa
                  </Link>
                  <Link
                    href={`/teacher/courses/${encodeURIComponent(course.id)}/students`}
                    className={buttonVariants({ variant: "soft", size: "sm" })}
                  >
                    <Users className="h-3.5 w-3.5" aria-hidden={true} />
                    Học viên
                  </Link>
                  {isAssignable ? (
                    <Link
                      href={`/teacher/assignments/new?courseId=${encodeURIComponent(course.id)}`}
                      className={buttonVariants({ variant: "secondary", size: "sm" })}
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden={true} />
                      Giao bài
                    </Link>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>

        {query.data ? (
          <Pagination
            page={query.data.page}
            totalPages={query.data.totalPages}
            totalItems={query.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </QueryState>
    </div>
  );
}
