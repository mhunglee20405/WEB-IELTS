"use client";

import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, MessageSquareText, Star } from "lucide-react";
import {
  buttonVariants,
  MetaTag,
  ModalDialog,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  StatusBadge,
  Toolbar,
  type BadgeStatus,
} from "@/components/ui";
import { feedbacksApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { adminKeys } from "@/lib/api/query-keys";
import { UpdateFeedbackStatusFormSchema } from "@/lib/api/schemas";
import type { FeedbackCategory, FeedbackItem, FeedbackStatus } from "@/lib/api/types";
import { formatVnDateTime } from "@/lib/time/vn-time";

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  CONTENT: "Nội dung học & đề thi",
  SYSTEM_BUG: "Lỗi hệ thống",
  TEACHING: "Giảng dạy",
  FEATURE_REQUEST: "Đề xuất tính năng",
  OTHER: "Khác",
};

const STATUS_LABELS: Record<FeedbackStatus, string> = {
  NEW: "Mới tiếp nhận",
  REVIEWED: "Đang xem xét",
  RESOLVED: "Đã giải quyết",
};

const STATUS_BADGE_MAP: Record<FeedbackStatus, BadgeStatus> = {
  NEW: "upcoming",
  REVIEWED: "pending",
  RESOLVED: "approved",
};

function TriageFeedbackForm({
  item,
  onClose,
  onUpdated,
}: {
  item: FeedbackItem;
  onClose: () => void;
  onUpdated: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<FeedbackStatus>(item.status);
  const [adminNote, setAdminNote] = useState(item.adminNote ?? "");
  const [fieldError, setFieldError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: { status: FeedbackStatus; adminNote?: string }) =>
      feedbacksApi.updateStatus(item.id, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.feedbacksRoot });
      onUpdated("Đã cập nhật trạng thái xử lý góp ý ẩn danh.");
      onClose();
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = UpdateFeedbackStatusFormSchema.safeParse({
      status,
      adminNote: adminNote.trim() || undefined,
    });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật chưa hợp lệ.");
      return;
    }
    setFieldError(null);
    mutation.mutate(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {fieldError ? (
        <div role="alert" className="rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs font-medium text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]">
          {fieldError}
        </div>
      ) : null}

      {mutation.isError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[2px] border border-[#B3261E]/30 bg-[#FCE9E7] px-3.5 py-2.5 text-xs font-medium text-[#B3261E] sm:text-sm dark:border-[#FF9389]/30 dark:bg-[#361515] dark:text-[#FF9389]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{getFriendlyErrorMessage(mutation.error)}</span>
        </div>
      ) : null}

      <div className="space-y-1 rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-3.5 py-3 text-xs text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
        <p className="font-semibold text-[#17161C] dark:text-[#F5F5F5]">
          {CATEGORY_LABELS[item.category]} · Ẩn danh
        </p>
        <p className="whitespace-pre-wrap text-[#17161C] dark:text-[#E2E0E8]">{item.content}</p>
      </div>

      <div>
        <label htmlFor="triage-feedback-status" className="block text-xs font-semibold text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
          Trạng thái xử lý
        </label>
        <select
          id="triage-feedback-status"
          value={status}
          onChange={(e) => setStatus(e.target.value as FeedbackStatus)}
          className="lms-input mt-1.5 h-11"
        >
          <option value="NEW">Mới tiếp nhận</option>
          <option value="REVIEWED">Đang xem xét</option>
          <option value="RESOLVED">Đã giải quyết</option>
        </select>
      </div>

      <div>
        <label htmlFor="triage-feedback-note" className="block text-xs font-semibold text-[#17161C] sm:text-sm dark:text-[#E2E0E8]">
          Ghi chú nội bộ (tùy chọn)
        </label>
        <textarea
          id="triage-feedback-note"
          rows={3}
          maxLength={1000}
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder="Ghi nhận hướng xử lý hoặc phân công kiểm tra..."
          className="lms-input mt-1.5"
        />
      </div>

      <div className="flex justify-end gap-2 border-t border-[#E2E0E8] pt-4 dark:border-[#2B2936]">
        <button
          type="button"
          onClick={onClose}
          className={buttonVariants({ variant: "secondary", size: "md" })}
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={mutation.isPending}
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          {mutation.isPending ? "Đang lưu..." : "Lưu trạng thái"}
        </button>
      </div>
    </form>
  );
}

export default function AdminFeedbacksPage() {
  const [statusFilter, setStatusFilter] = useState<"all" | FeedbackStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | FeedbackCategory>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [selectedItem, setSelectedItem] = useState<FeedbackItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const trimmedSearch = searchTerm.trim();

  const query = useQuery({
    queryKey: adminKeys.feedbacks(
      statusFilter === "all" ? undefined : statusFilter,
      categoryFilter === "all" ? undefined : categoryFilter,
      trimmedSearch,
      page,
    ),
    queryFn: () =>
      feedbacksApi.list({
        status: statusFilter === "all" ? undefined : statusFilter,
        category: categoryFilter === "all" ? undefined : categoryFilter,
        search: trimmedSearch || undefined,
        page,
        limit: 20,
      }),
    placeholderData: keepPreviousData,
  });

  const items = query.data?.items ?? [];
  const unreadCount = query.data?.unreadCount ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Hộp thư"
        title="góp ý học viên"
        subtitle="Tiếp nhận và xử lý góp ý ẩn danh từ học viên."
      />

      {notice ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[2px] border border-[#0B6E4F]/30 bg-[#E3F3EC] px-4 py-3 text-sm font-medium text-[#0B6E4F] dark:border-[#5FD3A6]/30 dark:bg-[#0E2E24] dark:text-[#5FD3A6]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{notice}</span>
        </div>
      ) : null}

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2.5">
          <MetaTag variant={unreadCount > 0 ? "warning" : "neutral"}>
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden={true} />
            {unreadCount} góp ý mới chưa xử lý
          </MetaTag>

          <select
            aria-label="Lọc theo trạng thái"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "all" | FeedbackStatus);
              setPage(1);
            }}
            className="lms-input h-11 w-full text-sm sm:w-44"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="NEW">Mới tiếp nhận</option>
            <option value="REVIEWED">Đang xem xét</option>
            <option value="RESOLVED">Đã giải quyết</option>
          </select>

          <select
            aria-label="Lọc theo phân loại"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as "all" | FeedbackCategory);
              setPage(1);
            }}
            className="lms-input h-11 w-full text-sm sm:w-44"
          >
            <option value="all">Tất cả phân loại</option>
            <option value="CONTENT">Nội dung học &amp; đề thi</option>
            <option value="SYSTEM_BUG">Lỗi hệ thống</option>
            <option value="TEACHING">Giảng dạy</option>
            <option value="FEATURE_REQUEST">Đề xuất tính năng</option>
            <option value="OTHER">Khác</option>
          </select>
        </div>

        <SearchInput
          id="admin-feedback-search"
          label="Tìm kiếm theo nội dung góp ý"
          placeholder="Tìm kiếm trong nội dung góp ý..."
          value={searchTerm}
          onChange={(next) => {
            setSearchTerm(next);
            setPage(1);
          }}
        />
      </Toolbar>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={items.length === 0}
        onRetry={() => void query.refetch()}
        loadingLabel="Đang tải danh sách góp ý..."
        emptyTitle="Chưa có góp ý nào phù hợp"
        emptyDescription="Thay đổi bộ lọc tìm kiếm hoặc chờ học viên gửi góp ý ẩn danh mới."
      >
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id}>
              <article className="lms-card space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <MetaTag variant="neutral">Ẩn danh</MetaTag>
                    <MetaTag variant="info">{CATEGORY_LABELS[item.category]}</MetaTag>
                    {item.rating !== null && item.rating !== undefined ? (
                      <MetaTag variant="warning">
                        <Star className="h-3.5 w-3.5 fill-[#855400] text-[#855400] dark:fill-[#F2BD55] dark:text-[#F2BD55]" aria-hidden={true} />
                        {item.rating}/5 sao
                      </MetaTag>
                    ) : null}
                    <StatusBadge
                      status={STATUS_BADGE_MAP[item.status]}
                      labelOverride={STATUS_LABELS[item.status]}
                    />
                    <time
                      dateTime={item.createdAt}
                      className="text-xs tabular-nums text-[#66636F] dark:text-[#A39FB0]"
                    >
                      {formatVnDateTime(item.createdAt)}
                    </time>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className={buttonVariants({ variant: "secondary", size: "sm" })}
                  >
                    Cập nhật trạng thái
                  </button>
                </div>

                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#17161C] dark:text-[#F5F5F5]">
                  {item.content}
                </p>

                {item.adminNote ? (
                  <div className="rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-3.5 py-2.5 text-xs text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
                    <span className="font-semibold text-[#17161C] dark:text-[#F5F5F5]">Ghi chú quản trị: </span>
                    <span className="whitespace-pre-wrap">{item.adminNote}</span>
                  </div>
                ) : null}
              </article>
            </li>
          ))}
        </ul>

        {query.data ? (
          <Pagination
            page={query.data.page}
            totalPages={query.data.totalPages}
            totalItems={query.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </QueryState>

      <ModalDialog
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title="Xử lý góp ý ẩn danh"
      >
        {selectedItem ? (
          <TriageFeedbackForm
            key={selectedItem.id}
            item={selectedItem}
            onClose={() => setSelectedItem(null)}
            onUpdated={setNotice}
          />
        ) : null}
      </ModalDialog>
    </div>
  );
}
