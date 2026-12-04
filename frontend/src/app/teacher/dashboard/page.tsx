"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarPlus,
  FilePlus2,
  Send,
} from "lucide-react";
import { LessonCard } from "@/components/student/lesson-card";
import {
  AnimatedCount,
  MetaTag,
  QueryState,
  StatusBadge,
} from "@/components/ui";
import { dashboardApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import { useNowMs } from "@/lib/time/use-now";
import {
  DEFAULT_TIMEZONE,
  formatDateKeyVi,
  formatVnDateTime,
} from "@/lib/time/vn-time";

export default function TeacherDashboardPage() {
  const nowMs = useNowMs(60_000);

  const query = useQuery({
    queryKey: teacherKeys.dashboard,
    queryFn: () => dashboardApi.getTeacherDashboard(),
  });

  const data = query.data;

  return (
    <div className="space-y-5">
      {/* RISE IELTS Soft-Black (#141414) Faculty Command Hero */}
      <section
        data-enter
        aria-label="Điều hành giảng dạy"
        className="rounded-lg border border-white/12 bg-[#141414] p-5 text-white sm:p-7"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-semibold tracking-[0.15em] text-[#CCFF00] uppercase">
              RISE IELTS · FACULTY COMMAND
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Tổng quan Giảng viên
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-[#A3A3A3]">
              Điều phối lớp học, lịch dạy trực tuyến, ngân hàng đề CBT và kỷ luật nộp bài hằng ngày.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/teacher/question-bank/new"
              className="inline-flex min-h-10 items-center gap-2 rounded-md border border-white/15 bg-[#0A0A0A] px-4 py-2 text-xs font-semibold tracking-[0.12em] text-white uppercase hover:border-white/40"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden={true} />
              Soạn đề mới
            </Link>
            <Link
              href="/teacher/assignments/new"
              className="rise-btn-diagonal inline-flex min-h-10 items-center gap-2 border border-white bg-white px-5 py-2 text-xs font-bold tracking-[0.12em] text-[#0A0A0A] uppercase hover:bg-[#E5E5E5]"
            >
              <Send className="h-4 w-4" aria-hidden={true} />
              Giao bài tập
            </Link>
          </div>
        </div>
      </section>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Đang tải dữ liệu giảng dạy..."
      >
        {data ? (
          <div className="space-y-5">
            <section
              aria-label="Chỉ số giảng dạy trọng tâm"
              className="grid gap-3.5 sm:grid-cols-3"
            >
              <Link
                href="/teacher/courses"
                className="lms-card lms-card-interactive group justify-between gap-2 p-4 no-underline"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-[0.15em] uppercase">
                    Khóa học hoạt động
                  </span>
                  <BookOpen className="h-4 w-4" aria-hidden={true} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-3xl font-bold tracking-tight tabular-nums">
                    <AnimatedCount value={data.activeCoursesCount} />
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs font-semibold">
                    <span>Quản lý lớp</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1"
                      aria-hidden={true}
                    />
                  </p>
                </div>
              </Link>

              <Link
                href="/teacher/notifications"
                className="lms-card lms-card-interactive group justify-between gap-2 p-4 no-underline"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-[0.15em] uppercase">
                    Thông báo chưa đọc
                  </span>
                  <Bell className="h-4 w-4" aria-hidden={true} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-3xl font-bold tracking-tight tabular-nums">
                    <AnimatedCount value={data.unreadNotificationsCount ?? 0} />
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs font-semibold">
                    <span>Xem thông báo</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1"
                      aria-hidden={true}
                    />
                  </p>
                </div>
              </Link>

              <Link
                href="/teacher/assignments"
                className={`lms-card lms-card-interactive group justify-between gap-2 p-4 no-underline ${
                  data.overdueStudentsCount > 0 ? "shadow-[inset_3px_0_0_0_#DC2626]" : ""
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-[0.15em] uppercase">
                    Lượt nộp quá hạn
                  </span>
                  <AlertTriangle
                    className={`h-4 w-4 ${data.overdueStudentsCount > 0 ? "text-[#DC2626]" : ""}`}
                    aria-hidden={true}
                  />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-3xl font-bold tracking-tight tabular-nums">
                    <AnimatedCount value={data.overdueStudentsCount} />
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs font-semibold">
                    <span>Xem bài giao</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1"
                      aria-hidden={true}
                    />
                  </p>
                </div>
              </Link>
            </section>

            <div className="grid items-start gap-5 lg:grid-cols-2">
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4D4D4] pb-2 dark:border-[#262626]">
                  <h2 className="text-lg font-semibold tracking-tight">
                    Buổi học sắp diễn ra ({data.upcomingLessons.length})
                  </h2>
                  <Link
                    href="/teacher/calendar"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.12em] uppercase underline-offset-4 hover:underline"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden={true} />
                    Quản lý lịch dạy &amp; Google Meet
                  </Link>
                </div>

                {data.upcomingLessons.length === 0 ? (
                  <div className="lms-card py-4 text-sm">
                    Chưa có buổi học nào được lên lịch sắp tới.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {data.upcomingLessons.slice(0, 4).map((lesson) => (
                      <LessonCard
                        key={lesson.id}
                        lesson={lesson}
                        timeZone={DEFAULT_TIMEZONE}
                      />
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4D4D4] pb-2 dark:border-[#262626]">
                  <h2 className="text-lg font-semibold tracking-tight">
                    Bài tập đã giao gần đây ({data.recentAssignments.length})
                  </h2>
                  <Link
                    href="/teacher/assignments"
                    className="text-xs font-semibold tracking-[0.12em] uppercase underline-offset-4 hover:underline"
                  >
                    Xem toàn bộ bài giao →
                  </Link>
                </div>

                {data.recentAssignments.length === 0 ? (
                  <div className="lms-card py-4 text-sm">
                    Chưa có bài giao nào trong các khóa học của bạn.
                  </div>
                ) : (
                  <div className="divide-y divide-[#D4D4D4] overflow-hidden rounded-sm border border-[#D4D4D4] bg-white dark:divide-[#262626] dark:border-[#262626] dark:bg-[#0A0A0A]">
                    {data.recentAssignments.slice(0, 4).map((assignment) => {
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
                          className="group flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <MetaTag
                                variant={
                                  assignment.exerciseType === "listening" ? "info" : "accent"
                                }
                              >
                                {assignment.exerciseType === "listening"
                                  ? "Listening"
                                  : "Reading"}
                              </MetaTag>
                              <StatusBadge status={badgeStatus} labelOverride={label} />
                              <h3 className="truncate text-sm font-bold">
                                {assignment.title}
                              </h3>
                            </div>
                            <p className="text-xs">
                              {assignment.courseTitle} · Ngày giao{" "}
                              {formatDateKeyVi(assignment.assignedDate)} · Hạn{" "}
                              {formatVnDateTime(assignment.dueAt, DEFAULT_TIMEZONE)}
                            </p>
                          </div>
                          <Link
                            href={`/teacher/assignments/${encodeURIComponent(assignment.id)}/results`}
                            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold underline-offset-4 hover:underline"
                          >
                            <span>Xem kết quả học viên</span>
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
            </div>
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}
