"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Headphones,
  PlayCircle,
  Target,
} from "lucide-react";
import {
  Badge,
  StatusBadge,
  Button,
  buttonVariants,
  FilterToolbar,
  PageHeader,
  QueryState,
  SearchInput,
} from "@/components/ui";
import { dailyGoalsApi, dictationApi } from "@/lib/api/endpoints";
import { dictationKeys } from "@/lib/api/query-keys";
import type { DictationKind, ExamDifficulty } from "@/lib/api/types";
import { cn } from "@/lib/utils/cn";

type LibraryFilter = "ALL" | "COMPLETED_TESTS" | "FULL_TEST" | "SHORT_DRILL";

const DIFFICULTY_LABELS: Record<string, string> = {
  FOUNDATION: "Nền tảng (5.0–5.5)",
  INTERMEDIATE: "Trung cấp (6.0)",
  TARGET_65: "Mục tiêu 6.5",
  TARGET_75_PLUS: "Nâng cao 7.5+",
};

const FILTER_OPTIONS: ReadonlyArray<{ id: LibraryFilter; label: string }> = [
  { id: "ALL", label: "Tất cả" },
  { id: "COMPLETED_TESTS", label: "Từ bài đã làm" },
  { id: "FULL_TEST", label: "Full Test" },
  { id: "SHORT_DRILL", label: "Câu ngắn" },
];

const KIND_LABELS: Record<DictationKind, string> = {
  LISTENING_SECTION: "Listening Section",
  FULL_TEST: "Full Test",
  SHORT_DRILL: "Câu ngắn",
};

function StudentDictationLibraryInner() {
  const searchParams = useSearchParams();
  const sourceTestId = searchParams.get("sourceTestId") || undefined;

  const [filter, setFilter] = useState<LibraryFilter>("ALL");
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<"" | ExamDifficulty>("");
  const [page, setPage] = useState(1);
  const limit = 15;

  const kindParam: DictationKind | undefined =
    filter === "FULL_TEST"
      ? "FULL_TEST"
      : filter === "SHORT_DRILL"
        ? "SHORT_DRILL"
        : undefined;
  const fromCompletedTests = filter === "COMPLETED_TESTS" ? true : undefined;

  const todayGoalsQuery = useQuery({
    queryKey: ["student", "daily-goals", "today"],
    queryFn: () => dailyGoalsApi.getStudentToday(),
  });

  const activeDictationGoals = (todayGoalsQuery.data ?? []).filter(
    (g) => g.type === "DICTATION" && g.status !== "PAUSED" && g.status !== "ARCHIVED",
  );

  const listQuery = useQuery({
    queryKey: dictationKeys.studentList(
      difficulty || undefined,
      search.trim() || undefined,
      page,
      kindParam,
      fromCompletedTests,
      sourceTestId,
    ),
    queryFn: () =>
      dictationApi.list({
        difficulty: difficulty || undefined,
        search: search.trim() || undefined,
        kind: kindParam,
        fromCompletedTests,
        sourceExamTestId: sourceTestId,
        page,
        limit,
      }),
  });

  const data = listQuery.data;
  const items = data?.items ?? [];
  const isAdjustingOutOfBoundsPage = Boolean(
    data && page > Math.max(1, data.totalPages || 1),
  );

  useEffect(() => {
    if (!data) return;
    const maxValidPage = Math.max(1, data.totalPages || 1);
    if (page <= maxValidPage) return;
    const timer = window.setTimeout(() => {
      setPage(maxValidPage);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [data, page]);



  return (
    <div className="space-y-6">
      <PageHeader
        title="Nghe chép"
        description="Chọn một bài để chép. Câu chỉ được tính khi chép đúng toàn bộ. Bài xong khi đúng từ 80% số câu."
      />

      {activeDictationGoals.map(activeDictationGoal => {
        const goalProgress = activeDictationGoal.progressValue ?? 0;
        const goalTarget = activeDictationGoal.targetValue ?? activeDictationGoal.dailyTargetCount;
        const goalHref = activeDictationGoal.dictationExerciseId
          ? `/student/dictation/${encodeURIComponent(activeDictationGoal.dictationExerciseId)}` : "/student/dictation";
        return (
          <section key={activeDictationGoal.id} aria-label="Mục tiêu hôm nay" data-testid="dictation-today-goal-card"
            className="rise-lesson rise-chamfer-32 flex flex-wrap items-center gap-6 overflow-hidden bg-[var(--sidebar-bg)] text-white">
            <div className="min-w-0 flex-[2_1_280px]">
              <p className="flex items-center gap-2 text-sm font-semibold text-[#B3A6FF]"><Target className="size-4" aria-hidden />Mục tiêu hôm nay · Thầy cô giao</p>
              <h2 className="mt-2 text-2xl font-semibold">{activeDictationGoal.title}</h2>
              <p className="mt-2 text-sm">{goalTarget} câu mỗi ngày · Hạn 23:59{activeDictationGoal.waivedToday ? " · Đã xin hoãn" : activeDictationGoal.completed ? " · Đã xong" : activeDictationGoal.penaltyOnMiss ? " · Chưa đủ sẽ nhận 1 điểm phạt" : ""}</p>
            </div>
            <div className="min-w-40 flex-1">
              <p className="mb-2 text-sm"><strong className="text-4xl font-semibold">{goalProgress}/{goalTarget}</strong> câu đúng hôm nay</p>
              <progress aria-label={activeDictationGoal.title} value={goalProgress} max={goalTarget} />
            </div>
            <div><Link href={goalHref} className="rise-chamfer-8 inline-flex min-h-12 items-center bg-white px-7 font-semibold text-black hover:underline">
              {activeDictationGoal.completed ? "Xem lại" : "Chép tiếp"}
            </Link></div>
          </section>
        );
      })}

      <section className="student-panel space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-semibold">Kho nghe chép</h2>
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setFilter(opt.id);
                setPage(1);
              }}
              className={cn(
                "rounded-none border px-3.5 py-2 text-xs font-semibold transition-colors",
                active
                  ? "border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--surface-card)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]",
              )}
            >
              {opt.label}
            </button>
          );
        })}
        {sourceTestId && (
          <Link
            href="/student/dictation"
            className="ml-auto text-xs font-semibold text-[var(--semantic-info)] hover:underline"
          >
            Bỏ lọc theo đề Listening
          </Link>
        )}
      </div>

      <details className="student-filters">
        <summary className="cursor-pointer text-sm text-[var(--accent-primary)]">Tìm kiếm và lọc theo trình độ</summary>
      <FilterToolbar>
        <SearchInput
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          placeholder="Tìm bài nghe chép chính tả theo tiêu đề, chủ đề..."
          className="sm:w-72"
        />
        <select
          aria-label="Lọc theo trình độ"
          value={difficulty}
          onChange={(e) => {
            setDifficulty(e.target.value as "" | ExamDifficulty);
            setPage(1);
          }}
          className="lms-input w-full sm:w-48"
        >
          <option value="">Mọi trình độ</option>
          <option value="FOUNDATION">Nền tảng (5.0–5.5)</option>
          <option value="INTERMEDIATE">Trung cấp (6.0)</option>
          <option value="TARGET_65">Mục tiêu 6.5</option>
          <option value="TARGET_75_PLUS">Nâng cao 7.5+</option>
        </select>
      </FilterToolbar>
      </details>

      <QueryState
        isLoading={listQuery.isLoading || isAdjustingOutOfBoundsPage}
        isError={listQuery.isError}
        error={listQuery.error}
        isEmpty={!isAdjustingOutOfBoundsPage && items.length === 0}
        emptyTitle="Chưa có bài nghe chép chính tả nào"
        emptyDescription="Thử bỏ bộ lọc tìm kiếm hoặc quay lại sau khi Giảng viên xuất bản bài luyện mới."
        onRetry={() => void listQuery.refetch()}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-xs font-semibold tracking-[0.04em] text-[var(--text-secondary)] uppercase">
                <th className="px-4 py-3">Bài</th>
                <th className="px-4 py-3 text-right">Số câu</th>
                <th className="px-4 py-3 text-right">Đã chép đúng</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {items.map((item) => {
                const prog = item.progress;
                const completedCount = prog?.completedCount ?? 0;
                const incompleteCount = prog?.incompleteCount ?? 0;
                const total = item.sentenceCount;
                const pct = total > 0 ? Math.round((completedCount / total) * 100) : 0;
                const isCompleted = Boolean(prog?.isCompleted);
                const hasIncomplete = !isCompleted && incompleteCount > 0;
                const href = `/student/dictation/${encodeURIComponent(item.id)}`;
                const kind = item.kind ?? "LISTENING_SECTION";

                return (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-[var(--surface-subtle)]/60"
                  >
                    <td className="px-4 py-3.5 align-middle">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-none bg-[var(--semantic-info-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--semantic-info)]">
                            <Headphones className="h-3 w-3" aria-hidden="true" />
                            {KIND_LABELS[kind]}
                          </span>
                          <Badge variant="neutral">
                            {DIFFICULTY_LABELS[item.difficulty] ?? item.difficulty}
                          </Badge>
                        </div>
                        <Link
                          href={href}
                          className="block font-semibold text-[var(--text-primary)] hover:text-[var(--semantic-info)] hover:underline"
                        >
                          {item.title}
                        </Link>
                        {item.subtitle && (
                          <p className="text-xs text-[var(--text-secondary)]">
                            {item.subtitle}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-sm font-medium text-[var(--text-primary)] tabular-nums">
                      {total} câu
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-sm font-medium text-[var(--text-primary)] tabular-nums">
                      {completedCount}/{total}
                      <progress className="mt-2" value={completedCount} max={Math.max(1,total)} aria-label={item.title} aria-valuetext={`${completedCount}/${total} câu (${pct}%)`} />
                    </td>
                    <td className="px-4 py-3.5 align-middle">
                      <StatusBadge
                        status={isCompleted ? "passed" : completedCount || hasIncomplete ? "in_progress" : "not_started"}
                        labelOverride={isCompleted ? "Đã xong" : completedCount || hasIncomplete ? "Đang chép" : "Chưa làm"}
                      />
                      {hasIncomplete && !isCompleted && (
                        <p className="mt-1 text-xs text-[var(--text-muted)]">{incompleteCount} câu bỏ qua/khóa</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right align-middle">
                      <Link
                        href={href}
                        className={buttonVariants({
                          variant:
                            (completedCount > 0 || incompleteCount > 0) && !isCompleted
                              ? "primary"
                              : "secondary",
                          size: "sm",
                        })}
                      >
                        <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {isCompleted
                          ? "Chép lại"
                          : completedCount > 0 || incompleteCount > 0
                            ? "Chép tiếp"
                            : "Bắt đầu"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {data && data.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3 text-xs text-[var(--text-secondary)]">
              <span>
                Trang {data.page} / {data.totalPages} ({data.total} bài)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Trước
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                >
                  Sau
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </QueryState>
      </section>
    </div>
  );
}

export default function StudentDictationLibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
          Đang tải thư viện Dictation...
        </div>
      }
    >
      <StudentDictationLibraryInner />
    </Suspense>
  );
}
