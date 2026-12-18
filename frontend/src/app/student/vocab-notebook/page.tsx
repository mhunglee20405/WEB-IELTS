"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  AnimatedCount,
  Button,
  Card,
  ConfirmDialog,
  FilterToolbar,
  ModalDialog,
  PageHeader,
  QueryState,
  SearchInput,
  Tabs,
} from "@/components/ui";
import { vocabularyApi } from "@/lib/api/endpoints/vocabulary";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { vocabKeys } from "@/lib/api/query-keys";
import type {
  UserVocabNotebookEntry,
  VocabPartOfSpeech,
  VocabReviewStatus,
} from "@/lib/api/types";
import {
  VOCAB_POS_OPTIONS,
  VOCAB_STATUS_LABELS,
  splitSentenceByWord,
} from "@/lib/exam/vocab-context";
import { cn } from "@/lib/utils/cn";

type StatusFilter = "" | VocabReviewStatus;
type StatusTabId = "all" | VocabReviewStatus;

export default function StudentVocabNotebookPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [passageFilter, setPassageFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");
  const [page, setPage] = useState(1);
  const limit = 15;

  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Edit Modal state (manual word creation removed — words are marked directly from Reading passages)
  const [editingEntry, setEditingEntry] = useState<UserVocabNotebookEntry | null>(null);
  const [formState, setFormState] = useState<{
    word: string;
    partOfSpeech: VocabPartOfSpeech;
    meaningVi: string;
    contextSentence: string;
    personalNote: string;
    status: VocabReviewStatus;
  }>({
    word: "",
    partOfSpeech: "n",
    meaningVi: "",
    contextSentence: "",
    personalNote: "",
    status: "learning",
  });
  const [deletingEntry, setDeletingEntry] = useState<UserVocabNotebookEntry | null>(null);

  const notebookQuery = useQuery({
    queryKey: vocabKeys.notebookList(
      search.trim() || undefined,
      passageFilter || undefined,
      statusFilter || undefined,
      page,
      limit,
    ),
    queryFn: () =>
      vocabularyApi.listNotebook({
        search: search.trim() || undefined,
        passageId: passageFilter || undefined,
        status: statusFilter || undefined,
        page,
        limit,
      }),
  });

  const statusToggleMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: VocabReviewStatus }) => {
      setTogglingId(id);
      return vocabularyApi.updateNotebookStatus(id, nextStatus);
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: vocabKeys.notebookRoot });
      setBanner({
        type: "success",
        text: `Đã chuyển "${updated.word}" sang trạng thái "${VOCAB_STATUS_LABELS[updated.status]}".`,
      });
    },
    onError: (err) => {
      setBanner({ type: "error", text: getFriendlyErrorMessage(err) });
    },
    onSettled: () => setTogglingId(null),
  });

  const saveModalMutation = useMutation({
    mutationFn: async () => {
      if (!editingEntry) {
        throw new Error("Không tìm thấy từ vựng cần cập nhật.");
      }
      const payload = {
        partOfSpeech: formState.partOfSpeech,
        meaningVi: formState.meaningVi.trim(),
        contextSentence: formState.contextSentence.trim(),
        personalNote: formState.personalNote.trim(),
        status: formState.status,
      };
      return vocabularyApi.updateNotebookEntry(editingEntry.id, payload);
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: vocabKeys.notebookRoot });
      setEditingEntry(null);
      setBanner({
        type: "success",
        text: `Đã cập nhật từ "${saved.word}" thành công.`,
      });
    },
    onError: (err) => {
      setBanner({ type: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => vocabularyApi.deleteNotebookEntry(id),
    onSuccess: () => {
      const deletedWord = deletingEntry?.word ?? "";
      void queryClient.invalidateQueries({ queryKey: vocabKeys.notebookRoot });
      setDeletingEntry(null);
      setBanner({
        type: "success",
        text: `Đã xóa từ "${deletedWord}" khỏi sổ từ vựng.`,
      });
    },
    onError: (err) => {
      setDeletingEntry(null);
      setBanner({ type: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const openEditModal = (entry: UserVocabNotebookEntry) => {
    setBanner(null);
    setEditingEntry(entry);
    setFormState({
      word: entry.word,
      partOfSpeech: entry.partOfSpeech,
      meaningVi: entry.meaningVi,
      contextSentence: entry.contextSentence ?? "",
      personalNote: entry.personalNote ?? "",
      status: entry.status,
    });
  };

  const data = notebookQuery.data;
  const items = data?.items ?? [];
  const isAdjustingOutOfBoundsPage = Boolean(
    data && page > Math.max(1, data.totalPages || 1),
  );

  // FR-M4 / R13: Step back to nearest valid page when deleting or toggling status of the last item on page > 1
  useEffect(() => {
    if (!data) return;
    const maxValidPage = Math.max(1, data.totalPages || 1);
    if (page <= maxValidPage) return;
    const timer = window.setTimeout(() => {
      setPage(maxValidPage);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [data, page]);
  const stats = data?.stats ?? { total: 0, learningCount: 0, masteredCount: 0 };
  const sources = data?.sources ?? [];
  const masteryPercent =
    stats.total > 0 ? Math.round((stats.masteredCount / stats.total) * 100) : 0;
  const activeTabValue: StatusTabId = statusFilter === "" ? "all" : statusFilter;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Sổ từ vựng"
        title="của tôi"
        subtitle='Từ vựng được thêm tự động khi bạn bôi đen từ chưa biết trên bài đọc IELTS Reading và chọn "Đánh dấu từ" trong menu bôi đen (Highlight → Note → Đánh dấu từ).'
      />

      {/* Balanced 3-Column Brand 2.0 KPI Strip */}
      <section aria-label="Thống kê sổ từ vựng" className="grid gap-5 sm:grid-cols-3">
        <Card className="justify-between gap-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
              Tổng số từ đã lưu
            </span>
            <BookMarked className="h-4 w-4 text-[#5538EE] dark:text-[#A998FF]" aria-hidden="true" />
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-black tabular-nums dark:text-white">
            <AnimatedCount value={stats.total} suffix=" từ" />
          </p>
        </Card>

        <Card className="justify-between gap-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
              Đang học
            </span>
            <span className="inline-flex items-center gap-1 rounded-[2px] bg-[#FBF0D9] px-2 py-0.5 text-xs font-medium text-[#855400] dark:bg-[#855400]/28 dark:text-[#F2BD55]">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Cần ôn tập
            </span>
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-black tabular-nums dark:text-white">
            <AnimatedCount value={stats.learningCount} suffix=" từ" />
          </p>
        </Card>

        <Card className="justify-between gap-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
              Đã thuộc
            </span>
            <span className="inline-flex items-center gap-1 rounded-[2px] bg-[#E3F3EC] px-2 py-0.5 text-xs font-medium text-[#0B6E4F] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6]">
              ✓ {masteryPercent}%
            </span>
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-black tabular-nums dark:text-white">
            <AnimatedCount value={stats.masteredCount} suffix=" từ" />
          </p>
          <div className="h-1.5 w-full bg-[#E2E0E8] dark:bg-[#2B2936]" aria-hidden="true">
            {masteryPercent > 0 ? (
              <div
                className="rise-progress-diagonal rise-bar-fill h-full bg-[#0B6E4F] dark:bg-[#5FD3A6]"
                style={{ width: `${masteryPercent}%`, "--bar-delay": "120ms" } as CSSProperties}
              />
            ) : null}
          </div>
        </Card>
      </section>

      {banner ? (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-3 rounded-[2px] px-4 py-3 text-sm font-medium",
            banner.type === "success"
              ? "bg-[#E3F3EC] text-[#0B6E4F] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6]"
              : "bg-[#FCE9E7] text-[#B3261E] dark:bg-[#B3261E]/25 dark:text-[#FF9389]",
          )}
        >
          <span className="flex items-center gap-2">
            {banner.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rise-link shrink-0 text-xs font-semibold"
          >
            Đóng
          </button>
        </div>
      ) : null}

      {/* Uniform 44px Filter Toolbar with FLIP Sliding Tabs */}
      <FilterToolbar
        tabs={
          <Tabs<StatusTabId>
            ariaLabel="Lọc theo trạng thái ôn tập"
            hasPanels={false}
            value={activeTabValue}
            onChange={(next) => {
              setStatusFilter(next === "all" ? "" : next);
              setPage(1);
            }}
            items={[
              { id: "all", label: "Tất cả", count: stats.total },
              { id: "learning", label: "Đang học", count: stats.learningCount },
              { id: "mastered", label: "Đã thuộc", count: stats.masteredCount },
            ]}
          />
        }
      >
        <SearchInput
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          placeholder="Tìm từ vựng, nghĩa tiếng Việt, ngữ cảnh..."
          className="sm:w-64"
        />

        <div className="w-full sm:w-48">
          <label htmlFor="vocab-source-filter" className="sr-only">
            Lọc theo bài đọc nguồn
          </label>
          <select
            id="vocab-source-filter"
            value={passageFilter}
            onChange={(e) => {
              setPassageFilter(e.target.value);
              setPage(1);
            }}
            className="lms-input h-11 min-h-11 w-full py-2 text-sm"
          >
            <option value="">Tất cả bài đọc nguồn</option>
            {sources.map((src) => (
              <option key={src.passageId} value={src.passageId}>
                {src.passageTitle} ({src.count})
              </option>
            ))}
          </select>
        </div>
      </FilterToolbar>

      {/* Balanced Brand 2.0 Vocabulary Table */}
      <QueryState
        isLoading={notebookQuery.isLoading || isAdjustingOutOfBoundsPage}
        isError={notebookQuery.isError}
        error={notebookQuery.error}
        isEmpty={!isAdjustingOutOfBoundsPage && items.length === 0}
        emptyTitle="Chưa có từ vựng nào phù hợp"
        emptyDescription={'Hãy mở một bài đọc IELTS Reading, bôi đen từ chưa biết rồi chọn "Đánh dấu từ" để tự động thêm vào Sổ từ vựng nhé!'}
        onRetry={() => void notebookQuery.refetch()}
      >
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="lms-table w-full min-w-[960px] table-fixed">
              <colgroup>
                <col className="w-[17%]" />
                <col className="w-[15%]" />
                <col className="w-[30%]" />
                <col className="w-[12%]" />
                <col className="w-[10%]" />
                <col className="w-[8%]" />
                <col className="w-[8%]" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Từ vựng &amp; từ loại</th>
                  <th scope="col">Nghĩa tiếng Việt</th>
                  <th scope="col">Câu ngữ cảnh</th>
                  <th scope="col">Ghi chú</th>
                  <th scope="col">Bài đọc nguồn</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col" className="text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => {
                  const isMastered = entry.status === "mastered";
                  const isToggling = togglingId === entry.id && statusToggleMutation.isPending;
                  return (
                    <tr key={entry.id} className="align-top">
                      <td>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-semibold text-black dark:text-white">
                            {entry.word}
                          </span>
                          <span className="inline-flex rounded-[2px] bg-[#ECE9FD] px-1.5 py-0.5 text-xs font-medium text-[#3A22C4] dark:bg-[#5538EE]/25 dark:text-[#A998FF]">
                            {entry.partOfSpeech}
                          </span>
                        </div>
                        {entry.ipa ? (
                          <p className="mt-1 font-mono text-xs text-[#66636F] dark:text-[#A5A2B2]">
                            {entry.ipa}
                          </p>
                        ) : null}
                        {entry.paraphraseNote ? (
                          <p className="mt-1 text-xs text-[#855400] dark:text-[#F2BD55]">
                            <span className="font-medium">Paraphrase:</span> {entry.paraphraseNote}
                          </p>
                        ) : null}
                      </td>

                      <td className="text-sm font-medium text-black dark:text-white">
                        {entry.meaningVi ? (
                          entry.meaningVi
                        ) : (
                          <span className="text-xs font-normal italic text-[#66636F] dark:text-[#A5A2B2]">
                            Chưa cập nhật nghĩa
                          </span>
                        )}
                      </td>

                      <td className="text-[13px] leading-[22px] text-[#47454F] dark:text-[#C9C7D1]">
                        {entry.contextSentence ? (
                          <span>
                            {splitSentenceByWord(entry.contextSentence, entry.word).map(
                              (seg, sIdx) =>
                                seg.highlight ? (
                                  <strong
                                    key={sIdx}
                                    className="rounded-[2px] bg-[#ECE9FD] px-1 py-0.5 font-semibold text-[#3A22C4] dark:bg-[#5538EE]/30 dark:text-[#A998FF]"
                                  >
                                    {seg.text}
                                  </strong>
                                ) : (
                                  <span key={sIdx}>{seg.text}</span>
                                ),
                            )}
                          </span>
                        ) : (
                          <span className="text-[#66636F] dark:text-[#A5A2B2]">—</span>
                        )}
                      </td>

                      <td className="text-xs leading-5 text-[#47454F] dark:text-[#C9C7D1]">
                        {entry.personalNote || (
                          <span className="text-[#66636F] dark:text-[#A5A2B2]">—</span>
                        )}
                      </td>

                      <td className="text-xs">
                        {entry.passageId && entry.testId ? (
                          <Link
                            href={`/student/practice/${encodeURIComponent(entry.testId)}?partId=${encodeURIComponent(entry.passageId)}`}
                            className="rise-link inline-flex items-center gap-1.5 font-medium text-[#5538EE] dark:text-[#A998FF]"
                          >
                            <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {entry.sourcePassageTitle || "Mở bài đọc"}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </Link>
                        ) : entry.sourcePassageTitle ? (
                          <span className="font-medium text-[#47454F] dark:text-[#C9C7D1]">
                            {entry.sourcePassageTitle}
                          </span>
                        ) : (
                          <span className="text-[#66636F] dark:text-[#A5A2B2]">
                            Đánh dấu từ bài đọc
                          </span>
                        )}
                      </td>

                      <td className="whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isToggling}
                          onClick={() =>
                            statusToggleMutation.mutate({
                              id: entry.id,
                              nextStatus: isMastered ? "learning" : "mastered",
                            })
                          }
                          title="Bấm để chuyển nhanh trạng thái Đang học / Đã thuộc"
                          className={cn(
                            "inline-flex min-h-8 items-center gap-1 rounded-[2px] px-2.5 py-1 text-xs font-medium transition-colors",
                            isMastered
                              ? "bg-[#E3F3EC] text-[#0B6E4F] hover:bg-[#CBEAD9] dark:bg-[#0B6E4F]/25 dark:text-[#5FD3A6] dark:hover:bg-[#0B6E4F]/40"
                              : "bg-[#FBF0D9] text-[#855400] hover:bg-[#F5E1B8] dark:bg-[#855400]/28 dark:text-[#F2BD55] dark:hover:bg-[#855400]/45",
                            isToggling && "cursor-wait",
                          )}
                        >
                          <span aria-hidden="true" className="text-[11px] leading-none">
                            {isMastered ? "✓" : "▸"}
                          </span>
                          <span>{VOCAB_STATUS_LABELS[entry.status]}</span>
                        </button>
                      </td>

                      <td className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            aria-label={`Sửa ${entry.word}`}
                            title={`Sửa ${entry.word}`}
                            onClick={() => openEditModal(entry)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-[2px] border border-[#C9C7D1] bg-white text-[#47454F] hover:border-black hover:bg-[#ECE9FD] hover:text-black dark:border-[#3E3B4D] dark:bg-[#17161C] dark:text-[#C9C7D1] dark:hover:border-[#A998FF] dark:hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Xóa ${entry.word}`}
                            title={`Xóa ${entry.word}`}
                            onClick={() => setDeletingEntry(entry)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-[2px] bg-[#FCE9E7] text-[#B3261E] hover:bg-[#B3261E] hover:text-white dark:bg-[#B3261E]/25 dark:text-[#FF9389] dark:hover:bg-[#B3261E] dark:hover:text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data && data.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-[#E2E0E8] bg-white px-5 py-3 text-xs text-[#47454F] dark:border-[#2B2936] dark:bg-[#17161C] dark:text-[#C9C7D1]">
              <span>
                Trang {data.page} / {data.totalPages} ({data.total} từ)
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
          ) : null}
        </Card>
      </QueryState>

      {/* Edit Modal */}
      <ModalDialog
        open={Boolean(editingEntry)}
        onClose={() => {
          setEditingEntry(null);
        }}
        title="Chỉnh sửa từ vựng"
        data-testid="vocab-notebook-edit-modal"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!formState.word.trim()) return;
            saveModalMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-3.5 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-sm font-medium text-black dark:text-white">
                Từ / Cụm từ (đánh dấu từ bài đọc)
              </label>
              <input
                readOnly
                aria-readonly="true"
                value={formState.word}
                className="lms-input cursor-not-allowed bg-slate-100 font-semibold text-slate-700 dark:bg-[#22202B] dark:text-[#C9C7D1]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-black dark:text-white">
                Từ loại
              </label>
              <select
                value={formState.partOfSpeech}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    partOfSpeech: e.target.value as VocabPartOfSpeech,
                  }))
                }
                className="lms-input"
              >
                {VOCAB_POS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-black dark:text-white">
              Nghĩa tiếng Việt
            </label>
            <input
              value={formState.meaningVi}
              onChange={(e) => setFormState((p) => ({ ...p, meaningVi: e.target.value }))}
              placeholder="Nhập nghĩa tiếng Việt (tuỳ chọn)..."
              className="lms-input"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-black dark:text-white">
              Câu ngữ cảnh
            </label>
            <textarea
              rows={3}
              value={formState.contextSentence}
              onChange={(e) =>
                setFormState((p) => ({ ...p, contextSentence: e.target.value }))
              }
              className="lms-input min-h-[84px] leading-relaxed"
            />
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-black dark:text-white">
                Ghi chú cá nhân
              </label>
              <input
                value={formState.personalNote}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, personalNote: e.target.value }))
                }
                className="lms-input"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-black dark:text-white">
                Trạng thái ôn tập
              </label>
              <select
                value={formState.status}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    status: e.target.value as VocabReviewStatus,
                  }))
                }
                className="lms-input"
              >
                <option value="learning">Đang học</option>
                <option value="mastered">Đã thuộc</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEditingEntry(null);
              }}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={saveModalMutation.isPending}
              disabled={!formState.word.trim()}
            >
              Lưu thay đổi
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deletingEntry)}
        title={`Xóa từ "${deletingEntry?.word ?? ""}" khỏi sổ từ vựng?`}
        description="Thao tác này sẽ gỡ từ vựng khỏi sổ tay cá nhân của bạn và không thể hoàn tác."
        confirmLabel="Xác nhận xóa"
        cancelLabel="Hủy"
        variant="danger"
        isSubmitting={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingEntry) deleteMutation.mutate(deletingEntry.id);
        }}
        onClose={() => setDeletingEntry(null)}
      />
    </div>
  );
}
