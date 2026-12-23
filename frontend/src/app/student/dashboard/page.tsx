"use client";

import { canAttemptAssignment } from "@/lib/student/assignment-access";
import { getDailyGoalHref } from "@/lib/student/goal-link";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  Clock,
  ExternalLink,
  Lock,
  ShieldAlert,
  Target,
} from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import { StudyStreakHeatmapCard } from "@/components/dashboard/study-streak-heatmap-card";
import { AssignmentCard } from "@/components/student/assignment-card";
import { buttonVariants, QueryState, RiseLogo } from "@/components/ui";
import { fetchAllLessonsForProgress } from "@/lib/student/course-lessons";
import { dashboardApi, mockExamsApi } from "@/lib/api/endpoints";
import { studentKeys, mockExamKeys } from "@/lib/api/query-keys";
import { PASS_SCORE_THRESHOLD, getExerciseTypeLabel } from "@/lib/api/types";
import { isHttpsUrl } from "@/lib/sanitize/html";
import { useNowMs } from "@/lib/time/use-now";
import { formatVnDate, formatVnTime } from "@/lib/time/vn-time";

function getFirstName(fullName?: string): string {
  if (!fullName) return "bạn";
  const parts = fullName.trim().split(/\s+/);
  return parts[parts.length - 1] || "bạn";
}

function formatBandValue(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(1) : "—";
}

export default function StudentDashboardPage() {
  const { user } = useAuth();
  const nowMs = useNowMs(60_000);

  const dashboardQuery = useQuery({
    queryKey: studentKeys.dashboard,
    queryFn: () => dashboardApi.getStudentDashboard(),
  });

  const data = dashboardQuery.data;
  const courseLessons = useQuery({
    queryKey: ["student", "courses", "lessons-summary"],
    queryFn: fetchAllLessonsForProgress,
    enabled: Boolean(data?.nextLesson || data?.upcomingLessons.length),
    staleTime: 60_000,
    retry: false,
  });
  const exams = useQuery({
    queryKey: mockExamKeys.studentList,
    queryFn: () => mockExamsApi.listStudent(),
    staleTime: 30_000,
    retry: false,
  });
  const live = exams.data?.items.find(exam => exam.effectiveStatus === "LIVE");
  const firstName = getFirstName(user?.fullName);

  const sortedTodayExercises = useMemo(() => {
    const list = [...(data?.todayExercises ?? [])];
    list.sort((a, b) => {
      const aMs = Date.parse(a.effectiveDueAt || a.dueAt || "");
      const bMs = Date.parse(b.effectiveDueAt || b.dueAt || "");
      if (Number.isNaN(aMs) && Number.isNaN(bMs)) return 0;
      if (Number.isNaN(aMs)) return 1;
      if (Number.isNaN(bMs)) return -1;
      return aMs - bMs;
    });
    return list;
  }, [data?.todayExercises]);

  const overdueTodayCount =
    data?.todayExercises.filter((item) => item.status === "overdue").length ?? 0;
  const todayGoals = data?.todayDailyGoals ?? [];
  const pendingGoals = todayGoals.filter(goal => !goal.completed && !goal.waivedToday);
  const completedExercises =
    data?.todayExercises.filter(
      (item) => item.passed || item.status === "passed" || item.status === "submitted",
    ).length ?? 0;
  const completedTodayCount = completedExercises + todayGoals.length - pendingGoals.length;
  const totalTodayCount = (data?.todayExercises.length ?? 0) + todayGoals.length;
  // Bài giao hôm nay có thể đến hạn lúc 06:00 ngày mai.
  const dueTodayCount = Math.max(0, totalTodayCount - completedTodayCount);

  const maxExtensions = data?.maxExtensionsPerMonth ?? 3;
  const remainingExtensions = data
    ? typeof data.remainingExtensionQuota === "number"
      ? data.remainingExtensionQuota
      : Math.max(0, maxExtensions - data.extensionsUsedThisMonth)
    : 0;
  const activeMonthPenaltyPoints = data
    ? typeof data.activeMonthPenaltyPoints === "number"
      ? data.activeMonthPenaltyPoints
      : data.activePenaltiesCount
    : 0;

  const firstPendingAssignment =
    sortedTodayExercises.find(item => !item.passed && item.status !== "passed" && canAttemptAssignment(item, nowMs));
  const primaryActionHref = firstPendingAssignment
    ? `/student/assignments/${encodeURIComponent(firstPendingAssignment.studentAssignmentId)}`
    : pendingGoals[0] ? getDailyGoalHref(pendingGoals[0]) : "/student/practice";

  const nextLessonData = data?.nextLesson ?? null;
  const fallbackFirstLesson = data?.upcomingLessons?.[0] ?? null;
  const spotlightLesson = nextLessonData ?? fallbackFirstLesson;
  const lessons = courseLessons.data?.filter(l => l.courseId === spotlightLesson?.courseId && l.status !== "cancelled");
  const courseTitle = spotlightLesson?.courseTitle ?? data?.bandJourney?.courseTitle;
  const spotlightStartIso = spotlightLesson
    ? spotlightLesson.startTime || spotlightLesson.startAt
    : null;
  const spotlightSafeMeetUrl =
    spotlightLesson?.meetUrl && isHttpsUrl(spotlightLesson.meetUrl)
      ? spotlightLesson.meetUrl
      : null;
  const meetUnlocked = Boolean(nextLessonData?.meetUnlocked);
  const upcomingAfterLessons = (
    nextLessonData?.upcomingAfter ?? data?.upcomingLessons.slice(1) ?? []
  ).slice(0, 4);

  const entryBand = (data?.bandRoadmap ?? data?.bandJourney)?.entryBand ?? null;
  const currentBand = data?.bandRoadmap?.currentBand ?? data?.bandJourney?.currentBand ?? null;
  const targetBand = data?.bandRoadmap?.targetBand ?? data?.bandJourney?.targetBand ?? null;
  const targetMarkerPercent =
    typeof targetBand === "number" && targetBand > 0
      ? Math.min(100, Math.max(0, (targetBand / 9) * 100))
      : null;

  const skillRows = useMemo(() => {
    const hasRoadmap = Boolean(data?.bandRoadmap);
    const serverListening =
      data?.bandRoadmap?.listeningBand ??
      data?.skillAverages?.find((s) => s.skill === "listening")?.estimatedBand ??
      null;
    const serverReading =
      data?.bandRoadmap?.readingBand ??
      data?.skillAverages?.find((s) => s.skill === "reading")?.estimatedBand ??
      null;

    if (hasRoadmap) {
      return [
        { key: "listening", label: "Listening", band: serverListening },
        { key: "reading", label: "Reading", band: serverReading },
      ];
    }

    const derived: Array<{ key: string; label: string; band: number | null }> = [];
    for (const s of data?.skillAverages ?? []) {
      derived.push({
        key: s.skill,
        label: getExerciseTypeLabel(s.skill),
        band: s.estimatedBand,
      });
    }
    return derived;
  }, [data?.bandRoadmap, data?.skillAverages]);

  return (
    <div className="space-y-6">
      <QueryState
        isLoading={dashboardQuery.isLoading}
        isError={dashboardQuery.isError}
        error={dashboardQuery.error}
        onRetry={() => void dashboardQuery.refetch()}
        loadingLabel="Đang tải bảng tổng quan học viên..."
      >
        {data ? (
          <div className="student-dashboard space-y-6">
            {/* Row 1: Dark Hero Card + StudyStreakHeatmapCard */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,58fr)_minmax(0,42fr)]">
              <section
                aria-label="Tổng quan hôm nay"
                className="rise-welcome rise-chamfer-32 relative flex flex-col justify-between gap-6 overflow-hidden rounded-none bg-[var(--night-card)] p-6 text-white sm:p-8"
              >
                <div className="relative flex flex-1 flex-col justify-between gap-7">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <RiseLogo variant="wordmark" tone="white" className="h-5 sm:h-5" />
                      <span className="border-l border-white/30 pl-3 text-sm font-semibold text-[#A998FF]">IELTS · Học viên</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h1 className="text-[28px] leading-[36px] font-semibold tracking-[-0.02em] text-white sm:text-[40px] sm:leading-[44px]">
                      Chào {firstName}, <span className="block text-[#A998FF]">hôm nay còn {dueTodayCount} bài.</span>
                    </h1>
                    <p className="text-sm text-[#C9C7D1]">
                      {new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(nowMs)}
                      {courseTitle && " · " + courseTitle}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                      href={primaryActionHref}
                      className="rise-chamfer-btn rise-chamfer-btn--white rise-chamfer-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-none px-5 py-2.5 text-sm font-semibold no-underline"
                    >
                      <span>Làm bài tiếp</span>
                      <ArrowRight className="h-4 w-4" aria-hidden={true} />
                    </Link>

                    <Link
                      href="/student/extensions"
                      className="inline-flex min-h-10 items-center gap-1.5 px-1 text-sm font-semibold text-white underline underline-offset-4 hover:text-[#A998FF]"
                    >
                      <Clock className="h-3.5 w-3.5 text-[#A998FF]" aria-hidden={true} />
                      <span>
                        Còn {remainingExtensions} / {maxExtensions} lượt gia hạn
                      </span>
                    </Link>

                    <Link
                      href="/student/penalties"
                      className="inline-flex min-h-10 items-center gap-1.5 px-1 text-sm font-semibold text-white underline underline-offset-4 hover:text-[#A998FF]"
                    >
                      <ShieldAlert
                        className={
                          activeMonthPenaltyPoints > 0
                            ? "h-3.5 w-3.5 text-[#FF9389]"
                            : "h-3.5 w-3.5 text-[#C9C7D1]"
                        }
                        aria-hidden={true}
                      />
                      <span>{activeMonthPenaltyPoints} điểm phạt</span>
                    </Link>
                  </div>
                </div>

                <dl className="student-summary relative grid grid-cols-3 gap-4 border-t border-white/15 pt-4">
                  <div>
                    <dt className="truncate text-[#C9C7D1]">{lessons?.length ? "buổi · " + (courseTitle ?? "Khóa học") : "Bài đã xong"}</dt>
                    <dd className="font-semibold tabular-nums">{lessons?.length ? lessons.filter(l => l.status === "completed").length + "/" + lessons.length : completedTodayCount + "/" + totalTodayCount}</dd>
                  </div>
                  <div>
                    <dt className="text-[#C9C7D1]">band → mục tiêu</dt>
                    <dd className="font-semibold tabular-nums">{formatBandValue(currentBand)} <span className="text-[#A998FF]">→</span> {formatBandValue(targetBand)}</dd>
                  </div>
                  <div>
                    <dt className="text-[#C9C7D1]">{live ? "đang mở" + (live.closesAt ? " · đến " + formatVnTime(live.closesAt) : "") : "Thông báo"}</dt>
                    <dd className="truncate font-semibold"><Link className="hover:underline" href={live ? "/student/practice?tab=mock" : "/student/notifications"}>{live ? live.title : data.unreadNotificationsCount}</Link></dd>
                  </div>
                </dl>
              </section>

              <StudyStreakHeatmapCard
                streakSummaryFallback={data.streakSummary}
                calendarHref="/student/calendar"
              />
            </div>

            {overdueTodayCount > 0 || data.activePenaltiesCount > 0 ? (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-5 py-4 text-[var(--text-primary)] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--semantic-error)]"
                    aria-hidden={true}
                  />
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold text-[var(--semantic-error)]">
                      Cảnh báo hạn nộp &amp; kỷ luật học tập
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {overdueTodayCount > 0
                        ? `Có ${overdueTodayCount} bài tập hôm nay đã quá hạn. `
                        : ""}
                      {data.activePenaltiesCount > 0
                        ? `Bạn hiện có ${data.activePenaltiesCount} bản ghi điểm phạt đang hiệu lực.`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/student/assignments"
                    className={buttonVariants({ variant: "secondary", size: "sm" })}
                  >
                    Xử lý bài quá hạn
                  </Link>
                  <Link
                    href="/student/penalties"
                    className={buttonVariants({ variant: "soft", size: "sm" })}
                  >
                    Xem điểm phạt
                  </Link>
                </div>
              </div>
            ) : null}

            {/* Row 2: Việc cần làm + Dark Buổi học tiếp theo */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,58fr)_minmax(0,42fr)]">
              <section
                aria-labelledby="today-exercises-heading"
                className="flex flex-col gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h2
                    id="today-exercises-heading"
                    className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                  >
                    Việc cần làm
                  </h2>
                  <Link
                    href="/student/assignments"
                    className="rise-link text-xs font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    Xem tất cả →
                  </Link>
                </div>

                {todayGoals.length > 0 ? (
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <Target className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden={true} />
                      <span>Mục tiêu hôm nay</span>
                    </div>
                    <ul className="space-y-1.5">
                      {todayGoals.map((goal) => (
                        <li
                          key={goal.id}
                          className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]"
                        >
                          <div className="min-w-0 flex-1 space-y-2">
                            <Link href={getDailyGoalHref(goal)} className="font-semibold text-[var(--text-primary)] hover:underline">
                              {goal.title}
                            </Link>
                            <div role="progressbar" aria-label={goal.title} aria-valuemin={0}
                              aria-valuenow={Math.min(goal.progressValue ?? 0, goal.targetValue ?? 1)}
                              aria-valuemax={goal.targetValue ?? 1} className="h-1.5 bg-[var(--border-subtle)]">
                              <div className="h-full bg-[var(--brand-primary)]" style={{
                                width: Math.min(100, 100 * (goal.progressValue ?? 0) / Math.max(1, goal.targetValue ?? 1)) + "%",
                              }} />
                            </div>
                            <span>{goal.waivedToday ? "Đã hoãn" : goal.completed ? "Đã xong" : `${goal.progressValue ?? 0}/${goal.targetValue ?? 1}`}</span>
                          </div>
                          <Link href={getDailyGoalHref(goal)} className="inline-flex min-h-10 items-center font-semibold text-[var(--accent-primary)]">
                            {goal.completed ? "Xem lại" : goal.activeParagraphOrdinal ? `Dịch đoạn ${goal.activeParagraphOrdinal}` : goal.progressValue ? "Chép tiếp" : "Bắt đầu"}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {totalTodayCount === 0 ? (
                  <div className="rounded-none border border-dashed border-[var(--border-subtle)] p-5 text-sm text-[var(--text-secondary)]">
                    Không có bài tập nào được giao trong ngày hôm nay.
                  </div>
                ) : sortedTodayExercises.length > 0 ? (
                  <div className="space-y-3">
                    {sortedTodayExercises.map((item) => (
                      <AssignmentCard
                        key={item.studentAssignmentId}
                        item={item}
                        nowMs={nowMs}
                      />
                    ))}
                  </div>
                ) : null}
              </section>

              <section
                aria-label="Buổi học tiếp theo"
                className="rise-lesson rise-chamfer-16 flex flex-col gap-5 rounded-none bg-[var(--night-card)] p-6 text-white"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#A998FF]">
                      Buổi học tiếp theo
                    </h2>
                    <Link
                      href="/student/calendar"
                      className="text-xs font-medium text-[#A998FF] hover:underline"
                    >
                      Mở lịch học →
                    </Link>
                  </div>

                  {spotlightLesson ? (
                    <div className="space-y-3 border-b border-white/15 pb-4">
                      <div>
                        <p className="text-5xl font-semibold tracking-[-0.05em] xl:text-[72px] xl:leading-none text-white tabular-nums">
                          {spotlightStartIso && !Number.isNaN(Date.parse(spotlightStartIso))
                            ? formatVnTime(spotlightStartIso)
                            : "Sắp mở"}
                        </p>
                        <p className="mt-1 text-sm font-medium text-[#ECE9FD]">
                          {spotlightStartIso && !Number.isNaN(Date.parse(spotlightStartIso))
                            ? `${formatVnDate(spotlightStartIso)} · `
                            : ""}
                          {spotlightLesson.title}
                        </p>
                        <p className="mt-0.5 text-xs text-[#C9C7D1]">
                          {spotlightLesson.teacherName
                            ? `Giáo viên: ${spotlightLesson.teacherName}`
                            : "Lớp học trực tuyến RISE IELTS"}
                          {spotlightLesson.courseTitle ? ` · ${spotlightLesson.courseTitle}` : ""}
                        </p>
                      </div>

                      {spotlightLesson.meetUrl && !spotlightSafeMeetUrl ? (
                        <p className="flex items-center gap-1.5 text-xs text-[#F2BD55]">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                          Liên kết Google Meet bị chặn do không đúng định dạng HTTPS an toàn.
                        </p>
                      ) : meetUnlocked && spotlightSafeMeetUrl ? (
                        <a
                          href={spotlightSafeMeetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none px-4 py-2.5 text-sm font-medium no-underline"
                        >
                          <span>Vào lớp Google Meet</span>
                          <ExternalLink className="h-4 w-4" aria-hidden={true} />
                        </a>
                      ) : meetUnlocked && !spotlightLesson.meetUrl ? (
                        <button
                          type="button"
                          disabled
                          className="inline-flex min-h-[44px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-none border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-[#C9C7D1]"
                        >
                          <Lock className="h-4 w-4 shrink-0" aria-hidden={true} />
                          <span>Chưa cập nhật liên kết Meet</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="inline-flex min-h-[44px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-none border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-[#C9C7D1]"
                        >
                          <Lock className="h-4 w-4 shrink-0" aria-hidden={true} />
                          <span>Mở trước giờ học 15 phút</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5 border-b border-white/15 pb-4">
                      <p className="text-2xl font-light text-white">Chưa có lịch mới</p>
                      <p className="text-xs text-[#C9C7D1]">
                        Kiểm tra lịch học hoặc luyện đề CBT trong lúc chờ buổi học tiếp theo.
                      </p>
                    </div>
                  )}

                  {upcomingAfterLessons.length > 0 ? (
                    <div className="space-y-2.5">
                      <p className="text-sm font-semibold text-[#C9C7D1]">
                        Sau đó
                      </p>
                      <ul className="divide-y divide-white/10">
                        {upcomingAfterLessons.map((lesson) => {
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
                              <span className="shrink-0 text-right font-medium tabular-nums text-[#ECE9FD]">
                                {startIso && !Number.isNaN(Date.parse(startIso))
                                  ? `${formatVnDate(startIso)} ${formatVnTime(startIso)}`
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

            {/* Row 3: Kết quả gần đây + Lộ trình đến band */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,58fr)_minmax(0,42fr)]">
              <section
                aria-labelledby="recent-scores-heading"
                className="flex flex-col gap-4 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h2
                    id="recent-scores-heading"
                    className="flex items-center gap-2 text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                  >
                    <Award className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden={true} />
                    <span>Kết quả gần đây</span>
                  </h2>
                </div>

                {!data.recentScores || data.recentScores.length === 0 ? (
                  <p className="text-sm text-[var(--text-secondary)]">
                    Chưa có bài nộp nào được chấm điểm.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {data.recentScores.map((scoreItem) => {
                      const scoreThreshold = scoreItem.passThreshold ?? PASS_SCORE_THRESHOLD;
                      const isItemPassed = scoreItem.passed ?? scoreItem.score >= scoreThreshold;
                      return (
                        <li
                          key={scoreItem.studentAssignmentId}
                          className="space-y-2 py-3.5 first:pt-0 last:pb-0"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <span className="inline-flex rounded-none bg-[var(--semantic-info-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--semantic-info)]">
                                {getExerciseTypeLabel(scoreItem.exerciseType).toUpperCase()}
                              </span>
                              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                                {scoreItem.title}
                              </p>
                            </div>
                            <span
                              className={
                                isItemPassed
                                  ? "rounded-none bg-[var(--semantic-pass-bg)] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[var(--semantic-pass)]"
                                  : "rounded-none bg-[var(--semantic-warn-bg)] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[var(--semantic-warn)]"
                              }
                            >
                              {scoreItem.score}%
                            </span>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {isItemPassed
                              ? `Đạt ngưỡng >= ${scoreThreshold}% · Đã mở đáp án chi tiết`
                              : `Còn cách ngưỡng mở khóa ${Math.max(1, scoreThreshold - scoreItem.score)}% · Luyện lại ngay`}
                          </p>
                          {isItemPassed ? (
                            <div className="flex flex-wrap items-center gap-3">
                              <Link
                                href={`/student/assignments/${scoreItem.studentAssignmentId}/review`}
                                className="text-xs font-medium text-[var(--accent-primary)] underline-offset-4 hover:underline"
                              >
                                Xem đáp án &amp; sửa lỗi →
                              </Link>
                              <Link
                                href={`/student/assignments/${scoreItem.studentAssignmentId}`}
                                className="text-xs font-medium text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
                              >
                                Làm lại bài tập
                              </Link>
                            </div>
                          ) : (
                            <Link
                              href={`/student/assignments/${scoreItem.studentAssignmentId}`}
                              className="text-xs font-medium text-[var(--accent-primary)] underline-offset-4 hover:underline"
                            >
                              Làm lại bài tập →
                              <span className="sr-only">: {scoreItem.title}</span>
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section
                aria-labelledby="band-roadmap-heading"
                className="flex flex-col justify-between gap-5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)]"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <h2
                    id="band-roadmap-heading"
                    className="text-lg font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
                  >
                    Lộ trình đến band{targetBand != null ? ` ${targetBand.toFixed(1)}` : ""}
                  </h2>
                  {data.bandJourney?.courseTitle ? (
                    <span className="text-xs text-[var(--text-muted)]">
                      {data.bandJourney.courseTitle}
                    </span>
                  ) : null}
                </div>

                {/* Đầu vào -> Hiện tại -> Mục tiêu */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] p-3.5">
                    <p className="text-xs text-[var(--text-muted)]">Đầu vào</p>
                    <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                      {entryBand == null ? <span className="text-sm">Chưa có kết quả</span> : formatBandValue(entryBand)}
                    </p>
                  </div>
                  <div className="rise-chamfer-8 rounded-none bg-[var(--brand-primary)] p-3.5 text-white">
                    <p className="text-xs text-[#ECE9FD]">Hiện tại</p>
                    <p className="mt-1 text-2xl font-semibold tabular-nums text-white">
                      {formatBandValue(currentBand)}
                    </p>
                  </div>
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-3.5">
                    <p className="text-xs text-[var(--accent-primary)]">Mục tiêu</p>
                    <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatBandValue(targetBand)}
                    </p>
                  </div>
                </div>

                {/* Horizontal bars on 0–9 scale with target marker */}
                {skillRows.length > 0 ? (
                  <div className="space-y-4">
                    {skillRows.map((row) => {
                      const pct =
                        typeof row.band === "number" && Number.isFinite(row.band)
                          ? Math.min(100, Math.max(0, Math.round((row.band / 9) * 100)))
                          : 0;
                      return (
                        <div
                          key={row.key}
                          className="grid grid-cols-[90px_1fr_40px] items-center gap-3 text-sm"
                        >
                          <span className="font-medium text-[var(--text-secondary)]">
                            {row.label}
                          </span>
                          <div className="relative h-3 w-full bg-[var(--surface-subtle)]">
                            <div
                              className="rise-progress-diagonal h-full bg-[var(--brand-primary)]"
                              style={{ width: `${pct}%` }}
                            />
                            {targetMarkerPercent !== null ? (
                              <span
                                aria-hidden={true}
                                title={`Mục tiêu ${targetBand?.toFixed(1)}`}
                                className="absolute -top-1 bottom-[-4px] w-0.5 bg-[var(--border-strong)]"
                                style={{ left: `${targetMarkerPercent}%` }}
                              />
                            ) : null}
                          </div>
                          <span className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatBandValue(row.band)}
                          </span>
                        </div>
                      );
                    })}
                    {targetBand != null ? (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Thang điểm 0–9 · Vạch dọc đánh dấu mục tiêu band {targetBand.toFixed(1)}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Hoàn thành bài tập đầu tiên để hệ thống ước lượng band theo từng kỹ năng.
                  </p>
                )}
              </section>
            </div>
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}
