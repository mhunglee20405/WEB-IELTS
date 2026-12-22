"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  BarChart3,
  CheckCircle2,
  Headphones,
  Languages,
  Pause,
  Play,
  Plus,
  Send,
} from "lucide-react";
import { DailyGoalModal } from "@/components/teacher/daily-goal-modal";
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
import { assignmentsApi, coursesApi, dailyGoalsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { teacherKeys } from "@/lib/api/query-keys";
import {
  getExerciseTypeLabel,
  type Assignment,
  type Course,
  type DailyGoalItem,
} from "@/lib/api/types";
import { fetchAllTeacherAssignments } from "@/lib/teacher/data-helpers";
import { useNowMs } from "@/lib/time/use-now";
import { formatDateKeyVi, formatVnDateTime } from "@/lib/time/vn-time";

type LegacyCourse = Course & { _id?: string };
type LegacyAssignment = Omit<Assignment, "courseId"> & {
  _id?: string;
  availableAt?: string;
  deadlineAt?: string;
  courseId: string | { id?: string; _id?: string } | null;
};

type AssignmentGroupKey = "open" | "scheduled" | "closed";

function getCourseIdFromAssignment(row: Assignment): string {
  const rawCourseId = (row as LegacyAssignment).courseId;
  if (typeof rawCourseId === "object" && rawCourseId !== null) {
    return String(rawCourseId.id || rawCourseId._id || "");
  }
  return String(rawCourseId ?? "");
}

function classifyAssignmentGroup(row: Assignment, nowMs: number): AssignmentGroupKey {
  const legacyRow = row as LegacyAssignment;
  const openMs = new Date(row.openAt ?? legacyRow.availableAt ?? "").getTime();
  const dueMs = new Date(row.dueAt ?? legacyRow.deadlineAt ?? "").getTime();

  if (!Number.isNaN(openMs) && !Number.isNaN(dueMs)) {
    if (nowMs < openMs) return "scheduled";
    if (nowMs >= openMs && nowMs < dueMs) return "open";
    return "closed";
  }

  if (row.status === "scheduled" || row.status === "draft") return "scheduled";
  if (
    row.status === "closed" ||
    row.status === "expired" ||
    row.status === "completed" ||
    row.status === "archived"
  ) {
    return "closed";
  }
  return "open";
}

export default function TeacherAssignmentsPage() {
  const queryClient = useQueryClient();
  const nowMs = useNowMs(60_000);
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: "pass" | "error";
    text: string;
  } | null>(null);

  const coursesQuery = useQuery({
    queryKey: teacherKeys.courses("all", "", 1),
    queryFn: () => coursesApi.list({ limit: 100 }),
  });

  const assignmentsQuery = useQuery({
    queryKey: teacherKeys.assignmentsRoot,
    queryFn: () => fetchAllTeacherAssignments(coursesQuery.data?.items),
    enabled: coursesQuery.isSuccess,
  });

  const scheduleHealthQuery = useQuery({
    queryKey: ["teacher", "assignments", "schedule-health"],
    queryFn: () => assignmentsApi.getScheduleHealth(),
  });

  const dailyGoalsQuery = useQuery({
    queryKey: ["teacher", "daily-goals", courseFilter],
    queryFn: () =>
      dailyGoalsApi.listForTeacher(
        courseFilter === "all" ? {} : { courseId: courseFilter },
      ),
  });

  const updateGoalMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: DailyGoalItem["status"] }) =>
      dailyGoalsApi.update(id, { status }),
    onSuccess: async (updated) => {
      setFeedbackBanner({
        tone: "pass",
        text: `Đã cập nhật trạng thái mục tiêu "${updated.title}".`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["teacher", "daily-goals"] }),
        queryClient.invalidateQueries({ queryKey: ["student", "daily-goals"] }),
      ]);
    },
    onError: (err) => {
      setFeedbackBanner({ tone: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const courses = coursesQuery.data?.items ?? [];

  const unscheduledForBanner = useMemo(() => {
    const list = scheduleHealthQuery.data?.unscheduledCourses ?? [];
    if (courseFilter === "all") return list;
    return list.filter((c) => c.courseId === courseFilter);
  }, [scheduleHealthQuery.data, courseFilter]);

  const filtered = useMemo(() => {
    const items = assignmentsQuery.data ?? [];
    if (courseFilter === "all") return items;
    return items.filter((a) => getCourseIdFromAssignment(a) === String(courseFilter));
  }, [assignmentsQuery.data, courseFilter]);

  const groups = useMemo(() => {
    const open: Assignment[] = [];
    const scheduled: Assignment[] = [];
    const closed: Assignment[] = [];
    for (const item of filtered) {
      const key = classifyAssignmentGroup(item, nowMs);
      if (key === "open") open.push(item);
      else if (key === "scheduled") scheduled.push(item);
      else closed.push(item);
    }
    return { open, scheduled, closed };
  }, [filtered, nowMs]);

  const dailyGoals = dailyGoalsQuery.data?.items ?? [];

  const columns: DataTableColumn<Assignment>[] = [
    {
      key: "title",
      header: "Tên bài giao",
      renderCell: (row) => (
        <div>
          <p className="font-semibold text-[var(--text-primary)]">{row.title}</p>
          <p className="text-xs text-[var(--text-secondary)]">{row.courseTitle}</p>
        </div>
      ),
    },
    {
      key: "type",
      header: "Loại đề",
      renderCell: (row) => (
        <MetaTag variant={row.exerciseType === "listening" ? "info" : "accent"}>
          {getExerciseTypeLabel(row.exerciseType)}
        </MetaTag>
      ),
    },
    {
      key: "window",
      header: "Khung ngày VN (GMT+7)",
      renderCell: (row) => (
        <div className="text-xs tabular-nums">
          <p className="font-semibold text-[var(--text-primary)]">
            {formatDateKeyVi(row.assignedDate)}
          </p>
          <p className="text-[var(--text-secondary)]">
            Mở {formatVnDateTime(row.openAt)} · Hạn {formatVnDateTime(row.dueAt)}
          </p>
        </div>
      ),
    },
    {
      key: "threshold",
      header: "Ngưỡng đạt",
      renderCell: (row) => (
        <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
          &ge; {row.passThreshold ?? 70}%
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => {
        const key = classifyAssignmentGroup(row, nowMs);
        const badgeStatus =
          key === "closed" ? "completed" : key === "open" ? "passed" : "upcoming";
        const label =
          key === "closed" ? "Đã đóng" : key === "open" ? "Đang mở" : "Đã lên lịch";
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

  const groupConfigs: Array<{
    key: AssignmentGroupKey;
    title: string;
    rows: Assignment[];
    emptyText: string;
  }> = [
    {
      key: "open",
      title: "Đang mở",
      rows: groups.open,
      emptyText: "Hiện không có bài tập nào đang mở.",
    },
    {
      key: "scheduled",
      title: "Đã lên lịch",
      rows: groups.scheduled,
      emptyText: "Chưa có bài tập nào đang chờ giờ mở.",
    },
    {
      key: "closed",
      title: "Đã đóng",
      rows: groups.closed,
      emptyText: "Chưa có bài tập nào đã đóng.",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Quản lý"
        title="bài tập đã giao"
        subtitle="Theo dõi lịch mở/đóng bài giao (GMT+7), cảnh báo tuần tới và mục tiêu hằng ngày."
        actions={
          <>
            <button
              type="button"
              onClick={() => setGoalModalOpen(true)}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <Plus className="h-4 w-4" aria-hidden={true} />
              Giao mục tiêu
            </button>
            <Link
              href="/teacher/assignments/new"
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              Giao bài mới
            </Link>
          </>
        }
      />

      {feedbackBanner ? (
        <div
          role={feedbackBanner.tone === "error" ? "alert" : "status"}
          className={
            feedbackBanner.tone === "error"
              ? "rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-4 py-3 text-sm text-[var(--semantic-error)]"
              : "flex items-center gap-2 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm text-[var(--semantic-pass)]"
          }
        >
          {feedbackBanner.tone === "pass" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          ) : null}
          <span>{feedbackBanner.text}</span>
        </div>
      ) : null}

      {/* Smart Next-Week Warning Banner */}
      {unscheduledForBanner.length > 0 && scheduleHealthQuery.data ? (
        <section
          aria-label="Cảnh báo lớp chưa có bài tập tuần tới"
          className="rise-chamfer-16 flex flex-col gap-3 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] px-5 py-4 text-[var(--text-primary)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-warn)]"
              aria-hidden={true}
            />
            <div className="space-y-0.5 text-sm">
              <p className="font-semibold text-[var(--semantic-warn)]">
                Tuần {scheduleHealthQuery.data.weekLabel}: có {unscheduledForBanner.length} lớp
                chưa được giao bài
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {unscheduledForBanner.map((c) => c.courseTitle).join(", ")}
              </p>
            </div>
          </div>

          <Link
            href={`/teacher/assignments/new?courseId=${encodeURIComponent(unscheduledForBanner[0]!.courseId)}`}
            className={buttonVariants({ variant: "soft", size: "sm" })}
          >
            Giao bài cho tuần này
          </Link>
        </section>
      ) : null}

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2.5">
          <label
            htmlFor="asg-course-filter"
            className="text-xs font-semibold text-[var(--text-secondary)]"
          >
            Khóa học:
          </label>
          <select
            id="asg-course-filter"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="lms-input h-11 w-full rounded-none text-sm sm:w-64"
          >
            <option value="all">Tất cả khóa học</option>
            {courses.map((course) => {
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

      {/* Mục tiêu mỗi ngày section */}
      <section aria-labelledby="daily-goals-section-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="daily-goals-section-heading"
              className="text-[18px] font-semibold text-[var(--text-primary)]"
            >
              Mục tiêu mỗi ngày ({dailyGoals.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Giao chỉ tiêu nghe chép (câu/ngày) và dịch lại (đoạn/ngày) áp dụng theo ngày Việt Nam.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setGoalModalOpen(true)}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden={true} />
            Giao mục tiêu
          </button>
        </div>

        <QueryState
          isLoading={dailyGoalsQuery.isLoading}
          isError={dailyGoalsQuery.isError}
          error={dailyGoalsQuery.error}
          isEmpty={dailyGoals.length === 0}
          onRetry={() => void dailyGoalsQuery.refetch()}
          loadingLabel="Đang tải danh sách mục tiêu mỗi ngày..."
          emptyTitle="Chưa có mục tiêu mỗi ngày nào"
          emptyDescription="Nhấn 'Giao mục tiêu' để tạo chỉ tiêu Nghe chép hoặc Dịch lại hằng ngày cho lớp."
        >
          <div className="grid gap-3 md:grid-cols-2">
            {dailyGoals.map((goal) => {
              const isDictation = goal.type === "DICTATION";
              const unit = isDictation ? "câu/ngày" : "đoạn/ngày";
              const statusLabel =
                goal.status === "ACTIVE"
                  ? "Đang chạy"
                  : goal.status === "PAUSED"
                    ? "Tạm dừng"
                    : "Lưu trữ";
              const badgeStatus =
                goal.status === "ACTIVE"
                  ? "active"
                  : goal.status === "PAUSED"
                    ? "pending"
                    : "archived";
              return (
                <article
                  key={goal.id}
                  className="flex flex-col justify-between gap-3 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <MetaTag variant={isDictation ? "info" : "accent"}>
                        {isDictation ? (
                          <Headphones className="h-3.5 w-3.5" aria-hidden={true} />
                        ) : (
                          <Languages className="h-3.5 w-3.5" aria-hidden={true} />
                        )}
                        {isDictation ? "Nghe chép" : "Dịch lại"} · {goal.dailyTargetCount} {unit}
                      </MetaTag>
                      <StatusBadge status={badgeStatus} labelOverride={statusLabel} />
                    </div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {goal.title}
                    </h3>
                    <p className="text-xs tabular-nums text-[var(--text-secondary)]">
                      {goal.eligibleToday != null && (
                        <strong className="mb-1 block text-sm text-[var(--accent-primary)]">
                          Hôm nay đã xong {goal.completedToday ?? 0}/{goal.eligibleToday} học viên
                        </strong>
                      )}
                      {goal.courseTitle ?? goal.courseId} ·{" "}
                      {formatDateKeyVi(goal.startDateVn)} – {goal.untilFinished ? "Đến khi xong bài" : formatDateKeyVi(goal.endDateVn)} ·{" "}
                      {goal.penaltyOnMiss ? "Phạt nếu bỏ lỡ" : "Không phạt"}
                    </p>
                  </div>

                  {goal.status !== "ARCHIVED" ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                      <button
                        type="button"
                        disabled={updateGoalMutation.isPending}
                        onClick={() =>
                          updateGoalMutation.mutate({
                            id: goal.id,
                            status: goal.status === "ACTIVE" ? "PAUSED" : "ACTIVE",
                          })
                        }
                        className={buttonVariants({ variant: "secondary", size: "sm" })}
                      >
                        {goal.status === "ACTIVE" ? (
                          <>
                            <Pause className="h-3.5 w-3.5" aria-hidden={true} />
                            Tạm dừng
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" aria-hidden={true} />
                            Kích hoạt lại
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={updateGoalMutation.isPending}
                        onClick={() =>
                          updateGoalMutation.mutate({
                            id: goal.id,
                            status: "ARCHIVED",
                          })
                        }
                        className={buttonVariants({ variant: "ghost", size: "sm" })}
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden={true} />
                        Lưu trữ
                      </button>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </QueryState>
      </section>

      {/* 3 Assignment Status Groups: Đang mở | Đã lên lịch | Đã đóng */}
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
        <div className="space-y-6">
          {groupConfigs.map((group) => (
            <section
              key={group.key}
              aria-labelledby={`asg-group-${group.key}`}
              className="space-y-3"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                <h2
                  id={`asg-group-${group.key}`}
                  className="text-[18px] font-semibold text-[var(--text-primary)]"
                >
                  {group.title} ({group.rows.length})
                </h2>
              </div>

              {group.rows.length > 0 ? (
                <DataTable
                  caption={`${group.title} (${group.rows.length})`}
                  columns={columns}
                  rows={group.rows}
                  getRowKey={(row) => row.id || (row as LegacyAssignment)._id || ""}
                  emptyTitle={group.emptyText}
                />
              ) : (
                <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-4 text-sm text-[var(--text-secondary)]">
                  {group.emptyText}
                </div>
              )}
            </section>
          ))}
        </div>
      </QueryState>

      <DailyGoalModal
        open={goalModalOpen}
        courses={courses}
        defaultCourseId={courseFilter !== "all" ? courseFilter : undefined}
        onClose={() => setGoalModalOpen(false)}
        onCreated={(created) => {
          setFeedbackBanner({
            tone: "pass",
            text: `Đã giao mục tiêu "${created.title}" cho lớp học.`,
          });
        }}
      />
    </div>
  );
}
