"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth/auth-provider";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  ExternalLink,
  FilePlus2,
  Languages,
  Send,
  ShieldAlert,
} from "lucide-react";
import {
  buttonVariants,
  MetaTag,
  QueryState,
  RiseLogo,
  StatusBadge,
} from "@/components/ui";
import { dashboardApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import { getExerciseTypeLabel, type TeacherAtRiskFlag } from "@/lib/api/types";
import { isHttpsUrl } from "@/lib/sanitize/html";
import { useNowMs } from "@/lib/time/use-now";
import {
  DEFAULT_TIMEZONE,
  formatDateKeyVi,
  formatVnDate,
  formatVnDateTime,
  formatVnTime,
} from "@/lib/time/vn-time";

function getRiskMeta(flag: TeacherAtRiskFlag): {
  label: string;
  badgeClass: string;
} {
  switch (flag) {
    case "OUT_OF_EXTENSIONS":
      return {
        label: "Hết lượt gia hạn",
        badgeClass: "bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
      };
    case "REPEATED_FAIL":
      return {
        label: "Chưa đạt nhiều lần",
        badgeClass: "bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
      };
    case "HIGH_ABSENCE":
      return {
        label: "Vắng nhiều buổi",
        badgeClass: "bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
      };
    case "DUE_SOON":
    default:
      return {
        label: "Sắp hết hạn",
        badgeClass: "bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]",
      };
  }
}

function formatBandAvg(val: number | null | undefined): string {
  return typeof val === "number" && Number.isFinite(val) ? val.toFixed(1) : "—";
}

export default function TeacherDashboardPage() {
  const nowMs = useNowMs(60_000);

  const query = useQuery({
    queryKey: teacherKeys.dashboard,
    queryFn: () => dashboardApi.getTeacherDashboard(),
  });

  const data = query.data;
  const nextLesson = data?.upcomingLessons?.[0] ?? null;
  const nextLessonStartIso = nextLesson ? nextLesson.startTime || nextLesson.startAt : null;
  const nextLessonSafeMeetUrl =
    nextLesson?.meetUrl && isHttpsUrl(nextLesson.meetUrl) ? nextLesson.meetUrl : null;
  const canJoinNextMeet = Boolean(
    nextLessonSafeMeetUrl &&
      nextLesson?.status !== "cancelled" &&
      nextLesson?.status !== "completed",
  );
  const laterLessons = data?.upcomingLessons.slice(1, 4) ?? [];
  const { user } = useAuth();
  const name = user?.fullName?.trim().split(/\s+/).pop() || "bạn";
  const risks = data?.atRiskStudents ?? [];
  const grouped = new Map<string, typeof risks>();
  for (const item of risks) {
    const reasons = grouped.get(item.studentId) ?? [];
    reasons.push(item);
    grouped.set(item.studentId, reasons);
  }
  const atRiskStudents = [...grouped.values()].map(([first, ...others]) => ({
    ...first!, reasons: others.map(other => other.courseTitle + " · " + other.detailLabel),
  }));
  const unscheduledCourses = data?.unscheduledNextWeekCourses ?? [];
  const bandOverview = data?.classBandOverview ?? [];

  return (
    <div className="space-y-6">
      {/* Keep primary H1 accessible even while loading */}
      {!data ? (
        <header className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            <span className="font-light">Tổng quan</span> Giảng viên
          </h1>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/teacher/question-bank/new"
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <FilePlus2 className="h-4 w-4" aria-hidden={true} />
              Soạn đề mới
            </Link>
            <Link
              href="/teacher/assignments/new"
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              Giao bài tập
            </Link>
          </div>
        </header>
      ) : null}

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Đang tải dữ liệu giảng dạy..."
      >
        {data ? (
          <div className="space-y-6">
            {/* Row 1: Black Teacher Hero Card + Học viên cần chú ý */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <section
                aria-label="Bảng điều khiển giảng viên"
                className="rise-welcome rise-chamfer-32 relative flex flex-col justify-between gap-6 overflow-hidden rounded-none bg-[var(--night-card)] p-6 text-white sm:p-8"
              >
                <div className="relative flex flex-1 flex-col justify-between gap-7">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <RiseLogo variant="wordmark" tone="white" className="h-5 sm:h-5" />
                      <span className="border-l border-white/30 pl-3 text-sm font-semibold text-[#A998FF]">IELTS · Giảng viên</span>
                    </div>
                    <span className="text-xs font-medium text-[#C9C7D1]">
                      {formatVnDate(nowMs, DEFAULT_TIMEZONE)} · GMT+7
                    </span>
                  </div>

                  <div className="space-y-2">
                    <h1 className="text-[28px] leading-[36px] font-semibold tracking-[-0.02em] text-white sm:text-[36px] sm:leading-[42px]">
                      Chào {name}, <span className="block text-[#A998FF]">hôm nay có {data.pendingTranslationsCount + data.overdueStudentsCount + unscheduledCourses.length} việc.</span>
                    </h1>
                    <p className="text-sm text-[#C9C7D1]">
                      {data.activeCoursesCount} khóa đang dạy · {atRiskStudents.length} học viên cần chú ý
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                      href="/teacher/assignments/new"
                      className="rise-chamfer-btn rise-chamfer-btn--white rise-chamfer-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-none px-5 py-2.5 text-sm font-semibold no-underline"
                    >
                      <Send className="h-4 w-4" aria-hidden={true} />
                      <span>Giao bài tập</span>
                    </Link>

                    <Link
                      href="/teacher/question-bank/new"
                      className="inline-flex min-h-10 items-center gap-1.5 px-1 text-sm font-semibold text-white underline underline-offset-4 hover:text-[#A998FF]"
                    >
                      <FilePlus2 className="h-4 w-4" aria-hidden={true} />
                      <span>Soạn đề mới</span>
                    </Link>

                    <Link
                      href="/teacher/translations"
                      className="inline-flex min-h-10 items-center gap-1.5 px-1 text-sm font-semibold text-white underline underline-offset-4 hover:text-[#A998FF]"
                    >
                      <Languages className="h-3.5 w-3.5 text-[#A998FF]" aria-hidden={true} />
                      <span>{data.pendingTranslationsCount} bản dịch cần chấm</span>
                    </Link>
                  </div>
                </div>

                <dl className="relative grid grid-cols-3 gap-4 border-t border-white/15 pt-4">
                  <div>
                    <dt className="text-[11px] text-[#C9C7D1]">Khóa học hoạt động</dt>
                    <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-white">
                      <Link
                        href="/teacher/courses"
                        className="text-white no-underline hover:text-[#A998FF]"
                      >
                        {data.activeCoursesCount}
                      </Link>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#C9C7D1]">Lượt nộp quá hạn</dt>
                    <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-white">
                      <Link
                        href="/teacher/assignments"
                        className={
                          data.overdueStudentsCount > 0
                            ? "text-[#FF9389] no-underline hover:underline"
                            : "text-white no-underline hover:text-[#A998FF]"
                        }
                      >
                        {data.overdueStudentsCount}
                      </Link>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#C9C7D1]">Thông báo chưa đọc</dt>
                    <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-white">
                      <Link
                        href="/teacher/notifications"
                        className="text-white no-underline hover:text-[#A998FF]"
                      >
                        {data.unreadNotificationsCount ?? 0}
                      </Link>
                    </dd>
                  </div>
                </dl>
              </section>

              <section
                aria-labelledby="at-risk-heading"
                className="flex flex-col gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h2
                    id="at-risk-heading"
                    className="flex items-center gap-2 text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                  >
                    <ShieldAlert
                      className="h-5 w-5 text-[var(--semantic-error)]"
                      aria-hidden={true}
                    />
                    <span>Học viên cần chú ý</span>
                  </h2>
                  <Link
                    href="/teacher/students"
                    className="rise-link text-xs font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    Xem tất cả →
                  </Link>
                </div>

                {atRiskStudents.length === 0 ? (
                  <p className="text-sm text-[var(--text-secondary)]">
                    Hiện chưa có học viên nào nằm trong diện cảnh báo tiến độ.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {atRiskStudents.slice(0, 6).map((item, idx) => {
                      const meta = getRiskMeta(item.flag);
                      return (
                        <li
                          key={`${item.studentId}-${item.courseId}-${item.flag}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 flex-1 basis-40 items-center gap-2">
                            <span aria-hidden className="hidden size-9 shrink-0 place-items-center bg-[var(--semantic-info-bg)] text-xs font-semibold text-[var(--semantic-info)] sm:grid">
                              {item.fullName.split(/\s+/).slice(-2).map(word => word[0]).join("")}
                            </span>
                            <div className="min-w-0">
                            <Link
                              href={`/teacher/students/${encodeURIComponent(item.studentId)}`}
                              className="rise-link truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                            >
                              {item.fullName}
                            </Link>
                            <p className="truncate text-xs text-[var(--text-muted)]">
                              {item.courseTitle}
                            </p>
                            {item.reasons.map((reason, i) => <p key={i} className="text-xs text-[var(--text-secondary)]">{reason}</p>)}
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                            <span
                              className={`rise-chamfer-6 inline-flex min-w-24 justify-center px-2 py-1 text-center text-xs font-semibold ${meta.badgeClass}`}
                            >
                              {item.flag === "OUT_OF_EXTENSIONS"
                                ? meta.label
                                : item.detailLabel || meta.label}
                            </span>
                            {item.flag === "OUT_OF_EXTENSIONS" && item.detailLabel ? (
                              <span className="text-[11px] text-[var(--text-muted)]">
                                {item.detailLabel}
                              </span>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            {/* Row 2: Việc cần làm + Dark Buổi dạy tiếp theo */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <section
                aria-labelledby="teacher-todo-heading"
                className="flex flex-col gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h2
                    id="teacher-todo-heading"
                    className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                  >
                    Việc cần làm
                  </h2>
                  <Link
                    href="/teacher/assignments"
                    className="rise-link text-xs font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    Quản lý bài giao →
                  </Link>
                </div>

                {unscheduledCourses.length > 0 ? (
                  <div className="space-y-3 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-warn)] bg-[var(--semantic-warn-bg)] p-4">
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-warn)]"
                        aria-hidden={true}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm font-semibold text-[var(--semantic-warn)]">
                          Khóa học chưa có lịch giao bài tuần tới
                        </p>
                        <ul className="space-y-1.5 text-xs text-[var(--text-primary)]">
                          {unscheduledCourses.map((course) => (
                            <li
                              key={`${course.courseId}-${course.weekLabel}`}
                              className="flex flex-wrap items-center justify-between gap-2"
                            >
                              <span>
                                <strong>{course.courseTitle}</strong> · Tuần {course.weekLabel}
                              </span>
                              <Link
                                href={`/teacher/assignments/new?courseId=${encodeURIComponent(course.courseId)}`}
                                className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)] underline-offset-2 hover:underline"
                              >
                                Lên lịch giao bài
                                <ArrowRight className="h-3 w-3" aria-hidden={true} />
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.pendingTranslationsCount > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0">
                      <div>
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          Chấm bản dịch học thuật ({data.pendingTranslationsCount})
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Phản hồi để học viên hoàn tất bài đọc hiểu &amp; mở rộng từ vựng.
                        </p>
                      </div>
                      <Link
                        href="/teacher/translations"
                        className={buttonVariants({ variant: "soft", size: "sm" })}
                      >
                        Mở hàng chờ dịch
                      </Link>
                    </div>
                  ) : null}

                  {data.overdueStudentsCount > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div>
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          Rà soát lượt nộp quá hạn ({data.overdueStudentsCount})
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Kiểm tra nguyên nhân và nhắc nhở học viên hoàn thành bài.
                        </p>
                      </div>
                      <Link
                        href="/teacher/assignments"
                        className={buttonVariants({ variant: "secondary", size: "sm" })}
                      >
                        Xem bài giao
                      </Link>
                    </div>
                  ) : null}

                  {unscheduledCourses.length === 0 &&
                  data.pendingTranslationsCount === 0 &&
                  data.overdueStudentsCount === 0 ? (
                    <p className="py-2 text-sm text-[var(--text-secondary)]">
                      Mọi đầu việc giảng dạy tuần này đã được xử lý gọn gàng.
                    </p>
                  ) : null}
                </div>
              </section>

              <section
                aria-label="Buổi dạy tiếp theo"
                className="rise-lesson rise-chamfer-16 flex flex-col gap-5 rounded-none bg-[var(--night-card)] p-6 text-white"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#A998FF]">
                      Buổi dạy tiếp theo
                    </h2>
                    <Link
                      href="/teacher/calendar"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#A998FF] hover:underline"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden={true} />
                      <span>Quản lý lịch dạy</span>
                    </Link>
                  </div>

                  {nextLesson ? (
                    <div className="space-y-3 border-b border-white/15 pb-4">
                      <div>
                        <p className="text-5xl font-semibold tracking-[-0.05em] xl:text-[72px] xl:leading-none text-white tabular-nums">
                          {nextLessonStartIso && !Number.isNaN(Date.parse(nextLessonStartIso))
                            ? formatVnTime(nextLessonStartIso, DEFAULT_TIMEZONE)
                            : "Sắp mở"}
                        </p>
                        <h3 className="mt-1 text-sm font-semibold text-[#ECE9FD]">
                          {nextLesson.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#C9C7D1]">
                          {nextLessonStartIso && !Number.isNaN(Date.parse(nextLessonStartIso))
                            ? `${formatVnDate(nextLessonStartIso, DEFAULT_TIMEZONE)} · `
                            : ""}
                          {nextLesson.courseTitle ?? "Lớp trực tuyến"}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {canJoinNextMeet && nextLessonSafeMeetUrl ? (
                          <a
                            href={nextLessonSafeMeetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-none px-4 py-2 text-sm font-medium no-underline"
                          >
                            <span>Vào lớp</span>
                            <ExternalLink className="h-4 w-4" aria-hidden={true} />
                          </a>
                        ) : null}
                        <Link
                          href="/teacher/calendar"
                          className="inline-flex min-h-[42px] items-center justify-center rounded-none border border-white/25 bg-white/5 px-3.5 py-2 text-xs font-medium text-white no-underline transition-colors hover:bg-white/15"
                        >
                          Báo nghỉ buổi này
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 border-b border-white/15 pb-4">
                      <p className="text-xl font-light text-white">Chưa có buổi dạy mới</p>
                      <p className="text-xs text-[#C9C7D1]">
                        Chưa có buổi học nào được lên lịch sắp tới.
                      </p>
                      <Link
                        href="/teacher/calendar"
                        className="inline-flex min-h-[40px] items-center justify-center rounded-none border border-white/25 bg-white/5 px-3.5 py-2 text-xs font-medium text-white no-underline transition-colors hover:bg-white/15"
                      >
                        Mở lịch dạy
                      </Link>
                    </div>
                  )}

                  {laterLessons.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-[#C9C7D1]">
                        Lịch dạy tiếp theo ({laterLessons.length})
                      </p>
                      <ul className="divide-y divide-white/10">
                        {laterLessons.map((lesson) => {
                          const startIso = lesson.startTime || lesson.startAt;
                          return (
                            <li
                              key={lesson.id}
                              className="flex items-start justify-between gap-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-white">{lesson.title}</p>
                                {lesson.courseTitle ? (
                                  <p className="truncate text-[#C9C7D1]">{lesson.courseTitle}</p>
                                ) : null}
                              </div>
                              <span className="shrink-0 tabular-nums text-[#ECE9FD]">
                                {startIso && !Number.isNaN(Date.parse(startIso))
                                  ? `${formatVnDate(startIso, DEFAULT_TIMEZONE)} ${formatVnTime(startIso, DEFAULT_TIMEZONE)}`
                                  : "—"}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </section>
            </div>

            {/* Row 3: Bài giao gần đây + Phân bố Band lớp học */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <section
                aria-labelledby="recent-assignments-heading"
                className="flex flex-col gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h2
                    id="recent-assignments-heading"
                    className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                  >
                    Bài giao gần đây ({data.recentAssignments.length})
                  </h2>
                  <Link
                    href="/teacher/assignments"
                    className="rise-link text-xs font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    Xem toàn bộ →
                  </Link>
                </div>

                {data.recentAssignments.length === 0 ? (
                  <p className="text-sm text-[var(--text-secondary)]">
                    Chưa có bài giao nào trong các khóa học của bạn.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {data.recentAssignments.slice(0, 5).map((assignment) => {
                      const openMs = new Date(assignment.openAt ?? "").getTime();
                      const dueMs = new Date(assignment.dueAt ?? "").getTime();
                      let liveStatus: string = String(assignment.status ?? "scheduled");
                      if (!Number.isNaN(openMs) && !Number.isNaN(dueMs)) {
                        if (nowMs < openMs) liveStatus = "scheduled";
                        else if (nowMs >= openMs && nowMs < dueMs) liveStatus = "available";
                        else liveStatus = "expired";
                      }
                      const badgeStatus =
                        liveStatus === "closed" ||
                        liveStatus === "expired" ||
                        liveStatus === "completed"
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
                      return (
                        <article
                          key={assignment.id}
                          className="group flex flex-col gap-1.5 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <MetaTag
                                variant={
                                  assignment.exerciseType === "listening" ? "info" : "accent"
                                }
                              >
                                {getExerciseTypeLabel(assignment.exerciseType)}
                              </MetaTag>
                              <StatusBadge status={badgeStatus} labelOverride={label} />
                              <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                                {assignment.title}
                              </h3>
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {assignment.courseTitle} · Ngày giao{" "}
                              {formatDateKeyVi(assignment.assignedDate)} · Hạn{" "}
                              {formatVnDateTime(assignment.dueAt, DEFAULT_TIMEZONE)}
                            </p>
                          </div>
                          <Link
                            href={`/teacher/assignments/${encodeURIComponent(assignment.id)}/results`}
                            className="rise-link inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--accent-primary)]"
                          >
                            <span>Xem kết quả</span>
                            <ArrowRight
                              className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1"
                              aria-hidden={true}
                            />
                          </Link>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              <section
                aria-labelledby="class-band-heading"
                className="flex flex-col gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h2
                    id="class-band-heading"
                    className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                  >
                    Phân bố Band theo lớp
                  </h2>
                  <Link
                    href="/teacher/courses"
                    className="rise-link text-xs font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    Danh sách lớp →
                  </Link>
                </div>

                {bandOverview.length === 0 ? (
                  <p className="text-sm text-[var(--text-secondary)]">
                    Chưa có dữ liệu phân bố band điểm cho các lớp hiện tại.
                  </p>
                ) : (
                  <div className="space-y-5">
                    {bandOverview.map((course) => {
                      const maxCount = Math.max(
                        1,
                        ...course.buckets.map((b) => b.count),
                      );
                      return (
                        <div
                          key={course.courseId}
                          className="space-y-3 border-b border-[var(--border-subtle)] pb-4 last:border-b-0 last:pb-0"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                              {course.courseTitle}
                            </h3>
                            <span className="rounded-none bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                              {formatBandAvg(course.entryAvg)} → {formatBandAvg(course.currentAvg)} →{" "}
                              {formatBandAvg(course.targetAvg)}
                            </span>
                          </div>

                          <div className="space-y-2">
                            {course.buckets.map((bucket) => {
                              const pct = Math.round((bucket.count / maxCount) * 100);
                              return (
                                <div
                                  key={bucket.bandLabel}
                                  className="grid grid-cols-[72px_1fr_28px] items-center gap-2.5 text-xs"
                                >
                                  <span className="font-medium tabular-nums text-[var(--text-secondary)]">
                                    {bucket.bandLabel}
                                  </span>
                                  <div className="h-2.5 w-full bg-[var(--surface-subtle)]">
                                    {bucket.count > 0 ? (
                                      <div
                                        className="rise-progress-diagonal h-full bg-[var(--brand-primary)]"
                                        style={{ width: `${pct}%` }}
                                      />
                                    ) : null}
                                  </div>
                                  <span className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                                    {bucket.count}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}
