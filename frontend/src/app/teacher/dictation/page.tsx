"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Headphones,
  Layers,
  Pencil,
  Plus,
  Scissors,
  Send,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  buttonVariants,
  ConfirmDialog,
  FilterToolbar,
  ModalDialog,
  PageHeader,
  QueryState,
  SearchInput,
  Tabs,
} from "@/components/ui";
import { dictationApi, teacherExamTestsApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { dictationKeys, examKeys } from "@/lib/api/query-keys";
import type {
  DictationExerciseDetail,
  DictationExerciseSummary,
  ExamTestStatus,
} from "@/lib/api/types";
import {
  countDictationWords,
  DICTATION_LONG_SENTENCE_WORD_LIMIT,
  isLongDictationSentence,
} from "@/lib/dictation/dictation-engine";

type SourceTab = "LISTENING" | "SHORT_DRILL";
type StatusTab = "ALL" | ExamTestStatus;

const DIFFICULTY_LABELS: Record<string, string> = {
  FOUNDATION: "Nền tảng (5.0–5.5)",
  INTERMEDIATE: "Trung cấp (6.0)",
  TARGET_65: "Mục tiêu 6.5",
  TARGET_75_PLUS: "Nâng cao 7.5+",
};

export default function TeacherDictationListPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [sourceTab, setSourceTab] = useState<SourceTab>("LISTENING");
  const [statusTab, setStatusTab] = useState<StatusTab>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const limit = 15;
  const [deletingItem, setDeletingItem] = useState<DictationExerciseSummary | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [splittingKey, setSplittingKey] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [selectedTestId, setSelectedTestId] = useState("");
  const [selectedPartId, setSelectedPartId] = useState("");
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const listQuery = useQuery({
    queryKey: dictationKeys.teacherList(
      statusTab === "ALL" ? undefined : statusTab,
      undefined,
      search.trim() || undefined,
      page,
      sourceTab === "SHORT_DRILL" ? "SHORT_DRILL" : undefined,
      sourceTab === "LISTENING" ? "SHORT_DRILL" : undefined,
    ),
    queryFn: () =>
      dictationApi.teacherList({
        status: statusTab === "ALL" ? undefined : statusTab,
        kind: sourceTab === "SHORT_DRILL" ? "SHORT_DRILL" : undefined,
        excludeKind: sourceTab === "LISTENING" ? "SHORT_DRILL" : undefined,
        search: search.trim() || undefined,
        page,
        limit,
      }),
  });

  const expandedDetailQuery = useQuery({
    queryKey: dictationKeys.teacherDetail(expandedId ?? ""),
    queryFn: () => dictationApi.teacherGetById(expandedId!),
    enabled: Boolean(expandedId),
  });

  const listeningTestsQuery = useQuery({
    queryKey: examKeys.teacherBankList("LISTENING", undefined, "", 1),
    queryFn: () => teacherExamTestsApi.list({ skill: "LISTENING", limit: 50 }),
    enabled: importModalOpen,
  });

  const selectedTestDetailQuery = useQuery({
    queryKey: examKeys.teacherTestDetail(selectedTestId),
    queryFn: () => teacherExamTestsApi.getById(selectedTestId),
    enabled: importModalOpen && Boolean(selectedTestId),
  });

  const importMutation = useMutation({
    mutationFn: () =>
      dictationApi.importFromListening({
        examTestId: selectedTestId,
        ...(selectedPartId ? { partId: selectedPartId } : {}),
      }),
    onSuccess: (created) => {
      queryClient.setQueryData(dictationKeys.teacherDetail(created.id), created);
      void queryClient.invalidateQueries({ queryKey: dictationKeys.root });
      setImportModalOpen(false);
      setSelectedTestId("");
      setSelectedPartId("");
      setBanner({
        type: "success",
        text: `Đã nhập bản nháp "${created.title}" (${created.sentenceCount} câu).`,
      });
      router.push(`/teacher/dictation/${encodeURIComponent(created.id)}/edit`);
    },
    onError: (err) => setBanner({ type: "error", text: getFriendlyErrorMessage(err) }),
  });

  const splitSentenceMutation = useMutation({
    mutationFn: (vars: { exerciseId: string; sentenceId: string }) =>
      dictationApi.splitSentence(vars.exerciseId, vars.sentenceId),
    onMutate: (vars) => setSplittingKey(`${vars.exerciseId}:${vars.sentenceId}`),
    onSuccess: (updated: DictationExerciseDetail) => {
      queryClient.setQueryData(dictationKeys.teacherDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: dictationKeys.root });
      setBanner({
        type: "success",
        text: `Đã tách câu thành công. Còn ${updated.longSentenceCount ?? 0} câu dài hơn ${DICTATION_LONG_SENTENCE_WORD_LIMIT} từ.`,
      });
    },
    onError: (err) => setBanner({ type: "error", text: getFriendlyErrorMessage(err) }),
    onSettled: () => setSplittingKey(null),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => dictationApi.teacherPublish(id),
    onSuccess: (updated) => {
      queryClient.setQueryData(dictationKeys.teacherDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: dictationKeys.root });
      setBanner({ type: "success", text: `Đã xuất bản bài "${updated.title}".` });
    },
    onError: (err) => setBanner({ type: "error", text: getFriendlyErrorMessage(err) }),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => dictationApi.teacherArchive(id),
    onSuccess: (updated) => {
      queryClient.setQueryData(dictationKeys.teacherDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: dictationKeys.root });
      setBanner({ type: "success", text: `Đã lưu trữ bài "${updated.title}".` });
    },
    onError: (err) => setBanner({ type: "error", text: getFriendlyErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => dictationApi.teacherDelete(id),
    onSuccess: () => {
      const deletedTitle = deletingItem?.title ?? "";
      void queryClient.invalidateQueries({ queryKey: dictationKeys.root });
      setDeletingItem(null);
      setBanner({ type: "success", text: `Đã xóa bài "${deletedTitle}".` });
    },
    onError: (err) => {
      setDeletingItem(null);
      setBanner({ type: "error", text: getFriendlyErrorMessage(err) });
    },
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

  const listeningTests = listeningTestsQuery.data?.items ?? [];
  const selectedTestParts = selectedTestDetailQuery.data?.parts ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Nghe chép chính tả"
        title="Quản lý bài Dictation"
        subtitle="Nhập transcript từ đề Listening, rà soát các câu dài hơn 25 từ để tách đôi và soạn bài câu ngắn (Short Drill)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/teacher/assignments/new?goal=DICTATION" className={buttonVariants({ size: "sm" })}>Giao nghe chép mỗi ngày</Link>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setImportModalOpen(true)}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Nhập từ đề Listening
            </Button>
            <Link
              href={
                sourceTab === "SHORT_DRILL"
                  ? "/teacher/dictation/new?kind=SHORT_DRILL"
                  : "/teacher/dictation/new"
              }
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {sourceTab === "SHORT_DRILL"
                ? "Tạo bài câu ngắn"
                : "Tạo bài Dictation mới"}
            </Link>
          </div>
        }
      />

      {banner && (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={
            banner.type === "success"
              ? "flex items-center justify-between gap-2 rounded-none border border-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] px-4 py-2.5 text-sm font-medium text-[var(--semantic-pass)]"
              : "flex items-center justify-between gap-2 rounded-none border border-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-4 py-2.5 text-sm font-medium text-[var(--semantic-error)]"
          }
        >
          <span className="flex items-center gap-2">
            {banner.type === "success" && (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold underline"
          >
            Đóng
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-2">
        <Tabs<SourceTab>
          ariaLabel="Phân loại nguồn bài nghe chép"
          hasPanels={false}
          value={sourceTab}
          onChange={(next) => {
            setSourceTab(next);
            setPage(1);
            setExpandedId(null);
          }}
          items={[
            { id: "LISTENING", label: "Từ bài Listening" },
            { id: "SHORT_DRILL", label: "Bài câu ngắn" },
          ]}
        />
        {sourceTab !== "SHORT_DRILL" && (
          <Link
            href="/teacher/dictation/new?kind=SHORT_DRILL"
            className={buttonVariants({ variant: "soft", size: "sm" })}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Tạo bài câu ngắn
          </Link>
        )}
      </div>

      <FilterToolbar
        tabs={
          <Tabs<StatusTab>
            ariaLabel="Lọc theo trạng thái bài nghe chép"
            hasPanels={false}
            value={statusTab}
            onChange={(next) => {
              setStatusTab(next);
              setPage(1);
            }}
            items={[
              { id: "ALL", label: "Tất cả" },
              { id: "PUBLISHED", label: "Đã xuất bản" },
              { id: "DRAFT", label: "Bản nháp" },
              { id: "ARCHIVED", label: "Lưu trữ" },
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
          placeholder="Tìm theo tên bài nghe chép..."
          className="sm:w-64"
        />
      </FilterToolbar>

      <QueryState
        isLoading={listQuery.isLoading || isAdjustingOutOfBoundsPage}
        isError={listQuery.isError}
        error={listQuery.error}
        isEmpty={!isAdjustingOutOfBoundsPage && items.length === 0}
        emptyTitle="Chưa có bài nghe chép chính tả nào"
        emptyDescription="Bấm 'Nhập từ đề Listening' hoặc 'Tạo bài câu ngắn' để thêm bài mới cho học viên."
        onRetry={() => void listQuery.refetch()}
      >
        <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] bg-[var(--surface-card)]">
          {items.map((item) => {
            const isExpanded = expandedId === item.id;
            const expandedDetail =
              isExpanded && expandedDetailQuery.data?.id === item.id
                ? expandedDetailQuery.data
                : null;
            const longCount = item.longSentenceCount ?? 0;

            return (
              <article key={item.id} className="space-y-3 px-5 py-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          item.status === "PUBLISHED"
                            ? "success"
                            : item.status === "DRAFT"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {item.status === "PUBLISHED"
                          ? "Đã xuất bản"
                          : item.status === "DRAFT"
                            ? "Bản nháp"
                            : "Lưu trữ"}
                      </Badge>
                      {item.hasUnpublishedDraft && (
                        <Badge variant="warning">Có bản nháp mới</Badge>
                      )}
                      {item.kind === "FULL_TEST" && (
                        <Badge variant="info">Full Test</Badge>
                      )}
                      {item.kind === "SHORT_DRILL" && (
                        <Badge variant="neutral">Câu ngắn</Badge>
                      )}
                      <Badge variant="info">
                        {DIFFICULTY_LABELS[item.difficulty] ?? item.difficulty}
                      </Badge>
                      {longCount > 0 && (
                        <Badge variant="warning">
                          <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden="true" />
                          {longCount} câu quá dài
                        </Badge>
                      )}
                      <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </h2>
                    </div>

                    {item.subtitle && (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {item.subtitle}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                        {item.sentenceCount} câu
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                        {item.hasAudio ? "Có file audio" : "Giọng đọc tự động (TTS)"}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setExpandedId((prev) => (prev === item.id ? null : item.id))
                      }
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Xem câu
                    </Button>

                    <Link
                      href={`/teacher/dictation/${encodeURIComponent(item.id)}/edit`}
                      className={buttonVariants({ variant: "secondary", size: "sm" })}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Chỉnh sửa
                    </Link>

                    {(item.status !== "PUBLISHED" || item.hasUnpublishedDraft) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={publishMutation.isPending}
                        onClick={() => publishMutation.mutate(item.id)}
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        {item.hasUnpublishedDraft ? "Xuất bản bản nháp" : "Xuất bản"}
                      </Button>
                    )}

                    {item.status === "PUBLISHED" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        loading={archiveMutation.isPending}
                        onClick={() => archiveMutation.mutate(item.id)}
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Lưu trữ
                      </Button>
                    )}

                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => setDeletingItem(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Xóa
                    </Button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    {expandedDetailQuery.isLoading ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        Đang tải danh sách câu...
                      </p>
                    ) : expandedDetail ? (
                      <div className="space-y-2">
                        {expandedDetail.sentences.map((s) => {
                          const words = countDictationWords(s.text);
                          const isLong = isLongDictationSentence(s.text);
                          const isSplitting = splittingKey === `${item.id}:${s.id}`;
                          return (
                            <div
                              key={s.id}
                              className="flex flex-col gap-2 border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                                  <span className="font-mono text-[var(--text-primary)]">
                                    #{s.order} ({words} từ)
                                  </span>
                                  {s.sectionOrdinal && (
                                    <Badge variant="neutral">
                                      Section {s.sectionOrdinal}
                                    </Badge>
                                  )}
                                  {isLong && (
                                    <Badge variant="warning">
                                      Câu dài hơn 25 từ khó chép trong một lần nghe. Nên tách đôi.
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-sm text-[var(--text-primary)]">
                                  {s.text}
                                </p>
                              </div>
                              {isLong && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  loading={isSplitting}
                                  onClick={() =>
                                    splitSentenceMutation.mutate({
                                      exerciseId: item.id,
                                      sentenceId: s.id,
                                    })
                                  }
                                >
                                  <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                                  Tách thành 2 câu
                                </Button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--semantic-error)]">
                        Không tải được chi tiết bài nghe chép.
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {data && data.totalPages > 1 && (
            <div className="flex items-center justify-between bg-[var(--surface-card)] px-5 py-3 text-xs text-[var(--text-secondary)]">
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

      <ModalDialog
        open={importModalOpen}
        title="Nhập transcript từ đề Listening"
        description="Hệ thống tự động bỏ nhãn người nói, gỡ thẻ [Q1]..[/Q1], lấy mốc [mm:ss] hoặc chia thời lượng theo số từ."
        onClose={() => {
          setImportModalOpen(false);
          setSelectedTestId("");
          setSelectedPartId("");
        }}
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="import-listening-test"
              className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
            >
              Chọn đề Listening *
            </label>
            <select
              id="import-listening-test"
              value={selectedTestId}
              onChange={(e) => {
                setSelectedTestId(e.target.value);
                setSelectedPartId("");
              }}
              className="lms-input w-full"
            >
              <option value="">-- Chọn đề thi Listening --</option>
              {listeningTests.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.partCount} section)
                </option>
              ))}
            </select>
          </div>

          {selectedTestId && (
            <div>
              <label
                htmlFor="import-listening-part"
                className="mb-1 block text-xs font-semibold text-[var(--text-primary)]"
              >
                Phạm vi nhập
              </label>
              <select
                id="import-listening-part"
                value={selectedPartId}
                onChange={(e) => setSelectedPartId(e.target.value)}
                className="lms-input w-full"
              >
                <option value="">Toàn bộ đề (Full Test Dictation)</option>
                {selectedTestParts.map((part) => (
                  <option key={part.id} value={part.id}>
                    Section {part.partNumber}: {part.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setImportModalOpen(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!selectedTestId}
              loading={importMutation.isPending}
              onClick={() => importMutation.mutate()}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Nhập bản nháp
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deletingItem)}
        title={`Xóa bài "${deletingItem?.title ?? ""}"?`}
        description="Bài nghe chép chính tả và tiến độ luyện tập liên quan sẽ bị xóa vĩnh viễn."
        confirmLabel="Xác nhận xóa"
        cancelLabel="Hủy"
        variant="danger"
        isSubmitting={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingItem) deleteMutation.mutate(deletingItem.id);
        }}
        onClose={() => setDeletingItem(null)}
      />
    </div>
  );
}
