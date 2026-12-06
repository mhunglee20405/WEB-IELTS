"use client";

import { AlertTriangle, RotateCcw, ShieldAlert } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  DataTable,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { penaltiesApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import type { PenaltyRecord } from "@/lib/api/types";
import { formatVnDateTime } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

const PENALTY_COLUMNS: DataTableColumn<PenaltyRecord>[] = [
  {
    key: "assignment",
    header: "Bài tập & Khóa học",
    renderCell: (row) => (
      <div>
        <p className="font-semibold text-slate-900">{row.assignmentTitle}</p>
        {row.courseTitle ? (
          <p className="text-xs text-slate-600">{row.courseTitle}</p>
        ) : null}
      </div>
    ),
  },
  {
    key: "occurredAt",
    header: "Thời điểm ghi nhận (GMT+7)",
    renderCell: (row) => (
      <span className="text-xs text-slate-700">{formatVnDateTime(row.occurredAt)}</span>
    ),
  },
  {
    key: "points",
    header: "Điểm phạt",
    align: "end",
    renderCell: (row) => (
      <span
        className={cn(
          "inline-flex items-center rounded-md px-2 py-0.5 text-sm font-bold tabular-nums",
          row.reversed
            ? "bg-slate-100 text-slate-700 line-through"
            : "bg-red-50 text-red-900",
        )}
      >
        +{row.points}
      </span>
    ),
  },
  {
    key: "reason",
    header: "Lý do & Dấu vết kiểm toán",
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
        <div className="space-y-1 text-xs">
          <p className="font-semibold text-slate-800">{displayReason}</p>
          {row.reversed ? (
            <div className="rounded-md border border-teal-200 bg-teal-50 p-2 text-teal-950">
              <p className="font-semibold">
                Hoàn tác bởi: {row.reversedBy ?? "Quản trị viên"}
                {row.reversedAt ? ` (${formatVnDateTime(row.reversedAt)})` : ""}
              </p>
              {row.reversalReason ? <p>Lý do hoàn tác: {row.reversalReason}</p> : null}
            </div>
          ) : null}
        </div>
      );
    },
  },
  {
    key: "status",
    header: "Trạng thái",
    renderCell: (row) => (
      <StatusBadge
        status={row.reversed ? "reversed" : "overdue"}
        labelOverride={row.reversed ? "Đã hoàn tác" : "Đang hiệu lực"}
      />
    ),
  },
];

export default function StudentPenaltiesPage() {
  const penaltiesQuery = useQuery({
    queryKey: studentKeys.penaltiesMine,
    queryFn: () => penaltiesApi.getMine(),
  });

  const data = penaltiesQuery.data;
  const records = data?.records ?? [];
  const activeTotal = Math.max(0, data?.totalActivePoints ?? 0);
  const reversedCount = records.filter((r) => r.reversed).length;

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Sổ điểm phạt &"
        title="Kỷ luật"
        subtitle="Ghi nhận điểm phạt quá hạn (+1 điểm/bài) và lịch sử hoàn tác có kiểm toán."
      />

      <section aria-label="Tổng hợp điểm phạt" className="grid gap-5 sm:grid-cols-3">
        <article className="lms-card justify-between gap-2 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
            <span>Tổng điểm phạt đang hiệu lực</span>
            <ShieldAlert className="h-4 w-4 text-[#B3261E] dark:text-[#FF9389]" aria-hidden={true} />
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums text-[#B3261E] dark:text-[#FF9389]">
            {activeTotal}
          </p>
        </article>

        <article className="lms-card justify-between gap-2 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
            <span>Tổng bản ghi đã phát sinh</span>
            <AlertTriangle className="h-4 w-4 text-[#855400] dark:text-[#F2BD55]" aria-hidden={true} />
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums text-black dark:text-white">
            {records.length}
          </p>
        </article>

        <article className="lms-card justify-between gap-2 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#66636F] dark:text-[#A5A2B2]">
            <span>Bản ghi đã được hoàn tác</span>
            <RotateCcw className="h-4 w-4 text-[#0B6E4F] dark:text-[#5FD3A6]" aria-hidden={true} />
          </div>
          <p className="text-[28px] leading-[38px] font-semibold tracking-[-0.01em] tabular-nums text-black dark:text-white">
            {reversedCount}
          </p>
        </article>
      </section>

      <DataTable
        caption="Lịch sử ghi nhận điểm phạt và hoàn tác"
        columns={PENALTY_COLUMNS}
        rows={records}
        getRowKey={(row) => row.id}
        isLoading={penaltiesQuery.isLoading}
        isError={penaltiesQuery.isError}
        error={penaltiesQuery.error}
        onRetry={() => void penaltiesQuery.refetch()}
        emptyTitle="Không có bản ghi điểm phạt nào"
        emptyDescription="Bạn đang duy trì tiến độ hoàn thành bài tập đúng hạn rất tốt."
      />
    </div>
  );
}

