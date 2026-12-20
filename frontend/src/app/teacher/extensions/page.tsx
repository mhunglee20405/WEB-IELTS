"use client";

import { collectPages } from "@/lib/api/collect-pages";
import { useMemo, useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, ShieldAlert, XCircle } from "lucide-react";
import {
  buttonVariants,
  DataTable,
  MetaTag,
  PageHeader,
  Pagination,
  QueryState,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { extensionsApi, systemApi } from "@/lib/api/endpoints";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { systemKeys, teacherKeys } from "@/lib/api/query-keys";
import { MAX_EXTENSIONS_PER_MONTH, type ExtensionRequestItem } from "@/lib/api/types";
import { formatDateKeyVi, formatVnDateTime } from "@/lib/time/vn-time";

interface PendingGroup {
  key: string;
  isBatch: boolean;
  batchGroupId?: string;
  targetDateVn?: string;
  studentName: string;
  reason: string;
  createdAt: string;
  items: ExtensionRequestItem[];
}

function groupPendingRequests(items: ExtensionRequestItem[]): PendingGroup[] {
  const map = new Map<string, PendingGroup>();
  const order: string[] = [];

  for (const item of items) {
    if (item.status !== "pending") continue;
    const isBatch = Boolean(item.batchGroupId);
    const key = isBatch ? `batch:${item.batchGroupId}` : `single:${item.id}`;
    const existing = map.get(key);
    if (existing) {
      existing.items.push(item);
      continue;
    }
    order.push(key);
    map.set(key, {
      key,
      isBatch,
      batchGroupId: item.batchGroupId,
      targetDateVn: item.targetDateVn,
      studentName: item.studentName ?? item.studentId,
      reason: item.reason,
      createdAt: item.createdAt,
      items: [item],
    });
  }

  return order.map((key) => map.get(key)!);
}

export default function TeacherExtensionsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [noteByKey, setNoteByKey] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<{ tone: "pass" | "error"; text: string } | null>(
    null,
  );

  const pendingQuery = useQuery({
    queryKey: teacherKeys.extensionsPending(1),
    queryFn: ({ signal }) => collectPages((page) => extensionsApi.listPending({ page, limit: 50 }, signal)),
  });

  const query = useQuery({
    queryKey: teacherKeys.extensionsAll(page),
    queryFn: () => extensionsApi.listAll({ page, limit: 20 }),
    placeholderData: keepPreviousData,
  });

  const academicSettingsQuery = useQuery({
    queryKey: systemKeys.settings,
    queryFn: () => systemApi.getSettings(),
  });

  const maxExtensionsPerMonth =
    academicSettingsQuery.data?.maxExtensionsPerMonth ?? MAX_EXTENSIONS_PER_MONTH;

  const reviewBatchMutation = useMutation({
    mutationFn: ({
      batchGroupId,
      expectedItems,
      status,
      reviewNote,
    }: {
      batchGroupId: string;
      expectedItems: string[];
      status: "approved" | "rejected";
      reviewNote?: string;
    }) => extensionsApi.reviewBatch(batchGroupId, { status, reviewNote, expectedItems }),
    onSuccess: async (res) => {
      setBanner({
        tone: "pass",
        text:
          res.status === "approved"
            ? `Đã duyệt yêu cầu gia hạn cả ngày (${res.updatedAssignmentsCount} bài tập, ${res.waivedDailyGoalsCount} mục tiêu).`
            : `Đã từ chối yêu cầu gia hạn cả ngày (${res.reviewedCount} hạng mục).`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["teacher", "extensions"] }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
      ]);
    },
    onError: (err) => {
      void pendingQuery.refetch();
      setBanner({ tone: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const decideSingleMutation = useMutation({
    mutationFn: ({
      id,
      decision,
      decisionNote,
    }: {
      id: string;
      decision: "approved" | "rejected";
      decisionNote: string;
    }) => extensionsApi.decide(id, { decision, decisionNote }),
    onSuccess: async (res) => {
      setBanner({
        tone: "pass",
        text:
          res.status === "approved"
            ? `Đã phê duyệt gia hạn cho "${res.assignmentTitle}".`
            : `Đã từ chối yêu cầu gia hạn cho "${res.assignmentTitle}".`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["teacher", "extensions"] }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
      ]);
    },
    onError: (err) => {
      setBanner({ tone: "error", text: getFriendlyErrorMessage(err) });
    },
  });

  const rows = query.data?.items ?? [];
  const pendingGroups = useMemo(
    () => groupPendingRequests(pendingQuery.data?.items ?? []),
    [pendingQuery.data],
  );
  const isActionPending =
    reviewBatchMutation.isPending || decideSingleMutation.isPending;

  const columns: DataTableColumn<ExtensionRequestItem>[] = [
    {
      key: "student",
      header: "Học viên & Bài tập",
      renderCell: (row) => (
        <div className="space-y-0.5">
          <p className="font-semibold text-[var(--text-primary)]">
            {row.studentName ?? row.studentId}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">{row.assignmentTitle}</p>
          {row.courseTitle ? (
            <p className="text-xs text-[var(--text-muted)]">{row.courseTitle}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "mode",
      header: "Hình thức",
      renderCell: (row) => (
        <MetaTag variant={row.approvalMode === "MANUAL_REVIEW" ? "warning" : "info"}>
          {row.approvalMode === "MANUAL_REVIEW" ? "Giảng viên duyệt" : "Tự duyệt"}
        </MetaTag>
      ),
    },
    {
      key: "reason",
      header: "Lý do & Ghi nhận hệ thống",
      renderCell: (row) => (
        <div className="max-w-md space-y-1 text-xs">
          <p className="text-[var(--text-primary)]">{row.reason}</p>
          {row.decisionNote ? (
            <p className="rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2.5 py-1 text-[var(--text-secondary)]">
              {row.decisionNote}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "requestedDueAt",
      header: "Hạn cũ → Hạn mới",
      renderCell: (row) => (
        <div className="text-xs tabular-nums">
          {row.dailyGoalId ? (
            <span className="font-medium text-[var(--text-secondary)]">
              Miễn trừ mục tiêu ngày{" "}
              {row.targetDateVn ? formatDateKeyVi(row.targetDateVn) : ""}
            </span>
          ) : (
            <>
              <p className="text-[var(--text-muted)]">
                Hạn cũ: {formatVnDateTime(row.currentDueAt)}
              </p>
              <p className="font-semibold text-[var(--accent-primary)]">
                → {formatVnDateTime(row.grantedDueAt || row.requestedDueAt)}
              </p>
            </>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => (
        <div className="space-y-1">
          <StatusBadge status={row.status} />
          <p className="text-xs tabular-nums text-[var(--text-muted)]">
            {formatVnDateTime(row.createdAt)}
          </p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Gia hạn"
        title="học viên"
        subtitle={`Hệ thống tự động duyệt tối đa ${maxExtensionsPerMonth} lượt gia hạn/tháng cho mỗi học viên; các yêu cầu vượt hạn mức sẽ chuyển tới giảng viên xét duyệt.`}
      />

      <p className="text-xs text-[var(--text-secondary)]">
        Hệ thống tự động duyệt tối đa {maxExtensionsPerMonth} lượt gia hạn/tháng cho mỗi học
        viên và gửi thông báo về cho giảng viên.
      </p>

      {banner ? (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          className={
            banner.tone === "error"
              ? "flex items-center gap-2 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-error)] bg-[var(--semantic-error-bg)] px-4 py-3 text-sm text-[var(--semantic-error)]"
              : "flex items-center gap-2 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-pass)] bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm text-[var(--semantic-pass)]"
          }
        >
          {banner.tone === "pass" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden={true} />
          )}
          <span>{banner.text}</span>
        </div>
      ) : null}

      {/* Pending Manual Review Section — shown only when there are PENDING items */}
      {pendingQuery.isError ? <button type="button" className={buttonVariants()} onClick={() => void pendingQuery.refetch()}>Tải lại danh sách chờ duyệt</button> : null}
      {!pendingQuery.isError && pendingGroups.length > 0 ? (
        <section
          aria-labelledby="pending-extensions-heading"
          className="space-y-3"
        >
          <div className="flex items-center gap-2">
            <h2
              id="pending-extensions-heading"
              className="text-[18px] font-semibold text-[var(--text-primary)]"
            >
              Cần xét duyệt ({pendingGroups.length})
            </h2>
            <MetaTag variant="warning">Thủ công</MetaTag>
          </div>

          <div className="space-y-3">
            {pendingGroups.map((group) => {
              const note = noteByKey[group.key] ?? "";
              return (
                <article
                  key={group.key}
                  className="rise-chamfer-16 space-y-3 rounded-none border border-[var(--border-subtle)] border-l-4 border-l-[var(--semantic-warn)] bg-[var(--surface-card)] p-4 sm:p-5"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          {group.studentName}
                        </h3>
                        <MetaTag variant="warning">
                          {group.isBatch
                            ? `Cả ngày ${group.targetDateVn ? formatDateKeyVi(group.targetDateVn) : ""}`
                            : "Bài lẻ"}
                        </MetaTag>
                        <StatusBadge status="pending" />
                        <span>{group.items.length} mục thuộc phạm vi xét duyệt</span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Lý do: {group.reason}
                      </p>
                    </div>
                    <p className="shrink-0 text-xs tabular-nums text-[var(--text-muted)]">
                      Gửi lúc {formatVnDateTime(group.createdAt)}
                    </p>
                  </div>

                  <ul className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                    {group.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-col gap-1 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.dailyGoalId ? (
                            <CalendarClock
                              className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                              aria-hidden={true}
                            />
                          ) : null}
                          <span className="font-medium text-[var(--text-primary)]">
                            {item.assignmentTitle}
                          </span>
                          {item.courseTitle ? (
                            <span className="text-[var(--text-muted)]">
                              · {item.courseTitle}
                            </span>
                          ) : null}
                        </div>
                        <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                          {item.dailyGoalId ? (
                            "Miễn trừ mục tiêu ngày"
                          ) : (
                            <>
                              {formatVnDateTime(item.currentDueAt)} →{" "}
                              <strong className="font-semibold text-[var(--accent-primary)]">
                                {formatVnDateTime(item.requestedDueAt)}
                              </strong>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <input
                      type="text"
                      aria-label={`Ghi chú xét duyệt cho ${group.studentName}`}
                      value={note}
                      onChange={(e) =>
                        setNoteByKey((prev) => ({
                          ...prev,
                          [group.key]: e.target.value,
                        }))
                      }
                      placeholder="Ghi chú phản hồi (tùy chọn)..."
                      className="lms-input h-10 flex-1 rounded-none text-xs sm:text-sm"
                    />

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {group.isBatch && group.batchGroupId ? (
                        <>
                          <button
                            type="button"
                            disabled={isActionPending}
                            onClick={() =>
                              reviewBatchMutation.mutate({
                                batchGroupId: group.batchGroupId!,
                                expectedItems: group.items.map((item) => item.reviewItem ?? item.id),
                                status: "approved",
                                reviewNote: note.trim() || undefined,
                              })
                            }
                            className={buttonVariants({ variant: "primary", size: "sm" })}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden={true} />
                            Duyệt cả ngày
                          </button>
                          <button
                            type="button"
                            disabled={isActionPending}
                            onClick={() =>
                              reviewBatchMutation.mutate({
                                batchGroupId: group.batchGroupId!,
                                expectedItems: group.items.map((item) => item.reviewItem ?? item.id),
                                status: "rejected",
                                reviewNote: note.trim() || undefined,
                              })
                            }
                            className={buttonVariants({ variant: "danger", size: "sm" })}
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden={true} />
                            Từ chối
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isActionPending}
                            onClick={() =>
                              decideSingleMutation.mutate({
                                id: group.items[0]!.id,
                                decision: "approved",
                                decisionNote: note.trim(),
                              })
                            }
                            className={buttonVariants({ variant: "primary", size: "sm" })}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden={true} />
                            Phê duyệt
                          </button>
                          <button
                            type="button"
                            disabled={isActionPending}
                            onClick={() =>
                              decideSingleMutation.mutate({
                                id: group.items[0]!.id,
                                decision: "rejected",
                                decisionNote: note.trim(),
                              })
                            }
                            className={buttonVariants({ variant: "danger", size: "sm" })}
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden={true} />
                            Từ chối
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="all-extensions-history-heading" className="space-y-3">
        <h2
          id="all-extensions-history-heading"
          className="text-[18px] font-semibold text-[var(--text-primary)]"
        >
          Lịch sử gia hạn ({query.data?.total ?? rows.length})
        </h2>

        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          onRetry={() => void query.refetch()}
          loadingLabel="Đang tải lịch sử gia hạn..."
        >
          <DataTable
            caption={`Danh sách lượt gia hạn bài tập (${query.data?.total ?? rows.length})`}
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            emptyTitle="Chưa có lượt xin gia hạn nào"
            emptyDescription={`Khi học viên sử dụng lượt xin gia hạn tự động (tối đa ${maxExtensionsPerMonth} lượt/tháng) hoặc gửi yêu cầu xét duyệt, bản ghi sẽ hiển thị tại đây.`}
          />

          {query.data && query.data.totalPages > 1 ? (
            <Pagination
              page={query.data.page}
              totalPages={query.data.totalPages}
              totalItems={query.data.total}
              onPageChange={setPage}
            />
          ) : null}
        </QueryState>
      </section>
    </div>
  );
}
