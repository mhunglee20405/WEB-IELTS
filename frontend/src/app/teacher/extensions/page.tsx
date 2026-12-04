"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  DataTable,
  PageHeader,
  Pagination,
  QueryState,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { extensionsApi } from "@/lib/api/endpoints";
import { teacherKeys } from "@/lib/api/query-keys";
import type { ExtensionRequestItem } from "@/lib/api/types";
import { formatVnDateTime } from "@/lib/time/vn-time";

export default function TeacherExtensionsPage() {
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: teacherKeys.extensionsAll(page),
    queryFn: () => extensionsApi.listAll({ page, limit: 20 }),
    placeholderData: keepPreviousData,
  });

  const rows = query.data?.items ?? [];

  const columns: DataTableColumn<ExtensionRequestItem>[] = [
    {
      key: "student",
      header: "Học viên & Bài tập",
      renderCell: (row) => (
        <div>
          <p className="font-semibold text-slate-950 dark:text-slate-100">
            {row.studentName ?? row.studentId}
          </p>
          <p className="text-xs text-slate-700 dark:text-slate-300">{row.assignmentTitle}</p>
          {row.courseTitle ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">{row.courseTitle}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "reason",
      header: "Lý do & Ghi nhận hệ thống",
      renderCell: (row) => (
        <div className="max-w-md space-y-1 text-xs">
          <p className="text-slate-700 dark:text-slate-300">{row.reason}</p>
          {row.decisionNote ? (
            <p className="rounded bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
              {row.decisionNote}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "requestedDueAt",
      header: "Hạn cũ → Hạn mới đã duyệt",
      renderCell: (row) => (
        <div className="text-xs">
          <p className="text-slate-600 dark:text-slate-400">
            Hạn cũ: {formatVnDateTime(row.currentDueAt)}
          </p>
          <p className="font-semibold text-blue-900 dark:text-blue-300">
            → {formatVnDateTime(row.grantedDueAt || row.requestedDueAt)}
          </p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      renderCell: (row) => (
        <div className="space-y-1">
          <StatusBadge status={row.status} />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {formatVnDateTime(row.createdAt)}
          </p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Lịch sử học viên gia hạn"
        subtitle="Hệ thống tự động duyệt tối đa 3 lượt gia hạn/tháng cho mỗi học viên và gửi thông báo về cho giảng viên."
      />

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
          emptyDescription="Khi học viên sử dụng lượt xin gia hạn tự động (tối đa 3 lượt/tháng), bản ghi sẽ hiển thị tại đây."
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
    </div>
  );
}
