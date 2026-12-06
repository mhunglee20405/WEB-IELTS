"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Clock, FileCheck2, Headphones, Layers, PlayCircle, Sparkles } from "lucide-react";
import {
  Badge,
  buttonVariants,
  FilterToolbar,
  PageHeader,
  QueryState,
  SearchInput,
  StatusBadge,
  Tabs,
} from "@/components/ui";
import { examAttemptsApi, examTestsApi } from "@/lib/api/endpoints";
import { examKeys } from "@/lib/api/query-keys";
import type { ExamMode, ExamSkill } from "@/lib/api/types";

type SkillTab = "ALL" | ExamSkill;

const DIFFICULTY_LABELS: Record<string, string> = {
  FOUNDATION: "Nền tảng (5.0–5.5)",
  INTERMEDIATE: "Trung cấp (6.0)",
  TARGET_65: "Mục tiêu 6.5",
  TARGET_75_PLUS: "Nâng cao 7.5+",
};

export default function StudentPracticeLibraryPage() {
  const [skillTab, setSkillTab] = useState<SkillTab>("ALL");
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [modeFilter, setModeFilter] = useState<"" | ExamMode>("");

  const skillParam = skillTab === "ALL" ? undefined : skillTab;
  const modeParam = modeFilter || undefined;
  const diffParam = difficulty || undefined;
  const searchParam = search.trim() || undefined;

  const catalogQuery = useQuery({
    queryKey: examKeys.catalog(skillParam, modeParam, searchParam, diffParam),
    queryFn: () =>
      examTestsApi.list({
        skill: skillParam,
        mode: modeParam,
        difficulty: diffParam,
        search: searchParam,
        limit: 50,
      }),
  });

  const recentAttemptsQuery = useQuery({
    queryKey: examKeys.attemptList(undefined, undefined),
    queryFn: () => examAttemptsApi.list({ page: 1, limit: 5 }),
  });

  const tests = useMemo(() => {
    const rawItems = catalogQuery.data?.items ?? [];
    return rawItems.filter((test) => {
      if (skillParam && test.skill !== skillParam) return false;
      if (modeParam) {
        const modes =
          Array.isArray(test.allowedModes) && test.allowedModes.length > 0
            ? test.allowedModes
            : ["PART", "FULL"];
        if (!modes.includes(modeParam)) return false;
      }
      if (diffParam) {
        const testDiff = test.difficulty || "TARGET_65";
        if (testDiff !== diffParam) return false;
      }
      if (searchParam) {
        const q = searchParam.toLowerCase();
        const matchTitle = test.title.toLowerCase().includes(q);
        const matchSubtitle = test.subtitle?.toLowerCase().includes(q) ?? false;
        const matchTags = (test.tags ?? []).some((tag) => tag.toLowerCase().includes(q));
        if (!matchTitle && !matchSubtitle && !matchTags) return false;
      }
      return true;
    });
  }, [catalogQuery.data?.items, skillParam, modeParam, diffParam, searchParam]);

  const attempts = recentAttemptsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Thư viện"
        title="luyện thi IELTS"
        subtitle="Chọn đề Reading, Listening, Vocabulary hoặc Grammar để luyện tập và thi thử."
      />

      <FilterToolbar
        tabs={
          <Tabs
            ariaLabel="Lọc theo kỹ năng IELTS"
            items={[
              { id: "ALL", label: "Tất cả" },
              { id: "READING", label: "Reading" },
              { id: "LISTENING", label: "Listening" },
              { id: "VOCABULARY", label: "Vocabulary" },
              { id: "GRAMMAR", label: "Grammar" },
            ]}
            value={skillTab}
            hasPanels={false}
            onChange={(id) => setSkillTab(id as SkillTab)}
          />
        }
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm theo tên đề, chủ đề..."
        />
        <select
          aria-label="Lọc theo chế độ"
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as "" | ExamMode)}
          className="lms-input w-full sm:w-44"
        >
          <option value="">Tất cả chế độ</option>
          <option value="PART">Hỗ trợ luyện từng Part</option>
          <option value="FULL">Hỗ trợ Full Test</option>
        </select>
        <select
          aria-label="Lọc theo độ khó"
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          className="lms-input w-full sm:w-44"
        >
          <option value="">Mọi trình độ</option>
          <option value="FOUNDATION">Nền tảng (5.0–5.5)</option>
          <option value="INTERMEDIATE">Trung cấp (6.0)</option>
          <option value="TARGET_65">Mục tiêu 6.5</option>
          <option value="TARGET_75_PLUS">Nâng cao 7.5+</option>
        </select>
      </FilterToolbar>

      <QueryState
        isLoading={catalogQuery.isLoading}
        isError={catalogQuery.isError}
        error={catalogQuery.error}
        isEmpty={tests.length === 0}
        emptyTitle="Chưa có đề thi phù hợp"
        emptyDescription="Thử bỏ bộ lọc hoặc chuyển tab kỹ năng khác."
        onRetry={() => void catalogQuery.refetch()}
      >
        <div className="lms-card divide-y divide-[#E2E0E8] p-0 dark:divide-[#2B2936]">
          {tests.map((test) => {
            const isQuizSkill = test.skill === "VOCABULARY" || test.skill === "GRAMMAR";
            const minutes = Math.round(test.totalDurationSeconds / 60);
            const skillBadgeClass =
              test.skill === "READING"
                ? "bg-[#ECE9FD] text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]"
                : test.skill === "LISTENING"
                  ? "bg-[#E2E0E8] text-black dark:bg-[#2B2936] dark:text-white"
                  : test.skill === "VOCABULARY"
                    ? "bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6]"
                    : "bg-[#FBF0D9] text-[#855400] dark:bg-[#855400]/28 dark:text-[#F2BD55]";
            const skillLabel =
              test.skill === "READING"
                ? "Reading"
                : test.skill === "LISTENING"
                  ? "Listening"
                  : test.skill === "VOCABULARY"
                    ? "Vocabulary"
                    : "Grammar";
            const detailHref = `/student/practice/${encodeURIComponent(test.id)}`;
            return (
              <article
                key={test.id}
                className="flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 text-xs font-medium ${skillBadgeClass}`}
                    >
                      {test.skill === "READING" ? (
                        <BookOpen className="h-3.5 w-3.5" aria-hidden={true} />
                      ) : test.skill === "LISTENING" ? (
                        <Headphones className="h-3.5 w-3.5" aria-hidden={true} />
                      ) : test.skill === "VOCABULARY" ? (
                        <Sparkles className="h-3.5 w-3.5" aria-hidden={true} />
                      ) : (
                        <FileCheck2 className="h-3.5 w-3.5" aria-hidden={true} />
                      )}
                      {skillLabel}
                    </span>
                    {!isQuizSkill && test.difficulty && (
                      <Badge variant="neutral">
                        {DIFFICULTY_LABELS[test.difficulty] ?? test.difficulty}
                      </Badge>
                    )}
                    <h2 className="text-[15px] font-semibold text-black dark:text-white">
                      <Link href={detailHref} className="rise-link hover:text-[#5538EE] dark:hover:text-[#A998FF]">
                        {test.title}
                      </Link>
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#47454F] dark:text-[#C9C7D1]">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Layers className="h-3.5 w-3.5 text-[#66636F] dark:text-[#A5A2B2]" aria-hidden={true} />
                      {isQuizSkill
                        ? `${test.totalQuestions} câu trắc nghiệm`
                        : `${test.partCount} ${test.skill === "READING" ? "Passage" : "Section"} · ${test.totalQuestions} câu`}
                    </span>
                    <span aria-hidden={true} className="text-[#C9C7D1] dark:text-[#3E3B4D]">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Clock className="h-3.5 w-3.5 text-[#66636F] dark:text-[#A5A2B2]" aria-hidden={true} />
                      {minutes > 0 ? `${minutes} phút` : "Không giới hạn"}
                    </span>
                    {!isQuizSkill && test.allowedModes?.includes("PART") && (
                      <Badge variant="info">Part Practice</Badge>
                    )}
                    {!isQuizSkill && test.allowedModes?.includes("FULL") && (
                      <Badge variant="success">Full Test</Badge>
                    )}
                    {test.subtitle && (
                      <span className="truncate text-[#66636F] dark:text-[#A5A2B2]">· {test.subtitle}</span>
                    )}
                    {test.tags &&
                      test.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-[2px] border border-[#E2E0E8] px-1.5 py-0.5 text-[11px] text-[#66636F] dark:border-[#2B2936] dark:text-[#A5A2B2]"
                        >
                          #{tag}
                        </span>
                      ))}
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end">
                  <Link
                    href={detailHref}
                    className={buttonVariants({ variant: "soft", size: "sm" })}
                  >
                    <PlayCircle className="h-3.5 w-3.5" aria-hidden={true} />
                    Chọn chế độ &amp; Làm bài
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </QueryState>

      {attempts.length > 0 && (
        <section aria-label="Lịch sử làm bài gần đây" className="space-y-3">
          <h2 className="text-lg font-semibold tracking-[-0.01em] text-black dark:text-white">
            Lượt thi gần đây của bạn
          </h2>
          <div className="lms-card divide-y divide-[#E2E0E8] p-0 dark:divide-[#2B2936]">
            {attempts.map((item) => (
              <div
                key={item.attemptId}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm transition-colors hover:bg-[#ECE9FD] dark:hover:bg-[#22202B]"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-black dark:text-white">{item.testTitle}</span>
                  {item.partTitle && (
                    <span className="truncate text-xs text-[#66636F] dark:text-[#A5A2B2]">· {item.partTitle}</span>
                  )}
                  <Badge variant="neutral">
                    {item.mode === "FULL" ? "Full Test" : "Part"}
                  </Badge>
                  <StatusBadge
                    status={
                      item.status === "IN_PROGRESS"
                        ? "in_progress"
                        : item.passed
                          ? "passed"
                          : "submitted"
                    }
                  />
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-semibold tabular-nums text-black dark:text-white">
                    {item.scorePercent !== null && item.scorePercent !== undefined
                      ? `${item.scorePercent}%`
                      : "—"}
                  </span>
                  <Link
                    href={
                      item.status === "IN_PROGRESS"
                        ? `/student/exam/${encodeURIComponent(item.attemptId)}`
                        : `/student/exam/${encodeURIComponent(item.attemptId)}/result`
                    }
                    className={buttonVariants({ variant: "secondary", size: "sm" })}
                  >
                    {item.status === "IN_PROGRESS" ? "Tiếp tục" : "Xem kết quả"}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
