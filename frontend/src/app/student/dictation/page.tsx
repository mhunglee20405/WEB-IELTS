"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Keyboard,
  Layers,
  PlayCircle,
  Sparkles,
} from "lucide-react";
import {
  Badge,
  Button,
  buttonVariants,
  FilterToolbar,
  PageHeader,
  QueryState,
  SearchInput,
} from "@/components/ui";
import { dictationApi } from "@/lib/api/endpoints";
import { dictationKeys } from "@/lib/api/query-keys";
import type { ExamDifficulty } from "@/lib/api/types";

const DIFFICULTY_LABELS: Record<string, string> = {
  FOUNDATION: "Nền tảng (5.0–5.5)",
  INTERMEDIATE: "Trung cấp (6.0)",
  TARGET_65: "Mục tiêu 6.5",
  TARGET_75_PLUS: "Nâng cao 7.5+",
};

export default function StudentDictationLibraryPage() {
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<"" | ExamDifficulty>("");
  const [page, setPage] = useState(1);
  const limit = 15;

  const listQuery = useQuery({
    queryKey: dictationKeys.studentList(
      difficulty || undefined,
      search.trim() || undefined,
      page,
    ),
    queryFn: () =>
      dictationApi.list({
        difficulty: difficulty || undefined,
        search: search.trim() || undefined,
        page,
        limit,
      }),
  });

  const data = listQuery.data;
  const items = data?.items ?? [];
  const isAdjustingOutOfBoundsPage = Boolean(
    data && page > Math.max(1, data.totalPages || 1),
  );

  // R13: Automatically clamp page when totalPages shrinks after filter changes or teacher updates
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
        lead="Nghe chép chính tả"
        title="Dictation"
        subtitle="Luyện nghe sâu hoàn toàn bằng bàn phím (Enter để kiểm tra → Enter lần 2 qua câu mới & tự phát audio, gợi ý sau mỗi 10 lần nghe)."
      />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-[#E2E0E8] bg-white px-4 py-3 text-xs text-[#47454F] dark:border-[#2B2936] dark:bg-[#17161C] dark:text-[#C9C7D1]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-black dark:text-white">
          <Keyboard className="h-4 w-4 text-[#5538EE] dark:text-[#A998FF]" aria-hidden="true" />
          Chế độ gõ nhanh không cần chuột:
        </span>
        <span>
          <strong>Enter (lần 1):</strong> Kiểm tra chính tả
        </span>
        <span>
          <strong>Enter (lần 2):</strong> Sang câu mới &amp; tự phát audio
        </span>
        <span>
          <strong>Tab / F2:</strong> Nghe lại
        </span>
        <span>
          <strong>Mỗi 10 lần nghe:</strong> Mở thêm gợi ý (lần 50 đánh dấu chưa hoàn thành)
        </span>
      </div>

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

      <QueryState
        isLoading={listQuery.isLoading || isAdjustingOutOfBoundsPage}
        isError={listQuery.isError}
        error={listQuery.error}
        isEmpty={!isAdjustingOutOfBoundsPage && items.length === 0}
        emptyTitle="Chưa có bài nghe chép chính tả nào"
        emptyDescription="Thử bỏ bộ lọc tìm kiếm hoặc quay lại sau khi Giảng viên xuất bản bài luyện mới."
        onRetry={() => void listQuery.refetch()}
      >
        <div className="lms-card divide-y divide-[#E2E0E8] p-0 dark:divide-[#2B2936]">
          {items.map((item) => {
            const prog = item.progress;
            const completedCount = prog?.completedCount ?? 0;
            const incompleteCount = prog?.incompleteCount ?? 0;
            const total = item.sentenceCount;
            const pct = total > 0 ? Math.round((completedCount / total) * 100) : 0;
            const isCompleted = Boolean(prog?.isCompleted);
            const hasIncomplete = !isCompleted && incompleteCount > 0;
            const href = `/student/dictation/${encodeURIComponent(item.id)}`;

            return (
              <article
                key={item.id}
                className="flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-[2px] bg-[#ECE9FD] px-2 py-0.5 text-xs font-medium text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]">
                      <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                      Dictation
                    </span>
                    <Badge variant="neutral">
                      {DIFFICULTY_LABELS[item.difficulty] ?? item.difficulty}
                    </Badge>
                    {isCompleted ? (
                      <Badge variant="success">
                        <CheckCircle2 className="mr-1 inline h-3 w-3" aria-hidden="true" />
                        Đã hoàn thành
                      </Badge>
                    ) : hasIncomplete ? (
                      <Badge variant="danger">
                        Chưa hoàn thành ({incompleteCount} câu chạm 50 lần nghe)
                      </Badge>
                    ) : completedCount > 0 ? (
                      <Badge variant="warning">Đang chép ({pct}%)</Badge>
                    ) : null}
                    <h2 className="text-[15px] font-semibold text-black dark:text-white">
                      <Link
                        href={href}
                        className="rise-link hover:text-[#5538EE] dark:hover:text-[#A998FF]"
                      >
                        {item.title}
                      </Link>
                    </h2>
                  </div>

                  {item.subtitle && (
                    <p className="text-xs text-[#66636F] dark:text-[#A5A2B2]">
                      {item.subtitle}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#47454F] dark:text-[#C9C7D1]">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Layers className="h-3.5 w-3.5 text-[#66636F]" aria-hidden="true" />
                      {total} câu
                    </span>
                    <span className="tabular-nums">
                      Tiến độ: <strong>{completedCount}/{total}</strong> câu
                    </span>
                    {!item.hasAudio && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#66636F]">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Giọng đọc tự động
                      </span>
                    )}
                    {item.tags.slice(0, 3).map((tag) => (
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
                    href={href}
                    className={buttonVariants({
                      variant:
                        (completedCount > 0 || incompleteCount > 0) && !isCompleted
                          ? "primary"
                          : "soft",
                      size: "sm",
                    })}
                  >
                    <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    {isCompleted
                      ? "Xem & Luyện lại"
                      : completedCount > 0 || incompleteCount > 0
                        ? "Tiếp tục chép"
                        : "Bắt đầu chép"}
                  </Link>
                </div>
              </article>
            );
          })}

          {data && data.totalPages > 1 && (
            <div className="flex items-center justify-between bg-white px-5 py-3 text-xs text-[#47454F] dark:bg-[#17161C] dark:text-[#C9C7D1]">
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
    </div>
  );
}
