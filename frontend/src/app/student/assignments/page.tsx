"use client";

import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AssignmentCard } from "@/components/student/assignment-card";
import { PageHeader, Pagination, QueryState, TabPanel, Tabs, Toolbar, type TabItem } from "@/components/ui";
import { assignmentsApi } from "@/lib/api/endpoints";
import { studentKeys } from "@/lib/api/query-keys";
import type { AssignmentFilterTab } from "@/lib/api/types";
import { useNowMs } from "@/lib/time/use-now";

const filters: readonly TabItem<AssignmentFilterTab>[] = [
  { id: "all", label: "Tất cả" },
  { id: "today", label: "Hôm nay" },
  { id: "open", label: "Đang mở" },
  { id: "upcoming", label: "Sắp mở" },
  { id: "passed", label: "Đã đạt" },
  { id: "failed", label: "Cần làm lại" },
  { id: "overdue", label: "Quá hạn" },
];

export default function StudentAssignmentsPage() {
  const tabsPrefix = useId();
  const [activeTab, setActiveTab] = useState<AssignmentFilterTab>("all");
  const nowMs = useNowMs(60_000);
  const [page, setPage] = useState(1);
  const assignmentsQuery = useQuery({
    queryKey: studentKeys.assignments(activeTab, "all", page),
    queryFn: () => assignmentsApi.listMine({ tab: activeTab, page, limit: 20 }),
    refetchInterval: 60_000,
  });
  const { items = [], counts, total = 0, totalPages = 0 } = assignmentsQuery.data ?? {};
  const tabItems = filters.map((tab) => ({ ...tab, count: counts?.[tab.id] }));

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Bài tập IELTS"
        title="của tôi"
        subtitle="Theo dõi lịch mở bài, hạn nộp và xem đáp án kèm bài dịch khi đạt ngưỡng của từng bài."
      />

      <Toolbar
        tabs={
          <Tabs
            idPrefix={tabsPrefix}
            ariaLabel="Lọc danh sách bài tập"
            items={tabItems}
            value={activeTab}
            onChange={(tab) => {
              setActiveTab(tab);
              setPage(1);
            }}
          />
        }
      />

      <TabPanel idPrefix={tabsPrefix} value={activeTab} activeValue={activeTab}>
        <QueryState
          isLoading={assignmentsQuery.isLoading}
          isError={assignmentsQuery.isError}
          error={assignmentsQuery.error}
          isEmpty={items.length === 0}
          onRetry={() => void assignmentsQuery.refetch()}
          loadingLabel="Đang tải danh sách bài tập..."
          emptyTitle="Không có bài tập trong mục này"
          emptyDescription="Bạn có thể chuyển sang tab khác để kiểm tra bài tập đã mở hoặc lịch sắp tới."
        >
          <div className="space-y-4">
            {items.map((item) => (
              <AssignmentCard key={item.studentAssignmentId} item={item} nowMs={nowMs} />
            ))}
          </div>
        </QueryState>
        <Pagination page={page} totalPages={totalPages} totalItems={total} onPageChange={setPage} />
      </TabPanel>
    </div>
  );
}

