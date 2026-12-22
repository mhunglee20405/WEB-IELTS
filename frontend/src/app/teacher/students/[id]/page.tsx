"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Clock, ShieldAlert } from "lucide-react";
import {
  Button,
  ModalDialog,
  DataTable,
  PageHeader,
  QueryState,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { formatStudyDuration } from "@/hooks/use-study-time-heartbeat";
import { assignmentsApi, penaltiesApi, studySessionsApi, usersApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import type { PenaltyRecord, StudentAssignmentSummary } from "@/lib/api/types";
import { fetchTeacherStudentDirectory } from "@/lib/teacher/data-helpers";
import { formatDateKeyVi, formatVnDateTime } from "@/lib/time/vn-time";

export default function TeacherStudentDetailPage() {
  const params = useParams<{ id: string }>();
  const studentId = decodeURIComponent(params.id);

  const profileQuery = useQuery({
    queryKey: teacherKeys.studentDetail(studentId),
    queryFn: async () => {
      const [directory, progressRes] = await Promise.all([
        fetchTeacherStudentDirectory(),
        assignmentsApi.listByStudentForTeacher(studentId, { limit: 100 }),
      ]);
      const matched = directory.find((s) => s.studentId === studentId) ?? null;

      return {
        student: matched,
        assignments: progressRes.items,
      };
    },
  });

  const penaltiesQuery = useQuery({
    queryKey: ["teacher", "student", studentId, "penalties"],
    queryFn: () => penaltiesApi.getByStudent(studentId),
  });

  const studyQuery = useQuery({
    queryKey: teacherKeys.studentStudyDetail(studentId, 14),
    queryFn: () => studySessionsApi.getStudentDetail(studentId, 14),
  });

  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<PenaltyRecord | null>(null);
  const [reason, setReason] = useState("");
  const roster = useQuery({
    queryKey: ["teacher", "students", "roster", "profile", studentId, profileQuery.data?.student?.email],
    enabled: Boolean(profileQuery.data?.student?.email),
    queryFn: () => usersApi.listTeacherStudentRoster({ search: profileQuery.data?.student?.email, limit: 20 }),
  });
  const stats = roster.data?.items.find(item => item.studentId === studentId);
  const reverse = useMutation({
    mutationFn: (id: string) => penaltiesApi.reverse(id, { reason: reason.trim() }),
    onSuccess: async () => {
      setSelected(null);
      await Promise.all([
        penaltiesQuery.refetch(),
        queryClient.invalidateQueries({ queryKey: ["teacher", "students", "roster"] }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
      ]);
    },
  });

  const penaltyColumns: DataTableColumn<PenaltyRecord>[] = [
    {
      key: "assignment",
      header: "Bài tập liên quan",
      renderCell: (row) => (
        <div>
          <p className="font-semibold text-slate-950 dark:text-slate-100">{row.assignmentTitle}</p>
          {row.courseTitle ? (
            <p className="text-xs text-slate-600 dark:text-slate-400">{row.courseTitle}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "points",
      header: "Điểm phạt",
      renderCell: (row) => (
        <span className="font-bold text-red-800 tabular-nums dark:text-red-400">+{row.points}</span>
      ),
    },
    {
      key: "reason",
      header: "Lý do",
      renderCell: (row) => row.reason,
    },
    {
      key: "occurredAt",
      header: "Thời điểm",
      renderCell: (row) => formatVnDateTime(row.occurredAt),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) =>
        row.reversed ? (
          <div className="space-y-1">
            <StatusBadge status="reversed" />
            <p className="text-xs">{row.reversedByName ?? row.reversedBy}{row.reversedAt && " · " + formatVnDateTime(row.reversedAt)}</p>
            {row.reversalReason ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">Lý do: {row.reversalReason}</p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status="overdue" labelOverride="Đang hiệu lực" />
            <Button size="sm" onClick={() => { reverse.reset(); setReason(""); setSelected(row); }}>Hoàn tác</Button>
          </div>
        ),
    },
  ];

  const assignmentColumns: DataTableColumn<StudentAssignmentSummary>[] = [
    {
      key: "title",
      header: "Bài tập",
      renderCell: (row) => (
        <div>
          <p className="font-semibold text-slate-950 dark:text-slate-100">{row.title}</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">{row.courseTitle}</p>
        </div>
      ),
    },
    {
      key: "attempts",
      header: "Số lần nộp",
      renderCell: (row) => <span className="tabular-nums">{row.attemptsCount}</span>,
    },
    {
      key: "score",
      header: "Điểm cao nhất",
      renderCell: (row) => (
        <span className="font-semibold tabular-nums">
          {row.bestScore !== null ? `${row.bestScore}%` : "—"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: "due",
      header: "Hạn hiệu lực",
      renderCell: (row) => formatVnDateTime(row.effectiveDueAt),
    },
  ];

  const student = profileQuery.data?.student;
  const studentAssignments = profileQuery.data?.assignments ?? [];
  const penaltySummary = penaltiesQuery.data;
  const studySummary = studyQuery.data;

  return (
    <div className="space-y-4">
      <PageHeader
        title={student ? `Học viên: ${student.fullName}` : `Chi tiết học viên (${studentId})`}
        subtitle={student ? student.email : "Tiến độ bài tập, thời gian học và sổ điểm phạt."}
        actions={
          <Link
            href="/teacher/students"
            className="inline-flex h-9 items-center gap-1.5 rounded-none border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden={true} />
            Danh sách học viên
          </Link>
        }
      />

      <QueryState
        isLoading={profileQuery.isLoading || penaltiesQuery.isLoading}
        isError={profileQuery.isError || penaltiesQuery.isError}
        error={profileQuery.error ?? penaltiesQuery.error}
        onRetry={() => {
          void profileQuery.refetch();
          void penaltiesQuery.refetch();
        }}
        loadingLabel="Đang tải hồ sơ học viên..."
      >
        <div className="space-y-4">
          {stats && (
            <dl className="grid grid-cols-2 gap-4 border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-sm lg:grid-cols-4">
              <div><dt>Band hiện tại / mục tiêu</dt><dd className="font-semibold">{stats.currentBand ?? "—"} / {stats.targetBand ?? "—"}</dd></div>
              <div><dt>Bài đạt tháng này</dt><dd className="font-semibold">{stats.monthPassedAssignments}/{stats.monthTotalAssignments}</dd></div>
              <div><dt>Gia hạn tháng này</dt><dd className="font-semibold">{stats.monthExtensionsUsed}/{stats.monthExtensionsLimit}</dd></div>
              <div><dt>Điểm danh</dt><dd className="font-semibold">Vắng {stats.courseAbsencesCount} buổi</dd></div>
            </dl>
          )}
          <ModalDialog open={Boolean(selected)} title="Hoàn tác điểm phạt" onClose={() => { if (!reverse.isPending) setSelected(null); }}>
            <form className="space-y-4" onSubmit={e => {
              e.preventDefault();
              if (selected && !reverse.isPending && reason.trim().length >= 10) reverse.mutate(selected.id);
            }}>
              <p>{selected?.assignmentTitle}</p>
              <label className="block text-sm font-semibold">Lý do hoàn tác (tối thiểu 10 ký tự)
                <textarea required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="lms-input mt-2 min-h-24" />
              </label>
              {reverse.error && <p role="alert">{getFriendlyErrorMessage(reverse.error)}</p>}
              <Button type="submit" variant="primary" disabled={reason.trim().length < 10 || reverse.isPending}>Xác nhận hoàn tác</Button>
            </form>
          </ModalDialog>
          {penaltySummary ? (
            <section className="flex flex-wrap items-center justify-between gap-2.5 rounded-none border border-amber-200/80 bg-amber-50/50 px-3.5 py-2.5 dark:border-amber-900/60 dark:bg-amber-950/30">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-800 dark:text-amber-400" aria-hidden={true} />
                <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  Tổng điểm phạt đang hiệu lực
                </span>
                <span className="text-base font-bold text-slate-950 tabular-nums dark:text-slate-50">
                  {penaltySummary.totalActivePoints} điểm
                </span>
              </div>
              {student ? (
                <div className="flex flex-wrap gap-1.5">
                  {student.courses.map((course) => (
                    <Link
                      key={course.id}
                      href={`/teacher/courses/${encodeURIComponent(course.id)}/students`}
                      className="inline-flex h-7 items-center rounded-none border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {course.code} — {course.title}
                    </Link>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="lms-card space-y-2.5 px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden={true} />
                <h2 className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                  Thống kê thời gian học trực tuyến
                </h2>
              </div>
              {studySummary?.lastActiveAt ? (
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  Hoạt động gần nhất: {formatVnDateTime(studySummary.lastActiveAt)}
                </span>
              ) : null}
            </div>

            {studySummary ? (
              <div className="space-y-2.5">
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="flex items-baseline justify-between gap-2 rounded-none border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Tổng tích lũy
                    </span>
                    <span className="text-sm font-bold text-slate-950 tabular-nums dark:text-slate-50">
                      {formatStudyDuration(studySummary.totalStudySeconds)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 rounded-none border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Hôm nay (giờ VN)
                    </span>
                    <span className="text-sm font-bold text-slate-950 tabular-nums dark:text-slate-50">
                      {formatStudyDuration(studySummary.todayStudySeconds)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 rounded-none border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      7 ngày gần nhất
                    </span>
                    <span className="text-sm font-bold text-slate-950 tabular-nums dark:text-slate-50">
                      {formatStudyDuration(studySummary.last7DaysStudySeconds)}
                    </span>
                  </div>
                </div>

                {studySummary.dailyBreakdown.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Chi tiết 14 ngày gần đây
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
                      {studySummary.dailyBreakdown.map((point) => (
                        <div
                          key={point.dateVn}
                          className="flex items-center justify-between gap-1 rounded-none border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-900"
                        >
                          <span className="text-slate-600 dark:text-slate-400">
                            {formatDateKeyVi(point.dateVn)}
                          </span>
                          <span className="font-semibold text-slate-950 tabular-nums dark:text-slate-100">
                            {formatStudyDuration(point.studySeconds)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Chưa có phiên học nào được ghi nhận trong 14 ngày qua.
                  </p>
                )}
              </div>
            ) : studyQuery.isLoading ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Đang tải thống kê thời gian học...
              </p>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Chưa thể tải thống kê thời gian học cho học viên này.
              </p>
            )}
          </section>

          <DataTable
            caption={`Lịch sử điểm phạt (${penaltySummary?.records.length ?? 0})`}
            columns={penaltyColumns}
            rows={penaltySummary?.records ?? []}
            getRowKey={(row) => row.id}
            emptyTitle="Chưa có bản ghi điểm phạt"
            emptyDescription="Học viên hiện chưa phát sinh điểm phạt quá hạn."
          />

          <DataTable
            caption={`Tiến độ bài tập đã giao (${studentAssignments.length})`}
            columns={assignmentColumns}
            rows={studentAssignments}
            getRowKey={(row) => row.studentAssignmentId}
            emptyTitle="Chưa có bài tập nào được giao"
            emptyDescription="Bài tập giao trong khóa học của học viên sẽ xuất hiện tại đây."
          />
        </div>
      </QueryState>
    </div>
  );
}
