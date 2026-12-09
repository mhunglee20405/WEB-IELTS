"use client";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import { AssignmentCard } from "@/components/student/assignment-card";
import { LessonCard } from "@/components/student/lesson-card";
import { StudyStreakHeatmap } from "@/components/student/study-streak-heatmap";
import { AnimatedCount, buttonVariants, QueryState } from "@/components/ui";
import { dashboardApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import { PASS_SCORE_THRESHOLD, getExerciseTypeLabel } from "@/lib/api/types";
import { isHttpsUrl } from "@/lib/sanitize/html";
import { useNowMs } from "@/lib/time/use-now";
import { formatVnDate, formatVnTime, getZonedDateParts } from "@/lib/time/vn-time";

function estimateBandFromPercent(percent: number): number {
  if (percent >= 90) return 8.5;
  if (percent >= 82) return 8.0;
  if (percent >= 75) return 7.5;
  if (percent >= 68) return 7.0;
  if (percent >= 60) return 6.5;
  if (percent >= 52) return 6.0;
  if (percent >= 42) return 5.5;
  return 5.0;
}

function getFirstName(fullName?: string): string {
  if (!fullName) return "bạn";
  const parts = fullName.trim().split(/\s+/);
  return parts[parts.length - 1] || "bạn";
}

export default function StudentDashboardPage() {
  const { user } = useAuth();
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
  const roundedLatestScore = latestScore !== null ? Math.round(latestScore) : null;
  const currentBand =
    typeof data?.bandJourney?.currentBand === "number"
      ? data.bandJourney.currentBand
      : latestScore !== null
        ? estimateBandFromPercent(latestScore)
        : 5.5;
  const entryBand =
    typeof data?.bandJourney?.entryBand === "number"
      ? data.bandJourney.entryBand
      : Math.max(4.5, Number((currentBand - 0.5).toFixed(1)));
  const targetBand =
    typeof data?.bandJourney?.targetBand === "number"
      ? data.bandJourney.targetBand
      : Math.min(9.0, Number((currentBand + 1.0).toFixed(1)));
  const nextStepBand =
    targetBand > currentBand
      ? Number(Math.min(targetBand, currentBand + 0.5).toFixed(1))
      : targetBand;
  const bandSpan = targetBand - entryBand;
  const bandProgressPercent =
    bandSpan > 0
      ? Math.min(100, Math.max(0, Math.round(((currentBand - entryBand) / bandSpan) * 100)))
      : 100;
  const journeyCourseTitle = data?.bandJourney?.courseTitle;

  const nextLesson = data?.upcomingLessons?.[0] ?? null;
  const nextLessonStartIso = nextLesson ? nextLesson.startTime || nextLesson.startAt : null;
  const nextLessonSafeMeetUrl =
    nextLesson?.meetUrl && isHttpsUrl(nextLesson.meetUrl) ? nextLesson.meetUrl : null;

  const primaryActionHref = data?.todayExercises[0]
    ? `/student/assignments/${encodeURIComponent(data.todayExercises[0].studentAssignmentId)}`
    : "/student/practice";
  const primaryActionLabel = data?.todayExercises[0]
    ? "Làm tiếp bài đang dở"
    : "Bắt đầu luyện thi";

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

  const skillBands = useMemo(() => {
    const SKILL_LABELS: Record<string, string> = {
      listening: "Kỹ năng Nghe",
      reading: "Kỹ năng Đọc",
      vocabulary: "Từ vựng",
      grammar: "Ngữ pháp",
    };

    const serverSkills = data?.skillAverages ?? [];
    let rows: Array<{ label: string; band: number; gradedCount?: number }>;

    if (serverSkills.length > 0) {
      rows = serverSkills.map((item) => ({
        label: SKILL_LABELS[item.skill] ?? item.skill,
        band: item.estimatedBand,
        gradedCount: item.gradedCount,
      }));
    } else {
      const buckets = {
        listening: [] as number[],
        reading: [] as number[],
        vocabulary: [] as number[],
        grammar: [] as number[],
      };
      for (const item of data?.recentScores ?? []) {
        const band = estimateBandFromPercent(item.score);
        if (item.exerciseType === "listening") buckets.listening.push(band);
        else if (item.exerciseType === "reading") buckets.reading.push(band);
        else if (item.exerciseType === "vocabulary") buckets.vocabulary.push(band);
        else if (item.exerciseType === "grammar") buckets.grammar.push(band);
      }

      const avg = (vals: number[]) =>
        Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1));

      const candidates: Array<{ label: string; band: number; gradedCount?: number }> = [
        ...(buckets.listening.length > 0
          ? [{ label: "Kỹ năng Nghe", band: avg(buckets.listening), gradedCount: buckets.listening.length }]
          : []),
        ...(buckets.reading.length > 0
          ? [{ label: "Kỹ năng Đọc", band: avg(buckets.reading), gradedCount: buckets.reading.length }]
          : []),
        ...(buckets.vocabulary.length > 0
          ? [{ label: "Từ vựng", band: avg(buckets.vocabulary), gradedCount: buckets.vocabulary.length }]
          : []),
        ...(buckets.grammar.length > 0
          ? [{ label: "Ngữ pháp", band: avg(buckets.grammar), gradedCount: buckets.grammar.length }]
          : []),
      ];

      rows =
        candidates.length > 0
          ? candidates
          : [
            { label: "Kỹ năng Nghe", band: Number(Math.min(9, currentBand + 0.5).toFixed(1)) },
            { label: "Kỹ năng Đọc", band: currentBand },
            { label: "Từ vựng", band: Number(Math.max(4.5, currentBand - 0.5).toFixed(1)) },
            { label: "Ngữ pháp", band: currentBand },
          ];
    }

    let minBand = Infinity;
    for (const row of rows) {
      if (row.band < minBand) minBand = row.band;
    }
    return rows.map((row) => ({ ...row, isPriority: row.band === minBand }));
  }, [data?.skillAverages, data?.recentScores, currentBand]);

  const hasRealSkillData =
    (data?.skillAverages?.length ?? 0) > 0 || (data?.recentScores?.length ?? 0) > 0;
  const prioritySkill = hasRealSkillData
    ? skillBands.find((row) => row.isPriority) ?? null
    : null;
  const firstName = getFirstName(user?.fullName);

  return (
    <div className="space-y-6">
      {/* Brand Identity 2.0 Greeting Bar (Page 7): Light 300 lead + SemiBold 600 focus, 1 single Iris primary button */}
      <header
        data-enter
        className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <h1 className="text-[28px] leading-[38px] font-light tracking-[-0.01em] text-black sm:text-[34px] sm:leading-[44px] dark:text-white">
            Chào {firstName},{" "}
            <strong className="font-semibold">hôm nay làm một bước nữa.</strong>
          </h1>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Link
            href={primaryActionHref}
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <span>{primaryActionLabel}</span>
            <ArrowRight className="h-4 w-4" aria-hidden={true} />
          </Link>
        </div>
      </header>

      <QueryState
        isLoading={dashboardQuery.isLoading}
        isError={dashboardQuery.isError}
        error={dashboardQuery.error}
        onRetry={() => void dashboardQuery.refetch()}
        loadingLabel="Đang tải bảng tổng quan học viên..."
      >
        {data ? (
          <div className="space-y-6">
            {/* Row 1 (Page 7 signature layout): Band Staircase Card + Pure Ink Next Lesson Card */}
            <div className="grid gap-5 lg:grid-cols-12">
              <section
                aria-label="Lộ trình Band điểm"
                className="lms-card justify-between gap-5 lg:col-span-8"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h2 className="text-xl leading-[30px] font-semibold tracking-[-0.01em] text-black dark:text-white">
                      Lộ trình đến band {targetBand.toFixed(1)}
                    </h2>
                    {journeyCourseTitle ? (
                      <p className="text-xs text-[#66636F] dark:text-[#A5A2B2]">{journeyCourseTitle}</p>
                    ) : null}
                  </div>
                  <span className="text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                    {totalTodayCount > 0
                      ? `Hôm nay: ${completedTodayCount}/${totalTodayCount} bài (${todayCompletionPercent}%)`
                      : roundedLatestScore !== null
                        ? `Bài gần nhất: ${roundedLatestScore}%`
                        : `Chặng ${currentBand.toFixed(1)} → ${targetBand.toFixed(1)}`}
                  </span>
                </div>

                {/* Iconic 4-Step Ascending Band Staircase (Page 7) — once-on-load rising entrance */}
                <div className="grid grid-cols-2 items-end gap-3 pt-2 sm:grid-cols-4">
                  <div
                    className="rise-chamfer-sm rise-stair-step flex h-20 flex-col justify-between bg-black p-3.5 text-white"
                    style={{ "--stair-delay": "0ms" } as CSSProperties}
                  >
                    <span className="text-xl font-semibold tabular-nums">{entryBand.toFixed(1)}</span>
                    <span className="text-xs text-[#C9C7D1]">Đầu vào ✓</span>
                  </div>
                  <div
                    className="rise-chamfer-sm rise-stair-step flex h-28 flex-col justify-between bg-[#5538EE] p-3.5 text-white"
                    style={{ "--stair-delay": "70ms" } as CSSProperties}
                  >
                    <span className="text-xl font-semibold tabular-nums">{currentBand.toFixed(1)}</span>
                    <span className="text-xs text-[#ECE9FD]">Đang ở đây</span>
                  </div>
                  <div
                    className="rise-chamfer-sm rise-stair-step flex h-34 flex-col justify-between bg-[#E2E0E8] p-3.5 text-black dark:bg-[#2B2936] dark:text-white"
                    style={{ "--stair-delay": "140ms" } as CSSProperties}
                  >
                    <span className="text-xl font-semibold tabular-nums">{nextStepBand.toFixed(1)}</span>
                    <span className="text-xs text-[#47454F] dark:text-[#C9C7D1]">Chặng kế</span>
                  </div>
                  <div
                    className="rise-chamfer-sm rise-stair-step flex h-40 flex-col justify-between bg-[#ECE9FD] p-3.5 text-black dark:bg-[#22202B] dark:text-white"
                    style={{ "--stair-delay": "210ms" } as CSSProperties}
                  >
                    <span className="text-xl font-semibold tabular-nums">{targetBand.toFixed(1)}</span>
                    <span className="text-xs text-[#3A22C4] dark:text-[#A998FF]">Mục tiêu</span>
                  </div>
                </div>

                {/* Iris Mist Priority-Skill Recommendation + Band Journey Progress Track (Page 7) */}
                <div className="space-y-2.5 rounded-[2px] bg-[#ECE9FD] px-4 py-3 dark:bg-[#5538EE]/20">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#3A22C4] dark:text-[#A998FF]">
                      {prioritySkill && currentBand < targetBand
                        ? `Gợi ý ưu tiên: tập trung luyện thêm ${prioritySkill.label} (band ${prioritySkill.band.toFixed(1)}), kỹ năng đang cách mục tiêu ${targetBand.toFixed(1)} xa nhất.`
                        : currentBand >= targetBand && roundedLatestScore !== null
                          ? `Bạn đã chạm mốc mục tiêu band ${targetBand.toFixed(1)} (bài gần nhất ${roundedLatestScore}%) — duy trì luyện đề để giữ phong độ.`
                          : "Hoàn thành bài tập đầu tiên để hệ thống phân tích điểm mạnh và kỹ năng cần ưu tiên."}
                    </span>
                    <span className="shrink-0 font-semibold text-[#3A22C4] tabular-nums dark:text-[#A998FF]">
                      Tiến độ lộ trình: {bandProgressPercent}%
                    </span>
                  </div>
                  <div className="h-2 w-full bg-[#E2E0E8] dark:bg-[#2B2936]" aria-hidden="true">
                    {bandProgressPercent > 0 ? (
                      <div
                        className="rise-progress-diagonal rise-bar-fill h-full bg-[#5538EE] dark:bg-[#A998FF]"
                        style={{ width: `${bandProgressPercent}%`, "--bar-delay": "260ms" } as CSSProperties}
                      />
                    ) : null}
                  </div>
                </div>
              </section>

              {/* Pure Ink (#000000) Next Lesson Spotlight Card (Page 7) */}
              <section
                aria-label="Buổi học tiếp theo"
                className="lms-card rise-chamfer-ink justify-between gap-5 lg:col-span-4"
              >
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-white">Buổi học tiếp theo</p>
                  {nextLesson ? (
                    <div className="space-y-1.5">
                      <p className="text-[40px] leading-[48px] font-light tracking-[-0.03em] text-white tabular-nums">
                        {nextLessonStartIso && !Number.isNaN(Date.parse(nextLessonStartIso))
                          ? formatVnTime(nextLessonStartIso)
                          : "Sắp mở"}
                      </p>
                      <p className="text-sm font-medium text-[#ECE9FD]">
                        {nextLessonStartIso && !Number.isNaN(Date.parse(nextLessonStartIso))
                          ? `${formatVnDate(nextLessonStartIso)} · `
                          : ""}
                        {nextLesson.title}
                      </p>
                      <p className="text-xs text-[#C9C7D1]">
                        {nextLesson.teacherName ? `Giáo viên: ${nextLesson.teacherName}` : "Lớp học trực tuyến RISE IELTS"}
                        {nextLesson.courseTitle ? ` · ${nextLesson.courseTitle}` : ""}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-2xl font-light text-white">Chưa có lịch mới</p>
                      <p className="text-xs text-[#C9C7D1]">
                        Kiểm tra lịch tuần hoặc luyện đề CBT trong lúc chờ buổi học tiếp theo.
                      </p>
                    </div>
                  )}
                </div>

                {nextLessonSafeMeetUrl ? (
                  <a
                    href={nextLessonSafeMeetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium no-underline"
                  >
                    <span>Vào lớp Google Meet</span>
                    <ExternalLink className="h-4 w-4" aria-hidden={true} />
                  </a>
                ) : (
                  <Link
                    href="/student/calendar"
                    className="rise-chamfer-btn rise-chamfer-btn--white inline-flex min-h-[44px] w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium no-underline"
                  >
                    <span>Xem lịch học</span>
                    <ArrowRight className="h-4 w-4" aria-hidden={true} />
                  </Link>
                )}
              </section>
            </div>

            {overdueTodayCount > 0 || data.activePenaltiesCount > 0 ? (
              <div
                role="alert"
                className="lms-card flex flex-col gap-3 border-l-4 border-[#B3261E] bg-[#FCE9E7] px-5 py-4 text-black sm:flex-row sm:items-center sm:justify-between dark:border-[#FF9389] dark:bg-[#B3261E]/25 dark:text-white"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#B3261E] dark:text-[#FF9389]"
                    aria-hidden={true}
                  />
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold text-[#B3261E] dark:text-[#FF9389]">
                      Cảnh báo hạn nộp &amp; kỷ luật học tập
                    </p>
                    <p className="text-xs text-[#47454F] dark:text-[#C9C7D1]">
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

            {/* 4 KPI Strip — Flat White 16px-chamfered cards */}
            <section aria-label="Chỉ số học tập chính" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <article className="lms-card lms-card-interactive justify-between gap-2 p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                  <span>Bài tập hôm nay</span>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
                </div>
                <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums">
                  <AnimatedCount value={data.todayExercises.length} suffix=" bài" />
                </p>
                <Link
                  href="/student/assignments"
                  className="rise-link inline-flex w-fit max-w-full items-center gap-1 text-xs font-medium text-[#5538EE] dark:text-[#A998FF]"
                >
                  <span className="truncate">Mở danh sách bài tập</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                </Link>
              </article>

              <article className="lms-card lms-card-interactive justify-between gap-2 p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                  <span>Hạn mức gia hạn</span>
                  <Clock className="h-4 w-4 shrink-0 text-[#47454F] dark:text-[#C9C7D1]" aria-hidden={true} />
                </div>
                <p className="text-2xl leading-[38px] font-semibold tracking-[-0.01em] tabular-nums">
                  <AnimatedCount
                    prefix="Còn "
                    value={remainingExtensions}
                    suffix={` / ${data.maxExtensionsPerMonth} lượt`}
                  />
                </p>
                <Link
                  href="/student/extensions"
                  className="rise-link inline-flex w-fit max-w-full items-center gap-1 text-xs font-medium text-[#47454F] hover:text-[#5538EE] dark:text-[#C9C7D1] dark:hover:text-[#A998FF]"
                >
                  <span className="truncate">Đã dùng {data.extensionsUsedThisMonth} lượt trong tháng</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                </Link>
              </article>

              <article className="lms-card lms-card-interactive justify-between gap-2 p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                  <span>Điểm phạt hiệu lực</span>
                  <ShieldAlert
                    className={`h-4 w-4 shrink-0 ${
                      data.activePenaltiesCount > 0
                        ? "text-[#B3261E] dark:text-[#FF9389]"
                        : "text-[#47454F] dark:text-[#C9C7D1]"
                    }`}
                    aria-hidden={true}
                  />
                </div>
                <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums">
                  <AnimatedCount value={data.activePenaltiesCount} />
                </p>
                <Link
                  href="/student/penalties"
                  className="rise-link inline-flex w-fit max-w-full items-center gap-1 text-xs font-medium text-[#47454F] hover:text-[#5538EE] dark:text-[#C9C7D1] dark:hover:text-[#A998FF]"
                >
                  <span className="truncate">Xem lịch sử điểm phạt</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                </Link>
              </article>

              <article className="lms-card lms-card-interactive justify-between gap-2 p-5">
                <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
                  <span>Thông báo chưa đọc</span>
                  <Bell className="h-4 w-4 shrink-0 text-[#47454F] dark:text-[#C9C7D1]" aria-hidden={true} />
                </div>
                <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums">
                  <AnimatedCount value={data.unreadNotificationsCount} />
                </p>
                <Link
                  href="/student/notifications"
                  className="rise-link inline-flex w-fit max-w-full items-center gap-1 text-xs font-medium text-[#47454F] hover:text-[#5538EE] dark:text-[#C9C7D1] dark:hover:text-[#A998FF]"
                >
                  <span className="truncate">Đi tới hộp thông báo</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                </Link>
              </article>
            </section>

            {/* Study Streak Heatmap — Rise Iris Brand 2.0 */}
            <StudyStreakHeatmap
              todayKey={todayKey}
              milestoneDateKeys={milestoneDateKeys}
              hasCompletedToday={completedTodayCount > 0}
              continueHref={primaryActionHref}
            />

            {/* Row 2: Today's Tasks + Skill Band Bars & Recent Scores */}
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-7">
                <section aria-labelledby="today-exercises-heading" className="space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-[#E2E0E8] pb-2.5 dark:border-[#2B2936]">
                    <h2 id="today-exercises-heading" className="text-xl leading-[30px] font-semibold tracking-[-0.01em]">
                      Việc cần làm hôm nay
                    </h2>
                    <Link
                      href="/student/assignments"
                      className="rise-link text-xs font-medium text-[#5538EE] dark:text-[#A998FF]"
                    >
                      Xem tất cả →
                    </Link>
                  </div>
                  {data.todayExercises.length === 0 ? (
                    <div className="lms-card text-sm text-[#47454F] dark:text-[#C9C7D1]">
                      Không có bài tập nào được giao trong ngày hôm nay.
                    </div>
                  ) : (
                    <div className="space-y-4">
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

                <section aria-labelledby="upcoming-lessons-heading" className="space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-[#E2E0E8] pb-2.5 dark:border-[#2B2936]">
                    <h2
                      id="upcoming-lessons-heading"
                      className="flex items-center gap-2 text-xl leading-[30px] font-semibold tracking-[-0.01em]"
                    >
                      <CalendarDays className="h-5 w-5 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
                      Buổi học trực tuyến sắp tới
                    </h2>
                    <Link
                      href="/student/calendar"
                      className="rise-link text-xs font-medium text-[#5538EE] dark:text-[#A998FF]"
                    >
                      Mở lịch học →
                    </Link>
                  </div>
                  {data.upcomingLessons.length === 0 ? (
                    <div className="lms-card text-sm text-[#47454F] dark:text-[#C9C7D1]">
                      Chưa có buổi học nào sắp diễn ra.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {data.upcomingLessons.slice(0, 3).map((lesson) => (
                        <LessonCard key={lesson.id} lesson={lesson} />
                      ))}
                    </div>
                  )}
                </section>
              </div>

              <div className="space-y-6 lg:col-span-5">
                {/* Skill Band Bar Card (Page 7): Scale 0-9, Rise Iris marks the priority skill */}
                <section aria-labelledby="skill-bands-heading" className="lms-card gap-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2
                      id="skill-bands-heading"
                      className="text-xl leading-[30px] font-semibold tracking-[-0.01em]"
                    >
                      Band theo kỹ năng, mục tiêu {targetBand.toFixed(1)}
                    </h2>
                  </div>

                  <div className="space-y-3.5">
                    {skillBands.map((row, idx) => (
                      <div key={row.label} className="grid grid-cols-[100px_1fr_36px] items-center gap-3 text-sm">
                        <span className="font-medium text-[#47454F] dark:text-[#C9C7D1]">
                          {row.label}
                        </span>
                        <div className="h-2 w-full bg-[#E2E0E8] dark:bg-[#2B2936]">
                          <div
                            className={`rise-bar-fill h-full ${row.isPriority
                              ? "rise-progress-diagonal bg-[#5538EE] dark:bg-[#A998FF]"
                              : "bg-black dark:bg-white"
                              }`}
                            style={{
                              width: `${Math.min(100, Math.round((row.band / 9) * 100))}%`,
                              "--bar-delay": `${100 + idx * 65}ms`,
                            } as CSSProperties}
                          />
                        </div>
                        <span
                          className={`text-right font-semibold tabular-nums ${row.isPriority ? "text-[#5538EE] dark:text-[#A998FF]" : "text-black dark:text-white"
                            }`}
                        >
                          {row.band.toFixed(1)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section aria-labelledby="recent-scores-heading" className="space-y-3">
                  <div className="border-b border-[#E2E0E8] pb-2.5 dark:border-[#2B2936]">
                    <h2
                      id="recent-scores-heading"
                      className="flex items-center gap-2 text-xl leading-[30px] font-semibold tracking-[-0.01em]"
                    >
                      <Award className="h-5 w-5 text-[#5538EE] dark:text-[#A998FF]" aria-hidden={true} />
                      Điểm gần đây
                    </h2>
                  </div>
                  {!data.recentScores || data.recentScores.length === 0 ? (
                    <div className="lms-card text-sm text-[#47454F] dark:text-[#C9C7D1]">
                      Chưa có bài nộp nào được chấm điểm.
                    </div>
                  ) : (
                    <ul className="space-y-3.5">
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
                            className="lms-card gap-2 p-5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 space-y-1">
                                <span className="inline-flex rounded-[2px] bg-[#ECE9FD] px-2 py-0.5 text-[11px] font-semibold text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]">
                                  {getExerciseTypeLabel(scoreItem.exerciseType).toUpperCase()}
                                </span>
                                <p className="truncate text-sm font-semibold text-black dark:text-white">
                                  {scoreItem.title}
                                </p>
                              </div>
                              <span
                                className={`rounded-[2px] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${isItemPassed
                                  ? "bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6]"
                                  : "bg-[#FBF0D9] text-[#855400] dark:bg-[#855400]/28 dark:text-[#F2BD55]"
                                  }`}
                              >
                                {scoreItem.score}%
                              </span>
                            </div>
                            <p className="text-xs text-[#47454F] dark:text-[#C9C7D1]">
                              {isItemPassed
                                ? `Đạt ngưỡng >= ${scoreThreshold}% · Đã mở đáp án chi tiết`
                                : `Còn cách ngưỡng mở khóa ${Math.max(1, scoreThreshold - scoreItem.score)}% · Luyện lại ngay`}
                            </p>
                            {isItemPassed ? (
                              <div className="flex items-center gap-3 pt-0.5">
                                <Link
                                  href={`/student/assignments/${scoreItem.studentAssignmentId}/review`}
                                  className="text-xs font-medium text-[#5538EE] underline-offset-4 hover:underline dark:text-[#A998FF]"
                                >
                                  Xem đáp án &amp; sửa lỗi →
                                </Link>
                                <Link
                                  href={`/student/assignments/${scoreItem.studentAssignmentId}`}
                                  className="text-xs font-medium text-[#47454F] underline-offset-4 hover:text-black hover:underline dark:text-[#C9C7D1] dark:hover:text-white"
                                >
                                  Làm lại bài tập
                                </Link>
                              </div>
                            ) : (
                              <Link
                                href={`/student/assignments/${scoreItem.studentAssignmentId}`}
                                className="text-xs font-medium text-[#5538EE] underline-offset-4 hover:underline dark:text-[#A998FF]"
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
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}
