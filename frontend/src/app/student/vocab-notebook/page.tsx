"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BookMarked,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Pencil,
  Sparkles,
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
import {
  addDaysToDateKey,
  formatDateKeyVi,
  formatVnTime,
  getZonedDateParts,
} from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

type StatusFilter = "" | VocabReviewStatus;
type StatusTabId = "all" | VocabReviewStatus;

const VN_TZ = "Asia/Ho_Chi_Minh";

function getEntryDateKeyVn(iso: string | undefined): string {
  if (!iso) return "unknown";
  try {
    return getZonedDateParts(iso, VN_TZ).dateKey;
  } catch {
    return "unknown";
  }
}

function getDateGroupLabel(dateKey: string, todayKey: string, yesterdayKey: string): string {
  if (dateKey === "unknown") return "Khác";
  const formatted = formatDateKeyVi(dateKey);
  if (dateKey === todayKey) return `Hôm nay — ${formatted}`;
  if (dateKey === yesterdayKey) return `Hôm qua — ${formatted}`;
  return formatted;
}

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

  // Edit Modal state (words are added exclusively by marking unknown words in Reading passages)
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
      return vocabularyApi.updateNotebookEntry(editingEntry.id, {
        partOfSpeech: formState.partOfSpeech,
        meaningVi: formState.meaningVi.trim(),
        contextSentence: formState.contextSentence.trim(),
        personalNote: formState.personalNote.trim(),
        status: formState.status,
      });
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
  const items = useMemo(() => data?.items ?? [], [data?.items]);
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

  const todayKeyVn = useMemo(() => getZonedDateParts(new Date(), VN_TZ).dateKey, []);
  const yesterdayKeyVn = useMemo(() => addDaysToDateKey(todayKeyVn, -1), [todayKeyVn]);

  const fallbackSavedToday = useMemo(
    () => items.filter((entry) => getEntryDateKeyVn(entry.createdAt) === todayKeyVn).length,
    [items, todayKeyVn],
  );

  const summary = data?.summary ?? {
    totalCount: data?.stats?.total ?? 0,
    learningCount: data?.stats?.learningCount ?? 0,
    masteredCount: data?.stats?.masteredCount ?? 0,
    savedTodayCount: fallbackSavedToday,
  };
  const sources = data?.sources ?? [];
  const masteryPercent =
    summary.totalCount > 0
      ? Math.round((summary.masteredCount / summary.totalCount) * 100)
      : 0;
  const activeTabValue: StatusTabId = statusFilter === "" ? "all" : statusFilter;

  const groupedByDate = useMemo(() => {
    const map = new Map<string, UserVocabNotebookEntry[]>();
    for (const entry of items) {
      const dateKey = getEntryDateKeyVn(entry.createdAt);
      const bucket = map.get(dateKey);
      if (bucket) bucket.push(entry);
      else map.set(dateKey, [entry]);
    }
    return Array.from(map.entries())
      .sort(([keyA], [keyB]) => keyB.localeCompare(keyA))
      .map(([dateKey, entries]) => ({
        dateKey,
        label: getDateGroupLabel(dateKey, todayKeyVn, yesterdayKeyVn),
        entries: [...entries].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
      }));
  }, [items, todayKeyVn, yesterdayKeyVn]);

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Sổ từ vựng"
        title="của tôi"
        subtitle='Lưu trực tiếp khi bạn bôi đen từ chưa biết trong bài đọc IELTS Reading và chọn "Đánh dấu từ". Ôn tập ngay trên web theo từng ngày học.'
      />

      {/* RISE 4.0 Web-Native Summary Card Strip (4 Stats) */}
      <section
        aria-label="Thống kê sổ từ vựng"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card className="rise-chamfer-16 justify-between gap-2 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Từ bạn đã lưu
            </span>
            <BookMarked className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] tabular-nums">
            <AnimatedCount value={summary.totalCount} suffix=" từ" />
          </p>
        </Card>

        <Card className="rise-chamfer-16 justify-between gap-2 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Đang học
            </span>
            <span className="inline-flex items-center gap-1 rounded-none bg-[var(--semantic-warn-bg)] px-2 py-0.5 text-xs font-medium text-[var(--semantic-warn)]">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Cần ôn
            </span>
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] tabular-nums">
            <AnimatedCount value={summary.learningCount} suffix=" từ" />
          </p>
        </Card>

        <Card className="rise-chamfer-16 justify-between gap-2 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Đã thuộc
            </span>
            <span className="inline-flex items-center gap-1 rounded-none bg-[var(--semantic-pass-bg)] px-2 py-0.5 text-xs font-medium text-[var(--semantic-pass)]">
              {masteryPercent}%
            </span>
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] tabular-nums">
            <AnimatedCount value={summary.masteredCount} suffix=" từ" />
          </p>
          <div className="h-1.5 w-full bg-[var(--border-subtle)]" aria-hidden="true">
            {masteryPercent > 0 ? (
              <div
                className="rise-progress-diagonal rise-bar-fill h-full bg-[var(--semantic-pass)]"
                style={{ width: `${masteryPercent}%`, "--bar-delay": "120ms" } as CSSProperties}
              />
            ) : null}
          </div>
        </Card>

        <Card className="rise-chamfer-16 justify-between gap-2 rounded-none border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Lưu hôm nay
            </span>
            <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] tabular-nums">
            <AnimatedCount value={summary.savedTodayCount} suffix=" từ" />
          </p>
        </Card>
      </section>

      {banner ? (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-3 rounded-none border px-4 py-3 text-sm font-medium",
            banner.type === "success"
              ? "border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]"
              : "border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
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

      {/* Uniform Filter Toolbar */}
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
              { id: "all", label: "Tất cả", count: summary.totalCount },
              { id: "learning", label: "Đang học", count: summary.learningCount },
              { id: "mastered", label: "Đã thuộc", count: summary.masteredCount },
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

        <div className="w-full sm:w-52">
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
            className="lms-input h-11 min-h-11 w-full rounded-none py-2 text-sm"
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

      {/* Date-grouped sections (Theo ngày lưu — Asia/Ho_Chi_Minh) */}
      <QueryState
        isLoading={notebookQuery.isLoading || isAdjustingOutOfBoundsPage}
        isError={notebookQuery.isError}
        error={notebookQuery.error}
        isEmpty={!isAdjustingOutOfBoundsPage && items.length === 0}
        emptyTitle="Chưa có từ vựng nào phù hợp"
        emptyDescription='Hãy mở một bài đọc IELTS Reading, bôi đen từ chưa biết rồi chọn "Đánh dấu từ" để tự động thêm vào Sổ từ vựng.'
        onRetry={() => void notebookQuery.refetch()}
      >
        <div className="space-y-5">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            <CalendarDays className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Theo ngày lưu</span>
            <span className="text-[var(--text-secondary)] tabular-nums">
              ({items.length} từ trên trang)
            </span>
          </div>

          {groupedByDate.map((group) => (
            <section
              key={group.dateKey}
              aria-label={`Từ vựng lưu ngày ${group.label}`}
              className="border border-[var(--border-subtle)] bg-[var(--surface-card)]"
            >
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-page)] px-5 py-3">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {group.label}
                </h2>
                <span className="rounded-none bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--semantic-info)] tabular-nums">
                  {group.entries.length} từ
                </span>
              </header>

              <div className="overflow-x-auto">
                <table className="lms-table w-full min-w-[920px] table-fixed">
                  <colgroup>
                    <col className="w-[18%]" />
                    <col className="w-[34%]" />
                    <col className="w-[16%]" />
                    <col className="w-[8%]" />
                    <col className="w-[13%]" />
                    <col className="w-[11%]" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">Từ vựng &amp; POS/IPA</th>
                      <th scope="col">Nghĩa &amp; câu ngữ cảnh</th>
                      <th scope="col">Nguồn bài</th>
                      <th scope="col">Giờ lưu</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col" className="text-right">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.entries.map((entry) => {
                      const isMastered = entry.status === "mastered";
                      const isToggling = togglingId === entry.id && statusToggleMutation.isPending;
                      return (
                        <tr key={entry.id} className="align-top">
                          <td>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                                {entry.word}
                              </span>
                              <span className="inline-flex rounded-none bg-[var(--semantic-info-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--semantic-info)]">
                                {entry.partOfSpeech}
                              </span>
                            </div>
                            {entry.ipa ? (
                              <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
                                {entry.ipa}
                              </p>
                            ) : null}
                            {entry.paraphraseNote ? (
                              <p className="mt-1 text-xs text-[var(--semantic-warn)]">
                                <span className="font-medium">Paraphrase:</span> {entry.paraphraseNote}
                              </p>
                            ) : null}
                          </td>

                          <td className="space-y-1.5">
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {entry.meaningVi ? (
                                entry.meaningVi
                              ) : (
                                <span className="text-xs font-normal italic text-[var(--text-muted)]">
                                  Chưa cập nhật nghĩa
                                </span>
                              )}
                            </p>
                            {entry.contextSentence ? (
                              <p className="text-[13px] leading-[22px] text-[var(--text-secondary)]">
                                {splitSentenceByWord(entry.contextSentence, entry.word).map(
                                  (seg, sIdx) =>
                                    seg.highlight ? (
                                      <strong
                                        key={sIdx}
                                        className="rounded-none bg-[var(--surface-muted)] px-1 py-0.5 font-semibold text-[var(--semantic-info)]"
                                      >
                                        {seg.text}
                                      </strong>
                                    ) : (
                                      <span key={sIdx}>{seg.text}</span>
                                    ),
                                )}
                              </p>
                            ) : null}
                            {entry.personalNote ? (
                              <p className="border-l-2 border-[var(--border-input)] pl-2 text-xs text-[var(--text-muted)]">
                                Ghi chú: {entry.personalNote}
                              </p>
                            ) : null}
                          </td>

                          <td className="text-xs">
                            {entry.passageId && entry.testId ? (
                              <Link
                                href={`/student/practice/${encodeURIComponent(entry.testId)}?partId=${encodeURIComponent(entry.passageId)}`}
                                className="rise-link inline-flex items-center gap-1.5 font-medium text-[var(--accent-primary)]"
                              >
                                <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {entry.sourcePassageTitle || "Mở bài đọc"}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                              </Link>
                            ) : entry.sourcePassageTitle ? (
                              <span className="font-medium text-[var(--text-secondary)]">
                                {entry.sourcePassageTitle}
                              </span>
                            ) : (
                              <span className="text-[var(--text-muted)]">
                                Đánh dấu từ bài đọc
                              </span>
                            )}
                          </td>

                          <td className="whitespace-nowrap font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                            {formatVnTime(entry.createdAt, VN_TZ)}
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
                                "inline-flex min-h-8 items-center gap-1.5 rounded-none border px-2.5 py-1 text-xs font-medium transition-colors",
                                isMastered
                                  ? "border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)] hover:border-[var(--semantic-pass)]"
                                  : "border-[var(--semantic-warn)]/30 bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)] hover:border-[var(--semantic-warn)]",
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
                                className="inline-flex h-8 w-8 items-center justify-center rounded-none border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Xóa ${entry.word}`}
                                title={`Xóa ${entry.word}`}
                                onClick={() => setDeletingEntry(entry)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] text-[var(--semantic-error)] transition-colors hover:bg-[var(--semantic-error)] hover:text-white"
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
            </section>
          ))}

          {data && data.totalPages > 1 ? (
            <div className="flex items-center justify-between border border-[var(--border-subtle)] bg-[var(--surface-card)] px-5 py-3 text-xs text-[var(--text-secondary)]">
              <span className="tabular-nums">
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
        </div>
      </QueryState>

      {/* Edit Modal — word is strictly read-only */}
      <ModalDialog
        open={Boolean(editingEntry)}
        onClose={() => setEditingEntry(null)}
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
              <label className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
                Từ / Cụm từ (đánh dấu từ bài đọc)
              </label>
              <input
                readOnly
                aria-readonly="true"
                value={formState.word}
                className="lms-input cursor-not-allowed rounded-none bg-[var(--surface-page)] font-semibold text-[var(--text-secondary)]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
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
                className="lms-input rounded-none"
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
            <label className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
              Nghĩa tiếng Việt
            </label>
            <input
              value={formState.meaningVi}
              onChange={(e) => setFormState((p) => ({ ...p, meaningVi: e.target.value }))}
              placeholder="Nhập nghĩa tiếng Việt (tuỳ chọn)..."
              className="lms-input rounded-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
              Câu ngữ cảnh
            </label>
            <textarea
              rows={3}
              value={formState.contextSentence}
              onChange={(e) =>
                setFormState((p) => ({ ...p, contextSentence: e.target.value }))
              }
              className="lms-input min-h-[84px] rounded-none leading-relaxed"
            />
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
                Ghi chú cá nhân
              </label>
              <input
                value={formState.personalNote}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, personalNote: e.target.value }))
                }
                className="lms-input rounded-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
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
                className="lms-input rounded-none"
              >
                <option value="learning">Đang học</option>
                <option value="mastered">Đã thuộc</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-[var(--border-subtle)] pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditingEntry(null)}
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
