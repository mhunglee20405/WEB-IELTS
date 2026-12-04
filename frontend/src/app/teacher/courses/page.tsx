"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BookOpen, CalendarClock, Plus, Users } from "lucide-react";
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
import { coursesApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";

type CourseFilter = "all" | "active" | "upcoming" | "pending_approval" | "draft" | "archived";

const COURSE_TABS: readonly TabItem<CourseFilter>[] = [
  { id: "all", label: "Tất cả" },
  { id: "active", label: "Đang hoạt động" },
  { id: "pending_approval", label: "Chờ phê duyệt" },
  { id: "upcoming", label: "Sắp mở" },
  { id: "draft", label: "Bản nháp" },
  { id: "archived", label: "Lưu trữ" },
];

const SHORT_DAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export default function TeacherCoursesPage() {
  const tabsPrefix = useId();
  const [statusFilter, setStatusFilter] = useState<CourseFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: teacherKeys.courses(statusFilter, searchTerm, page),
    queryFn: () =>
      coursesApi.list({
        status: statusFilter === "all" ? undefined : statusFilter,
        search: searchTerm || undefined,
        page,
        limit: 12,
      }),
    placeholderData: keepPreviousData,
  });

  const courses = query.data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quản lý khóa học"
        subtitle="Theo dõi lớp 1:1, lớp nhóm và danh sách học viên ghi danh."
        actions={
          <Link
            href="/teacher/courses/new"
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            <Plus className="h-4 w-4" aria-hidden={true} />
            Tạo khóa học mới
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
            setSearchTerm(next.trim());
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
        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {courses.map((course) => (
            <article
              key={course.id}
              className="flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/40"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <MetaTag variant="code">{course.code}</MetaTag>
                  <MetaTag variant="format">
                    {course.courseType === "1:1" ? "Lớp 1:1" : "Lớp nhóm"}
                  </MetaTag>
                  <StatusBadge status={course.status} />
                  <h2 className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                    <Link
                      href={`/teacher/courses/${encodeURIComponent(course.id)}`}
                      className="hover:text-blue-700 hover:underline dark:hover:text-blue-400"
                    >
                      {course.title}
                    </Link>
                  </h2>
                </div>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-700 tabular-nums dark:text-slate-300">
                    Band {course.startBand ?? "—"} → {course.targetBand ?? "—"} ·{" "}
                    {course.studentCount ?? 0}
                    {course.courseType === "1:1" ? "/1" : ""} học viên
                  </span>
                  {course.weeklySchedule && course.weeklySchedule.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
                      <CalendarClock className="h-3 w-3" aria-hidden={true} />
                      {course.weeklySchedule
                        .map((s) => `${SHORT_DAYS[s.dayOfWeek] ?? "Buổi"} ${s.startTimeHm}`)
                        .join(", ")}
                    </span>
                  ) : null}
                  {course.description ? (
                    <span className="truncate text-slate-500 dark:text-slate-400">
                      · {course.description}
                    </span>
                  ) : null}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Link
                  href={`/teacher/courses/${encodeURIComponent(course.id)}`}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  <BookOpen className="h-3.5 w-3.5" aria-hidden={true} />
                  Chỉnh sửa khóa học
                </Link>
                <Link
                  href={`/teacher/courses/${encodeURIComponent(course.id)}/students`}
                  className={buttonVariants({ variant: "soft", size: "sm" })}
                >
                  <Users className="h-3.5 w-3.5" aria-hidden={true} />
                  Quản lý học viên
                </Link>
              </div>
            </article>
          ))}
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

