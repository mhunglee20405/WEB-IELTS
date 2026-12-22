"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, FileClock, RotateCcw, ShieldCheck } from "lucide-react";
import {
  buttonVariants,
  DataTable,
  MetaTag,
  ModalDialog,
  PageHeader,
  Pagination,
  QueryState,
  StatusBadge,
  TabPanel,
  Tabs,
  Toolbar,
  type DataTableColumn,
  type TabItem,
} from "@/components/ui";
import { penaltiesApi } from "@/lib/api/endpoints";
import { auditApi } from "@/lib/api/endpoints/audit";
import { getFriendlyErrorMessage } from "@/lib/api/error";
import { adminKeys } from "@/lib/api/query-keys";
import { ReversePenaltyFormSchema } from "@/lib/api/schemas";
import type { AuditLogItem, PenaltyRecord } from "@/lib/api/types";
import { fetchAllPenaltiesForAudit } from "@/lib/teacher/data-helpers";
import { formatVnDateTime } from "@/lib/time/vn-time";

type AuditSection = "penalties" | "system_logs";
type AuditFilter = "all" | "active" | "reversed";

const SECTION_TABS: readonly TabItem<AuditSection>[] = [
  { id: "penalties", label: "Điểm phạt & Hoàn tác" },
  { id: "system_logs", label: "Nhật ký hệ thống" },
];

const AUDIT_TABS: readonly TabItem<AuditFilter>[] = [
  { id: "all", label: "Tất cả" },
  { id: "active", label: "Đang hiệu lực" },
  { id: "reversed", label: "Đã hoàn tác" },
];

function ReversePenaltyModalForm({
  penalty,
  onClose,
  onReversed,
}: {
  penalty: PenaltyRecord;
  onClose: () => void;
  onReversed: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: { reason: string }) => penaltiesApi.reverse(penalty.id, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.auditPenalties });
      await queryClient.invalidateQueries({ queryKey: adminKeys.auditLogsRoot });
      onReversed(
        `Đã hoàn tác điểm phạt (${penalty.assignmentTitle}) cho ${
          penalty.studentName ?? penalty.studentId
        } và ghi nhật ký kiểm toán.`,
      );
      onClose();
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = ReversePenaltyFormSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message ?? "Lý do không hợp lệ.");
      return;
    }
    setReasonError(null);
    mutation.mutate(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {mutation.isError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-none border border-[var(--semantic-error)]/30 bg-[var(--semantic-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-error)] sm:text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{getFriendlyErrorMessage(mutation.error)}</span>
        </div>
      ) : null}

      <div className="space-y-0.5 rounded-none border border-[var(--semantic-warn)]/30 bg-[var(--semantic-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--semantic-warn)]">
        <p className="font-semibold">Thao tác đặc quyền Quản trị viên (lưu nhật ký bất biến)</p>
        <p>
          Học viên: <strong>{penalty.studentName ?? penalty.studentId}</strong> · Bài tập:{" "}
          <strong>{penalty.assignmentTitle}</strong> (+{penalty.points} điểm)
        </p>
        <p>
          Lý do phạt ban đầu:{" "}
          {(() => {
            const raw = String(penalty.reason || "").trim();
            return !raw ||
              raw.toLowerCase().includes("overdue") ||
              raw.toLowerCase().includes("deadline") ||
              raw.toLowerCase().includes("assignment")
              ? "Trễ deadline"
              : raw;
          })()}
        </p>
      </div>

      <div>
        <label htmlFor="reverse-reason" className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
          Lý do hoàn tác bắt buộc <span className="text-[var(--semantic-error)]">*</span>
        </label>
        <textarea
          id="reverse-reason"
          rows={3}
          autoFocus
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError(null);
          }}
          aria-invalid={Boolean(reasonError)}
          aria-describedby={reasonError ? "reverse-reason-err" : undefined}
          placeholder="Ghi rõ căn cứ miễn/hoàn tác điểm phạt (tối thiểu 10 ký tự)..."
          className="lms-input mt-1.5 min-h-[88px] rounded-none text-sm"
        />
        {reasonError ? (
          <p id="reverse-reason-err" className="mt-1 text-xs font-medium text-[var(--semantic-error)]">
            {reasonError}
          </p>
        ) : null}
      </div>

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
        <button
          type="button"
          onClick={onClose}
          className={buttonVariants({ variant: "secondary", size: "md" })}
        >
          Giữ nguyên phạt
        </button>
        <button
          type="submit"
          disabled={mutation.isPending}
          className={buttonVariants({ variant: "danger", size: "md" })}
        >
          <RotateCcw className="h-4 w-4" aria-hidden={true} />
          {mutation.isPending ? "Đang hoàn tác..." : "Xác nhận hoàn tác phạt"}
        </button>
      </div>
    </form>
  );
}

export default function AdminAuditPage() {
  const sectionTabsPrefix = useId();
  const tabsPrefix = useId();
  const [section, setSection] = useState<AuditSection>("penalties");
  const [filter, setFilter] = useState<AuditFilter>("all");
  const [logPage, setLogPage] = useState(1);
  const [reversingPenalty, setReversingPenalty] = useState<PenaltyRecord | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const query = useQuery({
    queryKey: adminKeys.auditPenalties,
    queryFn: () => fetchAllPenaltiesForAudit(),
    enabled: section === "penalties",
  });

  const auditLogsQuery = useQuery({
    queryKey: adminKeys.auditLogs("all", "all", logPage),
    queryFn: () => auditApi.list({ page: logPage, limit: 20 }),
    enabled: section === "system_logs",
  });

  const auditLogColumns: DataTableColumn<AuditLogItem>[] = [
    {
      key: "action",
      header: "Hành động",
      renderCell: (row) => (
        <span className="inline-flex items-center rounded-none border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
          {row.action}
        </span>
      ),
    },
    {
      key: "actor",
      header: "Người thực hiện",
      renderCell: (row) => (
        <div className="leading-tight">
          <p className="text-sm font-semibold text-[var(--text-primary)]">{row.actor}</p>
          {row.actorEmail ? (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{row.actorEmail}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "entityType",
      header: "Loại đối tượng",
      renderCell: (row) => (
        <div className="leading-tight text-xs">
          <p className="font-semibold text-[var(--text-primary)]">{row.entityType}</p>
          {row.entityId ? (
            <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">{row.entityId}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "createdAt",
      header: "Thời gian ghi nhận",
      align: "end",
      renderCell: (row) => (
        <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
          {formatVnDateTime(row.createdAt)}
        </span>
      ),
    },
  ];

  const stats = useMemo(() => {
    const all = query.data ?? [];
    const active = all.filter((p) => !p.reversed);
    const reversedCount = all.length - active.length;
    const activePoints = active.reduce((sum, p) => sum + p.points, 0);
    return { total: all.length, activeCount: active.length, reversedCount, activePoints };
  }, [query.data]);

  const rows = useMemo(() => {
    const all = query.data ?? [];
    if (filter === "active") return all.filter((p) => !p.reversed);
    if (filter === "reversed") return all.filter((p) => p.reversed);
    return all;
  }, [query.data, filter]);

  const columns: DataTableColumn<PenaltyRecord>[] = [
    {
      key: "student",
      header: "Học viên & Bài tập",
      renderCell: (row) => (
        <div className="leading-tight">
          <p className="text-sm font-semibold text-[var(--text-primary)]">{row.studentName ?? row.studentId}</p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{row.assignmentTitle}</p>
          {row.courseTitle ? <p className="text-[11px] text-[var(--text-muted)]">{row.courseTitle}</p> : null}
        </div>
      ),
    },
    {
      key: "points",
      header: "Điểm",
      renderCell: (row) => <span className="font-bold text-[var(--semantic-error)] tabular-nums">+{row.points}</span>,
    },
    {
      key: "reason",
      header: "Lý do ghi nhận",
      renderCell: (row) => {
        const raw = String(row.reason || "").trim();
        const displayReason =
          !raw ||
          raw.toLowerCase().includes("overdue") ||
          raw.toLowerCase().includes("deadline") ||
          raw.toLowerCase().includes("assignment")
            ? "Trễ deadline"
            : raw;
        return (
          <div className="max-w-xs leading-tight text-xs">
            <p className="font-semibold text-[var(--text-primary)]">{displayReason}</p>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{formatVnDateTime(row.occurredAt)}</p>
          </div>
        );
      },
    },
    {
      key: "audit",
      header: "Trạng thái & Dấu vết kiểm toán",
      renderCell: (row) =>
        row.reversed ? (
          <div className="space-y-0.5 leading-tight text-xs">
            <StatusBadge status="reversed" />
            <p className="text-[var(--text-secondary)]">
              Hoàn tác bởi: <strong className="text-[var(--text-primary)]">{row.reversedBy ?? "Admin"}</strong>
            </p>
            {row.reversalReason ? (
              <p className="text-[var(--text-muted)]">Lý do: {row.reversalReason}</p>
            ) : null}
          </div>
        ) : (
          <StatusBadge status="overdue" labelOverride="Đang hiệu lực" />
        ),
    },
    {
      key: "actions",
      header: "Can thiệp",
      align: "end",
      renderCell: (row) =>
        !row.reversed ? (
          <button
            type="button"
            onClick={() => setReversingPenalty(row)}
            className={buttonVariants({ variant: "danger", size: "sm" })}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
            Hoàn tác phạt
          </button>
        ) : (
          <span className="text-xs font-medium text-[var(--text-muted)]">Đã khóa kiểm toán</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Kiểm toán"
        title="& Hoàn tác điểm phạt"
        subtitle="Giám sát điểm phạt quá hạn, hoàn tác có lưu vết và tra cứu nhật ký hệ thống."
      />

      <Tabs
        idPrefix={sectionTabsPrefix}
        ariaLabel="Chọn phân mục kiểm toán hệ thống"
        items={SECTION_TABS}
        value={section}
        hasPanels={false}
        onChange={setSection}
      />

      {section === "penalties" ? (
        <>
          <section aria-label="Thống kê sổ kiểm toán" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <article className="lms-card rounded-none gap-2 px-5 py-4">
              <span className="text-[13px] font-medium text-[var(--text-muted)]">
                Tổng bản ghi phạt
              </span>
              <strong className="text-[28px] font-bold leading-none tabular-nums text-[var(--text-primary)]">
                {stats.total}
              </strong>
            </article>
            <article className="lms-card rounded-none gap-2 px-5 py-4">
              <span className="text-[13px] font-medium text-[var(--text-muted)]">
                Phạt đang áp dụng
              </span>
              <strong className="text-[28px] font-bold leading-none tabular-nums text-[var(--semantic-error)]">
                {stats.activeCount}{" "}
                <span className="text-sm font-semibold">
                  ({stats.activePoints > 0 ? `+${stats.activePoints}` : "0"} đ)
                </span>
              </strong>
            </article>
            <article className="lms-card rounded-none gap-2 px-5 py-4">
              <span className="text-[13px] font-medium text-[var(--text-muted)]">
                Phạt đã gỡ bỏ
              </span>
              <strong className="text-[28px] font-bold leading-none tabular-nums text-[var(--semantic-pass)]">
                {stats.reversedCount}
              </strong>
            </article>
          </section>

          {feedback ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-none border border-[var(--semantic-pass)]/30 bg-[var(--semantic-pass-bg)] px-4 py-3 text-sm font-medium text-[var(--semantic-pass)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden={true} />
              <span>{feedback}</span>
            </div>
          ) : null}

          <Toolbar
            tabs={
              <Tabs
                idPrefix={tabsPrefix}
                ariaLabel="Lọc trạng thái kiểm toán phạt"
                items={AUDIT_TABS}
                value={filter}
                onChange={setFilter}
              />
            }
          >
            <MetaTag variant="neutral" className="whitespace-normal">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden={true} />
              Quản trị viên và giảng viên phụ trách có thể hoàn tác điểm phạt
            </MetaTag>
          </Toolbar>

          <TabPanel idPrefix={tabsPrefix} value={filter} activeValue={filter}>
            <QueryState
              isLoading={query.isLoading}
              isError={query.isError}
              error={query.error}
              onRetry={() => void query.refetch()}
              loadingLabel="Đang tải sổ kiểm toán điểm phạt..."
            >
              <DataTable
                caption={`Nhật ký điểm phạt toàn hệ thống (${rows.length})`}
                columns={columns}
                rows={rows}
                getRowKey={(row) => row.id}
                emptyTitle="Không có bản ghi điểm phạt nào"
                emptyDescription="Chưa phát sinh điểm phạt hoặc không có mục nào khớp bộ lọc."
              />
            </QueryState>
          </TabPanel>
        </>
      ) : (
        <section aria-label="Nhật ký kiểm toán hệ thống" className="space-y-3">
          <Toolbar>
            <MetaTag variant="neutral">
              <FileClock className="h-3.5 w-3.5 text-[var(--semantic-info)]" aria-hidden={true} />
              Nhật ký hoạt động bất biến toàn hệ thống
            </MetaTag>
          </Toolbar>

          <QueryState
            isLoading={auditLogsQuery.isLoading}
            isError={auditLogsQuery.isError}
            error={auditLogsQuery.error}
            onRetry={() => void auditLogsQuery.refetch()}
            loadingLabel="Đang tải nhật ký hệ thống..."
          >
            <DataTable
              caption={`Nhật ký hệ thống (${auditLogsQuery.data?.total ?? 0})`}
              columns={auditLogColumns}
              rows={auditLogsQuery.data?.items ?? []}
              getRowKey={(row) => row.id}
              emptyTitle="Chưa có nhật ký hệ thống nào"
              emptyDescription="Các thao tác quản trị và bảo mật sẽ được lưu vết tự động tại đây."
            />

            {auditLogsQuery.data ? (
              <Pagination
                page={auditLogsQuery.data.page}
                totalPages={auditLogsQuery.data.totalPages}
                totalItems={auditLogsQuery.data.total}
                onPageChange={setLogPage}
              />
            ) : null}
          </QueryState>
        </section>
      )}

      <ModalDialog
        open={Boolean(reversingPenalty)}
        onClose={() => setReversingPenalty(null)}
        title="Hoàn tác điểm phạt có kiểm toán"
      >
        {reversingPenalty ? (
          <ReversePenaltyModalForm
            key={reversingPenalty.id}
            penalty={reversingPenalty}
            onClose={() => setReversingPenalty(null)}
            onReversed={setFeedback}
          />
        ) : null}
      </ModalDialog>
    </div>
  );
}
