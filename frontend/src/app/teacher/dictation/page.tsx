"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Layers,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  buttonVariants,
  ConfirmDialog,
  FilterToolbar,
  PageHeader,
  QueryState,
  SearchInput,
  Tabs,
} from "@/components/ui";
import { dictationApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { dictationKeys } from "@/lib/api/query-keys";
import type { DictationExerciseSummary, ExamTestStatus } from "@/lib/api/types";

type StatusTab = "ALL" | ExamTestStatus;

const DIFFICULTY_LABELS: Record<string, string> = {
  FOUNDATION: "Nền tảng (5.0–5.5)",
  INTERMEDIATE: "Trung cấp (6.0)",
  TARGET_65: "Mục tiêu 6.5",
  TARGET_75_PLUS: "Nâng cao 7.5+",
};

export default function TeacherDictationListPage() {
  const queryClient = useQueryClient();
  const [statusTab, setStatusTab] = useState<StatusTab>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const limit = 15;
  const [deletingItem, setDeletingItem] = useState<DictationExerciseSummary | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const listQuery = useQuery({
    queryKey: dictationKeys.teacherList(
      statusTab === "ALL" ? undefined : statusTab,
      undefined,
      search.trim() || undefined,
      page,
    ),
    queryFn: () =>
      dictationApi.teacherList({
        status: statusTab === "ALL" ? undefined : statusTab,
        search: search.trim() || undefined,
        page,
        limit,
      }),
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

  // R13: Automatically step back to nearest valid page after deleting/archiving/filtering the last item on a page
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
        title="Quản lý bài Dictation"
        subtitle="Soạn thảo, tải lên audio và xuất bản bài nghe chép chính tả cho học viên luyện tập bằng bàn phím."
        actions={
          <Link
            href="/teacher/dictation/new"
            className={buttonVariants({ variant: "primary", size: "md" })}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tạo bài Dictation mới
          </Link>
        }
      />

      {banner && (
        <div
          role={banner.type === "error" ? "alert" : "status"}
          className={
            banner.type === "success"
              ? "flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800"
              : "flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800"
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
        emptyDescription="Bấm 'Tạo bài Dictation mới' để tạo bài luyện đầu tiên cho học viên."
        onRetry={() => void listQuery.refetch()}
      >
        <div className="lms-card divide-y divide-[#E2E0E8] p-0 dark:divide-[#2B2936]">
          {items.map((item) => (
            <article
              key={item.id}
              className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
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
                  <Badge variant="info">
                    {DIFFICULTY_LABELS[item.difficulty] ?? item.difficulty}
                  </Badge>
                  <h2 className="text-[15px] font-semibold text-black dark:text-white">
                    {item.title}
                  </h2>
                </div>

                {item.subtitle && (
                  <p className="text-xs text-[#66636F] dark:text-[#A5A2B2]">
                    {item.subtitle}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs text-[#47454F] dark:text-[#C9C7D1]">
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
            </article>
          ))}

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
