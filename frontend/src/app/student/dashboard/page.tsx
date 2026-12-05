"use client";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  CalendarDays,
  CheckCircle2,
  Clock,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AssignmentCard } from "@/components/student/assignment-card";
import { LessonCard } from "@/components/student/lesson-card";
import { StudyStreakHeatmap } from "@/components/student/study-streak-heatmap";
import { AnimatedCount, QueryState } from "@/components/ui";
import { dashboardApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import { PASS_SCORE_THRESHOLD, getExerciseTypeLabel } from "@/lib/api/types";
import { useNowMs } from "@/lib/time/use-now";
import { formatDateKeyVi, getZonedDateParts } from "@/lib/time/vn-time";

function estimateBandFromPercent(percent: number): number {
  if (percent >= 90) return 8.5;
  if (percent >= 82) return 8.0;
  if (percent >= 75) return 7.5;
  if (percent >= 68) return 7.0;
  if (percent >= 60) return 6.5;
  if (percent >= 52) return 6.0;
  return 5.5;
}

export default function StudentDashboardPage() {
  const nowMs = useNowMs(60_000);
  const todayKey = getZonedDateParts(nowMs).dateKey;

  const dashboardQuery = useQuery({
    queryKey: studentKeys.dashboard,
    queryFn: () => dashboardApi.getStudentDashboard(),
  });

  const data = dashboardQuery.data;
  const overdueTodayCount =
    data?.todayExercises.filter((item) => item.status === "overdue").length ?? 0;
  const completedTodayCount =
    data?.todayExercises.filter(
      (item) =>
        item.passed || item.status === "passed" || item.status === "submitted",
    ).length ?? 0;
  const totalTodayCount = data?.todayExercises.length ?? 0;
  const todayCompletionPercent =
    totalTodayCount > 0 ? Math.round((completedTodayCount / totalTodayCount) * 100) : 0;

  const remainingExtensions = data
    ? Math.max(0, data.maxExtensionsPerMonth - data.extensionsUsedThisMonth)
    : 0;

  const latestScore = data?.recentScores?.[0]?.score ?? null;
  const prevScore = data?.recentScores?.[1]?.score ?? null;
  const latestBand = latestScore !== null ? estimateBandFromPercent(latestScore) : null;
  const bandDelta =
    latestScore !== null && prevScore !== null
      ? Number((estimateBandFromPercent(latestScore) - estimateBandFromPercent(prevScore)).toFixed(1))
      : null;

  const milestoneDateKeys = useMemo(() => {
    const keys: string[] = [];
    for (const item of data?.recentScores ?? []) {
      if (item.submittedAt) {
        try {
          keys.push(getZonedDateParts(item.submittedAt).dateKey);
        } catch {
          // Ignore unparseable timestamps
        }
      }
    }
    return keys;
  }, [data?.recentScores]);

  return (
    <div className="space-y-5">
      {/* RISE IELTS Soft-Black (#0A0A0A / #141414) Momentum Hero + Volt (#CCFF00) Diagonal Bar */}
      <section
        data-enter
        aria-label="Đà tiến bộ học tập"
        className="rounded-lg border border-white/12 bg-[#141414] p-5 text-white sm:p-7"
      >
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2.5">
            <p className="text-[12px] font-semibold tracking-[0.15em] text-[#A3A3A3] uppercase">
              RISE BEYOND LIMITS · {formatDateKeyVi(todayKey)} · KHUNG 06:00 – 06:00
            </p>
            <div className="flex flex-wrap items-baseline gap-3">
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Tổng quan học tập
              </h1>
              {latestBand !== null ? (
                <span className="inline-flex items-center gap-1.5 rounded-sm border border-[#CCFF00]/40 bg-[#0A0A0A] px-2.5 py-1 font-mono text-xs font-bold text-[#CCFF00]">
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>BAND ~{latestBand.toFixed(1)}</span>
                  {bandDelta !== null && bandDelta !== 0 ? (
                    <span>({bandDelta > 0 ? `+${bandDelta.toFixed(1)}` : bandDelta.toFixed(1)})</span>
                  ) : null}
                </span>
              ) : null}
            </div>
            <p className="max-w-2xl text-sm leading-relaxed text-[#A3A3A3]">
              Duy trì nhịp hoàn thành bài tập mỗi ngày để tích lũy đà tiến bộ, mở khóa giải thích chi tiết và dịch thuật học thuật.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/student/practice"
              className="rise-btn-diagonal inline-flex min-h-10 items-center gap-2 border border-white bg-white px-5 py-2 text-xs font-bold tracking-[0.12em] text-[#0A0A0A] uppercase hover:bg-[#E5E5E5]"
            >
              <span>Start Mock Test</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden={true} />
            </Link>
            <Link
              href="/student/assignments"
              className="inline-flex min-h-10 items-center gap-2 rounded-md border border-white/15 bg-[#0A0A0A] px-4 py-2 text-xs font-semibold tracking-[0.12em] text-white uppercase hover:border-white/40"
            >
              <span>Xem tất cả bài tập</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden={true} />
            </Link>
          </div>
        </div>

        {/* Diagonal-Tipped Volt (#CCFF00) Momentum Progress Bar */}
        <div className="mt-6 border-t border-white/12 pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="font-semibold tracking-[0.15em] text-[#A3A3A3] uppercase">
              MOMENTUM HÔM NAY:{" "}
              <strong className="text-white">
                {completedTodayCount}/{totalTodayCount} BÀI ({todayCompletionPercent}%)
              </strong>
            </span>
            {latestScore !== null ? (
              <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#CCFF00] tabular-nums">
                MỐC ĐIỂM GẦN NHẤT: {latestScore}%
              </span>
            ) : null}
          </div>
          <div className="mt-2.5 h-2.5 w-full bg-white/10" aria-hidden="true">
            <div
              className="rise-progress-diagonal h-full bg-[#CCFF00] transition-[width] duration-300 ease-out"
              style={{
                width:
                  totalTodayCount === 0
                    ? "100%"
                    : `${Math.max(todayCompletionPercent, 6)}%`,
              }}
            />
          </div>
        </div>
      </section>

      <QueryState
        isLoading={dashboardQuery.isLoading}
        isError={dashboardQuery.isError}
        error={dashboardQuery.error}
        onRetry={() => void dashboardQuery.refetch()}
        loadingLabel="Đang tải bảng tổng quan học viên..."
      >
        {data ? (
          <div className="space-y-5">
            {overdueTodayCount > 0 || data.activePenaltiesCount > 0 ? (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-black/10 bg-white px-4 py-3.5 text-[#0A0A0A] shadow-[inset_3px_0_0_0_#DC2626] sm:flex-row sm:items-center sm:justify-between dark:border-white/12 dark:bg-[#141414] dark:text-white"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                    aria-hidden={true}
                  />
                  <div className="space-y-0.5 text-xs sm:text-sm">
                    <p className="font-bold">
                      Cảnh báo hạn nộp &amp; kỷ luật học tập
                    </p>
                    <p className="text-xs text-[#525252] dark:text-[#A3A3A3]">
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
                    className="inline-flex h-8 items-center rounded-md border border-black/15 bg-white px-3 text-xs font-semibold text-[#0A0A0A] hover:bg-[#EBEBEB] dark:border-white/15 dark:bg-[#0A0A0A] dark:text-white"
                  >
                    Xử lý bài quá hạn
                  </Link>
                  <Link
                    href="/student/penalties"
                    className="rise-btn-diagonal inline-flex h-8 items-center bg-[#0A0A0A] px-3.5 text-xs font-semibold text-white dark:bg-white dark:text-[#0A0A0A]"
                  >
                    Xem điểm phạt
                  </Link>
                </div>
              </div>
            ) : null}

            {/* GitHub-Style Monochrome + Volt Study Streak Heatmap */}
            <StudyStreakHeatmap
              todayKey={todayKey}
              milestoneDateKeys={milestoneDateKeys}
              hasCompletedToday={completedTodayCount > 0}
              continueHref={
                data.todayExercises[0]
                  ? `/student/assignments/${encodeURIComponent(data.todayExercises[0].studentAssignmentId)}`
                  : "/student/practice"
              }
            />

            <section aria-label="Chỉ số học tập chính" className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <article className="lms-card lms-card-interactive justify-between gap-2 p-4">
                <div className="flex items-center justify-between text-[12px] font-semibold tracking-[0.15em] text-[#525252] uppercase dark:text-[#A3A3A3]">
                  <span>Bài tập hôm nay</span>
                  <CheckCircle2 className="h-4 w-4 text-[#0A0A0A] dark:text-white" aria-hidden={true} />
                </div>
                <p className="text-3xl font-bold tracking-tight tabular-nums">
                  <AnimatedCount value={data.todayExercises.length} suffix=" bài" />
                </p>
                <Link
                  href="/student/assignments"
                  className="inline-flex items-center gap-1 truncate text-xs font-semibold underline-offset-4 hover:underline"
                >
                  <span>Mở danh sách bài tập</span>
                  <ArrowRight className="h-3 w-3" aria-hidden={true} />
                </Link>
              </article>

              <article className="lms-card lms-card-interactive justify-between gap-2 p-4">
                <div className="flex items-center justify-between text-[12px] font-semibold tracking-[0.15em] text-[#525252] uppercase dark:text-[#A3A3A3]">
                  <span>Hạn mức gia hạn</span>
                  <Clock className="h-4 w-4 text-[#0A0A0A] dark:text-white" aria-hidden={true} />
                </div>
                <p className="text-2xl font-bold tracking-tight tabular-nums">
                  <AnimatedCount
                    prefix="Còn "
                    value={remainingExtensions}
                    suffix={` / ${data.maxExtensionsPerMonth} lượt`}
                  />
                </p>
                <Link
                  href="/student/extensions"
                  className="inline-flex items-center gap-1 truncate text-xs font-semibold underline-offset-4 hover:underline"
                >
                  <span>Đã dùng {data.extensionsUsedThisMonth} lượt trong tháng</span>
                  <ArrowRight className="h-3 w-3" aria-hidden={true} />
                </Link>
              </article>

              <article
                className={`lms-card lms-card-interactive justify-between gap-2 p-4 ${
                  data.activePenaltiesCount > 0 ? "shadow-[inset_3px_0_0_0_#DC2626]" : ""
                }`}
              >
                <div className="flex items-center justify-between text-[12px] font-semibold tracking-[0.15em] text-[#525252] uppercase dark:text-[#A3A3A3]">
                  <span>Điểm phạt hiệu lực</span>
                  <ShieldAlert
                    className={`h-4 w-4 ${
                      data.activePenaltiesCount > 0
                        ? "text-[#DC2626]"
                        : "text-[#0A0A0A] dark:text-white"
                    }`}
                    aria-hidden={true}
                  />
                </div>
                <p className="text-3xl font-bold tracking-tight tabular-nums">
                  <AnimatedCount value={data.activePenaltiesCount} />
                </p>
                <Link
                  href="/student/penalties"
                  className="inline-flex items-center gap-1 truncate text-xs font-semibold underline-offset-4 hover:underline"
                >
                  <span>Xem lịch sử điểm phạt</span>
                  <ArrowRight className="h-3 w-3" aria-hidden={true} />
                </Link>
              </article>

              <article className="lms-card lms-card-interactive justify-between gap-2 p-4">
                <div className="flex items-center justify-between text-[12px] font-semibold tracking-[0.15em] text-[#525252] uppercase dark:text-[#A3A3A3]">
                  <span>Thông báo chưa đọc</span>
                  <Bell className="h-4 w-4 text-[#0A0A0A] dark:text-white" aria-hidden={true} />
                </div>
                <p className="text-3xl font-bold tracking-tight tabular-nums">
                  <AnimatedCount value={data.unreadNotificationsCount} />
                </p>
                <Link
                  href="/student/notifications"
                  className="inline-flex items-center gap-1 truncate text-xs font-semibold underline-offset-4 hover:underline"
                >
                  <span>Đi tới hộp thông báo</span>
                  <ArrowRight className="h-3 w-3" aria-hidden={true} />
                </Link>
              </article>
            </section>

            <section aria-labelledby="today-exercises-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-black/10 pb-2 dark:border-white/12">
                <h2 id="today-exercises-heading" className="text-xl font-semibold tracking-tight">
                  Bài tập hôm nay
                </h2>
                <Link
                  href="/student/assignments"
                  className="text-xs font-semibold tracking-[0.15em] uppercase underline-offset-4 hover:underline"
                >
                  Lọc trạng thái →
                </Link>
              </div>
              {data.todayExercises.length === 0 ? (
                <div className="lms-card px-4 py-4 text-sm text-[#525252] dark:text-[#A3A3A3]">
                  Không có bài tập nào được giao trong ngày hôm nay.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.todayExercises.map((item) => (
                    <AssignmentCard
                      key={item.studentAssignmentId}
                      item={item}
                      nowMs={nowMs}
                    />
                  ))}
                </div>
              )}
            </section>

            <div className="grid gap-5 lg:grid-cols-3">
              <section
                aria-labelledby="upcoming-lessons-heading"
                className="space-y-3 lg:col-span-2"
              >
                <div className="flex items-center justify-between gap-2 border-b border-black/10 pb-2 dark:border-white/12">
                  <h2
                    id="upcoming-lessons-heading"
                    className="flex items-center gap-2 text-xl font-semibold tracking-tight"
                  >
                    <CalendarDays className="h-5 w-5" aria-hidden={true} />
                    Buổi học trực tuyến sắp tới
                  </h2>
                  <Link
                    href="/student/calendar"
                    className="text-xs font-semibold tracking-[0.15em] uppercase underline-offset-4 hover:underline"
                  >
                    Mở lịch tuần &amp; tháng →
                  </Link>
                </div>
                {data.upcomingLessons.length === 0 ? (
                  <div className="lms-card px-4 py-4 text-sm text-[#525252] dark:text-[#A3A3A3]">
                    Chưa có buổi học nào sắp diễn ra.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {data.upcomingLessons.slice(0, 3).map((lesson) => (
                      <LessonCard key={lesson.id} lesson={lesson} />
                    ))}
                  </div>
                )}
              </section>

              <section aria-labelledby="recent-scores-heading" className="space-y-3">
                <div className="border-b border-black/10 pb-2 dark:border-white/12">
                  <h2
                    id="recent-scores-heading"
                    className="flex items-center gap-2 text-xl font-semibold tracking-tight"
                  >
                    <Award className="h-5 w-5" aria-hidden={true} />
                    Điểm gần đây
                  </h2>
                </div>
                {!data.recentScores || data.recentScores.length === 0 ? (
                  <div className="lms-card px-4 py-4 text-sm text-[#525252] dark:text-[#A3A3A3]">
                    Chưa có bài nộp nào được chấm điểm.
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {data.recentScores.map((scoreItem) => {
                      const scoreThreshold = scoreItem.passThreshold ?? PASS_SCORE_THRESHOLD;
                      const isItemPassed = Boolean(
                        scoreItem.passed ||
                          (scoreItem.score !== undefined &&
                            scoreItem.score !== null &&
                            scoreItem.score >= scoreThreshold),
                      );
                      return (
                        <li
                          key={scoreItem.studentAssignmentId}
                          className={`lms-card gap-2 px-4 py-3 ${
                            isItemPassed
                              ? "shadow-[inset_3px_0_0_0_#16A34A]"
                              : "shadow-[inset_3px_0_0_0_#D97706]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <span className="text-[11px] font-semibold tracking-[0.15em] text-[#525252] uppercase dark:text-[#A3A3A3]">
                                {getExerciseTypeLabel(scoreItem.exerciseType).toUpperCase()}
                              </span>
                              <p className="truncate text-sm font-bold">
                                {scoreItem.title}
                              </p>
                            </div>
                            <span className="rounded-xs border border-black/15 px-2 py-0.5 font-mono text-xs font-bold tabular-nums dark:border-white/20">
                              {scoreItem.score}%
                            </span>
                          </div>
                          <p className="text-xs text-[#525252] dark:text-[#A3A3A3]">
                            {isItemPassed
                              ? `Đạt ngưỡng >= ${scoreThreshold}% · Đã mở đáp án để tăng tốc Band điểm`
                              : `Còn cách ngưỡng mở khóa ${Math.max(1, scoreThreshold - scoreItem.score)}% · Luyện lại ngay`}
                          </p>
                          {isItemPassed ? (
                            <div className="flex items-center gap-3 pt-0.5">
                              <Link
                                href={`/student/assignments/${scoreItem.studentAssignmentId}/review`}
                                className="text-xs font-semibold underline-offset-4 hover:underline"
                              >
                                Review Mistakes →
                              </Link>
                              <Link
                                href={`/student/assignments/${scoreItem.studentAssignmentId}`}
                                className="text-xs font-semibold text-[#525252] underline-offset-4 hover:text-[#0A0A0A] hover:underline dark:text-[#A3A3A3] dark:hover:text-white"
                              >
                                Làm lại bài tập
                              </Link>
                            </div>
                          ) : (
                            <Link
                              href={`/student/assignments/${scoreItem.studentAssignmentId}`}
                              className="text-xs font-semibold underline-offset-4 hover:underline"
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
            </div>
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}
