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
  buttonVariants,
  MetaTag,
  PageHeader,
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
    <div className="space-y-6">
      <PageHeader
        lead="Tổng quan"
        title="Giảng viên"
        subtitle="Điều phối lớp học, lịch dạy trực tuyến, ngân hàng đề CBT và kỷ luật nộp bài hằng ngày."
        actions={
          <>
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
          </>
        }
      />

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Đang tải dữ liệu giảng dạy..."
      >
        {data ? (
          <div className="space-y-6">
            <section
              aria-label="Chỉ số giảng dạy trọng tâm"
              className="grid gap-5 sm:grid-cols-3"
            >
              <Link
                href="/teacher/courses"
                className="lms-card lms-card-interactive group justify-between gap-2 p-5 no-underline"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                  <span>Khóa học hoạt động</span>
                  <BookOpen className="h-4 w-4 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums">
                    <AnimatedCount value={data.activeCoursesCount} />
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs font-medium text-[#5538EE] dark:text-[#A998FF]">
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
                className="lms-card lms-card-interactive group justify-between gap-2 p-5 no-underline"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                  <span>Thông báo chưa đọc</span>
                  <Bell className="h-4 w-4 text-[#47454F] dark:text-[#C9C7D1]" aria-hidden={true} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums">
                    <AnimatedCount value={data.unreadNotificationsCount ?? 0} />
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs font-medium text-[#47454F] group-hover:text-[#5538EE] dark:text-[#C9C7D1] dark:group-hover:text-[#A998FF]">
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
                className={`lms-card lms-card-interactive group justify-between gap-2 p-5 no-underline ${
                  data.overdueStudentsCount > 0 ? "border-l-4 border-[#B3261E] dark:border-[#FF9389]" : ""
                }`}
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                  <span>Lượt nộp quá hạn</span>
                  <AlertTriangle
                    className={`h-4 w-4 ${
                      data.overdueStudentsCount > 0
                        ? "text-[#B3261E] dark:text-[#FF9389]"
                        : "text-[#47454F] dark:text-[#C9C7D1]"
                    }`}
                    aria-hidden={true}
                  />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums">
                    <AnimatedCount value={data.overdueStudentsCount} />
                  </p>
                  <p className="inline-flex items-center gap-1 text-xs font-medium text-[#47454F] group-hover:text-[#5538EE] dark:text-[#C9C7D1] dark:group-hover:text-[#A998FF]">
                    <span>Xem bài giao</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1"
                      aria-hidden={true}
                    />
                  </p>
                </div>
              </Link>
            </section>

            <div className="grid items-start gap-6 lg:grid-cols-2">
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E0E8] pb-2.5 dark:border-[#2B2936]">
                  <h2 className="text-xl leading-[30px] font-semibold tracking-[-0.01em]">
                    Buổi học sắp diễn ra ({data.upcomingLessons.length})
                  </h2>
                  <Link
                    href="/teacher/calendar"
                    className="rise-link inline-flex items-center gap-1.5 text-xs font-medium text-[#5538EE] dark:text-[#A998FF]"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden={true} />
                    Quản lý lịch dạy &amp; Google Meet
                  </Link>
                </div>

                {data.upcomingLessons.length === 0 ? (
                  <div className="lms-card text-sm text-[#47454F] dark:text-[#C9C7D1]">
                    Chưa có buổi học nào được lên lịch sắp tới.
                  </div>
                ) : (
                  <div className="space-y-4">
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
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E0E8] pb-2.5 dark:border-[#2B2936]">
                  <h2 className="text-xl leading-[30px] font-semibold tracking-[-0.01em]">
                    Bài tập đã giao gần đây ({data.recentAssignments.length})
                  </h2>
                  <Link
                    href="/teacher/assignments"
                    className="rise-link text-xs font-medium text-[#5538EE] dark:text-[#A998FF]"
                  >
                    Xem toàn bộ bài giao →
                  </Link>
                </div>

                {data.recentAssignments.length === 0 ? (
                  <div className="lms-card text-sm text-[#47454F] dark:text-[#C9C7D1]">
                    Chưa có bài giao nào trong các khóa học của bạn.
                  </div>
                ) : (
                  <div className="lms-card divide-y divide-[#E2E0E8] p-0 dark:divide-[#2B2936]">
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
                          className="group flex flex-col gap-1.5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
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
                              <h3 className="truncate text-sm font-semibold text-black dark:text-white">
                                {assignment.title}
                              </h3>
                            </div>
                            <p className="text-xs text-[#47454F] dark:text-[#C9C7D1]">
                              {assignment.courseTitle} · Ngày giao{" "}
                              {formatDateKeyVi(assignment.assignedDate)} · Hạn{" "}
                              {formatVnDateTime(assignment.dueAt, DEFAULT_TIMEZONE)}
                            </p>
                          </div>
                          <Link
                            href={`/teacher/assignments/${encodeURIComponent(assignment.id)}/results`}
                            className="rise-link inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#5538EE] dark:text-[#A998FF]"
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
