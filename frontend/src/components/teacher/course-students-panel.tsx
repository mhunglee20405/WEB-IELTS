"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Clock,
  GraduationCap,
  Mail,
  Phone,
  ShieldAlert,
  UserPlus,
  Users,
} from "lucide-react";
import {
  buttonVariants,
  DataTable,
  QueryState,
  SearchInput,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { formatStudyDuration } from "@/hooks/use-study-time-heartbeat";
import { coursesApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import type { CourseStudent } from "@/lib/api/types";
import { formatVnDate, formatVnDateTime } from "@/lib/time/vn-time";

export interface CourseStudentsPanelProps {
  courseId: string;
  courseTitle?: string;
  courseType?: "1:1" | "group";
  /** "teacher" links student names to /teacher/students/[id] and shows enrollment management button */
  portal?: "teacher" | "admin";
  /** Compact mode for inside modals (omits outer card border/padding) */
  compact?: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "HV";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function CourseStudentsPanel({
  courseId,
  courseTitle,
  courseType,
  portal = "teacher",
  compact = false,
}: CourseStudentsPanelProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const rosterQuery = useQuery({
    queryKey: teacherKeys.courseStudents(courseId, 1),
    queryFn: () => coursesApi.listStudents(courseId, { limit: 100 }),
    enabled: Boolean(courseId),
  });

  const roster = useMemo(() => rosterQuery.data?.items ?? [], [rosterQuery.data]);
  const activeCount = useMemo(
    () => roster.filter((s) => s.status === "active").length,
    [roster],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roster.filter((student) => {
      if (statusFilter === "active" && student.status !== "active") return false;
      if (statusFilter === "inactive" && student.status === "active") return false;
      if (!q) return true;
      return (
        student.fullName.toLowerCase().includes(q) ||
        student.email.toLowerCase().includes(q) ||
        (student.phone ?? "").toLowerCase().includes(q)
      );
    });
  }, [roster, search, statusFilter]);

  const columns: DataTableColumn<CourseStudent>[] = [
    {
      key: "student",
      header: "Học viên",
      renderCell: (row) => (
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden={true}
            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800"
          >
            {getInitials(row.fullName || "HV")}
          </span>
          <div className="min-w-0">
            {portal === "teacher" ? (
              <Link
                href={`/teacher/students/${encodeURIComponent(row.studentId)}`}
                className="font-semibold text-blue-800 hover:underline"
              >
                {row.fullName || "Học viên"}
              </Link>
            ) : (
              <p className="font-semibold text-slate-950">{row.fullName || "Học viên"}</p>
            )}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3 w-3 shrink-0" aria-hidden={true} />
                <span className="truncate">{row.email || "—"}</span>
              </span>
              {row.phone ? (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Phone className="h-3 w-3 shrink-0" aria-hidden={true} />
                  {row.phone}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "band",
      header: "Band điểm",
      renderCell: (row) => (
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 tabular-nums">
          <GraduationCap className="h-3.5 w-3.5 text-blue-700 shrink-0" aria-hidden={true} />
          <span>
            {row.currentBand != null || row.targetBand != null
              ? `${row.currentBand ?? "—"} → ${row.targetBand ?? "—"}`
              : "Chưa cập nhật"}
          </span>
        </div>
      ),
    },
    {
      key: "study",
      header: "Thời gian học",
      renderCell: (row) => (
        <div className="text-xs">
          <p className="inline-flex items-center gap-1 font-semibold text-slate-900 tabular-nums">
            <Clock className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden={true} />
            {formatStudyDuration(row.totalStudySeconds ?? 0)}
          </p>
          <p className="text-slate-600">
            {row.lastActiveAt
              ? `Gần nhất: ${formatVnDateTime(row.lastActiveAt)}`
              : "Chưa ghi nhận"}
          </p>
        </div>
      ),
    },
    {
      key: "penalty",
      header: "Điểm phạt",
      renderCell: (row) => {
        const pts = row.penaltyPoints ?? 0;
        return (
          <span
            className={
              pts > 0
                ? "inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700 tabular-nums"
                : "inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 tabular-nums"
            }
          >
            {pts > 0 ? <ShieldAlert className="h-3 w-3" aria-hidden={true} /> : null}
            {pts} điểm
          </span>
        );
      },
    },
    {
      key: "enrolledAt",
      header: "Ghi danh",
      renderCell: (row) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900 tabular-nums">
            {formatVnDate(row.enrolledAt)}
          </p>
          <div className="mt-1">
            <StatusBadge status={row.status} />
          </div>
        </div>
      ),
    },
  ];

  const content = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-950">
            <Users className="h-5 w-5 text-blue-700" aria-hidden={true} />
            <span>
              Danh sách học viên{courseTitle ? ` — ${courseTitle}` : ""}
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Đang học: <strong className="tabular-nums text-slate-900">{activeCount}</strong>
            {courseType === "1:1" ? " / 1" : ""} · Tổng hồ sơ ghi danh:{" "}
            <strong className="tabular-nums text-slate-900">{roster.length}</strong>
          </p>
        </div>

        {portal === "teacher" ? (
          <Link
            href={`/teacher/courses/${encodeURIComponent(courseId)}/students`}
            className={buttonVariants({ variant: "soft", size: "sm" })}
          >
            <UserPlus className="h-4 w-4" aria-hidden={true} />
            Thêm / Rút học viên
          </Link>
        ) : null}
      </div>

      {roster.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            id={`course-students-search-${courseId}`}
            label="Tìm học viên trong khóa"
            placeholder="Tìm theo tên, email hoặc SĐT..."
            value={search}
            onChange={setSearch}
            className="sm:w-64"
          />
          <select
            aria-label="Lọc trạng thái học viên"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "active" | "inactive")
            }
            className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
          >
            <option value="all">Tất cả ({roster.length})</option>
            <option value="active">Đang học ({activeCount})</option>
            <option value="inactive">Đã rút / Tạm ngưng ({roster.length - activeCount})</option>
          </select>
        </div>
      ) : null}

      <QueryState
        isLoading={rosterQuery.isLoading}
        isError={rosterQuery.isError}
        error={rosterQuery.error}
        onRetry={() => void rosterQuery.refetch()}
        loadingLabel="Đang tải danh sách học viên trong khóa..."
      >
        <DataTable
          caption={`Học viên trong khóa (${filtered.length})`}
          columns={columns}
          rows={filtered}
          getRowKey={(row) => row.studentId || row.email}
          emptyTitle="Khóa học chưa có học viên nào"
          emptyDescription={
            portal === "teacher"
              ? "Nhấn 'Thêm / Rút học viên' để ghi danh học viên vào lớp này."
              : "Chưa có học viên nào được ghi danh vào khóa học này."
          }
        />
      </QueryState>
    </div>
  );

  if (compact) {
    return content;
  }

  return <section className="lms-card">{content}</section>;
}
