"use client";

import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Flame, RotateCcw, ShieldAlert } from "lucide-react";
import {
  buttonVariants,
  DataTable,
  MetaTag,
  ModalDialog,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  StatusBadge,
  Toolbar,
  type DataTableColumn,
} from "@/components/ui";
import { formatStudyDuration } from "@/hooks/use-study-time-heartbeat";
import {
  coursesApi,
  penaltiesApi,
  studySessionsApi,
  usersApi,
} from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import type { TeacherStudentRosterItem } from "@/lib/api/types";
import { formatVnDateTime } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

function formatBandVal(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(1) : "—";
}

export default function TeacherStudentsPage() {
  const queryClient = useQueryClient();
  const [courseIdFilter, setCourseIdFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [selectedStudent, setSelectedStudent] = useState<TeacherStudentRosterItem | null>(null);
  const [reversingPenaltyId, setReversingPenaltyId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [reversalError, setReversalError] = useState<string | null>(null);
  const [reversalSuccess, setReversalSuccess] = useState<string | null>(null);

  const trimmedSearch = search.trim();

  const coursesQuery = useQuery({
    queryKey: ["teacher", "courses", "filter-options", 50],
    queryFn: () => coursesApi.list({ page: 1, limit: 50 }),
    staleTime: 60_000,
  });

  const rosterQuery = useQuery({
    queryKey: ["teacher", "students", "roster", courseIdFilter, trimmedSearch, page],
    queryFn: () =>
      usersApi.listTeacherStudentRoster({
        courseId: courseIdFilter === "all" ? undefined : courseIdFilter,
        search: trimmedSearch || undefined,
        page,
        limit: 20,
      }),
    placeholderData: keepPreviousData,
  });

  const penaltiesQuery = useQuery({
    queryKey: ["teacher", "student", selectedStudent?.studentId ?? "", "penalties"],
    queryFn: () => penaltiesApi.getByStudent(selectedStudent!.studentId),
    enabled: Boolean(selectedStudent),
  });

  const studyQuery = useQuery({
    queryKey: teacherKeys.studentStudyDetail(selectedStudent?.studentId ?? "", 14),
    queryFn: () => studySessionsApi.getStudentDetail(selectedStudent!.studentId, 14),
    enabled: Boolean(selectedStudent),
  });

  const reversePenaltyMutation = useMutation({
    mutationFn: ({
      penaltyId,
      reason,
    }: {
      penaltyId: string;
      studentId: string;
      reason: string;
    }) => penaltiesApi.reverse(penaltyId, { reason }),
    onSuccess: async (_res, vars) => {
      setReversalSuccess("Đã hoàn tác điểm phạt thành công.");
      setReversingPenaltyId(null);
      setReversalReason("");
      setReversalError(null);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["teacher", "student", vars.studentId, "penalties"],
        }),
        queryClient.invalidateQueries({ queryKey: ["teacher", "students", "roster"] }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
      ]);
    },
    onError: (err) => {
      setReversalError(
        err instanceof Error ? err.message : "Không thể hoàn tác điểm phạt. Vui lòng thử lại.",
      );
    },
  });

  const openDrawer = (student: TeacherStudentRosterItem) => {
    setSelectedStudent(student);
    setReversingPenaltyId(null);
    setReversalReason("");
    setReversalError(null);
    setReversalSuccess(null);
  };

  const closeDrawer = () => {
    setSelectedStudent(null);
    setReversingPenaltyId(null);
    setReversalReason("");
    setReversalError(null);
    setReversalSuccess(null);
  };

  const handleConfirmReverse = (penaltyId: string, studentId: string) => {
    const trimmed = reversalReason.trim();
    if (trimmed.length < 10) {
      setReversalError("Vui lòng nhập lý do hoàn tác tối thiểu 10 ký tự.");
      return;
    }
    setReversalError(null);
    reversePenaltyMutation.mutate({ penaltyId, studentId, reason: trimmed });
  };

  const courses = coursesQuery.data?.items ?? [];
  const rows = rosterQuery.data?.items ?? [];

  const columns: DataTableColumn<TeacherStudentRosterItem>[] = [
    {
      key: "student",
      header: "Học viên",
      renderCell: (row) => (
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => openDrawer(row)}
            className="rise-link text-left font-semibold text-[var(--accent-primary)] hover:underline"
          >
            {row.fullName}
          </button>
          <p className="text-xs text-[var(--text-muted)]">{row.email}</p>
          <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]">
            <Flame className="h-3 w-3 text-[var(--brand-primary)]" aria-hidden={true} />
            <span>Chuỗi {row.currentStreakDays} ngày</span>
          </p>
        </div>
      ),
    },
    {
      key: "courses",
      header: "Lớp",
      renderCell: (row) => (
        <div className="flex flex-wrap gap-1.5">
          {row.courses.map((course) => (
            <Link
              key={course.id}
              href={`/teacher/courses/${encodeURIComponent(course.id)}/students`}
              className="hover:opacity-85"
            >
              <MetaTag variant="code">{course.code}</MetaTag>
            </Link>
          ))}
        </div>
      ),
    },
    {
      key: "band",
      header: "Đầu vào → Hiện tại",
      renderCell: (row) => (
        <div className="leading-tight tabular-nums">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.entryBand == null ? "Chưa có kết quả" : formatBandVal(row.entryBand)} → {formatBandVal(row.currentBand)}
          </p>
          {row.targetBand != null ? (
            <p className="text-[11px] text-[var(--text-muted)]">
              MT {formatBandVal(row.targetBand)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "monthProgress",
      header: "Bài tháng",
      renderCell: (row) => (
        <span className="font-medium tabular-nums text-[var(--text-primary)]">
          {row.monthPassedAssignments}/{row.monthTotalAssignments} đạt
        </span>
      ),
    },
    {
      key: "absences",
      header: "Vắng cả khóa",
      renderCell: (row) => (
        <span
          className={cn(
            "font-semibold tabular-nums",
            row.courseAbsencesCount >= 3
              ? "text-[var(--semantic-error)]"
              : "text-[var(--text-primary)]",
          )}
        >
          {row.courseAbsencesCount} buổi
        </span>
      ),
    },
    {
      key: "penalties",
      header: "Điểm phạt",
      renderCell: (row) => (
        <span
          className={cn(
            "font-semibold tabular-nums",
            row.monthActivePenalties > 0
              ? "text-[var(--semantic-error)]"
              : "text-[var(--text-secondary)]",
          )}
        >
          {row.monthActivePenalties} điểm
        </span>
      ),
    },
    {
      key: "extensions",
      header: "Gia hạn",
      align: "end",
      renderCell: (row) => (
        <div className="flex items-center justify-end gap-2">
          <span className="font-medium tabular-nums text-[var(--text-primary)]">
            {row.monthExtensionsUsed}/{row.monthExtensionsLimit}
          </span>
          <button
            type="button"
            onClick={() => openDrawer(row)}
            className={buttonVariants({ variant: "soft", size: "sm" })}
          >
            Hồ sơ
          </button>
        </div>
      ),
    },
  ];

  const penaltySummary = penaltiesQuery.data;
  const studySummary = studyQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Danh sách"
        title="học viên phụ trách"
        subtitle="Theo dõi chuỗi học tập, lộ trình band, chuyên cần, điểm phạt và hạn mức gia hạn."
      />

      <Toolbar
        tabs={
          <div
            role="group"
            aria-label="Lọc học viên theo lớp"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={courseIdFilter === "all"}
              onClick={() => {
                setCourseIdFilter("all");
                setPage(1);
              }}
              className={cn(
                "rounded-none border px-3 py-1.5 text-xs font-medium transition-colors",
                courseIdFilter === "all"
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                  : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]",
              )}
            >
              Tất cả lớp
            </button>
            {courses.map((course) => (
              <button
                key={course.id}
                type="button"
                aria-pressed={courseIdFilter === course.id}
                onClick={() => {
                  setCourseIdFilter(course.id);
                  setPage(1);
                }}
                className={cn(
                  "rounded-none border px-3 py-1.5 text-xs font-medium transition-colors",
                  courseIdFilter === course.id
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]",
                )}
              >
                {course.code}
              </button>
            ))}
          </div>
        }
      >
        <SearchInput
          id="teacher-student-search"
          label="Tìm học viên theo tên hoặc email"
          placeholder="Tìm học viên theo tên hoặc email..."
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          className="sm:w-72"
        />
      </Toolbar>

      <QueryState
        isLoading={rosterQuery.isLoading}
        isError={rosterQuery.isError}
        error={rosterQuery.error}
        onRetry={() => void rosterQuery.refetch()}
        loadingLabel="Đang tải danh sách học viên..."
      >
        <DataTable
          caption={`Tổng số ${rosterQuery.data?.total ?? rows.length} học viên`}
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.studentId}
          emptyTitle="Chưa có học viên nào"
          emptyDescription="Ghi danh học viên vào khóa học để theo dõi quá trình học tập tại đây."
        />

        {rosterQuery.data ? (
          <Pagination
            page={rosterQuery.data.page}
            totalPages={rosterQuery.data.totalPages}
            totalItems={rosterQuery.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </QueryState>

      {/* Slide-over Hồ sơ Drawer */}
      <ModalDialog
        open={Boolean(selectedStudent)}
        onClose={closeDrawer}
        size="drawer-right"
        title={selectedStudent ? `Hồ sơ: ${selectedStudent.fullName}` : "Hồ sơ học viên"}
        description={selectedStudent?.email}
      >
        {selectedStudent ? (
          <div className="space-y-5">
            {/* Key metrics strip */}
            <dl className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3">
                <dt className="text-[var(--text-muted)]">Chuỗi học</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {selectedStudent.currentStreakDays} ngày
                </dd>
              </div>
              <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3">
                <dt className="text-[var(--text-muted)]">Bài tháng</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {selectedStudent.monthPassedAssignments}/{selectedStudent.monthTotalAssignments} đạt
                </dd>
              </div>
              <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3">
                <dt className="text-[var(--text-muted)]">Vắng / Gia hạn</dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {selectedStudent.courseAbsencesCount} buổi · {selectedStudent.monthExtensionsUsed}/{selectedStudent.monthExtensionsLimit}
                </dd>
              </div>
            </dl>

            {/* Study-time summary */}
            <section className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <Clock className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden={true} />
                <span>Thời gian học trực tuyến</span>
              </h3>
              {studySummary ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-2">
                    <span className="text-[var(--text-muted)]">Tổng tích lũy: </span>
                    <strong className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatStudyDuration(studySummary.totalStudySeconds)}
                    </strong>
                  </div>
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-2">
                    <span className="text-[var(--text-muted)]">7 ngày: </span>
                    <strong className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatStudyDuration(studySummary.last7DaysStudySeconds)}
                    </strong>
                  </div>
                </div>
              ) : studyQuery.isLoading ? (
                <p className="text-xs text-[var(--text-muted)]">Đang tải thời gian học...</p>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">Chưa có dữ liệu phiên học.</p>
              )}
            </section>

            {/* Read-only Band Roadmap */}
            <section className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Lộ trình Band điểm
              </h3>
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-2">
                  <dt className="text-[var(--text-muted)]">Đầu vào</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {selectedStudent.entryBand == null ? "Chưa có kết quả" : formatBandVal(selectedStudent.entryBand)}
                  </dd>
                </div>
                <div className="rounded-none border border-[var(--brand-primary)] bg-[var(--brand-primary)] px-3 py-2 text-white">
                  <dt className="text-[#ECE9FD]">Hiện tại</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-white">
                    {formatBandVal(selectedStudent.currentBand)}
                  </dd>
                </div>
                <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-muted)] px-3 py-2">
                  <dt className="text-[var(--accent-primary)]">Mục tiêu</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatBandVal(selectedStudent.targetBand)}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Penalties + inline reversal */}
            <section className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                  <ShieldAlert
                    className="h-4 w-4 text-[var(--semantic-error)]"
                    aria-hidden={true}
                  />
                  <span>Sổ điểm phạt</span>
                </h3>
                {penaltySummary ? (
                  <span className="text-xs font-semibold tabular-nums text-[var(--semantic-error)]">
                    Đang hiệu lực: {penaltySummary.totalActivePoints} điểm
                  </span>
                ) : null}
              </div>

              {reversalSuccess ? (
                <p
                  role="status"
                  className="rounded-none border border-[var(--border-subtle)] bg-[var(--semantic-pass-bg)] px-3 py-2 text-xs font-medium text-[var(--semantic-pass)]"
                >
                  {reversalSuccess}
                </p>
              ) : null}

              {penaltiesQuery.isLoading ? (
                <p className="text-xs text-[var(--text-muted)]">Đang tải điểm phạt...</p>
              ) : penaltiesQuery.isError ? (
                <p className="text-xs text-[var(--semantic-error)]">
                  Không tải được lịch sử điểm phạt.
                </p>
              ) : (penaltySummary?.records.length ?? 0) === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Học viên chưa có bản ghi điểm phạt nào.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {penaltySummary!.records.map((rec) => {
                    const isOpenForm = reversingPenaltyId === rec.id;
                    return (
                      <li
                        key={rec.id}
                        className="space-y-2 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--text-primary)]">
                              {rec.assignmentTitle}
                            </p>
                            <p className="text-[var(--text-secondary)]">{rec.reason}</p>
                            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                              {formatVnDateTime(rec.occurredAt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="font-bold tabular-nums text-[var(--semantic-error)]">
                              +{rec.points} điểm
                            </span>
                            {rec.reversed ? (
                              <StatusBadge status="reversed" />
                            ) : (
                              <StatusBadge status="overdue" labelOverride="Hiệu lực" />
                            )}
                          </div>
                        </div>

                        {rec.reversed ? (
                          rec.reversalReason ? (
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              Lý do hoàn tác: {rec.reversalReason}
                            </p>
                          ) : null
                        ) : isOpenForm ? (
                          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
                            <label
                              htmlFor={`reverse-reason-${rec.id}`}
                              className="block text-[11px] font-semibold text-[var(--text-primary)]"
                            >
                              Lý do hoàn tác (tối thiểu 10 ký tự)
                            </label>
                            <textarea
                              id={`reverse-reason-${rec.id}`}
                              rows={2}
                              maxLength={500}
                              value={reversalReason}
                              onChange={(e) => {
                                setReversalReason(e.target.value);
                                setReversalError(null);
                              }}
                              placeholder="Nhập lý do hoàn tác điểm phạt..."
                              className="w-full rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                            />
                            {reversalError ? (
                              <p role="alert" className="text-[11px] text-[var(--semantic-error)]">
                                {reversalError}
                              </p>
                            ) : null}
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={reversePenaltyMutation.isPending || reversalReason.trim().length < 10}
                                onClick={() =>
                                  handleConfirmReverse(rec.id, selectedStudent.studentId)
                                }
                                className={buttonVariants({ variant: "primary", size: "sm" })}
                              >
                                {reversePenaltyMutation.isPending
                                  ? "Đang xử lý..."
                                  : "Xác nhận hoàn tác"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReversingPenaltyId(null);
                                  setReversalReason("");
                                  setReversalError(null);
                                }}
                                className={buttonVariants({ variant: "ghost", size: "sm" })}
                              >
                                Hủy
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReversingPenaltyId(rec.id);
                              setReversalReason("");
                              setReversalError(null);
                              setReversalSuccess(null);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:underline"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden={true} />
                            <span>Hoàn tác điểm phạt</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <div className="border-t border-[var(--border-subtle)] pt-4">
              <Link
                href={`/teacher/students/${encodeURIComponent(selectedStudent.studentId)}`}
                className={buttonVariants({ variant: "secondary", size: "sm", className: "w-full justify-center" })}
              >
                Mở trang chi tiết học viên →
              </Link>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </div>
  );
}
