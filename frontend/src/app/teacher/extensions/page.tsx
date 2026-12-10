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
import { extensionsApi, systemApi } from "@/lib/api/endpoints";
import { systemKeys, teacherKeys } from "@/lib/api/query-keys";
import { MAX_EXTENSIONS_PER_MONTH, type ExtensionRequestItem } from "@/lib/api/types";
import { formatVnDateTime } from "@/lib/time/vn-time";

export default function TeacherExtensionsPage() {
  const [page, setPage] = useState(1);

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

  const rows = query.data?.items ?? [];

  const columns: DataTableColumn<ExtensionRequestItem>[] = [
    {
      key: "student",
      header: "Học viên & Bài tập",
      renderCell: (row) => (
        <div>
          <p className="font-semibold text-[#17161C] dark:text-[#F5F5F5]">
            {row.studentName ?? row.studentId}
          </p>
          <p className="text-xs text-[#47454F] dark:text-[#C9C7D1]">{row.assignmentTitle}</p>
          {row.courseTitle ? (
            <p className="text-xs text-[#66636F] dark:text-[#A39FB0]">{row.courseTitle}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "reason",
      header: "Lý do & Ghi nhận hệ thống",
      renderCell: (row) => (
        <div className="max-w-md space-y-1 text-xs">
          <p className="text-[#17161C] dark:text-[#E2E0E8]">{row.reason}</p>
          {row.decisionNote ? (
            <p className="rounded-[2px] border border-[#E2E0E8] bg-[#F5F5F5] px-2.5 py-1 text-[#47454F] dark:border-[#2B2936] dark:bg-[#22202B] dark:text-[#C9C7D1]">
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
        <div className="text-xs tabular-nums">
          <p className="text-[#66636F] dark:text-[#A39FB0]">
            Hạn cũ: {formatVnDateTime(row.currentDueAt)}
          </p>
          <p className="font-semibold text-[#3A22C4] dark:text-[#A998FF]">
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
          <p className="text-xs tabular-nums text-[#66636F] dark:text-[#A39FB0]">
            {formatVnDateTime(row.createdAt)}
          </p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Lịch sử"
        title="học viên gia hạn"
        subtitle={`Hệ thống tự động duyệt tối đa ${maxExtensionsPerMonth} lượt gia hạn/tháng cho mỗi học viên và gửi thông báo về cho giảng viên.`}
      />
      <p className="text-xs text-[#47454F] dark:text-[#C9C7D1]">
        Hệ thống tự động duyệt tối đa {maxExtensionsPerMonth} lượt gia hạn/tháng cho mỗi học viên và gửi thông báo về cho giảng viên.
      </p>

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
          emptyDescription={`Khi học viên sử dụng lượt xin gia hạn tự động (tối đa ${maxExtensionsPerMonth} lượt/tháng), bản ghi sẽ hiển thị tại đây.`}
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
