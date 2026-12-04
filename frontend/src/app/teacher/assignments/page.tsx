"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Send } from "lucide-react";
import {
  buttonVariants,
  DataTable,
  MetaTag,
  PageHeader,
  QueryState,
  StatusBadge,
  Toolbar,
  type DataTableColumn,
} from "@/components/ui";
import { coursesApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import type { Assignment, Course } from "@/lib/api/types";
import { fetchAllTeacherAssignments } from "@/lib/teacher/data-helpers";
import { formatDateKeyVi, formatVnDateTime } from "@/lib/time/vn-time";

type LegacyCourse = Course & { _id?: string };
type LegacyAssignment = Omit<Assignment, "courseId"> & {
  _id?: string;
  availableAt?: string;
  deadlineAt?: string;
  courseId: string | { id?: string; _id?: string } | null;
};

export default function TeacherAssignmentsPage() {
  const [courseFilter, setCourseFilter] = useState<string>("all");

  const coursesQuery = useQuery({
    queryKey: teacherKeys.courses("all", "", 1),
    queryFn: () => coursesApi.list({ limit: 100 }),
  });

  const assignmentsQuery = useQuery({
    queryKey: teacherKeys.assignmentsRoot,
    queryFn: () => fetchAllTeacherAssignments(coursesQuery.data?.items),
    enabled: coursesQuery.isSuccess,
  });

  const filtered = useMemo(() => {
    const items = assignmentsQuery.data ?? [];
    if (courseFilter === "all") return items;
    return items.filter((a) => {
      const rawCourseId = (a as LegacyAssignment).courseId;
      const aCourseId =
        typeof rawCourseId === "object" && rawCourseId !== null
          ? rawCourseId.id || rawCourseId._id
          : rawCourseId;
      return String(aCourseId) === String(courseFilter);
    });
  }, [assignmentsQuery.data, courseFilter]);

  const columns: DataTableColumn<Assignment>[] = [
    {
      key: "title",
      header: "Tên bài giao",
      renderCell: (row) => (
        <div>
          <p className="font-semibold text-slate-950 dark:text-slate-100">{row.title}</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">{row.courseTitle}</p>
        </div>
      ),
    },
    {
      key: "type",
      header: "Loại đề",
      renderCell: (row) => (
        <MetaTag variant={row.exerciseType === "listening" ? "info" : "accent"}>
          {row.exerciseType === "listening" ? "Listening" : "Reading"}
        </MetaTag>
      ),
    },
    {
      key: "window",
      header: "Khung ngày VN (GMT+7)",
      renderCell: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {formatDateKeyVi(row.assignedDate)}
          </p>
          <p className="text-slate-600 dark:text-slate-400">
            Mở {formatVnDateTime(row.openAt)} · Hạn {formatVnDateTime(row.dueAt)}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => {
        const now = Date.now();
        const legacyRow = row as LegacyAssignment;
        const openMs = new Date(row.openAt ?? legacyRow.availableAt ?? "").getTime();
        const dueMs = new Date(row.dueAt ?? legacyRow.deadlineAt ?? "").getTime();
        // Compute live lifecycle from timestamps (overrides stale DB status)
        let liveStatus: string = row.status ?? "scheduled";
        if (!Number.isNaN(openMs) && !Number.isNaN(dueMs)) {
          if (now < openMs) liveStatus = "scheduled";
          else if (now >= openMs && now < dueMs) liveStatus = "available";
          else liveStatus = "expired";
        }
        const badgeStatus =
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
        return <StatusBadge status={badgeStatus} labelOverride={label} />;
      },
    },
    {
      key: "actions",
      header: "Kết quả học viên",
      align: "end",
      renderCell: (row) => {
        const asgId = row.id || (row as LegacyAssignment)._id || "";
        return (
          <Link
            href={`/teacher/assignments/${encodeURIComponent(asgId)}/results`}
            className={buttonVariants({ variant: "soft", size: "sm" })}
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden={true} />
            Xem kết quả
          </Link>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quản lý bài tập đã giao"
        subtitle="Theo dõi lịch mở/đóng bài giao (GMT+7) và kết quả làm bài của học viên."
        actions={
          <Link
            href="/teacher/assignments/new"
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            <Send className="h-4 w-4" aria-hidden={true} />
            Giao bài tập mới
          </Link>
        }
      />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2.5">
          <label
            htmlFor="asg-course-filter"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Khóa học:
          </label>
          <select
            id="asg-course-filter"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="all">Tất cả khóa học</option>
            {(coursesQuery.data?.items ?? []).map((course) => {
              const cId = course.id || (course as LegacyCourse)._id || "";
              return (
                <option key={cId} value={cId}>
                  {course.code} — {course.title}
                </option>
              );
            })}
          </select>
        </div>
      </Toolbar>

      <QueryState
        isLoading={coursesQuery.isLoading || assignmentsQuery.isLoading}
        isError={coursesQuery.isError || assignmentsQuery.isError}
        error={coursesQuery.error ?? assignmentsQuery.error}
        onRetry={() => {
          void coursesQuery.refetch();
          void assignmentsQuery.refetch();
        }}
        loadingLabel="Đang tải danh sách bài giao..."
      >
        <DataTable
          caption={`Bài tập đã giao (${filtered.length})`}
          columns={columns}
          rows={filtered}
          getRowKey={(row) => row.id || (row as LegacyAssignment)._id || ""}
          emptyTitle="Chưa có bài tập nào được giao"
          emptyDescription="Nhấn 'Giao bài tập mới' để phân phối đề đã xuất bản cho lớp học."
        />
      </QueryState>
    </div>
  );
}
