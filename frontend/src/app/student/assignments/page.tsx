"use client";

import { getDailyGoalHref } from "@/lib/student/goal-link";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Headphones,
  Languages,
  Lock,
  RotateCcw,
} from "lucide-react";
import { AssignmentCard } from "@/components/student/assignment-card";
import {
  buttonVariants,
  MetaTag,
  PageHeader,
  Pagination,
  QueryState,
  StatusBadge,
  TabPanel,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { assignmentsApi, dailyGoalsApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import {
  PASS_SCORE_THRESHOLD,
  getExerciseTypeLabel,
  type AssignmentFilterTab,
  type DailyGoalStudentTodayItem,
  type StudentAssignmentSummary,
} from "@/lib/api/types";
import { canAttemptAssignment } from "@/lib/student/assignment-access";
import { useNowMs } from "@/lib/time/use-now";
import { formatDateKeyVi, formatVnDateTime, formatVnTime, getZonedDateParts } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

const FILTERS: readonly TabItem<AssignmentFilterTab>[] = [
  { id: "all", label: "Tất cả" },
  { id: "today", label: "Hôm nay" },
  { id: "open", label: "Đang mở" },
  { id: "upcoming", label: "Sắp mở" },
  { id: "passed", label: "Đã đạt" },
  { id: "failed", label: "Cần làm lại" },
  { id: "overdue", label: "Quá hạn" },
];

function isPassedOrDone(item: StudentAssignmentSummary): boolean {
  return Boolean(
    item.passed ||
      item.answerReviewUnlocked ||
      item.status === "passed" ||
      item.status === "completed" ||
      item.status === "excused",
  );
}

function isPreOpen(item: StudentAssignmentSummary, nowMs: number): boolean {
  const openAtMs = Date.parse(item.openAt);
  return !Number.isNaN(openAtMs) && openAtMs > nowMs;
}

function isOverdueOpen(item: StudentAssignmentSummary, nowMs: number): boolean {
  if (isPassedOrDone(item) || isPreOpen(item, nowMs)) return false;
  const dueAtMs = Date.parse(item.effectiveDueAt);
  return item.status === "overdue" || (!Number.isNaN(dueAtMs) && nowMs >= dueAtMs);
}



function getDailyGoalBadge(goal: DailyGoalStudentTodayItem): {
  tag: string;
  unit: string;
  isDictation: boolean;
} {
  const isDictation =
    goal.type === "DICTATION" || (!goal.type && goal.skill === "listening");
  return isDictation
    ? { tag: "[Chép]", unit: "câu", isDictation: true }
    : { tag: "[Dịch]", unit: "đoạn", isDictation: false };
}

function getTodayCta(item: StudentAssignmentSummary, nowMs: number): {
  label: string;
  href: string;
  variant: "primary" | "secondary" | "soft";
} | null {
  if (isPassedOrDone(item)) {
    return {
      label: "Xem kết quả",
      href: `/student/assignments/${encodeURIComponent(item.studentAssignmentId)}/review`,
      variant: "secondary",
    };
  }
  if (!canAttemptAssignment(item, nowMs)) {
    return null;
  }
  if (item.status === "in_progress") {
    return {
      label: "Làm tiếp",
      href: `/student/assignments/${encodeURIComponent(item.studentAssignmentId)}`,
      variant: "primary",
    };
  }
  if (item.attemptsCount > 0) {
    return {
      label: "Làm lại",
      href: `/student/assignments/${encodeURIComponent(item.studentAssignmentId)}`,
      variant: "soft",
    };
  }
  return {
    label: "Làm bài",
    href: `/student/assignments/${encodeURIComponent(item.studentAssignmentId)}`,
    variant: "primary",
  };
}

export default function StudentAssignmentsPage() {
  const tabsPrefix = useId();
  const [activeTab, setActiveTab] = useState<AssignmentFilterTab>("all");
  const [page, setPage] = useState(1);
  const [pastExpanded, setPastExpanded] = useState(false);
  const nowMs = useNowMs(60_000);
  const todayKey = getZonedDateParts(nowMs).dateKey;

  const isOverview = activeTab === "all";
  const pageLimit = isOverview ? 100 : 20;

  const assignmentsQuery = useQuery({
    queryKey: studentKeys.assignments(activeTab, "all", page),
    queryFn: async () => {
      const first = await assignmentsApi.listMine({
        tab: activeTab,
        page,
        limit: pageLimit,
      });
      if (!isOverview || first.totalPages <= 1) {
        return first;
      }
      const allItems = [...first.items];
      for (let nextPage = 2; nextPage <= first.totalPages; nextPage++) {
        const next = await assignmentsApi.listMine({
          tab: activeTab,
          page: nextPage,
          limit: pageLimit,
        });
        allItems.push(...next.items);
      }
      return {
        ...first,
        items: allItems,
      };
    },
    refetchInterval: 60_000,
  });

  const dailyGoalsQuery = useQuery({
    queryKey: ["student", "daily-goals", "today"],
    queryFn: () => dailyGoalsApi.getStudentToday(),
    refetchInterval: 60_000,
  });

  const { items = [], counts, total = 0, totalPages = 0 } = assignmentsQuery.data ?? {};
  const todayGoals = useMemo(() => dailyGoalsQuery.data ?? [], [dailyGoalsQuery.data]);
  const tabItems = FILTERS.map((tab) => ({ ...tab, count: counts?.[tab.id] }));

  const grouped = useMemo(() => {
    const todayItems: StudentAssignmentSummary[] = [];
    const overdueItems: StudentAssignmentSummary[] = [];
    const upcomingMap = new Map<string, StudentAssignmentSummary[]>();
    const pastItems: StudentAssignmentSummary[] = [];

    for (const item of items) {
      if (isPreOpen(item, nowMs)) {
        const list = upcomingMap.get(item.assignedDate) ?? [];
        list.push(item);
        upcomingMap.set(item.assignedDate, list);
        continue;
      }
      if (isOverdueOpen(item, nowMs)) {
        overdueItems.push(item);
        continue;
      }
      if (
        item.assignedDate === todayKey ||
        (item.assignedDate < todayKey && !isPassedOrDone(item))
      ) {
        todayItems.push(item);
        continue;
      }
      if (item.assignedDate > todayKey && !isPassedOrDone(item)) {
        const list = upcomingMap.get(item.assignedDate) ?? [];
        list.push(item);
        upcomingMap.set(item.assignedDate, list);
        continue;
      }
      pastItems.push(item);
    }

    todayItems.sort((a, b) => Date.parse(a.effectiveDueAt) - Date.parse(b.effectiveDueAt));
    overdueItems.sort((a, b) => Date.parse(a.effectiveDueAt) - Date.parse(b.effectiveDueAt));
    pastItems.sort((a, b) => b.assignedDate.localeCompare(a.assignedDate));

    const upcomingGroups = Array.from(upcomingMap.entries())
      .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
      .map(([dateKey, groupItems]) => ({
        dateKey,
        items: groupItems.sort((a, b) => Date.parse(a.openAt) - Date.parse(b.openAt)),
      }));

    return { todayItems, overdueItems, upcomingGroups, pastItems };
  }, [items, nowMs, todayKey]);

  const completedHomeworkCount = grouped.todayItems.filter(isPassedOrDone).length;
  const completedGoalsCount = todayGoals.filter(
    (goal) => goal.completed || Boolean(goal.waivedToday),
  ).length;
  const totalTodayUnits = grouped.todayItems.length + todayGoals.length;
  const completedTodayUnits = completedHomeworkCount + completedGoalsCount;
  const remainingTodayUnits = Math.max(0, totalTodayUnits - completedTodayUnits);

  const segmentStates = useMemo(() => {
    const homeworkStates = grouped.todayItems.map((item) => isPassedOrDone(item));
    const goalStates = todayGoals.map((goal) => goal.completed || Boolean(goal.waivedToday));
    return [...homeworkStates, ...goalStates];
  }, [grouped.todayItems, todayGoals]);

  const heroTitle =
    totalTodayUnits === 0
      ? "Hôm nay chưa có bài tập mới."
      : remainingTodayUnits === 0
        ? "Bạn đã hoàn thành hết bài tập hôm nay."
        : `Hôm nay còn ${remainingTodayUnits} bài tập.`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bài tập"
        actions={
          <details className="student-filters">
            <summary className="cursor-pointer text-sm font-semibold text-[var(--accent-primary)] hover:underline">Lọc bài tập</summary>
            <Toolbar
              tabs={
                <Tabs
                  idPrefix={tabsPrefix}
                  ariaLabel="Lọc danh sách bài tập"
                  items={tabItems}
                  value={activeTab}
                  onChange={(tab) => {
                    setActiveTab(tab);
                    setPage(1);
                  }}
                />
              }
            />
          </details>
        }
      />

      <TabPanel idPrefix={tabsPrefix} value={activeTab} activeValue={activeTab}>
        <QueryState
          isLoading={assignmentsQuery.isLoading || (isOverview && dailyGoalsQuery.isLoading)}
          isError={assignmentsQuery.isError || (isOverview && dailyGoalsQuery.isError)}
          error={assignmentsQuery.error ?? (isOverview ? dailyGoalsQuery.error : null)}
          isEmpty={!isOverview && items.length === 0}
          onRetry={() => {
            void assignmentsQuery.refetch();
            void dailyGoalsQuery.refetch();
          }}
          loadingLabel="Đang tải danh sách bài tập..."
          emptyTitle="Không có bài tập trong mục này"
          emptyDescription="Bạn có thể chuyển sang tab khác để kiểm tra bài tập đã mở hoặc lịch sắp tới."
        >
          {isOverview ? (
            <div className="space-y-6">
              {/* Hero Card: Bài tập hôm nay */}
              <section
                aria-labelledby="today-homework-heading"
                className="rise-chamfer-32 relative rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-[var(--text-primary)] sm:p-7"
              >
                <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[var(--accent-primary)]">
                      Bài tập hôm nay · {formatDateKeyVi(todayKey)}
                    </p>
                    <h2
                      id="today-homework-heading"
                      className="text-[24px] leading-[32px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[28px] sm:leading-[36px]"
                    >
                      {heroTitle}
                    </h2>
                  </div>

                  <Link
                    href="/student/extensions"
                    className={buttonVariants({ variant: "secondary", size: "sm" })}
                  >
                    <CalendarClock className="h-4 w-4" aria-hidden={true} />
                    Xin gia hạn cả ngày
                  </Link>
                </div>

                {/* Lilac Mục tiêu hôm nay Banner */}
                <div className="rise-chamfer-16 mt-5 space-y-3 bg-[var(--surface-muted)] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--accent-primary)]">Mục tiêu hôm nay</p>
                      <p className="mt-1 text-lg font-semibold">{remainingTodayUnits ? `Hoàn thành thêm ${remainingTodayUnits} nhiệm vụ theo hạn bên dưới.` : totalTodayUnits ? "Bạn đã hoàn thành mục tiêu hôm nay." : "Chưa có nhiệm vụ hôm nay."}</p>
                    </div>
                    <span className="text-lg font-semibold tabular-nums text-[var(--accent-primary)]">
                      {completedTodayUnits}/{totalTodayUnits} đã hoàn thành
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-label="Tiến độ hoàn thành bài tập và mục tiêu hôm nay"
                    aria-valuemin={0}
                    aria-valuemax={Math.max(1, totalTodayUnits)}
                    aria-valuenow={completedTodayUnits}
                    className="flex gap-1.5"
                  >
                    {segmentStates.length > 0 ? (
                      segmentStates.map((done, idx) => (
                        <span
                          key={idx}
                          className={cn(
                            "h-2.5 flex-1 rounded-none transition-colors",
                            done
                              ? "bg-[var(--brand-primary)]"
                              : "bg-[var(--surface-card)] border border-[var(--border-input)]",
                          )}
                        />
                      ))
                    ) : (
                      <span className="h-2.5 w-full rounded-none border border-[var(--border-input)] bg-[var(--surface-card)]" />
                    )}
                  </div>

                  {todayGoals.length > 0 ? (
                    <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] pt-1">
                      {todayGoals.map((goal) => {
                        const meta = getDailyGoalBadge(goal);
                        const done = goal.completed || Boolean(goal.waivedToday);
                        const progress = goal.progressValue ?? 0;
                        const target = goal.dailyTargetCount ?? goal.targetValue ?? 1;
                        const Icon = meta.isDictation ? Headphones : Languages;
                        return (
                          <li
                            key={goal.id}
                            className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                aria-hidden={true}
                                className={cn(
                                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-none border",
                                  done
                                    ? "border-[var(--semantic-pass)] bg-[var(--semantic-pass)] text-[var(--surface-card)]"
                                    : "border-[var(--border-strong)] bg-[var(--surface-card)]",
                                )}
                              >
                                {done ? <Check className="h-3.5 w-3.5" /> : null}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-none bg-[var(--surface-card)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-primary)]">
                                <Icon className="h-3 w-3" aria-hidden={true} />
                                {meta.tag}
                              </span>
                              <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                                {goal.title}
                              </span>
                              {goal.waivedToday ? (
                                <MetaTag variant="warning">Đã miễn hôm nay</MetaTag>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 items-center gap-3 pl-7 sm:pl-0">
                              <span className="text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
                                {progress}/{target} {meta.unit}
                              </span>
                              <Link
                                href={getDailyGoalHref(goal)}
                                className={buttonVariants({ variant: "ghost", size: "sm", className: "min-h-8 px-2.5" })}
                              >
                                {done ? "Xem lại" : "Thực hiện"}
                              </Link>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>

                {/* Today's homework checklist */}
                {grouped.todayItems.length > 0 ? (
                  <ul className="mt-5 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                    {grouped.todayItems.map((item) => {
                      const done = isPassedOrDone(item);
                      const threshold = item.passThreshold ?? PASS_SCORE_THRESHOLD;
                      const cta = getTodayCta(item, nowMs);
                      return (
                        <li
                          key={item.studentAssignmentId}
                          className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <span
                              aria-hidden={true}
                              className={cn(
                                "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-none border",
                                done
                                  ? "border-[var(--semantic-pass)] bg-[var(--semantic-pass)] text-[var(--surface-card)]"
                                  : "border-[var(--border-strong)] bg-[var(--surface-card)]",
                              )}
                            >
                              {done ? <Check className="h-3.5 w-3.5" /> : null}
                            </span>

                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p
                                  className={cn(
                                    "text-sm font-semibold",
                                    done
                                      ? "text-[var(--text-secondary)]"
                                      : "text-[var(--text-primary)]",
                                  )}
                                >
                                  {item.title}
                                </p>
                                <StatusBadge
                                  status={done ? "passed" : item.status}
                                  labelOverride={
                                    !done && item.status === "not_started"
                                      ? "Đang mở"
                                      : undefined
                                  }
                                />
                              </div>

                              <p className="text-xs text-[var(--text-secondary)]">
                                {getExerciseTypeLabel(item.exerciseType)} · Yêu cầu &ge;{" "}
                                {threshold}% · {item.courseTitle}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-3 pl-8 sm:pl-0">
                            <div className="text-left text-xs tabular-nums sm:text-right">
                              {item.bestScore != null ? (
                                <p className="font-semibold text-[var(--text-primary)]">
                                  Điểm cao nhất: {item.bestScore}%
                                </p>
                              ) : null}
                              <p className="text-[var(--text-muted)]">
                                <strong className="block text-2xl font-semibold text-[var(--text-primary)]">{formatVnTime(item.effectiveDueAt)}</strong>
                                Hạn {formatDateKeyVi(getZonedDateParts(item.effectiveDueAt).dateKey)}
                              </p>
                            </div>

                            {cta ? (
                              <Link
                                href={cta.href}
                                className={buttonVariants({ variant: cta.variant === "soft" ? "secondary" : cta.variant, size: "sm" })}
                              >
                                {cta.label}
                              </Link>
                            ) : (
                              <span className="text-xs text-[var(--text-muted)]">
                                Không còn lượt
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : todayGoals.length === 0 ? (
                  <p className="mt-4 text-sm text-[var(--text-secondary)]">
                    Không có bài tập bắt buộc nào được giao trong ngày hôm nay.
                  </p>
                ) : null}
              </section>

              {/* Quá hạn (Cách A — still retryable) */}
              {grouped.overdueItems.length > 0 ? (
                <section
                  aria-labelledby="overdue-homework-heading"
                  className="student-panel space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="overdue-homework-heading"
                      className="flex items-center gap-2 text-[18px] font-semibold text-[var(--text-primary)]"
                    >
                      <AlertTriangle
                        className="h-4 w-4 text-[var(--semantic-error)]"
                        aria-hidden={true}
                      />
                      <span>
                        Quá hạn ({grouped.overdueItems.length})
                      </span>
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {grouped.overdueItems.every((item) => canAttemptAssignment(item, nowMs)) ? "· vẫn làm lại được" : null}
                      </span>
                    </h2>
                  </div>

                  <div className="divide-y divide-[var(--border-subtle)] rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-error)] bg-[var(--surface-card)]">
                    {grouped.overdueItems.map((item) => {
                      const canRetry = canAttemptAssignment(item, nowMs);
                      const threshold = item.passThreshold ?? PASS_SCORE_THRESHOLD;
                      return (
                        <div
                          key={item.studentAssignmentId}
                          className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-[var(--text-primary)]">
                                {item.title}
                              </p>
                              <MetaTag variant="danger">Quá hạn</MetaTag>
                              {item.penaltyApplied ? (
                                <MetaTag variant="danger">Có điểm phạt</MetaTag>
                              ) : null}
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {getExerciseTypeLabel(item.exerciseType)} · Yêu cầu &ge;{" "}
                              {threshold}% · Hạn nộp: {formatVnDateTime(item.effectiveDueAt)}
                              {item.bestScore != null ? ` · Cao nhất: ${item.bestScore}%` : ""}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {canRetry ? (
                              <Link
                                href={`/student/assignments/${encodeURIComponent(item.studentAssignmentId)}`}
                                className={buttonVariants({ variant: "soft", size: "sm" })}
                              >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
                                Làm lại
                              </Link>
                            ) : (
                              <span className="text-xs text-[var(--text-muted)]">
                                Không còn lượt làm bài
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* Sắp tới grouped by date */}
              <section
                aria-labelledby="upcoming-homework-heading"
                className="student-panel space-y-3"
              >
                <h2
                  id="upcoming-homework-heading"
                  className="flex items-center gap-2 text-[18px] font-semibold text-[var(--text-primary)]"
                >
                  <Clock className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden={true} />
                  <span>Sắp tới</span>
                </h2>

                {grouped.upcomingGroups.length === 0 ? (
                  <div className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-4 text-sm text-[var(--text-secondary)]">
                    Chưa có bài tập nào được lên lịch cho các ngày tới.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {grouped.upcomingGroups.map(({ dateKey, items: groupItems }) => (
                      <div
                        key={dateKey}
                        className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)]"
                      >
                        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-page)] px-4 py-2">
                          <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatDateKeyVi(dateKey)}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            {groupItems.length} bài tập
                          </span>
                        </div>
                        <ul className="divide-y divide-[var(--border-subtle)]">
                          {groupItems.map((item) => {
                            const locked = isPreOpen(item, nowMs);
                            const cta = !locked ? getTodayCta(item, nowMs) : null;
                            return (
                              <li
                                key={item.studentAssignmentId}
                                className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                                      {item.title}
                                    </p>
                                    <MetaTag variant="neutral">
                                      {getExerciseTypeLabel(item.exerciseType)}
                                    </MetaTag>
                                  </div>
                                  <p className="text-xs tabular-nums text-[var(--text-secondary)]">
                                    Mở {formatVnDateTime(item.openAt)} · Hạn{" "}
                                    {formatVnDateTime(item.effectiveDueAt)}
                                  </p>
                                </div>

                                <div className="shrink-0">
                                  {locked ? (
                                    <span className="inline-flex items-center gap-1.5 rounded-none border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]">
                                      <Lock className="h-3.5 w-3.5" aria-hidden={true} />
                                      Chưa mở
                                    </span>
                                  ) : cta ? (
                                    <Link
                                      href={cta.href}
                                      className={buttonVariants({ variant: cta.variant, size: "sm" })}
                                    >
                                      {cta.label}
                                    </Link>
                                  ) : null}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Collapsible Bài các ngày trước (N) */}
              {grouped.pastItems.length > 0 ? (
                <section className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-card)]">
                  <button
                    type="button"
                    aria-expanded={pastExpanded}
                    aria-controls="past-homework-list"
                    onClick={() => setPastExpanded((prev) => !prev)}
                    className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-page)]"
                  >
                    <span>Bài các ngày trước ({grouped.pastItems.length})</span>
                    {pastExpanded ? (
                      <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden={true} />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden={true} />
                    )}
                  </button>

                  {pastExpanded ? (
                    <div
                      id="past-homework-list"
                      className="space-y-3 border-t border-[var(--border-subtle)] p-4"
                    >
                      {grouped.pastItems.map((item) => (
                        <AssignmentCard key={item.studentAssignmentId} item={item} nowMs={nowMs} />
                      ))}
                    </div>
                  ) : null}
                </section>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {items.map((item) => (
                <AssignmentCard key={item.studentAssignmentId} item={item} nowMs={nowMs} />
              ))}
            </div>
          )}
        </QueryState>

        {!isOverview ? (
          <Pagination
            page={page}
            totalPages={totalPages}
            totalItems={total}
            onPageChange={setPage}
          />
        ) : null}
      </TabPanel>
    </div>
  );
}
