"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, ArrowLeft, CheckCircle2, UserMinus, UserPlus } from "lucide-react";
import {
  ConfirmDialog,
  DataTable,
  PageHeader,
  QueryState,
  SearchInput,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { formatStudyDuration } from "@/hooks/use-study-time-heartbeat";
import { coursesApi, usersApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { adminKeys, teacherKeys } from "@/lib/api/query-keys";
import type { CourseStudent } from "@/lib/api/types";
import { formatVnDate } from "@/lib/time/vn-time";

export default function TeacherCourseStudentsPage() {
  const params = useParams<{ id: string }>();
  const courseId = decodeURIComponent(params.id);
  const queryClient = useQueryClient();

  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [removingStudent, setRemovingStudent] = useState<CourseStudent | null>(null);

  const trimmedStudentSearch = studentSearch.trim();

  const courseQuery = useQuery({
    queryKey: teacherKeys.courseDetail(courseId),
    queryFn: () => coursesApi.getById(courseId),
  });

  const rosterQuery = useQuery({
    queryKey: teacherKeys.courseStudents(courseId, 1),
    queryFn: () => coursesApi.listStudents(courseId, { limit: 100 }),
  });

  const course = courseQuery.data;
  const roster = rosterQuery.data?.items ?? [];
  const activeRosterCount = roster.filter((s) => s.status === "active").length;
  const isOneOnOneAtLimit = course?.courseType === "1:1" && activeRosterCount >= 1;
  const awaitingApproval = course?.status === "pending_approval";
  const canEnroll = courseQuery.isSuccess && rosterQuery.isSuccess &&
    !awaitingApproval && course?.status !== "archived" && !isOneOnOneAtLimit;

  const availableStudentsQuery = useQuery({
    enabled: canEnroll,
    queryKey: ["teacher", "student-picker-users", trimmedStudentSearch],
    queryFn: async () => {
      try {
        const res = await usersApi.list({
          role: "student",
          search: trimmedStudentSearch || undefined,
          limit: 100,
        });
        return res.items;
      } catch {
        return null;
      }
    },
    placeholderData: keepPreviousData,
  });

  const refreshRoster = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: teacherKeys.courseStudents(courseId, 1) }),
    queryClient.invalidateQueries({ queryKey: teacherKeys.courseDetail(courseId) }),
    queryClient.invalidateQueries({ queryKey: teacherKeys.coursesRoot }),
    queryClient.invalidateQueries({ queryKey: adminKeys.coursesRoot }),
    queryClient.invalidateQueries({ queryKey: teacherKeys.studentsDirectory }),
  ]);

  const addMutation = useMutation({
    mutationFn: (studentId: string) => coursesApi.addStudent(courseId, { studentId }),
    onSuccess: async (added) => {
      setFeedback(`Đã ghi danh học viên "${added.fullName}" vào khóa học.`);
      setSelectedStudentId("");
      await refreshRoster();
    },
  });

  const removeMutation = useMutation({
    mutationFn: (studentId: string) => coursesApi.removeStudent(courseId, studentId),
    onSuccess: async () => {
      setFeedback("Đã rút học viên khỏi khóa học.");
      setRemovingStudent(null);
      await refreshRoster();
    },
  });

  const pickerUsers = canEnroll && availableStudentsQuery.data !== undefined
    ? availableStudentsQuery.data
    : [];
  const enrolledSet = new Set(roster.filter((r) => r.status === "active").map((r) => r.studentId));
  const normalizedStudentSearch = trimmedStudentSearch.toLowerCase();
  const candidateStudents =
    pickerUsers?.filter((u) => {
      if (enrolledSet.has(u.id)) return false;
      if (!normalizedStudentSearch) return true;
      return `${u.fullName} ${u.email}`.toLowerCase().includes(normalizedStudentSearch);
    }) ?? [];
  const filteredRoster = normalizedStudentSearch
    ? roster.filter((r) =>
        `${r.fullName ?? ""} ${r.email ?? ""} ${r.phone ?? ""}`
          .toLowerCase()
          .includes(normalizedStudentSearch),
      )
    : roster;

  const handleEnrollSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedback(null);
    if (!canEnroll || !selectedStudentId.trim()) {
      return;
    }
    addMutation.mutate(selectedStudentId.trim());
  };

  const columns: DataTableColumn<CourseStudent>[] = [
    {
      key: "fullName",
      header: "Học viên",
      renderCell: (row) => (
        <div>
          <Link
            href={`/teacher/students/${encodeURIComponent(row.studentId)}`}
            className="font-semibold text-blue-800 hover:underline"
          >
            {row.fullName || "Học viên"}
          </Link>
          <p className="text-xs text-slate-600">
            {row.email}
            {row.phone ? ` · ${row.phone}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "band",
      header: "Band điểm",
      renderCell: (row) => (
        <span className="text-xs font-medium text-slate-800 tabular-nums">
          {row.currentBand != null || row.targetBand != null
            ? `${row.currentBand ?? "—"} → ${row.targetBand ?? "—"}`
            : "—"}
        </span>
      ),
    },
    {
      key: "study",
      header: "Thời gian học",
      renderCell: (row) => (
        <span className="text-xs font-medium text-slate-800 tabular-nums">
          {formatStudyDuration(row.totalStudySeconds ?? 0)}
        </span>
      ),
    },
    {
      key: "penalty",
      header: "Điểm phạt",
      renderCell: (row) => (
        <span
          className={
            (row.penaltyPoints ?? 0) > 0
              ? "text-xs font-semibold text-red-700 tabular-nums"
              : "text-xs text-slate-700 tabular-nums"
          }
        >
          {row.penaltyPoints ?? 0} điểm
        </span>
      ),
    },
    {
      key: "enrolledAt",
      header: "Ngày ghi danh",
      renderCell: (row) => formatVnDate(row.enrolledAt),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "actions",
      header: "Thao tác",
      align: "end",
      renderCell: (row) =>
        row.status === "active" ? (
          <button
            type="button"
            onClick={() => setRemovingStudent(row)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-800 hover:bg-red-50"
          >
            <UserMinus className="h-3.5 w-3.5" aria-hidden={true} />
            Rút khỏi lớp
          </button>
        ) : (
          <button
            type="button"
            onClick={() => addMutation.mutate(row.studentId)}
            disabled={addMutation.isPending || !canEnroll}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden={true} />
            Ghi danh lại
          </button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={course ? `Học viên lớp: ${course.title}` : "Quản lý học viên khóa học"}
        subtitle={
          course
            ? `${course.code} · ${course.courseType === "1:1" ? "Lớp 1:1" : "Lớp nhóm"}`
            : undefined
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/teacher/courses/${encodeURIComponent(courseId)}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden={true} />
              Thông tin khóa học
            </Link>
          </div>
        }
      />

      {isOneOnOneAtLimit ? (
        <div
          role="note"
          className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden={true} />
          <div>
            <p className="font-semibold">Khóa học 1:1 đã đủ 1 học viên đang theo học</p>
            <p className="mt-1 text-xs text-amber-900">
              Hệ thống chỉ cho phép 1 học viên hoạt động tại một thời điểm đối với lớp 1:1. Vui
              lòng rút học viên hiện tại trước nếu muốn thay đổi người học.
            </p>
          </div>
        </div>
      ) : null}

      <section className="lms-card space-y-4">
        <h2 className="text-lg font-semibold text-slate-950">Ghi danh học viên vào lớp</h2>

        {feedback ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm font-medium text-emerald-900"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{feedback}</span>
          </div>
        ) : null}

        {addMutation.isError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
            <span>{getFriendlyErrorMessage(addMutation.error)}</span>
          </div>
        ) : null}

        {awaitingApproval && (
          <p role="status">Lớp đang chờ duyệt. Bạn có thể ghi danh sau khi quản trị viên phê duyệt.</p>
        )}
        {pickerUsers !== null ? (
          <SearchInput
            id="enroll-student-search"
            label="Tìm kiếm học viên theo tên hoặc email"
            placeholder="Tìm học viên theo tên hoặc email..."
            value={studentSearch}
            onChange={(value) => { setStudentSearch(value); setSelectedStudentId(""); }}
            className="sm:max-w-sm"
          />
        ) : null}

        <form onSubmit={handleEnrollSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="enroll-student" className="block text-sm font-medium text-slate-900">
              {pickerUsers ? "Chọn học viên cần ghi danh" : "Nhập mã học viên (Student ID)"}
            </label>
            {pickerUsers ? (
              <select
                id="enroll-student"
                disabled={!canEnroll}
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950"
              >
                <option value="">-- Chọn học viên --</option>
                {candidateStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.email})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="enroll-student"
                disabled={!canEnroll}
                type="text"
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                placeholder="VD: stu-02"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={!canEnroll || addMutation.isPending || !selectedStudentId.trim()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" aria-hidden={true} />
            {addMutation.isPending ? "Đang ghi danh..." : "Thêm vào lớp"}
          </button>
        </form>
      </section>

      <QueryState
        isLoading={courseQuery.isLoading || rosterQuery.isLoading}
        isError={courseQuery.isError || rosterQuery.isError}
        error={courseQuery.error ?? rosterQuery.error}
        onRetry={() => void Promise.all([courseQuery.refetch(), rosterQuery.refetch()])}
        loadingLabel="Đang tải danh sách học viên..."
      >
        <DataTable
          caption={`Danh sách học viên (${activeRosterCount} đang học / ${roster.length} tổng cộng)`}
          columns={columns}
          rows={filteredRoster}
          getRowKey={(row) => row.studentId || row.email}
          emptyTitle="Lớp học chưa có học viên nào"
          emptyDescription="Hãy thêm học viên đầu tiên bằng biểu mẫu phía trên."
        />
      </QueryState>

      <ConfirmDialog
        open={Boolean(removingStudent)}
        variant="danger"
        title="Rút học viên khỏi khóa học?"
        description={
          removingStudent
            ? `Học viên "${removingStudent.fullName}" sẽ được rút khỏi lớp hiện tại. Dữ liệu bài đã nộp vẫn được bảo lưu.`
            : ""
        }
        confirmLabel="Rút học viên"
        cancelLabel="Giữ lại"
        isSubmitting={removeMutation.isPending}
        onClose={() => setRemovingStudent(null)}
        onConfirm={() => {
          if (removingStudent) {
            removeMutation.mutate(removingStudent.studentId);
          }
        }}
      />
    </div>
  );
}
