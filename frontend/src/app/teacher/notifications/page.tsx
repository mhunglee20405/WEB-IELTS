"use client";

import { RiseLogo } from "@/components/ui/rise-logo";

import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookPlus,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  FileText,
} from "lucide-react";
import Link from "next/link";
import { useId, useState, type ComponentType } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  buttonVariants,
  MetaTag,
  PageHeader,
  Pagination,
  QueryState,
  TabPanel,
  Tabs,
  Toolbar,
  type TabItem,
} from "@/components/ui";
import { notificationsApi, systemApi } from "@/lib/api/endpoints";
import { systemKeys, teacherKeys } from "@/lib/api/query-keys";
import { MAX_EXTENSIONS_PER_MONTH, type NotificationType } from "@/lib/api/types";
import { sanitizeNextPath } from "@/lib/auth/roles";
import { formatVnDateTime } from "@/lib/time/vn-time";
import { cn } from "@/lib/utils/cn";

type NotificationReadFilter = "all" | "unread" | "read";

const NOTIFICATION_TABS: readonly TabItem<NotificationReadFilter>[] = [
  { id: "all", label: "Tất cả" },
  { id: "unread", label: "Chưa đọc" },
  { id: "read", label: "Đã đọc" },
];

const NOTIFICATION_META: Record<
  NotificationType,
  {
    label: string;
    badgeClasses: string;
    Icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  }
> = {
  new_assignment: {
    label: "Bài tập",
    badgeClasses: "bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]",
    Icon: FileText,
  },
  assignment_new: {
    label: "Bài tập",
    badgeClasses: "bg-[var(--semantic-info-bg)] text-[var(--semantic-info)]",
    Icon: FileText,
  },
  overdue: {
    label: "Quá hạn",
    badgeClasses: "bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
    Icon: AlertTriangle,
  },
  course_enrolled: {
    label: "Ghi danh lớp",
    badgeClasses: "bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
    Icon: BookPlus,
  },
  course_added: {
    label: "Ghi danh lớp",
    badgeClasses: "bg-[var(--semantic-pass-bg)] text-[var(--semantic-pass)]",
    Icon: BookPlus,
  },
  extension_reviewed: {
    label: "Học viên gia hạn",
    badgeClasses: "bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
    Icon: Clock,
  },
  extension_decided: {
    label: "Học viên gia hạn",
    badgeClasses: "bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
    Icon: Clock,
  },
  assignment_schedule_reminder: {
    label: "Nhắc lịch giao bài",
    badgeClasses: "bg-[var(--semantic-warn-bg)] text-[var(--semantic-warn)]",
    Icon: CalendarClock,
  },
  other: {
    label: "Thông báo hệ thống",
    badgeClasses: "bg-[var(--surface-subtle)] text-[var(--text-secondary)]",
    Icon: Bell,
  },
};

export default function TeacherNotificationsPage() {
  const tabsPrefix = useId();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<NotificationReadFilter>("all");
  const [page, setPage] = useState(1);

  const notificationsQuery = useQuery({
    queryKey: teacherKeys.notificationsList(filter, page),
    queryFn: () =>
      notificationsApi.list({
        read: filter === "unread" ? false : filter === "read" ? true : undefined,
        page,
        limit: 20,
      }),
  });

  const academicSettingsQuery = useQuery({
    queryKey: systemKeys.settings,
    queryFn: () => systemApi.getSettings(),
  });
  const maxExtensionsPerMonth =
    academicSettingsQuery.data?.maxExtensionsPerMonth ?? MAX_EXTENSIONS_PER_MONTH;

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markAsRead(id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teacherKeys.notificationsRoot }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
      ]);
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllAsRead(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teacherKeys.notificationsRoot }),
        queryClient.invalidateQueries({ queryKey: teacherKeys.dashboard }),
      ]);
    },
  });

  const items = notificationsQuery.data?.items ?? [];
  const totalPages = notificationsQuery.data?.totalPages ?? 1;
  const totalItems = notificationsQuery.data?.total ?? 0;
  const currentPage = notificationsQuery.data?.page ?? page;
  const hasUnreadOnPage = items.some((n) => !n.read);

  const handleTabChange = (nextFilter: NotificationReadFilter) => {
    setFilter(nextFilter);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        lead="Thông báo"
        title="giảng dạy"
        subtitle={`Theo dõi thông báo học viên tự gia hạn bài tập (tối đa ${maxExtensionsPerMonth} lượt/tháng), nhắc lịch giao bài và biến động lớp học.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/teacher/extensions"
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <Clock className="h-3.5 w-3.5" aria-hidden={true} />
              Lịch sử gia hạn
            </Link>
            {hasUnreadOnPage ? (
              <button
                type="button"
                disabled={markAllMutation.isPending}
                onClick={() => markAllMutation.mutate()}
                className={buttonVariants({ variant: "soft", size: "sm" })}
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden={true} />
                {markAllMutation.isPending ? "Đang xử lý..." : "Đánh dấu tất cả đã đọc"}
              </button>
            ) : null}
          </div>
        }
      />

      <Toolbar
        tabs={
          <Tabs
            idPrefix={tabsPrefix}
            ariaLabel="Lọc thông báo giảng viên"
            items={NOTIFICATION_TABS}
            value={filter}
            onChange={handleTabChange}
          />
        }
      >
        <MetaTag variant="neutral">
          Hạn mức tự gia hạn: {maxExtensionsPerMonth} lượt/tháng
        </MetaTag>
      </Toolbar>

      <TabPanel idPrefix={tabsPrefix} value={filter} activeValue={filter} className="space-y-4">
        <QueryState
          isLoading={notificationsQuery.isLoading}
          isError={notificationsQuery.isError}
          error={notificationsQuery.error}
          isEmpty={items.length === 0}
          onRetry={() => void notificationsQuery.refetch()}
          loadingLabel="Đang tải thông báo..."
          emptyTitle="Không có thông báo nào"
          emptyDescription={
            filter === "unread"
              ? "Bạn đã đọc hết toàn bộ thông báo."
              : "Khi học viên gia hạn bài tập hoặc có nhắc lịch mới, thông báo sẽ xuất hiện tại đây."
          }
        >
          <ul className="space-y-3">
            {items.map((item) => {
              const typeConfig = NOTIFICATION_META[item.type] ?? {
                label: "Thông báo",
                badgeClasses: "bg-[var(--surface-subtle)] text-[var(--text-secondary)]",
                Icon: Bell,
              };
              const TypeIcon = typeConfig.Icon;
              const safeTargetPath = item.targetUrl
                ? sanitizeNextPath(item.targetUrl, ["teacher"])
                : null;
              const isMarkingThis =
                markReadMutation.isPending && markReadMutation.variables === item.id;

              return (
                <li key={item.id}>
                  <article
                    className={cn(
                      "lms-card lms-card-split rounded-none gap-4 px-5 py-4",
                      !item.read &&
                        "border-l-[3px] border-l-[var(--brand-primary)] bg-[var(--semantic-info-bg)]/50",
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-none px-2 py-0.5 text-xs font-semibold",
                            typeConfig.badgeClasses,
                          )}
                        >
                          {item.type === "other" ? (
                            <RiseLogo variant="monogram" tone="white" className="size-7 bg-black" />
                          ) : (
                            <TypeIcon className="h-3.5 w-3.5" aria-hidden={true} />
                          )}
                          {typeConfig.label}
                        </span>
                        {!item.read ? (
                          <span className="inline-flex items-center gap-1.5 rounded-none border border-[var(--accent-primary)]/30 bg-[var(--semantic-info-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--semantic-info)]">
                            <span className="h-1.5 w-1.5 rounded-none bg-[var(--brand-primary)]" aria-hidden={true} />
                            Chưa đọc
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-[var(--text-muted)]">
                            Đã đọc
                          </span>
                        )}
                        <time
                          dateTime={item.createdAt}
                          className="text-xs tabular-nums text-[var(--text-muted)]"
                        >
                          {formatVnDateTime(item.createdAt)}
                        </time>
                      </div>

                      <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </h2>
                      <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                        {item.message}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {!item.read ? (
                        <button
                          type="button"
                          disabled={isMarkingThis}
                          onClick={() => markReadMutation.mutate(item.id)}
                          className={buttonVariants({
                            variant: "secondary",
                            size: "sm",
                          })}
                        >
                          <Check className="h-3.5 w-3.5 text-[var(--semantic-pass)]" aria-hidden={true} />
                          {isMarkingThis ? "Đang cập nhật..." : "Đánh dấu đã đọc"}
                          <span className="sr-only">: {item.title}</span>
                        </button>
                      ) : null}

                      {safeTargetPath ? (
                        <Link
                          href={safeTargetPath}
                          className={buttonVariants({
                            variant: "soft",
                            size: "sm",
                          })}
                        >
                          Xem chi tiết
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden={true} />
                          <span className="sr-only">: {item.title}</span>
                        </Link>
                      ) : null}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>

          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={totalItems}
            onPageChange={setPage}
          />
        </QueryState>
      </TabPanel>
    </div>
  );
}
